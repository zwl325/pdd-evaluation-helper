'use strict';

// 在合成商家页运行原始交付脚本，并拦截全部网络请求。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PDD_PLAYWRIGHT_MODULE || 'playwright');

const source = fs.readFileSync(path.join(__dirname, '..', 'pdd-evaluation-filter.user.js'), 'utf8');
const downloadURL = /^\/\/ @downloadURL\s+(\S+)$/m.exec(source)[1];
const version = /^\/\/ @version\s+(\S+)$/m.exec(source)[1];
const releasesURL = 'https://github.com/zwl325/pdd-evaluation-helper/releases/latest';
const merchantURL = 'https://mms.pinduoduo.com/home';

async function openLink(context, link, url) {
  assert.equal(await link.getAttribute('href'), url);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  const [request, popup] = await Promise.all([
    context.waitForEvent('request', { predicate: request => request.url() === url }),
    context.waitForEvent('page'),
    link.click(),
  ]);
  assert.equal(request.isNavigationRequest(), true);
  await popup.waitForURL(url);
  return popup;
}

async function checkPanel(browser, viewport, channel) {
  const context = await browser.newContext({ viewport });
  try {
    const requests = [];
    await context.route('**/*', route => {
      const url = route.request().url();
      requests.push(url);
      if (url === merchantURL) return route.fulfill({ body: '<title>合成商家后台</title>', contentType: 'text/html; charset=utf-8' });
      if (url === downloadURL) {
        return route.fulfill({ status: 503, contentType: 'text/html; charset=utf-8', body: '<title>合成的 Raw 服务不可用</title>' });
      }
      if (url === releasesURL) return route.fulfill({ body: '<title>合成的正式发布页</title>', contentType: 'text/html; charset=utf-8' });
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.addInitScript({ content: channel === 'public' ? source :
      source.replace("channel: 'public',", "channel: 'internal',") });
    await page.goto(merchantURL);
    const panel = page.locator('#pdd-evaluation-helper-panel');
    const update = panel.getByRole('link', { name: '更新脚本', exact: true });
    const fallback = panel.getByRole('link', { name: '备用下载', exact: true });
    await panel.waitFor();
    assert.equal(await panel.locator('.version').textContent(), `${version} · ${channel === 'public' ? '公开版' : '内部测试'}`);
    assert.deepEqual(requests, [merchantURL]);
    if (channel === 'internal') {
      assert.equal(await update.count(), 0);
      assert.equal(await fallback.count(), 0);
      assert.deepEqual(errors, []);
      return;
    }

    await panel.locator('#mode-report').click();
    await panel.locator('#report-n').fill('7');
    await panel.locator('#collapse').click();
    assert.equal(await update.isVisible(), true);
    assert.equal(await fallback.isVisible(), true);
    assert.equal(await panel.locator('#compact-stop').isVisible(), true);
    await panel.locator('#minimize').click();
    assert.equal(await update.isVisible(), false);
    assert.equal(await fallback.isVisible(), false);
    await panel.locator('#restore').click();
    await update.waitFor();
    assert.equal(await panel.locator('#report-stop').isVisible(), true);

    const before = await panel.boundingBox();
    assert.ok(before.x >= 0 && before.y >= 0 && before.x + before.width <= viewport.width &&
      before.y + before.height <= viewport.height, JSON.stringify(before));
    for (const item of [panel.locator('.version'), update, fallback, panel.locator('#collapse'), panel.locator('#minimize')]) {
      const rect = await item.boundingBox();
      assert.ok(rect && rect.x >= before.x && rect.x + rect.width <= before.x + before.width, JSON.stringify(rect));
    }
    assert.deepEqual(requests, [merchantURL]);
    const rawTab = await openLink(context, update, downloadURL);
    assert.equal(await rawTab.title(), '合成的 Raw 服务不可用');
    assert.deepEqual(requests, [merchantURL, downloadURL]);
    await page.bringToFront();
    const releasesTab = await openLink(context, fallback, releasesURL);
    assert.equal(await releasesTab.title(), '合成的正式发布页');
    assert.equal(context.pages().length, 3);
    assert.equal(page.url(), merchantURL);
    assert.deepEqual(await panel.boundingBox(), before);
    assert.equal(await panel.locator('#report-n').inputValue(), '7');
    assert.equal(await panel.locator('#report-run-once').isEnabled(), true);
    assert.deepEqual(requests, [merchantURL, downloadURL, releasesURL]);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PDD_TEST_BROWSER ? { executablePath: process.env.PDD_TEST_BROWSER } : {}) });
  try {
    await checkPanel(browser, { width: 1100, height: 780 }, 'public');
    await checkPanel(browser, { width: 280, height: 420 }, 'public');
    await checkPanel(browser, { width: 360, height: 420 }, 'internal');
    console.log('RESULT 3/3 passed (public desktop, public narrow viewport, internal channel)');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
