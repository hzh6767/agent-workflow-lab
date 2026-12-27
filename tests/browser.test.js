// Run a throwaway copy of the real static page in Chrome. No npm dependencies.
'use strict';

const { spawnSync } = require('node:child_process');
const { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const chrome = process.env.CHROME_BIN ||
  (process.env.GITHUB_ACTIONS && process.platform === 'linux' ? 'google-chrome' : '');
if (!chrome) {
  console.log('Browser tests skipped. Set CHROME_BIN to a Chrome or Chromium executable to run them.');
  process.exit(0);
}

function exercise() {
  const $ = (selector) => {
    const element = document.querySelector(selector);
    if (!element) throw new Error('Missing element ' + selector);
    return element;
  };
  const click = (selector) => $(selector).click();
  const enter = (selector, value, event = 'input') => {
    const el = $(selector);
    el.value = value;
    el.dispatchEvent(new Event(event, { bubbles: true }));
  };
  let passed = 0;
  const check = (ok, message) => {
    if (!ok) throw new Error('Check ' + (passed + 1) + ' failed. ' + message);
    passed++;
  };
  const note = $('#notes').value;
  const original = JSON.parse($('#json').value).nodes;
  const current = () => JSON.parse($('#json').value);
  const viewing = () => $('#run-summary').textContent;
  const switchTo = (n) => {
    $('#version').selectedIndex = n;
    $('#version').dispatchEvent(new Event('change'));
  };
  check($('#run-context').hidden, 'No history initially');
  click('#validate');
  check($('#message').textContent.startsWith('VALID'), 'Sample validates');
  click('#run');
  const initial = $('#output').textContent;
  check(viewing().includes('#1') && viewing().includes('Current edit'), 'New run is current');
  check($('#pass-rate').textContent === '100%', 'Sample passes');
  check($('#runs .run').getAttribute('aria-pressed') === 'true', 'Selected run is announced');
  click('[data-id="evaluator-1"]');
  check(viewing().includes('Current edit'), 'Selection is not an edit');
  enter('#node-field', 'API');
  enter('#match-mode', 'whole', 'change');
  check(viewing().includes('Earlier edit'), 'Check changes invalidate the old result');
  click('[data-id="input-1"]');
  enter('#node-field', 'capital.');
  enter('#notes', 'Another source.');
  click('#run');
  check($('#pass-rate').textContent === '50%', 'One pass, one review');
  check($('#eval-log').textContent.includes('Whole word or phrase'), 'Mode is shown');
  check($('#eval-log').textContent.includes('Step 5'), 'Evaluator step is shown');
  check($('#eval-log').textContent.includes('REVIEW'), 'Whole mode avoids partial matches');
  const second = current();
  click('#runs .run:nth-child(2)');
  check(viewing().includes('#1') && viewing().includes('Earlier edit'), 'Historical banner');
  check($('#output').textContent === initial, 'The original result is visible');
  click('#open-run');
  check($('#version').selectedIndex === 1 && $('#run-count').textContent === '0', 'Fresh draft');
  check($('#notes').value === note, 'Historical notes restored');
  check(JSON.stringify(current().nodes) === JSON.stringify(original), 'Every historical setting restored');
  check($('#run-context').hidden, 'Fresh draft has no selected run');
  enter('#node-field', 'changed in copy');
  switchTo(0);
  check(viewing().includes('#1'), 'Viewing choice survives draft switch');
  check(current().notes === second.notes, 'Old notes did not overwrite the newer ones');
  check(JSON.stringify(current().nodes) === JSON.stringify(second.nodes), 'Source graph is unchanged');
  click('#open-run');
  check(JSON.stringify(current().nodes) === JSON.stringify(original), 'Previous copy did not edit history');
  click('#run');
  check($('#output').textContent === initial, 'Reopening deterministic steps reproduces the result');
  click('[data-add="tool"]');
  check(viewing().includes('Earlier edit'), 'Adding a node invalidates the result');
  click('#run');
  click('#inspector .move-controls button');
  check(viewing().includes('Earlier edit'), 'Reordering invalidates the result');
  click('#run');
  click('#inspector .danger');
  check(viewing().includes('Earlier edit'), 'Removing a node invalidates the result');
  click('#run');
  enter('#notes', 'Fresh notes.');
  check(viewing().includes('Earlier edit'), 'Note edits invalidate the result');
  for (let i = 0; i < 14; i++) click('#run');
  check(document.querySelectorAll('#runs .run').length === 12, 'History has a bound');
  check($('#run-count').textContent === '18', 'Totals include evicted rows');
  click('#tab-json');
  enter('#json', JSON.stringify({ nodes: [
    { id: 'a', type: 'input', config: { text: 'ready' } },
    { id: 'b', type: 'tool', config: { operation: 'timestmp' } },
    { id: 'c', type: 'evaluator', config: { expected: 'ready' } },
    { id: 'd', type: 'output' },
  ] }));
  click('#import');
  check($('#message').textContent.includes('step 2'), 'Validation identifies the bad operation');
  click('#run');
  check(viewing().includes('Stopped'), 'Stopped run is marked');
  check($('#output').textContent.includes('Last completed value\nready'), 'Partial value is labeled');
  check($('#eval-log').textContent.includes('before any checks'), 'Stopped checks are distinguished');
  check($('#pass-rate').textContent === '—', 'Unexecuted checks do not alter the denominator');
  click('[data-id="b"]');
  enter('#node-field', 'count');
  click('#run');
  check($('#output').textContent === 'ready [words=1]', 'Operation can be repaired');
  check($('#pass-rate').textContent === '100%', 'Fixed operation reaches the evaluator');
  click('#reset');
  check($('#run-context').hidden && $('#version').options.length === 1, 'Reset clears history');
  check($('#notes').value === note, 'Reset restores sample notes');
  return passed;
}

function report() {
  try {
    const n = exercise();
    if (window.firstPageError) throw new Error(window.firstPageError);
    document.body.textContent = 'Checks passed ' + n;
  } catch (err) {
    document.body.textContent = 'Check failure ' + encodeURIComponent(err.stack || err.message);
  }
}

const root = join(__dirname, '..');
const temp = mkdtempSync(join(tmpdir(), 'static-ui-'));
try {
  for (const file of ["app.js","workflow-core.js"]) {
    copyFileSync(join(root, file), join(temp, file));
  }
  const entry = join(temp, 'index.html');
  const html = readFileSync(join(root, 'index.html'), 'utf8')
    .replace('<head>', '<head><script>addEventListener("error", e => { window.firstPageError ||= e.message || "Script error"; });</script>')
    .replace('</body>', () => '<script>' + exercise + '\n(' + report + ')();</script></body>');
  writeFileSync(entry, html);
  const result = spawnSync(chrome, [
    '--headless', '--no-first-run', '--disable-background-networking', '--disable-sync',
    '--user-data-dir=' + join(temp, 'profile'), '--dump-dom', pathToFileURL(entry).href,
  ], { encoding: 'utf8', timeout: 45000, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Chrome exited early. ' + result.stderr.slice(-800));
  const output = result.stdout.match(/<body[^>]*>Checks passed (\d+)\s*<\/body>/);
  if (!output) {
    const error = result.stdout.match(/<body[^>]*>Check failure ([^<]*)<\/body>/);
    throw new Error(error ? decodeURIComponent(error[1].trim()) : 'No test result from Chrome');
  }
  console.log('Browser checks passed ' + output[1]);
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
