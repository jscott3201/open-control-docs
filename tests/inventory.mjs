import assert from 'node:assert/strict';
import { drafts } from '../src/chapters.mjs';
import { citedBy } from '../src/cited.mjs';
import { checkManifest, landing } from '../src/reference.mjs';
import { git } from '../src/processes.mjs';
import { engine } from '../src/sources.mjs';

const files = git(engine.root, 'ls-files', '-z', 'docs').split('\0').filter(Boolean);
checkManifest(files);
assert.throws(() => checkManifest([...files, 'docs/design/unregistered.md']));
const omitted = drafts[0];
assert.throws(() => checkManifest(files.filter(file => file !== omitted)));
// GitHub would read these in a log, so no message shows them as they are.
const [first] = files;
assert.throws(() => checkManifest([...files, 'docs/##[error]x\n::error::y.md']), { name: 'Error', message: `The engine's documentation and the lists here differ: docs/#\\u{23}[error]x\\u{a}::error::y.md` });
assert.throws(() => checkManifest([...files, first]), { message: `The engine's documentation and the lists here differ: ${first}` });
assert.throws(() => checkManifest([...files.slice(1), 'docs/other.md']), /differ: docs\/other\.md, /);
assert.throws(() => landing('<p ##[add-mask]x>y</p>'), { name: 'Error', message: 'site/index.md: <p> cannot have the attribute #\\u{23}[add-mask]x' });
assert.throws(() => landing('<a href="x\n::error::y">z</a>'), { name: 'Error', message: 'site/index.md: the link "x\\u{a}::error::y" leads to no chapter' });
assert.throws(() => landing('<script>x</script>'), /only elements and text are allowed/);
assert.throws(() => landing('<img>'), /<img> is not allowed/);
assert.match(landing('<h1 id="x">y</h1><a href="quickstart.html">z</a>') ?? '', /^<h2 id="x">y<\/h2><a href="\/open-control-docs\/engine\/quickstart\.html">z<\/a>$/);
assert.throws(() => citedBy('0.0.0'), /Review src\/cited\.mjs/);
console.log('Exact documentation inventory checked');
