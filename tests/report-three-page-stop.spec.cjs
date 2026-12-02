'use strict';

// 合成评价，区分普通遍历与无条件举报的连续历史页早停。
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
const run = (page, options = {}, unconditional = false) => page.evaluate(({ options, unconditional }) =>
  window.PDDEvaluationHelper[unconditional ? 'startUnconditionalReportBatch' : 'startReportBatch'](options).catch(error =>
    ({ ok: false, code: error.code, message: error.message, details: error.details })), { options, unconditional });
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

  test('无条件连续3个完整历史页则转下一星，明确审核拒绝也算终态', async page => {
    await page.evaluate(values => {
      values[0].acceptedText = '举报失败，经平台审核不符合举报要求';
      values.at(-1).star = 2;
      window.sim.records = values;
      window.renderFixture();
    }, records(9, [0, 1, 2, 3, 4, 5]));
    const result = await run(page, {}, true);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.deepEqual([...new Set(s.visits.filter(visit => visit.star === 1).map(visit => visit.page))], [1, 2, 3]);
    assert.deepEqual(s.submissions.map(rec => rec.star), [2]);
    assert.deepEqual(s.batch.starResults.map(({ state, stoppedOnPage }) => [state, stoppedOnPage]),
      [['historical_pages', 3], ['exhausted', undefined], ['exhausted', undefined]]);
    assert.equal(s.batch.stopReason, 'historical_pages');
    const [download] = await Promise.all([page.waitForEvent('download'),
      page.evaluate(() => window.PDDEvaluationHelper.exportReportLedger())]);
    const exported = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    assert.equal(exported.unconditional.batch.starResults[0].stoppedOnPage, 3);
    const status = await page.locator('#pdd-evaluation-helper-panel').locator('#report-inspection').innerText();
    assert.match(status, /1星在第3页提前结束；后续页未检查/);
    assert.match(status, /2星已到末页/);
  });

  test('无条件第3页本身已是末页时记录真实末页', async page => {
    await page.evaluate(values => { window.sim.records = values; window.renderFixture(); }, records(6, [0, 1, 2, 3, 4, 5]));
    const result = await run(page, {}, true);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.batch.starResults[0].state, 'exhausted');
  });

  test('缺页容量证据、缺身份或入口与状态冲突均打断连续历史页', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      const render = window.renderFixture;
      window.renderFixture = () => {
        render();
        if (window.sim.filterStar !== 1) return;
        if (window.sim.page === 1) document.querySelector('[data-testid="beast-core-pagination"]').removeAttribute('data-status');
        if (window.sim.page === 3) document.querySelector('.goods-id').textContent = '不可读';
      };
      values[9].reported = false;
      window.renderFixture();
    }, records(12, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    const result = await run(page, {}, true);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.batch.starResults[0].state, 'exhausted');
    assert.ok(result.batch.unreadableRows > 0);
    assert.ok(result.batch.records.some(rec => rec.error?.code === 'REPORT_ENTRY_CONFLICT'));
    assert.equal(result.reported, 2);
  });

  test('待处理记录分布到第5页：干净页不连续，不提前停止', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = true;
      window.renderFixture();
    }, records(12, [0, 1, 4, 5, 8]));
    const result = await run(page, {}, true);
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

  test('第1页新处理不作历史页，真正连续3页从第2页开始', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = true;
      window.renderFixture();
    }, records(10, [2, 3, 4, 5, 6, 7, 8, 9]));
    const result = await run(page, {}, true);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.deepEqual(s.submissions.map(rec => rec.order),
      ['880100-000000001', '880100-000000002']);
    assert.deepEqual([...new Set(s.visits.filter(visit => visit.star === 1).map(visit => visit.page))], [1, 2, 3, 4]);
    assert.equal(s.batch.starResults.find(item => item.star === 1).state, 'historical_pages');
  });

  test('列表收缩导致翻页签名重复时不计干净页，需真正无待处理才算', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = false;
      window.renderFixture();
    }, records(6));
    const result = await run(page, {}, true);
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.equal(result.reported, 6);
    // 每条提交后列表收缩，末页重复出现同一身份；该页不得单独触发星级结束。
    assert.ok(s.visits.filter(visit => visit.star === 1).length >= 3);
    assert.equal(s.batch.stopReason, 'stars_exhausted');
  });

  test('历史页和前页重绘重叠时打断，不跳过第5页', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      const render = window.renderFixture;
      const group = '[data-testid="beast-core-table-middle-tbody"]';
      let preceding;
      window.renderFixture = () => {
        render();
        if (window.sim.filterStar !== 1) return;
        const first = document.querySelector(group);
        if (window.sim.page === 1) preceding = first.cloneNode(true);
        if (window.sim.page === 2) first.replaceWith(preceding.cloneNode(true));
      };
      window.renderFixture();
    }, records(10, [0, 1, 2, 3, 4, 5, 6, 7]));
    const result = await run(page, {}, true);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.batch.starResults[0].state, 'exhausted');
    assert.equal(result.reported, 2);
    assert.equal(result.batch.records.filter(rec => rec.order === '880100-000000001').length, 1);
  });

  test('提交后列表收缩不回退第一页，也不漏记录', async page => {
    await page.evaluate(values => {
      window.sim.records = values;
      window.sim.pageSize = 2;
      window.sim.keepReported = false;
      window.renderFixture();
    }, records(7));
    const result = await run(page, {}, true);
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
