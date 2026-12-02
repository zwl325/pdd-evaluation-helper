'use strict';

// 全部为合成评价；仅合成列表请求获准返回JSON，其他外部资源被阻断。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const original = fs.readFileSync(path.join(root, 'pdd-evaluation-filter.user.js'), 'utf8');
const source = process.env.PDD_PRODUCTION_TIMERS ? original : original
  .replace(/pollMs: \d+,/, 'pollMs: 50,')
  .replace(/actionTimeoutMs: \d+,/, 'actionTimeoutMs: 1400,')
  .replace(/resultTimeoutMs: \d+,/, 'resultTimeoutMs: 1700,')
  .replace(/submissionTimeoutMs: \d+,/, 'submissionTimeoutMs: 1000,')
  .replace(/retryDelayMs: \d+,/, 'retryDelayMs: 150,')
  .replace('resultStableMs: 800,', 'resultStableMs: 120,');
const cases = [];
const test = (name, mode, fn) => cases.push({ name, mode, fn });
const invoke = (page, mode, n = 1) => page.evaluate(({ mode, n }) =>
  window.PDDEvaluationHelper[mode === 'report' ? 'startReportBatch' : 'startBatch']({ n })
    .catch(error => ({ code: error.code, message: error.message, details: error.details })), { mode, n });
const read = (page, mode) => page.evaluate(mode => ({
  batch: window.PDDEvaluationHelper[mode === 'report' ? 'readReportBatch' : 'readBatch'](),
  submissions: window.sim.submissions, queries: Array.isArray(window.sim.queries)
    ? window.sim.queries.length : window.sim.queries, responses: window.syntheticResponses,
  restored: window.fetch === window.savedFetch && XMLHttpRequest.prototype.open === window.savedOpen &&
    XMLHttpRequest.prototype.send === window.savedSend,
}), mode);

async function identicalQuery(page, mode, scenario = 'fetch') {
  await page.evaluate(({ mode, scenario }) => {
    const s = window.sim;
    window.savedFetch = window.fetch;
    window.savedOpen = XMLHttpRequest.prototype.open;
    window.savedSend = XMLHttpRequest.prototype.send;
    window.syntheticResponses = 0;
    window.syntheticEndpoint = '/synthetic/evaluation/list';
    if (scenario === 'renamed-endpoint') window.syntheticEndpoint = '/synthetic/q/47';
    if (scenario === 'unrelated') window.syntheticEndpoint = '/synthetic/messages/list';
    if (scenario === 'write') window.syntheticEndpoint = '/synthetic/evaluation/reply/list';
    if (scenario === 'wrong-star' && mode === 'report') {
      s.filterStar = 2;
      window.renderFixture();
    }
    document.querySelector('#query').addEventListener('click', event => {
      event.preventDefault(); event.stopImmediatePropagation();
      if (mode === 'report') s.queries.push({ star: s.filterStar, selected: [] });
      else s.queries++;
      if (scenario === 'noop') return;
      const items = [...document.querySelectorAll('[data-testid="beast-core-table-middle-tbody"]')].map(group => ({
        order_sn: /订单编号[：:]\s*([\d-]+)/.exec(group.innerText)[1],
        goods_id: /ID[：:]\s*(\d+)/i.exec(group.querySelector('.goods-id').innerText)[1],
      }));
      const payload = { success: scenario !== 'business-error', result: { list: items } };
      if (scenario === 'success-string') payload.success = 'false';
      if (scenario === 'ambiguous-list') payload.result.items = [];
      if (scenario === 'alias') {
        payload.result.reviewInfoList = payload.result.list;
        delete payload.result.list;
      }
      if (scenario === 'wrong-record') payload.result.list[0].order_sn = 'synthetic-other-order';
      if (scenario === 'wrong-page') payload.result.page_no = 2;
      if (scenario === 'oversized') payload.padding = 'x'.repeat(8 * 1024 * 1024 + 1024);
      if (scenario === 'large-list-prefix') {
        payload.result.list.push(...Array.from({ length: 600 }, (_, index) => ({
          order_sn: `synthetic-large-${index}`, goods_id: String(800000000 + index),
        })));
      }
      if (scenario === 'wrong-goods') document.querySelectorAll('.goods-id')
        .forEach(element => { element.textContent = 'ID: 111111111'; });
      if (scenario === 'unrelated') payload.result.list = [
        { order_sn: 'synthetic-unrelated-order', goods_id: '999999999' }];
      if (scenario === 'delayed-filter-change') setTimeout(() => {
        document.querySelector('#order-input').value = 'synthetic-user-change';
      }, 70);
      const endpoint = window.syntheticEndpoint;
      const body = JSON.stringify(payload);
      const completed = () => { window.syntheticResponses++; };
      if (scenario === 'xhr' || scenario === 'xhr-json') {
        const request = new XMLHttpRequest();
        request.open('POST', endpoint);
        if (scenario === 'xhr-json') request.responseType = 'json';
        request.addEventListener('load', completed);
        request.send(body);
      } else {
        const transport = scenario === 'cached-fetch' ? window.preInjectionFetch : fetch;
        void transport(endpoint, { method: 'POST', body }).then(completed).catch(() => {});
      }
    }, true);
  }, { mode, scenario });
}

async function decorateTransport(page, transport) {
  await page.evaluate(transport => {
    const decorate = (object, key) => {
      const previous = object[key];
      object[key] = function (...args) { return Reflect.apply(previous, this, args); };
    };
    if (transport === 'fetch') decorate(window, 'fetch');
    if (transport === 'xhr-open' || transport === 'xhr-both') decorate(XMLHttpRequest.prototype, 'open');
    if (transport === 'xhr-send' || transport === 'xhr-both') decorate(XMLHttpRequest.prototype, 'send');
  }, transport);
}
function observeQueryRequests(page) {
  const requests = [];
  page.on('request', request => {
    if (request.url().includes('/synthetic/evaluation/list')) requests.push(request);
  });
  return requests;
}

for (const mode of ['report', 'reply']) {
  for (const transport of ['fetch', 'xhr-open', 'xhr-send', 'xhr-both']) {
    test(`${mode}页面再次包装${transport}后查询只发一次、观察一次并完成提交`, mode, async page => {
      const requests = observeQueryRequests(page);
      await decorateTransport(page, transport);
      await identicalQuery(page, mode, transport === 'fetch' ? 'fetch' : 'xhr');
      const result = await invoke(page, mode);
      assert.equal(result.ok, true, JSON.stringify(result));
      const state = await read(page, mode);
      assert.equal(requests.length, 1, '真实合成列表请求只有一次');
      assert.equal(state.queries, 1);
      assert.equal(state.submissions.length, 1);
      assert.equal(state.batch.queries[0].responses.length, 1);
      assert.equal(state.batch.queries[0].responses[0].state, 'list_response');
      assert.equal(state.batch.queries[0].evidence, 'matching_query_response');
    });
  }
  test(`${mode}连续批次再次包装fetch，旧观察层不递归也不重复提交`, mode, async page => {
    const requests = observeQueryRequests(page);
    await page.evaluate(mode => {
      // 两批都在同一星级/页面取得不同合格记录，避免把本用例变成跨星级查询夹具测试。
      window.sim.records.slice(0, 2).forEach(record => {
        record.content = mode === 'report' ? '该用户未填写文字评价' : '该用户觉得商品很好';
      });
      window.renderFixture();
    }, mode);
    await identicalQuery(page, mode);
    for (let batch = 0; batch < 2; batch++) {
      await decorateTransport(page, 'fetch');
      const result = await invoke(page, mode);
      assert.equal(result.ok, true, JSON.stringify(result));
      const state = await read(page, mode);
      assert.equal(state.batch.queries[0].responses.length, 1);
      assert.equal(state.batch.queries[0].evidence, 'matching_query_response');
      assert.equal(state.submissions.length, batch + 1);
      assert.equal(requests.length, batch + 1);
    }
    const submitted = await page.evaluate(() => window.sim.submissions.map(item => item.order));
    assert.equal(new Set(submitted).size, 2, '两个批次提交不同评价');
  });
  for (const transport of ['fetch', 'xhr', 'xhr-json', 'alias', 'renamed-endpoint', 'large-list-prefix',
    'ambiguous-list']) {
    test(`${mode}相同结果无重绘：${transport}响应核验后继续且单次提交`, mode, async page => {
      await identicalQuery(page, mode, transport);
      const result = await invoke(page, mode);
      assert.equal(result.ok, true, result.ok ? '' : JSON.stringify(result.details?.query || result));
      assert.equal(result[mode === 'report' ? 'reported' : 'replied'], 1);
      const s = await read(page, mode);
      assert.equal(s.queries, 1);
      assert.equal(s.submissions.length, 1);
      assert.equal(s.batch.queries[0].evidence, 'matching_query_response');
      assert.equal(s.batch.queries[0].checks.valid, true);
      assert.equal(s.restored, true);
    });
  }
  for (const scenario of ['noop', 'unrelated', 'write', 'business-error', 'success-string',
    'wrong-record', 'wrong-page', 'oversized']) {
    test(`${mode}拒绝${scenario}充当相同结果查询证据`, mode, async page => {
      await identicalQuery(page, mode, scenario);
      const result = await invoke(page, mode);
      assert.equal(result.code, 'TIMEOUT', result.message);
      const s = await read(page, mode);
      assert.equal(s.queries, 1);
      assert.equal(s.submissions.length, 0);
      assert.equal(s.batch.summary.checked, 0);
      assert.equal(s.batch.queries[0].state, 'failed');
      assert.equal(s.batch.error.details.query.clicks, 1);
      assert.equal(s.restored, true);
    });
  }
  test(`${mode}页面缓存注入前fetch时仍以资源完成和当前身份核验`, mode, async page => {
    await identicalQuery(page, mode, 'cached-fetch');
    const result = await invoke(page, mode);
    assert.equal(result.ok, true, result.message);
    const s = await read(page, mode);
    assert.equal(s.queries, 1);
    assert.equal(s.submissions.length, 1);
    assert.equal(s.batch.queries[0].evidence, 'resource_completed_current_page');
    assert.equal(s.batch.queries[0].resources.length, 1);
  });
  test(`${mode}查询响应晚于首次等待时只补等待不重复发请求`, mode, async page => {
    await page.evaluate(() => { window.syntheticResponseDelay = 900; });
    await identicalQuery(page, mode);
    assert.equal((await invoke(page, mode)).ok, true);
    assert.equal((await read(page, mode)).queries, 1);
  });
  test(`${mode}查询等待中急停后保持旁观可用且可重新启动`, mode, async page => {
    await identicalQuery(page, mode, 'noop');
    const pending = invoke(page, mode);
    await page.waitForFunction(mode => window.PDDEvaluationHelper[
      mode === 'report' ? 'readReportBatch' : 'readBatch']()?.progress?.code === 'query_wait', mode);
    await page.evaluate(() => window.PDDEvaluationHelper.cancel());
    assert.equal((await pending).code, 'CANCELLED');
    assert.equal((await read(page, mode)).restored, true);
  });
}
test('举报列表虽然响应但星级不符，零检查零提交', 'report', async page => {
  await identicalQuery(page, 'report', 'wrong-star');
  assert.equal((await invoke(page, 'report')).code, 'TIMEOUT');
  assert.equal((await read(page, 'report')).submissions.length, 0);
});
test('查询响应期间用户改变条件，保护结束且恢复旁观函数', 'report', async page => {
  await page.evaluate(() => { window.syntheticResponseDelay = 200; });
  await identicalQuery(page, 'report', 'delayed-filter-change');
  assert.equal((await invoke(page, 'report')).code, 'FILTER_CHANGED');
  const s = await read(page, 'report');
  assert.equal(s.submissions.length, 0);
  assert.equal(s.restored, true);
});
test('1星相同结果全部已举报，继续2星和3星达到新成功目标', 'report', async page => {
  await page.evaluate(() => {
    const s = window.sim;
    s.keepReported = true;
    s.records.filter(rec => rec.star === 1).forEach(rec => {
      rec.reported = true; rec.acceptedText = '已举报，待审核';
    });
    window.renderFixture();
    document.querySelector('#query').addEventListener('click', event => {
      if (!document.querySelector('.evaluation_search_btn_checked')?.innerText.includes('1星')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      s.queries.push({ star: 1 });
      const list = s.records.filter(rec => rec.star === 1).slice(0, s.pageSize)
        .map(rec => ({ order_sn: rec.order, goods_id: rec.goodsId }));
      void fetch('/synthetic/evaluation/list', { method: 'POST', body: JSON.stringify({ success: true, result: { list } }) });
    }, true);
  });
  const result = await invoke(page, 'report', 3);
  assert.equal(result.reported, 3, result.message);
  const s = await read(page, 'report');
  assert.deepEqual(s.batch.starResults.map(value => value.star), [1, 2, 3]);
  assert.equal(s.batch.starResults[0].state, 'exhausted');
  assert.equal(s.batch.starResults[0].reported, 0);
  assert.deepEqual(s.submissions.map(value => value.star), [2, 2, 3]);
});
for (const status of ['已举报，待审核', '举报成功，不计入店铺考核', '举报失败，经平台审核不符合举报要求']) {
  test(`全星级均为${status}，有目标仍正常显示当前状态全部完成`, 'report', async page => {
    await page.evaluate(status => {
      window.sim.keepReported = true;
      window.sim.records.forEach(rec => { rec.reported = true; rec.acceptedText = status; });
      window.renderFixture();
    }, status);
    const result = await invoke(page, 'report', 5);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.reported, 0);
    const s = await read(page, 'report');
    assert.equal(s.submissions.length, 0);
    assert.deepEqual(s.batch.starResults.map(value => value.star), [1, 2, 3]);
    assert.equal(s.batch.stopReason, 'stars_exhausted');
    assert.match(await page.locator('#pdd-evaluation-helper-panel').locator('#report-status').innerText(), /当前状态全部完成/);
  });
}
test('1星新增成功、2星全部已举报后进入3星补足成功目标', 'report', async page => {
  await page.evaluate(() => {
    window.sim.keepReported = true;
    window.sim.records.filter(rec => rec.star === 2).forEach(rec => {
      rec.reported = true; rec.acceptedText = '举报成功，不计入店铺考核';
    });
    window.renderFixture();
  });
  const result = await invoke(page, 'report', 2);
  assert.equal(result.reported, 2, result.message);
  const s = await read(page, 'report');
  assert.deepEqual(s.submissions.map(value => value.star), [1, 3]);
  assert.deepEqual(s.batch.starResults.map(value => [value.star, value.reported]), [[1, 1], [2, 0], [3, 1]]);
});
test('新提交收到明确审核拒绝不计成功、不再发送且不占待核验', 'report', async page => {
  await page.evaluate(() => {
    window.sim.keepReported = true;
    window.sim.acceptanceScenario = 'header';
    const original = window.renderFixture;
    window.renderFixture = () => {
      window.sim.records.filter(rec => rec.reported).forEach(rec => {
        rec.acceptedText = '举报失败，经平台审核不符合举报要求';
      });
      original();
    };
  });
  const result = await invoke(page, 'report', 5);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.reported, 0);
  const data = await page.evaluate(() => ({
    journal: window.PDDEvaluationHelper.readReportJournal(),
    stats: window.PDDEvaluationHelper.readReportStats(),
  }));
  assert.equal(data.journal.attempts.length, 5);
  assert.ok(data.journal.attempts.every(entry => entry.outcome === 'rejected' &&
    entry.status === 'submitted_unverified' && entry.evidence === 'record_report_rejected'));
  assert.deepEqual(data.stats, { confirmed: 0, uncertain: 0 });
  assert.equal((await invoke(page, 'report', 5)).reported, 0);
  assert.equal((await read(page, 'report')).submissions.length, 5);
});
test('历史未知已明确审核拒绝可核验并继续其他星级', 'report', async page => {
  await page.evaluate(() => {
    const rec = window.sim.records[1];
    rec.reported = true; rec.acceptedText = '举报失败，经平台审核不符合举报要求';
    window.sim.keepReported = true;
    const h = window.PDDEvaluationHelper;
    localStorage.setItem('pdd-evaluation-helper:reports:v1', JSON.stringify({ schema: 1, attempts: [{
      ...rec, key: JSON.stringify([rec.order, rec.goodsId, rec.time]), id: 'synthetic-rejected-history',
      day: '2026-10-15', status: 'submitted_unverified', reason: '同行恶意差评',
      reportText: h.readTemplates().reportText, history: [],
    }] }));
    window.renderFixture();
  });
  const result = await invoke(page, 'report', 1);
  assert.equal(result.reported, 1, result.message);
  const s = await read(page, 'report');
  assert.equal(s.submissions[0].star, 2);
  assert.equal(s.batch.summary.skippedPending, 0);
  assert.equal(await page.evaluate(() => window.PDDEvaluationHelper.readReportStats().uncertain), 0);
});
test('回复空结果可由空列表响应确认，有限检查数仍显示全部完成', 'reply', async page => {
  await page.evaluate(() => { window.sim.records = []; window.renderFixture(); });
  await identicalQuery(page, 'reply');
  const result = await invoke(page, 'reply', 5);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.checked, 0);
  assert.match(await page.locator('#pdd-evaluation-helper-panel').locator('#status').innerText(), /当前状态全部完成/);
});
test('回复已有商家回复时跳过，不重复发送并正常完成', 'reply', async page => {
  await page.evaluate(() => {
    window.sim.records.forEach(rec => { rec.replyText = '已有商家回复'; });
    window.renderFixture();
  });
  const result = await invoke(page, 'reply', 20);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.replied, 0);
  assert.equal((await read(page, 'reply')).submissions.length, 0);
  assert.match(await page.locator('#pdd-evaluation-helper-panel').locator('#status').innerText(), /当前状态全部完成/);
});

async function main() {
  const selected = process.env.PDD_TEST_CASE ? cases.filter(item => item.name.includes(process.env.PDD_TEST_CASE)) : cases;
  assert.ok(selected.length);
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failures = 0;
  try {
    for (const item of selected) {
      let fixture = fs.readFileSync(path.join(__dirname, `${item.mode === 'report' ? 'report' : 'batch'}-fixture.html`), 'utf8');
      if (item.mode === 'reply') fixture = fixture.replace('</script>', `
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
        window.renderFixture();</script>`);
      const context = await browser.newContext({ viewport: { width: 1180, height: 1000 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', async route => {
        const request = route.request();
        if (request.isNavigationRequest()) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture });
        if (/\/synthetic\//.test(request.url())) {
          const delay = await page.evaluate(() => window.syntheticResponseDelay || 25).catch(() => 25);
          await new Promise(resolve => setTimeout(resolve, delay));
          return route.fulfill({ status: 200, contentType: 'application/json', body: request.postData() || '{}' }).catch(() => {});
        }
        return route.abort();
      });
      try {
        await page.goto('https://mms.pinduoduo.com/goods/evaluation/index');
        await page.evaluate(() => { window.preInjectionFetch = window.fetch; });
        await page.addScriptTag({ content: source });
        await item.fn(page);
        assert.deepEqual(errors, []);
        console.log(`PASS ${item.name}`);
      } catch (error) { failures++; console.error(`FAIL ${item.name}\n${error.stack}`); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(`QUERY RESPONSE RESULT ${selected.length - failures}/${selected.length} passed`);
  process.exitCode = failures ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
