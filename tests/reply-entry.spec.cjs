'use strict';

// 独立浏览器和合成评价，全部网络拦截；不执行真实回复。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');
const original = fs.readFileSync(path.join(__dirname, '..', 'pdd-evaluation-filter.user.js'), 'utf8');
const production = Boolean(process.env.PDD_PRODUCTION_TIMERS);
const source = production ? original : original
  .replace(/pollMs: \d+,/, 'pollMs: 50,')
  .replace(/actionTimeoutMs: \d+,/, 'actionTimeoutMs: 1400,')
  .replace(/resultTimeoutMs: \d+,/, 'resultTimeoutMs: 1800,')
  .replace(/submissionTimeoutMs: \d+,/, 'submissionTimeoutMs: 1000,')
  .replace(/retryDelayMs: \d+,/, 'retryDelayMs: 150,')
  .replace('resultStableMs: 800,', 'resultStableMs: 120,');
const fixture = fs.readFileSync(path.join(__dirname, 'batch-fixture.html'), 'utf8')
  .replace('</script>', 'window.renderFixture = render;</script>');
const cases = ['delayed', 'disabled', 'redrawn', 'role-button', 'missing', 'duplicate', 'text-decoy', 'processed', 'wrong-star', 'cancel'];
const run = page => page.evaluate(() => window.PDDEvaluationHelper.startBatch({ n: 2 })
  .catch(error => ({ code: error.code, message: error.message })));

async function main() {
  const selected = process.env.PDD_TEST_CASE ? cases.filter(name => name.includes(process.env.PDD_TEST_CASE)) : cases;
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failures = 0;
  try {
    for (const scenario of selected) {
      const context = await browser.newContext({ viewport: { width: 1180, height: 1000 } });
      await context.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture }) : route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto('https://mms.pinduoduo.com/goods/evaluation/index');
        await page.evaluate(({ scenario, production }) => {
          const s = window.sim;
          s.records = [s.records[0], { ...s.records[0], order: '990000-000000099', time: '2026-10-20 10:00:01' }];
          window.badReplyClicks = 0;
          window.entryReady = false;
          const original = window.renderFixture;
          window.renderFixture = () => {
            original();
            const group = [...document.querySelectorAll('[data-testid="beast-core-table-middle-tbody"]')]
              .find(group => group.innerText.includes('990000-000000001'));
            if (!group) return;
            const link = group.querySelector('a');
            if (scenario === 'wrong-star') group.insertAdjacentHTML('afterbegin',
              '<div class="evaluation-item-header"><div data-testid="beast-core-rate" aria-valuenow="1">1星</div></div>');
            if (scenario === 'processed') group.insertAdjacentHTML('beforeend',
              '<div class="logic_replyWrapper_x">已有商家回复</div>');
            if (scenario === 'role-button') {
              link.setAttribute('role', 'button'); link.removeAttribute('href'); link.outerHTML = link.outerHTML.replaceAll('<a ', '<span ').replace('</a>', '</span>');
            }
            if (['missing', 'text-decoy', 'cancel'].includes(scenario) ||
                scenario === 'delayed' && !window.entryReady) link.remove();
            if (scenario === 'disabled' && !window.entryReady) link.setAttribute('aria-disabled', 'true');
            if (scenario === 'duplicate') link.after(link.cloneNode(true));
            if (scenario === 'text-decoy') {
              const decoy = document.createElement('button');
              decoy.textContent = '回复/互动';
              decoy.onclick = () => window.badReplyClicks++;
              const appended = document.createElement('div');
              appended.className = 'logic_appendWrapper_x';
              appended.append(decoy);
              group.querySelector('.logic_reviewWrapper_x').append(appended);
            }
            if (scenario === 'redrawn' && !window.entryReady) {
              setTimeout(() => { window.entryReady = true; window.renderFixture(); }, 100);
            }
          };
          // 测试中给原夹具对render的引用也替换，后续查询和提交重绘都会应用场景。
          render = window.renderFixture;
          window.renderFixture();
          if (['delayed', 'disabled'].includes(scenario)) {
            document.querySelector('#query').addEventListener('click', () => {
              setTimeout(() => { window.entryReady = true; window.renderFixture(); }, production ? 6000 : 650);
            });
          }
        }, { scenario, production });
        await page.addScriptTag({ content: source });
        const pending = run(page);
        if (scenario === 'cancel') {
          await page.waitForFunction(() => window.PDDEvaluationHelper.readBatch()?.progress?.code === 'reply_entry');
          await page.evaluate(() => window.PDDEvaluationHelper.cancel());
        }
        const result = await pending;
        const state = await page.evaluate(() => ({ batch: window.PDDEvaluationHelper.readBatch(),
          submissions: window.sim.submissions, opens: window.sim.opens, bad: window.badReplyClicks,
          busy: document.querySelector('#pdd-evaluation-helper-panel').shadowRoot.querySelector('#run-once').disabled }));
        if (scenario === 'cancel' || scenario === 'wrong-star') {
          assert.equal(result.code, scenario === 'cancel' ? 'CANCELLED' : 'REPLY_STAR_MISMATCH');
          assert.equal(state.submissions.length, 0);
        } else if (scenario === 'text-decoy') {
          assert.equal(result.replied, 1, result.message);
          assert.equal(state.bad, 0);
          assert.equal(state.batch.records[0].status, 'skipped_reply_entry_failure');
        } else {
          assert.equal(result.ok, true, result.message);
          const skip = ['missing', 'duplicate', 'processed'].includes(scenario);
          assert.equal(result.replied, skip ? 1 : 2);
          assert.equal(state.submissions.length, skip ? 1 : 2);
          if (['missing', 'duplicate'].includes(scenario)) {
            const first = state.batch.records[0];
            assert.equal(first.status, 'skipped_reply_entry_failure');
            assert.equal(first.entryDiagnostics.entryClicks, 0);
            assert.equal(first.entryDiagnostics.submissionClicked, false);
          }
          assert.equal(new Set(state.submissions.map(value => value.order)).size, state.submissions.length);
        }
        assert.equal(state.busy, false);
        assert.deepEqual(errors, []);
        console.log(`PASS reply entry ${scenario}`);
      } catch (error) { failures++; console.error(`FAIL reply entry ${scenario}\n${error.stack}`); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(`REPLY ENTRY RESULT ${selected.length - failures}/${selected.length} passed`);
  process.exitCode = failures ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
