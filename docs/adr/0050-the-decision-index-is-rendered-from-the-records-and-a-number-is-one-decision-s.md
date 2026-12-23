# 50. The decision index is rendered from the records, and a number is one decision's

## Context

The architecture mode writes every decision in a record under `docs/adr`, numbered in the order the records were
written (ADR 9). Until now the index beside them, `docs/adr/README.md`, was a table edited by hand, and nothing held a
record's number. Every other document the reader is sent to is rendered from what it describes and held to it by the
conventions check. This one was not.

OpenStay, built on this reference, shows what that costs once work runs on several branches at once:

- Two pull requests opened the same week each wrote "ADR 163", because each took the number after the last one it could
  see. The collision surfaced only as a merge conflict in the index. Once that conflict was resolved, nothing would have
  refused two records of one number.
- The index had become the file that conflicts in almost every merge: in one month it changed 160 times, and the main
  branch was merged into a working branch 63 times. Each branch appended a row at the same place.
- Of 220 records, 16 were missing from the index. Nothing said so, because a record nobody links to breaks no link.

## Decision

The decision records are held by the conventions check, under ARCH-MAP-IS-REAL, wherever the contract's architecture
mode says they are written (`records`):

- **A record is named `NNNN-<slug>.md` and opens with `# N. <title>`**, its number the same in both.
- **No two records carry the same number.** The check names both records and the number the one merged last should
  take: one past the highest.
- **The index shows, between its markers, the table rendered from the records**: one row per record, its number linked
  to its file, the title of its heading. The check refuses an index that differs from what the records render, and
  `--write` regenerates it, like every other rendered document. An index that still lists the records by hand is
  refused with the markers it lacks.

`yarn architecture adr new "<the decision>"` writes the next record: the next number, a file name built from the title,
its four sections (Context, Decision, Consequences, When to revisit), and the index with it. `adr next` prints the
number. An application `create` makes starts with an index that has its markers.

Two branches can still choose the same number, since neither sees the other's record. What changes is that the
collision is now a refusal of the check rather than a silent pair. The pull request that merges second runs its check
against a main branch that already holds the first record, so it is told to renumber before it lands. A conflict in the
generated index is resolved by taking either side and running `--write`.

## Consequences

- The index row is the record's heading. The hand-written summaries that some rows carried beyond their heading are
  gone; a summary worth keeping belongs in the heading, where the record itself says it.
- Adopting this in an existing application is one change: put the markers where the table was and run the check with
  `--write`. A record whose heading does not match its file name, or two records of one number, must be fixed first.
- Renumbering a record is still done by hand: the file, its heading, and the links that name it. The documentation
  link check finds a link left pointing at the old name.

## When to revisit

If collisions between parallel branches become frequent despite the check, numbers could be reserved where branches
meet, for example by a pull request that only claims the number. If the index needs more than the title, such as a
status or a date, that is a field each record carries, rendered with the rest.
