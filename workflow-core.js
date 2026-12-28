/* Agent Workflow Lab - pure workflow engine.
   Loaded by index.html as a classic script (works from file://) and required
   directly by tests/index.test.js. Nothing here touches the DOM or the network,
   so every function is deterministic and directly testable. */
(function (global) {
  'use strict';
  const MAX_NODES = 50;
  const MAX_CASES = 20;
  const MAX_TEXT = 1_000_000;
  const OPERATIONS = {
    transform: ['summarize', 'uppercase', 'json'],
    tool: ['count', 'timestamp'],
  };
  const MATCH_MODES = {
    contains: 'Contains',
    whole: 'Whole word or phrase',
    equals: 'Full text',
  };
  const TYPES = {
    input: { hint: 'payload', field: 'text', label: 'Input text' },
    prompt: { hint: 'template', field: 'template', label: 'Prompt template' },
    transform: {
      hint: 'shape text',
      field: 'operation',
      label: 'Operation: uppercase, summarize, json',
    },
    retriever: { hint: 'local notes', field: 'query', label: 'Lookup phrase' },
    tool: { hint: 'safe utility', field: 'operation', label: 'Tool: count, timestamp' },
    evaluator: { hint: 'quality check', field: 'expected', label: 'Expected phrase' },
    output: { hint: 'publish result', field: 'prefix', label: 'Output prefix' },
  };
  function isType(type) {
    return typeof type === 'string' && Object.prototype.hasOwnProperty.call(TYPES, type);
  }
  function nodeHint(type) {
    return isType(type) ? TYPES[type].hint : String(type);
  }
  function fieldFor(type) {
    return isType(type) ? TYPES[type] : { hint: 'value', field: 'value', label: 'Value' };
  }
  function orderNodes(nodes) {
    return (Array.isArray(nodes) ? [...nodes] : []).sort(
      (a, b) => (Number(a && a.x) || 0) - (Number(b && b.x) || 0),
    );
  }
  // Preserve left-to-right execution, including ties, in a three-row path.
  function arrange(nodes) {
    return nodes.map((node, position) => {
      const column = Math.floor(position / 3);
      const row = position % 3;
      return { ...node, x: 20 + column * 210, y: 52 + (column % 2 ? 2 - row : row) * 116 };
    });
  }

  function moveNode(nodes, id, step) {
    const ordered = orderNodes(nodes);
    const index = ordered.findIndex((node) => node.id === id);
    const target = index + step;
    if (index < 0 || target < 0 || target >= ordered.length) return nodes;
    const [moving] = ordered.splice(index, 1);
    ordered.splice(target, 0, moving);
    return arrange(ordered);
  }

  function interpolate(template, input, context) {
    const inText = String(input ?? '');
    const ctxText = String(context ?? '');
    const source = String(template ?? '');
    if (source.length > MAX_TEXT) throw new Error('Template exceeds the local text limit');
    let inserted = 0;
    const result = source.replace(/{{(input|context)}}/g, (_, key) => {
      const replacement = key === 'input' ? inText : ctxText;
      inserted += replacement.length;
      if (inserted > MAX_TEXT) throw new Error('Prompt exceeds the local text limit');
      return replacement;
    });
    if (result.length > MAX_TEXT) throw new Error('Prompt exceeds the local text limit');
    return result;
  }

  function normalized(text) {
    return String(text ?? '').normalize('NFKC').toLowerCase();
  }
  function words(text) {
    return text.match(
      /\p{Script=Han}+|\p{N}{4}-\p{N}{2}-\p{N}{2}(?!\p{N})|\p{N}+(?:\.\p{N}+)+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}_])+/gu,
    ) || [];
  }

  // Select a sentence once, in retriever order. A later retriever can count
  // the same evidence without inflating the prompt or its text budget.
  function contextPlan(nodes, notes) {
    const source = String(notes ?? '');
    if (source.length > MAX_TEXT) throw new Error('Notes exceed the local text limit');
    const selectors = new Map();
    const terms = new Map();
    const han = new Map();
    for (const node of nodes) {
      if (node?.type !== 'retriever') continue;
      const selection = { sentences: [], count: 0, preview: '' };
      selectors.set(node, selection);
      for (const word of new Set(words(normalized(node.config?.query)))) {
        const index = /\p{Script=Han}/u.test(word) ? han : terms;
        if (!index.has(word)) index.set(word, []);
        index.get(word).push(selection);
      }
    }
    if (!selectors.size) return { text: source, selectors };
    const seen = new Set();
    let length = 0;
    // A period or question mark inside 1935.3, a URL or a domain is data.
    const sentences = source.split(/[。！？\r\n]+|[.!?](?=\s|$)/u);
    for (const part of sentences) {
      const sentence = part.trim();
      if (!sentence || seen.has(sentence)) continue;
      const text = normalized(sentence);
      const matches = new Set();
      if (terms.size) {
        for (const token of words(text)) {
          for (const match of terms.get(token) || []) matches.add(match);
          if (/^\d{4}-\d{2}-\d{2}$/u.test(token)) {
            for (const match of terms.get(token.slice(0, 4)) || []) matches.add(match);
          }
          // Preserve singular lookups such as "citation" in "citations".
          if (/^[a-z]{3,}s$/u.test(token) && !/(ss|us|is)$/u.test(token)) {
            for (const match of terms.get(token.slice(0, -1)) || []) matches.add(match);
          }
        }
      }
      for (const [phrase, entries] of han) {
        if (text.includes(phrase)) for (const match of entries) matches.add(match);
      }
      if (!matches.size) continue;
      seen.add(sentence);
      let added = false;
      for (const selection of selectors.values()) {
        if (!matches.has(selection)) continue;
        selection.count++;
        if (!selection.preview) selection.preview = sentence.slice(0, 200);
        if (added) continue;
        length += sentence.length + (selection.sentences.length ? 2 : length ? 1 : 0);
        if (length > MAX_TEXT) throw new Error('Selected context exceeds the local text limit');
        selection.sentences.push(sentence);
        added = true;
      }
    }
    const text = [...selectors.values()]
      .map((selection) => selection.sentences.join('. '))
      .filter(Boolean)
      .join(' ');
    return { text, selectors };
  }
  function selectContext(notes, query) {
    return contextPlan([{ type: 'retriever', config: { query } }], notes).text;
  }
  function checkOperation(type, operation) {
    if (operation && !OPERATIONS[type].includes(operation)) {
      throw new Error('Unsupported ' + type + ' operation. Choose ' + OPERATIONS[type].join(', '));
    }
  }
  function applyTransform(value, operation) {
    checkOperation('transform', operation);
    const text = String(value == null ? '' : value);
    if (operation === 'uppercase') return text.toUpperCase();
    if (operation === 'json') return JSON.stringify({ text: text, length: text.length });
    return text
      .split(/(?<=[.!?])\s+|(?<=[。！？])/)
      .slice(0, 2)
      .join(' ');
  }
  function applyTool(value, operation, now) {
    checkOperation('tool', operation);
    const text = String(value == null ? '' : value);
    if (operation === 'timestamp') {
      const at = now instanceof Date ? now : new Date(now == null ? Date.now() : now);
      return text + ' @ ' + at.toISOString();
    }
    return text + ' [words=' + text.trim().split(/\s+/).filter(Boolean).length + ']';
  }
  // A whole phrase must have clear boundaries. Keep decimals, grouped numbers
  // and ISO dates together even when the expected value ends in a digit.
  function wholeAt(text, start, end) {
    const before = text.slice(Math.max(0, start - 3), start);
    const after = text.slice(end, end + 3);
    return !(
      /[\p{L}\p{M}\p{N}_]$/u.test(before) ||
      /^[\p{L}\p{M}\p{N}_]/u.test(after) ||
      (/\p{N}[.,-]$/u.test(before) && /^\p{N}/u.test(text.slice(start, start + 2))) ||
      (/^[.,-]\p{N}/u.test(after) && /\p{N}$/u.test(text.slice(Math.max(0, end - 2), end)))
    );
  }

  function hasWholePhrase(text, phrase) {
    if (phrase.length > text.length) return false;
    // Prefix lengths keep the scan linear on repeated and overlapping text.
    const prefix = new Uint32Array(phrase.length);
    for (let i = 1, j = 0; i < phrase.length; i++) {
      while (j && phrase[i] !== phrase[j]) j = prefix[j - 1];
      if (phrase[i] === phrase[j]) j++;
      prefix[i] = j;
    }
    for (let i = 0, j = 0; i < text.length; i++) {
      while (j && text[i] !== phrase[j]) j = prefix[j - 1];
      if (text[i] === phrase[j]) j++;
      if (j !== phrase.length) continue;
      if (wholeAt(text, i + 1 - j, i + 1)) return true;
      j = prefix[j - 1];
    }
    return false;
  }

  function evaluate(value, expected, match = 'contains') {
    if (!Object.hasOwn(MATCH_MODES, match)) throw new Error('Unsupported evaluator match mode');
    const want = String(expected ?? '').trim().toLowerCase();
    if (!want) return false;
    if (want.length > MAX_TEXT) throw new Error('Expected phrase exceeds the local text limit');
    const text = String(value ?? '').toLowerCase();
    if (match === 'contains') return text.includes(want);
    const target = want.normalize('NFC');
    const actual = text.normalize('NFC');
    return match === 'equals' ? actual.trim() === target : hasWholePhrase(actual, target);
  }

  function validateGraph(nodes) {
    const ordered = orderNodes(nodes);
    const warnings = [];
    const count = (type) => ordered.filter((n) => n?.type === type).length;
    if (ordered.length > MAX_NODES) warnings.push('reduce the graph to ' + MAX_NODES + ' nodes');
    if (!count('input') || !count('output')) warnings.push('add input and output nodes');
    if (count('input') && ordered[0]?.type !== 'input') warnings.push('place input first');
    if (count('output') && ordered.at(-1)?.type !== 'output') warnings.push('place output last');
    if (count('input') > 1) warnings.push('later inputs replace earlier work');
    if (count('output') > 1) warnings.push('each output adds its own prefix');
    if (
      count('retriever') &&
      !ordered.some((n) => n?.type === 'prompt' && String(n.config?.template).includes('{{context}}'))
    ) {
      warnings.push('use {{context}} in a prompt to include retrieved notes');
    }
    ordered.forEach((node, index) => {
      const warn = (reason) => warnings.push('step ' + (index + 1) + ' · ' + reason);
      if (!isType(node?.type)) return warn('unsupported node');
      const { type } = node;
      const config = node.config || {};
      if (Object.hasOwn(OPERATIONS, type)) {
        try {
          checkOperation(type, config.operation);
        } catch (error) {
          warn(error.message);
        }
      }
      if (type === 'evaluator') {
        if (!String(config.expected ?? '').trim()) warn('set an expected phrase');
        if (config.match && !Object.hasOwn(MATCH_MODES, config.match)) warn('choose a match mode');
      }
      if (type === 'prompt' && !String(config.template ?? '').trim()) warn('set a prompt template');
      if (type === 'retriever' && !words(normalized(config.query)).length) warn('enter a lookup term');
    });
    return warnings;
  }
  /* A run passes only when it has evaluators and every one of them passed.
   null means "no evaluators", which is neither a pass nor a failure. */
  function runPassed(evaluations) {
    return Array.isArray(evaluations) && evaluations.length > 0 ? evaluations.every((e) => e.ok) : null;
  }
  function median(values) {
    const sorted = (Array.isArray(values) ? values : [])
      .map(Number)
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
    if (!sorted.length) return null;
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }
  /* Import validation: allow-listed types, string ids, numeric coordinates, and
   every config value coerced to a string so execute() can never call a method
   on a non-string. */
  function normalizeNodes(nodes, limit) {
    const max = limit || MAX_NODES;
    if (!Array.isArray(nodes) || nodes.length > max) throw new Error('Invalid graph');
    const seen = new Set();
    return nodes
      .filter((n) => {
        if (!(n && isType(n.type) && typeof n.id === 'string' && n.id.trim())) return false;
        if (seen.has(n.id)) return false;
        seen.add(n.id);
        return true;
      })
      .map((n) => {
        const src = n.config && typeof n.config === 'object' && !Array.isArray(n.config) ? n.config : {};
        const config = {};
        for (const key of Object.keys(src)) {
          const v = src[key];
          config[key] = v == null ? '' : typeof v === 'string' ? v : String(v);
        }
        return {
          id: n.id,
          type: n.type,
          name: typeof n.name === 'string' && n.name ? n.name : n.type,
          x: Number.isFinite(Number(n.x)) ? Number(n.x) : 0,
          y: Number.isFinite(Number(n.y)) ? Number(n.y) : 0,
          config,
        };
      });
  }
  // Keep a case's final-output assertion separate from checks inside the graph.
  // Absence of "notes" means use the draft's notes. The empty string is an
  // intentional override, useful for checking missing context.
  function normalizeCases(cases) {
    if (!Array.isArray(cases) || cases.length > MAX_CASES) {
      throw new Error('Provide up to ' + MAX_CASES + ' test cases');
    }
    const seen = new Set();
    let size = 0;
    return cases.map((item, index) => {
      const label = 'Case ' + (index + 1);
      const problem = (what) => { throw new Error(label + ' · ' + what); };
      if (!item || typeof item !== 'object' || Array.isArray(item)) problem('use a case object');
      const { id, input, expected, match = 'contains', negate = false } = item;
      if (typeof id !== 'string' || !id.trim() || id.length > 100 || seen.has(id)) {
        problem('use a unique ID of 1–100 characters');
      }
      seen.add(id);
      if (typeof input !== 'string' || typeof expected !== 'string') {
        problem('input and expected must be text');
      }
      if (typeof match !== 'string' || !Object.hasOwn(MATCH_MODES, match)) {
        problem('choose a supported match mode');
      }
      if (typeof negate !== 'boolean') problem('negate must be true or false');
      const name = item.name === undefined ? label : item.name;
      if (typeof name !== 'string' || name.length > 100) problem('use a name of up to 100 characters');
      const row = { id, name, input, expected, match, negate };
      if (Object.hasOwn(item, 'notes')) {
        if (typeof item.notes !== 'string') problem('notes must be text');
        row.notes = item.notes;
      }
      size += id.length + name.length + input.length + expected.length + (row.notes || '').length;
      if (size > MAX_TEXT) throw new Error('Cases exceed the local text limit');
      return row;
    });
  }

  function parseWorkflow(raw, fallbackNotes = '') {
    if (typeof raw !== 'string' || raw.length > MAX_TEXT) throw new Error('Workflow JSON is too large');
    const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Expected a workflow object with nodes');
    }
    const nodes = normalizeNodes(data.nodes);
    if (!nodes.length || nodes.length !== data.nodes.length) {
      throw new Error('Use supported node types and unique, nonempty IDs');
    }
    if (data.notes != null && typeof data.notes !== 'string') throw new Error('Notes must be text');
    const hasOverlap = nodes.some(
      (a, i) =>
        a.x < 0 ||
        a.y < 0 ||
        a.x > 15000 ||
        a.y > 15000 ||
        nodes.slice(i + 1).some((b) => Math.abs(a.x - b.x) < 176 && Math.abs(a.y - b.y) < 88),
    );
    return {
      nodes: hasOverlap ? arrange(orderNodes(nodes)) : nodes,
      notes: data.notes ?? fallbackNotes,
      ...(Object.hasOwn(data, 'cases') ? { cases: normalizeCases(data.cases) } : {}),
    };
  }

  /* Retriever nodes produce the {{context}} for Prompt nodes. Their selections are
   resolved before the walk, so a retriever placed to the right of the prompt
   still feeds it. A graph with retriever nodes uses their (possibly empty)
   selection; a graph without one falls back to the raw notes panel. */
  function runContext(nodes, notes) {
    return contextPlan(Array.isArray(nodes) ? nodes : [], notes).text;
  }
  function runWorkflow(nodes, notes, options) {
    return executeNodes(nodes, notes, options, contextPlan);
  }
  function executeNodes(nodes, notes, options, select) {
    const opts = options || {};
    const trace = [];
    const evaluations = [];
    let value = '';
    let error = null;
    const ordered = orderNodes(nodes);
    let plan;
    try {
      if (ordered.length > MAX_NODES) throw new Error('Workflow exceeds the node limit');
      plan = select(ordered, notes);
    } catch (err) {
      error = err.message || String(err);
      trace.push({ name: 'Notes', type: 'retriever', detail: 'Error: ' + error });
      return { output: '', trace, evaluations, passed: false, error };
    }
    for (const n of ordered) {
      if (!n || typeof n !== 'object') {
        error = 'Invalid node';
        trace.push({ name: 'Workflow', type: 'invalid', detail: 'Error: ' + error });
        break;
      }
      const config = n.config || {};
      const before = value;
      let detail = null;
      try {
        switch (n.type) {
          case 'input':
            value = String(config.text == null ? '' : config.text);
            break;
          case 'prompt':
            value = interpolate(config.template, before, plan.text);
            break;
          case 'retriever': {
            const selection = plan.selectors.get(n);
            detail = selection.count
              ? 'Context selected: ' + selection.preview + ' · ' +
                selection.sentences.length + ' new, ' + selection.count + ' matched'
              : 'No matching sentences in notes';
            break;
          }
          case 'transform':
            value = applyTransform(value, config.operation);
            break;
          case 'tool':
            value = applyTool(value, config.operation, opts.now);
            break;
          case 'evaluator': {
            const match = config.match || 'contains';
            const ok = evaluate(value, config.expected, match);
            evaluations.push({
              name: n.name,
              expected: String(config.expected == null ? '' : config.expected),
              match,
              step: trace.length + 1,
              ok,
            });
            // Evaluation is observational. A later check must never match a
            // verdict inserted by an earlier evaluator.
            detail = ok ? 'PASS' : 'REVIEW';
            break;
          }
          case 'output':
            value = String(config.prefix == null ? '' : config.prefix) + value;
            break;
          default:
            throw new Error('Unsupported node type: ' + n.type);
        }
        if (value.length > MAX_TEXT) throw new Error('Output exceeds the local text limit');
        trace.push({
          name: n.name,
          type: n.type,
          detail: detail || (value === before ? 'No change' : value.slice(0, 240)),
        });
      } catch (err) {
        value = before;
        error = err && err.message ? err.message : String(err);
        trace.push({ name: n.name, type: n.type, detail: 'Error: ' + error });
        break;
      }
    }
    return {
      output: value,
      trace: trace,
      evaluations: evaluations,
      passed: error ? false : runPassed(evaluations),
      error: error,
    };
  }
  function caseWorkflow(nodes, notes, item) {
    if (nodes.filter((node) => node.type === 'input').length !== 1) {
      throw new Error('Test cases require exactly one Input node');
    }
    return {
      nodes: nodes.map((node) => {
        const config = { ...node.config };
        if (node.type === 'input') config.text = item.input;
        return { ...node, config };
      }),
      notes: Object.hasOwn(item, 'notes') ? item.notes : notes,
    };
  }

  function prepareCases(nodes, notes, cases, options = {}) {
    const tests = normalizeCases(cases);
    const blank = tests.find((test) => !test.expected.trim());
    if (blank) throw new Error('Set an expected phrase for ' + (blank.name || blank.id));
    const snapshot = caseWorkflow(nodes, notes, { input: '' });
    const input = snapshot.nodes.find((n) => n.type === 'input');
    const now = new Date(options.now ?? Date.now());
    // Retrieval depends on the retriever nodes and notes alone. Keep the
    // exact retriever objects and their selections private to this batch.
    const plans = new Map();
    const select = (ordered, text) => {
      if (!plans.has(text)) plans.set(text, contextPlan(ordered, text));
      return plans.get(text);
    };
    return {
      count: tests.length,
      run(index) {
        if (!Number.isInteger(index) || !tests[index]) throw new Error('Unknown case');
        const test = tests[index];
        input.config.text = test.input;
        const text = Object.hasOwn(test, 'notes') ? test.notes : snapshot.notes;
        const run = executeNodes(snapshot.nodes, text, { now }, select);
        // An interrupted workflow has no final answer. A negative
        // assertion cannot succeed just because the graph stopped early.
        const finalPassed = run.error ? null : evaluate(run.output, test.expected, test.match) !== test.negate;
        return {
          ...run,
          test: { ...test },
          graphPassed: run.passed,
          finalPassed,
          passed: finalPassed === true && run.passed !== false,
        };
      },
    };
  }

  function runCase(nodes, notes, item, options) {
    return prepareCases(nodes, notes, [item], options).run(0);
  }

  function compareCases(results, previous = []) {
    const last = new Map(previous.map((row) => [row.test.id, row]));
    const totals = { passed: 0, review: 0, stopped: 0, fixed: 0, regressed: 0, compared: 0 };
    const rows = results.map((row) => {
      const old = last.get(row.test.id);
      const status = row.error ? 'stopped' : row.passed ? 'passed' : 'review';
      totals[status]++;
      // Editing the data or assertion starts a new comparison, even if the
      // user kept the same ID. Renaming or reordering cases is harmless.
      let change = old ? 'edited' : 'new';
      if (old && ['input', 'notes', 'expected', 'match', 'negate'].every(
        (key) => old.test[key] === row.test[key],
      )) {
        totals.compared++;
        change = row.passed === old.passed ? 'same' : row.passed ? 'fixed' : 'regressed';
        if (change !== 'same') totals[change]++;
      }
      return { ...row, status, change };
    });
    return { rows, totals };
  }

  // Deliberate allow-list shared between the CLI and downloadable summaries.
  // Never serialize the full case, note text, answers or intermediate trace.
  function caseOutcome({ test, error, passed, finalPassed, evaluations, change }) {
    return {
      id: test.id, name: test.name,
      status: error ? 'stopped' : passed ? 'passed' : 'review',
      finalPassed,
      failedSteps: evaluations.filter((item) => !item.ok).map((item) => item.step),
      ...(error ? { error } : {}),
      ...(change ? { change } : {}),
    };
  }
  function caseReport(outcomes, at) {
    const count = (key) => outcomes.filter((item) => item.status === key).length;
    return {
      at: at.toISOString(), total: outcomes.length,
      passed: count('passed'), review: count('review'), stopped: count('stopped'),
      results: outcomes,
    };
  }

  const api = {
    MAX_NODES,
    MAX_CASES,
    normalizeCases,
    prepareCases,
    caseWorkflow,
    runCase,
    compareCases,
    caseOutcome,
    caseReport,
    MAX_TEXT,
    OPERATIONS,
    MATCH_MODES,
    validateGraph,
    arrange,
    moveNode,
    parseWorkflow,
    TYPES: TYPES,
    isType: isType,
    nodeHint: nodeHint,
    fieldFor: fieldFor,
    orderNodes: orderNodes,
    interpolate: interpolate,
    selectContext: selectContext,
    applyTransform: applyTransform,
    applyTool: applyTool,
    evaluate: evaluate,
    runPassed: runPassed,
    median: median,
    normalizeNodes: normalizeNodes,
    runContext: runContext,
    runWorkflow: runWorkflow,
  };
  global.AgentWorkflowCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
