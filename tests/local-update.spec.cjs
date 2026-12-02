'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { createUpdateServer } = require('../scripts/local-update-server.cjs');
const { prepareInternalUpdateFixture } = require('./internal-update-fixture.cjs');

async function main() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pdd-local-update-'));
  prepareInternalUpdateFixture(directory);
  let branch = 'test/slow-pc-startup';
  const { server, config } = createUpdateServer({ root: directory, getBranch: () => branch });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}${new URL(config.baseURL).pathname}`;
  let passed = 0;
  async function test(name, fn) { await fn(); passed++; console.log(`PASS ${name}`); }
  try {
    await test('本地更新主脚本与磁盘一致，且包含独立通道和本地源', async () => {
      const response = await fetch(base + 'pdd-evaluation-filter.user.js');
      assert.equal(response.status, 200);
      assert.equal(await response.text(), fs.readFileSync(path.join(directory, 'pdd-evaluation-filter.user.js'), 'utf8'));
      assert.match(response.headers.get('cache-control'), /no-store/);
    });
    await test('元数据与主脚本头一致，不返回旧缓存', async () => {
      const response = await fetch(base + 'pdd-evaluation-filter.meta.js');
      assert.equal(response.status, 200);
      const meta = await response.text();
      const scriptName = meta.match(/^\/\/ @name\s+(.+)$/m)?.[1].trim();
      const version = meta.match(/^\/\/ @version\s+(.+)$/m)?.[1].trim();
      assert.equal(scriptName, `${config.name} v${version}`);
      assert.ok(meta.includes(config.baseURL));
      assert.match(meta, /@namespace\s+urn:local:pdd:evaluation-helper:internal:slow-pc-startup/);
    });
    await test('健康状态包含当前通道、分支、版本和源码哈希', async () => {
      const response = await fetch(base + 'health.json');
      const data = await response.json();
      assert.equal(data.branch, branch);
      assert.equal(data.channel, 'internal');
      assert.match(data.sourceSHA256, /^[a-f0-9]{64}$/);
    });
    await test('仅提供固定更新文件，不暴露Git和本机台账', async () => {
      for (const name of ['.git/config', 'internal-update.json', 'pdd-evaluation-reports.json', '../README.md']) {
        assert.equal((await fetch(base + name)).status, 404);
      }
    });
    await test('切换到main后停止供给更新而不返回正式版', async () => {
      branch = 'main';
      assert.equal((await fetch(base + 'pdd-evaluation-filter.user.js')).status, 503);
      branch = config.branch;
      assert.equal((await fetch(base + 'pdd-evaluation-filter.user.js')).status, 200);
    });
    await test('元数据未同步时拒绝提供不一致更新', async () => {
      const filename = path.join(directory, 'pdd-evaluation-filter.meta.js');
      const old = fs.readFileSync(filename, 'utf8');
      fs.writeFileSync(filename, old.replace(/@version\s+.+/, '@version      2000-01-01.1'));
      assert.equal((await fetch(base + 'pdd-evaluation-filter.meta.js')).status, 503);
      fs.writeFileSync(filename, old);
    });
    await test('POST不能写入或停止本地服务', async () => {
      assert.equal((await fetch(base + 'health.json', { method: 'POST' })).status, 405);
    });
    await test('HEAD支持更新探测且不返回正文', async () => {
      const response = await fetch(base + 'pdd-evaluation-filter.meta.js', { method: 'HEAD' });
      assert.equal(response.status, 200);
      assert.equal(await response.text(), '');
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = fs.realpathSync(directory);
    assert.equal(path.dirname(actual), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(actual).startsWith('pdd-local-update-'));
    fs.rmSync(actual, { recursive: true, force: true });
  }
  console.log(`LOCAL UPDATE RESULT ${passed}/8 passed`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
