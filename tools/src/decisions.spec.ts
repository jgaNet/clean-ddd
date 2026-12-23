import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import {
  DECISIONS_MARKER,
  END_MARKER,
  decisionFileName,
  inspectDecisionRecords,
  loadArchitectureContract,
  nextDecisionNumber,
  renderDecisionIndex,
  repositoryRoot,
  withDecisionIndex,
  writeDecisionRecord,
} from './index';

/**
 * The decision records (ADR 50): one number each, named and headed alike, and the index rendered from them.
 */

const root = repositoryRoot();

describe('the decision records', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'decisions-'));
    mkdirSync(join(dir, 'docs/adr'), { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const record = (file: string, heading: string) => writeFileSync(join(dir, 'docs/adr', file), `${heading}\n\nText.\n`);

  it("reads the reference's own: every record, one number each, the next one past the highest", () => {
    const records = loadArchitectureContract(root).modes.architecture.records!;
    const { records: read, problems } = inspectDecisionRecords(root, records);
    expect(problems).toEqual([]);
    expect(read[0]).toEqual({ number: 1, file: '0001-result-instead-of-exceptions.md', title: expect.any(String) });
    expect(new Set(read.map(each => each.number)).size).toBe(read.length);
    expect(nextDecisionNumber(read)).toBe(read.length + 1);
  });

  it('refuses two records of one number, naming both and the number the later one takes', () => {
    record('0001-one.md', '# 1. One');
    record('0002-two.md', '# 2. Two');
    record('0002-another-two.md', '# 2. Another two');
    expect(inspectDecisionRecords(dir, 'docs/adr').problems).toEqual([
      "ARCH-MAP-IS-REAL: 2 decision records carry the number 2 (docs/adr/0002-another-two.md, docs/adr/0002-two.md); a number is one decision's: renumber the one merged last to 3, its heading and the links to it",
    ]);
  });

  it('refuses a record named or headed otherwise, and one whose name and heading disagree', () => {
    record('notes.md', '# Notes');
    record('0003-three.md', 'Three, without its heading');
    record('0004-four.md', '# 5. Four');
    expect(inspectDecisionRecords(dir, 'docs/adr').problems).toEqual([
      'ARCH-MAP-IS-REAL: docs/adr/0003-three.md does not open with its heading, "# 3. <the decision>"',
      'ARCH-MAP-IS-REAL: docs/adr/0004-four.md is numbered 4 by its name and 5 by its heading; the two say one number',
      'ARCH-MAP-IS-REAL: docs/adr/notes.md is not named as a decision record is: NNNN-<slug>.md, its number in four digits',
    ]);
  });

  it('renders the index from the headings, by number, and says so when there is none', () => {
    record('0010-ten.md', '# 10. Ten | with a pipe');
    record('0002-two.md', '# 2. Two');
    const { records } = inspectDecisionRecords(dir, 'docs/adr');
    expect(renderDecisionIndex(records)).toBe(
      [
        '| # | Decision |',
        '|---|---|',
        '| [2](0002-two.md) | Two |',
        '| [10](0010-ten.md) | Ten \\| with a pipe |',
      ].join('\n'),
    );
    expect(renderDecisionIndex([])).toBe('None yet.');
    expect(withDecisionIndex('# Index\n', records)).toBeUndefined();
    expect(withDecisionIndex(`# Index\n\n${DECISIONS_MARKER}\nold\n${END_MARKER}\n\nAfter.\n`, records)).toBe(
      `# Index\n\n${DECISIONS_MARKER}\n${renderDecisionIndex(records)}\n${END_MARKER}\n\nAfter.\n`,
    );
  });

  it('writes the next record with its four sections, and the index with it', () => {
    record('0001-one.md', '# 1. One');
    writeFileSync(join(dir, 'docs/adr/README.md'), `# Index\n\n${DECISIONS_MARKER}\n${END_MARKER}\n`);
    const written = writeDecisionRecord(dir, 'docs/adr', '  Sessions expire after a day, à la carte  ');
    expect(written).toEqual({
      number: 2,
      file: 'docs/adr/0002-sessions-expire-after-a-day-a-la-carte.md',
      index: 'docs/adr/README.md',
    });
    expect(readFileSync(join(dir, written.file), 'utf8')).toBe(
      '# 2. Sessions expire after a day, à la carte\n\n## Context\n\n## Decision\n\n## Consequences\n\n## When to revisit\n',
    );
    expect(readFileSync(join(dir, 'docs/adr/README.md'), 'utf8')).toContain(
      '| [2](0002-sessions-expire-after-a-day-a-la-carte.md) | Sessions expire after a day, à la carte |',
    );
    expect(() => writeDecisionRecord(dir, 'docs/adr', ' ')).toThrow(/A decision has a title/);
  });

  it('names a file from its title, at most 100 characters, cut between two words', () => {
    expect(decisionFileName(7, "A number is one decision's")).toBe('0007-a-number-is-one-decision-s.md');
    const long = decisionFileName(51, 'word '.repeat(40));
    expect(long.length).toBeLessThanOrEqual('0051-'.length + 100 + '.md'.length);
    expect(long).toMatch(/^0051-(word-)*word\.md$/);
  });
});
