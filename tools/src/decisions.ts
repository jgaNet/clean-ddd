import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join, posix } from 'path';

import { END_MARKER } from './render';

/**
 * The decision records (ADR 50): the directory the architecture mode writes its decisions in (`records`, docs/adr).
 * Each record is a file `NNNN-<slug>.md` whose first line is `# N. <title>`, and no two records carry the same
 * number; the index beside them (`README.md`) shows, between its markers, the table rendered from the records —
 * never a table edited by hand, which two branches extend at once and which forgets the record a third adds.
 *
 * Two branches that each write the next record still choose the same number: neither sees the other's. The check
 * holds the merge — the second to land finds the first's number taken and takes the next (`adr new` gives it).
 */

export const DECISIONS_MARKER =
  '<!-- generated from the decision records (index); write a record, then run the conventions check with --write -->';

export const DECISIONS_INDEX = 'README.md';

export interface DecisionRecord {
  /** The number the file name carries: 44 for `0044-….md`. */
  number: number;
  /** The file's name, in the records directory. */
  file: string;
  /** The heading's title, without its number: what the index shows. */
  title: string;
}

const RECORD = /^(\d{4})-[^/\s]+\.md$/;
const HEADING = /^#\s+(\d+)\.\s+(.+?)\s*$/;

/** Every record of the directory, by number then name, and what is wrong with any of them, one line each. */
export function inspectDecisionRecords(root: string, dir: string): { records: DecisionRecord[]; problems: string[] } {
  const records: DecisionRecord[] = [];
  const problems: string[] = [];
  if (!existsSync(join(root, dir))) return { records, problems };
  const rule = 'ARCH-MAP-IS-REAL';
  for (const file of readdirSync(join(root, dir)).sort()) {
    if (!file.endsWith('.md') || file === DECISIONS_INDEX) continue;
    const named = file.match(RECORD);
    if (!named) {
      problems.push(
        `${rule}: ${posix.join(dir, file)} is not named as a decision record is: NNNN-<slug>.md, its number in four digits`,
      );
      continue;
    }
    const number = Number(named[1]);
    const [first = ''] = readFileSync(join(root, dir, file), 'utf8').split('\n', 1);
    const heading = first.match(HEADING);
    if (!heading) {
      problems.push(`${rule}: ${posix.join(dir, file)} does not open with its heading, "# ${number}. <the decision>"`);
      continue;
    }
    if (Number(heading[1]) !== number)
      problems.push(
        `${rule}: ${posix.join(dir, file)} is numbered ${number} by its name and ${heading[1]} by its heading; the two say one number`,
      );
    records.push({ number, file, title: heading[2] });
  }
  records.sort((a, b) => a.number - b.number || a.file.localeCompare(b.file));
  const byNumber = new Map<number, DecisionRecord[]>();
  for (const record of records) byNumber.set(record.number, [...(byNumber.get(record.number) ?? []), record]);
  for (const [number, same] of byNumber) {
    if (same.length < 2) continue;
    problems.push(
      `${rule}: ${same.length} decision records carry the number ${number} (${same.map(each => posix.join(dir, each.file)).join(', ')}); a number is one decision's: renumber the one merged last to ${nextDecisionNumber(records)}, its heading and the links to it`,
    );
  }
  return { records, problems };
}

/** The number the next record takes: one past the highest. */
export const nextDecisionNumber = (records: DecisionRecord[]): number =>
  records.reduce((highest, record) => Math.max(highest, record.number), 0) + 1;

/** The index's table: one row per record, its number linked to its file, its title. */
export const renderDecisionIndex = (records: DecisionRecord[]): string =>
  records.length
    ? [
        '| # | Decision |',
        '|---|---|',
        ...records.map(record => `| [${record.number}](${record.file}) | ${record.title.replace(/\|/g, '\\|')} |`),
      ].join('\n')
    : 'None yet.';

/** The file name of a new record: its number in four digits, its title in lower-case words joined by hyphens. */
export function decisionFileName(number: number, title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // At most 100 characters, cut between two words.
  const short = slug.length > 100 ? slug.slice(0, slug.lastIndexOf('-', 100)) : slug;
  return `${String(number).padStart(4, '0')}-${short || 'decision'}.md`;
}

/** A new record's text: its heading and the four sections every record has. */
export const decisionRecordText = (number: number, title: string): string =>
  [
    `# ${number}. ${title}`,
    '',
    '## Context',
    '',
    '## Decision',
    '',
    '## Consequences',
    '',
    '## When to revisit',
    '',
  ].join('\n');

/**
 * Writes the next record, `# N. <title>` with its four sections, and the index's table with it when the index has
 * its markers; answers what it wrote. Refuses an empty title.
 */
export function writeDecisionRecord(
  root: string,
  dir: string,
  title: string,
): { number: number; file: string; index?: string } {
  const trimmed = title.trim();
  if (!trimmed) throw new Error('A decision has a title: what was decided, in one sentence');
  const { records } = inspectDecisionRecords(root, dir);
  const number = nextDecisionNumber(records);
  const file = decisionFileName(number, trimmed);
  writeFileSync(join(root, dir, file), decisionRecordText(number, trimmed));
  const indexPath = join(root, dir, DECISIONS_INDEX);
  if (!existsSync(indexPath)) return { number, file: posix.join(dir, file) };
  const text = readFileSync(indexPath, 'utf8');
  const rendered = withDecisionIndex(text, [...records, { number, file, title: trimmed }]);
  if (rendered === undefined) return { number, file: posix.join(dir, file) };
  writeFileSync(indexPath, rendered);
  return { number, file: posix.join(dir, file), index: posix.join(dir, DECISIONS_INDEX) };
}

/** The index's text with its table rendered from the records, or undefined when it has no markers. */
export function withDecisionIndex(text: string, records: DecisionRecord[]): string | undefined {
  const at = text.indexOf(DECISIONS_MARKER);
  if (at < 0) return undefined;
  const end = text.indexOf(END_MARKER, at);
  if (end < 0) return undefined;
  return `${text.slice(0, at)}${DECISIONS_MARKER}\n${renderDecisionIndex(records)}\n${text.slice(end)}`;
}
