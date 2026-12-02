'use strict';

// 独立审核回归：仅使用合成夹具；所有导航返回本地HTML，其他网络请求全部阻断。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const original = fs.readFileSync(path.join(root, 'pdd-evaluation-filter.user.js'), 'utf8');
const source = process.env.PDD_PRODUCTION_TIMERS ? original : original
  .replace(/pollMs: \d+,/, 'pollMs: 100,')
  .replace(/actionTimeoutMs: \d+,/, 'actionTimeoutMs: 1000,')
  .replace(/resultTimeoutMs: \d+,/, 'resultTimeoutMs: 1600,')
  .replace('resultStableMs: 800,', 'resultStableMs: 120,')
  .replace(/submissionTimeoutMs: \d+,/, 'submissionTimeoutMs: 1000,');
const cases = [];
const test = (name, mode, fn, before) => cases.push({ name, mode, fn, before });
const reportText = '请平台审核组认真核实本次评价与实际订单信息是否一致，谢谢。';
const invoke = (page, mode, n = 1) => page.evaluate(({ mode, n }) =>
  window.PDDEvaluationHelper[mode === 'report' ? 'startReportBatch' : 'startBatch']({ n })
    .catch(error => ({ code: error.code || error.name, message: error.message })), { mode, n });
const setMode = (page, mode) => page.locator('#pdd-evaluation-helper-panel').locator(`#mode-${mode}`).click();

for (const mode of ['reply', 'report']) {
  const key = mode === 'report' ? 'pdd-evaluation-helper:last-report-batch:v1'
    : 'pdd-evaluation-helper:last-batch:v1';
  test(`${mode}坏JSON旧批次快照不阻止新运行且会替换`, mode, async page => {
    assert.equal((await invoke(page, mode)).ok, true);
    const value = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), key);
    assert.equal(value.phase, 'completed');
    assert.equal(value.version, await page.evaluate(() => window.PDDEvaluationHelper.version));
    assert.equal(await page.evaluate(() => window.sim.submissions.length), 1);
  }, ({ mode, key }) => {
    localStorage.setItem('pdd-evaluation-helper:panel:v1', JSON.stringify({
      schema: 1, mode: 'expanded', x: null, y: null, taskMode: mode,
    }));
    sessionStorage.setItem(key, '{broken');
  });

  test(`${mode}初始busy渲染读取失败不会泄漏运行锁`, mode, async page => {
    await setMode(page, mode);
    await page.evaluate(({ mode, key }) => {
      window.auditOriginalGet = Storage.prototype.getItem;
      Storage.prototype.getItem = function (name) {
        const panel = document.querySelector('#pdd-evaluation-helper-panel').shadowRoot;
        const run = panel.querySelector(mode === 'report' ? '#report-run-once' : '#run-once');
        if (this === sessionStorage && name === key && run.disabled) {
          throw new Error('synthetic render read failure');
        }
        return window.auditOriginalGet.call(this, name);
      };
    }, { mode, key });
    await invoke(page, mode);
    await page.evaluate(() => {
      Storage.prototype.getItem = window.auditOriginalGet;
      document.querySelectorAll('[data-testid="beast-core-modal-inner"]').forEach(node => node.remove());
    });
    const next = await invoke(page, mode);
    assert.notEqual(next.code, 'BUSY', '恢复存储后不应永久卡在busy');
    assert.equal(next.ok, true);
    assert.equal(await page.locator('#pdd-evaluation-helper-panel')
      .locator(mode === 'report' ? '#report-run-once' : '#run-once').isDisabled(), false);
  });

  test(`${mode}真正业务台账读取失败仍零提交保护`, mode, async page => {
    await page.evaluate(mode => {
      window.auditOriginalGet = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (this === localStorage && key === (mode === 'report'
          ? 'pdd-evaluation-helper:reports:v1' : 'pdd-evaluation-helper:submissions:v1')) {
          throw new Error('synthetic business storage denied');
        }
        return window.auditOriginalGet.call(this, key);
      };
    }, mode);
    assert.equal((await invoke(page, mode)).code, 'STORAGE_UNAVAILABLE');
    assert.equal(await page.evaluate(() => window.sim.submissions.length), 0);
    await page.evaluate(() => { Storage.prototype.getItem = window.auditOriginalGet; });
    assert.equal((await invoke(page, mode)).ok, true);
  });

  test(`${mode}真正业务台账写入失败仍零提交保护`, mode, async page => {
    await page.evaluate(mode => {
      window.auditOriginalAdd = IDBObjectStore.prototype[mode === 'report' ? 'add' : 'put'];
      const method = mode === 'report' ? 'add' : 'put';
      IDBObjectStore.prototype[method] = function (value, ...args) {
        if (this.name === 'attempts' && value.entry?.status === 'submitting') this.transaction.abort();
        return window.auditOriginalAdd.call(this, value, ...args);
      };
    }, mode);
    assert.equal((await invoke(page, mode)).code, 'STORAGE_UNAVAILABLE');
    assert.equal(await page.evaluate(() => window.sim.submissions.length), 0);
    await page.evaluate(mode => {
      IDBObjectStore.prototype[mode === 'report' ? 'add' : 'put'] = window.auditOriginalAdd;
      document.querySelectorAll('[data-testid="beast-core-modal-inner"]').forEach(node => node.remove());
    }, mode);
    const retry = await invoke(page, mode);
    assert.equal(retry.ok, true, retry.message);
  });

  test(`${mode}批次快照拒写仍正常处理且保留确认台账`, mode, async page => {
    await page.evaluate(key => {
      window.auditOriginalSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (this === sessionStorage && name === key) {
          throw new DOMException('synthetic session quota', 'QuotaExceededError');
        }
        return window.auditOriginalSet.call(this, name, value);
      };
    }, key);
    const result = await invoke(page, mode, mode === 'report' ? 2 : 3);
    assert.equal(result.ok, true, result.message);
    assert.equal(await page.evaluate(() => window.sim.submissions.length), 2);
    const entries = await page.evaluate(mode => {
      const h = window.PDDEvaluationHelper;
      return mode === 'report' ? h.readReportJournal().attempts : Object.values(h.readSubmissionJournal().entries);
    }, mode);
    assert.equal(entries.length, 2);
    assert.ok(entries.every(entry => entry.status === 'confirmed'));
  });

  test(`${mode}同源本地配额耗尽可首次建独立防重台账`, mode, async (page, context) => {
    const seeded = await page.evaluate(() => {
      const key = 'fixture-origin-quota-padding';
      const occupied = Object.keys(localStorage).reduce((sum, name) => sum + name.length + localStorage.getItem(name).length, 0);
      localStorage.setItem(key, 'x'.repeat(5 * 1024 * 1024 - occupied - key.length));
      try { localStorage.setItem('quota-check', 'x'); } catch (error) { return error.name; }
    });
    assert.equal(seeded, 'QuotaExceededError');
    assert.equal((await invoke(page, mode)).ok, true);
    const second = await context.newPage();
    await second.goto(page.url());
    await second.addScriptTag({ content: source });
    const next = await invoke(second, mode);
    assert.equal(next.ok, true, next.message);
    const orders = await second.evaluate(() => window.sim.submissions.map(row => row.order));
    if (mode === 'reply') assert.deepEqual(orders, []);
    else assert.notEqual(orders[0], await page.evaluate(() => window.sim.submissions[0].order));
    await second.close();
  });

  test(`${mode}另一模式文案损坏仍按本模式文案提交`, mode, async page => {
    await page.evaluate(mode => {
      const h = window.PDDEvaluationHelper;
      const value = { schema: 1, ...h.readTemplates(), [mode === 'reply' ? 'reportText' : 'replyText']: '' };
      localStorage.setItem('pdd-evaluation-helper:templates:v1', JSON.stringify(value));
    }, mode);
    assert.equal((await invoke(page, mode)).ok, true);
    assert.equal(await page.evaluate(() => window.sim.submissions.length), 1);
  });

  test(`${mode}同页一条时间无法识别仍提交另一条`, mode, async page => {
    const expected = await page.evaluate(mode => {
      const records = window.sim.records;
      if (mode === 'reply') records[1].time = 'invalid time';
      else records[0].time = 'invalid time';
      return records[mode === 'report' ? 1 : 0].order;
    }, mode);
    const result = await invoke(page, mode);
    assert.equal(result.ok, true, result.message);
    const state = await page.evaluate(mode => {
      const h = window.PDDEvaluationHelper;
      return { batch: mode === 'report' ? h.readReportBatch() : h.readBatch(), orders: window.sim.submissions.map(row => row.order) };
    }, mode);
    assert.deepEqual(state.orders, [expected]);
    assert.equal(state.batch.unreadableRows, 1);
    assert.equal(state.batch.rowIssues[0].code, 'INCOMPLETE_RECORD');
  });
}

test('回复可定位的异常旧台账只隔离对应评价', 'reply', async page => {
  const expected = await page.evaluate(() => {
    const [record, , next] = window.sim.records;
    const { order, goodsId, time } = record;
    const key = JSON.stringify([order, goodsId, time]);
    localStorage.setItem('pdd-evaluation-helper:submissions:v1', JSON.stringify({ schema: 1,
      entries: { [key]: { key, order, goodsId, time, status: 'unknown_old_status', evidence: 'retain this' } } }));
    return next.order;
  });
  const result = await invoke(page, 'reply', 3);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.skippedPending, 1);
  const state = await page.evaluate(() => ({ orders: window.sim.submissions.map(row => row.order),
    entries: Object.values(window.PDDEvaluationHelper.readSubmissionJournal().entries) }));
  assert.deepEqual(state.orders, [expected]);
  assert.ok(state.entries.some(row => row.status === 'unknown_old_status' && row.evidence === 'retain this'));
});

test('回复防重登记期间弹框改变，撤回本次未发送登记', 'reply', async page => {
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...args) {
      const request = original.call(this, value, ...args);
      if (this.name === 'attempts' && value.entry?.status === 'submitting') {
        request.addEventListener('success', () => {
          document.querySelector('[data-testid="beast-core-modal-inner"] textarea').value = 'externally changed';
        }, { once: true });
      }
      return request;
    };
  });
  assert.equal((await invoke(page, 'reply')).code, 'RECORD_CHANGED');
  assert.equal(await page.evaluate(() => window.sim.submissions.length), 0);
  assert.deepEqual(await page.evaluate(() => window.PDDEvaluationHelper.readSubmissionJournal().entries), {});
});

test('两个已打开的标签页共享最新回复防重版本，人工核验遵守运行锁', 'reply', async (page, context) => {
  const second = await context.newPage();
  try {
    await second.goto(page.url());
    await second.addScriptTag({ content: source });
    await second.evaluate(() => window.PDDEvaluationHelper.refreshSubmissionJournal());
    await page.evaluate(() => {
      window.auditLock = navigator.locks.request('pdd-evaluation-helper:batch:v1', () =>
        new Promise(resolve => { window.auditUnlock = resolve; }));
    });
    await page.waitForFunction(() => !!window.auditUnlock);
    const verdict = await second.evaluate(() => window.PDDEvaluationHelper
      .resolveSubmission('fixture', 'confirmed', 'synthetic review').catch(error => error.code));
    assert.equal(verdict, 'OTHER_TAB_BUSY');
    await page.evaluate(() => { window.auditUnlock(); return window.auditLock; });
    assert.equal((await invoke(page, 'reply')).replied, 1);
    const replay = await invoke(second, 'reply');
    assert.equal(replay.ok, true, replay.message);
    assert.equal(replay.replied, 0);
    assert.equal(await second.evaluate(() => window.sim.submissions.length), 0);
  } finally { await second.close(); }
});

test('举报 IndexedDB 第一版台账升级后保留原记录与防重', 'report', async page => {
  const result = await invoke(page, 'report');
  assert.equal(result.ok, true, result.message);
  assert.equal(result.reported, 1);
  const data = await page.evaluate(() => ({ first: window.PDDEvaluationHelper.readReportJournal().attempts[0],
    orders: window.sim.submissions.map(row => row.order), expected: window.sim.records[1].order }));
  assert.equal(data.first.id, 'old-indexeddb-record');
  assert.deepEqual(data.orders, [data.expected]);
}, async () => {
  const { order, goodsId, time, content, star } = window.sim.records[0];
  const attempt = { id: 'old-indexeddb-record', key: JSON.stringify([order, goodsId, time]), order,
    goodsId, time, star, content, day: '2026-10-15', status: 'confirmed' };
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('pdd-evaluation-helper:reports', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('attempts', { keyPath: 'sequence', autoIncrement: true });
      request.result.createObjectStore('metadata');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['attempts', 'metadata'], 'readwrite');
    tx.objectStore('attempts').add({ entry: attempt });
    tx.objectStore('metadata').put('active', 'legacyMigration');
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  localStorage.setItem('pdd-evaluation-helper:reports:v1', JSON.stringify({ schema: 2, storage: 'indexedDB' }));
});

test('举报长期台账接近原生配额仍可迁移并逐条防重，刷新后继续生效', 'report', async (page, context) => {
  const result = await page.evaluate(async () => {
    const key = 'pdd-evaluation-helper:reports:v1';
    const paddingKey = 'same-origin-fixture-padding';
    const h = window.PDDEvaluationHelper;
    const [confirmed, next] = window.sim.records;
    const pending = { ...confirmed, time: '2026-10-13 10:00:00' };
    const entries = [confirmed, pending].map(({ order, goodsId, time, star, content }, index) => ({
      id: `legacy-${index}`, key: JSON.stringify([order, goodsId, time]), order, goodsId, time,
      day: '2026-10-15', star, content, status: index ? 'submitted_unverified' : 'confirmed',
      history: [{ status: 'submitting', at: '2026-10-15T00:00:00.000Z' }],
      evidence: index ? 'TIMEOUT' : 'record_report_accepted',
    }));
    const old = JSON.stringify({ schema: 1, attempts: entries.map(entry => ({ ...entry,
      entryDiagnostics: { last: { headers: [{ outerHTML: 'x'.repeat(2500000) }] } },
    })) });
    localStorage.setItem(key, old);
    const occupied = Object.keys(localStorage).reduce((sum, name) => sum + name.length + localStorage.getItem(name).length, 0);
    localStorage.setItem(paddingKey, 'x'.repeat(5 * 1024 * 1024 - occupied - paddingKey.length - 32));
    let nativeError;
    try { localStorage.setItem(key, old + ' '.repeat(64)); } catch (error) { nativeError = error.name; }
    const run = await h.startReportBatch({ n: 1 });
    const journal = h.readReportJournal();
    return { nativeError, entries, legacy: journal.attempts.slice(0, 2),
      lastStatus: journal.attempts.at(-1).status, marker: JSON.parse(localStorage.getItem(key)),
      hasSnapshot: !!run.batch.records.at(-1).entryDiagnostics?.last, expectedOrder: next.order,
      submissions: window.sim.submissions.map(row => row.order), stats: h.readReportStats() };
  });
  assert.equal(result.nativeError, 'QuotaExceededError');
  assert.deepEqual(result.legacy, result.entries.map(entry => ({ ...entry, entryDiagnostics: {} })));
  assert.equal(result.lastStatus, 'confirmed');
  assert.deepEqual(result.marker, { schema: 2, storage: 'indexedDB' });
  assert.equal(result.hasSnapshot, true);
  assert.deepEqual(result.submissions, [result.expectedOrder]);
  assert.deepEqual(result.stats, { confirmed: 2, uncertain: 1 });

  const second = await context.newPage();
  try {
    await second.goto(page.url());
    await second.addScriptTag({ content: source });
    const resumed = await second.evaluate(async () => {
      const key = 'pdd-evaluation-helper:reports:v1';
      const h = window.PDDEvaluationHelper;
      const loaded = await h.refreshReportJournal();
      loaded.attempts[0].status = 'not_submitted_user_verified';
      const viewIsolated = h.readReportJournal().attempts[0].status === 'confirmed';
      const nativeGet = Storage.prototype.getItem;
      const nativeSet = Storage.prototype.setItem;
      Storage.prototype.getItem = function(name) {
        if (this === localStorage && name === key) throw new Error('old report key unreadable');
        return nativeGet.call(this, name);
      };
      Storage.prototype.setItem = function(name, value) {
        if (this === localStorage && name === key) throw new Error('old report key unwritable');
        return nativeSet.call(this, name, value);
      };
      try {
        window.sim.records[2].content = '该用户未填写文字评价';
        window.renderFixture();
        const run = await h.startReportBatch({ n: 1 });
        return { viewIsolated, skipped: run.batch.records.slice(0, 2).map(row => row.status),
          submissions: window.sim.submissions.map(row => row.order), expectedOrder: window.sim.records[2].order,
          stats: h.readReportStats() };
      } finally {
        Storage.prototype.getItem = nativeGet;
        Storage.prototype.setItem = nativeSet;
      }
    });
    assert.equal(resumed.viewIsolated, true);
    assert.deepEqual(resumed.skipped, ['skipped_previously_reported', 'skipped_previously_reported']);
    assert.deepEqual(resumed.submissions, [resumed.expectedOrder]);
    assert.deepEqual(resumed.stats, { confirmed: 3, uncertain: 1 });
  } finally { await second.close(); }
});

test('举报迁移中途失败保留旧台账，重试后完整迁移且无重复记录', 'report', async page => {
  const result = await page.evaluate(async () => {
    const key = 'pdd-evaluation-helper:reports:v1';
    const h = window.PDDEvaluationHelper;
    const entries = window.sim.records.slice(0, 2).map((row, i) => ({ ...row, id: `legacy-${i}`,
      key: JSON.stringify([row.order, row.goodsId, row.time]), day: '2026-10-15',
      status: 'confirmed', history: [] }));
    const legacy = JSON.stringify({ schema: 1, attempts: entries });
    localStorage.setItem(key, legacy);
    const nativeAdd = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function(row) {
      if (this.name === 'attempts' && row.entry.id === 'legacy-1') throw new Error('simulated migration abort');
      return nativeAdd.apply(this, arguments);
    };
    const failed = await h.startReportBatch({ n: 1 }).catch(error => error.code);
    IDBObjectStore.prototype.add = nativeAdd;
    const unchanged = localStorage.getItem(key) === legacy;
    const before = window.sim.submissions.length;
    const resumed = await h.startReportBatch({ n: 1 });
    return { failed, unchanged, before, reported: resumed.reported, stats: h.readReportStats(),
      sameLegacy: JSON.stringify(h.readReportJournal().attempts.slice(0, 2)) === JSON.stringify(entries) };
  });
  assert.deepEqual(result, { failed: 'STORAGE_UNAVAILABLE', unchanged: true, before: 0, reported: 1,
    stats: { confirmed: 3, uncertain: 0 }, sameLegacy: true });
});

for (const cancel of [false, true]) {
  test(cancel ? '举报预留提交期间急停，零点击并撤销已知未发送的预留' : '举报预留事务提交失败，零点击并可重新运行',
    'report', async page => {
      const result = await page.evaluate(async cancel => {
        const h = window.PDDEvaluationHelper;
        const nativeAdd = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function(row) {
          const request = nativeAdd.apply(this, arguments);
          if (this.name === 'attempts' && row.entry.status === 'submitting') {
            request.addEventListener('success', () => {
              if (cancel) h.cancel();
              else request.transaction.abort();
            }, { once: true });
          }
          return request;
        };
        const failed = await h.startUnconditionalReportBatch({ n: 1 }).catch(error => error.code);
        IDBObjectStore.prototype.add = nativeAdd;
        const attempts = (await h.readUnconditionalReportDiagnostics()).attempts.length;
        const before = window.sim.submissions.length;
        document.querySelectorAll('[data-testid="beast-core-modal-inner"]').forEach(node => node.remove());
        const resumed = await h.startUnconditionalReportBatch({ n: 1 });
        return { failed, attempts, before, reported: resumed.reported, submissions: window.sim.submissions.length };
      }, cancel);
      assert.deepEqual(result, { failed: cancel ? 'CANCELLED' : 'STORAGE_UNAVAILABLE', attempts: 0, before: 0,
        reported: 1, submissions: 1 });
    });
}

test('无条件点击后结果拒写保留独立待核验，新批次根据页面入口可再次提交', 'report', async (page, context) => {
  const first = await page.evaluate(async () => {
    const h = window.PDDEvaluationHelper;
    const nativePut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(row) {
      const request = nativePut.apply(this, arguments);
      if (this.name === 'attempts') request.addEventListener('success', () => request.transaction.abort(), { once: true });
      return request;
    };
    try {
      const error = await h.startUnconditionalReportBatch({ n: 1 }).catch(error => error.code);
      const { attempts } = await h.readUnconditionalReportDiagnostics();
      return { error, submissions: window.sim.submissions.length, attempts: attempts.map(row => row.status),
        order: window.sim.submissions[0].order, stats: h.readReportStats() };
    } finally { IDBObjectStore.prototype.put = nativePut; }
  });
  assert.deepEqual(first, { error: 'STORAGE_UNAVAILABLE', submissions: 1, attempts: ['submitting'], order: first.order,
    stats: { confirmed: 0, uncertain: 0 } });
  const reopened = await context.newPage();
  try {
    await reopened.goto(page.url());
    await reopened.addScriptTag({ content: source });
    const next = await reopened.evaluate(async () => {
      const h = window.PDDEvaluationHelper;
      const run = await h.startUnconditionalReportBatch({ n: 1 });
      const { attempts } = await h.readUnconditionalReportDiagnostics();
      return { reported: run.reported, attempts: attempts.map(row => row.status), stats: h.readReportStats(),
        orders: window.sim.submissions.map(row => row.order) };
    });
    assert.deepEqual(next, { reported: 1, attempts: ['submitting', 'confirmed'], orders: [first.order],
      stats: { confirmed: 0, uncertain: 0 } });
  } finally { await reopened.close(); }
});

test('无条件排错记录严格过滤72小时，维护只删除过期新记录并保留旧共享台账', 'report', async page => {
  const check = await page.evaluate(async () => {
    const h = window.PDDEvaluationHelper;
    const ordinary = await h.startReportBatch({ n: 1 });
    const sharedBefore = h.readReportJournal();
    await h.startUnconditionalReportBatch({ n: 1 });
    const recent = await h.readUnconditionalReportDiagnostics();
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('pdd-evaluation-helper:unconditional-report-diagnostics');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const run = (stores, mode, operation) => new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const request = operation(tx);
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error);
    });
    const persisted = () => run(['attempts'], 'readonly', tx => tx.objectStore('attempts').getAll());
    const [row] = await persisted();
    const now = Date.now;
    try {
      const before = now();
      await run(['attempts'], 'readwrite', tx => tx.objectStore('attempts').put({ ...row, id: 'expired', expiresAt: before }));
      const filtered = await h.readUnconditionalReportDiagnostics();
      const beforePrune = (await persisted()).map(item => item.id);
      await run(['attempts'], 'readwrite', tx => tx.objectStore('attempts').put({ ...row, id: 'fresh',
        expiresAt: row.expiresAt + 10000, entry: { ...row.entry, id: 'fresh' } }));
      Date.now = () => row.expiresAt;
      window.fixtureClockRestore = () => { Date.now = now; };
      const after = await h.readUnconditionalReportDiagnostics();
      return { recent: recent.attempts.length, filtered: filtered.attempts.map(item => item.id), first: row.id,
        beforePrune, after: after.attempts.map(item => item.id), afterPrune: (await persisted()).map(item => item.id),
        batchExpired: after.batch === null, ordinary: ordinary.batch.id,
        ordinaryBatchId: h.readReportBatch()?.id,
        ordinaryBatchStrategy: h.readReportBatch()?.strategy,
        sharedUnchanged: JSON.stringify(h.readReportJournal()) === JSON.stringify(sharedBefore) };
    } finally { db.close(); }
  });
  assert.deepEqual(check, { recent: 1, filtered: [check.first], first: check.first, beforePrune: [check.first, 'expired'].sort(),
    after: ['fresh'], afterPrune: ['fresh'], batchExpired: true, sharedUnchanged: true,
    ordinary: check.ordinary, ordinaryBatchId: check.ordinary, ordinaryBatchStrategy: 'template' });
  try {
    const [download] = await Promise.all([page.waitForEvent('download'),
      page.evaluate(() => window.PDDEvaluationHelper.exportReportLedger())]);
    const data = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    assert.equal(data.batch.id, check.ordinary);
    assert.equal(data.batch.strategy, 'template');
    assert.equal(data.unconditional.batch, null);
    assert.deepEqual(data.unconditional.attempts.map(row => row.id), ['fresh']);
  } finally { await page.evaluate(() => window.fixtureClockRestore()); }
});

test('坏JSON文案可显式保存修复且不修改业务历史', 'report', async page => {
  const result = await page.evaluate(text => {
    const h = window.PDDEvaluationHelper;
    const history = localStorage.getItem('pdd-evaluation-helper:reports:v1');
    localStorage.setItem('pdd-evaluation-helper:templates:v1', '{broken');
    const saved = h.saveTemplate('report', text);
    return { saved, read: h.readTemplates(),
      sameHistory: history === localStorage.getItem('pdd-evaluation-helper:reports:v1') };
  }, reportText);
  assert.equal(result.saved.reportText, reportText);
  assert.equal(result.read.reportText, reportText);
  assert.equal(result.sameHistory, true);
  assert.equal((await invoke(page, 'report')).ok, true);
});

test('坏JSON文案可由面板恢复默认按钮修复', 'report', async page => {
  await page.evaluate(() => localStorage.setItem('pdd-evaluation-helper:templates:v1', '{broken'));
  await setMode(page, 'report');
  const panel = page.locator('#pdd-evaluation-helper-panel');
  await panel.locator('#report-details').evaluate(node => { node.open = true; });
  await panel.locator('#report-copy-reset').click();
  assert.match(await panel.locator('#report-copy-feedback').innerText(), /已恢复默认并保存/);
  assert.ok((await page.evaluate(() => window.PDDEvaluationHelper.readTemplates())).reportText.length >= 20);
  assert.equal((await invoke(page, 'report')).ok, true);
});

test('文案真实读取被拒时保存仍失败且不覆盖原配置', 'report', async page => {
  const result = await page.evaluate(text => {
    const key = 'pdd-evaluation-helper:templates:v1';
    const original = Storage.prototype.getItem;
    const before = localStorage.getItem(key);
    Storage.prototype.getItem = function (name) {
      if (this === localStorage && name === key) throw new Error('synthetic template read denied');
      return original.call(this, name);
    };
    let code;
    try { window.PDDEvaluationHelper.saveTemplate('report', text); } catch (error) { code = error.code; }
    finally { Storage.prototype.getItem = original; }
    return { code, unchanged: localStorage.getItem(key) === before };
  }, reportText);
  assert.deepEqual(result, { code: 'STORAGE_UNAVAILABLE', unchanged: true });
});

test('文案真实写入被拒时不假报成功且原文案保留', 'report', async page => {
  const result = await page.evaluate(text => {
    const key = 'pdd-evaluation-helper:templates:v1';
    const h = window.PDDEvaluationHelper;
    const before = h.readTemplates();
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name === key) throw new Error('synthetic template write denied');
      return original.call(this, name, value);
    };
    let code;
    try { h.saveTemplate('report', text); } catch (error) { code = error.code; }
    finally { Storage.prototype.setItem = original; }
    return { code, before, after: h.readTemplates() };
  }, reportText);
  assert.equal(result.code, 'STORAGE_UNAVAILABLE');
  assert.deepEqual(result.before, result.after);
});

for (const invalidHistory of [{}, 'invalid']) {
  test(`举报历史history为${typeof invalidHistory}时前置校验并零提交`, 'report', async page => {
    const result = await page.evaluate(async history => {
      const h = window.PDDEvaluationHelper;
      const rec = window.sim.records[1];
      const entry = { ...rec, id: 'invalid-history',
        key: JSON.stringify([rec.order, rec.goodsId, rec.time]), day: '2026-10-15',
        status: 'submitted_unverified', reason: '同行恶意差评',
        reportText: h.readTemplates().reportText, history };
      localStorage.setItem('pdd-evaluation-helper:reports:v1', JSON.stringify({ schema: 1, attempts: [entry] }));
      let readCode;
      try { h.readReportJournal(); } catch (error) { readCode = error.code; }
      const start = await h.startReportBatch({ n: 1 })
        .catch(error => ({ code: error.code || error.name, message: error.message }));
      return { readCode, start, submits: window.sim.submissions.length, queries: window.sim.queries.length };
    }, invalidHistory);
    assert.equal(result.readCode, 'INVALID_REPORT_JOURNAL');
    assert.equal(result.start.code, 'INVALID_REPORT_JOURNAL');
    assert.equal(result.submits, 0);
    assert.equal(result.queries, 0);
  });
}

test('缺省history旧举报可人工核验与当前记录恢复，不阻止新提交', 'report', async page => {
  const result = await page.evaluate(async () => {
    const h = window.PDDEvaluationHelper;
    const records = window.sim.records.slice(0, 2);
    window.sim.keepReported = true;
    records[0].reported = true;
    records[0].acceptedText = '已举报，待审核';
    window.renderFixture();
    const entries = records.map((rec, index) => ({ ...rec, id: `legacy-no-history-${index}`,
      key: JSON.stringify([rec.order, rec.goodsId, rec.time]), day: '2026-10-15',
      status: 'submitted_unverified', reason: '同行恶意差评',
      reportText: h.readTemplates().reportText }));
    localStorage.setItem('pdd-evaluation-helper:reports:v1', JSON.stringify({ schema: 1, attempts: entries }));
    const before = h.readReportJournal();
    const resolved = await h.resolveReportSubmission(entries[1].id,
      'not_submitted_user_verified', '合成核验：该条尚未提交');
    const start = await h.startReportBatch({ n: 1 });
    return { beforeCount: before.attempts.length, resolved, reported: start.reported,
      stats: h.readReportStats(), journal: h.readReportJournal(), submissions: window.sim.submissions };
  });
  assert.equal(result.beforeCount, 2);
  assert.equal(result.resolved.status, 'not_submitted_user_verified');
  assert.ok(Array.isArray(result.resolved.history));
  assert.equal(result.reported, 1);
  assert.deepEqual(result.stats, { confirmed: 2, uncertain: 0 });
  assert.equal(result.journal.attempts[0].status, 'confirmed');
  assert.ok(Array.isArray(result.journal.attempts[0].history));
  assert.equal(result.submissions.length, 1);
  assert.equal(result.submissions[0].order, result.journal.attempts[1].order);
});

async function main() {
  const selected = process.env.PDD_TEST_CASE ? cases.filter(item => item.name.includes(process.env.PDD_TEST_CASE)) : cases;
  assert.ok(selected.length, 'No matching audit cases');
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  let failed = 0;
  try {
    for (const item of selected) {
      const context = await browser.newContext({ viewport: { width: 1180, height: 900 } });
      const fixture = fs.readFileSync(path.join(root, 'tests',
        `${item.mode === 'report' ? 'report' : 'batch'}-fixture.html`), 'utf8');
      await context.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture }) : route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto('https://mms.pinduoduo.com/goods/evaluation/index?mode=normal');
        if (item.before) {
          await page.evaluate(item.before, { mode: item.mode,
            key: item.mode === 'report' ? 'pdd-evaluation-helper:last-report-batch:v1'
              : 'pdd-evaluation-helper:last-batch:v1' });
        }
        await page.addScriptTag({ content: source });
        await item.fn(page, context);
        assert.deepEqual(errors, [], '面板及生命周期不应泄漏未捕获异常');
        console.log(`PASS ${item.name}`);
      } catch (error) {
        failed++;
        console.error(`FAIL ${item.name}\n${error.stack}`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(`AUDIT STORAGE RESULT ${selected.length - failed}/${selected.length} passed`);
  process.exitCode = failed ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
