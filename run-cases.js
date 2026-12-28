#!/usr/bin/env node
/* Run the same graph and final-answer checks as the offline editor. */
'use strict';

const { readFileSync, statSync } = require('node:fs');
const core = require('./workflow-core.js');

function runSuite(raw, at = new Date()) {
  const { nodes, notes, cases } = core.parseWorkflow(raw);
  if (!cases?.length) throw new Error('This workflow has no test cases.');
  const runner = core.prepareCases(nodes, notes, cases, { now: at });
  const outcomes = [];
  for (let i = 0; i < runner.count; i++) {
    outcomes.push(core.caseOutcome(runner.run(i)));
  }
  return core.caseReport(outcomes, at);
}

function main(args) {
  const json = args.includes('--json');
  const usage = 'Usage: node run-cases.js WORKFLOW.json [--json] [--at YYYY-MM-DDTHH:mm:ss.sssZ]';
  try {
    if (args.length === 1 && args[0] === '--help') {
      console.log(usage);
      return 0;
    }
    let file;
    let at;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--json') continue;
      if (arg === '--at' && !at) {
        const stamp = args[++i];
        at = new Date(stamp);
        if (!Number.isFinite(at.getTime()) || stamp !== at.toISOString()) {
          throw new Error('Provide a UTC timestamp such as 2025-07-03T00:00:00.000Z');
        }
      } else if (file || arg.startsWith('-')) throw new Error(usage);
      else file = arg;
    }
    if (!file) throw new Error(usage);
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > core.MAX_TEXT * 4) throw new Error('Choose a workflow JSON file within the import limit.');
    const result = runSuite(readFileSync(file, 'utf8'), at);
    if (json) console.log(JSON.stringify(result));
    else {
      for (const row of result.results) {
        const label = (row.name || row.id).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
        const fields = [row.status.toUpperCase(), label];
        if (row.error) fields.push(row.error);
        if (row.finalPassed === false) fields.push('final check failed');
        if (row.failedSteps.length) fields.push('failed steps ' + row.failedSteps.join(', '));
        console.log(fields.join(' · '));
      }
      console.log(result.passed + '/' + result.total + ' passed · ' + result.review +
        ' to review · ' + result.stopped + ' stopped');
    }
    return result.passed === result.total ? 0 : 1;
  } catch (error) {
    const message = error instanceof SyntaxError ? 'Invalid workflow JSON.' : error.message;
    if (json) console.log(JSON.stringify({ error: message }));
    else console.error(message.replace(/[\x00-\x1f\x7f-\x9f]/g, ' '));
    return 2;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { runSuite };
