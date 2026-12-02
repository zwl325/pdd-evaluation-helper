'use strict';

// 合成订单、独立浏览器、全网络拦截；不访问真实店铺或执行真实提交。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const original = fs.readFileSync(path.join(root, 'pdd-evaluation-filter.user.js'), 'utf8');
const source = process.env.PDD_PRODUCTION_TIMERS ? original : original
  .replace(/pollMs: \d+,/, 'pollMs: 50,')
  .replace(/actionTimeoutMs: \d+,/, 'actionTimeoutMs: 1400,')
  .replace(/resultTimeoutMs: \d+,/, 'resultTimeoutMs: 1600,')
  .replace(/submissionTimeoutMs: \d+,/, 'submissionTimeoutMs: 700,')
  .replace(/retryDelayMs: \d+,/, 'retryDelayMs: 250,')
  .replace('resultStableMs: 800,', 'resultStableMs: 120,');
const cases = [];
const test = (name, mode, fn, fixtureMode = 'normal') => cases.push({ name, mode, fn, fixtureMode });
const run = (page, mode, n = 1) => page.evaluate(({ mode, n }) =>
  window.PDDEvaluationHelper[mode === 'reply' ? 'startBatch' : 'startUnconditionalReportBatch']({ n })
    .catch(error => ({ code: error.code, message: error.message, details: error.details })), { mode, n });
const state = (page, mode) => page.evaluate(mode => {
  const h = window.PDDEvaluationHelper;
  return { batch: mode === 'reply' ? h.readBatch() : h.readReportBatch(),
    submissions: window.sim.submissions, opens: window.sim.opens,
    journal: mode === 'reply' ? h.readSubmissionJournal() : h.readReportJournal(),
    queries: window.sim.queries, clicks: window.testClicks || 0,
    cancels: window.testCancels || 0, modals: document.querySelectorAll('[data-testid="beast-core-modal-inner"]').length };
}, mode);
const eligiblePair = (page, mode) => page.evaluate(mode => {
  const first = window.sim.records[mode === 'reply' ? 0 : 1];
  window.sim.records = [first, { ...first, order: mode === 'reply' ? '990000-000000099' : '880000-000000099',
    time: '2026-10-20 10:00:01' }];
  window.renderFixture();
}, mode);

for (const mode of ['reply', 'report']) {
  test(`${mode}首次筛选点击无效，重新定位后第二次选中并完成`, mode, async page => {
    await page.evaluate(mode => {
      const label = mode === 'reply' ? '4星' : '1星';
      window.testClicks = 0;
      document.addEventListener('click', event => {
        if (!event.target.matches('.evaluation_search_btn') || event.target.innerText !== label) return;
        if (++window.testClicks === 1) { event.preventDefault(); event.stopImmediatePropagation(); }
      }, true);
    }, mode);
    const result = await run(page, mode);
    assert.equal(result.ok, true, result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 2);
    assert.equal(s.submissions.length, 1);
    assert.ok(s.batch.recoveries.some(event => event.state === 'retrying' && event.label.includes('设置')));
  });
  test(`${mode}筛选点击一直无效最多三次，零提交`, mode, async page => {
    await page.evaluate(mode => {
      const label = mode === 'reply' ? '4星' : '1星';
      window.testClicks = 0;
      document.addEventListener('click', event => {
        if (!event.target.matches('.evaluation_search_btn') || event.target.innerText !== label) return;
        window.testClicks++;
        event.preventDefault(); event.stopImmediatePropagation();
      }, true);
    }, mode);
    const result = await run(page, mode);
    assert.equal(result.code, 'TIMEOUT', result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 3);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.batch.lastRecovery.state, 'exhausted');
  });
  test(`${mode}首次查询无信号时只点击一次且不使用旧结果`, mode, async page => {
    await page.evaluate(() => {
      window.testClicks = 0;
      document.querySelector('#query').addEventListener('click', event => {
        window.testClicks++;
        event.preventDefault(); event.stopImmediatePropagation();
      }, true);
    });
    const result = await run(page, mode);
    assert.equal(result.code, 'TIMEOUT', result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 1);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.batch.error.details.reasonCode, 'QUERY_REQUEST_NOT_OBSERVED');
  });
  test(`${mode}查询无响应时保留单次请求诊断且不重复点击`, mode, async page => {
    await page.evaluate(() => {
      window.testClicks = 0;
      document.querySelector('#query').addEventListener('click', event => {
        window.testClicks++;
        event.preventDefault(); event.stopImmediatePropagation();
      }, true);
    });
    const result = await run(page, mode);
    assert.equal(result.code, 'TIMEOUT', result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 1);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.batch.error.details.query.clicks, 1);
    assert.equal(s.batch.error.details.query.transport.observed, false);
  });
  test(`${mode}首次查询前旧结果重绘不作为查询响应，零提交`, mode, async page => {
    await page.evaluate(mode => {
      window.testClicks = 0;
      document.querySelector('#query').addEventListener('click', event => {
        window.testClicks++;
        event.preventDefault(); event.stopImmediatePropagation();
      }, true);
      const watch = setInterval(() => {
        const helper = window.PDDEvaluationHelper;
        const batch = mode === 'reply' ? helper.readBatch() : helper.readReportBatch();
        if (batch?.progress?.code !== 'query_ready') return;
        clearInterval(watch);
        window.testRedrawnBeforeClick = window.testClicks === 0;
        window.renderFixture();
      }, 10);
    }, mode);
    const result = await run(page, mode);
    assert.equal(result.code, 'TIMEOUT', result.message);
    assert.equal(await page.evaluate(() => window.testRedrawnBeforeClick), true);
    const s = await state(page, mode);
    assert.equal(s.clicks, 1);
    assert.equal(s.submissions.length, 0);
  });
  test(`${mode}查询响应在本轮预算内晚到时只等待原请求`, mode, async page => {
    await page.evaluate(() => {
      window.testClicks = 0;
      document.querySelector('#query').addEventListener('click', event => {
        window.testClicks++;
        event.preventDefault(); event.stopImmediatePropagation();
        setTimeout(() => window.renderFixture(), 1000);
      }, true);
    });
    const result = await run(page, mode);
    assert.equal(result.ok, true, result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 1);
    assert.equal(s.submissions.length, 1);
  });
  test(`${mode}已观察加载中的查询只补等待，绝不反复点击`, mode, async page => {
    await page.evaluate(() => {
      window.testClicks = 0;
      document.querySelector('#query').addEventListener('click', event => {
        window.testClicks++;
        event.preventDefault(); event.stopImmediatePropagation();
        document.querySelector('[data-testid="beast-core-table"]').setAttribute('aria-busy', 'true');
      }, true);
    });
    const result = await run(page, mode);
    assert.equal(result.code, 'TIMEOUT', result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 1);
    assert.equal(s.submissions.length, 0);
  });
  test(`${mode}首次未打开弹框，第二次打开后提交一次`, mode, async page => {
    await page.evaluate(() => {
      window.testClicks = 0;
      document.querySelector('#results').addEventListener('click', event => {
        if (!event.target.getAttribute('data-order')) return;
        if (++window.testClicks === 1) { event.preventDefault(); event.stopImmediatePropagation(); }
      }, true);
    });
    const result = await run(page, mode);
    assert.equal(result.ok, true, result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 2);
    assert.equal(s.submissions.length, 1);
  });
  test(`${mode}首个弹框缺输入框，取消本次弹框再打开成功`, mode, async page => {
    await page.evaluate(() => {
      let first = true;
      document.addEventListener('click', event => {
        if (event.target.textContent === '取消') window.testCancels = (window.testCancels || 0) + 1;
        if (!event.target.getAttribute('data-order') || !first) return;
        first = false;
        setTimeout(() => document.querySelector('[data-testid="beast-core-modal-inner"] textarea')?.remove(), 0);
      }, true);
    });
    const result = await run(page, mode);
    assert.equal(result.ok, true, result.message);
    const s = await state(page, mode);
    assert.equal(s.cancels, 1);
    assert.equal(s.opens.length, 2);
    assert.equal(s.submissions.length, 1);
  });
  test(`${mode}第一条两次准备失败后跳过，下一条正常执行`, mode, async page => {
    await eligiblePair(page, mode);
    await page.evaluate(() => {
      const first = window.sim.records[0].order;
      document.querySelector('#results').addEventListener('click', event => {
        if (event.target.getAttribute('data-order') !== first) return;
        event.preventDefault(); event.stopImmediatePropagation();
        window.testClicks = (window.testClicks || 0) + 1;
      }, true);
    });
    const result = await run(page, mode, mode === 'reply' ? 2 : 1);
    assert.equal(result.ok, true, result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 2);
    assert.equal(s.submissions.length, 1);
    assert.equal(s.batch.records[0].status, 'skipped_pre_submit_failure');
    assert.equal(s.batch.records[0].error.details.recovery.maxAttempts, 2);
    assert.equal(s.batch.records[1].status, 'confirmed');
    assert.equal(s.batch.phase, 'completed');
  });
  test(`${mode}取消按钮失效时保留弹框，不重开或提交后续记录`, mode, async page => {
    await page.evaluate(() => {
      document.addEventListener('click', event => {
        if (event.target.textContent === '取消') {
          window.testCancels = (window.testCancels || 0) + 1;
          event.preventDefault(); event.stopImmediatePropagation();
        }
        if (event.target.getAttribute('data-order')) {
          setTimeout(() => document.querySelector('[data-testid="beast-core-modal-inner"] textarea')?.remove(), 0);
        }
      }, true);
    });
    const result = await run(page, mode);
    assert.equal(result.code, 'RECOVERY_CLOSE_FAILED', result.message);
    const s = await state(page, mode);
    assert.equal(s.cancels, 1);
    assert.equal(s.opens.length, 1);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.modals, 1);
  });
  test(`${mode}查询等待中急停，立即释放状态且不再点击`, mode, async page => {
    await page.evaluate(() => {
      window.testClicks = 0;
      document.querySelector('#query').addEventListener('click', event => {
        window.testClicks++;
        event.preventDefault(); event.stopImmediatePropagation();
      }, true);
    });
    const pending = run(page, mode);
    await page.waitForFunction(mode => {
      const h = window.PDDEvaluationHelper;
      return (mode === 'reply' ? h.readBatch() : h.readReportBatch())?.progress?.code === 'query_wait';
    }, mode);
    await page.evaluate(() => window.PDDEvaluationHelper.cancel());
    assert.equal((await pending).code, 'CANCELLED');
    const s = await state(page, mode);
    assert.equal(s.clicks, 1);
    assert.equal(s.submissions.length, 0);
    assert.equal(await page.locator('#pdd-evaluation-helper-panel')
      .locator(mode === 'reply' ? '#run-once' : '#report-run-once').isDisabled(), false);
  });
  test(`${mode}查询等待期间筛选被修改仍停止，零提交`, mode, async page => {
    await page.evaluate(() => {
      window.testClicks = 0;
      document.querySelector('#query').addEventListener('click', event => {
        window.testClicks++;
        event.preventDefault(); event.stopImmediatePropagation();
        setTimeout(() => { document.querySelector('#order-input').value = 'synthetic-changed'; }, 500);
      }, true);
    });
    const result = await run(page, mode);
    assert.equal(result.code, 'FILTER_CHANGED', result.message);
    const s = await state(page, mode);
    assert.equal(s.clicks, 1);
    assert.equal(s.submissions.length, 0);
  });
  test(`${mode}正文或弹框标题明确不符时不重试、不关闭、不提交`, mode, async page => {
    const result = await run(page, mode);
    assert.equal(result.code, mode === 'reply' ? 'UNEXPECTED_MODAL' : 'UNEXPECTED_REPORT_MODAL');
    const s = await state(page, mode);
    assert.equal(s.opens.length, 1);
    assert.equal(s.submissions.length, 0);
    assert.equal(s.modals, 1);
    assert.deepEqual(s.batch.recoveries, []);
  }, 'wrong-modal');
}
test('回复未知提交隔离后继续，检查N不为成功数量补位，再次运行跳过旧未知', 'reply', async page => {
  await eligiblePair(page, 'reply');
  await page.evaluate(() => {
    window.sim.records.push({ ...window.sim.records[1], order: '990000-000000098', time: '2026-10-20 10:00:02' });
    window.renderFixture();
  });
  const result = await run(page, 'reply', 2);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual([result.checked, result.replied, result.pending], [2, 0, 2]);
  const s = await state(page, 'reply');
  assert.equal(s.submissions.length, 2);
  assert.equal(new Set(s.submissions.map(rec => rec.order)).size, 2);
  assert.ok(s.batch.records.every(rec => rec.status === 'submitted_unverified'));
  assert.equal((await run(page, 'reply', 2)).skippedPending, 2);
  assert.equal((await state(page, 'reply')).submissions.length, 2);
}, 'unknown');
test('回复第一条未知后下一条成功，已发出的第一条只提交一次', 'reply', async page => {
  await eligiblePair(page, 'reply');
  await page.evaluate(() => {
    const first = window.sim.records[0];
    document.addEventListener('click', event => {
      if (!event.target.matches('[data-tracking-click-viewid="reply_btn"]') || window.sim.submissions.length) return;
      setTimeout(() => {
        first.replyText = '';
        document.querySelector('#toast').textContent = '';
      }, 35);
    }, true);
  });
  // unknown夹具不会回显；第二条用其独立的记录回显提供成功证据。
  await page.evaluate(() => {
    document.addEventListener('click', event => {
      if (!event.target.matches('[data-tracking-click-viewid="reply_btn"]') || window.sim.submissions.length !== 1) return;
      const value = event.target.closest('[data-testid="beast-core-modal-inner"]').querySelector('textarea').value;
      setTimeout(() => { window.sim.records[1].replyText = value; window.renderFixture(); }, 80);
    }, true);
  });
  const result = await run(page, 'reply', 2);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual([result.checked, result.replied, result.pending], [2, 1, 1]);
  assert.equal((await state(page, 'reply')).submissions.length, 2);
}, 'unknown');
test('回复已提交但弹框未关仍停止，不自动取消或重发', 'reply', async page => {
  await page.evaluate(() => {
    const remove = Element.prototype.remove;
    Element.prototype.remove = function () {
      if (this.matches('[data-testid="beast-core-modal-inner"]')) return;
      return remove.call(this);
    };
  });
  const result = await run(page, 'reply', 2);
  assert.equal(result.code, 'SUBMITTED_UNVERIFIED');
  const s = await state(page, 'reply');
  assert.equal(s.submissions.length, 1);
  assert.equal(s.modals, 1);
  assert.deepEqual(s.batch.recoveries, []);
}, 'unknown');
test('举报第一条未知后继续成功，未知提交不进入弹框重试', 'report', async page => {
  await eligiblePair(page, 'report');
  await page.evaluate(() => {
    document.addEventListener('click', event => {
      if (event.target.matches('[data-tracking-viewid="new_confirm_report_btn"]')) {
        window.sim.acceptanceScenario = window.sim.submissions.length ? 'header' : 'body';
      }
    }, true);
  });
  const result = await run(page, 'report');
  assert.equal(result.ok, true, result.message);
  assert.deepEqual([result.reported, result.pending], [1, 1]);
  const s = await state(page, 'report');
  assert.equal(s.submissions.length, 2);
  assert.equal(new Set(s.submissions.map(rec => rec.order)).size, 2);
  assert.deepEqual(s.batch.recoveries, []);
});
for (const mode of ['reply', 'report']) {
  test(`${mode}上一条未知后迟到的全局成功提示不冒充下一条成功`, mode, async page => {
    await eligiblePair(page, mode);
    await page.evaluate(mode => {
      if (mode === 'report') window.sim.acceptanceScenario = 'body';
      document.addEventListener('click', event => {
        const selector = mode === 'reply' ? '[data-tracking-click-viewid="reply_btn"]'
          : '[data-tracking-viewid="new_confirm_report_btn"]';
        if (!event.target.matches(selector) || window.sim.submissions.length !== 1) return;
        setTimeout(() => {
          document.querySelector('#toast').textContent = mode === 'reply' ? '回复成功！' : '举报成功！';
        }, 200);
        setTimeout(() => { document.querySelector('#toast').textContent = ''; }, 550);
      }, true);
    }, mode);
    const result = await run(page, mode, mode === 'reply' ? 2 : 1);
    assert.equal(result.ok, true, result.message);
    assert.equal(mode === 'reply' ? result.replied : result.reported, 0);
    assert.equal(result.pending, 2);
    const s = await state(page, mode);
    assert.equal(s.submissions.length, 2);
    assert.equal(s.batch.requireRecordEvidence, true);
    assert.ok(s.batch.records.every(rec => rec.status === 'submitted_unverified'));
  }, mode === 'reply' ? 'unknown' : 'normal');
}

async function main() {
  const selected = process.env.PDD_TEST_CASE ? cases.filter(item => item.name.includes(process.env.PDD_TEST_CASE)) : cases;
  assert.ok(selected.length);
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failures = 0;
  try {
    for (const item of selected) {
      let fixture = fs.readFileSync(path.join(__dirname, item.mode === 'reply' ? 'batch-fixture.html' : 'report-fixture.html'), 'utf8');
      if (item.mode === 'reply') fixture = fixture.replace('</script>', 'window.renderFixture = render;</script>');
      const context = await browser.newContext({ viewport: { width: 1180, height: 1000 } });
      await context.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture }) : route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto(`https://mms.pinduoduo.com/goods/evaluation/index?mode=${item.fixtureMode}`);
        await page.addScriptTag({ content: source });
        await item.fn(page);
        assert.deepEqual(errors, []);
        console.log(`PASS ${item.name}`);
      } catch (error) { failures++; console.error(`FAIL ${item.name}\n${error.stack}`); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(`RECOVERY RESULT ${selected.length - failures}/${selected.length} passed`);
  process.exitCode = failures ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
