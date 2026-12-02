'use strict';

// 通过合成通知、表单和接口验证限额停止、原因禁用与正常举报。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');
const fixture = fs.readFileSync(path.join(__dirname, 'report-fixture.html'), 'utf8');
const original = fs.readFileSync(path.join(__dirname, '..', 'pdd-evaluation-filter.user.js'), 'utf8');
const source = process.env.PDD_PRODUCTION_TIMERS ? original : original
  .replace(/pollMs: \d+,/, 'pollMs: 100,')
  .replace(/actionTimeoutMs: \d+,/, 'actionTimeoutMs: 2000,')
  .replace(/resultTimeoutMs: \d+,/, 'resultTimeoutMs: 1600,')
  .replace('resultStableMs: 800,', 'resultStableMs: 120,')
  .replace(/submissionTimeoutMs: \d+,/, 'submissionTimeoutMs: 1000,');
const run = (page, options = {}, special = false) => page.evaluate(({ options, special }) =>
  window.PDDEvaluationHelper[special ? 'startUnconditionalReportBatch' : 'startReportBatch'](options)
    .catch(error => ({ ok: false, code: error.code, message: error.message, details: error.details })),
{ options, special });
const read = page => page.evaluate(() => ({
  batch: window.PDDEvaluationHelper.readReportBatch(),
  stats: window.PDDEvaluationHelper.readReportStats(),
  submissions: window.sim.submissions, queries: window.sim.queries, opens: window.sim.opens,
  panel: document.querySelector('#pdd-evaluation-helper-panel').shadowRoot.querySelector('#report-inspection').innerText,
}));

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failures = 0;
  const cases = [];
  const test = (name, mode, fn) => cases.push({ name, mode, fn });

  test('弹框有明确平台限额提示时整批停止', 'reason-daily-limit', async page => {
    const result = await run(page, { n: 5 });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'REPORT_DAILY_LIMIT_REACHED', result.message);
    const s = await read(page);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.queries.length, 1);
    assert.deepEqual(s.queries.map(item => item.star), [1]);
    assert.equal(s.batch.phase, 'stopped');
    assert.equal(s.batch.stopReason, 'daily_report_limit');
    assert.equal(s.batch.error.code, 'REPORT_DAILY_LIMIT_REACHED');
    const stopped = s.batch.records.filter(rec => rec.status === 'stopped_daily_limit');
    assert.equal(stopped.length, 1);
    assert.equal(stopped[0].error.code, 'REPORT_DAILY_LIMIT_REACHED');
    assert.equal(s.batch.summary.reported, 0);
    assert.equal(s.batch.summary.pending, 0);
    assert.equal(s.stats.confirmed, 0);
    assert.equal(s.stats.uncertain, 0);
    assert.match(s.panel, /今日举报次数已达平台上限/);
    assert.match(s.panel, /本次成功举报0/);
  });

  test('无条件举报同样尊重明确的平台限额提示', 'reason-daily-limit', async page => {
    const result = await run(page, { n: 2 }, true);
    assert.equal(result.code, 'REPORT_DAILY_LIMIT_REACHED', result.message);
    const s = await read(page);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.opens.length, 1);
    assert.equal(s.batch.stopReason, 'daily_report_limit');
    assert.equal(s.batch.strategy, 'unconditional');
  });

  test('页面级限额提示出现时整批停止', 'reason-daily-limit-page', async page => {
    const result = await run(page, { n: 2 }, true);
    assert.equal(result.code, 'REPORT_DAILY_LIMIT_REACHED', result.message);
    const s = await read(page);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.opens.length, 1);
    assert.equal(s.batch.stopReason, 'daily_report_limit');
    assert.equal(result.details.source, 'page_notice');
  });

  test('弹框中换一种限额措辞且没有告警属性也会停止', 'reason-limit-variant', async page => {
    const result = await run(page, { n: 5 }, true);
    assert.equal(result.code, 'REPORT_DAILY_LIMIT_REACHED', result.message);
    assert.equal(result.details.source, 'report_dialog');
    const s = await read(page);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.opens.length, 1);
  });

  test('尚未达到上限的提示不阻塞运行', 'reason-not-at-limit', async page => {
    const result = await run(page, { n: 1 }, true);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.reported, 1);
  });

  for (const [mode, source, special] of [
    ['reason-daily-limit-after-submit', 'page_notice', false],
    ['reason-daily-limit-flash', 'page_notice', true],
    ['reason-limit-fetch', 'fetch', true],
    ['reason-limit-xhr', 'xhr', true],
  ]) {
    test(`提交后确认限额立即停止并保留防重记录（${mode}）`, mode, async page => {
      const result = await run(page, { n: 5 }, special);
      assert.equal(result.code, 'REPORT_DAILY_LIMIT_REACHED', result.message);
      assert.equal(result.details.source, source);
      const s = await read(page);
      assert.equal(s.submissions.length, 1);
      assert.equal(s.opens.length, 1);
      assert.deepEqual(s.queries.map(item => item.star), [1]);
      assert.equal(s.batch.stopReason, 'daily_report_limit');
      assert.equal(s.batch.summary.pending, 1);
      assert.equal(s.batch.summary.reported, 0);
      assert.equal(s.stats.uncertain, special ? 0 : 1);
      const recent = await page.evaluate(() => window.PDDEvaluationHelper.readUnconditionalReportDiagnostics());
      assert.deepEqual(recent.attempts.map(row => row.status), special ? ['submitted_unverified'] : []);
      assert.equal(s.batch.records.find(rec => rec.attemptId)?.status, 'submitted_unverified');
    });
  }

  test('点击产生多个请求时不借用其他响应判定限额', 'reason-limit-multiple-posts', async page => {
    const result = await run(page, { n: 1 }, true);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.reported, 1);
    const s = await read(page);
    assert.equal(s.submissions.length, 1);
    assert.equal(s.batch.stopReason, 'target_reached');
  });

  test('单条持续禁用时跳过并处理下一条', 'reason-disabled', async page => {
    const result = await run(page, { n: 1 }, true);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.deepEqual(s.opens, ['880000-000000001', '880000-000000002']);
    assert.deepEqual(s.submissions.map(row => row.order), ['880000-000000002']);
    assert.equal(s.batch.records[0].error.code, 'REPORT_REASON_DISABLED');
    assert.equal(s.batch.stopReason, 'target_reached');
  });

  test('已有成功后遇到单条禁用仍继续下一条', 'reason-disabled-after-success', async page => {
    const result = await run(page, { n: 2 }, true);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.deepEqual(s.submissions.map(row => row.order), ['880000-000000001', '880000-000000003']);
    assert.equal(s.batch.stopReason, 'target_reached');
  });

  for (const [mode, reported] of [['reason-disabled-repeatedly', 1], ['reason-disabled-before-success', 0]]) {
    test(`连续两条持续禁用触发单独暂停状态（本批成功${reported}条）`, mode, async page => {
      const result = await run(page, { n: 2 }, true);
      assert.equal(result.code, 'REPORT_REASON_REPEATEDLY_DISABLED', result.message);
      const s = await read(page);
      assert.equal(s.submissions.length, reported);
      assert.equal(s.opens.length, reported + 2);
      assert.deepEqual(s.queries.map(item => item.star), [1]);
      assert.equal(s.batch.stopReason, 'report_reason_repeatedly_disabled');
      assert.equal(s.batch.summary.reported, reported);
      assert.equal(s.batch.summary.pending, 0);
    });
  }

  test('禁用只是延迟渲染并很快恢复：照常提交，不误判上限', 'reason-disabled-briefly', async page => {
    const result = await run(page, { n: 1 });
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.equal(result.reported, 1);
    assert.equal(s.submissions.length, 1);
    assert.equal(s.submissions[0].reason, 'true');
    assert.equal(s.submissions[0].reasonType, 'reason_type=8');
    assert.equal(s.batch.stopReason, 'target_reached');
    assert.equal('daily_report_limit' === s.batch.stopReason, false);
  });

  try {
    for (const item of cases) {
      const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1180, height: 900 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const url = `https://mms.pinduoduo.com/goods/evaluation/index?mode=${item.mode}`;
      await context.route('**/*', route => {
        const request = route.request();
        if (request.isNavigationRequest() && request.url() === url) {
          return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture });
        }
        if (request.method() === 'POST' && request.url() === 'https://mms.pinduoduo.com/offline-test/report-ack') {
          return route.fulfill({ status: 200, json: { success: true } });
        }
        if (request.method() === 'POST' && request.url() === 'https://mms.pinduoduo.com/offline-test/report-limit') {
          return route.fulfill({ status: item.mode === 'reason-limit-fetch' ? 429 : 200,
            json: { success: false, message: '今日举报次数已达上限。' } });
        }
        return route.abort();
      });
      try {
        await page.goto(url);
        await page.addScriptTag({ content: source });
        await item.fn(page);
        assert.deepEqual(errors, []);
        console.log(`PASS ${item.name}`);
      } catch (error) {
        failures++;
        console.error(`FAIL ${item.name}\n${error.stack}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`REASON LIMIT RESULT ${cases.length - failures}/${cases.length} passed`);
  process.exitCode = failures ? 1 : 0;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
