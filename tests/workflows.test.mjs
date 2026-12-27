import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const dir = new URL('../.github/workflows/', import.meta.url);
const files = await Promise.all((await readdir(dir)).map(async (name) => ({ name, text: await readFile(new URL(name, dir), 'utf8') })));

/** The text of every run step, including block scalars. */
function runBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  lines.forEach((line, i) => {
    const match = /^(\s*)(?:- )?run:\s*(.*)$/.exec(line);
    if (!match) return;
    const indent = line.search(/\S/);
    const body = [match[2]];
    for (let j = i + 1; j < lines.length && (!lines[j].trim() || lines[j].search(/\S/) > indent); j++) body.push(lines[j]);
    blocks.push(body.join('\n'));
  });
  return blocks;
}

for (const { name, text } of files) {
  test(`${name} follows the workflow rules`, () => {
    const code = text.replace(/^\s*#.*$/gm, '');
    assert.doesNotMatch(code, /pull_request_target|workflow_run/);
    assert.match(code, /^permissions: \{\}$/m);
    assert.match(code, /^ {0,4}concurrency:$/m);
    for (const [, ref] of code.matchAll(/uses:\s*(.+)$/gm)) assert.match(ref, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    for (const block of runBlocks(code)) assert.ok(!block.includes('${{'), `an expression inside a run step:\n${block}`);
    const jobs = code.split(/^jobs:$/m)[1].split(/^(?= {2}[\w-]+:$)/m).filter((j) => j.trim());
    for (const job of jobs) {
      assert.match(job, /^ {4}timeout-minutes: \d+$/m);
      assert.match(job, /^ {4}permissions:$/m);
    }
    assert.equal((code.match(/actions\/checkout@/g) ?? []).length, (code.match(/persist-credentials: false/g) ?? []).length);
    for (const [line] of code.matchAll(/^.*npm ci.*$/gm)) assert.match(line, /--ignore-scripts/);
  });
}

test('the required job is named check', () => {
  assert.match(files.find((f) => f.name === 'check.yml').text, /^ {2}check:\n {4}name: check$/m);
});

test('no job both decodes a submission and holds a write token', () => {
  const { text } = files.find((f) => f.name === 'intake.yml');
  const jobs = text.split(/^jobs:$/m)[1].split(/^(?= {2}[\w-]+:$)/m).filter((j) => /^ {2}[\w-]+:$/m.test(j));
  assert.equal(jobs.length, 4);
  for (const job of jobs) {
    const writes = /^ {6}[\w-]+: write/m.test(job);
    assert.equal(/npm ci|intake\.mjs prepare/.test(job), !writes);
    assert.equal(/intake\.mjs finish/.test(job), writes);
  }
  const accept = jobs.find((j) => j.startsWith('  accept:'));
  assert.ok(accept.indexOf('/permission') < accept.indexOf('actions/checkout'));
  assert.match(text, /isCrossRepository \| not/);
});

test('check runs on pull requests to main and trusts the rules on main', () => {
  const { text } = files.find((f) => f.name === 'check.yml');
  assert.match(text, /pull_request:\n {4}branches: \[main\]\n {4}types: \[opened, synchronize, reopened, edited\]/);
  assert.match(text, /path: base\n {10}ref: main/);
});
