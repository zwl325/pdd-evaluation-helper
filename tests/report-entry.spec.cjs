'use strict';

// 全部订单为合成数据，所有网络被拦截；不访问店铺、不发出实际举报。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');
const original = fs.readFileSync(path.join(__dirname, '..', 'pdd-evaluation-filter.user.js'), 'utf8');
const production = Boolean(process.env.PDD_PRODUCTION_TIMERS);
const source = production ? original : original
  .replace(/pollMs: \d+,/, 'pollMs: 50,')
  .replace(/actionTimeoutMs: \d+,/, 'actionTimeoutMs: 1300,')
  .replace(/resultTimeoutMs: \d+,/, 'resultTimeoutMs: 1800,')
  .replace(/submissionTimeoutMs: \d+,/, 'submissionTimeoutMs: 800,')
  .replace(/retryDelayMs: \d+,/, 'retryDelayMs: 150,')
  .replace('resultStableMs: 800,', 'resultStableMs: 120,');
const fixture = fs.readFileSync(path.join(__dirname, 'report-fixture.html'), 'utf8');
const cases = [];
const test = (name, scenario, fn) => cases.push({ name, scenario, fn });
const run = (page, n = 1, special = false) => page.evaluate(({ n, special }) =>
  window.PDDEvaluationHelper[special ? 'startUnconditionalReportBatch' : 'startReportBatch']({ n })
    .catch(error => ({ code: error.code, message: error.message, details: error.details })), { n, special });
const state = page => page.evaluate(() => ({
  batch: window.PDDEvaluationHelper.readReportBatch(),
  journal: window.PDDEvaluationHelper.readReportJournal(),
  stats: window.PDDEvaluationHelper.readReportStats(), ...window.sim,
  badClicks: window.badClicks,
}));
const firstOrder = '880000-000000002';
const secondOrder = '880000-000000092';
const thirdOrder = '880000-000000093';

async function setup(page, scenario) {
  await page.evaluate(({ scenario, production }) => {
    const s = window.sim;
    const first = s.records[1];
    s.records = [first, { ...first, order: '880000-000000092', time: '2026-10-20 10:00:02' },
      { ...first, order: '880000-000000093', time: '2026-10-20 10:00:03', star: 2 },
      { ...first, order: '880000-000000094', time: '2026-10-20 10:00:04', star: 3 }];
    s.pageSize = 2;
    s.keepReported = true;
    s.acceptanceScenario = 'header';
    window.entryReady = false;
    window.badClicks = 0;
    window.entryScenario = scenario;
    const render = window.renderFixture;
    window.renderFixture = () => {
      render();
      for (const group of document.querySelectorAll('[data-testid="beast-core-table-middle-tbody"]')) {
        const region = group.querySelector('[data-tracking-click-viewid="report"]');
        const row = group.querySelector('[data-testid="beast-core-table-body-tr"]');
        const reply = [...row.querySelectorAll('a')].find(a => a.innerText === '回复/互动');
        const cell = document.createElement('div');
        cell.dataset.testid = 'beast-core-table-td';
        region.before(cell);
        cell.append(region, reply);
        const order = region.querySelector('a')?.dataset.order;
        const isFirst = order === s.records[0].order;
        const link = region.querySelector('a');
        if (scenario === 'fallback-after-submit') region.removeAttribute('data-tracking-click-viewid');
        if (!isFirst) continue;
        const type = window.entryScenario;
        if (['changed-attribute', 'button', 'role-button', 'primary-and-fallback', 'fallback-after-submit',
          'processed-conflict', 'permanent-conflict', 'unscoped', 'text-decoy', 'role-cell'].includes(type)) {
          region.removeAttribute('data-tracking-click-viewid');
        }
        if (type === 'role-cell') { cell.removeAttribute('data-testid'); cell.setAttribute('role', 'cell'); }
        if (type === 'button') {
          const button = document.createElement('button');
          button.dataset.order = order; button.textContent = '举报'; link.replaceWith(button);
        }
        if (type === 'role-button') {
          const button = document.createElement('div');
          button.setAttribute('role', 'button'); button.dataset.order = order;
          button.textContent = '举报'; link.replaceWith(button);
        }
        if (type === 'hidden-decoy') {
          const clone = link.cloneNode(true); clone.hidden = true; region.append(clone);
        }
        if (['missing', 'later-star', 'all-missing', 're-run', 'decoy-outside', 'text-decoy',
          'delayed', 'cancel', 'identity-change', 'duplicate-identity', 'filter-change', 'foreign-modal',
          'redraw', 'late-processed', 'standard-deadline'].includes(type) &&
            !window.entryReady) link.remove();
        if (type === 'all-missing') {
          // 下方单独处理所有记录。
        }
        if (type === 'hidden' && !window.entryReady) link.hidden = true;
        if (type === 'disabled' && !window.entryReady) link.setAttribute('aria-disabled', 'true');
        if (type === 'pointer-disabled' && !window.entryReady) link.style.pointerEvents = 'none';
        if (type === 'permanent-disabled') link.setAttribute('aria-disabled', 'true');
        if (['ambiguous', 'temporary-ambiguous'].includes(type) && !window.entryReady) {
          const clone = link.cloneNode(true); region.append(clone);
        }
        if (['processed-conflict', 'permanent-conflict', 'late-processed', 'dual-status'].includes(type)) {
          const status = document.createElement('span');
          status.textContent = '举报成功，不计入店铺考核';
          group.querySelector('.evaluation-item-header').append(status);
          if (type === 'dual-status') {
            const other = document.createElement('span'); other.textContent = '已举报，待审核';
            group.querySelector('.evaluation-item-header').append(other);
            link.remove();
          }
          if (type === 'late-processed' && !window.entryReady) status.remove();
          if (['processed-conflict', 'late-processed'].includes(type) && window.entryReady) link.remove();
        }
        if (type === 'unscoped') cell.replaceWith(region);
        if (type === 'text-decoy') {
          const decoy = document.createElement('a'); decoy.textContent = '举报';
          decoy.addEventListener('click', () => window.badClicks++);
          group.querySelector('.logic_reviewWrapper_x').append(decoy);
        }
        if (type === 'decoy-outside') {
          const decoy = document.createElement('a'); decoy.textContent = '举报';
          decoy.addEventListener('click', () => window.badClicks++);
          document.querySelector('#toast').replaceChildren(decoy);
        }
      }
      if (scenario === 'all-missing') {
        document.querySelectorAll('[data-tracking-click-viewid="report"] a').forEach(link => link.remove());
      }
    };
    if (scenario === 'later-star') s.records.splice(1, 1);
    if (scenario === 'fallback-after-submit') {
      s.acceptanceScenario = 'link-still';
      document.addEventListener('click', event => {
        if (event.target.matches('[data-tracking-viewid="new_confirm_report_btn"]')) {
          setTimeout(() => { document.querySelector('#toast').textContent = '举报成功！'; }, 60);
          setTimeout(() => { document.querySelector('#toast').textContent = ''; }, 450);
        }
      }, true);
    }
    window.renderFixture();
    const delayed = ['delayed', 'hidden', 'disabled', 'pointer-disabled', 'temporary-ambiguous',
      'processed-conflict', 'redraw', 'late-processed'];
    const interruption = ['cancel', 'identity-change', 'duplicate-identity', 'filter-change', 'foreign-modal'];
    if (delayed.includes(scenario) || interruption.includes(scenario)) {
      const watch = setInterval(() => {
        if (window.PDDEvaluationHelper?.readReportBatch()?.progress?.code !== 'report_entry') return;
        clearInterval(watch);
        setTimeout(() => {
          window.entryReady = true;
          if (scenario === 'cancel') return window.PDDEvaluationHelper.cancel();
          if (scenario === 'filter-change') {
            document.querySelector('#order-input').value = '用户修改筛选';
            return;
          }
          if (scenario === 'foreign-modal') {
            const modal = document.createElement('div'); modal.dataset.testid = 'beast-core-modal-inner';
            modal.innerHTML = '<div class="MDL_header_x">其他弹框</div>'; document.body.append(modal);
            return;
          }
          if (scenario === 'identity-change') s.records[0].time = '2026-10-20 22:22:22';
          if (scenario === 'duplicate-identity') { s.records.splice(1, 1, { ...s.records[0] }); }
          window.renderFixture();
        }, production ? 6000 : 650);
      }, 10);
    }
  }, { scenario, production });
}

for (const scenario of ['changed-attribute', 'button', 'role-button', 'role-cell', 'primary-and-fallback', 'hidden-decoy']) {
  test(`${scenario}：同条操作区兼容定位，只提交一次`, scenario, async page => {
    const result = await run(page);
    assert.equal(result.reported, 1, result.message);
    const s = await state(page);
    assert.deepEqual(s.opens, [firstOrder]);
    assert.equal(s.submissions.length, 1);
    assert.equal(s.batch.records[0].entryDiagnostics.entryClicks, 1);
    assert.equal(s.batch.records[0].entryDiagnostics.submissionClicked, true);
    if (scenario !== 'hidden-decoy') assert.equal(s.batch.records[0].entryDiagnostics.last.candidateCount, 1);
  });
}
for (const scenario of ['delayed', 'hidden', 'disabled', 'pointer-disabled', 'temporary-ambiguous', 'redraw']) {
  test(`${scenario}：等待重绘或就绪后提交，入口只点击一次`, scenario, async page => {
    const result = await run(page);
    assert.equal(result.reported, 1, result.message);
    const s = await state(page);
    assert.deepEqual(s.opens, [firstOrder]);
    const d = s.batch.records[0].entryDiagnostics;
    assert.equal(d.entryClicks, 1);
    assert.equal(d.waits.length, 1);
    assert.ok(d.waits[0].elapsedMs >= (production ? 6000 : 650));
  });
}
for (const [scenario, code] of [['missing', 'REPORT_ENTRY_MISSING'], ['permanent-disabled', 'REPORT_ENTRY_DISABLED'],
  ['ambiguous', 'REPORT_ENTRY_AMBIGUOUS'], ['permanent-conflict', 'REPORT_ENTRY_CONFLICT'],
  ['dual-status', 'REPORT_ENTRY_CONFLICT'],
  ['unscoped', 'REPORT_ENTRY_MISSING'], ['text-decoy', 'REPORT_ENTRY_MISSING'], ['decoy-outside', 'REPORT_ENTRY_MISSING']]) {
  test(`${scenario}：隔离未提交记录，继续下一条达到成功目标`, scenario, async page => {
    const result = await run(page);
    assert.equal(result.ok, true, result.message);
    assert.deepEqual([result.checked, result.reported, result.skipped], [2, 1, 1]);
    const s = await state(page);
    assert.deepEqual(s.opens, [secondOrder]);
    assert.deepEqual(s.submissions.map(value => value.order), [secondOrder]);
    assert.equal(s.journal.attempts.length, 1);
    const rec = s.batch.records[0];
    assert.equal(rec.status, 'skipped_report_entry_failure');
    assert.equal(rec.error.code, code);
    assert.equal(rec.entryDiagnostics.entryClicks, 0);
    assert.equal(rec.entryDiagnostics.submissionClicked, false);
    assert.ok(rec.entryDiagnostics.waits[0].elapsedMs < (production ? 22000 : 1900));
    assert.equal(s.badClicks, 0);
  });
}
test('1星入口不可用，正常查询2星继续达到目标', 'later-star', async page => {
  const result = await run(page);
  assert.equal(result.reported, 1, result.message);
  const s = await state(page);
  assert.deepEqual(s.queries.map(value => value.star), [1, 2]);
  assert.deepEqual(s.opens, [thirdOrder]);
});
test('全部入口不可用，遍历1至3星，结语明确还有未完成项', 'all-missing', async page => {
  const result = await run(page, 5);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.reported, 0);
  const s = await state(page);
  assert.deepEqual(s.queries.map(value => value.star), [1, 2, 3]);
  assert.equal(s.batch.summary.skipped, 4);
  assert.equal(s.journal.attempts.length, 0);
  await page.locator('#mode-report').click();
  assert.match(await page.locator('#report-inspection').innerText(), /未完成项已单独记录/);
  assert.doesNotMatch(await page.locator('#report-inspection').innerText(), /暂无需要处理/);
});
for (const scenario of ['processed-conflict', 'late-processed']) {
  test(`${scenario}：等待同条终态稳定后跳过，既有状态不计新成功`, scenario, async page => {
    const result = await run(page);
    assert.deepEqual([result.reported, result.skipped], [1, 1], result.message);
    const s = await state(page);
    assert.deepEqual(s.opens, [secondOrder]);
    assert.equal(s.batch.records[0].status, 'skipped_already_reported');
    assert.equal(s.batch.records[0].entryDiagnostics.entryClicks, 0);
  });
}
test('兼容入口仍可见时，成功文字加全局通知也不能冒充受理', 'fallback-after-submit', async page => {
  const result = await run(page, 1, true);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.reported, 0);
  assert.equal(result.pending, 4);
  const s = await state(page);
  assert.equal(s.submissions.length, 4);
  assert.ok(s.journal.attempts.every(value => value.status === 'submitted_unverified'));
  assert.equal(s.batch.records[0].submissionDiagnostics.status.conflict, true);
});
test('入口失败后下一批重新尝试，成功历史不重复提交', 're-run', async page => {
  assert.equal((await run(page)).reported, 1);
  await page.evaluate(() => { window.entryReady = true; window.renderFixture(); });
  assert.equal((await run(page)).reported, 1);
  const s = await state(page);
  assert.deepEqual(s.opens, [secondOrder, firstOrder]);
  assert.equal(s.batch.records[0].entryDiagnostics.waits.length, 1);
});
for (const conflict of [true, false]) {
  test(`历史待核验共享兼容入口识别：${conflict ? '可见入口否决确认' : '入口消失可只读恢复'}`, 'changed-attribute', async page => {
    await page.evaluate(conflict => {
      const rec = window.sim.records[0];
      rec.acceptedText = '已举报，待审核';
      rec.reported = !conflict;
      const reportText = window.PDDEvaluationHelper.readTemplates().reportText;
      const entry = { id: 'synthetic-entry-history', key: JSON.stringify([rec.order, rec.goodsId, rec.time]),
        shop: '', order: rec.order, goodsId: rec.goodsId, time: rec.time, star: rec.star,
        content: rec.content, day: '2026-10-19', status: 'submitted_unverified', reportText,
        reason: '同行恶意差评', evidence: 'TIMEOUT', at: new Date().toISOString(), history: [] };
      localStorage.setItem('pdd-evaluation-helper:reports:v1', JSON.stringify({ schema: 1, attempts: [entry] }));
      window.renderFixture();
    }, conflict);
    const result = await run(page);
    assert.equal(result.reported, 1, result.message);
    const s = await state(page);
    assert.deepEqual(s.opens, [secondOrder]);
    assert.equal(s.journal.attempts[0].status, conflict ? 'submitted_unverified' : 'confirmed');
    assert.equal(s.stats.confirmed, conflict ? 1 : 2);
    assert.equal(s.batch.summary.skippedPending, conflict ? 1 : 0);
  });
}
test('弹框准备重试共享剩余入口预算，不重新获得完整等待时间', 'changed-attribute', async page => {
  await page.evaluate(() => {
    document.querySelector('#results').addEventListener('click', event => {
      if (event.target.dataset.order !== '880000-000000002') return;
      event.preventDefault(); event.stopImmediatePropagation();
      window.entryScenario = 'missing';
      window.renderFixture();
    }, true);
  });
  const result = await run(page);
  assert.equal(result.reported, 1, result.message);
  const s = await state(page);
  const d = s.batch.records[0].entryDiagnostics;
  assert.equal(d.entryClicks, 1);
  assert.equal(d.submissionClicked, false);
  assert.equal(d.waits.length, 2);
  assert.ok(d.waits[1].budgetMs < d.waits[0].budgetMs);
  assert.ok(d.waits.reduce((total, value) => total + value.elapsedMs, 0) < (production ? 22000 : 1800));
  assert.deepEqual(s.opens, [secondOrder]);
});
test('无条件举报在1星入口不可用时继续到2星完成目标', 'later-star', async page => {
  const result = await run(page, 1, true);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.reported, 1);
  assert.deepEqual((await state(page)).queries.map(value => value.star), [1, 2]);
});
for (const [scenario, code] of [['cancel', 'CANCELLED'], ['identity-change', 'REPORT_RECORD_CHANGED'],
  ['duplicate-identity', 'DUPLICATE_RECORD'], ['filter-change', 'FILTER_CHANGED'], ['foreign-modal', 'EXISTING_MODAL']]) {
  test(`${scenario}：等待期间保护仍有效，零点击零提交`, scenario, async page => {
    const result = await run(page);
    assert.equal(result.code, code, result.message);
    const s = await state(page);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.opens.length, 0);
    assert.equal(s.journal.attempts.length, 0);
  });
}
test('入口等待急停后可开新批次，不遗留旧等待或重复点击', 'cancel', async page => {
  assert.equal((await run(page)).code, 'CANCELLED');
  const result = await run(page);
  assert.equal(result.reported, 1, result.message);
  const s = await state(page);
  assert.deepEqual(s.opens, [firstOrder]);
  assert.equal(s.submissions.length, 1);
});
test('自动策略入口等待预算20秒，超时后继续且不乘以弹框尝试数', 'standard-deadline', async page => {
  await page.evaluate(() => localStorage.setItem('pdd-evaluation-helper:internal-timing:v1',
    JSON.stringify({ schema: 1, profile: 'standard' })));
  const result = await run(page);
  assert.equal(result.reported, 1, result.message);
  const s = await state(page);
  const d = s.batch.records[0].entryDiagnostics;
  const budget = production ? 20000 : 1300;
  assert.ok(d.waits[0].elapsedMs >= budget - 100 && d.waits[0].elapsedMs < budget + 1800);
  assert.equal(s.batch.timing.profile, 'automatic');
  assert.equal(d.waits.length, 1);
});

async function main() {
  fs.mkdirSync(path.join(__dirname, '..', '.local'), { recursive: true });
  const selected = process.env.PDD_TEST_CASE ? cases.filter(item =>
    item.name.includes(process.env.PDD_TEST_CASE)) : cases;
  assert.ok(selected.length);
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failures = 0;
  try {
    for (const item of selected) {
      const context = await browser.newContext({ viewport: { width: 1180, height: 1000 } });
      await context.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture }) : route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto('https://mms.pinduoduo.com/goods/evaluation/index?mode=normal');
        await setup(page, item.scenario);
        await page.addScriptTag({ content: source });
        await item.fn(page);
        assert.deepEqual(errors, []);
        console.log(`PASS ${item.name}`);
      } catch (error) {
        failures++;
        console.error(`FAIL ${item.name}\n${error.stack}`);
        fs.writeFileSync(path.join(__dirname, '..', '.local', 'entry-last-failure.json'),
          JSON.stringify({ name: item.name, state: await state(page).catch(() => null) }, null, 2));
      }
      finally { await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(`REPORT ENTRY RESULT ${selected.length - failures}/${selected.length} passed${production ? ' (production timing)' : ''}`);
  process.exitCode = failures ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
