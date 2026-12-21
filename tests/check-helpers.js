#!/usr/bin/env node
'use strict';

// Unit tests of the helpers for step packs (docs/17-helpers-for-step-packs.md).
// Each helper is called the way a pack's step calls it, on the example pages
// of this repo, and each failure is checked the way the must-fail lane checks
// a step's: what was looked for, the page, a hint, no call log, no stack.
//
// The helpers are loaded without a cucumber-js run (its functions are
// stubbed), and the check serves examples/ on a free local port, so no other
// server is needed.
//
// Usage: node tests/check-helpers.js   (npm run test:helpers)

const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
process.chdir(ROOT);
process.env.WEBSHIP_REPORT_DISABLE = '1';
process.env.WEBSHIP_FILTER_HOOK_LINES = 'off';
for (const name of Object.keys(process.env)) {
  if (/^WEBSHIP_WAIT_/.test(name) || /^WEBSHIP_USER_/.test(name) || name === 'WEBSHIP_STEP_TIMEOUT') delete process.env[name];
}

// The step definitions register hooks and steps when they load; outside a
// cucumber-js run those calls are stubbed.
const cucumberPath = require.resolve('@cucumber/cucumber');
const noop = () => {};
require.cache[cucumberPath] = {
  id: cucumberPath,
  filename: cucumberPath,
  loaded: true,
  exports: new Proxy({ World: class {} }, { get: (target, key) => (key in target ? target[key] : noop) }),
};
require('tsx/cjs');
const { chromium } = require('playwright');
const helpers = require(path.join(ROOT, 'tests', 'step-definitions', 'webship.js'));

const cases = [];
/**
 * A unit test: `fn(page)` gets a fresh page on the example site.
 *
 * @param {string} name
 * @param {function(import('playwright').Page, string): Promise<void>} fn
 */
function test(name, fn) {
  cases.push({ name, fn });
}

/**
 * The failure a helper threw, checked the way the must-fail lane checks a
 * step's: the message, the page (when there is one), a hint, no call log,
 * no raw timeout, no stack.
 *
 * @param {Promise} promise
 * @param {RegExp} wanted - What the first lines must say.
 * @param {Object} [options]
 * @param {boolean} [options.page=true] - The failure names the page.
 * @returns {Promise<string>} The message.
 */
async function rejectsFriendly(promise, wanted, options) {
  const withPage = !options || options.page !== false;
  let error = null;
  try { await promise; } catch (e) { error = e; }
  assert.ok(error, 'it did not fail');
  const message = String(error.message);
  assert.match(message, wanted);
  assert.match(message, /^\s*Hint: \S/m, `no hint:\n${message}`);
  if (withPage) assert.match(message, /^\s*Page: \S/m, `no page:\n${message}`);
  assert.doesNotMatch(message, /Call log:|Timeout \d+ms exceeded|^\s+at .+:\d+:\d+\)?$/m, `a call log, a raw timeout or a stack:\n${message}`);
  assert.strictEqual(error.stack, message, 'the stack is printed');
  return message;
}

/** A World as a step sees it: the page and the worldParameters. */
function world(page, parameters) {
  return { page, parameters: parameters || {} };
}

// ---------------------------------------------------------------------------
// waitBudget (#769)
// ---------------------------------------------------------------------------

test('waitBudget: the defaults are lookup 5 s, step 10 s, page 30 s', async () => {
  assert.strictEqual(helpers.waitBudget(), 10000);
  assert.strictEqual(helpers.waitBudget(world(null), 'lookup'), 5000);
  assert.strictEqual(helpers.waitBudget(world(null), 'step'), 10000);
  assert.strictEqual(helpers.waitBudget(world(null), 'page'), 30000);
});

test('waitBudget: worldParameters.timeouts wins over the default', async () => {
  const w = world(null, { timeouts: { lookup: 2000, step: 7000 } });
  assert.strictEqual(helpers.waitBudget(w, 'lookup'), 2000);
  assert.strictEqual(helpers.waitBudget(w), 7000);
  assert.strictEqual(helpers.waitBudget(w, 'page'), 30000);
});

test('waitBudget: the env var wins over worldParameters', async () => {
  process.env.WEBSHIP_WAIT_STEP = '12000';
  try {
    assert.strictEqual(helpers.waitBudget(world(null, { timeouts: { step: 7000 } })), 12000);
  } finally {
    delete process.env.WEBSHIP_WAIT_STEP;
  }
});

test('waitBudget: a length that is not a positive number keeps the next one in order', async () => {
  process.env.WEBSHIP_WAIT_LOOKUP = 'soon';
  try {
    assert.strictEqual(helpers.waitBudget(world(null, { timeouts: { lookup: 0 } }), 'lookup'), 5000);
    assert.strictEqual(helpers.waitBudget(world(null, { timeouts: { lookup: '3000' } }), 'lookup'), 3000);
  } finally {
    delete process.env.WEBSHIP_WAIT_LOOKUP;
  }
});

test('waitBudget: a length is kept 5 s below the step timeout', async () => {
  assert.strictEqual(helpers.waitBudget(world(null, { timeouts: { page: 120000 } }), 'page'), 40000);
});

test('waitBudget: an unknown kind fails with the kinds there are', async () => {
  await rejectsFriendly(Promise.resolve().then(() => helpers.waitBudget(world(null), 'slow')), /There is no wait length "slow"[\s\S]*lookup, step, page/, { page: false });
});

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, 'examples', decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(path.join(ROOT, 'examples')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const failed = [];
  for (const { name, fn } of cases) {
    const context = await browser.newContext({ baseURL: base });
    const page = await context.newPage();
    try {
      await fn(page, base);
      console.log(`  ok: ${name}`);
    } catch (e) {
      failed.push(name);
      console.log(`  FAILED: ${name}\n      ${String(e.message).split('\n').join('\n      ')}`);
    } finally {
      await context.close();
    }
  }
  await browser.close();
  server.close();
  if (failed.length) {
    console.error(`\nHelpers for step packs: ${failed.length} of ${cases.length} unit tests failed.`);
    process.exit(1);
  }
  console.log(`\nHelpers for step packs: ${cases.length} unit tests passed.`);
});
