'use strict';

// 合成评价；验证已处理页与待处理页混排时仍遍历到真实末页。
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
const run = (page, options = {}) => page.evaluate(options =>
  window.PDDEvaluationHelper.startReportBatch(options).catch(error =>
    ({ ok: false, code: error.code, message: error.message, details: error.details })), options);
const read = page => page.evaluate(() => ({
  batch: window.PDDEvaluationHelper.readReportBatch(), stats: window.PDDEvaluationHelper.readReportStats(),
  submissions: window.sim.submissions, visits: window.sim.visits, turns: window.sim.turns,
}));
const records = (count, processed = []) => Array.from({ length: count }, (_, i) => ({
  order: `880100-${String(i + 1).padStart(9, '0')}`, goodsId: '8100',
  time: `2026-10-20 09:00:${String(i).padStart(2, '0')}`, star: 1,
  content: '该用户未填写文字评价', reported: false }))
  .map((rec, i) => processed.includes(i) ? { ...rec, reported: true, acceptedText: '已举报，待审核' } : rec);

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failures = 0;
  const cases = [];
  const test = (name, fn) => cases.push({ name, fn });

  test('首页起连续三页无待处理：进入第4页并处理后续记录', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = true;
      window.renderFixture();
    }, records(8, [0, 1, 2, 3, 4, 5]));
    const result = await run(page);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.equal(s.submissions.length, 2);
    assert.deepEqual(s.submissions.map(row => row.order), ['880100-000000007', '880100-000000008']);
    assert.deepEqual([...new Set(s.visits.filter(visit => visit.star === 1).map(visit => visit.page))], [1, 2, 3, 4]);
    assert.equal(s.batch.stopReason, 'stars_exhausted');
  });

  test('待处理记录分布到第5页：干净页不连续，不提前停止', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = true;
      window.renderFixture();
    }, records(12, [0, 1, 4, 5, 8]));
    const result = await run(page);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    // 待处理：index2(第2页)、index3(第2页)、index6(第4页)、index7(第4页)、index9(第5页)、index10/11(第6页)
    assert.deepEqual(s.submissions.map(rec => rec.order),
      ['880100-000000003', '880100-000000004', '880100-000000007', '880100-000000008',
        '880100-000000010', '880100-000000011', '880100-000000012']);
    assert.equal(result.reported, 7);
    assert.ok(s.visits.some(visit => visit.star === 1 && visit.page >= 5));
    assert.equal(s.batch.starExhaustion, undefined);
  });

  test('待处理只在第1页：仍确认已扫过第5页', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = true;
      window.renderFixture();
    }, records(10, [2, 3, 4, 5, 6, 7, 8, 9]));
    const result = await run(page);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.deepEqual(s.submissions.map(rec => rec.order),
      ['880100-000000001', '880100-000000002']);
    assert.deepEqual([...new Set(s.visits.filter(visit => visit.star === 1).map(visit => visit.page))], [1, 2, 3, 4, 5]);
    assert.equal(s.batch.starResults.find(item => item.star === 1).state, 'exhausted');
  });

  test('列表收缩导致翻页签名重复时不计干净页，需真正无待处理才算', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = false;
      window.renderFixture();
    }, records(6));
    const result = await run(page);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.equal(result.reported, 6);
    // 每条提交后列表收缩，末页重复出现同一身份；该页不得单独触发星级结束。
    assert.ok(s.visits.filter(visit => visit.star === 1).length >= 3);
    assert.equal(s.batch.stopReason, 'stars_exhausted');
  });

  test('提交后列表收缩不回退第一页，也不漏记录', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = false;
      window.renderFixture();
    }, records(7));
    const result = await run(page);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.equal(result.reported, 7);
    assert.equal(s.submissions.length, 7);
    assert.equal(s.turns.filter(turn => turn.star === 1 && turn.direction === 'prev').length, 0,
      '不应主动点击上一页回退');
    assert.equal(new Set(s.submissions.map(rec => rec.order)).size, 7);
  });

  try {
    for (const item of cases) {
      const context = await browser.newContext({ viewport: { width: 1180, height: 900 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture })
        : route.abort());
      try {
        await page.goto('https://mms.pinduoduo.com/goods/evaluation/index?mode=keep');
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
  console.log(`FULL REPORT PAGINATION RESULT ${cases.length - failures}/${cases.length} passed`);
  process.exitCode = failures ? 1 : 0;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
