'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');

function prepareInternalUpdateFixture(directory) {
  const configPath = path.join(directory, 'internal-update.json');
  const example = path.join(root, 'internal-update.example.json');
  const config = JSON.parse(fs.readFileSync(example, 'utf8'));
  fs.copyFileSync(example, configPath);
  const scriptPath = path.join(directory, 'pdd-evaluation-filter.user.js');
  const source = fs.readFileSync(path.join(root, 'pdd-evaluation-filter.user.js'), 'utf8')
    .replace(/^(\/\/ @namespace\s+).+$/m, (_, prefix) => prefix + config.namespace)
    .replace(/^    channel: 'public',$/m, "    channel: 'internal',")
    .replace(/^    branch: 'main',$/m, () => `    branch: '${config.branch}',`);
  fs.writeFileSync(scriptPath, source);
  const scriptDirectory = path.join(directory, 'scripts');
  fs.mkdirSync(scriptDirectory, { recursive: true });
  const generator = 'sync-metadata.cjs';
  fs.copyFileSync(path.join(root, 'scripts', generator), path.join(scriptDirectory, generator));
  execFileSync(process.execPath, [path.join(scriptDirectory, generator)], { cwd: directory });
}

module.exports = { prepareInternalUpdateFixture };
