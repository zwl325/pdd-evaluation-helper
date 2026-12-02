'use strict';

// 提取真实网络观察器，在内存fetch/XHR上验证转发、重装、取消和响应观察；不访问网络。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const source = fs.readFileSync(process.env.PDD_OBSERVER_SOURCE ||
  path.join(__dirname, '..', 'pdd-evaluation-filter.user.js'), 'utf8');
const start = source.indexOf('  const QueryResponse = (() => {');
const end = source.indexOf('  const Results = (() => {', start);
assert.ok(start >= 0 && end > start, '必须测试真实QueryResponse模块');
const moduleSource = source.slice(start, end)
  .replace('  const QueryResponse =', '  globalThis.QueryResponse =');
const rows = [{ order: 'synthetic-1', goodsId: '12345' }];
const payload = { success: true, result: { list: [{ order_sn: rows[0].order, goods_id: rows[0].goodsId }] } };
const body = JSON.stringify(payload);
const endpoint = '/saturn/reviews/list';
const cases = [];
const test = (name, fn) => cases.push({ name, fn });

function environment() {
  const state = { fetchCalls: [], openCalls: [], sendCalls: [] };
  state.fetchImpl = () => Promise.resolve(new Response(body, { status: 200 }));
  state.sendImpl = request => {
    queueMicrotask(() => request.finish());
    return state.sendResult;
  };
  state.sendResult = {};
  class XHR extends EventTarget {
    open(...args) { state.openCalls.push({ receiver: this, args }); }
    send(...args) {
      state.sendCalls.push({ receiver: this, args });
      return state.sendImpl(this);
    }
    finish() {
      this.status = 200;
      this.responseText = body;
      this.response = this.responseType === 'json' ? payload : body;
      this.dispatchEvent(new Event('loadend'));
    }
  }
  const window = {
    fetch(...args) {
      const promise = state.fetchImpl();
      state.fetchCalls.push({ receiver: this, args, promise });
      return promise;
    },
    XMLHttpRequest: XHR,
  };
  const sandbox = {
    window, performance, URL, TextDecoder,
    location: { href: 'https://mms.pinduoduo.com/goods/evaluation/index',
      origin: 'https://mms.pinduoduo.com' },
    HelperError: class HelperError extends Error {
      constructor(code, message) { super(message); this.code = code; }
    },
  };
  vm.runInNewContext(moduleSource, sandbox, { filename: 'real-query-observer.js' });
  return { state, window, observer: sandbox.QueryResponse, prototype: XHR.prototype };
}
function decorate(object, key) {
  const previous = object[key];
  const wrapper = function (...args) { return Reflect.apply(previous, this, args); };
  object[key] = wrapper;
  return wrapper;
}
async function settle(watcher) {
  const deadline = performance.now() + 2000;
  while (watcher.snapshot().some(entry => entry.state === 'pending')) {
    if (performance.now() >= deadline) throw new Error('内存请求观察未完成');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
function assertCompleted(watcher, count = 1) {
  const snapshot = watcher.snapshot();
  assert.equal(snapshot.length, count, '每个底层请求只登记一次');
  assert.ok(snapshot.every(entry => entry.state === 'list_response'));
  assert.equal(watcher.matches(rows), true);
  assert.equal(watcher.transport().pending, false);
}

test('fetch透明传递this、参数、原Promise和可读取响应', async () => {
  const env = environment();
  const watcher = env.observer.watch();
  watcher.arm();
  const receiver = {};
  const input = { url: endpoint, method: 'POST' };
  const init = { method: 'POST', body: 'synthetic-body' };
  const returned = env.window.fetch.call(receiver, input, init);
  assert.equal(returned, env.state.fetchCalls[0].promise);
  assert.equal(env.state.fetchCalls[0].receiver, receiver);
  assert.equal(env.state.fetchCalls[0].args[0], input);
  assert.equal(env.state.fetchCalls[0].args[1], init);
  assert.equal(await (await returned).text(), body, '旁观不能消耗网页收到的响应正文');
  await settle(watcher);
  assertCompleted(watcher);
  watcher.close();
});

for (const layers of [1, 3]) {
  test(`页面再次包装fetch ${layers}层，多次watch/arm仍只转发一次`, async () => {
    const env = environment();
    for (let index = 0; index < layers; index++) {
      decorate(env.window, 'fetch');
      const previous = env.observer.watch();
      previous.arm();
      previous.arm();
      previous.close();
    }
    const watcher = env.observer.watch();
    watcher.arm();
    watcher.arm();
    const returned = env.window.fetch(endpoint, { method: 'POST' });
    assert.equal(returned, env.state.fetchCalls[0].promise);
    assert.equal(env.state.fetchCalls.length, 1);
    await settle(watcher);
    assertCompleted(watcher);
    watcher.close();
  });
}

test('watch与arm之间页面替换fetch，仍能观察正确响应', async () => {
  const env = environment();
  const watcher = env.observer.watch();
  decorate(env.window, 'fetch');
  watcher.arm();
  env.window.fetch(endpoint);
  await settle(watcher);
  assert.equal(env.state.fetchCalls.length, 1);
  assertCompleted(watcher);
  watcher.close();
});

test('页面独立替换fetch后重新安装，保留替代函数的行为', async () => {
  const env = environment();
  let replacements = 0;
  const expected = Promise.resolve(new Response(body));
  env.window.fetch = () => { replacements++; return expected; };
  const watcher = env.observer.watch();
  watcher.arm();
  assert.equal(env.window.fetch(endpoint), expected);
  await settle(watcher);
  assert.equal(replacements, 1);
  assert.equal(env.state.fetchCalls.length, 0);
  assertCompleted(watcher);
  watcher.close();
});

test('页面恢复缓存的旧助手fetch后，不反向调用新层', async () => {
  const env = environment();
  const cached = env.window.fetch;
  decorate(env.window, 'fetch');
  const first = env.observer.watch();
  first.close();
  env.window.fetch = cached;
  const watcher = env.observer.watch();
  watcher.arm();
  assert.equal(env.window.fetch, cached);
  env.window.fetch(endpoint);
  await settle(watcher);
  assert.equal(env.state.fetchCalls.length, 1);
  assertCompleted(watcher);
  watcher.close();
});

test('并发fetch均独立登记，不把等待中的其他请求当作嵌套转发', async () => {
  const env = environment();
  decorate(env.window, 'fetch');
  const watcher = env.observer.watch();
  watcher.arm();
  const requests = Array.from({ length: 4 }, () => env.window.fetch(endpoint));
  assert.equal(env.state.fetchCalls.length, 4);
  assert.equal(new Set(requests).size, 4);
  await settle(watcher);
  assertCompleted(watcher, 4);
  watcher.close();
});

test('fetch同步抛错保持原异常，下一次调用仍可观察', async () => {
  const env = environment();
  const expected = new Error('synthetic synchronous fetch failure');
  env.state.fetchImpl = () => { throw expected; };
  decorate(env.window, 'fetch');
  const watcher = env.observer.watch();
  watcher.arm();
  assert.throws(() => env.window.fetch(endpoint), error => error === expected);
  assert.equal(watcher.snapshot()[0].state, 'network_error');
  env.state.fetchImpl = () => Promise.resolve(new Response(body));
  watcher.arm();
  env.window.fetch(endpoint);
  await settle(watcher);
  assertCompleted(watcher);
  watcher.close();
});

test('fetch异步拒绝保持原Promise与异常，不伪造pending', async () => {
  const env = environment();
  const expected = new Error('synthetic network failure');
  env.state.fetchImpl = () => Promise.reject(expected);
  decorate(env.window, 'fetch');
  const watcher = env.observer.watch();
  watcher.arm();
  const returned = env.window.fetch(endpoint);
  assert.equal(returned, env.state.fetchCalls[0].promise);
  await assert.rejects(returned, error => error === expected);
  await settle(watcher);
  assert.equal(watcher.snapshot().length, 1);
  assert.equal(watcher.snapshot()[0].state, 'network_error');
  watcher.close();
});

for (const changed of [['open'], ['send'], ['open', 'send']]) {
  test(`XHR仅重新包装${changed.join('/')}，另一方法保持可用且只登记一次`, async () => {
    const env = environment();
    const before = { open: env.prototype.open, send: env.prototype.send };
    for (const key of changed) decorate(env.prototype, key);
    const watcher = env.observer.watch();
    watcher.arm();
    for (const key of ['open', 'send']) {
      if (!changed.includes(key)) assert.equal(env.prototype[key], before[key]);
    }
    const request = new env.window.XMLHttpRequest();
    request.responseType = 'json';
    request.open('POST', endpoint, true, 'synthetic-user');
    const data = {};
    assert.equal(request.send(data), env.state.sendResult);
    assert.equal(env.state.openCalls.length, 1);
    assert.equal(env.state.sendCalls.length, 1);
    assert.equal(env.state.openCalls[0].receiver, request);
    assert.deepEqual(env.state.openCalls[0].args, ['POST', endpoint, true, 'synthetic-user']);
    assert.equal(env.state.sendCalls[0].receiver, request);
    assert.equal(env.state.sendCalls[0].args[0], data);
    await settle(watcher);
    assertCompleted(watcher);
    watcher.close();
  });
}

test('多层XHR包装和连续批次不重复观察，每个真实send对应一条记录', async () => {
  const env = environment();
  for (let batch = 0; batch < 3; batch++) {
    decorate(env.prototype, batch % 2 ? 'open' : 'send');
    const watcher = env.observer.watch();
    watcher.arm();
    watcher.arm();
    for (let index = 0; index < 2; index++) {
      const request = new env.window.XMLHttpRequest();
      request.open('POST', endpoint);
      request.send(body);
    }
    await settle(watcher);
    assertCompleted(watcher, 2);
    assert.equal(env.state.openCalls.length, (batch + 1) * 2);
    assert.equal(env.state.sendCalls.length, (batch + 1) * 2);
    watcher.close();
  }
});

test('XHR同步抛错原样传播并清理监听，同一实例可再次发送', async () => {
  const env = environment();
  const expected = new Error('synthetic synchronous send failure');
  decorate(env.prototype, 'send');
  const watcher = env.observer.watch();
  watcher.arm();
  const request = new env.window.XMLHttpRequest();
  request.open('POST', endpoint);
  env.state.sendImpl = () => { throw expected; };
  assert.throws(() => request.send(body), error => error === expected);
  assert.equal(watcher.snapshot()[0].state, 'network_error');
  request.finish();
  assert.equal(watcher.snapshot()[0].state, 'network_error', '失败send的监听已清理');
  env.state.sendImpl = current => queueMicrotask(() => current.finish());
  watcher.arm();
  request.open('POST', endpoint);
  request.send(body);
  await settle(watcher);
  assertCompleted(watcher);
  watcher.close();
});

test('取消后旧fetch晚到，不污染新批次且不恢复覆盖页面函数', async () => {
  const env = environment();
  let finish;
  env.state.fetchImpl = () => new Promise(resolve => { finish = resolve; });
  const old = env.observer.watch();
  old.arm();
  env.window.fetch(endpoint);
  old.close();
  const pageWrapper = decorate(env.window, 'fetch');
  old.close();
  assert.equal(env.window.fetch, pageWrapper);
  const current = env.observer.watch();
  current.arm();
  finish(new Response(body));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(current.snapshot().length, 0);
  env.state.fetchImpl = () => Promise.resolve(new Response(body));
  env.window.fetch(endpoint);
  await settle(current);
  assertCompleted(current);
  current.close();
});

test('取消后旧XHR完成不污染新批次，同一实例可重新观察', async () => {
  const env = environment();
  env.state.sendImpl = () => {};
  const request = new env.window.XMLHttpRequest();
  const old = env.observer.watch();
  old.arm();
  request.open('POST', endpoint);
  request.send(body);
  old.close();
  decorate(env.prototype, 'send');
  const current = env.observer.watch();
  current.arm();
  request.finish();
  assert.equal(current.snapshot().length, 0);
  env.state.sendImpl = xhr => queueMicrotask(() => xhr.finish());
  request.open('POST', endpoint);
  request.send(body);
  await settle(current);
  assertCompleted(current);
  current.close();
});

test('关闭观察后正常转发请求，不再登记', () => {
  const env = environment();
  decorate(env.window, 'fetch');
  const watcher = env.observer.watch();
  watcher.arm();
  watcher.close();
  env.window.fetch(endpoint);
  assert.equal(env.state.fetchCalls.length, 1);
  assert.equal(watcher.snapshot().length, 0);
});

async function main() {
  let failures = 0;
  for (const item of cases) {
    try { await item.fn(); console.log(`PASS ${item.name}`); }
    catch (error) { failures++; console.error(`FAIL ${item.name}\n${error.stack}`); }
  }
  console.log(`QUERY OBSERVER RESULT ${cases.length - failures}/${cases.length} passed`);
  process.exitCode = failures ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
