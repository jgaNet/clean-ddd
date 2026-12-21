import { loadArchitectureContract, repositoryRoot } from './index';

import { affectedCommand, affectedTests, findTestFiles } from './affected';

const root = repositoryRoot();
const contract = loadArchitectureContract(root, 'typescript');
const contexts = 'typescript/src/Contexts';
const testOf = (context: string) =>
  `${contexts}/${context}/Presentation/API/REST/Routes/${context.toLowerCase()}.e2e.spec.ts`;
const digest = `${contexts}/Notifications/Presentation/API/REST/Routes/digest.e2e.spec.ts`;
const testFiles = [
  ...['Notes', 'Security', 'Notifications', 'Tracker'].map(testOf),
  digest,
  'typescript/src/Bootstrap/Fastify/mcp.e2e.spec.ts',
  'typescript/src/Bootstrap/Fastify/home.e2e.spec.ts',
];
const texts: Record<string, string> = {
  [testOf('Security')]: "describe('Security → Notes', () => {});",
  // Notifications' test of a shared note reaches Notes through the event the relationship carries; its digest does not.
  [testOf('Notifications')]: "it('tells the recipient when a note is shared (NoteShared)', () => {});",
  [digest]: "it('sends the weekly digest', () => {});",
  'typescript/src/Bootstrap/Fastify/mcp.e2e.spec.ts': "import { NoteId } from '@Contexts/Notes/Domain/Note/NoteId';",
  'typescript/src/Bootstrap/Fastify/home.e2e.spec.ts': "it('answers the home page', () => {});",
};
// Security → Notes (a port Notes owns), Security → Notifications, Notes → Notifications (integration events).
const relationships = [
  { upstream: 'Security', downstream: 'Notes', mechanism: 'owned-port' as const },
  { upstream: 'Security', downstream: 'Notifications', mechanism: 'integration-event' as const },
  { upstream: 'Notes', downstream: 'Notifications', mechanism: 'integration-event' as const },
];
const contractsOf = (upstream: string, downstream: string) =>
  upstream === 'Notes' && downstream === 'Notifications' ? ['NoteShared'] : [];
const select = (changed: string[], among = relationships) =>
  affectedTests({
    contract,
    base: 'origin/main',
    changed,
    relationships: among,
    testFiles,
    read: path => texts[path] ?? '',
    contractsOf,
  });

describe('the end-to-end tests a change reaches (ADR 49)', () => {
  it('a change to a context runs its tests, the downstream tests that reach it and the transport tests that name it', () => {
    const affected = select([`${contexts}/Notes/Domain/Note/Note.ts`]);
    expect(affected.everything).toBe(false);
    expect(affected.contexts).toEqual([
      { id: 'Notes', why: 'changed' },
      { id: 'Notifications', why: 'downstream of Notes: its tests that name it or what the relationship carries' },
      { id: 'Security', why: "upstream of Notes: the relationship's test (Security → Notes)" },
    ]);
    expect(affected.tests).toEqual(
      [
        testOf('Notes'),
        testOf('Notifications'),
        testOf('Security'),
        'typescript/src/Bootstrap/Fastify/mcp.e2e.spec.ts',
      ].sort((a, b) => a.localeCompare(b)),
    );
    // The digest goes through nothing Notes carries; Tracker relates to nothing.
    expect(affected.tests).not.toContain(digest);
    expect(affected.tests).not.toContain(testOf('Tracker'));
  });

  it('goes one step downstream, not further, and upstream runs only the test named for the pair', () => {
    // Security → Notes and Security → Notifications: both are directly downstream; neither has a test that names Security.
    const affected = select([`${contexts}/Security/Domain/Account/Account.ts`]);
    expect(affected.contexts.map(context => context.id)).toEqual(['Security', 'Notes', 'Notifications']);
    expect(affected.tests).toEqual([testOf('Security')]);

    // Without Security → Notifications, Notifications is two steps away, and not even considered.
    const chain = select([`${contexts}/Security/Domain/Account/Account.ts`], [relationships[0], relationships[2]]);
    expect(chain.contexts.map(context => context.id)).toEqual(['Security', 'Notes']);

    // Notifications is downstream of both: of each, only a test named for the pair runs, and none is named for it.
    const leaf = select([`${contexts}/Notifications/module.local.ts`]);
    expect(leaf.contexts.map(context => context.id)).toEqual(['Notifications', 'Security', 'Notes']);
    expect(leaf.tests).toEqual([digest, testOf('Notifications')].sort((a, b) => a.localeCompare(b)));
  });

  it('a context nothing relates to runs its own tests alone', () => {
    const affected = select([`${contexts}/Tracker/Domain/Operation.ts`]);
    expect(affected.contexts).toEqual([{ id: 'Tracker', why: 'changed' }]);
    expect(affected.tests).toEqual([testOf('Tracker')]);
  });

  it('the building blocks, the shared kernel, the composition root and the configuration run everything', () => {
    for (const file of [
      'typescript/src/Architecture/Domain/Entity.ts',
      'typescript/src/SharedKernel/Domain/Role.ts',
      'typescript/src/Bootstrap/Fastify/createApplication.ts',
      'typescript/package.json',
      'typescript/src/Contexts/Undeclared/Thing.ts',
    ]) {
      const affected = select([`${contexts}/Tracker/Domain/Operation.ts`, file]);
      expect(affected).toMatchObject({ everything: true, tests: [...testFiles].sort((a, b) => a.localeCompare(b)) });
      expect(affected.reasons).toHaveLength(1);
      expect(affected.reasons[0]).toContain(file);
    }
  });

  it('a changed test runs; documents, the contract and other languages select nothing', () => {
    expect(select(['typescript/src/Bootstrap/Fastify/home.e2e.spec.ts']).tests).toEqual([
      'typescript/src/Bootstrap/Fastify/home.e2e.spec.ts',
    ]);
    const nothing = select([
      'typescript/README.md',
      'conventions/architecture.yaml',
      'docs/adr/0001-result-instead-of-exceptions.md',
      'rust/src/lib.rs',
      'tools/src/cli.ts',
    ]);
    expect(nothing).toMatchObject({ everything: false, contexts: [], tests: [] });
  });

  it('a deleted test is not run', () => {
    expect(select(['typescript/src/Bootstrap/Fastify/gone.e2e.spec.ts']).tests).toEqual([]);
  });

  it('runs the selection with the binding’s command, from the language’s directory', () => {
    expect(affectedCommand(contract, [testOf('Notes')])).toBe(
      "yarn -s test 'src/Contexts/Notes/Presentation/API/REST/Routes/notes.e2e.spec.ts'",
    );
    expect(affectedCommand(contract, [])).toBeUndefined();
  });

  it('an application whose language is at its root (`root: .`) selects the same way, the shared files aside', () => {
    const application = {
      ...contract,
      language: { ...contract.language, root: '.' },
      contextsTree: { ...contract.contextsTree, path: 'src/Contexts' },
      relationshipTests: { suffix: '.e2e.spec.ts', run: 'yarn -s test --runTestsByPath {files}' },
    };
    const own = (context: string) => `src/Contexts/${context}/routes.e2e.spec.ts`;
    const files = [own('Notes'), own('Tracker'), 'src/Bootstrap/home.e2e.spec.ts'];
    const pick = (changed: string[]) =>
      affectedTests({
        contract: application,
        base: 'origin/main',
        changed,
        relationships,
        testFiles: files,
        read: () => '',
      });

    expect(
      pick(['src/Contexts/Tracker/Domain/Operation.ts', 'conventions/storms/a-feature.yaml', 'docs/adr/0001-x.md']),
    ).toMatchObject({ everything: false, tests: [own('Tracker')] });
    expect(pick(['package.json'])).toMatchObject({ everything: true });
    expect(affectedCommand(application, [own('Tracker')])).toBe(
      "yarn -s test --runTestsByPath 'src/Contexts/Tracker/routes.e2e.spec.ts'",
    );
  });

  it('finds the reference’s end-to-end tests in its tree', () => {
    const found = findTestFiles(root, contract, '.e2e.spec.ts');
    expect(found).toContain('typescript/src/Contexts/Notes/Presentation/API/REST/Routes/note.routes.e2e.spec.ts');
    expect(found.every(file => file.startsWith('typescript/') && !file.includes('node_modules'))).toBe(true);
  });
});
