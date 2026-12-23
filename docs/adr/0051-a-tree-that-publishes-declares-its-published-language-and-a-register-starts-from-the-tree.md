# 51. A tree that publishes declares its published language, and a register starts from the tree

## Context

Two rules are held against a register the repository keeps beside its contract. CTX-PUBLISHED-LANGUAGE is held against
the published language, `conventions/integration-events.yaml` (ADR 44). DOMAIN-RULE-NAMED is held against the rule
register, `conventions/rules.yaml` (ADR 46). Both registers came after applications had been built on the reference. The
check read a missing file as "nothing declared yet" and held nothing.

For the rule register that was the decision: the register is opt-in (`create --rules`). An application without one does
not state DOMAIN-RULE-NAMED in its guide, so its guide makes no promise the check does not keep.

For the published language it was not. Every application's guide lists CTX-PUBLISHED-LANGUAGE among the rules it says
are enforced. OpenStay, built on this reference before ADR 44, publishes 93 integration events and has no published
language. Its guide stated the rule while the check held none of the 93 payloads. A field added to `BookingConfirmed`
went unchecked, and a field removed would have too: the gate compares the versions of a file that does not exist.

The reason no such application adopts the registers is their cost. The published language must declare every event and
every field, and the rule register every refusal: OpenStay's contexts return 621. Neither list exists anywhere but the
code, and writing either by hand is a day's work for a reader who has to find them first.

## Decision

- **A tree that publishes an integration event has a published language.** When the inventory says the tree publishes
  one or more and the repository has no `conventions/integration-events.yaml`, the conventions check refuses it under
  CTX-PUBLISHED-LANGUAGE, naming how many events it publishes. A tree that publishes nothing yet still needs no file.
  The rule the guide states is then held wherever it can be broken.
- **`yarn architecture register published-language` drafts the file from the tree**: every integration event the
  inventory reads, its publisher, and its payload as it is now, as version 1. What the code cannot say, the thing an
  event announces, is left for the author to add. With `--write` it writes the file; from then on the check holds every
  language's payloads to it, and the gate holds each merged version.
- **`yarn architecture register rules` drafts the rule register from the tree**: every refusal the TypeScript tree's
  contexts return, by public name, under its context, with an empty statement. The register stays opt-in. Once it is
  written, the check names every rule whose statement, origin or test is still missing, and that list is what adopting
  the register asks.
- Neither command overwrites a register that exists: once it exists, it is the register, and the code is held to it.

## Consequences

- An application that publishes and predates ADR 44 fails its check after upgrading the package, until it runs
  `register published-language --write` and commits the file. That failure is the point: it ends a guide that claims a
  rule nothing holds.
- The first version of each event declares the payload the code carries on the day it is drafted, not the one its
  consumers were first given. History before the file is not recovered. It was never declared anywhere, so nothing in
  it can be checked.
- Run against OpenStay, the draft is accepted for 92 of its 93 events. The exception is `AdministratorDecided`, which
  nine contexts publish under one name while the published language gives an event one publisher. That is a question
  the application had never been asked: one event each context owns, or one context that announces the decision.
- A drafted rule register is useful only once it is filled in. Its empty statements are refusals of the check, so
  writing the file makes the check fail until a person writes each rule in the business's words.

## When to revisit

If other registers are added beside the contract, each should come with its draft from the tree and the same rule: a
rule the guide states is held wherever it can be broken. If drafting the rule register is wanted for the other
languages, it reads their inventories once those carry the refusals.
