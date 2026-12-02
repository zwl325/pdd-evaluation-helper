'use strict';

// 合成页面与全网络拦截；不访问真实店铺、台账或举报接口。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');
const original = fs.readFileSync(path.join(__dirname, '..', 'pdd-evaluation-filter.user.js'), 'utf8');
const version = original.match(/^\/\/ @version\s+(.+)$/m)[1].trim();
const source = process.env.PDD_PRODUCTION_TIMERS ? original : original
  .replace(/pollMs: \d+,/, 'pollMs: 100,')
  .replace(/actionTimeoutMs: \d+,/, 'actionTimeoutMs: 1200,')
  .replace(/resultTimeoutMs: \d+,/, 'resultTimeoutMs: 1600,')
  .replace(/submissionTimeoutMs: \d+,/, 'submissionTimeoutMs: 1000,')
  .replace('resultStableMs: 800,', 'resultStableMs: 120,');
const cases = [];
const test = (name, mode, fn) => cases.push({ name, mode, fn });
const run = (page, report = true, n = 1) => page.evaluate(({ report, n }) =>
  window.PDDEvaluationHelper[report ? 'startReportBatch' : 'startBatch']({ n })
    .catch(error => ({ code: error.code, message: error.message })), { report, n });
const read = page => page.evaluate(() => ({
  batch: window.PDDEvaluationHelper.readReportBatch(),
  reply: window.PDDEvaluationHelper.readBatch(),
  queries: Array.isArray(window.sim.queries) ? window.sim.queries.length : window.sim.queries,
  submissions: window.sim.submissions.length,
}));
const removeTable = page => page.evaluate(() =>
  document.querySelector('[data-testid="beast-core-table"]').remove());

for (const mode of ['report', 'reply']) {
  test(`${mode}首次查询前没有结果表也能完成，查询及提交各一次`, mode, async page => {
    await removeTable(page);
    const result = await run(page, mode === 'report');
    assert.equal(result.ok, true, result.message);
    const s = await read(page);
    assert.deepEqual([s.queries, s.submissions], [1, 1]);
    const b = mode === 'report' ? s.batch : s.reply;
    assert.equal(b.progress.code, 'completed');
    assert.equal(b.build.channel, 'public');
    assert.ok(b.queryClickedAt);
  });
}
test('只有1星就绪时先完成1星，不等待后续3星', 'report', async page => {
  await page.evaluate(() => [...document.querySelectorAll('.evaluation_search_btn')]
    .find(el => el.innerText === '3星').remove());
  const result = await run(page);
  assert.equal(result.reported, 1, result.message);
  const s = await read(page);
  assert.equal(s.queries, 1);
  assert.equal(s.batch.selectedStar, 1);
});
test('商品输入框延迟启用时等待可编辑后再清空，查询及提交各一次', 'report', async page => {
  await page.evaluate(() => {
    const input = document.querySelector('#goodsId input');
    input.disabled = true;
    setTimeout(() => { input.disabled = false; }, 600);
  });
  const result = await run(page);
  assert.equal(result.reported, 1, result.message);
  assert.deepEqual([(await read(page)).queries, (await read(page)).submissions], [1, 1]);
});
test('后续2星延迟出现时先完成1星，再按需等待2星达标', 'report', async page => {
  await page.evaluate(() => {
    window.syntheticSecondStar = [...document.querySelectorAll('.evaluation_search_btn')]
      .find(el => el.innerText === '2星');
    window.syntheticSecondStar.remove();
  });
  const pending = run(page, true, 2);
  await page.waitForFunction(() => {
    const b = window.PDDEvaluationHelper.readReportBatch();
    return b?.star === 2 && b?.progress?.code === 'select_star';
  });
  assert.equal((await read(page)).submissions, 1);
  await page.evaluate(() => document.querySelector('#filters').append(window.syntheticSecondStar));
  const result = await pending;
  assert.equal(result.reported, 2, result.message);
  assert.deepEqual([(await read(page)).queries, (await read(page)).submissions], [2, 2]);
});
test('查询控件分阶段挂载有进展时延长等待，随后完成且不重点击', 'report', async page => {
  await page.evaluate(production => {
    const query = document.querySelector('#query');
    query.disabled = true;
    const input = document.querySelector('#goodsId');
    const parent = input.parentElement;
    input.remove();
    setTimeout(() => parent.prepend(input), production ? 10000 : 950);
    setTimeout(() => { query.disabled = false; }, production ? 16500 : 1900);
  }, Boolean(process.env.PDD_PRODUCTION_TIMERS));
  const result = await run(page);
  assert.equal(result.reported, 1, result.message);
  const s = await read(page);
  assert.deepEqual([s.queries, s.submissions], [1, 1]);
});
test('查询晚到但加载有进展时完成，单次查询不重试', 'report', async page => {
  await page.evaluate(production => {
    const original = window.renderFixture;
    document.querySelector('#query').addEventListener('click', () => {
      document.querySelector('[data-testid="beast-core-table"]').remove();
      setTimeout(() => {
        original();
        document.querySelector('[data-testid="beast-core-table"]').setAttribute('aria-busy', 'true');
      }, production ? 12000 : 700);
    }, { once: true });
    window.sim.delay = production ? 18000 : 1200;
  }, Boolean(process.env.PDD_PRODUCTION_TIMERS));
  const result = await run(page);
  assert.equal(result.reported, 1, result.message);
  assert.equal((await read(page)).queries, 1);
});
test('等待中导出保存实际1星、查询点击时间、步骤、耗时及运行状态', 'report', async page => {
  await page.evaluate(() => { window.sim.delay = 700; });
  const pending = run(page);
  await page.waitForFunction(() => window.PDDEvaluationHelper.readReportBatch()?.progress?.code === 'query_wait');
  const exported = await page.evaluate(async () => {
    let blob;
    URL.createObjectURL = value => { blob = value; return 'blob:synthetic-audit'; };
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) return;
      return originalClick.call(this);
    };
    await window.PDDEvaluationHelper.exportReportLedger();
    return JSON.parse(await blob.text());
  });
  assert.equal(exported.runtime.busy, true);
  assert.equal(exported.build.channel, 'public');
  assert.equal(exported.build.version, version);
  assert.equal(exported.batch.progress.code, 'query_wait');
  assert.equal(exported.batch.selectedStar, 1);
  assert.ok(exported.batch.filters);
  assert.ok(exported.batch.queryClickedAt);
  assert.ok(exported.batch.events.some(event => event.code === 'select_star'));
  const result = await pending;
  assert.equal(result.reported, 1, result.message);
});
test('无进展的页面缺控件有界超时并保存缺失项，零查询零提交', 'report', async page => {
  await page.evaluate(() => document.querySelector('#goodsId').remove());
  const result = await run(page);
  assert.equal(result.code, 'TIMEOUT');
  const s = await read(page);
  assert.deepEqual([s.queries, s.submissions], [0, 0]);
  assert.equal(s.batch.interruptedStep.code, 'prepare');
  assert.equal(s.batch.error.details.wait.observed.goodsCount, 0);
  const panel = await page.evaluate(() => document.querySelector('#pdd-evaluation-helper-panel')
    .shadowRoot.querySelector('#report-inspection').textContent);
  assert.match(panel, /尚未核验选中星级/);
});
test('无关全局DOM持续变动不延长页面准备等待', 'report', async page => {
  await page.evaluate(() => {
    document.querySelector('#goodsId').remove();
    const node = document.createElement('div');
    document.body.append(node);
    setInterval(() => { node.textContent = String(performance.now()); }, 20);
  });
  const result = await run(page);
  assert.equal(result.code, 'TIMEOUT');
  const s = await read(page);
  assert.equal(s.batch.error.details.wait.extended, false);
  assert.deepEqual([s.queries, s.submissions], [0, 0]);
});
test('相关加载状态持续变化也不突破两倍硬上限', 'report', async page => {
  await page.evaluate(() => {
    document.querySelector('#goodsId').remove();
    const query = document.querySelector('#query');
    setInterval(() => { query.disabled = !query.disabled; }, 400);
  });
  const result = await run(page);
  assert.equal(result.code, 'TIMEOUT');
  const wait = (await read(page)).batch.error.details.wait;
  assert.equal(wait.extended, true);
  assert.ok(wait.elapsedMs >= wait.maxTimeoutMs - 100);
  assert.ok(wait.elapsedMs < wait.maxTimeoutMs + 1500);
});
test('准备期间急停立即结束，未查询未提交且释放运行状态', 'report', async page => {
  await page.evaluate(() => document.querySelector('#query').remove());
  const pending = run(page);
  await page.waitForFunction(() => window.PDDEvaluationHelper.readReportBatch()?.progress?.code === 'prepare');
  await page.evaluate(() => window.PDDEvaluationHelper.cancel());
  assert.equal((await pending).code, 'CANCELLED');
  assert.deepEqual([(await read(page)).queries, (await read(page)).submissions], [0, 0]);
  assert.equal(await page.evaluate(() => window.PDDEvaluationHelper.readTiming().profile), 'automatic');
});
test('旧标准等待配置不会影响自动策略；公开版本明确显示', 'report', async page => {
  await page.evaluate(() => localStorage.setItem('pdd-evaluation-helper:internal-timing:v1',
    JSON.stringify({ schema: 1, profile: 'standard' })));
  await page.reload();
  await page.addScriptTag({ content: source });
  assert.equal(await page.evaluate(() => window.PDDEvaluationHelper.readTiming().profile), 'automatic');
  assert.equal(await page.evaluate(() => window.PDDEvaluationHelper.saveTiming), undefined);
  const label = await page.evaluate(() => document.querySelector('#pdd-evaluation-helper-panel')
    .shadowRoot.querySelector('.version').textContent);
  assert.equal(label, `${version} · 公开版`);
});
test('缺少构建信息的旧批次快照仍显示曾处理的星级', 'report', async page => {
  await page.evaluate(() => {
    sessionStorage.setItem('pdd-evaluation-helper:last-report-batch:v1', JSON.stringify({
      phase: 'completed', star: 2, target: 1, records: [{ status: 'confirmed' }],
      summary: { reported: 1, checked: 1, skipped: 0 },
    }));
  });
  await page.waitForFunction(() => document.querySelector('#pdd-evaluation-helper-panel')
    .shadowRoot.querySelector('#report-inspection').textContent.includes('当前2星'));
});
test('展开、收起、最小化及恢复均没有等待策略UI', 'report', async page => {
  const count = () => page.evaluate(() => document.querySelector('#pdd-evaluation-helper-panel')
    .shadowRoot.querySelectorAll('#timing-settings, #timing-profile').length);
  assert.equal(await count(), 0);
  await page.evaluate(() => document.querySelector('#pdd-evaluation-helper-panel').shadowRoot.querySelector('#collapse').click());
  assert.equal(await count(), 0);
  await page.evaluate(() => document.querySelector('#pdd-evaluation-helper-panel').shadowRoot.querySelector('#minimize').click());
  assert.equal(await count(), 0);
  await page.evaluate(() => document.querySelector('#pdd-evaluation-helper-panel').shadowRoot.querySelector('#restore').click());
  assert.equal(await count(), 0);
});
test('等待查询期间实际筛选改变仍阻止提交，不自动重复查询', 'report', async page => {
  await page.evaluate(() => {
    window.sim.delay = 700;
    document.querySelector('#query').addEventListener('click', () => {
      setTimeout(() => { document.querySelector('#order-input').value = 'synthetic-changed'; }, 150);
    });
  });
  const result = await run(page);
  assert.equal(result.code, 'FILTER_CHANGED');
  assert.deepEqual([(await read(page)).queries, (await read(page)).submissions], [1, 0]);
});

async function main() {
  const selected = process.env.PDD_TEST_CASE ? cases.filter(item => item.name.includes(process.env.PDD_TEST_CASE)) : cases;
  assert.ok(selected.length);
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failures = 0;
  try {
    for (const item of selected) {
      let fixture = fs.readFileSync(path.join(__dirname, item.mode === 'reply' ? 'batch-fixture.html' : 'report-fixture.html'), 'utf8')
        .replace("table.setAttribute('aria-busy', 'true');", "if (table) table.setAttribute('aria-busy', 'true');");
      if (item.mode === 'reply') fixture = fixture.replace('</script>', 'window.renderFixture = render;</script>');
      const context = await browser.newContext({ viewport: { width: 1180, height: 900 } });
      await context.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture }) : route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto('https://mms.pinduoduo.com/goods/evaluation/index?mode=normal');
        await page.addScriptTag({ content: source });
        await item.fn(page, context);
        assert.deepEqual(errors, []);
        console.log(`PASS ${item.name}`);
      } catch (error) { failures++; console.error(`FAIL ${item.name}\n${error.stack}`); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(`SLOW STARTUP RESULT ${selected.length - failures}/${selected.length} passed`);
  process.exitCode = failures ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
