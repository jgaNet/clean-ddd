/**
 * The end-to-end tests a change reaches (ADR 49): a pull request runs them instead of the whole suite, and main runs the
 * whole suite still.
 *
 * Every end-to-end test boots the whole application, so an import graph says that every test reads every file; the
 * architecture says more. A file of a context is that context's; a context reaches the others only through the
 * relationships the context map declares (CTX-MAP-DECLARED, held equal to the code by the check); everything else in the
 * language's tree (the building blocks, the shared kernel, the composition root, the configuration, the manifest) is read by
 * every context. So:
 *
 * - a changed file of a context selects that context's tests; a file of a directory the binding does not declare selects
 *   everything;
 * - of the contexts directly downstream of a changed one, the tests that reach it run: those that name it, the pair
 *   (ADR 33) or a contract the relationship carries (an integration event, a port). One step only: a dense map would
 *   otherwise reach every context from any;
 * - of the contexts directly upstream of a changed one, only the test of the relationship runs, found by the name it
 *   carries (`Upstream → Downstream`, ADR 33);
 * - the tests outside the contexts' tree (a transport's) that name a changed context run too;
 * - a changed end-to-end test is run, wherever it is;
 * - any other file of the language's tree, other than a Markdown document, selects everything;
 * - a file outside the language's tree (the contract, another language, the documents) selects nothing: the conventions
 *   check holds it, not the tests.
 *
 * A file under `conventions/` or `docs/` selects nothing either, in an application whose language is at its root. A selection is an optimisation: a coupling the map does not show
 * (a table two contexts read) escapes it, which is why main runs everything.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { inspectContextLinks, Relationship } from './domain';
import { ArchitectureContract } from './types';

export interface SelectedContext {
  id: string;
  /** Why it is selected: changed, downstream of a changed one (its whole suite), upstream of one (its relationship's test). */
  why: string;
}

export interface AffectedTests {
  language: string;
  base: string;
  changed: string[];
  /** True when the change reaches every test; `reasons` says which files made it so. */
  everything: boolean;
  reasons: string[];
  contexts: SelectedContext[];
  /** The end-to-end tests to run, repository-relative, sorted. */
  tests: string[];
}

const under = (file: string, tree: string) => file === tree || file.startsWith(`${tree.replace(/\/$/, '')}/`);
/** The language's directory as a prefix: '' for an application whose language is at the repository's root (`root: .`). */
const prefixOf = (root: string) => (['.', './', ''].includes(root) ? '' : `${root.replace(/\/$/, '')}/`);
/** What every language shares and no test reads: the contract, the map, the bindings, the storms, the plans, the decisions. */
const SHARED = ['conventions', 'docs'];
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface AffectedInput {
  contract: ArchitectureContract;
  base: string;
  /** The changed files, repository-relative (`changedFiles`). */
  changed: string[];
  /** The relationships of the context map, planned ones included. */
  relationships: Pick<Relationship, 'upstream' | 'downstream' | 'mechanism'>[];
  /** Every end-to-end test of the language's tree, repository-relative. */
  testFiles: string[];
  /** A test file's text, to find the tests that name a context, a pair or a contract. */
  read: (path: string) => string;
  /** The contracts a relationship carries in the code (the integration events, the ports), when the language's tree says. */
  contractsOf?: (upstream: string, downstream: string) => string[];
}

export function affectedTests({
  contract,
  base,
  changed,
  relationships,
  testFiles,
  read,
  contractsOf,
}: AffectedInput): AffectedTests {
  const suffix = contract.relationshipTests?.suffix ?? '.e2e.spec.ts';
  const languagePrefix = prefixOf(contract.language.root);
  const contextsTree = contract.contextsTree.path.replace(/\/$/, '');
  const reasons: string[] = [];
  const touched = new Set<string>();
  const changedTests = new Set<string>();

  for (const file of changed) {
    if (!file.startsWith(languagePrefix) || SHARED.some(tree => under(file, tree))) continue;
    if (file.endsWith('.md')) continue;
    if (file.endsWith(suffix)) {
      changedTests.add(file);
      continue;
    }
    if (under(file, contextsTree)) {
      const context = file.slice(contextsTree.length + 1).split('/')[0];
      if (contract.contexts.includes(context) && file !== `${contextsTree}/${context}`) touched.add(context);
      else reasons.push(`${file} is in no context the binding declares`);
      continue;
    }
    reasons.push(`${file} is read by every context`);
  }

  const sorted = (values: Iterable<string>) => [...values].sort((a, b) => a.localeCompare(b));
  const result = (everything: boolean, contexts: SelectedContext[], tests: Iterable<string>): AffectedTests => ({
    language: contract.language.id,
    base,
    changed,
    everything,
    reasons,
    contexts,
    tests: sorted(new Set(tests)),
  });

  if (reasons.length) {
    return result(
      true,
      contract.contexts.map(id => ({ id, why: 'everything' })),
      testFiles,
    );
  }

  // The contexts whose whole suite runs: the ones the change touched.
  const selected = new Map<string, string>();
  for (const context of sorted(touched)) selected.set(context, 'changed');
  // Directly downstream of a touched context, the tests that reach it: they name it, the pair (ADR 33) or a contract the
  // relationship carries (an integration event, a port). Their other tests do not go through it.
  const downstream = new Map<string, string[]>();
  for (const context of sorted(touched)) {
    for (const relationship of relationships) {
      if (relationship.upstream !== context || selected.has(relationship.downstream)) continue;
      downstream.set(relationship.downstream, [...(downstream.get(relationship.downstream) ?? []), context]);
    }
  }
  // Upstream of a touched context, only the test of the relationship, found by the name it carries (ADR 33).
  const pairs = new Map<string, string[]>();
  for (const context of sorted(touched)) {
    for (const relationship of relationships) {
      if (relationship.downstream !== context || selected.has(relationship.upstream)) continue;
      pairs.set(relationship.upstream, [...(pairs.get(relationship.upstream) ?? []), context]);
    }
  }

  const contexts = [
    ...[...selected].map(([id, why]) => ({ id, why })),
    ...[...downstream].map(([id, upstream]) => ({
      id,
      why: `downstream of ${upstream.join(', ')}: its tests that name ${upstream.length > 1 ? 'them' : 'it'} or what the relationship carries`,
    })),
    ...[...pairs]
      .filter(([id]) => !downstream.has(id))
      .map(([id, to]) => ({
        id,
        why: `upstream of ${to.join(', ')}: the relationship's test (${to.map(each => `${id} → ${each}`).join(', ')})`,
      })),
  ];
  const names = (text: string, context: string) =>
    new RegExp(`\\b${escape(context)}\\b`).test(text) || text.includes(`${contract.contextsTree.alias}/${context}/`);
  const reaches = (text: string, upstream: string, context: string) =>
    names(text, upstream) ||
    (contractsOf?.(upstream, context) ?? []).some(name => new RegExp(`\\b${escape(name)}`).test(text));
  const tests = new Set(changedTests);
  for (const file of testFiles) {
    if (under(file, contextsTree)) {
      const context = file.slice(contextsTree.length + 1).split('/')[0];
      if (selected.has(context)) tests.add(file);
      else if (downstream.get(context)?.some(upstream => reaches(read(file), upstream, context))) tests.add(file);
      else if (pairs.get(context)?.some(to => read(file).includes(`${context} → ${to}`))) tests.add(file);
    } else if ([...touched].some(context => names(read(file), context))) {
      tests.add(file);
    }
  }
  return result(
    false,
    contexts,
    [...tests].filter(file => testFiles.includes(file)),
  );
}

const SKIPPED = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.venv', 'coverage']);

/** Every file under the language's tree whose name ends with `suffix`, repository-relative. */
export function findTestFiles(root: string, contract: ArchitectureContract, suffix: string): string[] {
  const found: string[] = [];
  const visit = (relativeDir: string) => {
    for (const entry of readdirSync(join(root, relativeDir))) {
      if (SKIPPED.has(entry) || (!relativeDir && SHARED.includes(entry))) continue;
      const path = relativeDir ? `${relativeDir}/${entry}` : entry;
      if (statSync(join(root, path)).isDirectory()) visit(path);
      else if (entry.endsWith(suffix)) found.push(path);
    }
  };
  visit(prefixOf(contract.language.root).replace(/\/$/, ''));
  return found.sort((a, b) => a.localeCompare(b));
}

/** The command that runs `tests` in the language's directory: the binding's `relationship_tests.run`, its `{files}` filled. */
export function affectedCommand(contract: ArchitectureContract, tests: string[]): string | undefined {
  const run = contract.relationshipTests?.run;
  if (!run || !tests.length) return undefined;
  const prefix = prefixOf(contract.language.root);
  const files = tests.map(file => (prefix && file.startsWith(prefix) ? file.slice(prefix.length) : file));
  return run.replace('{files}', files.map(file => `'${file.replace(/'/g, "'\\''")}'`).join(' '));
}

export function describeAffected(affected: AffectedTests, command: string | undefined): string {
  const lines = [
    `${affected.tests.length} end-to-end test file(s) reached by ${affected.changed.length} changed file(s) since ${affected.base}` +
      (affected.everything ? ': everything' : ''),
  ];
  if (affected.everything) lines.push('', 'Why everything:', ...affected.reasons.map(reason => `  ${reason}`));
  else if (affected.contexts.length)
    lines.push('', 'Contexts:', ...affected.contexts.map(context => `  ${context.id} — ${context.why}`));
  if (affected.tests.length) lines.push('', 'Tests:', ...affected.tests.map(test => `  ${test}`));
  if (command) lines.push('', `Run (from ${affected.language}'s directory): ${command}`);
  return lines.join('\n');
}

/** The text of a repository-relative file. */
export const readAt = (root: string) => (path: string) => readFileSync(join(root, path), 'utf8');

/**
 * The contracts each relationship carries, as the code says (`inspectContextLinks`): read from a TypeScript tree; another
 * language's tree answers none, and its downstream tests are found by the context's name and the pair's alone.
 */
export function contractsReader(
  contract: ArchitectureContract,
  root: string,
): ((upstream: string, downstream: string) => string[]) | undefined {
  if (contract.language.id !== 'typescript') return undefined;
  let links;
  try {
    links = inspectContextLinks(contract, root);
  } catch {
    return undefined;
  }
  return (upstream, downstream) =>
    links
      .filter(link => link.upstream === upstream && link.downstream === downstream)
      .flatMap(link => link.contracts.filter(Boolean));
}
