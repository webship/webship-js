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
  exports: new Proxy({
    World: class {
      constructor(options) { this.parameters = (options && options.parameters) || {}; }
    },
  }, { get: (target, key) => (key in target ? target[key] : noop) }),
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
// uniqueValue, the [unique] token
// ---------------------------------------------------------------------------

test('uniqueValue: one value per World, another for the next one, lower-case letters and digits', async () => {
  const a = world(null);
  const b = world(null);
  const first = helpers.uniqueValue(a);
  assert.match(first, /^[a-z0-9]{10,}$/);
  assert.strictEqual(helpers.uniqueValue(a), first);
  assert.notStrictEqual(helpers.uniqueValue(b), first);
});

test('uniqueValue: the worker of a --parallel run is part of the value', async () => {
  const saved = process.env.CUCUMBER_WORKER_ID;
  try {
    process.env.CUCUMBER_WORKER_ID = '7';
    const w7 = helpers.uniqueValue(world(null));
    process.env.CUCUMBER_WORKER_ID = '8';
    const w8 = helpers.uniqueValue(world(null));
    assert.strictEqual(w7.length, w8.length);
    assert.notStrictEqual(w7, w8);
  } finally {
    if (saved === undefined) delete process.env.CUCUMBER_WORKER_ID; else process.env.CUCUMBER_WORKER_ID = saved;
  }
});

// ---------------------------------------------------------------------------
// failure: the error status of the page
// ---------------------------------------------------------------------------

test('failure: a page that answered with an error status says so on its Page line', async (page, base) => {
  await page.goto(`${base}/no-such-page.html`);
  const message = helpers.failure(page, 'The text "Welcome" was not found.', { hint: 'check the spelling.' }).message;
  assert.match(message, /^\s*Page: \S+\/no-such-page\.html \(the page answered 404\b/m);
});

test('failure: a page that answered 200, or an address the History API moved on, names no status', async (page, base) => {
  await page.goto(`${base}/fill-unreachable.html`);
  assert.doesNotMatch(helpers.failure(page, 'Missed.', { hint: 'x.' }).message, /answered/);
  await page.goto(`${base}/no-such-page.html`);
  await page.evaluate(() => history.pushState({}, '', '/elsewhere.html'));
  assert.doesNotMatch(helpers.failure(page, 'Missed.', { hint: 'x.' }).message, /answered/);
});

// ---------------------------------------------------------------------------
// smartSettle with requestsIdleFor (the AJAX wait)
// ---------------------------------------------------------------------------

test('smartSettle requestsIdleFor: ends with the requests while a message keeps counting down', async (page, base) => {
  await page.goto(`${base}/ajax-toast.html`);
  await page.click('#save');
  await page.locator('.toast').waitFor({ state: 'attached', timeout: helpers.waitBudget(world(null), 'lookup') });
  const started = Date.now();
  await helpers.smartSettle(page, 10000, { requestsIdleFor: 1500 });
  const took = Date.now() - started;
  assert.ok(took < 3500, `it waited ${took} ms, past the message's redraws`);
  assert.strictEqual(await page.locator('.toast').count(), 1, 'the message is gone: the settle waited for it to close');
});

test('smartSettle requestsIdleFor: still waits for a request a short timer starts', async (page, base) => {
  await page.route('**/ajax-toast.html?stock=1', async (route) => {
    const answer = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 2000)); // the slow server of the test
    await route.fulfill({ response: answer });
  });
  await page.goto(`${base}/ajax-toast.html`);
  await page.click('#load');
  await helpers.smartSettle(page, 10000, { requestsIdleFor: 1500 });
  assert.strictEqual(await page.locator('#stock').textContent(), '12 loaves in stock');
});

// ---------------------------------------------------------------------------
// waitBudget (#769)
// ---------------------------------------------------------------------------

test('waitBudget: the defaults are lookup 5 s, step 10 s, page 30 s, settle 1.5 s', async () => {
  assert.strictEqual(helpers.waitBudget(), 10000);
  assert.strictEqual(helpers.waitBudget(world(null), 'lookup'), 5000);
  assert.strictEqual(helpers.waitBudget(world(null), 'step'), 10000);
  assert.strictEqual(helpers.waitBudget(world(null), 'page'), 30000);
  assert.strictEqual(helpers.waitBudget(world(null), 'settle'), 1500);
});

test('waitBudget: the settle length comes from worldParameters.timeouts.settle, then WEBSHIP_WAIT_SETTLE', async () => {
  assert.strictEqual(helpers.waitBudget(world(null, { timeouts: { settle: 4000 } }), 'settle'), 4000);
  process.env.WEBSHIP_WAIT_SETTLE = '2500';
  try {
    assert.strictEqual(helpers.waitBudget(world(null, { timeouts: { settle: 4000 } }), 'settle'), 2500);
  } finally {
    delete process.env.WEBSHIP_WAIT_SETTLE;
  }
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
  await rejectsFriendly(Promise.resolve().then(() => helpers.waitBudget(world(null), 'slow')), /There is no wait length "slow"[\s\S]*lookup, step, page, settle/, { page: false });
});

// ---------------------------------------------------------------------------
// eventually and waitOut (#770)
// ---------------------------------------------------------------------------

const money = (text) => Number(String(text).replace(/[^0-9.-]/g, ''));

test('eventually: waits for a value read in Node and returns it', async (page) => {
  await page.goto('/helpers-wait.html');
  await page.getByRole('button', { name: 'Recalculate' }).click();
  const value = await helpers.eventually(world(page), () => page.locator('#total').textContent(), (text) => money(text) === 1234.5);
  assert.strictEqual(value, '$1,234.50');
});

test('eventually: needs no page', async () => {
  let reads = 0;
  const value = await helpers.eventually(world(undefined), () => { reads += 1; return reads; }, (n) => n >= 3);
  assert.strictEqual(value, 3);
});

test('eventually: a read that throws counts as "not yet"', async () => {
  let reads = 0;
  const value = await helpers.eventually(world(undefined), () => {
    reads += 1;
    if (reads < 3) throw new Error('not ready');
    return 'ready';
  }, (v) => v === 'ready');
  assert.strictEqual(value, 'ready');
});

test('eventually: a miss fails within the configured length, with the last value, the page and a hint', async (page) => {
  await page.goto('/helpers-wait.html');
  const started = Date.now();
  const message = await rejectsFriendly(helpers.eventually(world(page, { timeouts: { step: 1200 } }), () => page.locator('#total').textContent(), (text) => money(text) === 99, {
    message: 'The total did not become 99.',
    hint: 'recalculate it first: When I press "Recalculate"',
  }), /^The total did not become 99\.\n\s+Found: "\$0\.00" \(read for 1\.2 seconds\)\n\s+Page: .*helpers-wait\.html\n\s+Hint: recalculate it first/);
  const took = Date.now() - started;
  assert.ok(took >= 1100 && took < 4000, `it took ${took} ms for a length of 1200 ms:\n${message}`);
});

test('eventually: a read that keeps failing says so', async (page) => {
  await page.goto('/helpers-wait.html');
  await rejectsFriendly(helpers.eventually(world(page), () => { throw new Error('locator.textContent: Timeout 500ms exceeded.'); }, () => true, { timeout: 600 }),
    /Found: the value could not be read: the page took too long to respond/);
});

test('eventually: a failure without a page names none', async () => {
  const message = await rejectsFriendly(helpers.eventually(world(undefined), () => ({ files: 1 }), (v) => v.files === 2, { timeout: 300, message: 'The server did not list the new file.' }),
    /^The server did not list the new file\.\n\s+Found: \{"files":1\}/, { page: false });
  assert.doesNotMatch(message, /Page:/);
});

test('readUntil: returns the value that passed', async () => {
  let reads = 0;
  const value = await helpers.readUntil(world(undefined), () => { reads += 1; return reads; }, (n) => n >= 3);
  assert.strictEqual(value, 3);
});

test('readUntil: a miss returns the last value read within the length, without throwing', async (page) => {
  await page.goto('/helpers-wait.html');
  const started = Date.now();
  const value = await helpers.readUntil(world(page), () => page.locator('#total').textContent(), (text) => money(text) === 99, 700);
  const took = Date.now() - started;
  assert.strictEqual(value, '$0.00');
  assert.ok(took >= 600 && took < 3000, `it took ${took} ms for a length of 700 ms`);
});

test('readUntil: the length defaults to the configured step length', async () => {
  const started = Date.now();
  const value = await helpers.readUntil(world(undefined, { timeouts: { step: 500 } }), () => 'no', (v) => v === 'yes');
  const took = Date.now() - started;
  assert.strictEqual(value, 'no');
  assert.ok(took >= 400 && took < 2500, `it took ${took} ms for a step length of 500 ms`);
});

test('readUntil: a read that always throws gives undefined', async () => {
  const value = await helpers.readUntil(world(undefined), () => { throw new Error('not ready'); }, () => true, 300);
  assert.strictEqual(value, undefined);
});

test('waitOut: waits the length it is given', async (page) => {
  await page.goto('/helpers-wait.html');
  const started = Date.now();
  await helpers.waitOut(world(page), 700, 'the form time limit');
  const took = Date.now() - started;
  assert.ok(took >= 690 && took < 2000, `it took ${took} ms for 700 ms`);
});

test('waitOut: a length that is missing fails plainly', async (page) => {
  await page.goto('/helpers-wait.html');
  await rejectsFriendly(helpers.waitOut(world(page), undefined, 'the form time limit'), /^Could not wait out the form time limit: it has no length\.\n\s+Found: nothing/);
  await rejectsFriendly(helpers.waitOut(world(page), 'soon', 'the form time limit'), /Found: "soon"/);
});

// ---------------------------------------------------------------------------
// clickLocator and ifShown (#771)
// ---------------------------------------------------------------------------

const quick = (page) => world(page, { timeouts: { lookup: 800 } });

test('clickLocator: clicks the element through Playwright', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  await helpers.clickLocator(page, page.getByRole('toolbar').getByRole('button', { name: 'Save' }), 'Save', { world: quick(page) });
  assert.strictEqual(await page.locator('#draft-status').textContent(), 'Draft saved');
});

test('clickLocator: an element covered by another names what is on top', async (page) => {
  await page.goto('/helpers-click.html');
  await page.getByRole('dialog', { name: 'Welcome' }).waitFor({ state: 'visible' });
  await rejectsFriendly(helpers.clickLocator(page, page.getByRole('button', { name: 'Save' }), 'Save', { world: quick(page) }),
    /^Could not click "Save": another element is on top of it: div#welcome\[role=dialog\] "Welcome"\.\n\s+Page: .*helpers-click\.html\n\s+Hint: close what is on top first/);
});

test('clickLocator: a disabled element says it is disabled', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  await rejectsFriendly(helpers.clickLocator(page, page.getByRole('button', { name: 'Publish' }), 'Publish', { world: quick(page) }), /^Could not click "Publish": it is disabled\./);
});

test('clickLocator: a hidden element says it is hidden', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  await rejectsFriendly(helpers.clickLocator(page, page.locator('#archive'), 'Archive', { world: quick(page) }), /^Could not click "Archive": it is on the page but hidden\.\n[\s\S]*Hint: a control that shows on hover/);
});

test('clickLocator: nothing that matches says so within the lookup length', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  const started = Date.now();
  await rejectsFriendly(helpers.clickLocator(page, page.getByRole('button', { name: 'Print' }), 'Print', { world: quick(page) }), /^Could not click "Print": nothing on the page matches it\./);
  assert.ok(Date.now() - started < 3000, 'it did not keep to the lookup length');
});

test('clickLocator: several visible matches are listed', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  await rejectsFriendly(helpers.clickLocator(page, page.getByRole('button', { name: 'Edit' }), 'Edit', { world: quick(page) }), /^Could not click "Edit": 2 visible elements match it: button "Edit", button "Edit"\.\n[\s\S]*Hint: scope the locator/);
});

test('clickLocator: a button that shows on hover is clicked once its row is hovered', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  const row = page.getByRole('row').filter({ hasText: 'Beta' });
  await row.hover();
  await helpers.clickLocator(page, row.getByRole('button', { name: 'Delete' }), 'Delete', { world: quick(page) });
  assert.strictEqual(await page.getByRole('row').filter({ hasText: 'Beta' }).count(), 0);
});

test('clickLocator: a hint of the step wins over the hint of the cause', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  await rejectsFriendly(helpers.clickLocator(page, page.getByRole('button', { name: 'Publish' }), 'Publish', { world: quick(page), hint: 'save the draft first: When I save the draft' }), /Hint: save the draft first/);
});

test('ifShown: waits for an element that shows a moment later and acts on it', async (page) => {
  await page.goto('/helpers-click.html');
  const notice = page.getByRole('dialog', { name: 'Welcome' });
  const shown = await helpers.ifShown(notice, world(page), (match) => match.getByRole('button', { name: 'Close' }).click());
  assert.strictEqual(shown, true);
  assert.strictEqual(await notice.isVisible(), false);
});

test('ifShown: returns false when nothing shows within the length', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  let acted = false;
  const started = Date.now();
  const shown = await helpers.ifShown(page.getByRole('dialog', { name: 'Welcome' }), 700, async () => { acted = true; });
  assert.strictEqual(shown, false);
  assert.strictEqual(acted, false);
  const took = Date.now() - started;
  assert.ok(took >= 650 && took < 2500, `it took ${took} ms for 700 ms`);
});

test('ifShown: a length from the World is its lookup length', async (page) => {
  await page.goto('/helpers-click.html?welcome=off');
  const started = Date.now();
  assert.strictEqual(await helpers.ifShown(page.getByRole('dialog', { name: 'Welcome' }), quick(page)), false);
  assert.ok(Date.now() - started < 2500, 'it did not keep to the lookup length');
});

// ---------------------------------------------------------------------------
// typeLocator and chooseOption (#772)
// ---------------------------------------------------------------------------

test('typeLocator: a box drawn again when it takes the focus keeps what is typed (fill() loses it)', async (page) => {
  await page.goto('/helpers-typing.html');
  await page.getByLabel('Name').fill('Lost');
  await page.waitForFunction(() => document.getElementById('account-name').value === '');
  await page.goto('/helpers-typing.html');
  await helpers.typeLocator(page, page.getByLabel('Name'), 'Groceries', { world: world(page), name: 'Name', leave: 'Tab' });
  assert.strictEqual(await page.getByLabel('Name').inputValue(), 'Groceries');
});

test('typeLocator: expect checks what the box shows once it is left', async (page) => {
  await page.goto('/helpers-typing.html');
  await helpers.typeLocator(page, page.getByLabel('Balance'), '1234.5', { world: world(page), name: 'Balance', leave: 'Tab', expect: '1,234.50' });
  await helpers.typeLocator(page, page.getByLabel('Balance'), '7', { world: world(page), name: 'Balance', leave: 'Tab', expect: /^7\.00$/ });
});

test('typeLocator: an empty value empties the box', async (page) => {
  await page.goto('/helpers-typing.html');
  await helpers.typeLocator(page, page.getByLabel('Balance'), '12', { world: world(page), name: 'Balance' });
  await helpers.typeLocator(page, page.getByLabel('Balance'), '', { world: world(page), name: 'Balance' });
  assert.strictEqual(await page.getByLabel('Balance').inputValue(), '');
});

test('typeLocator: text that lands in another box fails with what the box holds and where the text went', async (page) => {
  await page.goto('/helpers-typing.html');
  await rejectsFriendly(helpers.typeLocator(page, page.getByLabel('Notes'), 'Weekly', { world: world(page, { timeouts: { lookup: 1000 } }), name: 'Notes' }),
    /^The field "Notes" does not hold "Weekly" after typing "Weekly"\.\n\s+Found: it holds "W" \(read for 1 second\); the focus moved to "Balance", which holds "eekly"\n\s+Page: .*helpers-typing\.html\n\s+Hint: the page draws the field again or moves the focus/);
});

test('typeLocator: a box that is not there says so within the lookup length', async (page) => {
  await page.goto('/helpers-typing.html');
  await rejectsFriendly(helpers.typeLocator(page, page.getByLabel('Currency'), 'EUR', { world: world(page, { timeouts: { lookup: 800 } }), name: 'Currency' }),
    /^Could not type into "Currency": nothing on the page matches it\./);
});

test('chooseOption: types, waits for the option a server sends, and picks it', async (page) => {
  await page.goto('/helpers-typing.html');
  await helpers.chooseOption(page, page.getByRole('combobox', { name: 'Category' }), 'Food', { world: world(page), name: 'Category', type: 'Fo' });
  assert.strictEqual(await page.locator('#category-result').textContent(), 'Category: Food');
  assert.strictEqual(await page.getByRole('combobox', { name: 'Category' }).inputValue(), 'Food');
});

test('chooseOption: an option the list does not offer lists the ones it does', async (page) => {
  await page.goto('/helpers-typing.html');
  await rejectsFriendly(helpers.chooseOption(page, page.getByRole('combobox', { name: 'Category' }), 'Football', { world: world(page, { timeouts: { lookup: 1500 } }), name: 'Category', type: 'Fo' }),
    /^"Category" offered no option "Football"\.\n\s+Found: the options "Food", "Fondue"\n[\s\S]*Hint: use the text of an option/);
});

test('chooseOption: a list that never opens says so', async (page) => {
  await page.goto('/helpers-typing.html');
  await rejectsFriendly(helpers.chooseOption(page, page.getByRole('combobox', { name: 'Category' }), 'Travel', { world: world(page, { timeouts: { lookup: 1500 } }), name: 'Category' }),
    /Found: no list of options opened/);
});

test('chooseOption: type null opens a popover list and picks from it', async (page) => {
  await page.goto('/helpers-typing.html');
  await helpers.chooseOption(page, page.getByRole('button', { name: 'Choose a payee' }), 'Landlord', {
    world: world(page), name: 'Payee', type: null, listbox: page.getByRole('listbox', { name: 'Payees' }),
  });
  assert.strictEqual(await page.locator('#payee-result').textContent(), 'Payee: Landlord');
});

// ---------------------------------------------------------------------------
// resolveUser (#773)
// ---------------------------------------------------------------------------

const accounts = {
  users: {
    editor: { username: 'ed', password: 'editor-pass', email: 'ed@example.com', roles: ['editor'] },
    reviewer: { password: 'reviewer-pass' },
  },
};

test('resolveUser: an account by its handle, every key of its entry kept', async () => {
  assert.deepStrictEqual(helpers.resolveUser(world(null, accounts), 'editor'), {
    handle: 'editor', username: 'ed', password: 'editor-pass', email: 'ed@example.com', roles: ['editor'],
  });
});

test('resolveUser: the username defaults to the handle', async () => {
  const user = helpers.resolveUser(world(null, accounts), 'reviewer');
  assert.strictEqual(user.username, 'reviewer');
  assert.strictEqual(user.password, 'reviewer-pass');
});

test('resolveUser: the env vars win over worldParameters.users', async () => {
  process.env.WEBSHIP_USER_EDITOR_PASSWORD = 'from-env';
  process.env.WEBSHIP_USER_EDITOR_USERNAME = 'editor2';
  try {
    const user = helpers.resolveUser(world(null, accounts), 'editor');
    assert.strictEqual(user.username, 'editor2');
    assert.strictEqual(user.password, 'from-env');
    assert.strictEqual(user.email, 'ed@example.com');
  } finally {
    delete process.env.WEBSHIP_USER_EDITOR_PASSWORD;
    delete process.env.WEBSHIP_USER_EDITOR_USERNAME;
  }
});

test('resolveUser: an account the env vars alone give', async () => {
  process.env.WEBSHIP_USER_SITE_MANAGER_PASSWORD = 'manager-pass';
  try {
    assert.deepStrictEqual(helpers.resolveUser(world(null, accounts), 'site-manager'), { handle: 'site-manager', username: 'site-manager', password: 'manager-pass' });
  } finally {
    delete process.env.WEBSHIP_USER_SITE_MANAGER_PASSWORD;
  }
});

test('resolveUser: an unknown handle lists the accounts and a near match, never a password', async (page) => {
  await page.goto('/helpers-login.html');
  const message = await rejectsFriendly(Promise.resolve().then(() => helpers.resolveUser(world(page, accounts), 'Editor')),
    /^There is no account "Editor" in worldParameters\.users\.\n\s+Found: the accounts "editor", "reviewer"\n\s+Page: .*helpers-login\.html\n\s+Hint: did you mean "editor"\? add it to worldParameters\.users in cucumber\.js \(\{ username, password \}\), or set WEBSHIP_USER_EDITOR_USERNAME and WEBSHIP_USER_EDITOR_PASSWORD\./);
  assert.doesNotMatch(message, /editor-pass|reviewer-pass/);
});

test('resolveUser: no accounts at all says so', async () => {
  await rejectsFriendly(Promise.resolve().then(() => helpers.resolveUser(world(null), 'admin')), /Found: no accounts: worldParameters\.users is empty/, { page: false });
});

// ---------------------------------------------------------------------------
// readRows (#774)
// ---------------------------------------------------------------------------

test('readRows: a table read by its column headers, white space collapsed, a field cell as its value', async (page) => {
  await page.goto('/helpers-table.html');
  const rows = await helpers.readRows(page.getByRole('table', { name: 'Orders' }));
  assert.strictEqual(rows.length, 3, 'the header row and the rows of the table inside a cell are not rows of the table');
  assert.deepStrictEqual(rows[0].cells, { Order: '1001', Customer: 'Ada Lovelace', Total: '$12.50', Status: 'Delivered', Note: 'Left at the door' });
  assert.deepStrictEqual(rows[1].values, ['1002', 'Alan Turing', '$1,234.50', 'Packing', '']);
  assert.match(rows[2].text, /^1003 Grace Hopper \$7\.00 Delivered/);
});

test('readRows: a grid of roles read by test id, an inner test id naming its cell', async (page) => {
  await page.goto('/helpers-table.html');
  const rows = await helpers.readRows(page.getByRole('grid', { name: 'Activity' }), { by: 'testid' });
  assert.deepStrictEqual(rows.map((r) => r.cells), [
    { date: '2026-12-01', payee: 'Landlord', amount: '-900.00' },
    { date: '2026-12-02', payee: 'Grocery store', amount: '-54.20' },
  ]);
});

test('readRows: a grid of roles read by header', async (page) => {
  await page.goto('/helpers-table.html');
  const rows = await helpers.readRows(page.getByRole('grid', { name: 'Activity' }));
  assert.deepStrictEqual(rows[1].cells, { Date: '2026-12-02', Payee: 'Grocery store', Amount: '-54.20' });
});

test('readRows: a list of plain divs read with a row selector and test ids', async (page) => {
  await page.goto('/helpers-table.html');
  const rows = await helpers.readRows(page.locator('#transactions'), { by: 'testid', row: '[data-testid="row"]' });
  assert.deepStrictEqual(rows.map((r) => r.cells), [
    { payee: 'Power company', amount: '-80.00' },
    { payee: 'Salary', amount: '2,500.00' },
  ]);
});

test('readRows: pairs with eventually to wait for a row', async (page) => {
  await page.goto('/helpers-table.html');
  await page.getByRole('button', { name: 'Ship order 1002' }).click();
  const table = page.getByRole('table', { name: 'Orders' });
  const rows = await helpers.eventually(world(page), () => helpers.readRows(table), (all) => all.some((r) => r.cells.Order === '1002' && r.cells.Status === 'Shipped'));
  assert.strictEqual(rows.length, 3);
});

test('readRows: no table fails plainly', async (page) => {
  await page.goto('/helpers-table.html');
  await rejectsFriendly(helpers.readRows(page.getByRole('table', { name: 'Invoices' })), /^No table or grid matches the locator, so no row could be read\.\n\s+Page: .*helpers-table\.html\n\s+Hint: wait for the table first/);
});

test('readRows: two visible tables are named', async (page) => {
  await page.goto('/helpers-table.html');
  await rejectsFriendly(helpers.readRows(page.getByRole('table')), /^2 visible tables match the locator: table "Orders", table "Parts of 1003"\.\n[\s\S]*Hint: scope the locator/);
});

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.js': 'text/javascript' };
// ---------------------------------------------------------------------------
// sendRequest (#846)
// ---------------------------------------------------------------------------

test('sendRequest: a text body goes out as written under a JSON Content-Type, malformed JSON too', async (page, base) => {
  const sent = await helpers.sendRequest(null, { method: 'POST', url: `${base}/__echo`, headers: { 'Content-Type': 'application/json' }, data: '{not valid json}' });
  assert.deepStrictEqual(sent.data, { type: 'application/json', body: '{not valid json}' });
});

test('sendRequest: a JSON text body keeps its own spacing', async (page, base) => {
  const sent = await helpers.sendRequest(null, { method: 'PUT', url: `${base}/__echo`, headers: { 'Content-Type': 'application/json' }, data: '{ "name": "Sample" }' });
  assert.deepStrictEqual(sent.data, { type: 'application/json', body: '{ "name": "Sample" }' });
});

test('sendRequest: a text body with no Content-Type still goes out as a form body', async (page, base) => {
  const sent = await helpers.sendRequest(null, { method: 'POST', url: `${base}/__echo`, data: 'name=Sample&role=editor' });
  assert.deepStrictEqual(sent.data, { type: 'application/x-www-form-urlencoded', body: 'name=Sample&role=editor' });
});

test('sendRequest: an object body is still sent as JSON', async (page, base) => {
  const sent = await helpers.sendRequest(null, { method: 'POST', url: `${base}/__echo`, data: { name: 'Sample' } });
  assert.deepStrictEqual(sent.data, { type: 'application/json', body: '{"name":"Sample"}' });
});

const server = http.createServer((req, res) => {
  // /__echo answers with the body it received, as it received it.
  if (req.url.startsWith('/__echo')) {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(JSON.stringify({ type: req.headers['content-type'] || '', body: Buffer.concat(chunks).toString('utf8') }));
    });
    return;
  }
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
    // A page as a scenario gets it: the context the World opens, with the
    // smart-wait init script the settle reads.
    const scenario = new helpers.PlaywrightWorld({ parameters: { launchUrl: base } });
    scenario.playwrightBrowser = browser;
    await scenario.openContext({ baseURL: base });
    const { context, page } = scenario;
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
