import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const file = (name) => new URL(name, import.meta.url);
const read = (name) => readFileSync(file(name), 'utf8').replaceAll('\r\n', '\n').trim();
const code = [
  "(() => { 'use strict';",
  read('split.mjs').replace(/^export /gm, ''),
  read('app.js'),
  '})();',
].join('\n');
assert.doesNotMatch(code, /<\/script/i);
const digest = createHash('sha256').update(code).digest('base64');
const html =
  read('page.html')
    .replace('__HASH__', () => digest)
    .replace('/*STYLE*/', () => read('style.css'))
    .replace('/*PROGRAM*/', () => code) + '\n';
assert(!html.includes('__HASH__') && html.includes(code) && html.includes('sha256-' + digest));
const output = file('docs/index.html');
if (process.argv.includes('--check')) {
  assert(
    readFileSync(output, 'utf8') === html,
    'Run npm run build to refresh the offline page.',
  );
} else {
  mkdirSync(file('docs/'), { recursive: true });
  writeFileSync(output, html);
}
console.log(
  Buffer.byteLength(html) + ' bytes · ' + createHash('sha256').update(html).digest('hex'),
);
