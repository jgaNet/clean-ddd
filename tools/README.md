# The tooling: `clean-ddd`

The architecture of this repository is data ([`conventions/`](../conventions/README.md)); this is the tool that reads it. One package at the root, written in TypeScript and published to npm as [`clean-ddd`](https://www.npmjs.com/package/clean-ddd), so that the same commands answer here, from any language's directory, and in any repository that holds a `conventions/` directory — an application `clean-ddd create` made, for one.

## Here

```bash
yarn install                        # once, at the root (Node ≥ 22; .nvmrc says 24)
yarn architecture <command>         # ask the contract, the domain, the storm, the inventory (below)
yarn check:conventions              # the conventions and the code agree, in every language and every document
yarn conventions:write              # regenerate what the check holds: the rendered blocks, the storm, the inventory
yarn test | lint | typecheck | format:check | build   # the tooling's own checks, as CI runs them
```

From a language's directory the same scripts answer for that language: `yarn --cwd .. architecture checklist command` typed in `rust/` answers in Rust, `--language go` names one explicitly. `typescript/` keeps `yarn architecture`, `yarn check:conventions` and `yarn conventions:write` as scripts that delegate here, so its guide's loop is unchanged.

## Anywhere

```bash
npx clean-ddd create my-app                     # a new TypeScript application on this architecture, with none of this business
cd my-app && yarn install
yarn check:conventions                          # = clean-ddd check: the contract is sound, the tree matches it, the documents are rendered from it
yarn architecture checklist context             # = clean-ddd checklist context

npx clean-ddd create my-app --profile lite      # the same, its contexts held to the Lite profile (TypeScript only; ADR 40)
cd my-app && yarn install && yarn check:conventions

npx clean-ddd create my-app --language python   # the same, in Python: the building blocks, the shared kernel, the conventions tool
cd my-app && uv sync
uv run python -m tools.conventions && npx clean-ddd check   # the tree and the imports by the language's tool; the contract and the documents by this one

npx clean-ddd create my-app --language go       # the same, in Go: the module path is the application's name, in every import
cd my-app && go mod tidy
go run ./tools/conventions && npx clean-ddd check

npx clean-ddd create my-app --language rust     # the same, in Rust: a workspace of the copied crates
cd my-app && cargo build
cargo run -p conventions && npx clean-ddd check
```

What `create` copies and writes for a language is data in its binding (`create:` in `conventions/<language>.yaml`: the files copied as they are or under another name (`{ from, to }`), the folder the integration events go in, the manifest to rewrite, the dependencies to keep, the first commands); a language whose binding has no such section is refused with that sentence. Every language of the reference has one. The generated application depends on `clean-ddd` rather than carrying a copy of the tooling ([ADR 23](../docs/adr/0023-the-tooling-lives-at-the-root-and-ships-as-a-package.md)): `yarn upgrade clean-ddd` is how its tooling keeps up. Its building blocks are a copy made once, and nothing upgrades them yet: `pack` lists those that differ from the package's ([phase 3 of the flow](../docs/evaluations/2026-10-30-flow-phase-3.md)). The package carries, beside the CLI, the files `create` copies — the building blocks, the shared kernel's model, the configuration, the contract — taken from this repository at build time, so a created application is the reference's own files, never a template. A created application starts with the Tracker — the context a client follows a command's `202` at, whose subdomain is generic — and the composition root that serves it, a file of the reference copied in place of the reference's own ([ADR 27](../docs/adr/0027-a-created-application-starts-with-the-tracker.md)); its context map (`conventions/domain.yaml`) describes the Tracker as the reference does, with a `conventions/storms/` directory beside it, so that the check holds the first relationship between two contexts to a declared decision (CTX-MAP-DECLARED) — in a TypeScript application against the tree, in another language against the links its own tool writes in the inventory ([RFC 0001](../docs/rfc/0001-architecture-aware-multi-agent-flow.md), question 1). Its published language (`conventions/integration-events.yaml`) declares the events of the contexts it starts with (the Tracker's `OperationComplete`; none in a Lite application), so that the check holds the payload of every event the application publishes to the version declared there (CTX-PUBLISHED-LANGUAGE, [ADR 44](../docs/adr/0044-integration-events-are-a-published-language-declared-once.md)) — in TypeScript read from the tree, in another language from the inventory its own tool writes. With `--rules` (TypeScript first), it also writes a rule register (`conventions/rules.yaml`), with the rules of the contexts it starts with (none of the Tracker's), and its guide and its command checklists say that a new refusal is named there first; the check then holds every refusal the tree returns to a rule, and every rule to its exception and a test that names it (DOMAIN-RULE-NAMED, [ADR 46](../docs/adr/0046-a-rule-is-a-named-unit-with-its-origin-and-its-evidence.md)). Without it, nothing of the register is written or said. A TypeScript application also starts with its API as data (`api/1-the-api.yaml`, the operation generated from the contract's `http.operation`): its end-to-end client holds every answer to the fragments of `api/`, composed by this package (`clean-ddd/api`), and the check refuses an `api/` that does not compose (API-ONE-SURFACE, [ADR 45](../docs/adr/0045-a-created-application-holds-its-api-as-data.md)).

The API is the same module the CLI uses: `import { loadArchitectureContract, inspectEventStorm } from 'clean-ddd'`.

## The commands

```
clean-ddd inspect                 what the contract holds, for this language
clean-ddd rules | concepts | verbs | checklists      the lists
clean-ddd profiles                the floor, the profiles and their mechanisms, the profiles this language holds, the profile of
                                  each context and what a fired trigger brings into it (ADR 40); --json for the matrix
clean-ddd rule <ID>               one rule: statement, why, remediation, references, the file that shows it
clean-ddd concept <id>            one concept: canonical file, rules, decisions
clean-ddd verb <intent>           which HTTP verb and path shape a use case takes
clean-ddd checklist <kind>        what a new aggregate, value object, command … is made of; place <kind> for the path
clean-ddd can-import <file> <specifier> …   would the language's linter allow it, and which rule says
clean-ddd domain                  the subdomains and the context map, its contracts read from the code
clean-ddd context <id>            one bounded context: purpose, language, what it depends on, who depends on it
clean-ddd storm [<context>]       the event storm read from the code (--markdown, --svg for the board)
clean-ddd storm validate <file>   an expected storm, against the contract, the map and the code
clean-ddd storm decisions [--about <words>]   the hot spots every storm decided or left open, to read before deciding again
clean-ddd storm --expect <file>   what the code still owes an expected storm; --markdown, --svg overlay the board
clean-ddd inventory [<language>]  what the tree says the application is; with a language, where its inventory differs
clean-ddd plan validate|explain <file>      a feature plan, before the code
clean-ddd mode feature|architecture [--base <ref>|--base working]   which rules this change is held to
clean-ddd affected [--base <ref>] [--run]   the end-to-end tests this change reaches: a changed context's, the tests of
                                  the contexts directly downstream that name it or a contract the relationship carries,
                                  the relationship's test upstream, a changed test, or everything when any other file of
                                  the language's tree changed (ADR 49); --run runs them with the binding's
                                  relationship_tests.run, from the language's directory
clean-ddd gate [--base <ref>]      is this change done: the feature mode, the conventions check and the language's
                                  `checks`, one verdict; --json for a script, exit 1 when it fails; --mode architecture
                                  holds an architecture task instead (it may touch the architecture, and records an ADR);
                                  --fix does the bookkeeping first (a carried storm marked done, stale documents rendered)
clean-ddd pack --plan <file>      one slice of a feature: what is its own to write, what another slice writes, the frozen
                                  contracts, the storm's part, the files that show each shape (from the bundled reference
                                  when the project has none yet, with the project's building blocks that differ from
                                  the ones those examples are written against); --json for a driver
clean-ddd strategy --storm <file> [--priority cost|time] [--contract-minutes <n>]   one agent or a fan-out by context
                                  for this feature, from what phase 4 of the flow measured, with its inputs and the
                                  architecture task it needs first; --json for a driver to log beside its run
clean-ddd create <dir> [--name <app>] [--language <id>] [--profile lite] [--rules]   a new application on this architecture,
                                  in that language; --profile lite holds its contexts to Lite (below); --rules gives it a
                                  rule register (ADR 46)
clean-ddd knowledge <name> [--full] [--root <dir>]   one command, query, domain or integration event, rule, aggregate or context:
                                  what it is, its files, the rules it can refuse with, its tests, the documents that cite it,
                                  the contracts it crosses, every edge derived or declared (below)
clean-ddd adr next | new "<title>"   the next decision's number; a new record under that number, its four sections and
                                  the index with it (ADR 50) — the check refuses two records of one number
clean-ddd register published-language | rules [--write]   the register a tree that predates it starts from, drafted
                                  from the tree: every integration event it publishes as version 1, or every refusal it
                                  returns with its statement to write (ADR 51); never over a register that exists
clean-ddd check [--write]         the conventions check; --write regenerates what it holds
```

Every command takes `--json` (valid JSON only, a structured error and exit 1 on an unknown id), `--language <id>`, and `--profile <id>`, which answers as a context held to that profile reads the contract — its grammar's verbs, the checklists its binding gives it — and is the binding's `default_profile` when it says one (an application created Lite). Paths are printed relative to the repository root — the nearest directory at or above where the command was typed that holds `conventions/` — and a path typed on the command line is read from where it was typed.

## The knowledge query

`clean-ddd knowledge <name>` is the read-only query of [RFC 0006](../docs/rfc/0006-software-knowledge-as-a-projection.md) (K3): one answer about a thing named by its public name — a command (`ShareNote`), a query, a domain event, an integration event (`NoteShared`), a rule, the refusal a client reads (`NoteAlreadyShared`), an aggregate or a context — over what the tooling already loads: the storm read from the code, the rule register ([ADR 46](../docs/adr/0046-a-rule-is-a-named-unit-with-its-origin-and-its-evidence.md)), the published language, the domain map. For a command it says its context, actor, route, aggregate, the events it records and the policies that react; its files (handler, command, aggregate, controller, routes, wiring); the rules it can refuse with, each with its statement and origin and the tests that name it; the tests that name it or call its route; the ADRs, storms, plans and `api/` fragments that cite it; the contracts it crosses, an integration event with its payload, a port it owns, each with the relationship the map declares. Every edge is tagged `derived` (read from the code) or `declared` (written under `conventions/`), with the repository-relative file it was read from; a citation is a document that names it, found by search, and nothing more. A name nothing carries answers the nearest known names (exit 1); a file the tree does not hold (an older application has no `conventions/rules.yaml` or `integration-events.yaml`) is listed under what could not be read, and the answer falls back to the code where it can (the payload the code carries). It reads TypeScript trees, writes nothing and holds nothing. Markdown by default, compact (every fact once: a fact is read from the code unless marked declared, a name that is both a domain event and the integration event it publishes shows its citations and contracts once, a payload once per event, a citation as its path); `--full` tags each fact with where it was read, each citation with its lines, each contract with its declared reason; `--json` for a tool.

It runs two ways:

```bash
yarn architecture knowledge ShareNote                    # here; = clean-ddd knowledge ShareNote, from an installed package
yarn architecture knowledge CancelBooking --root ../app  # another tree: the nearest directory at or above it holding conventions/
node tools/dist/knowledge.js ShareNote --json --root <tree>   # the bundle of its own (yarn build), beside a tree whose own
                                                              # tooling is older, without replacing it
```

## A Lite application: `create --profile lite`

The contract names two profiles ([ADR 40](../docs/adr/0040-architecture-profiles-one-contract-one-engine-profiles-as-data.md)): **Full**, the default, and **Lite**, an experiment held in TypeScript alone, which keeps every boundary of Full and drops the ceremony inside a context — a use case is a function of its ports, listed in its context's `LiteModule` and called by the route, which answers it at once (`http-lite`: `201 { id }`, `200`, `204`, a refusal at once with its status and the rule's exception). A command's rules live in a pure decision ([`Decision.ts`](../typescript/src/Architecture/Domain/Lite/Decision.ts), a `*.decision.ts` file the linter holds: no port, no `async`, no clock), and a use case needs a signed-in caller unless it says `{ caller: 'anyone' }`, which the route's helper holds with a `401` ([ADR 43](../docs/adr/0043-a-lite-use-case-calls-a-pure-decision-and-says-who-may-call-it.md)). `create --profile lite` writes a TypeScript application whose binding holds every context it does not name to Lite (`default_profile: lite`): the building blocks, Lite's among them ([`UseCase.ts`](../typescript/src/Architecture/Application/Lite/UseCase.ts), [`LiteModule.ts`](../typescript/src/Architecture/Application/Lite/LiteModule.ts), [`AnswerAtOnce.ts`](../typescript/src/Architecture/Presentation/Lite/AnswerAtOnce.ts)), the shared kernel's model, the transport, and the composition root that starts with no context ([`LiteStarter/createApplication.ts`](../typescript/src/Bootstrap/LiteStarter/createApplication.ts)) — no Tracker, since there is no operation to follow. What it copies is the binding's `profiles_held.lite.create`. In it, `checklist <kind>` and `verb <intent>` answer for Lite, the conventions check reads its contexts' use cases into the storm and holds ARCH-ONE-HANDLER on its wiring, and `profiles` says which trigger fired where, and what it brings in by an ADR (an aggregate, a domain event, the bus for a command answered later). A language whose binding does not hold Lite refuses the option, with its gap: `create --language rust --profile lite` says "Lite: not held". The spec ([`create.spec.ts`](src/create.spec.ts)) writes a Lite context into a created application ([`lite-tasks.spec-helper.ts`](src/lite-tasks.spec-helper.ts)) and holds the engine to it.

## The gate

`clean-ddd gate --base <ref>` is the completion contract of a feature ([RFC 0001](../docs/rfc/0001-architecture-aware-multi-agent-flow.md)): one verdict, as data, that whoever starts an agent reads instead of the agent's report. It runs the feature mode against the base — the changes committed since it and the ones not committed yet alike — then the conventions check, then the commands the language's binding lists under `checks`, in CI's order, in the language's directory. When the change touches the published language, a version the base merged is held frozen right after the mode: changed in place, other than by an added optional field, it is refused ([ADR 44](../docs/adr/0044-integration-events-are-a-published-language-declared-once.md)). The steps that hold the architecture (the mode, the published language, the conventions check, the first of `checks`, which is the language's own) stop it when they fail; the quality and test steps after them all run, so one gate shows everything left to fix. It adds no check: every step is a command that already exists. `--json` prints the report (`verdict`, and per step its `stage`, `status`, duration and, on a failure, the lines to read).

`--fix` first does the bookkeeping the tooling can do itself, so that an agent spends no turn on it ([ADR 31](../docs/adr/0031-the-architecture-is-a-guardrail-and-a-coordinator-not-an-accelerator.md)): a storm the code carries whole is marked `done`, and the documents the contract renders differently are written again. The report lists what it fixed (`fixed`), and it fixes nothing else. A storm the code does not carry whole is left as it is, and the gate reports it. The storms are read against the inventory of the tree this package reads: in a TypeScript tree, the code; in another language's, the inventory its own tool wrote.

## The strategy

`clean-ddd strategy --storm <file>` says how to staff a feature with agents ([RFC 0001](../docs/rfc/0001-architecture-aware-multi-agent-flow.md), phase 6): one agent, or one agent per bounded context against a frozen contract, integrated by one writer. It reads the storm, the binding and the context map, and decides nothing: its answer is a recommendation with the inputs it used.

The rule is the one phase 4 measured ([the campaign](../docs/evaluations/2026-10-30-flow-phase-4-campaign.md)), and it reproduces every verdict of it:

- **Cost first, by default.** The fan-out cost 1.35 to 1.74 times one agent in every measured run: each slice is a fresh agent that reads before it writes, where one agent keeps its context cached. So the answer is one agent, and it says when the fan-out would be sooner.
- **Time first (`--priority time`).** The fan-out is sooner only when the stickies outside the largest context (a sticky is a command, a query or a policy) outweigh the contract stage and the integration. On the backlog's features they never did; on team spaces, 29 stickies outside Teams, they did.
- **The contract stage counts against the fan-out.** By default it is what an agent playing the person took; `--contract-minutes` gives a person's own time, and each minute moves the break-even by two stickies.
- **One context has nothing to split**, and **what the binding or the map lacks** (a context, a relationship) is an architecture task that runs first and alone in either strategy.

The minutes are in `CALIBRATION` ([`strategy.ts`](src/strategy.ts)) and change with the record that measures new ones. What nobody has measured — a split by layer, features in parallel — is named as such, with its prediction.

## What is the tool's and what is a language's

The contract, the concepts, the domain map, the bindings, the plans and the storms are read by this package for every language, and the documents of every language are rendered by it. What it reads _from a tree_ — the links between contexts, the event storm, the inventory — it reads from the TypeScript tree, the reference's ([ADR 11](../docs/adr/0011-one-reference-several-languages.md)); Rust, Python and Go write their own inventory with their own tool, and `check` holds the four equal. The import rules are asked of each language's own linter: `can-import` and the probes of `check` load ESLint from the language's directory, never a copy of it, so install the language first (`cd typescript && yarn install`). For a language whose tree this package does not read (`check --language rust` here, or `check` in a Python application), the steps that walk a tree are left to that language's tool and the summary says so.

## Layout

```
package.json          the package: name, bin (clean-ddd → tools/dist/cli.js), scripts, dev dependencies; no runtime dependency
tools/src/            the modules, one per concern: load, query, render, plan, modes, create, probes, domain, storm,
                      inventory, storms, profiles, check; cli.ts dispatches; index.ts is the API; *.spec.ts beside each
tools/build.mjs       yarn build: the esbuild bundles (cli.js, index.js, api.js, knowledge.js), the declarations, the reference for create
tools/dist/           the build, not committed
```

## Releasing

A release is a tag, and the package's version follows the repository's tags (`v3.1.0` was the last before 3.2.0;
the package said 0.3.0 until then, which no tag matched). `yarn version --new-version 3.2.0` writes the version and
tags `v3.2.0`; `git push --follow-tags` runs [`publish.yml`](../.github/workflows/publish.yml), which checks that the tag is the version, runs the conventions check and the specs, builds, and publishes to npm with provenance. Two ways to be allowed to, tried in this order:

1. **A token**: a granular access token from npmjs.com (publish rights on `clean-ddd`, bypass 2FA) saved as the repository secret `NPM_TOKEN`. The first publish of a new name needs this one.
2. **Trusted publishing**, once the package exists: on npmjs.com, the package's settings → _Trusted publisher_ → GitHub Actions, repository `jgaNet/clean-ddd`, workflow `publish.yml`. No secret; the workflow's identity is the credential. Remove `NPM_TOKEN` afterwards and the workflow switches by itself.

Pre-1.0, a change to what the contract or a binding may say (`schemaVersion`) is a minor bump; everything else a patch.
