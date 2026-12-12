# 48. A feature accepts the decision of the storm it closes

## Context

A storm's hot spot that holds for every feature is an ADR (ADR 22, the `storm` skill). In an application built on this
reference, OpenStay, the session writes that record when it decides, before the code, and marks it **Proposed**: the
decision is taken, but nothing carries it yet. The feature that carries it then marks the storm `done: true` and the
record **Accepted**, in the same change, because the two say the same thing: the code now carries what was decided.
ADRs 144, 148 and 149 of OpenStay were accepted that way.

The feature mode refuses any change under `docs/adr`, so the gate refused every one of those features on that one
word (OpenStay's event venues, PR 129, 12 December 2026, was the first to run it). The refusal was not a finding: the
feature changed no decision, it closed one. The alternatives each cost more than they saved: accepting the record in
the storm's session says it is carried before it is; accepting it in a second change, in the architecture mode, leaves
a merged feature whose decision still reads as proposed; leaving it proposed forever makes the word mean nothing.

## Decision

**A feature may accept the decision of the storm it closes, and change nothing else in it.** Under the feature mode,
a decision record is not a protected change when:
- it existed at the base: a feature never adds a record;
- the change marks a storm done that was not done at the base;
- the record names that storm (its path, as its link gives it);
- the record differs from the base only by its first `Proposed` become `Accepted`.

The contract says it as data, under `modes.feature.accepts`: the tree of the records, the tree of the storms and the
two words. Every other change to a record stays the architecture mode's, and asks for a decision of its own.

## Consequences

- The gate passes a feature that closes its storm and its decision together, as OpenStay's features are written; the
  record then reads as the code is.
- A record that rewords anything, a record no storm of the change names, a storm already done, a new record: each is
  refused as before, with the same line.
- The reference's own records carry no status line, so nothing changes for them; an application whose records say
  otherwise names its own words in its copy of the contract.
- The check reads each record and storm at the base and in the working tree, so the gate needs the base's history, as
  it already does for the relationship tests (ADR 34).

## When to revisit

If records take a status that a feature should not reach (superseded, deprecated), or a storm comes to close more than
one decision in ways the words cannot tell apart.
