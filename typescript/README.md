# Clean Architecture & DDD, the TypeScript implementation

The TypeScript rendering of the [reference](../README.md): a small application (notes you can share, accounts, notifications, operation tracking) written to be **read**, where every Domain-Driven Design and Clean Architecture concept appears exactly once, in the simplest form that still does its job, and the architectural rules are checked by tooling rather than by convention. The architecture is the repository's, shared with every other language ([`conventions/`](../conventions/README.md), [`docs/adr`](../docs/adr)); this page is about this directory, and every command on it runs from here.

There is no database and no framework of our own: an in-memory `Map` stands in for persistence, Fastify serves HTTP, and the "framework" is a handful of building blocks under `src/Architecture` that you can read in one sitting. The **shared kernel** (`src/SharedKernel`) is something else, and small: the part of the domain model every context agrees on — an `Email`, the `Role`s, the policy that says who counts as signed in, and the integration events that are the contracts between contexts.

- [Start here: one request, end to end](#start-here-one-request-end-to-end)
- [The map: concept → file](#the-map-concept--file)
- [The four contexts and what each one teaches](#the-four-contexts-and-what-each-one-teaches)
- [The rules, and how they are enforced](#the-rules-and-how-they-are-enforced)
- [Layout of a context](#layout-of-a-context)
- [Running it](#running-it)
- [Vocabulary](#vocabulary) · [Decisions](#decisions) · [What is deliberately not here](#what-is-deliberately-not-here) · [Known gaps](#known-gaps)

## Start here: one request, end to end

`POST /v1/notes/:id/share` — the owner of a note shares it with another account. Follow the files in this order; each hop is one file with a doc comment that says why it exists.

| # | What happens | Where |
|---|---|---|
| 1 | The controller turns the HTTP request into a command and hands it to `acceptCommand()`, which publishes it on the bus and answers `202 { operationId }` at once — or `401` with nothing published, when nobody is signed in (API-CALLER-AT-TRANSPORT). | [`FastifyNoteController.ts`](src/Contexts/Notes/Presentation/API/REST/Controllers/FastifyNoteController.ts) |
| 2 | The base command handler runs the **guard** (who may do this?), opens a **transaction**, and turns any throw into a failed `Result`. | [`CommandHandler.ts`](src/Architecture/Application/CommandHandler.ts) |
| 3 | The use case: load the aggregate, hand it to the domain service, save it, publish what it recorded. Nothing else. | [`ShareNoteCommandHandler.ts`](src/Contexts/Notes/Application/Commands/ShareNote/ShareNoteCommandHandler.ts) |
| 4 | The **domain service** checks the one rule the aggregate cannot check alone (the recipient must exist) through a **port Notes owns**, then lets the aggregate decide. | [`NoteSharing.ts`](src/Contexts/Notes/Domain/Note/NoteSharing.ts) → [`IAccountDirectory.ts`](src/Contexts/Notes/Domain/Note/Ports/IAccountDirectory.ts), answered by [`SecurityAccountDirectory.ts`](src/Contexts/Notes/Infrastructure/Directories/SecurityAccountDirectory.ts) |
| 5 | The **aggregate** enforces the rules (only the owner, not archived, not twice, not with yourself) and **records** `NoteSharedEvent`. | [`Note.ts`](src/Contexts/Notes/Domain/Note/Note.ts) |
| 6 | The **repository** persists a snapshot of the aggregate. | [`InMemoryNoteRepository.ts`](src/Contexts/Notes/Infrastructure/Repositories/InMemoryNoteRepository.ts) |
| 7 | Domain events are published **after the transaction commits**, never before. | [`ExecutionContext.ts`](src/Architecture/Application/ExecutionContext.ts) (`afterCommit`) |
| 8 | A handler inside Notes translates the domain event into the **published contract**, `NoteSharedIntegrationEvent`. | [`NoteSharedHandler.ts`](src/Contexts/Notes/Application/Events/NoteSharedHandler.ts) → [`NoteIntegrationEvents.ts`](src/SharedKernel/Application/IntegrationEvents/NoteIntegrationEvents.ts) |
| 9 | The Notifications context reacts through an **anti-corruption layer**: it knows the contract and nothing else about Notes. | [`NoteSharedIntegrationEventHandler.ts`](src/Contexts/Notifications/Application/Events/NoteSharedIntegrationEventHandler.ts) |
| 10 | Meanwhile the bus decorator has **projected** the operation into a read model; the client polls `GET /v1/tracker/operations/:id` to learn how it went. | [`TrackedEventBus.ts`](src/Contexts/Tracker/Infrastructure/TrackedEventBus.ts) → [`OperationProjection.ts`](src/Contexts/Tracker/Application/Projections/OperationProjection.ts) |

The same path is exercised end to end by [`note.routes.e2e.spec.ts`](src/Contexts/Notes/Presentation/API/REST/Routes/note.routes.e2e.spec.ts) ("Sharing a note").

## The map: concept → file

One canonical example per concept. When two files could teach the same thing, the table names the one to read; the other exists because the application needs it, not to make a point. The tables are rendered from [`conventions/concepts.yaml`](../conventions/concepts.yaml) — the concepts, shared with every language — and [`conventions/typescript.yaml`](../conventions/typescript.yaml), this language's binding, which names the file that shows each; CI checks that every file they name exists (see [`conventions/`](../conventions/README.md)).

### Domain layer

<!-- generated from conventions/concepts.yaml (domain); edit the YAML, then run the conventions check with --write -->
| Concept | Canonical example | Notes |
| --- | --- | --- |
| Entity | [`Entity.ts`](src/Architecture/Domain/Entity.ts) | identity, `equals()` |
| Aggregate root | [`Note.ts`](src/Contexts/Notes/Domain/Note/Note.ts) on [`AggregateRoot.ts`](src/Architecture/Domain/AggregateRoot.ts) | behaviours enforce invariants and `record()` events; also [`Account.ts`](src/Contexts/Security/Domain/Account/Account.ts), [`Notification.ts`](src/Contexts/Notifications/Domain/Notification/Notification.ts) |
| **Entity inside an aggregate** (not a root) | [`DeliveryAttempt.ts`](src/Contexts/Notifications/Domain/Notification/DeliveryAttempt.ts) | has its own identity, exists only inside `Notification`, reached and persisted through it. The criterion: few, consistent with the root in the same change, written through the root. What grows without bound or is written by others is its own aggregate (comments on a note) |
| Value object | [`NoteTitle.ts`](src/Contexts/Notes/Domain/Note/NoteTitle.ts), [`Email.ts`](src/SharedKernel/Domain/Email.ts), [`Credentials.ts`](src/Contexts/Security/Domain/Account/Credentials.ts) | built through `create()` → `Result`; never invalid once you hold one |
| Identity | [`Id.ts`](src/Architecture/Domain/Id.ts) | generated by the domain (`Id.generate()`), not by the database — [ADR 2](../docs/adr/0002-identity-is-generated-by-the-domain.md); born once, kept by every context that takes the thing up — [ADR 33](../docs/adr/0033-identity-is-born-once-and-a-relationship-crossed-is-tested.md) |
| Factory | `Note.create()` in [`Note.ts`](src/Contexts/Notes/Domain/Note/Note.ts) | the aggregate is its own factory: a static `create()` that validates, generates the identity and records the creation event; the constructor is private. When creation needs a collaborator (a port), the factory is a domain service. No `Factory` class; the domain-service factory: [`AccountRegistration.ts`](src/Contexts/Security/Domain/Account/AccountRegistration.ts) |
| Invariant | `shareWith()` in [`Note.ts`](src/Contexts/Notes/Domain/Note/Note.ts) | a rule that must hold after every change (only the owner, not archived, not twice, not with yourself): checked inside the behaviour, before the state changes and the event is recorded. There is no `validate()` to forget, and no way to reach the state but through the behaviour |
| Creation vs reconstitution | `Note.create()` vs `Note.fromSnapshot()` in [`Note.ts`](src/Contexts/Notes/Domain/Note/Note.ts) | creation records an event; rebuilding from persistence records nothing — [ADR 4](../docs/adr/0004-reconstitution-throws-on-corrupted-data.md) |
| Domain event | [`NoteEvents.ts`](src/Contexts/Notes/Domain/Note/Events/NoteEvents.ts) | past tense, minimal payload, internal to the context |
| Domain exception | [`NoteExceptions.ts`](src/Contexts/Notes/Domain/Note/NoteExceptions.ts) | a broken rule in business words, carried by `Result.fail()`, never thrown — [ADR 1](../docs/adr/0001-result-instead-of-exceptions.md); its public name declared once in the rule register, with its context, its statement and its origin, and held to a test that names it — [ADR 46](../docs/adr/0046-a-rule-is-a-named-unit-with-its-origin-and-its-evidence.md) |
| `Result` | [`Result.ts`](src/Architecture/Domain/Result.ts) | `IResult<T>` is the type you write in signatures |
| **Optimistic concurrency** | `AggregateRoot.version` in [`AggregateRoot.ts`](src/Architecture/Domain/AggregateRoot.ts); `save()` in [`SqliteNoteRepository.ts`](src/Contexts/Notes/Infrastructure/Repositories/SqliteNoteRepository.ts) (`UPDATE … WHERE version = ?`) and [`InMemoryNoteRepository.ts`](src/Contexts/Notes/Infrastructure/Repositories/InMemoryNoteRepository.ts) | the aggregate carries the version it was read at and never changes it; the repository stores version + 1 and refuses a stale one with `ConcurrencyConflict`, so of two writers who read the same version only the first wins — [ADR 8](../docs/adr/0008-optimistic-concurrency-on-the-aggregate.md) |
| Repository port | [`INoteRepository.ts`](src/Contexts/Notes/Domain/Note/Ports/INoteRepository.ts) | load / save an aggregate; nothing else |
| Queries port & read models | [`INoteQueries.ts`](src/Contexts/Notes/Domain/Note/Ports/INoteQueries.ts) | returns view shapes, never aggregates — [ADR 5](../docs/adr/0005-queries-return-read-models-not-aggregates.md) |
| Snapshot DTO | [`DTOs.ts`](src/Contexts/Notes/Domain/Note/DTOs.ts) | the plain shape that crosses to the infrastructure |
| **Domain service** | [`AccountRegistration.ts`](src/Contexts/Security/Domain/Account/AccountRegistration.ts) | a rule about the whole collection ("one account per email") — needs the port, still pure domain |
| **Port to another context** (read side) | [`IAccountDirectory.ts`](src/Contexts/Notes/Domain/Note/Ports/IAccountDirectory.ts), used by [`NoteSharing.ts`](src/Contexts/Notes/Domain/Note/NoteSharing.ts), answered by [`SecurityAccountDirectory.ts`](src/Contexts/Notes/Infrastructure/Directories/SecurityAccountDirectory.ts) | Notes asks "does this account exist?" in its own words; only its infrastructure knows Security is next door. The read-side counterpart of the anti-corruption layer for events |
| Ports for technical concerns | [`IPasswordHasher.ts`](src/Contexts/Security/Domain/Auth/Ports/IPasswordHasher.ts), [`ISignedTokens.ts`](src/Contexts/Security/Domain/Auth/Ports/ISignedTokens.ts) | hashing has a business meaning; the algorithm does not belong here |
| Lifecycle as an enum | [`NoteStatus.ts`](src/Contexts/Notes/Domain/Note/NoteStatus.ts), [`AccountStatus.ts`](src/Contexts/Security/Domain/Account/AccountStatus.ts) | the transitions live in the aggregate, not in the enum |
<!-- end generated -->

### Application layer

<!-- generated from conventions/concepts.yaml (application); edit the YAML, then run the conventions check with --write -->
| Concept | Canonical example | Notes |
| --- | --- | --- |
| Command | [`ShareNoteCommandEvent.ts`](src/Contexts/Notes/Application/Commands/ShareNote/ShareNoteCommandEvent.ts) | a named payload, nothing more. It extends `CommandEvent`, one of the three kinds of message the building blocks define: a command travels on the same bus as the events and is tracked as an operation, so it has their shape; the class says its intent (one handler, may be refused); the three kinds of message: [`EventTypes.ts`](src/Architecture/Domain/EventTypes.ts) |
| Command handler | [`EditNoteCommandHandler.ts`](src/Contexts/Notes/Application/Commands/EditNote/EditNoteCommandHandler.ts) | the shape every "change an existing thing" use case follows |
| Guard (authorization) | `requireSignedIn()` in [`Guards.ts`](src/SharedKernel/Application/Guards.ts), called once at the top of `execute()`; `guard()` in [`RegisterAdminCommandHandler.ts`](src/Contexts/Security/Application/Commands/RegisterAdmin/RegisterAdminCommandHandler.ts) for role-only rules | *who may call* is answered here; *what they may do to which object* is the aggregate's business |
| Application service | [`NotificationDelivery.ts`](src/Contexts/Notifications/Application/Services/NotificationDelivery.ts) | orchestrates ports for a use case several entry points share; holds no rule of its own |
| Base handler (guard, transaction, safety net) | [`CommandHandler.ts`](src/Architecture/Application/CommandHandler.ts) | a concrete handler only writes `execute()` |
| Query handler | [`GetNoteQueryHandler.ts`](src/Contexts/Notes/Application/Queries/GetNote/GetNoteQueryHandler.ts) | reads through the queries port; a refused query is a failed `Result`, not a throw |
| Execution context | [`ExecutionContext.ts`](src/Architecture/Application/ExecutionContext.ts) | who is calling, with which logger, bus and unit of work; `withTransaction`, `afterCommit` |
| Publish after commit | `publishDomainEvents()` in [`CommandHandler.ts`](src/Architecture/Application/CommandHandler.ts) | [ADR 3](../docs/adr/0003-publish-domain-events-after-commit.md) |
| Transactional outbox | [`Outbox.ts`](src/Architecture/Application/Outbox.ts) (the port and `relayOutbox()`), [`InMemoryOutbox.ts`](src/Architecture/Infrastructure/Outbox/InMemoryOutbox.ts), [`PostgresOutbox.ts`](src/Architecture/Infrastructure/Postgres/PostgresOutbox.ts) (the `outbox` table, written in the transaction), [`DomainEvents.ts`](src/Architecture/Application/DomainEvents.ts) (appends at commit); the restart suite in [`createApplication.e2e.spec.ts`](src/Bootstrap/Starter/createApplication.e2e.spec.ts) holds the promise across a restart (ADR 47) | the facts a transaction makes durable with the state they describe, relayed to the bus after the commit; a crash after the commit loses nothing, the next relay publishes what is pending ([ADR 24](../docs/adr/0024-events-are-durable-before-they-are-published.md)) |
| Awaited operation | [`AwaitOperation.ts`](src/Architecture/Application/AwaitOperation.ts) | a caller that must answer in one exchange — the compatibility route of a migrated application, serving the wire its clients already speak — waits for a command's outcome, for at most a deadline, on the same promise the outbox's relay acknowledges on; past the deadline the operation is still the answer, `202 { operationId }`, and the client follows it ([ADR 36](../docs/adr/0036-a-migrated-application-keeps-its-behaviour-and-chooses-its-wire.md)) |
| Retry on conflict | [`CommandHandler.ts`](src/Architecture/Application/CommandHandler.ts) (`CONFLICT_ATTEMPTS`), [`CommandHandler.spec.ts`](src/Architecture/Application/CommandHandler.spec.ts) | a command refused by a concurrency conflict is re-read and re-decided by its handler in a new transaction, up to three times; the third conflict is the client's ([ADR 25](../docs/adr/0025-a-conflict-is-retried-from-a-fresh-read-then-refused.md)) |
| Domain event handler | [`NoteSharedHandler.ts`](src/Contexts/Notes/Application/Events/NoteSharedHandler.ts) | where a fact leaves its context |
| Integration event (published contract) | [`NoteIntegrationEvents.ts`](src/SharedKernel/Application/IntegrationEvents/NoteIntegrationEvents.ts) | the only thing one context may know about another — [ADR 6](../docs/adr/0006-integration-events-and-owned-ports-are-the-contracts-between-contexts.md); declared once, with its publisher and each version of its payload, in the published language — [ADR 44](../docs/adr/0044-integration-events-are-a-published-language-declared-once.md) |
| **Anti-corruption layer** | [`NoteSharedIntegrationEventHandler.ts`](src/Contexts/Notifications/Application/Events/NoteSharedIntegrationEventHandler.ts) | restates a foreign fact in local terms |
| **Projection / read model** | [`OperationProjection.ts`](src/Contexts/Tracker/Application/Projections/OperationProjection.ts), [`OperationRecord.ts`](src/Contexts/Tracker/Application/ReadModel/OperationRecord.ts) | a context with no aggregate at all |
| **Non-determinism as a value** (ADR 7) | [`INoteTitleSuggestions.ts`](src/Contexts/Notes/Application/Suggestions/INoteTitleSuggestions.ts) → [`SuggestNoteTitleCommandHandler.ts`](src/Contexts/Notes/Application/Commands/SuggestNoteTitle/SuggestNoteTitleCommandHandler.ts), answered locally by [`FirstLineTitleSuggestions.ts`](src/Contexts/Notes/Infrastructure/Suggestions/FirstLineTitleSuggestions.ts) | a decision the domain cannot make from its own state (a model, a heuristic, a person) enters it as a value the aggregate validates and may refuse; the provenance travels with it and ends on the operation — [ADR 7](../docs/adr/0007-non-determinism-enters-the-domain-as-a-value.md) |
| Module (wiring) | [`Module.ts`](src/Architecture/Application/Module.ts), used in [`Notes/module.local.ts`](src/Contexts/Notes/module.local.ts) | plain data: which handler answers which command, query, event |
<!-- end generated -->

### Infrastructure layer

<!-- generated from conventions/concepts.yaml (infrastructure); edit the YAML, then run the conventions check with --write -->
| Concept | Canonical example | Notes |
| --- | --- | --- |
| Repository implementation | [`InMemoryNoteRepository.ts`](src/Contexts/Notes/Infrastructure/Repositories/InMemoryNoteRepository.ts) | snapshot in, snapshot out |
| Queries implementation | [`InMemoryNoteQueries.ts`](src/Contexts/Notes/Infrastructure/Queries/InMemoryNoteQueries.ts) | builds read models from the same store, here |
| **Second adapter of the same port** | [`SqliteNoteRepository.ts`](src/Contexts/Notes/Infrastructure/Repositories/SqliteNoteRepository.ts), [`SqliteNoteQueries.ts`](src/Contexts/Notes/Infrastructure/Queries/SqliteNoteQueries.ts) on Node's built-in `node:sqlite` | the proof that the port is the seam: a real database behind the same interfaces, not one line changed in Domain or Application. The local wiring keeps the in-memory pair; both are held to the same contract spec; the contract spec: [`NotePersistence.contract.spec.ts`](src/Contexts/Notes/Infrastructure/NotePersistence.contract.spec.ts) |
| Port implementations | [`JoseSignedTokens.ts`](src/Contexts/Security/Infrastructure/Services/JoseSignedTokens.ts) (`jose`), [`BcryptPasswordHasher.ts`](src/Contexts/Security/Infrastructure/Services/BcryptPasswordHasher.ts) |  |
| Event bus | [`InMemoryEventBus.ts`](src/Architecture/Infrastructure/EventBus/InMemoryEventBus.ts) | the only bus implementation |
| Idempotent delivery (the inbox) | [`InMemoryEventBus.ts`](src/Architecture/Infrastructure/EventBus/InMemoryEventBus.ts) (the inbox: `subscribe()`), [`InMemoryEventBus.spec.ts`](src/Architecture/Infrastructure/EventBus/InMemoryEventBus.spec.ts) | a fact relayed from the outbox may reach the bus twice; the bus recognises a message it already delivered to a subscriber by the message's id and delivers it once ([ADR 24](../docs/adr/0024-events-are-durable-before-they-are-published.md)) |
| Decorator (cross-cutting concern) | [`TrackedEventBus.ts`](src/Contexts/Tracker/Infrastructure/TrackedEventBus.ts) | tracking layered on any bus; neither the bus nor the handlers know |
| Unit of work | [`InMemoryUnitOfWork.ts`](src/Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork.ts); over a database, [`PostgresUnitOfWork.ts`](src/Architecture/Infrastructure/Postgres/PostgresUnitOfWork.ts): one connection per transaction, which the adapters write through (`client`), and `lock(key)` for a rule that spans aggregates (ADR 47) |  |
| The "database" | [`InMemoryDataSource.ts`](src/Architecture/Infrastructure/DataSources/InMemoryDataSource.ts); [`PostgresDatabase.ts`](src/Architecture/Infrastructure/Postgres/PostgresDatabase.ts) (the pool and the outbox table) with [`FreshDatabase.spec-helper.ts`](src/Architecture/Infrastructure/Postgres/FreshDatabase.spec-helper.ts), a database of a suite's own, dropped after it (ADR 47) | a `Map`; the ports are what a real adapter would implement |
<!-- end generated -->

### Presentation and bootstrap

<!-- generated from conventions/concepts.yaml (presentation); edit the YAML, then run the conventions check with --write -->
| Concept | Canonical example |
| --- | --- |
| Controller (commands → `202 { operationId }` through one helper, `401` at once without a caller; queries → sync; one `refuse()` per controller: `401` not signed in, `403` not allowed, `404` not found, `400` otherwise, always `{ message }`) | [`FastifyNoteController.ts`](src/Contexts/Notes/Presentation/API/REST/Controllers/FastifyNoteController.ts); every other controller has the same shape |
| Routes and JSON schemas | [`note.routes.ts`](src/Contexts/Notes/Presentation/API/REST/Routes/note.routes.ts), [`note.routes.schema.ts`](src/Contexts/Notes/Presentation/API/REST/Routes/note.routes.schema.ts) |
| Authentication middleware | [`FastifyJWTAuthenticationMiddleware.ts`](src/Contexts/Security/Presentation/API/REST/Middlewares/FastifyJWTAuthenticationMiddleware.ts) — never blocks, makes the caller `GUEST` unless the token verifies |
| Presenters (one use case, several formats) | [`Security/Presentation/Presenters/Auth`](src/Contexts/Security/Presentation/Presenters/Auth), picked per request by [`Format.ts`](src/Architecture/Presentation/Format.ts) — a plain object per controller, no registry |
| Composition root | [`createApplication.ts`](src/Bootstrap/Fastify/createApplication.ts) on [`FastifyApplication.ts`](src/Bootstrap/Fastify/FastifyApplication.ts), the transport, which knows no context: wires, starts the modules, seeds the administrator through the same bus as any command, then listens; [`application.ts`](src/Bootstrap/Fastify/application.ts) is the process entry point, and [`Starter/createApplication.ts`](src/Bootstrap/Starter/createApplication.ts) the composition a created application starts from (the Tracker alone; ADR 27) |
<!-- end generated -->

### Tests, one style per layer

<!-- generated from conventions/concepts.yaml (tests); edit the YAML, then run the conventions check with --write -->
| Layer | Example | Doubles |
| --- | --- | --- |
| Domain | [`Note.spec.ts`](src/Contexts/Notes/Domain/Note/Note.spec.ts) | none |
| Domain service | [`AccountRegistration.spec.ts`](src/Contexts/Security/Domain/Account/AccountRegistration.spec.ts) | a 10-line fake of the port |
| Application | [`NoteCommandHandlers.spec.ts`](src/Contexts/Notes/Application/Commands/NoteCommandHandlers.spec.ts) | the in-memory repository *is* the double |
| Infrastructure | [`TrackedEventBus.spec.ts`](src/Contexts/Tracker/Infrastructure/TrackedEventBus.spec.ts), [`JoseSignedTokens.spec.ts`](src/Contexts/Security/Infrastructure/Services/JoseSignedTokens.spec.ts) | real in-memory pieces |
| **Contract** (one port, every adapter) | [`NotePersistence.contract.spec.ts`](src/Contexts/Notes/Infrastructure/NotePersistence.contract.spec.ts) | none — `describe.each` over the in-memory and the SQLite adapters, same expectations |
| End to end | [`note.routes.e2e.spec.ts`](src/Contexts/Notes/Presentation/API/REST/Routes/note.routes.e2e.spec.ts) | the whole application, booted in-process by [`application.spec-helper.ts`](src/Bootstrap/Fastify/application.spec-helper.ts), spoken to over HTTP |
<!-- end generated -->

## The four contexts and what each one teaches

```mermaid
graph LR
    Notes -- NoteSharedIntegrationEvent --> Notifications
    Security -- AccountCreated / AccountValidated --> Notifications
    Tracker -- OperationCompleteIntegrationEvent --> Notifications
    Notes -. every operation .-> Tracker
    Security -. every operation .-> Tracker
    Notifications -. every operation .-> Tracker
```

A **bounded context** is one folder under `src/Contexts`, with one vocabulary (the same word means one thing inside it: an *account* in Security is a *recipient* in Notifications), one `module.local.ts`, and integration events as its only public surface. It is the unit you could deploy alone. Four of them here, each teaching what the others do not:

| Context | Teaches | Read |
|---|---|---|
| **Notes** | the canonical aggregate and everything around it: value object, events, commands, queries, read models, the full path from HTTP to a domain event | [`Note.ts`](src/Contexts/Notes/Domain/Note/Note.ts) first, then any handler |
| **Security** | a **domain service** (email uniqueness), **ports for technical concerns** (hashing, tokens), authentication as a middleware that only identifies and lets guards decide | [`AccountRegistration.ts`](src/Contexts/Security/Domain/Account/AccountRegistration.ts), [`LoginCommandHandler.ts`](src/Contexts/Security/Application/Commands/Login/LoginCommandHandler.ts) |
| **Notifications** | the **downstream** side: anti-corruption layers for three upstream contexts; an aggregate with a **child entity** (`DeliveryAttempt`); one port per delivery channel behind an application service | [`Notification.ts`](src/Contexts/Notifications/Domain/Notification/Notification.ts), [`NotificationDelivery.ts`](src/Contexts/Notifications/Application/Services/NotificationDelivery.ts), [`NoteSharedIntegrationEventHandler.ts`](src/Contexts/Notifications/Application/Events/NoteSharedIntegrationEventHandler.ts) |
| **Tracker** | a **projection**: a read model fed by the event stream, with no aggregate of its own, and the decorator that feeds it | [`OperationProjection.ts`](src/Contexts/Tracker/Application/Projections/OperationProjection.ts), [`TrackedEventBus.ts`](src/Contexts/Tracker/Infrastructure/TrackedEventBus.ts) |

Two trees stand beside the contexts, each layered like one. [`src/Architecture`](src/Architecture) holds the **building blocks** ([`Domain`](src/Architecture/Domain), [`Application`](src/Architecture/Application), [`Infrastructure`](src/Architecture/Infrastructure), [`Presentation`](src/Architecture/Presentation)): the mechanics of the architecture, which know no context and no vocabulary — not even the roles. [`src/SharedKernel`](src/SharedKernel) is the **shared kernel** in the DDD sense: the part of the domain model every context agrees on ([`Email`](src/SharedKernel/Domain/Email.ts), [`Role`](src/SharedKernel/Domain/Role.ts), [`requireSignedIn()`](src/SharedKernel/Application/Guards.ts)) and the [integration events](src/SharedKernel/Application/IntegrationEvents) that are the contracts between contexts. The building blocks never import the shared kernel; the shared kernel is built on them; every context may use both. ESLint holds all three statements.

## The rules, and how they are enforced

Every rule has a stable id, a reason, a remediation and says how it is held — in the contract's words (`linter`, `check`, `types`, `tests`, `review`, `evaluations`) and, below, in this language's: ESLint, `yarn check:conventions`, the type checker, a spec, review, the evaluations. The rules are the same in every language; the files that show them are this language's. Ask any of them: `yarn architecture rule CONC-OPTIMISTIC` (add `--json` for a tool).

<!-- generated from conventions/architecture.yaml (rules); edit the YAML, then run the conventions check with --write -->
| Rule | Enforced by |
| --- | --- |
| **ARCH-RELATIVE** — A relative import names a sibling file and nothing else; anything across directories goes through the path the import rules are written against. | ESLint, generated from `architecture.yaml` · [CLAUDE.md](CLAUDE.md) |
| **ARCH-INWARD** — Dependencies point inward and contexts stay apart — each file imports only what its row of the dependency table allows; there is no exception and none may be added. | ESLint, generated from `architecture.yaml` · [architecture.yaml](../conventions/architecture.yaml), [README.md](../conventions/README.md) |
| **ARCH-TREES** — The building blocks import nothing outside themselves, not even the shared kernel; the shared kernel imports the building blocks and no context. | ESLint, generated from `architecture.yaml` · [Architecture](src/Architecture), [SharedKernel](src/SharedKernel) |
| **ARCH-CONTEXT-DECLARED** — Every directory under the contexts tree is a context declared in the language's binding, holds only the declared layers and its wiring file. | `yarn check:conventions` · [README.md](../conventions/README.md) |
| **ARCH-MODULES-DATA** — A context's wiring is one file building a Module as data — its name, its commands, its queries, its domain event and integration event handlers; anything else it exposes is a named export of that file. No container, no builder, no service locator. | review (stated here, not yet mechanical) · [module.local.ts](src/Contexts/Notes/module.local.ts) |
| **ARCH-ONE-HANDLER** — A command has exactly one handler — the Module lists it once, with one handler, and every command a route or a policy builds is one the Module lists; a fact may have any number of subscribers. | `yarn check:conventions` · [0026-a-command-has-exactly-one-handler.md](../docs/adr/0026-a-command-has-exactly-one-handler.md), [module.local.ts](src/Contexts/Notes/module.local.ts) |
| **ARCH-EXECUTION-CONTEXT** — ExecutionContext carries what exists per request and nothing else — who is calling, the trace, the transaction, the bus, the logger. A mailer, a clock, a model client is a constructor dependency of the handler that needs it. | review (stated here, not yet mechanical) · [ExecutionContext.ts](src/Architecture/Application/ExecutionContext.ts) |
| **DOMAIN-RESULT** — A refused command or query is a failed Result value, never a thrown exception; throwing (or panicking) is for programming errors and corrupted state only. | a spec · [0001-result-instead-of-exceptions.md](../docs/adr/0001-result-instead-of-exceptions.md), [CommandHandler.spec.ts](src/Architecture/Application/CommandHandler.spec.ts) |
| **DOMAIN-RECORDS-EVENTS** — Only an aggregate root records domain events (`record(...)` inside a behaviour); handlers never construct one, they call `publishDomainEvents(aggregate, context)` after saving. | the type checker · [AggregateRoot.ts](src/Architecture/Domain/AggregateRoot.ts) |
| **DOMAIN-CREATE-VS-RECONSTITUTE** — `create()` / `register()` validates and records a creation event; `fromSnapshot()` records nothing and throws on corrupted data. | a spec · [0004-reconstitution-throws-on-corrupted-data.md](../docs/adr/0004-reconstitution-throws-on-corrupted-data.md), [Note.spec.ts](src/Contexts/Notes/Domain/Note/Note.spec.ts) |
| **DOMAIN-IDENTITY** — An aggregate generates its own identity (`Id.generate()` in `create()`). A repository loads and saves aggregates, and answers the facts a domain rule needs about the collection (`findByEmail`, `countByOwner`); it never hands out identities and never searches for a screen. Identity is born once — a thing first made in one context and taken up by another keeps the id it was born with; the integration event that announces it carries that id, and the receiving side builds its object on it instead of generating a new one, so the id a client was answered finds the thing in every context. | review (stated here, not yet mechanical) · [0002-identity-is-generated-by-the-domain.md](../docs/adr/0002-identity-is-generated-by-the-domain.md), [0033-identity-is-born-once-and-a-relationship-crossed-is-tested.md](../docs/adr/0033-identity-is-born-once-and-a-relationship-crossed-is-tested.md) |
| **DOMAIN-NON-DETERMINISM** — Time comes from the one clock the wiring passes (DOMAIN-ONE-CLOCK); identity is generated by the domain; anything else that is not a function of the business state (randomness, a model, a person, another system) lives behind a port named for what it decides, and its result is a plain value the aggregate validates and may refuse. | review (stated here, not yet mechanical) · [0007-non-determinism-enters-the-domain-as-a-value.md](../docs/adr/0007-non-determinism-enters-the-domain-as-a-value.md), [SuggestNoteTitleCommandHandler.ts](src/Contexts/Notes/Application/Commands/SuggestNoteTitle/SuggestNoteTitleCommandHandler.ts) |
| **DOMAIN-ONE-CLOCK** — An application has one now: a clock the wiring builds and passes to whatever decides or records a time — a command handler, an event handler, a job, an adapter, the bus — and that hands it to the domain as a parameter, always given; a domain method's time parameter has no default, and nothing but the building blocks' system clock reads the machine's time. | ESLint, generated from `architecture.yaml` · [0042-an-application-has-one-clock.md](../docs/adr/0042-an-application-has-one-clock.md), [Clock.ts](src/Architecture/Application/Clock.ts), [SystemClock.ts](src/Architecture/Infrastructure/Clock/SystemClock.ts), [LoginCommandHandler.ts](src/Contexts/Security/Application/Commands/Login/LoginCommandHandler.ts), [module.local.ts](src/Contexts/Security/module.local.ts), [eslint.config.js](eslint.config.js) |
| **EVENT-AFTER-COMMIT** — Domain events are made durable with the state they describe, in the same transaction (the outbox), and published from there after the commit — never before, and never from memory alone; a rolled-back transaction stores nothing and leaves the events on the aggregate; a fact a crash kept from being published is published on the next relay, so a subscriber may see a fact twice and the bus delivers a message it already delivered once only; a reaction runs in a transaction of its own, and what it saves and what it publishes are made durable and published the same way. | a spec · [0003-publish-domain-events-after-commit.md](../docs/adr/0003-publish-domain-events-after-commit.md), [0030-a-reaction-is-a-transaction-of-its-own.md](../docs/adr/0030-a-reaction-is-a-transaction-of-its-own.md), [0024-events-are-durable-before-they-are-published.md](../docs/adr/0024-events-are-durable-before-they-are-published.md), [DomainEvents.spec.ts](src/Architecture/Application/DomainEvents.spec.ts), [InMemoryEventBus.spec.ts](src/Architecture/Infrastructure/EventBus/InMemoryEventBus.spec.ts) |
| **QUERY-READ-MODELS** — Queries return read models, repositories return aggregates; never the other way. | the type checker · [0005-queries-return-read-models-not-aggregates.md](../docs/adr/0005-queries-return-read-models-not-aggregates.md) |
| **CTX-CONTRACTS** — Contexts talk in two ways only — integration events published in the shared kernel, and ports the asking side owns, answered by an adapter over the other context's read model; a context's Domain never imports another context. | ESLint, generated from `architecture.yaml` · [0006-integration-events-and-owned-ports-are-the-contracts-between-contexts.md](../docs/adr/0006-integration-events-and-owned-ports-are-the-contracts-between-contexts.md) |
| **CONC-OPTIMISTIC** — An aggregate carries the version it was read at and never changes it; `save()` stores version + 1 and refuses an aggregate that is no longer at the stored version with a ConcurrencyConflictException; the command handler then re-reads and re-decides in a new transaction, up to three attempts, and the third conflict is the operation's refusal. | a spec · [0008-optimistic-concurrency-on-the-aggregate.md](../docs/adr/0008-optimistic-concurrency-on-the-aggregate.md), [0025-a-conflict-is-retried-from-a-fresh-read-then-refused.md](../docs/adr/0025-a-conflict-is-retried-from-a-fresh-read-then-refused.md), [NotePersistence.contract.spec.ts](src/Contexts/Notes/Infrastructure/NotePersistence.contract.spec.ts), [CommandHandler.spec.ts](src/Architecture/Application/CommandHandler.spec.ts) |
| **ARCH-MAP-IS-REAL** — Every file the concept map names exists, every documentation link resolves, every decision record has a number of its own and the index rendered from the records lists it, nothing silences the linter, and the generated import rules refuse and allow what the probes say. | `yarn check:conventions` · [concepts.yaml](../conventions/concepts.yaml), [check.ts](../tools/src/check.ts) |
| **ARCH-LEARNABLE** — A newcomer, or an agent, can add a feature in the right shape from the documentation alone. | fresh-agent evaluations · [README.md](../docs/evaluations/README.md) |
| **ARCH-ONE-CONTRACT** — Every language the reference is written in is held to this file — the same layers, the same rules under the same ids, the same HTTP grammar — through a binding that says where its trees are and which file shows each concept; a language never carries a rule of its own. | `yarn check:conventions` · [0011-one-reference-several-languages.md](../docs/adr/0011-one-reference-several-languages.md), [README.md](../conventions/README.md) |
| **API-ONE-SURFACE** — Every language answers the same HTTP API — the same routes, status codes, body shapes and public names — so one black-box scenario, run against each server, passes unchanged; the public name of an operation is its intent or its fact without the suffix of its kind (`ShareNote`, `NoteShared`). | a spec · [0016-one-api-for-every-language.md](../docs/adr/0016-one-api-for-every-language.md), [0041-an-operation-read-is-in-the-contract.md](../docs/adr/0041-an-operation-read-is-in-the-contract.md), [OperationProjection.ts](src/Contexts/Tracker/Application/Projections/OperationProjection.ts), [operation.routes.e2e.spec.ts](src/Contexts/Tracker/Presentation/API/REST/Routes/operation.routes.e2e.spec.ts) |
| **API-BODY-SHAPE** — A command's request body is refused by the transport for its shape only — a field missing or of the wrong type answers 400; whether a value is allowed (one of a list, a format, a length, a range, a count) is the domain's to decide, and its refusal is the operation's ERROR behind the 202, named by the rule's exception. | a spec · [0032-a-command-body-is-refused-for-its-shape-only.md](../docs/adr/0032-a-command-body-is-refused-for-its-shape-only.md), [eslint.config.js](eslint.config.js), [notification.routes.schema.ts](src/Contexts/Notifications/Presentation/API/REST/Routes/notification.routes.schema.ts), [DeliveryStrategy.ts](src/Contexts/Notifications/Domain/Notification/DeliveryStrategy.ts) |
| **API-CALLER-AT-TRANSPORT** — A command whose outcome is read later (answered 202 with an operation) needs a signed-in caller unless its handler says, once, that anyone may ask for it, and so does a use case of a profile that answers every command at once unless its definition says so; the transport refuses a missing caller at once with 401, before anything is published or run, in the one helper every such route calls. A query that needs a caller and has none answers 401 too, 403 is for a signed-in caller the rule refuses, and any other command answered at once keeps its own 4xx; the handler still asks for its caller's id and the aggregate, or the decision, still decides what that caller may do. | a spec · [0039-a-command-whose-outcome-is-read-later-needs-a-caller-at-the-transport.md](../docs/adr/0039-a-command-whose-outcome-is-read-later-needs-a-caller-at-the-transport.md), [AcceptCommand.ts](src/Architecture/Presentation/AcceptCommand.ts), [eslint.config.js](eslint.config.js), [scenario.mjs](../api/scenario.mjs) |
| **CTX-MAP-DECLARED** — Every relationship between two contexts is declared once in the context map, with the strategic pattern it follows, the mechanism that carries it and why; the contracts it carries are read from the code, and the check refuses a link in the code the map does not declare and a declared relationship nothing in the code carries, unless it is declared `planned` — decided before the code that carries it. | `yarn check:conventions` · [0019-the-domain-is-data.md](../docs/adr/0019-the-domain-is-data.md), [0028-a-relationship-is-decided-before-its-code.md](../docs/adr/0028-a-relationship-is-decided-before-its-code.md), [README.md](../conventions/README.md), [domain.ts](../tools/src/domain.ts) |
| **CTX-PUBLISHED-LANGUAGE** — Every integration event is declared once in the published language, with the context that publishes it (or the contexts, when several keep one payload), the thing it announces when it announces one, and the payload of each version it was published in; every language's code carries the last version, field for field, and the check holds each inventory to it; a version once merged is changed only by an added optional field — a field removed, renamed or retyped is a new version, and the gate refuses the change in place; an event that announces a thing carries the id it was born with. | `yarn check:conventions` · [0044-integration-events-are-a-published-language-declared-once.md](../docs/adr/0044-integration-events-are-a-published-language-declared-once.md), [README.md](../conventions/README.md), [integration-events.yaml](../conventions/integration-events.yaml), [NoteIntegrationEvents.ts](src/SharedKernel/Application/IntegrationEvents/NoteIntegrationEvents.ts), [TrackerIntegrationEvents.ts](src/SharedKernel/Application/IntegrationEvents/TrackerIntegrationEvents.ts), [published-language.ts](../tools/src/published-language.ts) |
| **DOMAIN-RULE-NAMED** — Every refusal a context's domain can return is declared once in the rule register, by its public name, with the context that decides it, the rule in the business's words and where it was decided; the code returns it as that context's exception and at least one test of that context names it; the check refuses a refusal no rule names, a rule no code returns and a rule no test names, and holds nothing where there is no register. | `yarn check:conventions` · [0046-a-rule-is-a-named-unit-with-its-origin-and-its-evidence.md](../docs/adr/0046-a-rule-is-a-named-unit-with-its-origin-and-its-evidence.md), [README.md](../conventions/README.md), [rules.yaml](../conventions/rules.yaml), [NoteExceptions.ts](src/Contexts/Notes/Domain/Note/NoteExceptions.ts), [rule-register.ts](../tools/src/rule-register.ts) |
| **ARCH-ONE-APPLICATION** — Every language's tree says the same application, in words every language shares — the commands of each context with who may call them, their route, the aggregate they reach and the events it records; the queries; the domain events; the policies and what they publish or reach; the links between contexts; each language's tool writes that inventory from its own tree, and the check holds the inventories equal. | `yarn check:conventions` · [0021-one-application-every-language-writes-the-same-inventory.md](../docs/adr/0021-one-application-every-language-writes-the-same-inventory.md), [README.md](../conventions/README.md), [inventory.ts](../tools/src/inventory.ts) |
| **ARCH-COMPAT-ROUTE** — A compatibility route — the legacy's wire a migrated application serves while its clients move to the contract's grammar — lives in the transport and nowhere else, is declared in the language's binding under `migration` with the one command or query of the inventory it stands for and the condition of its retirement, waits for the outcome with the awaited operation and answers the legacy's shape; under `api: native` none is declared, and nothing outside the transport waits for an operation. | `yarn check:conventions` · [0036-a-migrated-application-keeps-its-behaviour-and-chooses-its-wire.md](../docs/adr/0036-a-migrated-application-keeps-its-behaviour-and-chooses-its-wire.md), [README.md](../conventions/README.md) |
<!-- end generated -->

### Who may import whom

The dependency table, per layer. `own` is the file's own context, `architecture` the building blocks, `kernel` the shared kernel, `others` any other context; anything not listed is refused, and the refusal names the rule.

<!-- generated from conventions/architecture.yaml (dependencies); edit the YAML, then run the conventions check with --write -->
| A file in… | may import | Rule |
| --- | --- | --- |
| Domain | `own.Domain`, `architecture.Domain`, `kernel.Domain` | ARCH-DOMAIN |
| Application | `own.Domain`, `own.Application`, `architecture.Domain`, `architecture.Application`, `kernel.Domain`, `kernel.Application` | ARCH-APPLICATION |
| Application specs | `own.Infrastructure`, `architecture.Infrastructure` | ARCH-APPLICATION-SPECS |
| Infrastructure | `own.Domain`, `own.Application`, `own.Infrastructure`, `architecture.Domain`, `architecture.Application`, `architecture.Infrastructure`, `kernel.Domain`, `kernel.Application`, `others.Domain`, `libraries` | ARCH-INFRASTRUCTURE |
| Presentation | `own.Domain`, `own.Application`, `own.Presentation`, `architecture.Domain`, `architecture.Application`, `architecture.Presentation`, `kernel.Domain`, `kernel.Application`, `libraries` | ARCH-PRESENTATION |
| wiring_file | `own.*`, `architecture.*`, `kernel.*`, `others.wiring`, `bootstrap`, `libraries` | ARCH-WIRING |
| e2e_specs | `bootstrap`, `libraries` | ARCH-E2E |
<!-- end generated -->

## The architecture contract

The contract under [`conventions/`](../conventions/README.md) — `architecture.yaml` and `concepts.yaml`, shared with every language, and `typescript.yaml`, this language's binding — is the source of truth this page is rendered from, and a machine interface for tools and coding agents. Paths are printed from the repository root (`typescript/src/…`); a path typed on the command line is read from where you are, so `src/…` from here names the same file. The tooling is the repository's, at the root ([`tools/`](../tools/README.md), `yarn install` once there); the three scripts here delegate to it:

```bash
yarn architecture inspect                      # contexts, trees, layers, how much of everything
yarn architecture rules | concepts | verbs | checklists        # the lists
yarn architecture rule ARCH-DOMAIN             # statement, why, remediation, references
yarn architecture concept aggregate-root       # canonical files, rules, decisions
yarn architecture verb remove                  # which HTTP verb and path shape a use case takes, and when
yarn architecture checklist aggregate          # what a new one is made of; `place aggregate` for the path alone
yarn architecture can-import src/Contexts/Notes/Domain/Note/Note.ts fastify   # asks ESLint, names the rule
yarn architecture mode feature                                               # did this change leave the architecture alone?
yarn architecture mode architecture                                          # does it record the decision it makes?
yarn architecture plan validate conventions/plans/share-a-note.yaml           # is this intended change legal?
yarn architecture plan explain  conventions/plans/share-a-note.yaml           # the files, rules and examples it implies
yarn architecture create ../my-app [--language python]                       # a new application with this architecture and none of this business
```

Working here with a coding agent uses the same commands: [`.claude/skills/feature/SKILL.md`](../.claude/skills/feature/SKILL.md) is the order of operations — ask the contract for the shape, follow the canonical example, prove the change with `mode feature` and the six checks — and [`.claude/agents/feature-author.md`](../.claude/agents/feature-author.md) is a subagent bound to that mode, told to report what it needed rather than work around it. There is no MCP server and no plugin: `--json` on every command is the interface, and a second one would be a second thing to drift.

`create` ([ADR 10](../docs/adr/0010-a-new-application-is-copied-not-templated.md)) is the contract used to start something. It copies what exists — the building blocks with their specs, the shared kernel's model, the configuration — and renders the new README, CLAUDE.md and `conventions/` from the same contract that renders this page, with every reference to a file it did not copy removed. It templates nothing, so it cannot drift from the reference, and it gives no business, because copying someone else's business is how a reference implementation becomes a framework. What it gives besides the architecture is plumbing every asynchronous application needs ([ADR 27](../docs/adr/0027-a-created-application-starts-with-the-tracker.md)): the Tracker, which a client follows a command's `202` at, the transport ([`FastifyApplication.ts`](src/Bootstrap/Fastify/FastifyApplication.ts)), and the composition root that serves them ([`Starter/createApplication.ts`](src/Bootstrap/Starter/createApplication.ts), copied in place of this one, with its end-to-end suite). What you get is a server that answers on its first run, `src/Contexts` with the Tracker alone, every rule, the linter that enforces them and the six checks, green on the first run; the new application is a repository of one language, with the contract and the binding beside the code, and the tooling as a dependency (`clean-ddd`) rather than a copy ([ADR 23](../docs/adr/0023-the-tooling-lives-at-the-root-and-ships-as-a-package.md)).

Two **modes** say which rules a change is being held to, against a diff rather than the tree ([ADR 9](../docs/adr/0009-work-is-done-in-one-of-two-modes.md)): `mode feature` refuses any change to the building blocks, the shared kernel, the conventions, the decisions or the tools — if a feature seems to need one, that is the finding, not a detour — and `mode architecture` allows them and asks for the ADR that explains them. Neither is a CI gate; they are for whoever has agreed to work under a constraint, and the evaluation protocol now uses the first instead of trusting a report.

A **feature plan** is what someone intends to change, written before writing it, in the contract's own words ([`conventions/plans/share-a-note.yaml`](../conventions/plans/share-a-note.yaml) describes a feature that exists, so the check can hold it). `plan validate` answers whether the shape is legal — a declared context, known kinds, a route whose method matches its intent, a cross-context strategy that is one of the two, nothing new where something already exists — and `plan explain` expands it into the files to write, with each checklist's placeholders filled with the plan's own names, the canonical examples to copy, and the rules the work is bound by. It generates no code.

Every command takes `--json`: valid JSON only, a `schemaVersion`, a structured error and a non-zero status for an unknown id. `yarn check:conventions` validates the contract itself (unique ids, references that exist, concepts naming rules that exist) before checking the tree against it.


## Layout of a context

```
Contexts/Notes/
├── Domain/Note/                 the model: no logging, no HTTP, no persistence
│   ├── Note.ts                  aggregate root
│   ├── NoteTitle.ts             value object
│   ├── NoteStatus.ts            lifecycle
│   ├── Events/NoteEvents.ts     domain events
│   ├── NoteExceptions.ts        broken rules, in business words
│   ├── DTOs.ts                  the snapshot shape
│   └── Ports/                   INoteRepository (write), INoteQueries (read models)
├── Application/                 (a context with no Domain, like Tracker, keeps its Ports/ and ReadModel/ here)
│   ├── Commands/<UseCase>/      command + handler
│   ├── Queries/<UseCase>/       query handler
│   ├── Events/                  reactions to domain events (incl. translation to integration events)
│   └── Services/                application services, when several entry points share a use case
├── Infrastructure/              implementations of the ports
├── Presentation/                controllers, routes + schemas, presenters
└── module.local.ts              wiring: handlers ↔ infrastructure, for the "local" environment
```

## Running it

Requires Node ≥ 24 (`.nvmrc` says 24; Jest needs 24.9 or later to load the ESM-only packages Fastify now depends on). Everything runs from this directory.

```bash
cd typescript
nvm use
yarn install
yarn start:dev          # http://localhost:10000, Swagger UI at /v1/docs
```

An administrator is seeded only when `ADMIN_IDENTIFIER` and `ADMIN_PASSWORD` are both set, in the environment or in a `.env` file. There is no default: known credentials would open every deployment that forgot them. The test run sets its own, in `jest.config.js`.

```bash
yarn check:conventions  # the tree matches conventions/architecture.yaml, the README map names real files
yarn format:check       # prettier, as CI runs it
yarn typecheck          # tsc --noEmit
yarn lint               # eslint, including the layer-boundary rules
yarn test:units         # every *.spec.ts except the e2e ones
yarn test:e2e           # each suite boots its own application on a free port, with fresh stores; no server to start
yarn test               # both
node ../api/scenario.mjs http://127.0.0.1:10000   # the API every language answers, walked against a running server
```

`yarn build` bundles the server with [`deployments/build.js`](deployments/build.js); the Docker and Kubernetes files next to it are described in [`deployments/README.md`](deployments/README.md). They are not part of the reference architecture.

## Vocabulary

The words this README uses, in one line each, with the file that shows them. Where a word has several meanings in the literature, this is the one used here.

<!-- generated from conventions/concepts.yaml (vocabulary); edit the YAML, then run the conventions check with --write -->
| Word | Here it means | See |
| --- | --- | --- |
| Building blocks | the mechanics every context is written with (Entity, AggregateRoot, ValueObject, Result, the handlers, the bus); they know no context and no vocabulary, not even the roles | [`src/Architecture`](src/Architecture) |
| Shared kernel | the part of the domain model every context agrees on — Email, Role, who counts as signed in, and the integration events; not the base classes, which is what the word is often misused for | [`src/SharedKernel`](src/SharedKernel) |
| Bounded context | a folder with its own vocabulary and wiring, talking to others through integration events and ports it owns only; its purpose, its language and its relationships are in the domain map | [`src/Contexts`](src/Contexts) |
| Aggregate (root) | the object that owns a consistency boundary: every change goes through one of its behaviours, which checks the invariants and records an event | [`Note.ts`](src/Contexts/Notes/Domain/Note/Note.ts) |
| Entity | an object with an identity that outlives its attributes | [`Entity.ts`](src/Architecture/Domain/Entity.ts), [`DeliveryAttempt.ts`](src/Contexts/Notifications/Domain/Notification/DeliveryAttempt.ts) |
| Value object | an object without identity, compared by value, valid from the moment it exists | [`NoteTitle.ts`](src/Contexts/Notes/Domain/Note/NoteTitle.ts) |
| Invariant | a rule that must hold after every change of an aggregate | `shareWith()` in [`Note.ts`](src/Contexts/Notes/Domain/Note/Note.ts) |
| Domain event | a fact, in the past tense, recorded by an aggregate for the rest of the system | [`NoteEvents.ts`](src/Contexts/Notes/Domain/Note/Events/NoteEvents.ts) |
| Integration event | a fact restated as a published contract for other contexts | [`NoteIntegrationEvents.ts`](src/SharedKernel/Application/IntegrationEvents/NoteIntegrationEvents.ts) |
| Command | a request that something happen; one handler; may be refused | [`ShareNoteCommandEvent.ts`](src/Contexts/Notes/Application/Commands/ShareNote/ShareNoteCommandEvent.ts) |
| Query | a question; answered from a read model; changes nothing | [`GetNoteQueryHandler.ts`](src/Contexts/Notes/Application/Queries/GetNote/GetNoteQueryHandler.ts) |
| Read model | a shape built for reading, not an aggregate | [`INoteQueries.ts`](src/Contexts/Notes/Domain/Note/Ports/INoteQueries.ts) |
| Projection | a read model fed by events | [`OperationProjection.ts`](src/Contexts/Tracker/Application/Projections/OperationProjection.ts) |
| Port | an interface the domain or the application declares in its own words, for something outside | [`INoteRepository.ts`](src/Contexts/Notes/Domain/Note/Ports/INoteRepository.ts), [`IAccountDirectory.ts`](src/Contexts/Notes/Domain/Note/Ports/IAccountDirectory.ts) |
| Adapter | the implementation of a port, in the infrastructure | [`InMemoryNoteRepository.ts`](src/Contexts/Notes/Infrastructure/Repositories/InMemoryNoteRepository.ts), [`SecurityAccountDirectory.ts`](src/Contexts/Notes/Infrastructure/Directories/SecurityAccountDirectory.ts) |
| Repository | the port that loads and saves one aggregate by identity | [`INoteRepository.ts`](src/Contexts/Notes/Domain/Note/Ports/INoteRepository.ts) |
| Domain service | a business rule that spans several aggregates or needs a port | [`AccountRegistration.ts`](src/Contexts/Security/Domain/Account/AccountRegistration.ts), [`NoteSharing.ts`](src/Contexts/Notes/Domain/Note/NoteSharing.ts) |
| Application service | orchestration shared by several entry points; no rule of its own | [`NotificationDelivery.ts`](src/Contexts/Notifications/Application/Services/NotificationDelivery.ts) |
| Anti-corruption layer | the handler that translates a foreign contract into local terms | [`NoteSharedIntegrationEventHandler.ts`](src/Contexts/Notifications/Application/Events/NoteSharedIntegrationEventHandler.ts) |
| Snapshot | the plain shape of an aggregate that crosses to the infrastructure | [`DTOs.ts`](src/Contexts/Notes/Domain/Note/DTOs.ts) |
| Operation | the handle a client gets for a command: its status and outcome. The Tracker records one for every message on the bus, events included, so a trace shows what a command set off | [`Operation.ts`](src/Architecture/Application/Operation.ts) |
| Composition root | the one file that knows every context and builds the application | [`createApplication.ts`](src/Bootstrap/Fastify/createApplication.ts) |
<!-- end generated -->

## Decisions

Non-obvious choices are recorded as short ADRs in [`docs/adr`](../docs/adr):

1. [Result instead of exceptions for expected failures](../docs/adr/0001-result-instead-of-exceptions.md)
2. [Identity is generated by the domain](../docs/adr/0002-identity-is-generated-by-the-domain.md)
3. [Domain events are published after the transaction commits](../docs/adr/0003-publish-domain-events-after-commit.md)
4. [Reconstitution throws on corrupted data](../docs/adr/0004-reconstitution-throws-on-corrupted-data.md)
5. [Queries return read models, not aggregates](../docs/adr/0005-queries-return-read-models-not-aggregates.md)
6. [Integration events, and ports the asking side owns, are the only contracts between contexts](../docs/adr/0006-integration-events-and-owned-ports-are-the-contracts-between-contexts.md)
7. [Non-determinism enters the domain as a value](../docs/adr/0007-non-determinism-enters-the-domain-as-a-value.md)
8. [Optimistic concurrency on the aggregate](../docs/adr/0008-optimistic-concurrency-on-the-aggregate.md)
9. [Work is done in one of two modes](../docs/adr/0009-work-is-done-in-one-of-two-modes.md)
10. [A new application is copied from the reference, not templated](../docs/adr/0010-a-new-application-is-copied-not-templated.md)
11. [One reference, several languages: a shared contract, a binding per language](../docs/adr/0011-one-reference-several-languages.md)
12. [In Rust, a layer is a crate, and the dependency table is its dependencies](../docs/adr/0012-in-rust-a-layer-is-a-crate.md)
13. [In Rust, the bus routes type-erased events by name, and a handler is a trait with a provided `handle()`](../docs/adr/0013-in-rust-the-bus-routes-by-name-and-a-handler-is-a-trait.md)

In TypeScript the decisions land as written: a `Result` is a class of the building blocks, a `throw` is a JavaScript throw, and the dependency table is held by ESLint. Where another language's idiom changes that, its README says so.

## What is deliberately not here

Each of these is real vocabulary, and each would turn the building blocks back into a framework. The ADRs say when you would add them.

- **A DI container.** `module.local.ts` is the container: `new` and constructor arguments.
- **An ORM or a database server.** The ports are the seam: the in-memory adapters are wired, the SQLite ones ([`SqliteNoteRepository.ts`](src/Contexts/Notes/Infrastructure/Repositories/SqliteNoteRepository.ts)) prove that a real store fits behind the same interfaces, and one contract test holds both. A third adapter is a new line in that test, not a new pattern.
- **A message broker, idempotent commands.** The outbox and the inbox *are* here since [ADR 24](../docs/adr/0024-events-are-durable-before-they-are-published.md) — the events are made durable with the state at commit ([`InMemoryOutbox.ts`](src/Architecture/Infrastructure/Outbox/InMemoryOutbox.ts)), relayed after it, and the bus delivers a message once per subscriber ([`InMemoryEventBus.ts`](src/Architecture/Infrastructure/EventBus/InMemoryEventBus.ts)) — but the relay and the bus stay in the process: a broker is the day messages cross a process boundary, and the ports would not change. A command arrives once because it arrives over HTTP.
- **A generic Saga / process manager.** The Security → Notifications validation flow is a process; it is expressed as two handlers, not a library.
- **Specification pattern, versioned events, merge-on-conflict.** Add them when a real case asks for them, next to the aggregate that needs them. (Optimistic concurrency *is* here since [ADR 8](../docs/adr/0008-optimistic-concurrency-on-the-aggregate.md), and a conflict is re-read and re-decided by the handler, three times, since [ADR 25](../docs/adr/0025-a-conflict-is-retried-from-a-fresh-read-then-refused.md); it is never merged.)

## Known gaps

- **No SQLite outbox yet.** The SQLite adapters ([`SqliteNoteRepository.ts`](src/Contexts/Notes/Infrastructure/Repositories/SqliteNoteRepository.ts)) write outside the in-memory unit of work, so the outbox of [ADR 24](../docs/adr/0024-events-are-durable-before-they-are-published.md) has one adapter, the in-memory one. The day a SQLite unit of work spans the notes table and an outbox table, the port gets its second adapter and a contract spec holds both.
- **In-memory transactions are not isolated from one another.** `InMemoryUnitOfWork` rolls back by restoring a snapshot of each store, so a rollback undoes every write made since that transaction began, including another request's. Making it undo *only its own* writes needs the store to know which request is writing, and that needs request-scoped context propagation (`AsyncLocalStorage`) — machinery this reference declines, so the honest statement is that the in-memory stores give you a transaction *boundary* and not isolation. It was tried and reverted for that reason; a database adapter has the undo log and the isolation, and the same four methods of [ADR 3](../docs/adr/0003-publish-domain-events-after-commit.md) become real.
- **A refused command that must leave a trace** (a wrong password counted towards a lockout) has no canonical example. [CLAUDE.md](CLAUDE.md) says how it should be shaped; the evaluation branch [`eval/account-lockout`](https://github.com/jgaNet/clean-ddd/tree/eval/account-lockout) is the candidate, found by [an evaluation](../docs/evaluations/2026-09-29-account-lockout.md).

When a gap appears, it is listed here with what would fix it, rather than hidden; the previous entries (a shared unit of work, a login answering `200`, e2e suites sharing one server, `shareWith()` not checking the recipient) each became a pull request.


## License

MIT
