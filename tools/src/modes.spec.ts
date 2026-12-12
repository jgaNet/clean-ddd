import { loadArchitectureContract, repositoryRoot } from './index';
import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { changedFiles, checkMode } from './modes';

const contract = loadArchitectureContract(repositoryRoot());
const check = (mode: 'feature' | 'architecture', changed: string[]) =>
  checkMode(mode, changed, contract, 'origin/main');

describe('development modes', () => {
  it('feature mode lets a feature change its context, its tests and its plan', () => {
    const verdict = check('feature', [
      'typescript/src/Contexts/Notes/Domain/Note/Note.ts',
      'typescript/src/Contexts/Notes/Presentation/API/REST/Routes/note.routes.ts',
      'typescript/src/Contexts/Notes/module.local.ts',
      'conventions/plans/a-feature.yaml',
      'README.md',
    ]);
    expect(verdict).toMatchObject({ ok: true, offending: [] });
  });

  it('feature mode refuses the building blocks, the kernel model, the conventions, the ADRs and the tools', () => {
    const verdict = check('feature', [
      'typescript/src/Architecture/Domain/Entity.ts',
      'typescript/src/SharedKernel/Domain/Role.ts',
      'conventions/architecture.yaml',
      'conventions/typescript.yaml',
      'docs/adr/0001-result-instead-of-exceptions.md',
      'tools/src/check.ts',
      'typescript/eslint.config.js',
    ]);
    expect(verdict.ok).toBe(false);
    expect(verdict.offending).toHaveLength(7);
    expect(verdict.problems[0]).toMatch(/that is the finding/);
  });

  it('feature mode allows publishing a contract: the integration events are not protected', () => {
    expect(
      check('feature', ['typescript/src/SharedKernel/Application/IntegrationEvents/NoteIntegrationEvents.ts']),
    ).toMatchObject({ ok: true });
  });

  describe('a feature accepts the decision of the storm it closes (ADR 48)', () => {
    const storm = 'conventions/storms/event-venues.yaml';
    const adr = 'docs/adr/0150-event-venues.md';
    const proposed = `# 150. Event venues\n\nDate: 2026-12-12. **Proposed**, in the session of the storm ([${storm}](../../${storm})).\n`;
    const files = (overrides: Record<string, { base?: string; now?: string }> = {}) => {
      const all: Record<string, { base?: string; now?: string }> = {
        [storm]: { base: 'feature: event-venues\ndone: false\n', now: 'feature: event-venues\ndone: true\n' },
        [adr]: { base: proposed, now: proposed.replace('Proposed', 'Accepted') },
        ...overrides,
      };
      return (file: string, at: 'base' | 'now') => all[file]?.[at];
    };
    const feature = (changed: string[], read: ReturnType<typeof files>) =>
      checkMode('feature', changed, contract, 'origin/main', [], read);

    it('lets the record go from proposed to accepted with the storm it names marked done', () => {
      expect(feature([storm, adr], files())).toMatchObject({ ok: true, offending: [] });
    });

    it('refuses it when the storm stays open, is not in the change, or was done already', () => {
      expect(feature([adr], files()).offending).toEqual([adr]);
      const open = files({ [storm]: { base: 'done: false\n', now: 'done: false\n' } });
      expect(feature([storm, adr], open).offending).toEqual([adr]);
      const already = files({ [storm]: { base: 'done: true\n', now: 'done: true\n' } });
      expect(feature([storm, adr], already).offending).toEqual([adr]);
    });

    it('refuses any other change to the record, a record the storm does not name, and a new record', () => {
      const reworded = files({ [adr]: { base: proposed, now: proposed.replace('Proposed', 'Accepted') + 'More.\n' } });
      expect(feature([storm, adr], reworded).offending).toEqual([adr]);
      const other = proposed.replaceAll(storm, 'conventions/storms/another.yaml');
      const unnamed = files({ [adr]: { base: other, now: other.replace('Proposed', 'Accepted') } });
      expect(feature([storm, adr], unnamed).offending).toEqual([adr]);
      const added = files({ [adr]: { now: proposed.replace('Proposed', 'Accepted') } });
      expect(feature([storm, adr], added).offending).toEqual([adr]);
    });
  });

  it('architecture mode asks for the decision, and is satisfied by one in the same change', () => {
    const silent = check('architecture', ['typescript/src/Architecture/Domain/Entity.ts']);
    expect(silent.ok).toBe(false);
    expect(silent.problems[0]).toMatch(/records no decision/);

    const recorded = check('architecture', [
      'typescript/src/Architecture/Domain/Entity.ts',
      'docs/adr/0010-something.md',
    ]);
    expect(recorded).toMatchObject({ ok: true });
  });

  it('architecture mode has nothing to say about a change that decides nothing', () => {
    expect(check('architecture', ['typescript/src/Contexts/Notes/Domain/Note/Note.ts'])).toMatchObject({ ok: true });
  });
});

describe('what a change touches, uncommitted', () => {
  it('names each file of an untracked directory, never the directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'modes-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: root });
      mkdirSync(join(root, 'src/New/Deep'), { recursive: true });
      writeFileSync(join(root, 'src/New/a.ts'), '');
      writeFileSync(join(root, 'src/New/Deep/b.ts'), '');
      expect(changedFiles('working', root).sort()).toEqual(['src/New/Deep/b.ts', 'src/New/a.ts']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
