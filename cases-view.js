/* Local regression cases. Each draft owns its inputs and last completed result. */
(function (global) {
  'use strict';
  const core = global.AgentWorkflowCore;
  const $ = (id) => document.getElementById(id);
  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function button(text, handler, css) {
    const result = node('button', text, css);
    result.type = 'button';
    result.addEventListener('click', handler);
    return result;
  }

  global.setupCasePanel = function ({ current, refreshJson, copyNodes, replay, saveJson }) {
    const list = $('case-list');
    let serial = 0;
    let batch = null;
    function notice(text, warning = false) {
      $('case-notice').textContent = text;
      $('case-notice').toggleAttribute('data-warning', warning);
    }
    function updateActions() {
      const { cases, viewing } = current();
      $('capture-case').title = 'Use the input, notes and full output of the selected single run.';
      $('run-cases').disabled = !!batch || !cases.length;
      $('stop-cases').hidden = !batch;
      $('save-results').disabled = !!batch;
      $('add-case').disabled = cases.length >= core.MAX_CASES;
      $('capture-case').disabled = cases.length >= core.MAX_CASES || !viewing ||
        !!viewing.error || !viewing.output.trim() ||
        viewing.snapshot.nodes.filter((n) => n.type === 'input').length !== 1;
    }
    function cancel() {
      if (!batch) return;
      clearTimeout(batch.timer);
      batch = null;
      updateActions();
      notice('Case run stopped. Previous results are unchanged.', true);
    }
    function baseline() {
      const state = current();
      if (!state.suite) return state.baseline;
      return state.suite.rows.map(({ test, passed }) => ({ test, passed }));
    }
    function isEarlier() {
      const { suite, revision, caseRevision } = current();
      return suite && (suite.revision !== revision || suite.caseRevision !== caseRevision);
    }
    function markChanged() {
      cancel();
      if (isEarlier()) {
        notice('Earlier results · Run cases to check this edit.', true);
        $('case-totals').hidden = true;
        for (const status of list.querySelectorAll('.case-status[data-verdict]')) {
          status.textContent = 'EARLIER · ' + status.dataset.verdict.toUpperCase();
          delete status.dataset.verdict;
        }
      }
    }
    function changed() {
      current().caseRevision++;
      markChanged();
      refreshJson();
    }
    function totals() {
      const { suite, cases, baseline } = current();
      $('case-totals').hidden = !suite || isEarlier();
      if (!suite) {
        notice(baseline.length ? 'Run cases to compare with the source draft.' :
          cases.length ? 'Open a case to edit its input and expected answer.' :
            'Add a case or save a completed single run as a check.');
        return;
      }
      if (isEarlier()) return markChanged();
      const t = suite.totals;
      notice('Checked ' + cases.length + (cases.length === 1 ? ' case' : ' cases') + ' · ' + suite.time);
      $('case-score').textContent = t.passed + ' passed · ' + t.review + ' to review · ' + t.stopped + ' stopped';
      const meter = $('case-meter');
      meter.replaceChildren();
      for (const status of ['passed', 'review', 'stopped']) {
        if (!t[status]) continue;
        const segment = node('span');
        segment.dataset.verdict = status;
        segment.style.flex = String(t[status]);
        meter.append(segment);
      }
      $('case-compare').textContent = t.compared
        ? t.compared + ' comparable · ' + t.fixed + ' fixed · ' + t.regressed + ' regressed' +
          (cases.length > t.compared ? ' · ' + (cases.length - t.compared) + ' new or edited' : '')
        : 'No earlier results with the same test data.';
    }

    function answer(row, suite) {
      const panel = node('div', undefined, 'case-answer');
      const title = node('p', row.error ? 'Stopped · ' + row.error :
        (row.finalPassed ? 'Final check passed' : 'Final check failed') +
        ' · ' + (row.graphPassed === null ? 'No graph checks' : row.graphPassed ? 'Graph passed' : 'Graph failed'));
      title.dataset.verdict = row.status;
      const rule = (row.test.negate ? 'Reject' : 'Require') + ' · ' + core.MATCH_MODES[row.test.match];
      panel.append(title, node('p', rule + ' · ' + row.test.expected.slice(0, 240) +
        (row.test.expected.length > 240 ? '…' : ''), 'hint'));
      for (const check of row.evaluations.filter((check) => !check.ok)) {
        const description = 'Step ' + check.step + ' · ' + check.name + ' required ' +
          core.MATCH_MODES[check.match] + ' · ' + check.expected.slice(0, 240) +
          (check.expected.length > 240 ? '…' : '');
        panel.append(node('p', description, 'case-failure'));
      }
      panel.append(node('div', row.preview || '(empty)', 'output'));
      if (row.length > row.preview.length) {
        panel.append(node('p', 'Showing the first ' + row.preview.length + ' of ' + row.length +
          ' characters. Open the case to inspect the full output.', 'hint'));
      }
      if (row.error && row.preview) panel.append(node('p', 'Last completed value shown.', 'hint'));
      const trace = node('details');
      trace.append(node('summary', 'Step trace · ' + row.trace.length));
      const steps = node('ol');
      for (const entry of row.trace) {
        const line = node('li');
        line.append(node('strong', entry.name), node('div', entry.detail, 'hint'));
        steps.append(line);
      }
      trace.append(steps);
      panel.append(trace);
      panel.append(button('Open tested case as draft', () => {
        replay(core.caseWorkflow(suite.nodes, suite.notes, row.test), row);
      }, 'case-replay'));
      return panel;
    }

    function card(item, index, result) {
      const details = node('details', undefined, 'case');
      const heading = node('summary');
      const title = node('span', item.name || 'Case ' + (index + 1), 'case-name');
      const status = node('span', 'NOT RUN', 'case-status');
      if (result) {
        status.dataset.verdict = result.status;
        status.textContent = result.status.toUpperCase();
        if (['fixed', 'regressed', 'edited'].includes(result.change)) {
          status.textContent += ' · ' + result.change.toUpperCase();
        }
      }
      heading.append(title, status);
      const editor = node('div', undefined, 'field case-editor');
      if (result) editor.append(answer(result, current().suite));
      function field(key, label, kind = 'textarea') {
        const wrap = node('label', label);
        const el = node(kind);
        el.dataset.caseField = key;
        if (kind === 'select') {
          for (const [value, text] of Object.entries(core.MATCH_MODES)) el.add(new Option(text, value));
        }
        if (key === 'name') el.maxLength = 100;
        el.value = item[key] ?? '';
        el.addEventListener(kind === 'select' ? 'change' : 'input', () => {
          item[key] = el.value;
          if (key === 'name') title.textContent = item.name || 'Case ' + (index + 1);
          changed();
        });
        wrap.append(el);
        return wrap;
      }
      function choice(key, label, checked, onChange) {
        const wrap = node('label', undefined, 'choice');
        const check = node('input');
        check.type = 'checkbox';
        check.dataset.caseField = key;
        check.checked = checked;
        check.addEventListener('change', () => {
          onChange(check.checked);
          changed();
        });
        wrap.append(check, label);
        return wrap;
      }
      editor.append(field('name', 'Case name', 'input'), field('input', 'Input text'));
      const notes = field('notes', 'Case notes');
      const useNotes = Object.hasOwn(item, 'notes');
      notes.hidden = !useNotes;
      let hasOwnNotes = useNotes;
      editor.append(choice('custom', 'Use separate notes for this case', useNotes, (use) => {
        notes.hidden = !use;
        if (use) {
          const control = notes.querySelector('textarea');
          if (!hasOwnNotes) control.value = current().notes;
          hasOwnNotes = true;
          item.notes = control.value;
        } else delete item.notes;
      }), notes);
      editor.append(field('expected', 'Expected text'));
      const rule = node('div', undefined, 'case-rule');
      rule.append(field('match', 'Match mode', 'select'),
        choice('negate', 'Must not match', item.negate, (checked) => { item.negate = checked; }));
      editor.append(rule);
      editor.append(button('Remove case', () => {
        current().cases.splice(index, 1);
        changed();
        render();
        const neighbor = list.children[Math.min(index, list.children.length - 1)];
        (neighbor?.querySelector('summary') || $('add-case')).focus();
      }, 'danger remove-case'));
      details.append(heading, editor);
      return details;
    }

    function render(open = new Set()) {
      const { cases, suite } = current();
      const results = new Map((suite?.rows || []).map((row) => [row.test.id, row]));
      list.replaceChildren(...cases.map((item, i) => {
        const box = card(item, i, results.get(item.id));
        box.open = open.has(item.id);
        return box;
      }));
      totals();
      updateActions();
    }
    function add(capture) {
      const { cases, nodes, viewing } = current();
      if (cases.length >= core.MAX_CASES) return;
      let id;
      do { id = 'test-' + ++serial; } while (cases.some((c) => c.id === id));
      const graph = capture ? viewing.snapshot.nodes : nodes;
      const entry = graph.find((n) => n.type === 'input');
      const item = {
        id, name: capture ? 'From run #' + viewing.id : 'Case ' + (cases.length + 1),
        input: entry?.config.text || '',
        expected: capture ? viewing.output : '',
        match: capture ? 'equals' : 'contains',
        ...(capture ? { notes: viewing.snapshot.notes } : {}),
      };
      try {
        current().cases = core.normalizeCases([...cases, item]);
      } catch (error) {
        return notice(error.message, true);
      }
      changed();
      render(new Set([id]));
      const last = list.lastElementChild;
      last.querySelector(capture ? 'summary' : '[data-case-field="expected"]').focus();
      last.scrollIntoView({ block: 'nearest' });
    }

    function start() {
      const state = current();
      if (batch || !state.cases.length) return;
      const tests = state.cases;
      const blank = tests.findIndex((t) => !t.expected.trim());
      if (blank !== -1) {
        const entry = list.children[blank];
        entry.open = true;
        notice('Enter expected text for case ' + (blank + 1) + '.', true);
        entry.querySelector('[data-case-field="expected"]').focus();
        return;
      }
      const nodes = copyNodes(state.nodes);
      const notes = state.notes;
      const now = new Date();
      let runner;
      try {
        runner = core.prepareCases(nodes, notes, tests, { now });
      } catch (error) {
        return notice(error.message, true);
      }
      const rows = [];
      const work = {};
      batch = work;
      updateActions();
      function step() {
        if (batch !== work || current() !== state) return;
        try {
          // Commit only a complete run. Yield between groups so edits,
          // switching drafts and cancellation cannot mix two versions.
          const end = Math.min(tests.length, rows.length + 3);
          for (let i = rows.length; i < end; i++) {
            const { output, ...run } = runner.run(i);
            rows.push({ ...run, preview: output.slice(0, 1200), length: output.length });
          }
          if (rows.length < tests.length) {
            notice('Checking ' + rows.length + ' of ' + tests.length + ' cases…');
            work.timer = setTimeout(step, 0);
            return;
          }
          const result = core.compareCases(rows, baseline());
          const open = new Set(tests.filter((_, i) => list.children[i].open).map((item) => item.id));
          state.suite = { ...result, nodes, notes, at: now, time: now.toLocaleTimeString(),
            revision: state.revision, caseRevision: state.caseRevision };
          state.baseline = [];
          batch = null;
          render(open);
        } catch (error) {
          cancel();
          notice(error.message, true);
        }
      }
      step();
    }
    $('save-results').addEventListener('click', () => {
      const { suite } = current();
      if (batch || !suite || isEarlier()) return;
      const report = core.caseReport(suite.rows.map(core.caseOutcome), suite.at);
      saveJson('case-summary', JSON.stringify(report, null, 2));
    });
    $('run-cases').addEventListener('click', start);
    $('stop-cases').addEventListener('click', cancel);
    $('add-case').addEventListener('click', () => add(false));
    $('capture-case').addEventListener('click', () => add(true));
    return { cancel, render, markChanged, updateActions, baseline };
  };
})(globalThis);
