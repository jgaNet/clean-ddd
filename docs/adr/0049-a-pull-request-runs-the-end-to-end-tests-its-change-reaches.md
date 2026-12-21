# 49. A pull request runs the end-to-end tests its change reaches

## Context

Every end-to-end test boots the whole application and speaks to it over HTTP. That is what makes it worth having, and
what makes the suite slow: OpenStay, built on this reference, has 186 end-to-end files, and its CI runs every one for a
change to one context. A tool that selects tests by their imports (Jest's `--findRelatedTests`) selects them all, since
every test imports the composition root, which imports everything.

The architecture knows more than the imports. A file of a context belongs to that context. A context reaches another only
through a relationship the context map declares, and the conventions check holds the map equal to the code
(CTX-MAP-DECLARED). Everything else in a language's tree is read by every context: the building blocks, the shared kernel,
the composition root, the configuration, the manifest. The owner of OpenStay asked for a way, in the tooling, to run the
end-to-end tests a pull request is related to (21 December 2026).

## Decision

`clean-ddd affected [--base <ref> | --base working] [--run] [--json]` answers, for a language, the end-to-end tests a
change reaches, and with `--run` runs them:

- **A changed file of a context selects that context's tests.** A file under the contexts' tree in a directory the
  binding does not declare selects everything.
- **Of the contexts directly downstream of a changed one, the tests that reach it run.** A test reaches it if it names
  the changed context, the pair (`Upstream → Downstream`, ADR 33) or a contract the relationship carries in the code (an
  integration event, a port; read from a TypeScript tree, by the context's and the pair's names elsewhere). A downstream
  test that goes through none of these does not go through the change. This goes **one step only**. Followed step after
  step, OpenStay's map reaches nearly every context from any of them: 144 to 166 of its 186 files, a gain not worth a
  rule. Taking the downstream contexts' whole suites, one step, still ran 147 files for a change to Booking, which most
  contexts are downstream of.
- **Of the contexts directly upstream of a changed one, only the test of the relationship runs**, found by the name it
  carries (`Upstream → Downstream`, ADR 33): the test that makes the thing upstream and finds it downstream.
- **The tests outside the contexts' tree** (a transport's, which reaches a context's routes) run when they name a changed
  context.
- **A changed end-to-end test runs**, wherever it is.
- **Any other file of the language's tree, other than a Markdown document, selects everything.** This includes the
  building blocks, the shared kernel, the composition root, a configuration file and the manifest. A file the tooling
  does not recognise therefore never makes a test go unrun.
- **A file outside the language's tree selects nothing.** That covers the contract, the map, a binding, another language
  and the documents. The same goes for `conventions/` and `docs/` in an application whose language is at its root
  (`root: .`). The conventions check holds those, not the tests.
- **The command that runs them** is the binding's `relationship_tests.run`, with the selected files given as `{files}`,
  run from the language's directory. A binding with no `relationship_tests` names no end-to-end tests, and the command
  refuses it as not held.
- **The answer says why** each context is selected (`changed`, `downstream of X (mechanism)`, `upstream of X: the
  relationship's test`), or which file made it everything.

## Consequences

- What a pull request gains depends on where its context sits in the map. Measured on OpenStay (186 end-to-end files),
  for a change to one file of one context:
  - Trips: 5 files;
  - Sustainability: 6;
  - Notifications: 17;
  - Payments: 40;
  - Listings: 50;
  - Booking: 87;
  - Accounts: 93.

  A change to the building blocks, the composition root or the manifest runs the whole suite, as before.
- **The selection is an optimisation, not a proof.** A coupling the map does not show escapes it: two contexts reading
  one table, or a configuration read through the environment. **Main runs the whole suite**, so what a selection let
  through is caught on the next push, not in production. An application that deploys from main without its whole suite
  gives that up.
- Stopping at one step downstream is the bet this rule makes. A change that alters what a downstream context publishes in
  turn is a change to that context's behaviour, which its own tests and the relationship tests at its end hold, and main
  runs everything. A relationship test that does not carry the pair's name (ADR 33) is not found upstream. A downstream
  test that reaches the change only through a route, under no name of it, is not found either: main finds it.
- **No directory of the language's tree is declared unread.** OpenStay's static site (`site/`) looked like one, but its
  code reads files of it: the ink stamp drawn in its emails and views, the pages its indexable pages are written from,
  and the stylesheets a test holds its sign-in page to. A key that let an application say "the tests never read this"
  would be believed where it is false, so a file there selects everything, like any other file of the tree.
- In CI, an application runs `clean-ddd affected --base origin/<base> --run` on a pull request and its whole end-to-end
  suite on main. The reference's own CI is unchanged: its suite is small.

## When to revisit

When a selection misses a failure that main then finds, the coupling that escaped it is named and either put in the map
(a relationship) or added to what selects everything. When a context's own suite is most of what a selection runs, its
tests can be selected by what the change touches inside it (a command, an aggregate, through the knowledge query of
RFC 0006).
