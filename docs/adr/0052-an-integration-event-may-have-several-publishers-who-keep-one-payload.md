# 52. An integration event may have several publishers who keep one payload

## Context

The published language (ADR 44) gave each integration event one publisher. That fits an event that announces what one
context decided, such as a note shared or an account created. It does not fit a journal.

OpenStay keeps an audit trail of what its administrators decide. Each of nine contexts publishes `AdministratorDecided`
when an administrator decides something in that context: suspending an account, upholding a report, setting a city's
rules, pausing payouts. One context, Backoffice, writes every such event into its journal. The payload is the same in
all nine: the action, the subject, the administrator, a note and a time. Backoffice relies on exactly that.

Drafted from the tree (ADR 51), this event could only be declared for one of its nine publishers. The check then
refused the other eight. Splitting it into nine events would make Backoffice subscribe to nine names for one fact.
Routing the decisions through one context would add a dependency that none of the nine needs. Either way, the model
would bend to fit the register, when the register should describe the model.

## Decision

- **An event names one publisher (`publisher: X`) or several (`publishers: [X, Y]`)**, and never both. Each one is a
  context of the domain map, listed once.
- **Every publisher carries the last version, field for field.** The check holds each publisher's payload in each
  inventory to that version, as it holds one publisher's. A context that publishes the event without being listed is
  refused, and so is a listed context that publishes it nowhere: the list says who keeps the promise, and stays true.
- **The draft lists every context the tree has publishing the event** (`register published-language`).
- The gate's rule is unchanged: a merged version changes only by an added optional field, whoever publishes it.
- The relationships each publisher has with each consumer are still declared in the domain map (CTX-MAP-DECLARED).
  Listing publishers declares no relationship.

## Consequences

- The published language says what the code already did: several contexts announcing one kind of fact in one shape.
- Adding a context to a journal is a change to the published language. A feature may make it, since the mode allows
  the file (ADR 44).
- Every publisher must change together when the payload gains a version. That is the cost of one promise kept by many,
  and it is the point: the consumer reads one shape.

## When to revisit

If the publishers of one event need to carry different fields, it is no longer one event: give each its own name.
