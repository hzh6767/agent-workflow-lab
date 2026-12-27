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
  function draft(nodes, notes) {
    return {
      nodes,
      notes,
      selected: nodes[0]?.id,
      runs: [],
      editedJson: null,
      totals: { runs: 0, evaluated: 0, passed: 0, latencies: [] },
    };
  }
  let state = draft(core.arrange(structuredClone(defaults)), $('#notes').value);
  const drafts = [state];
  let nextId = 1;

  function message(text) {
    $('#message').textContent = text;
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
  function refreshJson() {
    if (state.editedJson !== null) return;
    $('#json').value = JSON.stringify(
      { nodes: state.nodes, versions: drafts.length, notes: state.notes },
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
      title.textContent = n.name + ' · ' + n.type;
      render();
    });
    box.append(name);
    const fieldSpec = core.fieldFor(n.type);
    const options =
      n.type === 'tool'
        ? ['count', 'timestamp']
        : n.type === 'transform'
          ? ['summarize', 'uppercase', 'json']
          : null;
    const field = document.createElement(options ? 'select' : 'textarea');
    if (options) {
      for (const value of options) field.append(new Option(value, value));
      if (!options.includes(n.config.operation))
        field.append(new Option('Default · ' + options[0], n.config.operation || ''));
    }
    const label = document.createElement('label');
    label.htmlFor = 'node-field';
    label.textContent = fieldSpec.label;
    field.id = 'node-field';
    field.value = n.config[fieldSpec.field] || '';
    field.setAttribute('aria-label', fieldSpec.label);
    field.addEventListener('input', () => {
      n.config[fieldSpec.field] = field.value;
      render();
    });
    box.append(label, field);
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
    state.selected = order[Math.min(index, order.length - 1)]?.id;
    render();
    renderInspector();
    if (state.selected) focusNode(state.selected);
    else $('[data-add="input"]').focus();
  }
  function execute() {
    const start = performance.now();
    const result = core.runWorkflow(state.nodes, state.notes, { now: new Date() });
    const latency = Math.max(1, Math.round(performance.now() - start));
    const run = {
      id: Date.now(),
      time: new Date().toLocaleTimeString(),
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
  function renderTrace(run) {
    const box = $('#trace');
    box.replaceChildren(
      ...run.trace.map((t) => {
        const row = document.createElement('div');
        row.className = 'trace-row' + (t.detail.startsWith('Error:') ? ' fail' : '');
        const s = document.createElement('strong');
        s.textContent = t.name + ' · ' + t.type;
        const span = document.createElement('span');
        span.textContent = t.detail;
        row.append(s, span);
        return row;
      }),
    );
    $('#output').textContent = run.error ? 'Run stopped: ' + run.error : run.output;
    renderEvalLog(run);
  }
  function renderEvalLog(run) {
    const box = $('#eval-log');
    if (!run || !run.evaluations || !run.evaluations.length) {
      box.replaceChildren(
        ...[
          Object.assign(document.createElement('p'), {
            className: 'hint',
            textContent: run
              ? 'This run has no evaluator nodes.'
              : 'Run the built-in checks after a workflow run.',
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
        s.textContent = e.name + ' · ' + (e.ok ? 'PASS' : 'REVIEW');
        const span = document.createElement('span');
        span.textContent =
          'Expected phrase "' +
          (e.expected || '(none)') +
          '" ' +
          (e.ok ? 'was found in the output.' : 'was not found in the output.');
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
            row.addEventListener('click', () => {
              renderTrace(r);
              $('#tab-trace').click();
              message('Viewing run from ' + r.time);
            });
            const s = document.createElement('strong');
            s.textContent = r.time + ' · ' + r.latency + ' ms';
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
    state.selected = id;
    render();
    renderInspector();
    focusNode(id);
  }
  function validate() {
    const hasInput = state.nodes.some((n) => n.type === 'input'),
      hasOutput = state.nodes.some((n) => n.type === 'output');
    const ordered = core.orderNodes(state.nodes);
    const warnings = [];
    if (!hasInput || !hasOutput) warnings.push('add input and output nodes');
    if (hasInput && ordered[0].type !== 'input') warnings.push('place input first');
    if (hasOutput && ordered.at(-1).type !== 'output') warnings.push('place output last');
    if (ordered.some((n) => n.type === 'evaluator' && !n.config.expected?.trim()))
      warnings.push('set an expected phrase');
    message(
      warnings.length ? 'REVIEW · ' + warnings.join(', ') : 'VALID · Input and output are in order.',
    );
  }

  function showDraft(index) {
    state = drafts[index];
    $('#version').selectedIndex = index;
    $('#notes').value = state.notes;
    $('#json').value = state.editedJson ?? '';
    $('#graph').scrollTo(0, 0);
    render();
    renderInspector();
    renderRuns();
    renderStats();
    if (state.runs.length) renderTrace(state.runs[0]);
    else {
      $('#trace').textContent = 'Run the workflow to see node outputs.';
      $('#output').textContent = 'No output yet.';
      renderEvalLog(null);
    }
    message('Editing ' + $('#version').selectedOptions[0].textContent);
  }

  function addDraft(nodes, notes) {
    drafts.push(draft(nodes, notes));
    const version = 'v0.' + (drafts.length + 2);
    $('#version').append(new Option(version + ' · draft'));
    showDraft(drafts.length - 1);
  }

  function duplicate() {
    addDraft(structuredClone(state.nodes), state.notes);
  }

  function reset() {
    drafts.splice(
      0,
      drafts.length,
      draft(core.arrange(structuredClone(defaults)), $('#notes').defaultValue),
    );
    $('#version').options.length = 1;
    showDraft(0);
    $('#tab-trace').click();
  }

  function exportJson() {
    state.editedJson = null;
    refreshJson();
    $('#json').select();
  }

  function downloadJson() {
    const raw = JSON.stringify({ nodes: state.nodes, notes: state.notes }, null, 2);
    if (raw.length > core.MAX_TEXT)
      return message('This draft exceeds the import limit. Shorten the notes or fields first.');
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'workflow-' + ($('#version').selectedIndex + 1) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importJson() {
    try {
      const imported = core.parseWorkflow($('#json').value, state.notes);
      state.editedJson = null;
      addDraft(imported.nodes, imported.notes);
      validate();
    } catch (error) {
      message('Import rejected · ' + error.message);
      $('#json').focus();
    }
  }

  $('#version').addEventListener('change', (event) => showDraft(event.target.selectedIndex));
  $('#json').addEventListener('input', () => {
    state.editedJson = $('#json').value;
  });
  $('#download').addEventListener('click', downloadJson);
  $('#run').addEventListener('click', execute);
  $('#validate').addEventListener('click', validate);
  $('#duplicate').addEventListener('click', duplicate);
  $('#reset').addEventListener('click', reset);
  $('#export').addEventListener('click', exportJson);
  $('#import').addEventListener('click', importJson);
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
    refreshJson();
  });
  $('#tab-trace').click();
  showDraft(0);
})();
