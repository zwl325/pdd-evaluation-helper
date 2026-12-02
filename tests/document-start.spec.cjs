'use strict';

// 验证网络旁观在页面模块之前安装，并验证document-start启动不会丢失面板初始化。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const original = fs.readFileSync(path.join(root, 'pdd-evaluation-filter.user.js'), 'utf8');
const source = original
  .replace(/pollMs: \d+,/, 'pollMs: 50,')
  .replace(/actionTimeoutMs: \d+,/, 'actionTimeoutMs: 1400,')
  .replace(/resultTimeoutMs: \d+,/, 'resultTimeoutMs: 1700,')
  .replace(/submissionTimeoutMs: \d+,/, 'submissionTimeoutMs: 1000,')
  .replace(/retryDelayMs: \d+,/, 'retryDelayMs: 150,')
  .replace('resultStableMs: 800,', 'resultStableMs: 120,');

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failures = 0;
  const scenarios = ['fetch', 'page-fetch-wrapper', 'page-xhr-send-wrapper'];
  for (const scenario of scenarios) {
    let context;
    try {
      context = await browser.newContext({ viewport: { width: 1180, height: 900 } });
      let fixture = fs.readFileSync(path.join(__dirname, 'batch-fixture.html'), 'utf8');
      fixture = fixture.replace('<script>', `<script>
        window.fetchAtPageScript = window.fetch;
        if (${JSON.stringify(scenario)} === 'page-fetch-wrapper') {
          const previous = window.fetch;
          window.fetch = function (...args) { return Reflect.apply(previous, this, args); };
        }
        if (${JSON.stringify(scenario)} === 'page-xhr-send-wrapper') {
          const previous = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.send = function (...args) { return Reflect.apply(previous, this, args); };
        }
      `).replace('</script>', `
        const originalRender = render;
        window.renderFixture = render = function () {
          originalRender();
          document.querySelectorAll('[data-testid="beast-core-table-middle-tbody"]').forEach(group => {
            const header = document.createElement('div');
            header.className = 'evaluation-item-header';
            header.innerHTML = '<div data-testid="beast-core-rate" aria-valuenow="5">5星</div>';
            group.prepend(header);
          });
        };
        window.renderFixture();
      </script>`);
      await context.route('**/*', async route => {
        const request = route.request();
        if (request.isNavigationRequest()) {
          return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture });
        }
        if (request.url().includes('/synthetic/q/47')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: request.postData() || '{}' });
        }
        return route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript({ content: 'window.nativeFetchBeforeUserscript = window.fetch;' });
      await page.addInitScript({ content: source });
      await page.goto('https://mms.pinduoduo.com/goods/evaluation/index');
      await page.waitForSelector('#pdd-evaluation-helper-panel');
      await page.evaluate(scenario => {
        document.querySelector('#query').addEventListener('click', event => {
          event.preventDefault(); event.stopImmediatePropagation();
          const items = [...document.querySelectorAll('[data-testid="beast-core-table-middle-tbody"]')].map(group => ({
            order_sn: /订单编号[：:]\s*([\d-]+)/.exec(group.innerText)[1],
            goods_id: /ID[：:]\s*(\d+)/i.exec(group.querySelector('.goods-id').innerText)[1],
          }));
          const body = JSON.stringify({ success: true, result: { list: items } });
          if (scenario === 'page-xhr-send-wrapper') {
            const request = new XMLHttpRequest();
            request.open('POST', '/synthetic/q/47');
            request.send(body);
          } else void fetch('/synthetic/q/47', { method: 'POST', body });
        }, true);
      }, scenario);
      assert.equal(await page.evaluate(() =>
        window.fetchAtPageScript !== window.nativeFetchBeforeUserscript), true);
      const result = await page.evaluate(() => window.PDDEvaluationHelper.startBatch({ n: 1 })
        .catch(error => ({ code: error.code, message: error.message, details: error.details })));
      assert.equal(result.ok, true, result.message);
      assert.equal(result.replied, 1);
      const query = await page.evaluate(() => window.PDDEvaluationHelper.readBatch().queries[0]);
      assert.equal(query.responses.length, 1);
      assert.equal(query.responses[0].state, 'list_response');
      assert.deepEqual(errors, []);
      console.log(`PASS document-start ${scenario}安装顺序及单次响应核验`);
    } catch (error) {
      failures++;
      console.error(`FAIL document-start ${scenario}测试\n${error.stack}`);
    } finally {
      await context?.close();
    }
  }
  await browser.close();
  console.log(`DOCUMENT START RESULT ${scenarios.length - failures}/${scenarios.length} passed`);
  process.exitCode = failures ? 1 : 0;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
