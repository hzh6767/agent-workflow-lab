#!/usr/bin/env node
/* Assemble the static editor into one portable file, with no runtime dependencies. */
'use strict';
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { version } = require('../package.json');

const root = join(__dirname, '..');
const name = 'Agent-Workflow-Lab.html';
const read = (file) => readFileSync(join(root, file), 'utf8').replace(/\r\n?/g, '\n');
const digest = (text, output = 'hex') => createHash('sha256').update(text).digest(output);

function standalone() {
  let html = read('index.html');
  const hashes = [];
  for (const file of ['workflow-core.js', 'cases-view.js', 'app.js']) {
    const marker = '<script src="' + file + '"></script>';
    const js = read(file);
    if (html.split(marker).length !== 2 || /<\/script\b/i.test(js)) {
      throw new Error('Cannot safely embed ' + file);
    }
    hashes.push("'sha256-" + digest(js, 'base64') + "'");
    // The editor uses dollar signs. Never expand replacement string tokens.
    html = html.replace(marker, () => '<script>' + js + '</script>');
  }
  if (/<script[^>]+src=/i.test(html)) throw new Error('Unexpected external script');
  const policy = [
    "default-src 'none'", "script-src " + hashes.join(' '),
    "style-src 'unsafe-inline'", "base-uri 'none'", "form-action 'none'",
  ].join('; ');
  const meta = '<meta charset="utf-8" />';
  if (!html.includes(meta)) throw new Error('Missing document character set');
  return html.replace(meta, () => [
    meta,
    '<meta http-equiv="Content-Security-Policy" content="' + policy + '" />',
    '<meta name="generator" content="Agent Workflow Lab ' + version + '" />',
  ].join('\n    ')) + '\n<!--\n' + read('LICENSE') + '\n-->\n';
}

function build(directory) {
  const html = standalone();
  const checksum = digest(html) + '  ' + name;
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, name), html);
  writeFileSync(join(directory, 'SHA256SUMS.txt'), checksum + '\n');
  return checksum;
}

if (require.main === module) console.log(build(resolve(process.argv[2] || join(root, 'dist'))));
module.exports = { build, standalone };
