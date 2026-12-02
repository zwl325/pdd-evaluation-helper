'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const filenames = ['pdd-evaluation-filter.user.js', 'pdd-evaluation-filter.meta.js'];

function createUpdateServer(options = {}) {
  const directory = options.root || root;
  const config = options.config || JSON.parse(fs.readFileSync(path.join(directory, 'internal-update.json'), 'utf8'));
  const base = new URL(config.baseURL);
  if (config.channel !== 'internal' || config.branch !== 'test/slow-pc-startup' ||
      !['http:', 'https:'].includes(base.protocol) || base.search || base.hash || base.username || base.password ||
      !base.pathname.endsWith('/')) throw new Error('Invalid internal update configuration');
  const branch = options.getBranch || (() => execFileSync('git', ['branch', '--show-current'],
    { cwd: directory, encoding: 'utf8', windowsHide: true, timeout: 5000 }).trim());
  function artifact() {
    if (branch() !== config.branch) throw new Error('Current Git branch does not match the internal update channel');
    const source = fs.readFileSync(path.join(directory, filenames[0]), 'utf8');
    const meta = fs.readFileSync(path.join(directory, filenames[1]), 'utf8');
    const header = source.match(/^\/\/ ==UserScript==\r?\n[\s\S]*?^\/\/ ==\/UserScript==\r?\n/m)?.[0];
    if (!header || header.replace(/\r\n/g, '\n') !== meta.replace(/\r\n/g, '\n')) {
      throw new Error('Metadata differs from source; run scripts/sync-metadata.cjs');
    }
    for (const [key, value] of Object.entries({
      namespace: config.namespace,
      updateURL: new URL(filenames[1], base).href,
      downloadURL: new URL(filenames[0], base).href,
    })) {
      const matches = [...header.matchAll(new RegExp(`^// @${key}\\s+(.+)$`, 'gm'))];
      if (matches.length !== 1 || matches[0][1].trim() !== value) throw new Error(`Invalid @${key}`);
    }
    const version = header.match(/^\/\/ @version\s+(.+)$/m)?.[1].trim();
    const name = header.match(/^\/\/ @name\s+(.+)$/m)?.[1].trim();
    if (!version || !source.includes(`version: '${version}',`) ||
        !source.includes("channel: 'internal',") || !source.includes(`branch: '${config.branch}',`) ||
        name !== `${config.name} v${version}`) {
      throw new Error('Internal version or channel marker is inconsistent');
    }
    return { source, meta, version };
  }
  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store, max-age=0');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS' });
      response.end();
      return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405); response.end(); return; }
    const pathname = new URL(request.url, base.origin).pathname;
    const filename = filenames.find(name => pathname === `${base.pathname}${name}`);
    if (!filename && pathname !== `${base.pathname}health.json` && pathname !== base.pathname) {
      response.writeHead(404); response.end('Not found'); return;
    }
    try {
      const data = artifact();
      let body, contentType;
      if (filename) {
        body = filename === filenames[0] ? data.source : data.meta;
        contentType = 'application/javascript; charset=utf-8';
      } else if (pathname.endsWith('health.json')) {
        body = JSON.stringify({ channel: config.channel, branch: config.branch, version: data.version,
          baseURL: config.baseURL, sourceSHA256: createHash('sha256').update(data.source).digest('hex') });
        contentType = 'application/json; charset=utf-8';
      } else {
        body = `<!doctype html><meta charset="utf-8"><title>PDD 内部测试更新源</title>
<h1>PDD 内部测试 ${data.version}</h1><p>分支：test/slow-pc-startup</p>
<p><a href="./pdd-evaluation-filter.user.js">安装／更新内部测试版</a></p>
<p>测试时只启用一份脚本。更新后刷新商家后台页面。</p>`;
        contentType = 'text/html; charset=utf-8';
      }
      response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(body) });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      response.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(error.message);
    }
  });
  return { server, config, artifact };
}

if (require.main === module) {
  try {
    const instance = createUpdateServer();
    instance.artifact();
    instance.server.on('error', error => { console.error(error.message); process.exitCode = 1; });
    instance.server.listen(instance.config.listenPort, instance.config.listenHost, () => {
      console.log(`PDD internal updates: ${instance.config.baseURL}`);
    });
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createUpdateServer };
