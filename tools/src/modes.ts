import { execFileSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

import { ArchitectureContract, Mode, ModeName } from './types';
import { repositoryRoot } from './load';

/**
 * The two modes a change can be made in. They are checked against a *diff*, not against the
 * tree: the question is not "is the architecture sound" (that is `check:conventions`) but
 * "did this change touch it, and was it entitled to".
 *
 * Neither is a CI gate. The maintainer changes the architecture on purpose; these are for
 * whoever has agreed to work under a constraint — an agent told to add a feature and nothing
 * else, an evaluation whose rules of engagement say the docs are off limits, a reviewer
 * asking what kind of change they are reading.
 *
 * The diff is read at the repository root and the protected trees are repository-relative:
 * the contract and the decisions every language shares, and this language's building blocks,
 * shared kernel and tools, which its binding adds.
 */

export interface ModeVerdict {
  mode: ModeName;
  base: string;
  changed: string[];
  /** The changed files the mode forbids, or the ones that needed a decision and did not get one. */
  offending: string[];
  ok: boolean;
  problems: string[];
}

const under = (file: string, trees: string[]) => trees.some(tree => file === tree || file.startsWith(`${tree}/`));

/** What this change touches: the files that differ from `base`, or everything uncommitted with `working`. */
export function changedFiles(base: string, root: string = repositoryRoot()): string[] {
  const git = (args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  if (base === 'working') {
    // Every untracked file by its own path: by default git names an untracked directory, and a step that reads each
    // changed file (the relationship tests) would open a directory (OpenStay J5b, a grader's copied folder).
    return git(['status', '--porcelain', '--untracked-files=all'])
      .split('\n')
      .filter(Boolean)
      .map(line => line.slice(3).trim())
      .map(path => path.split(' -> ').pop() as string);
  }
  const merged = git(['diff', '--name-only', `${base}...HEAD`]);
  return merged.split('\n').filter(Boolean);
}

/** A file's text at the base of the change or now; undefined where it does not exist. */
export type ReadAt = (file: string, at: 'base' | 'now') => string | undefined;

/** Reads a file at the point the change forked from `base` (HEAD for `working`), and in the working tree. */
export function readAtBase(base: string, root: string = repositoryRoot()): ReadAt {
  let fork: string | undefined;
  return (file, at) => {
    if (at === 'now') return existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : undefined;
    try {
      fork ??=
        base === 'working'
          ? 'HEAD'
          : execFileSync('git', ['merge-base', base, 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
      return execFileSync('git', ['show', `${fork}:${file}`], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    } catch {
      return undefined;
    }
  };
}

const marksDone = (text: string | undefined) => text !== undefined && /^done:\s*true\s*$/m.test(text);

/**
 * The decision records a feature accepts (ADR 48): one that existed at the base, names a storm the change marks done, and
 * differs from its base only by its first `proposed` word become `accepted`.
 */
function acceptedDecisions(changed: string[], rules: Mode, read: ReadAt): string[] {
  const accepts = rules.accepts;
  if (!accepts) return [];
  const closed = changed.filter(
    file =>
      under(file, [accepts.storms]) &&
      /\.ya?ml$/.test(file) &&
      marksDone(read(file, 'now')) &&
      !marksDone(read(file, 'base')),
  );
  return changed.filter(file => {
    if (!under(file, [accepts.decisions]) || !file.endsWith('.md')) return false;
    const before = read(file, 'base');
    const now = read(file, 'now');
    if (before === undefined || now === undefined) return false;
    const word = new RegExp(`\\b${accepts.proposed}\\b`);
    if (!word.test(before) || before.replace(word, accepts.accepted) !== now) return false;
    return closed.some(storm => now.includes(storm));
  });
}

export function checkMode(
  mode: ModeName,
  changed: string[],
  contract: ArchitectureContract,
  base: string,
  /**
   * The bindings this change holds to another profile for one of their contexts (ADR 40), with what moved
   * (`contextProfileChangesSince`). A binding is protected from a feature like the rest of `conventions`;
   * in the architecture mode, a context's profile moving is a decision, and asks for its ADR.
   */
  profileChanges: { file: string; changes: string[] }[] = [],
  /** How a changed file reads at the base and now: the decision a feature accepts is read (ADR 48). */
  read: ReadAt = readAtBase(base),
): ModeVerdict {
  const rules: Mode = contract.modes[mode];
  const problems: string[] = [];
  let offending: string[] = [];

  if (mode === 'feature') {
    const accepted = acceptedDecisions(changed, rules, read);
    offending = changed.filter(
      file => under(file, rules.protected ?? []) && !under(file, rules.allowed ?? []) && !accepted.includes(file),
    );
    for (const file of offending) {
      problems.push(
        `${file} is part of the architecture, which a feature does not change. If the feature really needs it, that is the finding: make it an architecture change and write the decision down.`,
      );
    }
  } else {
    const moved = profileChanges.filter(entry => changed.includes(entry.file));
    const decisive = [
      ...new Set([...changed.filter(file => under(file, rules.decides ?? [])), ...moved.map(entry => entry.file)]),
    ];
    const decisions = changed.filter(file => under(file, [rules.records ?? 'docs/adr']) && file.endsWith('.md'));
    if (decisive.length && !decisions.length) {
      offending = decisive;
      problems.push(
        `this change touches ${decisive.join(', ')} and records no decision: add an ADR under ${rules.records}, and link it from its index and from where the rule is stated.`,
      );
      for (const entry of moved) {
        problems.push(
          `${entry.file} holds a context to another profile (${entry.changes.join('; ')}): a context changes profile by an ADR (ADR 40).`,
        );
      }
    }
  }

  return { mode, base, changed, offending, ok: problems.length === 0, problems };
}
