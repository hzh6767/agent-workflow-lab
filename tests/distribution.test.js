'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { build, standalone } = require('../scripts/package.js');
const { runSuite } = require('../run-cases.js');

const example = join(__dirname, '..', 'examples', 'citations.json');
const cli = join(__dirname, '..', 'run-cases.js');
const when = '2025-07-03T00:00:00.000Z';
const temp = mkdtempSync(join(tmpdir(), 'workflow-cases-'));
const input = join(temp, '工作流 cases.json');

function invoke(code, ...args) {
  const child = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', timeout: 15000, cwd: temp,
  });
  assert.ifError(child.error);
  assert.equal(child.status, code, child.stderr + child.stdout.slice(0, 200));
  if (!args.includes('--json')) return child.stdout + child.stderr;
  assert.equal(child.stderr, '');
  return JSON.parse(child.stdout);
}

try {
  const raw = readFileSync(example, 'utf8');
  const report = invoke(0, example, '--json', '--at', when);
  assert.deepEqual(report, runSuite(raw, new Date(when)));
  assert.equal(report.passed, 3);
  writeFileSync(input, '\uFEFF' + raw);
  assert.deepEqual(invoke(0, input, '--at', when, '--json'), report);
  writeFileSync(input, 'null');
  assert.match(invoke(2, input, '--json').error, /workflow object/);
  assert.match(invoke(0, example), /3\/3 passed/);
  const doc = JSON.parse(raw);
  doc.cases[0].expected = 'never print this private assertion';
  doc.cases[1].notes = 'other private source text';
  writeFileSync(input, JSON.stringify(doc));
  const review = invoke(1, '--json', input);
  assert.equal(review.review, 2);
  assert.equal(review.results[0].finalPassed, false);
  assert.equal(review.results[1].finalPassed, true);
  assert.deepEqual(review.results[1].failedSteps, [4]);
  assert.doesNotMatch(JSON.stringify(review), /private/);
  assert.match(invoke(1, input), /failed steps 4/);
  doc.nodes[4] = { id: 'stamp', type: 'tool', x: 800, config: { operation: 'timestamp' } };
  doc.cases = [{ id: 'clock', input: 'Summary', expected: when }];
  writeFileSync(input, JSON.stringify(doc));
  assert.equal(invoke(0, input, '--json', '--at', when).results[0].finalPassed, true);
  assert.match(invoke(2, input, '--at', '2025-02-31T00:00:00.000Z', '--json').error, /UTC/);
  doc.nodes[4].config.operation = 'bad';
  writeFileSync(input, JSON.stringify(doc));
  const stopped = invoke(1, input, '--json');
  assert.equal(stopped.stopped, 1);
  assert.equal(stopped.results[0].finalPassed, null);
  delete doc.cases;
  writeFileSync(input, JSON.stringify(doc));
  assert.match(invoke(2, input, '--json').error, /no test cases/);
  writeFileSync(input, '{"private": malformed}');
  assert.equal(invoke(2, input, '--json').error, 'Invalid workflow JSON.');
  assert.match(invoke(2, '--json').error, /Usage/);

  const checksum = build(temp);
  const bytes = readFileSync(join(temp, 'Agent-Workflow-Lab.html'));
  const html = bytes.toString('utf8');
  assert.equal(html, standalone());
  assert.equal(createHash('sha256').update(bytes).digest('hex') + '  Agent-Workflow-Lab.html', checksum);
  assert.equal(readFileSync(join(temp, 'SHA256SUMS.txt'), 'utf8'), checksum + '\n');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /MIT License/);
  assert.doesNotMatch(html, /<script\s+src/i);
  const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), (m) => m[1]);
  assert.equal(scripts.length, 3);
  ['workflow-core.js', 'cases-view.js', 'app.js'].forEach((name, i) => {
    assert.equal(scripts[i], readFileSync(join(__dirname, '..', name), 'utf8').replace(/\r\n?/g, '\n'));
    assert.ok(html.includes("'sha256-" + createHash('sha256').update(scripts[i]).digest('base64') + "'"));
  });
  console.log('CLI and offline package passed · ' + checksum);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
