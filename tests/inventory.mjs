import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftFiles, drafts } from '../src/chapters.mjs';
import { citedBy } from '../src/cited.mjs';
import { checkManifest } from '../src/reference.mjs';
import { git } from '../src/processes.mjs';
import { engine } from '../src/sources.mjs';

const root = mkdtempSync(join(tmpdir(), 'site-inventory-'));
try {
  const manifest = join(root, 'drafts.json');
  const read = () => draftFiles(manifest);
  assert.throws(read, /ENOENT/);
  writeFileSync(manifest, '[invalid');
  assert.throws(read, SyntaxError);
  writeFileSync(manifest, '[]');
  assert.deepEqual(read(), []);
  writeFileSync(manifest, '[]'.padEnd(65537));
  assert.throws(read, /small regular draft manifest/);
  for (const data of [null, {}, 'note', [1], [['note']], ['note', 'note'], [''], ['../note'],
    ['a/b'], ['note.md'], ['Note'], ['a--b'], ['a-'], ['note\n'], ['a_b'], ['x%2fy']]) {
    writeFileSync(manifest, JSON.stringify(data));
    assert.throws(read, /draft/i);
  }
  writeFileSync(manifest, '["new-note"]');
  assert.deepEqual(read(), ['docs/design/new-note.md']);
  const link = join(root, 'link.json');
  symlinkSync(manifest, link);
  assert.throws(() => draftFiles(link), /regular/);
  const files = git(engine.root, 'ls-files', '-z', 'docs').split('\0').filter(Boolean);
  checkManifest(files);
  assert.throws(() => checkManifest([...files, 'docs/design/unregistered.md']));
  const omitted = drafts[0] ?? 'docs/README.md';
  assert.throws(() => checkManifest(files.filter(file => file !== omitted)));
  assert.throws(() => citedBy('0.0.0'), /Review src\/cited\.mjs/);
  console.log('Draft syntax and exact documentation inventory checked');
} finally {
  rmSync(root, { recursive: true, force: true });
}
