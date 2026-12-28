(() => {
  'use strict';
  const core = globalThis.AgentWorkflowCore,
    $ = (s) => document.querySelector(s),
    $$ = (s) => [...document.querySelectorAll(s)];
  const defaults = [
    {
      id: 'input-1',
      type: 'input',
      name: 'Input',
      x: 28,
      y: 80,
      config: { text: 'Explain why citations matter.' },
    },
    {
      id: 'prompt-1',
      type: 'prompt',
      name: 'Prompt',
      x: 250,
      y: 80,
      config: { template: 'Answer clearly: {{input}} Context: {{context}}' },
    },
    {
      id: 'retriever-1',
      type: 'retriever',
      name: 'Retriever',
      x: 472,
      y: 80,
      config: { query: 'citations' },
    },
    {
      id: 'transform-1',
      type: 'transform',
      name: 'Transform',
      x: 250,
      y: 300,
      config: { operation: 'summarize' },
    },
    {
      id: 'evaluator-1',
      type: 'evaluator',
      name: 'Evaluator',
      x: 472,
      y: 300,
      config: { expected: 'citation' },
    },
    {
      id: 'output-1',
      type: 'output',
      name: 'Output',
      x: 694,
      y: 190,
      config: { prefix: 'Result: ' },
    },
  ];
  const examples = core.normalizeCases([
    {
      id: 'source', name: 'Source in the answer', input: 'Explain the benefit.',
      expected: 'verify each answer', match: 'whole',
    },
    {
      id: 'none', name: 'Missing context', input: 'Give a reason.', notes: '',
      expected: 'verify each answer', negate: true,
    },
    {
      id: 'other', name: 'Ignore unrelated notes', input: 'How can I check this?',
      notes: 'Citations link to primary sources. The archive is in Room 14.',
      expected: 'Room 14', negate: true, match: 'whole',
    },
  ]);
  function draft(nodes, notes, cases = [], baseline = []) {
    return {
      nodes,
      notes,
      cases: cases.map((item) => ({ ...item })),
      baseline,
      suite: null,
      caseRevision: 0,
      selected: nodes[0]?.id,
      runs: [],
      revision: 0,
      viewing: null,
      editedJson: null,
      totals: { runs: 0, evaluated: 0, passed: 0, latencies: [] },
    };
  }
  let state = draft(core.arrange(structuredClone(defaults)), $('#notes').value, examples);
  const drafts = [state];
  let nextId = 1;
  const cases = globalThis.setupCasePanel({
    current: () => state, refreshJson, copyNodes, saveJson,
    replay(snapshot, row) {
      addDraft(snapshot.nodes, snapshot.notes, [row.test], [{ test: row.test, passed: row.passed }]);
      execute();
      $('#tab-trace').focus();
      $('#tab-trace').scrollIntoView({ block: 'center' });
    },
  });

  function message(text) {
    $('#message').textContent = text;
  }

  function edited() {
    state.revision++;
    cases.markChanged();
    if (state.viewing) {
      if (state.viewing.revision === state.revision - 1) renderRunSummary();
      message('Draft changed. Run again to check this edit.');
    } else {
      message('Editing ' + $('#version').selectedOptions[0].textContent);
    }
  }

  // Config values are strings. Copy their containers so later edits cannot
  // change old runs, while large unchanged strings can be shared.
  function copyNodes(nodes) {
    return nodes.map((node) => ({ ...node, config: { ...node.config } }));
  }

  function nodeById(id) {
    return state.nodes.find((n) => n.id === id);
  }
  function focusNode(id) {
    if (!id) return;
    const el = [...$('#graph').children].find((c) => c.dataset.id === id);
    if (el && document.activeElement !== el) el.focus();
  }
  function render() {
    const graph = $('#graph'),
      focusInside = graph.contains(document.activeElement);
    graph.replaceChildren();
    const ordered = core.orderNodes(state.nodes);
    $$('[data-add]').forEach((button) => {
      button.disabled = ordered.length >= core.MAX_NODES;
    });
    ordered.forEach((n, i) => {
      const el = document.createElement('article');
      el.className = 'node' + (n.id === state.selected ? ' selected' : '');
      el.style.left = n.x + 'px';
      el.style.top = n.y + 'px';
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-pressed', n.id === state.selected ? 'true' : 'false');
      el.setAttribute('aria-label', n.name + ', ' + n.type + ' node');
      const header = document.createElement('header');
      const strong = document.createElement('strong');
      strong.textContent = i + 1 + '. ' + (n.name || n.type);
      el.title = n.name;
      const port = document.createElement('i');
      port.className = 'port';
      port.setAttribute('aria-hidden', 'true');
      header.append(strong, port);
      const p = document.createElement('p');
      p.textContent = core.nodeHint(n.type);
      el.append(header, p);
      const select = () => {
        state.selected = n.id;
        render();
        renderInspector();
        focusNode(n.id);
      };
      el.addEventListener('click', select);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select();
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          removeNode(n.id);
        }
      });
      el.dataset.id = n.id;
      graph.append(el);
    });

    for (let i = 0; i < ordered.length - 1; i++) {
      const a = ordered[i],
        b = ordered[i + 1],
        edge = document.createElement('i');
      edge.className = 'edge';
      edge.setAttribute('aria-hidden', 'true');
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      edge.style.left = a.x + 88 + 'px';
      edge.style.top = a.y + 44 + 'px';
      edge.style.width = Math.hypot(dx, dy) + 'px';
      edge.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
      graph.append(edge);
    }
    if (focusInside) focusNode(state.selected);
    refreshJson();
  }
  function documentData() {
    return {
      nodes: state.nodes,
      notes: state.notes,
      ...(state.cases.length ? { cases: state.cases } : {}),
    };
  }
  function refreshJson() {
    if (state.editedJson !== null) return;
    $('#json').value = JSON.stringify(
      { ...documentData(), versions: drafts.length },
      null,
      2,
    );
  }
  function renderInspector() {
    const box = $('#inspector');
    box.replaceChildren();
    const n = nodeById(state.selected);
    if (!n) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'Select a node to edit its configuration.';
      box.append(p);
      return;
    }
    const title = document.createElement('strong');
    title.textContent = n.name + ' · ' + n.type;
    box.append(title);
    const name = document.createElement('input');
    name.value = n.name;
    name.setAttribute('aria-label', 'Node name');
    name.addEventListener('input', () => {
      n.name = name.value;
      edited();
      title.textContent = n.name + ' · ' + n.type;
      render();
    });
    box.append(name);
    const fieldSpec = core.fieldFor(n.type);
    const options = core.OPERATIONS[n.type];
    const field = document.createElement(options ? 'select' : 'textarea');
    if (options) {
      for (const value of options) field.append(new Option(value, value));
      if (n.config.operation && !options.includes(n.config.operation)) {
        field.append(new Option('Unsupported · choose an operation', n.config.operation));
      }
    }
    const label = document.createElement('label');
    label.htmlFor = 'node-field';
    label.textContent = fieldSpec.label;
    field.id = 'node-field';
    field.value = n.config[fieldSpec.field] || options?.[0] || '';
    field.setAttribute('aria-label', fieldSpec.label);
    field.addEventListener('input', () => {
      n.config[fieldSpec.field] = field.value;
      edited();
      render();
    });
    box.append(label, field);
    if (n.type === 'evaluator') {
      const mode = document.createElement('select');
      const modeLabel = document.createElement('label');
      modeLabel.htmlFor = mode.id = 'match-mode';
      modeLabel.textContent = 'Match mode · ignores case';
      for (const [value, text] of Object.entries(core.MATCH_MODES)) {
        mode.append(new Option(text, value));
      }
      if (n.config.match && !Object.hasOwn(core.MATCH_MODES, n.config.match)) {
        mode.append(new Option('Unsupported · choose a mode', n.config.match));
      }
      mode.value = n.config.match || 'contains';
      mode.addEventListener('change', () => {
        n.config.match = mode.value;
        edited();
        refreshJson();
      });
      box.append(modeLabel, mode);
    }
    const position = core.orderNodes(state.nodes).findIndex((item) => item.id === n.id);
    const controls = document.createElement('div');
    controls.className = 'move-controls';
    for (const step of [-1, 1]) {
      const move = document.createElement('button');
      move.type = 'button';
      move.textContent = step < 0 ? 'Earlier' : 'Later';
      move.disabled = position + step < 0 || position + step >= state.nodes.length;
      move.addEventListener('click', () => {
        state.nodes = core.moveNode(state.nodes, n.id, step);
        edited();
        render();
        renderInspector();
        focusNode(n.id);
      });
      controls.append(move);
    }
    box.append(controls);
    const remove = document.createElement('button');
    remove.textContent = 'Remove node';
    remove.className = 'danger';
    remove.addEventListener('click', () => removeNode(n.id));
    box.append(remove);
  }
  function removeNode(id) {
    const order = core.orderNodes(state.nodes);
    const index = order.findIndex((node) => node.id === id);
    if (index < 0) return;
    order.splice(index, 1);
    state.nodes = core.arrange(order);
    edited();
    state.selected = order[Math.min(index, order.length - 1)]?.id;
    render();
    renderInspector();
    if (state.selected) focusNode(state.selected);
    else $('[data-add="input"]').focus();
  }
  function execute() {
    const now = new Date();
    const snapshot = { nodes: copyNodes(state.nodes), notes: state.notes };
    const start = performance.now();
    const result = core.runWorkflow(snapshot.nodes, snapshot.notes, { now });
    const latency = Math.max(1, Math.round(performance.now() - start));
    const run = {
      id: state.totals.runs + 1,
      revision: state.revision,
      snapshot,
      time: now.toLocaleTimeString(),
      latency,
      output: result.output,
      trace: result.trace,
      evaluations: result.evaluations,
      passed: result.passed,
      error: result.error,
    };
    state.runs.unshift(run);
    state.runs = state.runs.slice(0, 12);
    const t = state.totals;
    t.runs += 1;
    t.latencies.push(latency);
    if (t.latencies.length > 500) t.latencies = t.latencies.slice(-500);
    if (run.evaluations.length) {
      t.evaluated += 1;
      if (run.passed) t.passed += 1;
    }
    $('#tab-trace').click();
    renderTrace(run);
    message(run.error ? 'Run stopped · ' + run.error : 'Run ' + t.runs + ' completed.');
    renderRuns();
    renderStats();
  }
  function renderRunSummary() {
    const run = state.viewing;
    const banner = $('#run-context');
    banner.hidden = !run;
    if (!run) {
      $('#run-summary').textContent = '';
      return;
    }
    const earlier = run.revision !== state.revision;
    banner.classList.toggle('earlier', earlier);
    banner.classList.toggle('stopped', Boolean(run.error));
    $('#run-summary').textContent =
      'Run #' + run.id + ' · ' + run.time +
      (earlier ? ' · Earlier edit' : ' · Current edit') +
      (run.error ? ' · Stopped' : '');
  }

  function renderTrace(run) {
    state.viewing = run;
    cases.updateActions();
    renderRunSummary();
    for (const row of $$('#runs .run')) {
      row.setAttribute('aria-pressed', String(row.dataset.run === String(run.id)));
    }
    const box = $('#trace');
    box.replaceChildren(
      ...run.trace.map((t, index) => {
        const row = document.createElement('div');
        row.className = 'trace-row' + (run.error && index === run.trace.length - 1 ? ' fail' : '');
        const s = document.createElement('strong');
        s.textContent = t.name + ' · ' + t.type;
        const span = document.createElement('span');
        span.textContent = t.detail;
        row.append(s, span);
        return row;
      }),
    );
    $('#output').textContent = run.error
      ? 'Run stopped: ' + run.error + (run.output ? '\n\nLast completed value\n' + run.output : '')
      : run.output;
    renderEvalLog(run);
  }
  function renderEvalLog(run) {
    const box = $('#eval-log');
    if (!run || !run.evaluations || !run.evaluations.length) {
      box.replaceChildren(
        ...[
          Object.assign(document.createElement('p'), {
            className: 'hint',
            textContent: run?.error
              ? 'The run stopped before any checks completed.'
              : run
                ? 'This run has no evaluator nodes.'
                : 'Run a workflow to see its checks.',
          }),
        ],
      );
      return;
    }
    box.replaceChildren(
      ...run.evaluations.map((e) => {
        const row = document.createElement('div');
        row.className = 'trace-row' + (e.ok ? '' : ' fail');
        const s = document.createElement('strong');
        s.textContent = 'Step ' + e.step + ' · ' + e.name + ' · ' + (e.ok ? 'PASS' : 'REVIEW');
        const span = document.createElement('span');
        span.textContent =
          core.MATCH_MODES[e.match] + ' · "' + (e.expected || '(empty)') + '" ' +
          (e.ok ? 'matched' : 'did not match') + ' the text at this step.';
        row.append(s, span);
        return row;
      }),
    );
  }
  function renderStats() {
    const t = state.totals;
    $('#run-count').textContent = t.runs;
    $('#pass-rate').textContent = t.evaluated ? Math.round((t.passed / t.evaluated) * 100) + '%' : '—';
    const m = core.median(t.latencies);
    $('#median').textContent = m == null ? '—' : m + ' ms';
  }
  function renderRuns() {
    const box = $('#runs');
    const status = (r) =>
      r.error ? 'ERROR' : r.passed === null ? 'NO CHECKS' : r.passed ? 'PASS' : 'REVIEW';
    box.replaceChildren(
      ...(state.runs.length
        ? state.runs.map((r) => {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'run';
            row.dataset.run = String(r.id);
            row.setAttribute('aria-pressed', String(r === state.viewing));
            row.addEventListener('click', () => {
              renderTrace(r);
              $('#tab-trace').click();
              message('Viewing run #' + r.id + ' from ' + r.time);
            });
            const s = document.createElement('strong');
            s.textContent = '#' + r.id + ' · ' + r.time + ' · ' + r.latency + ' ms';
            const span = document.createElement('span');
            span.textContent = status(r);
            row.append(s, span);
            return row;
          })
        : [
            Object.assign(document.createElement('p'), {
              className: 'hint',
              textContent: 'No runs yet.',
            }),
          ]),
    );
  }
  function add(type) {
    if (state.nodes.length >= core.MAX_NODES) return;
    let id;
    do {
      id = type + '-' + nextId++;
    } while (nodeById(id));
    const ordered = core.orderNodes(state.nodes);
    const outputIndex = ordered.findIndex((node) => node.type === 'output');
    const destination =
      type === 'input' ? 0 : type === 'output' || outputIndex < 0 ? ordered.length : outputIndex;
    ordered.splice(destination, 0, {
      id,
      type,
      name: type[0].toUpperCase() + type.slice(1),
      config: {
        text: 'New workflow input',
        template: 'Process {{input}}',
        operation: type === 'transform' ? 'uppercase' : 'count',
        query: 'notes',
        expected: 'citation',
        prefix: 'Result: ',
      },
    });
    state.nodes = core.arrange(ordered);
    edited();
    state.selected = id;
    render();
    renderInspector();
    focusNode(id);
  }
  function validate() {
    const warnings = core.validateGraph(state.nodes);
    message(
      warnings.length ? 'REVIEW · ' + warnings.join(', ') : 'VALID · Input and output are in order.',
    );
  }

  let fileRequest = 0;
  function showDraft(index) {
    fileRequest++;
    $('#json-status').textContent = '';
    cases.cancel();
    state = drafts[index];
    $('#version').selectedIndex = index;
    $('#notes').value = state.notes;
    $('#json').value = state.editedJson ?? '';
    $('#graph').scrollTo(0, 0);
    cases.render();
    render();
    renderInspector();
    renderRuns();
    renderStats();
    if (state.viewing) renderTrace(state.viewing);
    else {
      renderRunSummary();
      $('#trace').textContent = 'Run the workflow to see node outputs.';
      $('#output').textContent = 'No output yet.';
      renderEvalLog(null);
    }
    message('Editing ' + $('#version').selectedOptions[0].textContent);
  }

  function addDraft(nodes, notes, tests, baseline) {
    drafts.push(draft(nodes, notes, tests, baseline));
    $('#version').append(new Option('Draft ' + drafts.length));
    showDraft(drafts.length - 1);
  }

  function duplicate() {
    addDraft(copyNodes(state.nodes), state.notes, state.cases, cases.baseline());
  }

  function openRun() {
    const run = state.viewing;
    if (!run) return;
    const source = $('#version').selectedOptions[0].textContent;
    addDraft(copyNodes(run.snapshot.nodes), run.snapshot.notes);
    message('Opened run #' + run.id + ' from ' + source + ' in a new draft.');
    $('#version').focus();
  }

  function reset() {
    drafts.splice(
      0,
      drafts.length,
      draft(core.arrange(structuredClone(defaults)), $('#notes').defaultValue, examples),
    );
    $('#version').options.length = 1;
    showDraft(0);
    $('#tab-trace').click();
  }

  function exportJson() {
    fileRequest++;
    $('#json-status').textContent = '';
    state.editedJson = null;
    refreshJson();
    $('#json').select();
  }

  function downloadJson() {
    const raw = JSON.stringify(documentData(), null, 2);
    if (raw.length > core.MAX_TEXT) {
      const error = 'This draft exceeds the import limit. Shorten the notes or fields first.';
      $('#json-status').textContent = error;
      return message(error);
    }
    saveJson('workflow', raw);
    $('#json-status').textContent = 'Requested download of the current graph, notes and cases.';
  }

  function saveJson(name, raw) {
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name + '-' + ($('#version').selectedIndex + 1) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importJson(raw, fromFile = false) {
    try {
      const imported = core.parseWorkflow(raw, state.notes);
      if (!fromFile) state.editedJson = null;
      addDraft(imported.nodes, imported.notes, imported.cases);
      validate();
      $('#json-status').textContent = 'Opened Draft ' + drafts.length + ' · ' +
        imported.nodes.length + ' nodes · ' + (imported.cases?.length || 0) + ' cases';
    } catch (error) {
      const why = error instanceof SyntaxError ? 'Invalid workflow JSON.' : error.message;
      $('#json-status').textContent = 'Import rejected · ' + why;
      message($('#json-status').textContent);
      $(fromFile ? '#open-file' : '#json').focus();
    }
  }

  $('#open-file').addEventListener('click', () => $('#workflow-file').click());
  $('#workflow-file').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    const request = ++fileRequest;
    const { revision, caseRevision } = state;
    const status = $('#json-status');
    if (file.size > core.MAX_TEXT * 4) {
      status.textContent = 'Import rejected · Workflow JSON is too large';
      return;
    }
    status.textContent = 'Opening workflow…';
    try {
      const text = await file.text();
      // A later selection, draft switch, reset or edit cancels this read.
      if (request !== fileRequest) return;
      if (revision !== state.revision || caseRevision !== state.caseRevision) {
        status.textContent = 'The draft changed while reading. Open the file again.';
        return;
      }
      importJson(text, true);
    } catch {
      if (request === fileRequest) status.textContent = 'Cannot read this file. Choose a local JSON file.';
    }
  });
  $('#version').addEventListener('change', (event) => showDraft(event.target.selectedIndex));
  $('#json').addEventListener('input', () => {
    fileRequest++;
    $('#json-status').textContent = '';
    state.editedJson = $('#json').value;
  });
  $('#download').addEventListener('click', downloadJson);
  $('#run').addEventListener('click', execute);
  $('#open-run').addEventListener('click', openRun);
  $('#validate').addEventListener('click', validate);
  $('#duplicate').addEventListener('click', duplicate);
  $('#reset').addEventListener('click', reset);
  $('#export').addEventListener('click', exportJson);
  $('#import').addEventListener('click', () => {
    fileRequest++;
    importJson($('#json').value);
  });
  $$('[data-add]').forEach((b) => b.addEventListener('click', () => add(b.dataset.add)));
  $$('.tab').forEach((tab) =>
    tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => {
        const on = t === tab;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
      });
      $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab.dataset.view));
    }),
  );
  $('.tabs').addEventListener('keydown', (event) => {
    const tabs = $$('.tab');
    const current = tabs.indexOf(event.target);
    if (current < 0) return;
    const destination = {
      ArrowRight: (current + 1) % tabs.length,
      ArrowLeft: (current + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (!Number.isInteger(destination)) return;
    event.preventDefault();
    tabs[destination].click();
    tabs[destination].focus();
  });
  $('#notes').addEventListener('input', (event) => {
    state.notes = event.target.value;
    edited();
    refreshJson();
  });
  $('#tab-trace').click();
  showDraft(0);
})();
