/* Real assertions for the deterministic workflow engine.
   Run with: node tests/index.test.js  (also wired to `npm test`) */
'use strict';
const assert = require('assert');
const core = require('../workflow-core.js');
let passed = 0;
const tests = [];
function test(name, fn) {
  tests.push([name, fn]);
}

const NOTES =
  'The local runtime is deterministic. Provider keys are never transmitted. Citations matter for trust.';

test('selectContext returns only sentences matching the lookup phrase', () => {
  const out = core.selectContext(NOTES, 'citation');
  assert.strictEqual(out, 'Citations matter for trust', 'unexpected selection: ' + out);
  assert.ok(!/Provider keys/.test(out), 'unrelated sentence leaked into context');
});

test('selectContext matches case-insensitively, splits on any term, and ignores an empty phrase', () => {
  assert.strictEqual(core.selectContext(NOTES, 'DETERMINISTIC'), 'The local runtime is deterministic');
  assert.strictEqual(core.selectContext(NOTES, ''), '', 'empty phrase must match nothing');
  assert.strictEqual(
    core.selectContext(NOTES, 'zzz-not-present'),
    '',
    'absent phrase must yield no context',
  );
  assert.strictEqual(
    core.selectContext(NOTES, 'provider orphan-words'),
    'Provider keys are never transmitted',
    'any term in the phrase is enough',
  );
});

test('retriever selects relevant sentences for Unicode lookup terms', () => {
  const notes = '缓存保存在本地。引用可以追溯来源！运行会生成日志？';
  assert.strictEqual(core.selectContext(notes, '引用'), '引用可以追溯来源');
  assert.strictEqual(core.selectContext('A plain cafe. The café is open.', 'café'), 'The café is open');
  assert.strictEqual(core.selectContext('First. Тест работает!', 'ТЕСТ'), 'Тест работает');
  assert.strictEqual(core.selectContext(notes, '。！？'), '');
});

test('interpolate fills {{input}} and {{context}}', () => {
  const out = core.interpolate('A {{input}} B {{context}} C', 'IN', 'CTX');
  assert.strictEqual(out, 'A IN B CTX C');
});

test('interpolate never re-scans substituted data for the other token', () => {
  assert.strictEqual(
    core.interpolate('{{input}}', 'keep {{context}} literal', 'CTX'),
    'keep {{context}} literal',
    'input data must not be rescanned for {{context}}',
  );
  assert.strictEqual(
    core.interpolate('{{input}}|{{context}}', 'IN', 'ctx has {{input}}'),
    'IN|ctx has {{input}}',
    'context data must not be rescanned for {{input}}',
  );
});

test('retriever feeds the prompt {{context}} even when placed after the prompt', () => {
  const nodes = [
    { id: 'i', type: 'input', name: 'Input', x: 0, config: { text: 'explain' } },
    {
      id: 'p',
      type: 'prompt',
      name: 'Prompt',
      x: 100,
      config: { template: 'Q:{{input}}|C:{{context}}' },
    },
    { id: 'r', type: 'retriever', name: 'Retriever', x: 900, config: { query: 'citations' } },
    { id: 'o', type: 'output', name: 'Output', x: 1000, config: { prefix: '' } },
  ];
  const res = core.runWorkflow(nodes, NOTES);
  const promptTrace = res.trace.find((t) => t.type === 'prompt');
  assert.ok(
    /C:Citations matter for trust/.test(res.output),
    'prompt did not receive retriever context: ' + res.output,
  );
  assert.ok(
    !/Provider keys/.test(promptTrace.detail),
    'prompt received raw notes instead of retriever selection',
  );
  assert.ok(
    !/Context:/.test(res.output) || !/Provider keys/.test(res.output),
    'raw notes must not be substituted while a retriever exists',
  );
  const retrieverTrace = res.trace.find((t) => t.type === 'retriever');
  assert.ok(
    /Context selected/.test(retrieverTrace.detail),
    'retriever trace missing: ' + retrieverTrace.detail,
  );
});

test('a graph without retrievers falls back to the raw notes', () => {
  const nodes = [
    { id: 'p', type: 'prompt', name: 'Prompt', x: 0, config: { template: 'C:{{context}}' } },
  ];
  assert.strictEqual(core.runWorkflow(nodes, NOTES).output, 'C:' + NOTES);
});

test('runContext joins the selections of several retrievers', () => {
  const nodes = [
    { id: 'r1', type: 'retriever', x: 0, config: { query: 'citations' } },
    { id: 'r2', type: 'retriever', x: 1, config: { query: 'provider' } },
  ];
  assert.strictEqual(
    core.runContext(nodes, NOTES),
    'Citations matter for trust Provider keys are never transmitted',
  );
});

test('one failing evaluator fails the whole run', () => {
  const nodes = [
    { id: 'i', type: 'input', name: 'Input', x: 0, config: { text: 'citations matter' } },
    { id: 'e1', type: 'evaluator', name: 'E1', x: 100, config: { expected: 'citation' } },
    { id: 'e2', type: 'evaluator', name: 'E2', x: 200, config: { expected: 'zzz-absent-phrase' } },
  ];
  const res = core.runWorkflow(nodes, NOTES);
  assert.strictEqual(res.evaluations.length, 2);
  assert.deepStrictEqual(
    res.evaluations.map((e) => e.ok),
    [true, false],
  );
  assert.strictEqual(res.passed, false, 'run with a failing evaluator must not pass');
});

test('literal [PASS] in input text cannot fake a pass', () => {
  const nodes = [
    { id: 'i', type: 'input', name: 'Input', x: 0, config: { text: '[PASS] but unrelated' } },
    { id: 'e', type: 'evaluator', name: 'E', x: 100, config: { expected: 'citation' } },
  ];
  const res = core.runWorkflow(nodes, NOTES);
  assert.ok(/\[PASS\]/.test(res.output), 'sanity: literal marker is present in output');
  assert.strictEqual(res.passed, false, 'substring scan must not decide the verdict');
});

test('passed is null when a run has no evaluators', () => {
  const nodes = [{ id: 'i', type: 'input', name: 'Input', x: 0, config: { text: 'x' } }];
  assert.strictEqual(core.runWorkflow(nodes, NOTES).passed, null);
});

test('an evaluator with an empty expected phrase fails', () => {
  assert.strictEqual(core.evaluate('anything', ''), false);
  assert.strictEqual(core.runPassed([{ ok: false }]), false);
  assert.strictEqual(core.runPassed([{ ok: true }, { ok: true }]), true);
});

test('median computes a real median, not the latest value', () => {
  assert.strictEqual(core.median([30, 10, 20]), 20);
  assert.strictEqual(core.median([10, 20, 30, 40]), 25);
  assert.strictEqual(core.median([7]), 7);
  assert.strictEqual(core.median([]), null);
  assert.strictEqual(core.median(['5', 1]), 3, 'numeric strings should coerce');
});

test('transform operations behave as documented', () => {
  assert.strictEqual(core.applyTransform('abc', 'uppercase'), 'ABC');
  assert.strictEqual(
    core.applyTransform('ab', null),
    'ab',
    'an omitted operation defaults to summarizing the first two sentences',
  );
  assert.strictEqual(core.applyTransform('a. b. c. d.', 'summarize'), 'a. b.');
  assert.strictEqual(core.applyTransform('hi', 'json'), JSON.stringify({ text: 'hi', length: 2 }));
});

test('tool count is deterministic and timestamp uses the injected clock', () => {
  assert.strictEqual(core.applyTool('two words', 'count'), 'two words [words=2]');
  const at = new Date('2026-01-02T03:04:05.000Z');
  assert.strictEqual(core.applyTool('x', 'timestamp', at), 'x @ 2026-01-02T03:04:05.000Z');
});

test('normalizeNodes coerces config values to strings', () => {
  const nodes = core.normalizeNodes([
    { id: 'p', type: 'prompt', name: 'P', x: '5', config: { template: 5 } },
  ]);
  assert.strictEqual(nodes.length, 1);
  assert.strictEqual(nodes[0].config.template, '5');
  assert.strictEqual(nodes[0].x, 5, 'x should coerce to a number');
  assert.doesNotThrow(
    () => core.runWorkflow(nodes, NOTES),
    'a numeric template used to throw on .replace',
  );
});

test('normalizeNodes drops disallowed types and id-less nodes, and rejects oversized graphs', () => {
  const nodes = core.normalizeNodes([
    { id: 'ok', type: 'input', config: { text: 'a' } },
    { id: 'bad', type: 'sql', config: {} },
    { type: 'input', config: { text: 'no id' } },
  ]);
  assert.strictEqual(nodes.length, 1, 'only the allow-listed, id-bearing node survives');
  assert.throws(
    () => core.normalizeNodes(new Array(51).fill({ id: 'x', type: 'input' })),
    /Invalid graph/,
  );
  assert.throws(() => core.normalizeNodes(null), /Invalid graph/);
});

test('normalizeNodes keeps only the first node for a duplicated id', () => {
  const nodes = core.normalizeNodes([
    { id: 'dup', type: 'input', config: { text: 'first' } },
    { id: 'dup', type: 'output', config: { prefix: 'second' } },
  ]);
  assert.strictEqual(nodes.length, 1, 'a duplicated id must not yield two nodes');
  assert.strictEqual(nodes[0].config.text, 'first', 'the first occurrence wins');
  assert.strictEqual(core.runWorkflow(nodes, NOTES).error, null, 'the graph still runs');
});

test('node order follows the x coordinate', () => {
  const ordered = core.orderNodes([
    { id: 'b', x: 20 },
    { id: 'a', x: 10 },
  ]);
  assert.deepStrictEqual(
    ordered.map((n) => n.id),
    ['a', 'b'],
  );
});

test('an unsupported node type stops the run with an error trace row', () => {
  const nodes = [
    { id: 'i', type: 'input', name: 'Input', x: 0, config: { text: 'a' } },
    { id: 'z', type: 'sql', name: 'Z', x: 5, config: {} },
    { id: 'o', type: 'output', name: 'Output', x: 9, config: { prefix: '' } },
  ];
  const res = core.runWorkflow(nodes, NOTES);
  assert.strictEqual(res.error, 'Unsupported node type: sql');
  assert.strictEqual(res.trace.length, 2, 'the run must stop at the bad node');
  assert.strictEqual(res.trace[1].detail, 'Error: Unsupported node type: sql');
});

test('review markers never change output or satisfy another evaluator', () => {
  const nodes = [
    { type: 'input', config: { text: 'real answer' } },
    { type: 'evaluator', config: { expected: 'answer' } },
    { type: 'evaluator', config: { expected: 'PASS' } },
  ];
  const run = core.runWorkflow(nodes, '');
  assert.strictEqual(run.output, 'real answer');
  assert.deepStrictEqual(
    run.evaluations.map((e) => e.ok),
    [true, false],
  );
  assert.strictEqual(run.trace[1].detail, 'PASS');
  assert.strictEqual(run.passed, false);
  const stopped = core.runWorkflow([...nodes.slice(0, 2), { type: 'missing' }], '');
  assert.ok(stopped.error);
  assert.strictEqual(stopped.passed, false);
});

test('prompt expansion stops before the local text limit is exceeded', () => {
  const run = core.runWorkflow(
    [
      { type: 'input', config: { text: 'x'.repeat(2000) } },
      { type: 'prompt', config: { template: '{{input}}'.repeat(600) } },
    ],
    '',
  );
  assert.match(run.error, /limit/);
  assert.strictEqual(run.passed, false);
});

test('import preserves multilingual notes and repairs overlapping positions', () => {
  const nodes = [
    { id: 'p', type: 'prompt', x: 30, config: { template: '{{context}}' } },
    { id: 'i', type: 'input', x: 20, config: { text: 'hi' } },
  ];
  const imported = core.parseWorkflow(JSON.stringify({ nodes, notes: '私有笔记' }));
  assert.strictEqual(imported.notes, '私有笔记');
  assert.deepStrictEqual(
    imported.nodes.map((n) => n.id),
    ['i', 'p'],
  );
  assert.notStrictEqual(imported.nodes[0].y, imported.nodes[1].y);
  assert.strictEqual(core.parseWorkflow(JSON.stringify({ nodes }), 'fallback').notes, 'fallback');
  assert.throws(() => core.parseWorkflow(JSON.stringify({ nodes: [nodes[0], nodes[0]] })), /unique/);
  assert.throws(() => core.parseWorkflow(JSON.stringify({ nodes: [] })), /supported/);
  assert.throws(() => core.parseWorkflow(' '.repeat(core.MAX_TEXT + 1)), /too large/);
});

test('arrangement and moving preserve actual order across columns without mutating input', () => {
  const nodes = core.arrange(Array.from({ length: core.MAX_NODES }, (_, i) => ({ id: String(i) })));
  assert.strictEqual(new Set(nodes.map((n) => n.x + ',' + n.y)).size, nodes.length);
  const moved = core.moveNode(nodes, '2', 1);
  assert.deepStrictEqual(
    core
      .orderNodes(moved)
      .slice(0, 5)
      .map((n) => n.id),
    ['0', '1', '3', '2', '4'],
  );
  assert.strictEqual(nodes[2].id, '2');
  assert.strictEqual(core.moveNode(nodes, '0', -1), nodes);
});

test('summary handles sentences without spaces in Chinese text', () => {
  assert.strictEqual(core.applyTransform('一。二！三？', 'summarize'), '一。 二！');
});

test('retrieval keeps numbers, dates and URLs intact, including full-width digits', () => {
  const notes =
    '质量是1935.3克。收件日期是2024-06-25。另一份在2024-06-26。\n' +
    'Version 1.2.3 is at https://example.org/lab?view=1. Another note.';
  assert.strictEqual(core.selectContext(notes, '质量'), '质量是1935.3克');
  assert.strictEqual(core.selectContext(notes, '１９３５．３'), '质量是1935.3克');
  assert.strictEqual(core.selectContext(notes, '2024-06-25'), '收件日期是2024-06-25');
  assert.strictEqual(core.selectContext(notes, '1935.32'), '');
  assert.strictEqual(
    core.selectContext(notes, '2024'),
    '收件日期是2024-06-25. 另一份在2024-06-26',
  );
  assert.strictEqual(
    core.selectContext(notes, 'version'),
    'Version 1.2.3 is at https://example.org/lab?view=1',
  );
});

test('retrieval separates words, splits lines and preserves useful singular matches', () => {
  const notes = 'Rapid transit. The capital is large.\nAPI calls are local\nCitations are shown.';
  assert.strictEqual(core.selectContext(notes, 'api'), 'API calls are local');
  assert.strictEqual(core.selectContext(notes, 'citation'), 'Citations are shown');
  assert.strictEqual(core.selectContext('文档API服务。APIX服务。', 'api'), '文档API服务');
  assert.strictEqual(core.selectContext('Café labels.', 'CAFE\u0301'), 'Café labels');
  assert.strictEqual(core.selectContext('A sample. Another example.', 'ample'), '');
});

test('retrievers contribute unique sentences in node order and still show each match', () => {
  const nodes = [
    { type: 'retriever', config: { query: 'forecast' } },
    { type: 'prompt', config: { template: '{{context}}' } },
    { type: 'retriever', config: { query: 'weather' } },
  ];
  const notes = 'Weather station. Weather forecast. Weather forecast.';
  const result = core.runWorkflow(nodes, notes);
  assert.strictEqual(result.output, 'Weather forecast Weather station');
  assert.strictEqual(core.runContext(nodes, notes), result.output);
  assert.match(result.trace[0].detail, /1 new, 1 matched/);
  assert.match(result.trace[2].detail, /1 new, 2 matched/);
  assert.strictEqual(result.error, null);
});

test('the prompt limit applies to the result after empty substitutions', () => {
  const exact = 'a'.repeat(core.MAX_TEXT);
  assert.strictEqual(core.interpolate('{{input}}{{context}}', exact, ''), exact);
  assert.throws(() => core.interpolate('a{{input}}', exact, ''), /limit/);
  assert.throws(() => core.interpolate('x'.repeat(core.MAX_TEXT + 1), '', ''), /limit/);
});

test('a rejected transform cannot replace the last valid result with oversized output', () => {
  const exact = 'a'.repeat(core.MAX_TEXT);
  const result = core.runWorkflow([
    { type: 'input', config: { text: exact } },
    { type: 'output', config: { prefix: 'prefix' } },
  ], '');
  assert.strictEqual(result.passed, false);
  assert.match(result.error, /local text limit/);
  assert.strictEqual(result.output, exact);
  assert.strictEqual(result.trace.length, 2);
});

test('overlong notes stop cleanly even before the first node', () => {
  const result = core.runWorkflow([{ type: 'prompt' }], 'x'.repeat(core.MAX_TEXT + 1));
  assert.strictEqual(result.output, '');
  assert.strictEqual(result.passed, false);
  assert.match(result.trace[0].detail, /Notes exceed/);
});

test('bad runtime nodes stop the run and leave the previous value intact', () => {
  const run = core.runWorkflow([{ type: 'input', config: { text: 'ready' } }, null], '');
  assert.strictEqual(run.passed, false);
  assert.match(run.error, /Invalid node/);
  assert.strictEqual(run.output, 'ready');
  const huge = new Array(core.MAX_NODES + 1).fill({ type: 'input' });
  assert.match(core.runWorkflow(huge, '').error, /node limit/);
});

test('the default keeps substring checks and whole matching avoids partial words', () => {
  assert.strictEqual(core.evaluate('capital', 'API'), true);
  assert.strictEqual(core.evaluate('capital', 'API', 'whole'), false);
  assert.strictEqual(core.evaluate('capital and an API.', 'api', 'whole'), true);
  assert.strictEqual(core.evaluate('API_v2', 'API', 'whole'), false);
  assert.strictEqual(core.evaluate('Said “上海 发布” today', '上海 发布', 'whole'), true);
  assert.strictEqual(core.evaluate('上海市', '上海', 'whole'), false);
  assert.strictEqual(core.evaluate('𐐀api', 'api', 'whole'), false);
  assert.strictEqual(core.evaluate('C++ (a.b+)', 'a.b+', 'whole'), true);
  assert.strictEqual(core.evaluate('axbb', 'a.b+', 'whole'), false);
});

test('whole checks distinguish decimals and date components from complete values', () => {
  assert.strictEqual(core.evaluate('1935.32 g', '1935.3', 'whole'), false);
  assert.strictEqual(core.evaluate('1935.3 g', '1935', 'whole'), false);
  assert.strictEqual(core.evaluate('1,935.3 grams', '935.3', 'whole'), false);
  assert.strictEqual(core.evaluate('1935.3 grams', '1935.3', 'whole'), true);
  assert.strictEqual(core.evaluate('2026-06-25', '06-25', 'whole'), false);
  assert.strictEqual(core.evaluate('[2026-06-25]', '2026-06-25', 'whole'), true);
});

test('strict modes handle Unicode composition, overlaps, whitespace and empty expectations', () => {
  for (const mode of ['equals', 'whole']) {
    assert.strictEqual(core.evaluate('  cafe\u0301 ', 'Café', mode), true);
    assert.strictEqual(core.evaluate('  ', ' ', mode), false);
  }
  assert.strictEqual(core.evaluate('a a b', 'a b', 'whole'), true);
  assert.strictEqual(core.evaluate('ababa-ababa. aba', 'aba', 'whole'), true);
  assert.strictEqual(core.evaluate('OK!', 'OK', 'equals'), false);
  assert.strictEqual(core.evaluate('x'.repeat(60000), 'x'.repeat(30000), 'whole'), false);
  assert.throws(() => core.evaluate('x', 'x'.repeat(core.MAX_TEXT + 1)), /text limit/);
});

test('reports the actual step, mode and verdict even if output changes later', () => {
  const run = core.runWorkflow([
    { type: 'input', config: { text: 'capital' } },
    { type: 'evaluator', name: 'word', config: { expected: 'api', match: 'whole' } },
    { type: 'evaluator', name: 'legacy', config: { expected: 'api' } },
    { type: 'prompt', config: { template: 'replacement' } },
  ]);
  assert.deepStrictEqual(run.evaluations.map((e) => [e.step, e.match, e.ok]), [
    [2, 'whole', false],
    [3, 'contains', true],
  ]);
  assert.strictEqual(run.output, 'replacement');
  assert.strictEqual(run.passed, false);
});

test('misspelled checks and operations stop execution without running a different step', () => {
  for (const node of [
    { type: 'tool', config: { operation: 'timestmp' } },
    { type: 'transform', config: { operation: 'upprcase' } },
    { type: 'evaluator', config: { expected: 'read', match: 'typo' } },
    { type: 'evaluator', config: { expected: 'read', match: 'constructor' } },
  ]) {
    const graph = [{ type: 'input', config: { text: 'ready' } }, node, { type: 'output' }];
    assert.match(core.validateGraph(graph).join(' '), /step 2/);
    const run = core.runWorkflow(graph, '');
    assert.strictEqual(run.output, 'ready');
    assert.strictEqual(run.passed, false);
    assert.match(run.error, /Unsupported/);
    assert.strictEqual(run.evaluations.length, 0);
  }
  assert.strictEqual(core.applyTool('ready'), 'ready [words=1]');
});

test('graph validation checks actual execution order and unused context', () => {
  const graph = [
    { type: 'output', x: 4 },
    { type: 'input', x: 1 },
    { type: 'retriever', x: 3, config: { query: 'alpha' } },
    { type: 'prompt', x: 2, config: { template: '{{context}}' } },
  ];
  assert.deepStrictEqual(core.validateGraph(graph), []);
  graph[3].config.template = '  ';
  graph[2].config.query = '！？';
  graph.push({ type: 'input', x: 5 });
  const warnings = core.validateGraph(graph).join(' ');
  for (const rule of [/step 2/, /step 3/, /context/, /replace earlier/, /output last/]) {
    assert.match(warnings, rule);
  }
  assert.strictEqual(core.validateGraph([]).length, 1);
});

const caseNodes = [
  { id: 'a', x: 0, type: 'input', config: { text: 'original' } },
  { id: 'b', x: 1, type: 'prompt', config: { template: '{{input}} {{context}}' } },
  { id: 'c', x: 2, type: 'evaluator', config: { expected: 'check' } },
  { id: 'd', x: 3, type: 'output', config: { prefix: 'Final ' } },
];
const example = { id: 'item', input: 'check', expected: 'Final check text', match: 'equals' };

test('a case grades the final output and keeps step checks separate', () => {
  const run = core.runCase(caseNodes, 'text', example);
  assert.strictEqual(run.output, 'Final check text');
  assert.strictEqual(run.passed, true);
  assert.strictEqual(run.graphPassed, true);
  assert.strictEqual(run.finalPassed, true);
  assert.strictEqual(run.evaluations.length, 1);
  const withoutPrefix = core.runCase(caseNodes, 'text', { ...example, expected: 'check text' });
  assert.strictEqual(withoutPrefix.passed, false);
  assert.strictEqual(withoutPrefix.graphPassed, true);
  const failedStep = core.runCase(caseNodes, 'text', { ...example, input: 'No', expected: 'Final No text' });
  assert.strictEqual(failedStep.finalPassed, true);
  assert.strictEqual(failedStep.graphPassed, false);
  assert.strictEqual(failedStep.passed, false);
  const noSteps = core.runCase(caseNodes.filter((n) => n.type !== 'evaluator'), 'text', example);
  assert.strictEqual(noSteps.passed, true);
  assert.strictEqual(noSteps.graphPassed, null);
});

test('cases distinguish omitted and empty notes and leave the input graph untouched', () => {
  const original = JSON.stringify(caseNodes);
  const one = core.caseWorkflow(caseNodes, 'text', example);
  const two = core.caseWorkflow(caseNodes, 'text', { ...example, notes: '' });
  one.nodes[1].config.template = 'test';
  assert.strictEqual(two.nodes[1].config.template, '{{input}} {{context}}');
  assert.strictEqual(two.nodes[0].config.text, 'check');
  assert.strictEqual(one.notes, 'text');
  assert.strictEqual(two.notes, '');
  assert.strictEqual(core.runCase(caseNodes, 'text', { ...example, notes: '' }).passed, false);
  assert.strictEqual(JSON.stringify(caseNodes), original);
});

test('negative assertions respect phrase boundaries and never accept an interrupted output', () => {
  const item = { id: 'neg', input: 'check capital', expected: 'API', match: 'whole', negate: true };
  assert.strictEqual(core.runCase(caseNodes, '', item).passed, true);
  assert.strictEqual(core.runCase(caseNodes, 'my API', item).passed, false);
  const broken = [...caseNodes, { id: 'e', x: 4, type: 'tool', config: { operation: 'unknown' } }];
  const result = core.runCase(broken, '', item);
  assert.strictEqual(result.passed, false);
  assert.strictEqual(result.finalPassed, null);
  assert.match(result.error, /Unsupported/);
  assert.throws(() => core.runCase(caseNodes, '', { ...item, expected: '  ' }), /expected phrase/);
});

test('workflow cases validate identities, values, and size on import', () => {
  const parse = (cases) => core.parseWorkflow(JSON.stringify({ nodes: caseNodes, cases }));
  for (const bad of [
    {}, null, [null], [example, example], [{ ...example, name: [] }],
    [{ ...example, id: ' ' }], [{ ...example, expected: {} }], [{ ...example, input: false }],
    [{ ...example, negate: 'no' }], [{ ...example, notes: null }], [{ ...example, match: 'other' }],
    Array.from({ length: core.MAX_CASES + 1 }, (_, id) => ({ ...example, id: String(id) })),
  ]) assert.throws(() => parse(bad));
  assert.throws(() => core.normalizeCases([{ ...example, input: 'x'.repeat(core.MAX_TEXT) }]), /limit/);
  const doc = parse([example, { ...example, id: 'two', notes: '' }]);
  assert.strictEqual(Object.hasOwn(doc.cases[0], 'notes'), false);
  assert.strictEqual(doc.cases[1].notes, '');
  assert.deepStrictEqual(core.parseWorkflow(JSON.stringify(doc)).cases, doc.cases);
  for (const nodes of [caseNodes.slice(1), [...caseNodes, caseNodes[0]]]) {
    assert.throws(() => core.runCase(nodes, '', example), /exactly one Input/);
  }
});

test('case comparisons use stable IDs and treat changed assertions as new evaluations', () => {
  const run = (id, notes, changes) => core.runCase(caseNodes, notes, { ...example, id, ...changes });
  const before = [run('1', 'text'), run('2', 'no'), run('3', 'text'), run('4', 'text'), run('5', 'text')];
  const after = [
    run('2', 'text'), run('1', 'no', { name: 'Renamed' }), run('3', 'no', { expected: 'other' }),
    run('4', 'no', { notes: '' }), run('5', 'text'), run('6', 'text'),
  ];
  const result = core.compareCases(after, before);
  assert.deepStrictEqual(result.rows.map((r) => r.change), ['fixed', 'regressed', 'edited', 'edited', 'same', 'new']);
  assert.deepStrictEqual(result.totals, { passed: 3, review: 3, stopped: 0, fixed: 1, regressed: 1, compared: 3 });
  assert.strictEqual(before[0].passed, true);
});

test('a prepared suite reuses only the matching notes and cannot mutate inputs or earlier results', () => {
  const nodes = [
    ...caseNodes.slice(0, 2),
    { id: 'c', type: 'retriever', x: 2, config: { query: 'station' } },
    { id: 'd', type: 'tool', x: 3, config: { operation: 'timestamp' } },
  ];
  const tests = ['one', 'two', 'three', 'four'].map((input, i) => ({
    id: String(i), name: input, input, expected: 'station', match: 'whole',
  }));
  tests[1].notes = 'Plain text only.';
  tests[2].notes = 'Station beta.';
  const now = new Date('2025-01-01T12:34:56.000Z');
  const notes = 'Station alpha.';
  const reference = tests.map((item) => core.runCase(nodes, notes, item, { now }));
  const batch = core.prepareCases(nodes, notes, tests, { now });
  now.setUTCFullYear(2030);
  tests[0].expected = 'edited';
  nodes[2].config.query = 'beta';
  const result = batch.run(0);
  result.test.input = 'overwritten';
  result.trace[0].detail = 'changed';
  assert.strictEqual(batch.count, 4);
  for (const i of [2, 1, 0, 3, 1, 2]) assert.deepStrictEqual(batch.run(i), reference[i]);
  assert.strictEqual(batch.run(0).passed, true);
  assert.strictEqual(batch.run(1).passed, false);
  assert.throws(() => batch.run('0'), /Unknown case/);
  assert.throws(() => batch.run(4), /Unknown case/);
  const next = core.prepareCases(nodes, notes, tests);
  assert.strictEqual(next.run(3).passed, false);
});

test('a case report lists changes and failed steps without copying the underlying content', () => {
  const results = core.compareCases([
    { test: { id: 'a', name: 'Alpha', input: 'sensitive', expected: 'sensitive' },
      evaluations: [{ step: 3, ok: false, expected: 'sensitive' }, { step: 4, ok: true }],
      finalPassed: true, output: 'sensitive', passed: false },
    { test: { id: 'b', name: 'Beta', notes: 'sensitive' }, finalPassed: null,
      evaluations: [], error: 'Output too large', passed: false },
  ]);
  const when = new Date('2026-09-10T10:00:00.000Z');
  const report = core.caseReport(results.rows.map(core.caseOutcome), when);
  assert.deepStrictEqual(report, {
    at: when.toISOString(), total: 2, passed: 0, review: 1, stopped: 1,
    results: [
      { id: 'a', name: 'Alpha', status: 'review', finalPassed: true, failedSteps: [3], change: 'new' },
      { id: 'b', name: 'Beta', status: 'stopped', finalPassed: null, failedSteps: [],
        change: 'new', error: 'Output too large' },
    ],
  });
});

test('a workflow can start with a UTF-8 BOM and must have an object at its root', () => {
  const raw = JSON.stringify({ nodes: caseNodes });
  assert.deepStrictEqual(core.parseWorkflow('\uFEFF' + raw), core.parseWorkflow(raw));
  for (const invalid of ['[]', 'null', 'false', '"text"']) {
    assert.throws(() => core.parseWorkflow(invalid), /workflow object/);
  }
});

for (const [name, fn] of tests) {
  try {
    fn();
    passed++;
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name + '\n    ' + err.message);
    process.exitCode = 1;
  }
}
console.log(passed + '/' + tests.length + ' tests passed');
if (passed !== tests.length) process.exit(1);
