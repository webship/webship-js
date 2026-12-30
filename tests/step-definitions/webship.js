'use strict';

const { setWorldConstructor, World, Before, After, BeforeStep, AfterStep, setDefaultTimeout } = require('@cucumber/cucumber');
const playwright = require('playwright');
const playwrightConfig = require(require('path').join(process.cwd(), 'playwright.config'));
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// Output filter — strip noisy `✔ Before # ...` / `✔ After # ...` hook lines
// from cucumber-js's failure dump so tester-facing output stays focused on
// the failing step + hint. In a dry run (--dry-run or -d), also strip the
// pretty formatter's "- skipped" lines: every hook and every step of a dry
// run is skipped, and a line for each buries the "? undefined" and
// "✖ ambiguous" lines the dry run is for. Disable with
// WEBSHIP_FILTER_HOOK_LINES=off.
// ---------------------------------------------------------------------------
if (process.env.WEBSHIP_FILTER_HOOK_LINES !== 'off') {
  const HOOK_LINE = /^\s*[✔✖✗⚠?-]\s+(?:Before|After|BeforeStep|AfterStep)\b.*$/;
  const DRY_RUN = process.argv.slice(2).some((arg) => arg === '--dry-run' || arg === '-d');
  const SKIPPED_LINE = /^\s*-\s+skipped\s*$/;
  const plain = (line) => line.replace(/\x1b\[[0-9;]*m/g, '');
  const dropped = (line) => HOOK_LINE.test(plain(line)) || (DRY_RUN && SKIPPED_LINE.test(plain(line)));
  const wrap = (stream) => {
    const orig = stream.write.bind(stream);
    // The pretty formatter writes a line and its line break in two writes:
    // when a line is dropped, so is the line break that follows it.
    let dropLineBreak = false;
    stream.write = (chunk, encoding, cb) => {
      if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) {
        const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        const skipBreak = dropLineBreak && /^\r?\n$/.test(text);
        dropLineBreak = false;
        if (skipBreak || (!text.includes('\n') && text.trim() && dropped(text))) {
          dropLineBreak = !skipBreak;
          const done = typeof encoding === 'function' ? encoding : cb;
          if (typeof done === 'function') process.nextTick(done);
          return true;
        }
        const filtered = text
          .split('\n')
          .filter((line) => !dropped(line))
          .join('\n');
        return orig(filtered, encoding, cb);
      }
      return orig(chunk, encoding, cb);
    };
  };
  wrap(process.stdout);
  wrap(process.stderr);
}

// ===========================================================================
// Internal helpers (BBR smart settle, modal probes, selector + text utilities).
// Imported by every *.steps.js file via require('./webship'). Defined here
// rather than in a shared sub-module so there is a single, canonical entry
// point — `tests/step-definitions/webship.js`.
// ===========================================================================

/**
 * Shared shape of every Cucumber `this` (the World) at step time.
 *
 * @typedef {Object} WebshipWorld
 * @property {import('playwright').Page} [page]                  - Active page (set in Before hook).
 * @property {import('playwright').BrowserContext} [context]     - Active browser context.
 * @property {import('playwright').Browser} [browser]            - Active browser instance.
 * @property {import('playwright').FrameLocator} [frame]         - Active iframe scope (set by iframe steps).
 * @property {Object<string, string>} [__selectorsCss]           - Named CSS selectors (registry).
 * @property {Object<string, string>} [__selectorsXpath]         - Named XPath selectors (registry).
 * @property {Object} [parameters]                               - cucumber.js worldParameters.
 */

// ---------------------------------------------------------------------------
// BBR-style smart settle
//
// Behaviour-Based Robotics (BBR) principle: react to the environment, not
// the clock. smartSettle returns when the page is at the *edge* of activity,
// bounded by a budget so a runaway page cannot stall the run.
//
// The probe checks:
//   1. <body> attached
//   2. DOMContentLoaded fired
//   3. Playwright "networkidle" (500ms with no in-flight network)
//   4. window.__webshipAjaxCount === 0       (custom fetch/XHR counter)
//   5. no setTimeout due before the budget ends (window.__webshipTimersDueBy)
//   6. Date.now() - window.__webshipLastMutation >= quietMs (DOM-quiet)
//
// A timer due after the budget ends is no work a step should wait for: an
// app's hourly update check (SvelteKit 3 polls /_app/version.json from a
// one-hour setTimeout), a session timeout, an analytics heartbeat. Counting
// it held every step on such a page for its whole budget. Intervals are not
// counted at all: one never drains, so a page with a ticker would never
// settle.
//
// Steps 4/5/6 are evaluated atomically in one page-side probe, so a
// late-firing setTimeout that mutates the DOM re-arms the wait correctly.
// The probe is polled from Node (see pollPage), never from a timer inside the
// page: a poll that runs on the page's own setTimeout is counted by step 5 as
// a pending timer, so the probe would see itself and never pass.
// ---------------------------------------------------------------------------

/**
 * Smallest timeout worth handing to Playwright. Playwright reads `timeout: 0`
 * as "no timeout at all", so a spent budget must never reach it as a zero —
 * that is how a settle could wait forever instead of giving up.
 *
 * @type {number}
 */
const SETTLE_MIN_MS = 25;

/**
 * How far the page's clock is from Node's, in ms: the page's time minus Node's.
 *
 * A wait counts the timers due before its deadline, which Node sets, and the
 * page keeps each timer's due time by its own clock. On one machine the two
 * clocks agree; a browser on another machine (a remote endpoint) may keep
 * another time. So a wait reads the offset once and moves its deadline into
 * the page's time: the page's real clock (`window.__webshipNow`, the one the
 * due times are kept by), read halfway through the round trip. 0 when the
 * page cannot be read (it is between two documents).
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<number>}
 */
async function pageClockOffset(page) {
  try {
    const sent = Date.now();
    const pageNow = await page.evaluate(() => (typeof window.__webshipNow === 'function' ? window.__webshipNow() : Date.now()));
    const back = Date.now();
    return typeof pageNow === 'number' && Number.isFinite(pageNow) ? Math.round(pageNow - (sent + back) / 2) : 0;
  } catch {
    return 0;
  }
}

/**
 * Poll a page-side probe from Node until it returns a truthy value or the
 * budget is spent.
 *
 * Use this instead of `page.waitForFunction(..., { polling: <ms> })` for any
 * probe that reads `window.__webshipPendingTimers`. Interval polling inside
 * the page runs on the page's `setTimeout`, which the init script wraps to
 * count pending timers, so such a probe counts its own next poll: it can only
 * pass on its very first look, and waits out its whole timeout otherwise.
 *
 * A probe that throws (the page is navigating, the context was replaced) is
 * read as "not yet" and looked at again.
 *
 * @param {import('playwright').Page} page   - Page being probed.
 * @param {Function} probe                   - Runs in the page; truthy means done.
 * @param {*} arg                            - Single argument handed to the probe.
 * @param {number} timeout                   - Budget in ms.
 * @param {number} [interval=50]             - Pause between two looks, in ms.
 * @returns {Promise<boolean>} true when the probe passed inside the budget.
 */
async function pollPage(page, probe, arg, timeout, interval) {
  const pause = typeof interval === 'number' && interval > 0 ? interval : 50;
  const deadline = Date.now() + (typeof timeout === 'number' && timeout > 0 ? timeout : 0);
  for (;;) {
    let done = false;
    try { done = await page.evaluate(probe, arg); } catch { /* not ready yet */ }
    if (done) return true;
    if (Date.now() + pause >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
}

/**
 * Wait for the page to reach an "edge" of activity — DOM ready, network
 * idle, no pending AJAX or timers, and no DOM mutations for ≥250 ms.
 *
 * Each stage but the last gets a share of the budget rather than "whatever
 * is left", so a stage that can never resolve cannot starve the ones after
 * it. On a page with analytics, a chat widget or a self-rescheduling timer,
 * `networkidle` never arrives; capping it at half the budget keeps the AJAX /
 * pending-timer / DOM-quiet probe — the useful one — running. That probe is
 * the last stage, with nothing after it to starve: it gets everything the
 * earlier stages left, so a request or a timer of more than half the budget
 * is still waited for. A timer due after the budget ends is not counted.
 *
 * Returns within `timeout` ms even when nothing on the page ever settles.
 *
 * With `options.requestsIdleFor` (ms), the settle waits for the requests
 * alone: once no fetch or XHR has been in flight for that long (counted from
 * the end of the last one, and at least from the start of the settle, so a
 * request a short timer starts is still waited for), it ends, even while the
 * page keeps drawing (a message that counts down and closes itself) or a
 * timer is pending. A page that goes quiet sooner ends it sooner, as always.
 *
 * @param {import('playwright').Page} page    - Page being probed.
 * @param {number} [timeout]                  - Total budget in ms; default waitBudget(undefined, 'step') (10 s).
 * @param {Object} [options]
 * @param {number} [options.requestsIdleFor]  - End once no request has been in flight for this long (ms).
 * @returns {Promise<void>}
 */
async function smartSettle(page, timeout, options) {
  const total = typeof timeout === 'number' && timeout > 0 ? timeout : waitBudget(undefined, 'step');
  const idleFor = options && options.requestsIdleFor > 0 ? options.requestsIdleFor : 0;
  const started = Date.now();
  const deadline = started + total;

  // Milliseconds left in the budget. Never handed to Playwright directly: a
  // zero there means "no timeout", not "return immediately".
  const left = () => deadline - Date.now();

  // Run one stage with at most `share` of the original budget, and never more
  // than what is actually left. Returns false once the budget is spent, so the
  // caller stops instead of calling Playwright with a useless timeout.
  const stage = async (share, fn) => {
    const remaining = left();
    if (remaining < SETTLE_MIN_MS) return false;
    const budget = Math.max(SETTLE_MIN_MS, Math.min(remaining, Math.round(total * share)));
    try { await fn(budget); } catch { /* a stage timing out is not a failure */ }
    return left() >= SETTLE_MIN_MS;
  };

  if (!await stage(0.25, (t) => page.waitForSelector('body', { state: 'attached', timeout: t }))) return;
  if (!await stage(0.25, (t) => page.waitForLoadState('domcontentloaded', { timeout: t }))) return;
  if (!await stage(0.5, (t) => page.waitForLoadState('networkidle', { timeout: t }))) return;
  // The deadline in the page's time: the page compares it with the due times
  // of its timers (pageClockOffset).
  const offset = await pageClockOffset(page);
  await stage(1, async (t) => pollPage(
    page,
    ({ quietMs, until, idleFor, since }) => {
      const ajax = window.__webshipAjaxCount;
      const last = window.__webshipLastMutation;
      const now = typeof window.__webshipNow === 'function' ? window.__webshipNow() : Date.now();
      // Only the timers due before the budget ends: a later one is not work
      // to wait for (the timers wrapper keeps when each is due).
      const timers = typeof window.__webshipTimersDueBy === 'function' ? window.__webshipTimersDueBy(until) : window.__webshipPendingTimers;
      // Under a fake clock the page's timers are the clock's and run only
      // when it moves; the ones the probes count are the clock's own.
      const fakeClock = !!(window.Date && window.Date.isFake);
      if (typeof ajax === 'number' && ajax > 0) return false;
      if (idleFor > 0) {
        const idle = typeof window.__webshipAjaxIdleSince === 'number' ? window.__webshipAjaxIdleSince : 0;
        if (now - Math.max(idle, since) >= idleFor) return true;
      }
      if (!fakeClock && typeof timers === 'number' && timers > 0) return false;
      if (typeof last === 'number' && now - last < quietMs) return false;
      return true;
    },
    { quietMs: 250, until: deadline + offset, idleFor, since: started + offset },
    t
  ));
}

/**
 * Convenience alias for {@link smartSettle}. Kept for readability inside
 * navigation steps where "wait for page to load" reads more naturally.
 *
 * @param {import('playwright').Page} page
 * @param {number} [timeout]
 * @returns {Promise<void>}
 */
async function waitForPageLoad(page, timeout) {
  await smartSettle(page, timeout);
}

// ---------------------------------------------------------------------------
// Modal helpers — use the named "modal" selector from the registry, falling
// back to ARIA role + native <dialog>.
// ---------------------------------------------------------------------------
/**
 * Resolve the CSS selector that targets a modal dialog. Prefers a named
 * `modal` selector from the registry; otherwise falls back to ARIA + native.
 *
 * @param {WebshipWorld} world
 * @returns {string}
 */
function getModalSelector(world) {
  if (world && world.__selectorsCss && world.__selectorsCss['modal']) {
    return world.__selectorsCss['modal'];
  }
  return '[role="dialog"], dialog';
}

/**
 * Locator pointing at modal dialogs on the given page.
 *
 * @param {import('playwright').Page} page
 * @param {WebshipWorld} world
 * @returns {import('playwright').Locator}
 */
function getModalLocator(page, world) {
  return page.locator(getModalSelector(world));
}

/**
 * Wait until a modal is visible or hidden. Visibility is derived from
 * computed styles (display + visibility + opacity), which is more
 * reliable than `offsetParent` for fixed-position modal containers.
 *
 * @param {import('playwright').Page} page
 * @param {'visible'|'hidden'} state
 * @param {number} [timeout] - Default waitBudget(world, 'step') (10 s).
 * @param {WebshipWorld} world
 * @returns {Promise<void>}
 */
async function waitForModalState(page, state, timeout, world) {
  const sel = getModalSelector(world);
  const total = typeof timeout === 'number' && timeout > 0 ? timeout : waitBudget(world, 'step');
  if (state === 'visible') {
    await page.waitForFunction(
      (s) => Array.from(document.querySelectorAll(s)).some((el) => {
        const cs = window.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
      }),
      sel, { timeout: total }
    );
  } else {
    await page.waitForFunction(
      (s) => !Array.from(document.querySelectorAll(s)).some((el) => {
        const cs = window.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
      }),
      sel, { timeout: total }
    );
  }
}

/**
 * Return the first visible modal locator. Throws a friendly error with
 * remediation hints when no modal is on screen.
 *
 * @param {import('playwright').Page} page
 * @param {WebshipWorld} world
 * @returns {Promise<import('playwright').Locator>}
 */
async function findVisibleModal(page, world) {
  const all = getModalLocator(page, world);
  const count = await all.count();
  for (let i = 0; i < count; i++) {
    if (await all.nth(i).isVisible()) return all.nth(i);
  }
  const sel = getModalSelector(world);
  throw friendly(
    `No visible modal found.\n` +
    `  Selector tried: ${sel}\n` +
    `  Hint: did you "wait for the modal to appear" first?\n` +
    `  Or: register a custom "modal" CSS selector in tests/selectors/<preset>.json.`
  );
}

/**
 * Quick check — true when any element matching the modal selector is
 * visible per the same computed-style probe as `waitForModalState`.
 *
 * @param {import('playwright').Page} page
 * @param {WebshipWorld} world
 * @returns {Promise<boolean>}
 */
async function isAnyModalVisible(page, world) {
  const sel = getModalSelector(world);
  return page.evaluate((s) =>
    Array.from(document.querySelectorAll(s)).some((el) => {
      const cs = window.getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    }),
    sel
  );
}

// ---------------------------------------------------------------------------
// Resilient CSS selector builder.
// Honors id (#x), class (.x), or attribute selectors ([x]) verbatim.
// Otherwise tries id / class / name / data-testid / data-test-id / data-test
// / data-cy / aria-label / value / placeholder / title in priority order.
// ---------------------------------------------------------------------------
/**
 * Compose a CSS selector that tries multiple addressable attributes.
 * Verbatim selectors (`#id`, `.class`, `[attr]`) pass through untouched;
 * bare names fan out across `name`, `data-testid`, `aria-label`, etc.
 *
 * @param {string} attrValue - Value to match (e.g. `"submit-btn"`).
 * @param {string} [attr]    - Optional explicit attribute name; when given, returns `[attr="value" i]`.
 * @returns {string} CSS selector union.
 */
function buildSelector(attrValue, attr) {
  const hasASpace = attrValue.indexOf(' ');
  if ((attrValue.startsWith('#') || attrValue.startsWith('.') || attrValue.startsWith('[')) && hasASpace === -1) {
    return attrValue;
  }
  if (!attr && hasASpace === -1) {
    return (
      attrValue +
      ',#' + attrValue +
      ',.' + attrValue +
      ',[name="' + attrValue + '"]' +
      ',[data-testid="' + attrValue + '"]' +
      ',[data-test-id="' + attrValue + '"]' +
      ',[data-test="' + attrValue + '"]' +
      ',[data-cy="' + attrValue + '"]' +
      ',[aria-label="' + attrValue + '"]' +
      ',[value="' + attrValue + '"]' +
      ',[placeholder="' + attrValue + '"]' +
      ',[title="' + attrValue + '"]'
    );
  }
  if (!attr && hasASpace > -1) {
    return '[value="' + attrValue + '"],[placeholder="' + attrValue + '"],[aria-label="' + attrValue + '"],[title="' + attrValue + '"]';
  }
  return '[' + attr + '="' + attrValue + '" i]';
}

// Navigate to a URL with friendly errors. Tolerates Firefox / WebKit
// empty-response edge cases so a redirect to about:blank or a 204 does
// not crash the suite. All other failures rethrow with extra context
// (URL + likely cause).
/**
 * Resolve the value a step was given into the URL to request: an absolute
 * `http://` or `https://` URL is returned as written, anything else is a
 * path and is appended to the launch URL.
 *
 * @param {string} launchUrl
 * @param {string} url
 * @returns {string}
 */
function resolveUrl(launchUrl, url) {
  const value = url === undefined || url === null ? '' : String(url);
  if (/^https?:\/\//i.test(value)) return value;
  return (launchUrl || '') + value;
}

// Transport settings of the browser context that a request sent outside the
// browser session still has to follow: the HTTPS setting, the proxy and the
// client certificates. Nothing of the session itself (cookies, storage,
// credentials, extra headers) is in this list.
function transportOptions() {
  const from = playwrightConfig.contextOptions || {};
  const options = {};
  for (const key of ['ignoreHTTPSErrors', 'proxy', 'clientCertificates']) {
    if (from[key] !== undefined) options[key] = from[key];
  }
  return options;
}

function hasHeader(headers, name) {
  const wanted = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === wanted);
}

/**
 * Send an HTTP request with Playwright's request API and return the answer
 * as `{ status, statusText, headers, data, config }`: header names are in
 * lower case and `data` is the parsed JSON when the body is JSON, the body
 * text otherwise. A text body goes out as written, whatever its
 * Content-Type; an object goes out as JSON. No status code throws.
 *
 * `session: true` sends the request through the browser context, so it
 * shares the cookies, the credentials and the extra headers of the page.
 * `session: false` sends it from a request context of its own: no cookie of
 * the browser goes with it and none comes back into the browser. Both follow
 * the HTTPS setting of the browser context, so a self-signed or locally
 * issued certificate is accepted whenever the browser accepts it.
 *
 * @param {Object} world
 * @param {{method: string, url: string, headers?: Object, data?: *, session?: boolean}} request
 * @returns {Promise<{status: number, statusText: string, headers: Object, data: *, config: Object}>}
 */
async function sendRequest(world, { method, url, headers, data, session }) {
  const verb = String(method || 'GET').toUpperCase();
  const sent = Object.assign({}, headers || {});
  if (!hasHeader(sent, 'accept')) sent.Accept = 'application/json, text/plain, */*';
  const options = { method: verb, headers: sent, failOnStatusCode: false };
  if (data !== undefined && data !== null) {
    // A text body goes out as written, whatever its Content-Type: Playwright
    // would send a string that is not valid JSON under application/json as a
    // JSON string ("{not valid json}" in quotes), so a test of a malformed
    // body would never reach the server. An object is still sent as JSON.
    options.data = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    // A raw text body with no declared type goes out as a form body.
    if (typeof data === 'string' && !hasHeader(sent, 'content-type') && /^(POST|PUT|PATCH)$/.test(verb)) {
      sent['Content-Type'] = 'application/x-www-form-urlencoded';
    }
  }
  const shared = session && world && world.context ? world.context.request : null;
  const own = shared ? null : await playwright.request.newContext(transportOptions());
  try {
    const response = await (shared || own).fetch(url, options);
    const text = await response.text();
    let body = text;
    try { body = JSON.parse(text); } catch (e) { /* not JSON: keep the text */ }
    return {
      status: response.status(),
      statusText: response.statusText(),
      headers: response.headers(),
      data: body,
      config: { method: verb.toLowerCase(), url },
    };
  } finally {
    if (own) await own.dispose();
  }
}

/**
 * Navigate to a URL with friendly error messages for common failures
 * (server down, DNS, empty response). A load that Chromium aborts with
 * net::ERR_NETWORK_CHANGED (the network of the machine changed under it) is
 * tried once more, with a line in the log. All other errors rethrow with
 * preserved stack + extra context.
 *
 * @param {import('playwright').Page} page
 * @param {string} url
 * @returns {Promise<void>}
 */
async function gotoUrl(page, url) {
  try {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
    } catch (e) {
      // Chromium aborts every request in flight when the network of the
      // machine changes: a Docker network created or removed, as when another
      // DDEV project starts or stops on the same machine. The page load then
      // fails with net::ERR_NETWORK_CHANGED although the site is fine. It is
      // loaded once more, and the run says so; nothing else is retried.
      if (!/net::ERR_NETWORK_CHANGED/.test(String((e && e.message) || ''))) throw e;
      console.warn(`[webship-js] Loading "${url}" was aborted because the network of this machine changed (net::ERR_NETWORK_CHANGED, as when a Docker network starts or stops); loading it once more.`);
      await page.goto(url, { waitUntil: 'domcontentloaded' });
    }
  } catch (e) {
    const msg = e.message || '';
    // Empty response: harmless, swallow.
    if (/NS_ERROR_NET_EMPTY_RESPONSE|net::ERR_EMPTY_RESPONSE/.test(msg)) return;
    // Connection refused: server probably not running.
    if (/ECONNREFUSED|net::ERR_CONNECTION_REFUSED/.test(msg)) {
      throw friendly(
        `Could not reach "${url}".\n` +
        `  ${msg.split('\n')[0]}\n` +
        `  Hint: is your dev server running? Check LAUNCH_URL env var.`
      );
    }
    // DNS failure.
    if (/ERR_NAME_NOT_RESOLVED|NS_ERROR_UNKNOWN_HOST/.test(msg)) {
      throw friendly(
        `Could not resolve host for "${url}".\n` +
        `  ${msg.split('\n')[0]}\n` +
        `  Hint: double-check the hostname in LAUNCH_URL or your "Given I am on" path.`
      );
    }
    // Anything else — strip the stack trace too.
    throw friendly(`Failed to navigate to "${url}":\n  ${e.message}`);
  }
}

/**
 * The field a label names, when it names several elements: a page that keeps closed dialogs in its markup holds a copy
 * of a field in each of them, under the same label, and a person sees only the one that is shown.
 *
 * - Exactly one of them visible: that one.
 * - Two or more visible: those, which an action refuses as a strict match: a real ambiguity on the page.
 * - None visible: all of them, which an action refuses as hidden.
 *
 * One element, or none, is left as it is.
 *
 * @param {import('playwright').Locator} loc - The elements an exact label names.
 * @returns {Promise<import('playwright').Locator>}
 */
async function oneVisible(loc) {
  if (await loc.count() < 2) return loc;
  const visible = loc.filter({ visible: true });
  return await visible.count() > 0 ? visible : loc;
}

/**
 * Fill a form field located by label, placeholder, or `[name]`. Resolution
 * order: label → placeholder → name. The field may come a moment later (a
 * modal, a client-rendered form): the step waits for any of the three for the
 * lookup length (`waitBudget(world, 'lookup')`, 5 s by default). A label or a
 * placeholder that names several elements fills the one that is visible (see
 * oneVisible); of several fields with that name, the first visible one is
 * filled (a hidden copy in a closed menu is passed over). Throws a friendly
 * error when none match, suggesting the by-attr variant.
 *
 * @param {import('playwright').Page} page
 * @param {string} field - Label / placeholder / name.
 * @param {string} value - Value to type; null or undefined fills an empty value.
 * @param {WebshipWorld} [world] - The World of the step, to tell a name of the selector registry.
 * @param {Object} [options]
 * @param {import('playwright').Locator} [options.within] - Look only inside this element (a form, a dialog).
 * @param {string} [options.where] - How the step named that element, for the failure (` in the "Register" form`).
 * @returns {Promise<void>}
 */
async function fillField(page, field, value, world, options) {
  // An empty value in a step ("") reaches the definition as null: it means "".
  value = value === undefined || value === null ? '' : String(value);
  const root = (options && options.within) || page;
  const where = (options && options.where) || '';
  const byLabel = root.getByLabel(field, { exact: true });
  const byPlaceholder = root.getByPlaceholder(field, { exact: true });
  const byName = root.locator(`[name="${field}"]`);
  // Wait for the first of the three to be on the page; the order below still
  // decides which one is filled.
  const timeout = waitBudget(world, 'lookup');
  try {
    await byLabel.or(byPlaceholder).or(byName).first().waitFor({ state: 'attached', timeout });
  } catch (e) {
    if (!isTimeout(e)) throw failure(page, `Could not look for a field for "${field}".`, { hint: `${humanize(e)}.` });
  }
  if (await byLabel.count() > 0) {
    await fillLocator(page, await oneVisible(byLabel), value, field, world);
    return;
  }
  if (await byPlaceholder.count() > 0) {
    await fillLocator(page, await oneVisible(byPlaceholder), value, field, world);
    return;
  }
  if (await byName.count() > 0) {
    const visible = byName.filter({ visible: true });
    await fillLocator(page, (await visible.count() > 0 ? visible : byName).first(), value, field, world);
    return;
  }
  throw failure(page, `Could not find a field for "${field}"${where} after ${seconds(timeout)}.`, {
    hint: registeredNameHint(world, field, { withSelector: (selector) => `I fill in the field "${selector}" with "${value}"` }) ||
      `the step looks for a field whose label, placeholder or name is exactly "${field}", letter case included. For an id, a class or another attribute, use: I fill in "${field}" with "${value}" by attr`,
  });
}

/**
 * Fill the field a step found. A field that is hidden, disabled or read-only,
 * or that is not on the page, fails the step within the lookup length
 * (`waitBudget(world, 'lookup')`, 5 seconds by default) with what is wrong
 * with it, the page and a hint, instead of Playwright's raw timeout.
 *
 * @param {import('playwright').Page} page
 * @param {import('playwright').Locator} loc - The field.
 * @param {string} value - Value to type; null or undefined fills an empty value.
 * @param {string} name - How the step named the field, for the message.
 * @param {WebshipWorld} [world] - The World of the step, for its wait lengths.
 * @returns {Promise<void>}
 */
async function fillLocator(page, loc, value, name, world) {
  const text = value === undefined || value === null ? '' : String(value);
  const timeout = waitBudget(world, 'lookup');
  try {
    await loc.fill(text, { timeout });
    return;
  } catch (e) {
    let state = '';
    try {
      if (await loc.count() === 0) state = 'missing';
      else if (!(await loc.first().isVisible())) state = 'hidden';
      // The field is on the page: these read its state at once, and wait
      // only if it is drawn again meanwhile.
      else if (await loc.first().isDisabled({ timeout })) state = 'disabled';
      else if (!(await loc.first().isEditable({ timeout }))) state = 'read-only';
    } catch { /* the page changed while it was looked at */ }
    if (state === 'missing') {
      throw failure(page, `No field with "${name}" was found after ${seconds(timeout)}.`, {
        hint: 'by attribute the step reads the text as the attribute it names, else as an id, a class, a name, a test id, an aria-label, a value, a placeholder or a title; a text that starts with #, . or [ is a CSS selector.',
      });
    }
    if (state === 'hidden') {
      throw failure(page, `The field "${name}" is on the page but hidden, so it cannot be filled.`, {
        hint: 'a field that shows after an action can be filled once it is visible: wait for it first. A field hidden behind a rich-text editor is filled with: I fill in the WYSIWYG field "<name>" with the "<text>"',
      });
    }
    if (state === 'disabled' || state === 'read-only') {
      throw failure(page, `The field "${name}" is ${state}, so it cannot be filled.`, {
        hint: `a ${state} field keeps its value; to check it, use: the field "${name}" should have "${state}" state`,
      });
    }
    throw failure(page, `Could not fill the field "${name}".`, { hint: `${humanize(e)}.` });
  }
}

/**
 * Read text from a locator. Falls back to `textContent` when the element
 * is not an `<input>` / `<textarea>`.
 *
 * @param {import('playwright').Locator} locator
 * @returns {Promise<string>}
 */
async function getLocatorText(locator) {
  try {
    return await locator.inputValue();
  } catch {
    return await locator.textContent() || '';
  }
}

/**
 * Find the element a step names either by the text of its label or by a CSS
 * selector: the field of the label with that exact text and a `for`
 * attribute when the page has one, else the first element the selector
 * matches. Both are looked for together, so a selector does not wait for a
 * label that will never come.
 *
 * @param {import('playwright').Page} page - Page being probed.
 * @param {string} name                    - Label text or CSS selector.
 * @param {number} [timeout]               - How long to look, in ms; default waitBudget(undefined, 'lookup') (5 s).
 * @returns {Promise<import('playwright').Locator|null>} The element, or null when neither was found in time.
 */
async function locateByLabelOrSelector(page, name, timeout) {
  const length = typeof timeout === 'number' && timeout > 0 ? timeout : waitBudget(undefined, 'lookup');
  const labels = page.getByText(name, { exact: true });
  const find = async () => {
    const forIds = await labels.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('for'))).catch(() => []);
    const forId = forIds.find((id) => id);
    if (forId) return page.locator(`[id="${forId.replace(/["\\]/g, '\\$&')}"]`).first();
    // A label text is rarely a valid selector: an invalid one matches nothing.
    const bySelector = await page.locator(name).count().catch(() => 0);
    return bySelector > 0 ? page.locator(name).first() : null;
  };
  return (await readUntil({ page }, find, (loc) => !!loc, length)) || null;
}

// The package's own tests/assets/: read last, so that a file only the package
// ships keeps working.
const PACKAGE_ASSETS = path.join(__dirname, '..', 'assets');

/**
 * Find a file a step names by its name: an absolute path as written; a
 * relative one in the World's `assetsFolder` (the project's tests/assets/),
 * then as written from the project root, then in the package's own
 * tests/assets/. Fails plainly, with the paths tried, when none holds it.
 *
 * @param {WebshipWorld} world
 * @param {string} name - The file as the step gives it.
 * @returns {string} The absolute path of the file.
 */
function resolveAssetFile(world, name) {
  const fs = require('fs');
  const file = String(name === undefined || name === null ? '' : name).trim();
  const tried = path.isAbsolute(file)
    ? [file]
    : [...new Set([
      path.resolve((world && world.assetsFolder) || path.join(process.cwd(), 'tests', 'assets'), file),
      path.resolve(process.cwd(), file),
      path.resolve(PACKAGE_ASSETS, file),
    ])];
  const found = tried.find((candidate) => {
    try { return fs.statSync(candidate).isFile(); } catch { return false; }
  });
  if (found) return found;
  throw failure(world && world.page, `The file "${file}" was not found.`, {
    found: `nothing at ${tried.map((candidate) => path.relative(process.cwd(), candidate) || candidate).join(', ')}`,
    hint: 'put the file in the tests/assets/ folder of the project, or name it by its path from the project root.',
  });
}

/**
 * Left-pad a number with zeros to the requested width.
 *
 * @param {number} n
 * @param {number} width
 * @returns {string}
 */
function pad(n, width) {
  const s = String(n);
  return s.length >= width ? s : '0'.repeat(width - s.length) + s;
}

// ---------------------------------------------------------------------------
// Relative-date token resolver
//
// Replaces [relative:OFFSET] and [relative:OFFSET#FORMAT] tokens in step
// arguments before pattern matching. Resolution happens automatically via
// the BeforeStep hook registered below.
//
// OFFSET   any expression understood by parseRelativeOffset()
//          examples: "now", "-1 day", "+2 hours", "+1 week", "next monday"
// FORMAT   subset of date-fns-style tokens: YYYY, MM, DD, HH, mm, ss
//          examples: "YYYY-MM-DD", "DD/MM/YYYY HH:mm"
//
// Without FORMAT the resolved value is the Unix timestamp in seconds.
//
// Examples:
//   [relative:-1 day]              -> "1714867200"
//   [relative:-1 day#YYYY-MM-DD]   -> "2026-05-06"
// ---------------------------------------------------------------------------

const RELATIVE_TOKEN_RE = /\[relative:([^\]#]+)(?:#([^\]]+))?\]/g;

/**
 * Format a Date with a tiny token vocabulary (`YYYY`, `MM`, `DD`, `HH`,
 * `mm`, `ss`). Sufficient for typical step-arg date formats.
 *
 * @param {Date} date
 * @param {string} fmt
 * @returns {string}
 */
function formatRelativeDate(date, fmt) {
  return fmt
    .replace(/YYYY/g, date.getFullYear())
    .replace(/MM/g, pad(date.getMonth() + 1, 2))
    .replace(/DD/g, pad(date.getDate(), 2))
    .replace(/HH/g, pad(date.getHours(), 2))
    .replace(/mm/g, pad(date.getMinutes(), 2))
    .replace(/ss/g, pad(date.getSeconds(), 2));
}

/**
 * Parse a relative-date offset expression and return absolute ms.
 * Accepts `"now"`, `"+1 day"`, `"-2 hours"`, `"next monday"`, etc.
 *
 * @param {string} offset
 * @param {number} baseMs - Reference epoch in ms.
 * @returns {number} Resolved epoch in ms.
 */
function parseRelativeOffset(offset, baseMs) {
  const trimmed = offset.trim().toLowerCase();
  if (trimmed === 'now') return baseMs;

  const weekdayMatch = trimmed.match(/^(next|last)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/);
  if (weekdayMatch) {
    const direction = weekdayMatch[1] === 'next' ? 1 : -1;
    const target = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(weekdayMatch[2]);
    const d = new Date(baseMs);
    let diff = (target - d.getDay()) * direction;
    if (diff <= 0) diff += 7;
    d.setDate(d.getDate() + diff * direction);
    return d.getTime();
  }

  const m = trimmed.match(/^([+-]?\d+)\s*(second|minute|hour|day|week|month|year)s?$/);
  if (m) {
    const n = parseInt(m[1], 10);
    const unit = m[2];
    const d = new Date(baseMs);
    switch (unit) {
      case 'second': d.setSeconds(d.getSeconds() + n); break;
      case 'minute': d.setMinutes(d.getMinutes() + n); break;
      case 'hour':   d.setHours(d.getHours() + n); break;
      case 'day':    d.setDate(d.getDate() + n); break;
      case 'week':   d.setDate(d.getDate() + n * 7); break;
      case 'month':  d.setMonth(d.getMonth() + n); break;
      case 'year':   d.setFullYear(d.getFullYear() + n); break;
    }
    return d.getTime();
  }

  const parsed = Date.parse(offset);
  if (!Number.isNaN(parsed)) return parsed;

  throw new Error(`Cannot evaluate relative date offset: "${offset}"`);
}

/**
 * Resolve `[relative:OFFSET]` / `[relative:OFFSET#FORMAT]` tokens in any
 * string. Without `#FORMAT` the token expands to a Unix timestamp in
 * seconds; with it, to the formatted string.
 *
 * @param {string} value - Step argument that may contain tokens.
 * @param {number} [nowMs=Date.now()] - Reference epoch for resolution.
 * @returns {string} Value with tokens replaced.
 */
function resolveRelativeDate(value, nowMs) {
  if (typeof value !== 'string' || !value.includes('[relative:')) return value;
  const base = nowMs || Date.now();
  return value.replace(RELATIVE_TOKEN_RE, (_, offset, fmt) => {
    const ms = parseRelativeOffset(offset, base);
    if (fmt) return formatRelativeDate(new Date(ms), fmt);
    return String(Math.floor(ms / 1000));
  });
}

// ---------------------------------------------------------------------------
// The unique value of a scenario
//
// `[unique]` in a step argument is replaced by one value per scenario: the
// same in every step of the scenario, another one in the next scenario, in
// another worker of a --parallel run and in a retry. Use it where a value must
// not collide with one an earlier run or another worker made:
//
//   When I fill in "Email" with "tester-[unique]@example.com"
//   Then I should see "tester-[unique]@example.com"
//
// The value is lower-case letters and digits (it fits an e-mail address, a
// user name, a URL): the time in ms, the worker of a --parallel run and
// three random characters, in base 36.
// ---------------------------------------------------------------------------

const UNIQUE_TOKEN = '[unique]';

/**
 * The unique value of the scenario a World runs: made on the first call,
 * then the same for the rest of the scenario. A step pack's own step (or an
 * After hook that removes what the scenario made) reads the value the
 * `[unique]` token gave the scenario's steps.
 *
 * @param {WebshipWorld} world - The World of the scenario.
 * @returns {string} Lower-case letters and digits.
 */
function uniqueValue(world) {
  if (world && typeof world.__webshipUnique === 'string') return world.__webshipUnique;
  const worker = Number.parseInt(process.env.CUCUMBER_WORKER_ID, 10);
  const value = Date.now().toString(36) +
    (Number.isFinite(worker) && worker >= 0 ? worker.toString(36) : '') +
    crypto.randomBytes(4).readUInt32BE(0).toString(36).slice(-3).padStart(3, '0');
  if (world) world.__webshipUnique = value;
  return value;
}

/**
 * Resolve the tokens of a step argument: `[relative:…]` dates and the
 * scenario's `[unique]` value.
 *
 * @param {string} value
 * @param {WebshipWorld} [world]
 * @returns {string}
 */
function resolveTokens(value, world) {
  if (typeof value !== 'string') return value;
  let out = resolveRelativeDate(value);
  if (out.includes(UNIQUE_TOKEN)) out = out.split(UNIQUE_TOKEN).join(uniqueValue(world));
  return out;
}

// The words of a step as the feature file wrote them, before its tokens were
// resolved: a retried scenario runs the same step objects again, and resolves
// its tokens anew from these (a new [unique] value, the dates of now).
const AS_WRITTEN = new WeakMap();

function hasToken(value) {
  return typeof value === 'string' && (value.includes('[relative:') || value.includes(UNIQUE_TOKEN));
}

/**
 * Resolve the tokens of one part of a step (its text, its doc string, a cell),
 * always from the words as written.
 *
 * @param {Object} holder - The object that carries the text.
 * @param {string} key    - The key of the text in it.
 * @param {WebshipWorld} world
 */
function resolveIn(holder, key, world) {
  if (!holder || typeof holder[key] !== 'string') return;
  let written = AS_WRITTEN.get(holder);
  if (written === undefined) {
    if (!hasToken(holder[key])) return;
    written = holder[key];
    AS_WRITTEN.set(holder, written);
  }
  holder[key] = resolveTokens(written, world);
}

// BeforeStep hook — transform every string argument (and DataTable cells)
// in the current pickle step before the step definition runs.
BeforeStep(function (scope) {
  const step = scope && scope.pickleStep;
  if (!step) return;

  resolveIn(step, 'text', this);

  if (!step.argument) return;

  if (step.argument.docString) resolveIn(step.argument.docString, 'content', this);

  if (step.argument.dataTable && Array.isArray(step.argument.dataTable.rows)) {
    for (const row of step.argument.dataTable.rows) {
      if (!row || !Array.isArray(row.cells)) continue;
      for (const cell of row.cells) resolveIn(cell, 'value', this);
    }
  }
});

/**
 * Translate a raw Playwright / Node / HTTP error message into one short,
 * plain-English sentence aimed at non-coder testers. Falls back to a
 * cleaned-up first line of the original when no pattern matches.
 *
 * @param {Error|string} err
 * @returns {string}
 */
function humanize(err) {
  const msg = typeof err === 'string' ? err : (err && err.message) || '';
  const first = msg.split('\n')[0].trim();
  // A wait for a locator that ended without the locator ever resolving: Playwright writes the
  // same "Timeout …ms exceeded" as for a slow page, but its call log never says "locator resolved
  // to". Nothing on the page matched: say that, not that the page was slow.
  if (/Timeout\s+\d+ms\s+exceeded/i.test(first) && /waiting for (?:locator|get[A-Z]\w*)\(/.test(msg) && !/locator resolved to/i.test(msg)) {
    return 'nothing on the page matched within the wait';
  }
  // Common Playwright / Node patterns → plain English. What the element was doing comes before the
  // timeout it caused, so a hidden, covered or disabled element says so.
  const map = [
    [/strict mode violation/i,                            'the locator matched more than one element'],
    [/element is not visible/i,                           'the element is hidden or off-screen'],
    [/element is not attached/i,                          'the element was removed from the page'],
    [/element is not enabled/i,                           'the element is disabled'],
    [/element is outside of the viewport/i,               'the element is outside the visible area'],
    [/intercepts pointer events/i,                        'another element is on top of the target'],
    [/Timeout\s+\d+ms\s+exceeded/i,                       'the page took too long to respond'],
    [/locator\.(click|press|fill|hover|dblclick|tap|focus|dispatchEvent|scrollIntoViewIfNeeded)/i,
                                                          'the element could not be reached'],
    [/ECONNREFUSED|net::ERR_CONNECTION_REFUSED/i,         'the server is not running or refused the connection'],
    [/ERR_NAME_NOT_RESOLVED|NS_ERROR_UNKNOWN_HOST/i,      'the hostname could not be resolved'],
    [/ERR_HTTP_RESPONSE_CODE_FAILURE/i,                   'the page returned an HTTP error status'],
    [/ENOENT/i,                                           'the file could not be found'],
    [/EACCES|EPERM/i,                                     'the file is not readable or writable'],
    [/Invalid (regular expression|regex)/i,               'the regular expression is invalid'],
    [/Unexpected token|Unexpected end of JSON input/i,    'the JSON could not be parsed'],
    [/Target page, context or browser has been closed/i,  'the browser closed before the step finished'],
    [/page\.goto:/i,                                      'the page could not be opened'],
    [/frameLocator|content frame/i,                       'the iframe content was not ready'],
    [/Cookies? not found|Cookie .* not (set|found)/i,     'the cookie does not exist on this page'],
    [/setViewportSize/i,                                  'the viewport cannot be resized for this browser context'],
  ];
  for (const [re, plain] of map) {
    if (re.test(msg)) return plain;
  }
  // Strip noisy "Call log:" suffix common in Playwright errors.
  return first.replace(/^\w+\.\w+:\s*/, '').replace(/\s+Call log:.*$/i, '');
}

/**
 * Build a tester-friendly error.
 *
 * Three forms:
 *   1. `friendly(message)`                       — message becomes the stack.
 *   2. `friendly(message, err)`                  — appends "Why: <humanized>" + cleaned cause.
 *   3. `friendly({ action, target, hint, cause })` — builds a structured message.
 *
 * The Error's `.stack` is set to the rendered message, so cucumber-js does
 * not print a JS stack trace — only the lines we authored.
 *
 * @param {string|Object} input
 * @param {Error} [cause]
 * @returns {Error}
 */
function friendly(input, cause) {
  let body;
  if (typeof input === 'string') {
    body = input;
    if (cause) {
      body += `\n  Why: ${humanize(cause)}`;
    }
  } else if (input && typeof input === 'object') {
    const lines = [];
    if (input.action && input.target) lines.push(`Could not ${input.action} "${input.target}".`);
    else if (input.action)            lines.push(`Could not ${input.action}.`);
    else if (input.message)           lines.push(input.message);
    if (input.cause)                  lines.push(`  Why: ${humanize(input.cause)}`);
    if (input.hint)                   lines.push(`  Hint: ${input.hint}`);
    body = lines.join('\n');
  } else {
    body = String(input);
  }
  body = redactSecrets(body);
  const e = new Error(body);
  e.stack = body;
  return e;
}

/**
 * Shorten a text for a failure message: white space collapsed, cut at
 * `max` characters.
 *
 * @param {string} text
 * @param {number} [max=200]
 * @returns {string}
 */
function excerpt(text, max) {
  const limit = typeof max === 'number' && max > 0 ? max : 200;
  const clean = String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
  return clean.length > limit ? clean.slice(0, limit) + '…' : clean;
}

/**
 * Locator for the page when its text contains `text`, read the way the page
 * text steps (`I should see`, `I should not see`, `eventually I should see`)
 * read it: Playwright's text matching on `<body>`, letter case ignored, white
 * space collapsed, the text of hidden elements included, the text of
 * `<script>`, `<noscript>` and `<style>` left out. It matches nothing while
 * the text is not on the page, so `waitFor({ state: 'attached' })` waits for
 * the text to come and `waitFor({ state: 'detached' })` for it to go.
 *
 * @param {import('playwright').Page} page
 * @param {string} text
 * @returns {import('playwright').Locator}
 */
function pageTextLocator(page, text) {
  return page.locator('body').filter({ hasText: text === undefined || text === null ? '' : String(text) });
}

/**
 * The hint for a step that was given a name of the named-selector registry
 * where it reads a text, a label or a CSS selector: it does not read the
 * registry, so the name matched nothing. Names the bare-name step that reads
 * it, when there is one and the name fits it, and the same step with the
 * selector the name stands for. An empty string when `name` is not a
 * registered name, so a failure that has nothing to do with the registry
 * reads as before.
 *
 * @param {WebshipWorld} world
 * @param {string} name                              - The argument the step was given.
 * @param {Object} [forms]
 * @param {string} [forms.bare]                      - The bare-name step, "{name}" for the name.
 * @param {function(string): string} [forms.withSelector] - The step to use with the selector.
 * @returns {string}
 */
function registeredNameHint(world, name, forms) {
  const key = String(name === undefined || name === null ? '' : name).trim();
  if (!key || !world) return '';
  const css = world.__selectorsCss || {};
  const xpath = world.__selectorsXpath || {};
  let selector = null;
  if (Object.prototype.hasOwnProperty.call(css, key)) selector = css[key];
  else if (Object.prototype.hasOwnProperty.call(xpath, key)) selector = xpath[key].startsWith('xpath=') ? xpath[key] : `xpath=${xpath[key]}`;
  if (!selector) return '';
  const uses = [];
  if (forms && forms.bare && /^[a-zA-Z0-9 ,-]+$/.test(key)) uses.push(forms.bare.replace('{name}', key));
  if (forms && typeof forms.withSelector === 'function') uses.push(forms.withSelector(selector));
  return `"${key}" is a name of the selector registry (${selector}), but this step does not read the registry.` +
    (uses.length ? ` Use: ${uses.join(', or: ')}` : '');
}

/**
 * True when an error is Playwright giving up after its timeout, which in an
 * assertion means "what was looked for is not there".
 *
 * @param {Error} error
 * @returns {boolean}
 */
function isTimeout(error) {
  return !!error && (error.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(String(error.message || '')));
}

/**
 * Check or uncheck a checkbox, or select a radio button, the way a person
 * does. A toggle switch draws its slider over the checkbox (an invisible
 * input under a part of its own label), and a custom checkbox hides the input
 * and draws the box with its label: Playwright's check() then finds no way to
 * click the input and waits out its whole timeout. A person clicks the label,
 * and so does this when the input is hidden or covered by a part of its own
 * label; the control must then reach the asked state. Any other control is
 * checked by Playwright as before.
 *
 * @param {import('playwright').Locator} loc - The input (one element).
 * @param {boolean} wanted                   - true to check / select, false to uncheck.
 * @param {Object} [options]
 * @param {number} [options.timeout]         - For Playwright's check() / uncheck(), and for the control to reach the state after a label click (default waitBudget(world, 'lookup'), 5 s).
 * @param {WebshipWorld} [options.world]     - The World of the step, for its wait lengths.
 * @returns {Promise<void>}
 */
async function setChecked(loc, wanted, options) {
  const timeout = options && options.timeout;
  const world = options && options.world;
  await loc.waitFor({ state: 'attached', timeout });
  const label = (await loc.evaluateHandle((el) => {
    const own = (el.labels && el.labels[0]) || el.closest('label');
    if (!own) return null;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || style.display === 'none' || style.visibility === 'hidden') return own;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const at = el.getBoundingClientRect();
    const top = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
    return top && top !== el && !el.contains(top) && own.contains(top) ? own : null;
  })).asElement();
  if (!label) {
    await (wanted ? loc.check({ timeout }) : loc.uncheck({ timeout }));
    return;
  }
  if ((await loc.isChecked()) !== wanted) await label.click({ timeout });
  const reached = await readUntil(world, () => loc.isChecked(), (checked) => checked === wanted, timeout || waitBudget(world, 'lookup'));
  if (reached !== wanted) {
    throw new Error(`clicking its label left it ${wanted ? 'unchecked' : 'checked'}`);
  }
}

// ---------------------------------------------------------------------------
// Secrets in what a run prints
// ---------------------------------------------------------------------------

// The names of the query parameters whose value is a secret, matched without
// regard to case. A project adds its own in `javascript.redact`.
const SECRET_PARAMS = ['api_key', 'apikey', 'api-key', 'access_token', 'refresh_token', 'id_token', 'token', 'x-emby-token', 'auth', 'key', 'sig', 'signature', 'password', 'client_secret'];
const REDACTED = '…';
const escapeRe = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const redaction = { params: SECRET_PARAMS.slice(), paths: [] };

/**
 * Set what a run hides on top of the known secret query parameters: the
 * `javascript.redact` list of the worldParameters. An entry is the name of a
 * query parameter ("X-Plex-Token"), or `{ path: <RegExp or its source> }`, an
 * address pattern whose first group is a secret path segment
 * (`{ path: '/passwords/([^/]+)/edit' }`).
 *
 * @param {Array<string|{path: RegExp|string}>} [entries]
 */
function setRedaction(entries) {
  redaction.params = SECRET_PARAMS.slice();
  redaction.paths = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (typeof entry === 'string' && entry.trim()) redaction.params.push(entry.trim());
    else if (entry && entry.path) {
      try { redaction.paths.push(entry.path instanceof RegExp ? entry.path : new RegExp(entry.path)); }
      catch { /* not a pattern: left out */ }
    }
  }
}

/**
 * Hide the secrets of a text before it is printed or stored in a report: the
 * values of the secret query parameters, of an `Authorization` header
 * (`Bearer …`, `Basic …`) and of a `Token="…"`, and the secret path segments
 * the project named.
 *
 * @param {string} text
 * @returns {string}
 */
function redactSecrets(text) {
  if (typeof text !== 'string' || !text) return text;
  const names = redaction.params.map(escapeRe).join('|');
  let out = text.replace(new RegExp(`([?&;#])(${names})=([^&#\\s'"<>]+)`, 'gi'), `$1$2=${REDACTED}`);
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${REDACTED}`);
  out = out.replace(/\b(Token|token)="[^"]+"/g, `$1="${REDACTED}"`);
  for (const re of redaction.paths) {
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    out = out.replace(global, (whole, secret) => (secret ? whole.replace(secret, REDACTED) : whole));
  }
  return out;
}

/**
 * When the document a page shows answered with an error status (a 404, a
 * 500), the words that say so, for the Page line of a failure: a step after
 * `When I go to` on a broken page then names the cause, not only the text it
 * missed. Empty for a page that answered 2xx or 3xx, and once the address has
 * moved on (a link, the History API).
 *
 * @param {import('playwright').Page} page
 * @param {string} url - The page's address now.
 * @returns {string}
 */
function errorStatusNote(page, url) {
  const doc = page && page.__webshipDocument;
  if (!doc || !(doc.status >= 400)) return '';
  if (String(doc.url).split('#')[0] !== String(url).split('#')[0]) return '';
  return ` (the page answered ${doc.status}${doc.statusText ? ` ${doc.statusText}` : ''})`;
}

/**
 * Build the failure of an assertion for a tester: what was looked for, what
 * was found, the address of the page and a hint. No call log, no stack.
 *
 * @param {import('playwright').Page} page - Page the assertion ran on.
 * @param {string} message                 - What was expected and did not hold.
 * @param {Object} [details]
 * @param {string} [details.found]         - What was there instead.
 * @param {string} [details.hint]          - What to check or try next.
 * @returns {Error}
 */
function failure(page, message, details) {
  const lines = [message];
  const info = details || {};
  if (info.found !== undefined && info.found !== null) lines.push(`  Found: ${info.found}`);
  let url = '';
  try { url = page.url(); } catch { /* the page is gone */ }
  if (url) lines.push(`  Page: ${url}${errorStatusNote(page, url)}`);
  if (info.hint) lines.push(`  Hint: ${info.hint}`);
  return friendly(lines.join('\n'));
}

// ---------------------------------------------------------------------------
// Helpers for step packs
//
// What a pack's own steps need and should not write again: a configured wait
// length, waits that read in Node, a friendly click, typing as a person types,
// and readers. Each one is web-first, takes its lengths from the
// configuration, and fails through failure() / friendly().
// See docs/17-helpers-for-step-packs.md.
// ---------------------------------------------------------------------------

// The wait lengths of worldParameters.timeouts, in ms: `lookup` for an
// element a step is about to act on, `step` for what a step waits to see,
// `page` for a page to load, `settle` for the settle after an action step.
const WAIT_BUDGET = Object.freeze({
  lookup: 5000,
  step: 10000,
  page: 30000,
  settle: 1500,
});

// A wait ends this long before the step timeout, so its friendly failure is
// what the tester reads, not cucumber's "function timed out".
const WAIT_BUDGET_MARGIN_MS = 5000;

/**
 * The configured length of a wait, in ms. A pack passes it to every
 * `timeout:` of its steps instead of a literal.
 *
 * Read in this order: the env var `WEBSHIP_WAIT_<KIND>` (ms), then
 * `worldParameters.timeouts.<kind>` (ms), then the default (lookup 5 s,
 * step 10 s, page 30 s, settle 1.5 s). The length is kept at least 5 s below the step
 * timeout (`WEBSHIP_STEP_TIMEOUT`, 45 s), so the wait gives up first and its
 * friendly failure reaches the tester.
 *
 * @param {WebshipWorld} [world]          - The World of the step (its worldParameters).
 * @param {'lookup'|'step'|'page'|'settle'} [kind='step']
 * @returns {number} The length in ms.
 */
function waitBudget(world, kind) {
  const name = kind === undefined || kind === null ? 'step' : String(kind);
  if (!Object.prototype.hasOwnProperty.call(WAIT_BUDGET, name)) {
    throw friendly({
      message: `There is no wait length "${name}".`,
      hint: `the wait lengths are ${Object.keys(WAIT_BUDGET).join(', ')} (worldParameters.timeouts).`,
    });
  }
  const fromEnv = Number(process.env[`WEBSHIP_WAIT_${name.toUpperCase()}`]);
  const timeouts = world && world.parameters && world.parameters.timeouts;
  const fromConfig = timeouts ? Number(timeouts[name]) : NaN;
  const length = fromEnv > 0 ? fromEnv : fromConfig > 0 ? fromConfig : WAIT_BUDGET[name];
  const ceiling = Math.max(SETTLE_MIN_MS, STEP_TIMEOUT - WAIT_BUDGET_MARGIN_MS);
  return Math.round(Math.min(length, ceiling));
}

// A step whose length the scenario gives ("I wait 2 minutes", "within 60
// seconds") runs for that time, past the step timeout too (45 s,
// WEBSHIP_STEP_TIMEOUT): its definition takes OWN_LENGTH, which sets no
// cucumber time limit, and the step bounds itself with withinTimeLimit.
const OWN_LENGTH = { timeout: -1 };

// How long past its own length a step waits for a page that stopped answering.
const TIME_LIMIT_MARGIN_MS = 15000;

/**
 * Run the work of a step whose length the scenario gives, bounded by that
 * length plus a margin, so that a page that stopped answering ends the step
 * with a plain failure instead of hanging the run.
 *
 * @param {number} ms       - The length the scenario gave, in ms.
 * @param {string} what     - The step's work, for the failure ("The wait of 2 minutes").
 * @param {Function} work   - Returns the promise of the work.
 * @returns {Promise<*>} What the work returns.
 */
async function withinTimeLimit(ms, what, work) {
  const limit = ms + TIME_LIMIT_MARGIN_MS;
  let timer;
  const overdue = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(friendly(
      `${what} did not end: the page did not answer within ${Math.ceil(limit / 1000)} seconds.\n` +
      '  Hint: a script of the page may never return; open the page in a browser to see it.'
    )), limit);
  });
  try {
    return await Promise.race([Promise.resolve().then(work), overdue]);
  } finally {
    clearTimeout(timer);
  }
}

// Pause between two reads of eventually(): short against any wait length.
const EVENTUALLY_INTERVAL_MS = 100;

/**
 * Seconds for a message: "10 seconds", "1.5 seconds", "1 second".
 *
 * @param {number} ms
 * @returns {string}
 */
function seconds(ms) {
  const s = Math.round(ms / 100) / 10;
  return `${s} second${s === 1 ? '' : 's'}`;
}

/**
 * A value read by a helper, for the `Found:` line of a failure: a text in
 * quotes, anything else as JSON, both cut to a readable length.
 *
 * @param {*} value
 * @returns {string}
 */
function shown(value) {
  if (value === undefined) return 'nothing';
  if (typeof value === 'string') return `"${excerpt(value)}"`;
  try {
    return excerpt(JSON.stringify(value));
  } catch {
    return excerpt(String(value));
  }
}

/**
 * Wait until a value read in Node passes a check: an amount compared as a
 * number, a row matching a table of fields, a state a server API reports.
 * The web-first wait for what no locator can express.
 *
 * `read()` runs in Node (it may read the page through locators, call an API,
 * or need no page at all) and is read again until `test(value)` is truthy or
 * the length is spent. A read that throws counts as "not yet". The whole
 * wait is bounded by withinTimeLimit, so a read that never returns ends the
 * step plainly too.
 *
 * @param {WebshipWorld} world                     - The World of the step (its page and worldParameters).
 * @param {function(): *} read                     - Reads the value; may be async.
 * @param {function(*): boolean} test              - True when the value is the one waited for; may be async.
 * @param {Object} [options]
 * @param {number} [options.timeout]               - Length in ms; default waitBudget(world, 'step').
 * @param {string} [options.message]               - What did not happen, for the failure.
 * @param {string} [options.hint]                  - What to check or try next.
 * @param {function(*): string} [options.found]    - Shows the last value in the failure.
 * @returns {Promise<*>} The value that passed.
 */
async function eventually(world, read, test, options) {
  const o = options || {};
  const timeout = typeof o.timeout === 'number' && o.timeout > 0 ? o.timeout : waitBudget(world, 'step');
  const message = o.message || 'The value did not become the one waited for.';
  const page = world && world.page;
  return withinTimeLimit(timeout, `The wait "${message}"`, async () => {
    const deadline = Date.now() + timeout;
    let last;
    let error = null;
    for (;;) {
      try {
        last = await read();
        error = null;
        if (await test(last)) return last;
      } catch (e) {
        error = e;
      }
      if (Date.now() + EVENTUALLY_INTERVAL_MS >= deadline) break;
      await new Promise((resolve) => setTimeout(resolve, EVENTUALLY_INTERVAL_MS));
    }
    const found = error ? `the value could not be read: ${humanize(error)}` : (typeof o.found === 'function' ? o.found(last) : shown(last));
    throw failure(page, message, {
      found: `${found} (read for ${seconds(timeout)})`,
      hint: o.hint || `check the value the step expects; on a slow runner, raise worldParameters.timeouts.step (WEBSHIP_WAIT_STEP).`,
    });
  });
}

/**
 * Read a value until it passes a check or the length is spent, and return the
 * last value read either way: `eventually()` for a step that reports a miss
 * with its own message (what it found, which state the element was in).
 * A read that throws counts as "not yet"; when no read succeeded, the result
 * is undefined.
 *
 * @param {WebshipWorld} world                     - The World of the step (its page and worldParameters).
 * @param {function(): *} read                     - Reads the value; may be async.
 * @param {function(*): boolean} test              - True when the value is the one waited for.
 * @param {number} [timeout]                       - Length in ms; default waitBudget(world, 'step').
 * @returns {Promise<*>} The value that passed, else the last value read.
 */
async function readUntil(world, read, test, timeout) {
  let last;
  try {
    return await eventually(world, async () => (last = await read()), test, { timeout });
  } catch {
    // The length is spent: the caller reports the last value.
    return last;
  }
}

/**
 * Wait out a delay the app itself requires: an anti-spam form time limit, a
 * rate limit between two requests. The one wall-clock wait a step may make.
 * The step's words say it waits ("I wait out the form time limit"), and the
 * length comes from the configuration, never from a literal.
 *
 * A length past the step timeout (45 s, WEBSHIP_STEP_TIMEOUT) needs a step
 * defined with OWN_LENGTH.
 *
 * @param {WebshipWorld} world - The World of the step.
 * @param {number} ms          - The length the app requires, from the configuration.
 * @param {string} what        - What is waited out, for the failure ("the form time limit").
 * @returns {Promise<void>}
 */
async function waitOut(world, ms, what) {
  const length = Number(ms);
  if (!(length > 0) || !Number.isFinite(length)) {
    throw failure(world && world.page, `Could not wait out ${what}: it has no length.`, {
      found: shown(ms),
      hint: 'give the length the app requires from the configuration (a key of the worldParameters of the pack, or its env var), in milliseconds.',
    });
  }
  await withinTimeLimit(length, `The wait for ${what}`, () => new Promise((resolve) => setTimeout(resolve, length)));
}

/**
 * How a failure names the elements of a locator: tag, id or first class,
 * role, and the start of their text or aria-label ('div#welcome[role=dialog]
 * "Welcome"'). Read in the page in one call; written out in the evaluate so
 * that a page whose content security policy forbids eval still runs it.
 *
 * @param {import('playwright').Locator} loc
 * @param {number} [max=5] - How many to name.
 * @returns {Promise<string[]>}
 */
function describeElements(loc, max) {
  return loc.evaluateAll((nodes, limit) => nodes.slice(0, limit).map((node) => {
    const tag = node.tagName.toLowerCase();
    const id = node.id ? `#${node.id}` : '';
    const cls = !id && typeof node.className === 'string' && node.className.trim() ? `.${node.className.trim().split(/\s+/)[0]}` : '';
    const role = node.getAttribute('role');
    const name = node.getAttribute('aria-label') || (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
    const text = name ? ` "${name.length > 40 ? `${name.slice(0, 40)}…` : name}"` : '';
    return `${tag}${id}${cls}${role ? `[role=${role}]` : ''}${text}`;
  }), typeof max === 'number' && max > 0 ? max : 5);
}

// How long a failure looks at the element it describes: it is on the page
// already, so this only guards against one that went while it was looked at.
const DIAGNOSE_MS = 1000;

/**
 * Why an element cannot be clicked or typed into, the way a person would say
 * it: nothing matches it, several visible elements match it (listed), it is
 * hidden, it is disabled, or another element is on top of it (named). null
 * when nothing stands in the way, or the page changed while it was looked at.
 *
 * @param {import('playwright').Locator} loc
 * @returns {Promise<{why: string, hint: string}|null>}
 */
async function whyNotActionable(loc) {
  try {
    const count = await loc.count();
    if (count === 0) {
      return { why: 'nothing on the page matches it', hint: 'check the name, letter case included; an element that shows after an action is there once that action is done.' };
    }
    const visible = loc.filter({ visible: true });
    const shownCount = await visible.count();
    if (shownCount > 1) {
      const names = await describeElements(visible);
      return { why: `${shownCount} visible elements match it: ${names.join(', ')}`, hint: 'scope the locator to the region a person looks at (a row, a dialog, a toolbar) so that one is left.' };
    }
    if (shownCount === 0) {
      return { why: count > 1 ? `the ${count} elements that match it are hidden` : 'it is on the page but hidden', hint: 'a control that shows on hover is reached by hovering its row first; one that shows after an action, once that action is done.' };
    }
    if (await visible.isDisabled({ timeout: DIAGNOSE_MS })) {
      return { why: 'it is disabled', hint: 'it is enabled by what the page asks first: a required field, a choice, a saved change.' };
    }
    // What is on top of its middle, named the way describeElements names it.
    const cover = await visible.evaluate((el) => {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) return null;
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (!top || top === el || el.contains(top)) return null;
      let node = top;
      // The largest part of the page that holds it and not the target: the
      // notice, not its Close button.
      while (node.parentElement && node.parentElement !== document.body && !node.parentElement.contains(el)) node = node.parentElement;
      const tag = node.tagName.toLowerCase();
      const id = node.id ? `#${node.id}` : '';
      const cls = !id && typeof node.className === 'string' && node.className.trim() ? `.${node.className.trim().split(/\s+/)[0]}` : '';
      const role = node.getAttribute('role');
      const name = node.getAttribute('aria-label') || (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
      const text = name ? ` "${name.length > 40 ? `${name.slice(0, 40)}…` : name}"` : '';
      return `${tag}${id}${cls}${role ? `[role=${role}]` : ''}${text}`;
    }, null, { timeout: DIAGNOSE_MS });
    if (cover) {
      return { why: `another element is on top of it: ${cover}`, hint: 'close what is on top first (a notice, a banner, an open menu); ifShown() closes one that shows only sometimes.' };
    }
  } catch { /* the page changed while it was looked at */ }
  return null;
}

/**
 * Click an element a step located, the way a person does, with a friendly
 * failure. Takes the one visible match when the locator names hidden copies
 * too (oneVisible), clicks through Playwright's actionability (visible,
 * stable, enabled, not covered; no in-page click), and waits for the lookup
 * length of the configuration. On a failure it says why: nothing matches,
 * several visible elements match (listed), hidden, disabled, or which
 * element is on top of it.
 *
 * A control that shows on hover is reached as a person reaches it: hover its
 * row first, then click it; Playwright's click keeps the pointer there.
 *
 * @param {import('playwright').Page} page
 * @param {import('playwright').Locator} loc     - The element to click.
 * @param {string} name                          - How the step names it, for the message.
 * @param {Object} [options]
 * @param {WebshipWorld} [options.world]         - For the configured length.
 * @param {number} [options.timeout]             - Length in ms; default waitBudget(world, 'lookup').
 * @param {'left'|'right'|'middle'} [options.button]
 * @param {Array<string>} [options.modifiers]    - 'Shift', 'ControlOrMeta', …
 * @param {string} [options.hint]                - What to try next, in place of the hint of the cause.
 * @returns {Promise<void>}
 */
async function clickLocator(page, loc, name, options) {
  const o = options || {};
  const timeout = typeof o.timeout === 'number' && o.timeout > 0 ? o.timeout : waitBudget(o.world, 'lookup');
  const target = await oneVisible(loc);
  try {
    await target.click({ timeout, button: o.button, modifiers: o.modifiers });
  } catch (e) {
    const reason = await whyNotActionable(target);
    throw failure(page, `Could not click "${name}": ${reason ? reason.why : humanize(e)}.`, {
      hint: o.hint || (reason ? reason.hint : 'wait for what the click needs first, or scope the locator to the region a person looks at.'),
    });
  }
}

/**
 * Act on an element only if it shows: a welcome notice, a tour, a cookie
 * banner that some runs show and some do not. Waits for a visible match for
 * a bounded length (a number in ms, or the World, for its lookup length),
 * then runs `action(match)` and returns true; returns false when nothing
 * showed in time. Use it instead of `count()` (a notice that shows a moment
 * later is missed), `isVisible({ timeout })` (Playwright ignores the timeout)
 * or a swallowed `.catch(() => {})`.
 *
 * @param {import('playwright').Locator} loc               - The optional element.
 * @param {number|WebshipWorld} lengthOrWorld               - Length in ms, or the World (waitBudget(world, 'lookup')).
 * @param {function(import('playwright').Locator): Promise<*>} [action] - Runs on the visible match.
 * @returns {Promise<boolean>} true when it showed (and the action ran).
 */
async function ifShown(loc, lengthOrWorld, action) {
  const timeout = typeof lengthOrWorld === 'number' && lengthOrWorld > 0 ? lengthOrWorld : waitBudget(lengthOrWorld, 'lookup');
  const match = loc.filter({ visible: true }).first();
  try {
    await match.waitFor({ state: 'visible', timeout });
  } catch (e) {
    if (isTimeout(e)) return false;
    throw failure(loc.page(), 'Could not look for an element that shows only sometimes.', {
      found: humanize(e),
      hint: 'the page changed or closed while it was looked at; wait for the page first.',
    });
  }
  if (typeof action === 'function') await action(match);
  return true;
}

/**
 * Type into a box the way a person types: click it, let the page settle (a
 * box that is drawn again when it takes the focus is drawn by then), select
 * what it holds, type the value key by key, leave it with a key (Tab,
 * Enter, Escape) or not at all, then wait web-first until the box holds the
 * value. For a box that re-renders while it takes the focus (a controlled
 * input of a script framework), where fill() sets a value the next render
 * resets or the text lands in the box that had the focus. No value setter,
 * no retry loop.
 *
 * On a miss it says what the box holds and, when the text went into another
 * box, which one.
 *
 * @param {import('playwright').Page} page
 * @param {import('playwright').Locator} loc         - The box.
 * @param {string} value                             - What to type; "" empties the box.
 * @param {Object} [options]
 * @param {WebshipWorld} [options.world]             - For the configured lengths.
 * @param {string} [options.name]                    - How the step names the box, for the message.
 * @param {string|null} [options.leave]              - Key that leaves the box: 'Tab', 'Enter', 'Escape'; none by default.
 * @param {string|RegExp|false} [options.expect]     - What the box should hold after; default the value, false to skip (a box that goes away).
 * @param {number} [options.timeout]                 - Length in ms; default waitBudget(world, 'lookup').
 * @param {string} [options.hint]                    - What to try next, for the failure.
 * @returns {Promise<void>}
 */
async function typeLocator(page, loc, value, options) {
  const o = options || {};
  const text = value === undefined || value === null ? '' : String(value);
  const name = o.name || 'the field';
  const timeout = typeof o.timeout === 'number' && o.timeout > 0 ? o.timeout : waitBudget(o.world, 'lookup');
  const box = await oneVisible(loc);
  try {
    await box.click({ timeout });
    await smartSettle(page, timeout);
    await box.press('ControlOrMeta+a', { timeout });
    if (text) await box.pressSequentially(text, { timeout });
    else await box.press('Delete', { timeout });
    if (o.leave) await page.keyboard.press(o.leave);
  } catch (e) {
    const reason = await whyNotActionable(box);
    throw failure(page, `Could not type into "${name}": ${reason ? reason.why : humanize(e)}.`, {
      hint: o.hint || (reason ? reason.hint : 'wait for what opens the field first.'),
    });
  }
  if (o.expect === false) return;
  const wanted = o.expect === undefined || o.expect === null ? text : o.expect;
  const holds = (held) => typeof held === 'string' && (wanted instanceof RegExp ? wanted.test(held) : held === String(wanted));
  const read = async () => ((await box.count()) ? getLocatorText(box.first()) : undefined);
  try {
    await eventually({ page, parameters: o.world && o.world.parameters }, read, holds, {
      timeout,
      message: `The field "${name}" does not hold ${wanted instanceof RegExp ? String(wanted) : `"${wanted}"`} after typing "${text}".`,
      found: (held) => (held === undefined ? 'the field is gone from the page' : `it holds "${excerpt(held)}"`),
      hint: o.hint || 'the page draws the field again or moves the focus while it is typed into: wait for what opens the field first, then type.',
    });
  } catch (e) {
    // Where the text went instead, for the message.
    let elsewhere = '';
    if (text) {
      const target = (await box.count()) ? await box.first().elementHandle({ timeout: DIAGNOSE_MS }).catch(() => null) : null;
      elsewhere = await page.evaluate(([own, typed]) => {
        const named = (el) => (el.labels && el.labels[0] && el.labels[0].textContent.trim()) || el.getAttribute('aria-label') || el.name || el.id || el.tagName.toLowerCase();
        const boxes = Array.from(document.querySelectorAll('input, textarea'));
        const whole = boxes.find((el) => el !== own && el.value.includes(typed));
        if (whole) return `the text went into "${named(whole)}"`;
        const focused = document.activeElement;
        if (focused && focused !== own && boxes.includes(focused) && focused.value) {
          return `the focus moved to "${named(focused)}", which holds "${focused.value.slice(0, 60)}"`;
        }
        return '';
      }, [target, text]).catch(() => '');
      if (target) await target.dispose().catch(() => {});
    }
    if (elsewhere) e.message = e.stack = e.message.replace(/^(\s+Found: .*)$/m, `$1; ${elsewhere}`);
    throw e;
  }
}

/**
 * Pick an option of an autocomplete, a combobox or a popover list: type into
 * the box (typeLocator) or, with `type: null`, only click it to open the
 * list; wait for the option a person reads (`getByRole('option', { name })`)
 * and click it (clickLocator). On a miss it lists the options the list
 * offered, or says that no list opened.
 *
 * @param {import('playwright').Page} page
 * @param {import('playwright').Locator} input       - The box to type into, or the control that opens the list.
 * @param {string} value                             - The option's text.
 * @param {Object} [options]
 * @param {WebshipWorld} [options.world]             - For the configured lengths.
 * @param {string} [options.name]                    - How the step names the list, for the message.
 * @param {string|null} [options.type]               - What to type; default the value; null types nothing and clicks the input.
 * @param {string|RegExp|false} [options.expect]     - What the box should hold after typing; default starts with what was typed.
 * @param {import('playwright').Locator} [options.listbox] - Where the options are; default the page.
 * @param {boolean} [options.exact=true]             - The option's whole text, or a part of it.
 * @param {number} [options.timeout]                 - Length in ms; default waitBudget(world, 'lookup').
 * @param {string} [options.hint]                    - What to try next, for the failure.
 * @returns {Promise<void>}
 */
async function chooseOption(page, input, value, options) {
  const o = options || {};
  const name = o.name || 'the list';
  const timeout = typeof o.timeout === 'number' && o.timeout > 0 ? o.timeout : waitBudget(o.world, 'lookup');
  if (o.type === null) {
    await clickLocator(page, input, name, { world: o.world, timeout, hint: o.hint });
  } else {
    const typed = o.type === undefined ? String(value) : String(o.type);
    const startsWith = new RegExp(`^${typed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    await typeLocator(page, input, typed, { world: o.world, name, timeout, hint: o.hint, expect: o.expect === undefined ? startsWith : o.expect });
  }
  const scope = o.listbox || page;
  const option = scope.getByRole('option', { name: value, exact: o.exact !== false }).filter({ visible: true });
  try {
    await option.first().waitFor({ state: 'visible', timeout });
  } catch (e) {
    if (!isTimeout(e)) throw failure(page, `Could not look for the option "${value}" of "${name}".`, { found: humanize(e), hint: 'the page changed or closed while it was looked at.' });
    const offered = await scope.getByRole('option').filter({ visible: true }).allInnerTexts().catch(() => []);
    throw failure(page, `"${name}" offered no option "${value}".`, {
      found: offered.length ? `the options ${offered.slice(0, 10).map((t) => `"${excerpt(t, 60)}"`).join(', ')}${offered.length > 10 ? ', …' : ''}` : 'no list of options opened',
      hint: o.hint || (offered.length ? 'use the text of an option as the list shows it, letter case included.' : 'type what makes the list open, or open it first; a list that loads from a server shows once it has loaded.'),
    });
  }
  await clickLocator(page, option, value, { world: o.world, timeout, hint: o.hint });
}

/**
 * An account of `worldParameters.users`, by the handle a step names it with
 * (`When I log in as "editor"`): `{ handle, username, password, … }`, with
 * every other key of its entry (email, roles) kept.
 *
 * Read in this order: the env vars `WEBSHIP_USER_<HANDLE>_USERNAME` and
 * `WEBSHIP_USER_<HANDLE>_PASSWORD` (the handle in capitals, other characters
 * as `_`), then the entry of `worldParameters.users`; the username defaults
 * to the handle. A handle with neither fails with the handles there are and
 * a near match. A password is never printed.
 *
 * @param {WebshipWorld} world
 * @param {string} handle
 * @returns {{handle: string, username: string, password: (string|undefined)}}
 */
function resolveUser(world, handle) {
  const key = String(handle === undefined || handle === null ? '' : handle).trim();
  const users = (world && world.parameters && world.parameters.users) || {};
  const prefix = `WEBSHIP_USER_${key.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_`;
  const fromEnv = (field) => {
    const v = process.env[prefix + field];
    return v === undefined || v === '' ? undefined : v;
  };
  const listed = key && Object.prototype.hasOwnProperty.call(users, key);
  if (!listed && fromEnv('USERNAME') === undefined && fromEnv('PASSWORD') === undefined) {
    const known = Object.keys(users);
    const near = known.find((h) => h.toLowerCase() === key.toLowerCase())
      || known.find((h) => key && (h.toLowerCase().includes(key.toLowerCase()) || key.toLowerCase().includes(h.toLowerCase())));
    throw failure(world && world.page, `There is no account "${key}" in worldParameters.users.`, {
      found: known.length ? `the accounts ${known.map((h) => `"${h}"`).join(', ')}` : 'no accounts: worldParameters.users is empty',
      hint: (near ? `did you mean "${near}"? ` : '') +
        `add it to worldParameters.users in cucumber.js ({ username, password }), or set ${prefix}USERNAME and ${prefix}PASSWORD.`,
    });
  }
  const entry = (listed && users[key] && typeof users[key] === 'object') ? users[key] : {};
  return Object.assign({}, entry, {
    handle: key,
    username: fromEnv('USERNAME') || entry.username || key,
    password: fromEnv('PASSWORD') !== undefined ? fromEnv('PASSWORD') : entry.password,
  });
}

/**
 * Read a table or a grid as a person reads it: rows of named cells. One read
 * of the page, for a step that checks "the list should show a row with …";
 * pair it with eventually() to wait for the row.
 *
 * The locator names a `<table>`, an element with `role="table"`, `"grid"` or
 * `"treegrid"`, or an element that holds one. Its rows are `tr` and
 * `[role="row"]` (or the `row` selector given), its own only: a table inside
 * a cell is not read. The header row (all `th` / `columnheader`) names the
 * columns and is not returned.
 *
 * - `by: 'header'` (default): a cell's name is its column header, else its
 *   column number ("1", "2", …).
 * - `by: 'testid'`: a cell's name is its test id (`attribute`, default
 *   `data-testid`), or that of the first element inside it that has one.
 *   With a `row` selector, every element of the row that has a test id is a
 *   cell, for a grid of plain `div`s.
 *
 * A cell's text has its white space collapsed; a cell that holds only a field
 * gives the field's value.
 *
 * @param {import('playwright').Locator} locator     - The table or grid.
 * @param {Object} [options]
 * @param {'header'|'testid'} [options.by='header']
 * @param {string} [options.attribute='data-testid'] - The test id attribute.
 * @param {string} [options.row]                     - CSS selector of the rows, for a grid with no row role.
 * @returns {Promise<Array<{cells: Object<string, string>, values: string[], text: string}>>}
 */
async function readRows(locator, options) {
  const o = options || {};
  const by = o.by === 'testid' ? 'testid' : 'header';
  const attribute = o.attribute || 'data-testid';
  const page = locator.page();
  if (!/^[A-Za-z_][-A-Za-z0-9_:.]*$/.test(attribute)) {
    throw failure(page, `"${attribute}" is not an attribute name.`, { hint: 'name the test id attribute of the app, such as data-testid or data-test.' });
  }
  const table = await oneVisible(locator);
  const count = await table.count();
  if (count === 0) {
    throw failure(page, 'No table or grid matches the locator, so no row could be read.', {
      hint: 'wait for the table first: it is there once the page has loaded it (eventually() reads it again until it is). Scope the locator to the table a person reads.',
    });
  }
  if (count > 1) {
    throw failure(page, `${count} visible tables match the locator: ${(await describeElements(table)).join(', ')}.`, {
      hint: 'scope the locator to the one a person reads, by its name: getByRole(\'table\', { name: \'Orders\' }).',
    });
  }
  return table.evaluate((root, opts) => {
    const TABLE = 'table, [role="table"], [role="grid"], [role="treegrid"]';
    const ROW = opts.row || 'tr, [role="row"]';
    const CELL = 'td, th, [role="cell"], [role="gridcell"], [role="columnheader"], [role="rowheader"]';
    const HEAD = 'th, [role="columnheader"]';
    const grid = root.matches(TABLE) ? root : (root.querySelector(TABLE) || root);
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const textOf = (cell) => {
      const t = clean(cell.innerText !== undefined ? cell.innerText : cell.textContent);
      const fields = cell.querySelectorAll('input, select, textarea');
      if (!t && fields.length === 1) {
        const f = fields[0];
        return f.tagName === 'SELECT' ? clean(f.selectedOptions[0] && f.selectedOptions[0].textContent) : f.value;
      }
      return t;
    };
    const ownTable = (el) => (el.parentElement ? el.parentElement.closest(TABLE) : null);
    const rows = Array.from(grid.querySelectorAll(ROW)).filter((r) => {
      const t = ownTable(r);
      return t === grid || (!grid.matches(TABLE) && (t === null || !grid.contains(t)));
    });
    const cellsOf = (row) => {
      if (opts.row && opts.by === 'testid') {
        return Array.from(row.querySelectorAll(`[${opts.attribute}]`)).filter((c) => c.closest(ROW) === row);
      }
      return Array.from(row.querySelectorAll(CELL)).filter((c) => c.closest(ROW) === row);
    };
    const isHeader = (row) => {
      const cells = cellsOf(row);
      return cells.length > 0 && cells.every((c) => c.matches(HEAD)) && !(row.closest('tbody') && row.querySelector('td'));
    };
    const header = rows.find(isHeader);
    const headers = header ? cellsOf(header).map(textOf) : [];
    return rows.filter((r) => !isHeader(r)).map((row) => {
      const cells = {};
      const values = [];
      cellsOf(row).forEach((cell, i) => {
        const value = textOf(cell);
        values.push(value);
        let key;
        if (opts.by === 'testid') {
          const marked = cell.hasAttribute(opts.attribute) ? cell : cell.querySelector(`[${opts.attribute}]`);
          key = marked ? marked.getAttribute(opts.attribute) : (headers[i] || String(i + 1));
        } else {
          key = headers[i] || String(i + 1);
        }
        if (!(key in cells)) cells[key] = value;
      });
      return { cells, values, text: clean(row.innerText !== undefined ? row.innerText : row.textContent) };
    });
  }, { by, attribute, row: o.row || null }, { timeout: DIAGNOSE_MS });
}

module.exports = {
  waitBudget,
  eventually,
  readUntil,
  seconds,
  waitOut,
  OWN_LENGTH,
  withinTimeLimit,
  clickLocator,
  ifShown,
  typeLocator,
  chooseOption,
  resolveUser,
  readRows,
  redactSecrets,
  setRedaction,
  smartSettle,
  pollPage,
  pageClockOffset,
  waitForPageLoad,
  getModalSelector,
  getModalLocator,
  waitForModalState,
  findVisibleModal,
  isAnyModalVisible,
  buildSelector,
  gotoUrl,
  resolveUrl,
  sendRequest,
  fillField,
  fillLocator,
  oneVisible,
  getLocatorText,
  locateByLabelOrSelector,
  resolveAssetFile,
  pad,
  resolveRelativeDate,
  uniqueValue,
  parseRelativeOffset,
  formatRelativeDate,
  friendly,
  humanize,
  failure,
  excerpt,
  isTimeout,
  setChecked,
  registeredNameHint,
  pageTextLocator,
  breakpoints,
  breakpoint,
  onNewPage,
  videoFileName,
};

// ---------------------------------------------------------------------------
// Auto HTML report on cucumber-js process exit.
// Disable: WEBSHIP_REPORT_DISABLE=1. Extra flags: WEBSHIP_REPORT_ARGS="--theme hierarchy --layout 2".
// Registered once per process, and run only in the process that runs
// cucumber-js: the workers of a --parallel run load these files too, but exit
// before the JSON report is complete.
// ---------------------------------------------------------------------------

/**
 * The values given to an option on a command line, in order: `--name value`,
 * `--name=value` and the short form `-n value`.
 *
 * @param {string[]} args
 * @param {string} name   - Long name, with its dashes (`--format`).
 * @param {string} [short] - Short name, with its dash (`-f`).
 * @returns {string[]}
 */
function optionValues(args, name, short) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === name || (short && args[i] === short)) {
      if (i + 1 < args.length) values.push(args[i + 1]);
      i += 1;
    } else if (args[i].startsWith(name + '=')) {
      values.push(args[i].slice(name.length + 1));
    }
  }
  return values;
}

/**
 * The file of the last `json` formatter in a list of cucumber-js formats
 * (`json:path`, `"json":"path"` or `['json', 'path']`), or '' when there is
 * none that writes to a file.
 *
 * @param {Array<string|string[]>} formats
 * @returns {string}
 */
function jsonFormatterFile(formats) {
  let file = '';
  for (const format of formats || []) {
    if (Array.isArray(format)) {
      if (format[0] === 'json' && format[1]) file = String(format[1]);
      continue;
    }
    const match = /^"?json"?:(.+)$/.exec(String(format));
    if (match) file = match[1].replace(/^"(.*)"$/, '$1');
  }
  return file;
}

/**
 * The formats of the cucumber-js config file of this run, for the profiles
 * the command line names, else the default one. A config file that cannot be
 * read here (an ES module, a YAML file) gives none.
 *
 * @param {string[]} args - The command line of cucumber-js.
 * @returns {Array<string|string[]>}
 */
function configFormats(args) {
  const named = optionValues(args, '--config', '-c');
  const candidates = named.length
    ? [named[named.length - 1]]
    : ['cucumber.js', 'cucumber.cjs', 'cucumber.json'];
  for (const candidate of candidates) {
    const file = path.resolve(process.cwd(), candidate);
    if (!/\.(c?js|json)$/.test(file) || !require('fs').existsSync(file)) continue;
    try {
      const loaded = require(file);
      const profiles = optionValues(args, '--profile', '-p');
      const formats = [];
      for (const profile of profiles.length ? profiles : ['default']) {
        const config = (loaded && loaded[profile]) || (profile === 'default' && loaded && !loaded.default ? loaded : null);
        if (config && Array.isArray(config.format)) formats.push(...config.format);
      }
      return formats;
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Where this run wrote its JSON report: WEBSHIP_REPORT_JSON, else the file of
 * the `json` formatter of the command line, else the one of the config file,
 * else the scaffold's `tests/reports/cucumber_report.json`.
 *
 * @returns {string}
 */
function reportJsonFile() {
  if (process.env.WEBSHIP_REPORT_JSON) return process.env.WEBSHIP_REPORT_JSON;
  const args = process.argv.slice(2);
  return jsonFormatterFile(optionValues(args, '--format', '-f'))
    || jsonFormatterFile(configFormats(args))
    || 'tests/reports/cucumber_report.json';
}

if (!global.__WEBSHIP_AUTO_REPORT__) {
  global.__WEBSHIP_AUTO_REPORT__ = true;
  process.on('exit', () => {
    if (process.env.WEBSHIP_REPORT_DISABLE) return;
    // A worker of a --parallel run: the process that runs cucumber-js builds
    // the report once the whole JSON report is written.
    if (process.env.CUCUMBER_WORKER_ID) return;
    try {
      const json = reportJsonFile();
      let size = 0;
      try { size = require('fs').statSync(path.resolve(process.cwd(), json)).size; } catch { /* not written */ }
      if (!size) {
        console.error(`[webship-js] No HTML report: this run wrote no JSON report at "${json}". Set WEBSHIP_REPORT_JSON to the file of your json formatter, or WEBSHIP_REPORT_DISABLE=1 to build no report.`);
        return;
      }
      const { run } = require(path.join(__dirname, '..', '..', 'bin', 'generate-reports'));
      const extra = (process.env.WEBSHIP_REPORT_ARGS || '').split(/\s+/).filter(Boolean);
      Promise.resolve(run(['--json', json].concat(extra))).catch((err) => {
        console.error('[webship-js] Report generation failed:', err.message);
      });
    } catch (err) {
      console.error('[webship-js] Report generation failed:', err.message);
    }
  });
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
// Step timeout must exceed Playwright's 30s default so that locator timeouts
// (e.g. click() with no match) reach our try/catch wrappers BEFORE cucumber
// trips its own timeout — otherwise testers see "function timed out" instead
// of the friendly Why/Hint message.
//
// setDefaultTimeout() runs at load time and overrides whatever `timeout` a
// consumer set in their own cucumber.js, so WEBSHIP_STEP_TIMEOUT is the
// way to raise (or lower) it from outside. 45s stays the default.
const STEP_TIMEOUT = (() => {
  const raw = parseInt(process.env.WEBSHIP_STEP_TIMEOUT, 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 45 * 1000;
})();
setDefaultTimeout(STEP_TIMEOUT);

// The pacing of worldParameters.minWaitTime, in ms. A project may leave the
// block out or set only some of its keys: the others keep these values.
const MIN_WAIT_TIME = Object.freeze({
  page: 3000,
  before_scenario: 0,
  after_scenario: 0,
  before_step: 0,
  after_step: 0,
});

// BBR: the init script installed on every browser context the World opens.
// It runs before any document script and counts in-flight fetch / XHR
// requests and pending timers and stamps the last DOM mutation, so
// smartSettle() detects the edge of background activity rather than guessing
// a fixed delay.
function smartWaitProbes() {
  if (window.__webshipAjaxInstalled) return;
  window.__webshipAjaxInstalled = true;
  // The time of the probes is real time: a fake clock (Playwright's
  // page.clock) replaces Date later, and its Date.now() may stand still or
  // lie in the past.
  const realNow = Date.now.bind(Date);
  window.__webshipNow = realNow;
  window.__webshipAjaxCount = 0;
  // When the last request in flight ended (real time): a wait for the
  // requests alone ends a while after it, whatever the page draws meanwhile.
  window.__webshipAjaxIdleSince = realNow();
  window.__webshipPendingTimers = 0;
  window.__webshipLastMutation = realNow();

  // Track in-flight fetch requests.
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      window.__webshipAjaxCount++;
      const p = origFetch.apply(this, args);
      const settle = () => { if (--window.__webshipAjaxCount <= 0) window.__webshipAjaxIdleSince = realNow(); };
      p.then(settle, settle);
      return p;
    };
  }

  // Track in-flight XMLHttpRequests.
  const XHR = window.XMLHttpRequest;
  if (XHR && XHR.prototype) {
    const origSend = XHR.prototype.send;
    XHR.prototype.send = function (...args) {
      window.__webshipAjaxCount++;
      const settle = () => { if (--window.__webshipAjaxCount <= 0) window.__webshipAjaxIdleSince = realNow(); };
      this.addEventListener('loadend', settle, { once: true });
      return origSend.apply(this, args);
    };
  }

  // Track pending setTimeout callbacks. Many client-side frameworks use
  // setTimeout to schedule UI updates (animation frames, throttled
  // re-renders, fade-out → display:none). BBR demands we wait for those
  // timers to drain rather than guess a fixed delay. Each one is kept with
  // the (real) time it is due, so a wait counts only those due before its
  // budget ends (__webshipTimersDueBy); __webshipPendingTimers counts them
  // all.
  const origSetTimeout = window.setTimeout;
  const origClearTimeout = window.clearTimeout;
  const liveTimers = new Map();
  window.__webshipTimersDueBy = function (until) {
    if (typeof until !== 'number') return liveTimers.size;
    let due = 0;
    for (const at of liveTimers.values()) if (at <= until) due += 1;
    return due;
  };
  if (typeof origSetTimeout === 'function') {
    window.setTimeout = function (cb, delay, ...args) {
      // A string of code (setTimeout("refresh()", 100)) goes to the browser as
      // it is, which runs it as a script. It is not counted: nothing tells
      // when such code has run.
      if (typeof cb !== 'function') return origSetTimeout(cb, delay, ...args);
      window.__webshipPendingTimers++;
      let id;
      const wrapped = function () {
        try {
          if (typeof cb === 'function') return cb.apply(this, args);
        } finally {
          if (liveTimers.delete(id)) window.__webshipPendingTimers--;
        }
      };
      id = origSetTimeout(wrapped, delay);
      // The delay as the browser reads it: a 32-bit integer, 0 when negative
      // (a delay past 2^31 - 1 ms runs at once).
      liveTimers.set(id, realNow() + Math.max(0, Number(delay) | 0));
      return id;
    };
    if (typeof origClearTimeout === 'function') {
      window.clearTimeout = function (id) {
        if (liveTimers.delete(id)) window.__webshipPendingTimers--;
        return origClearTimeout(id);
      };
    }
  }

  // Track last DOM mutation so smartSettle can wait for the *edge* of
  // client-side rendering (animations, async hydration, transitions).
  const startObserver = () => {
    if (!document || !document.documentElement) return false;
    try {
      new MutationObserver(() => { window.__webshipLastMutation = realNow(); })
        .observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      return true;
    } catch (e) { return false; }
  };
  if (!startObserver()) {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  }
}

// Functions that set up every page the World opens: the first page of a
// scenario and each page a step opens in a new browser context (restoring an
// auth state, starting or stopping a video recording). Step files add theirs
// with onNewPage().
const NEW_PAGE_SETUPS = [];

/**
 * Run `setup(world, page)` on every page the World opens from now on, before
 * any step uses it: the first page of each scenario and every page of a
 * browser context that a step replaces.
 *
 * @param {function(WebshipWorld, import('playwright').Page): (void|Promise<void>)} setup
 * @returns {void}
 */
function onNewPage(setup) {
  if (typeof setup === 'function') NEW_PAGE_SETUPS.push(setup);
}

// The status of the document each page shows, for failure(): the response of
// its last main-frame navigation.
onNewPage((world, page) => {
  page.on('response', (resp) => {
    try {
      if (resp.request().isNavigationRequest() && resp.frame() === page.mainFrame()) {
        page.__webshipDocument = { url: resp.url(), status: resp.status(), statusText: resp.statusText() };
      }
    } catch { /* the page is closing */ }
  });
});

class PlaywrightWorld extends World {
  constructor(options) {
    super(options);
    this.launchUrl = this.parameters.launchUrl;
    this.minWaitTime = Object.assign({}, MIN_WAIT_TIME, this.parameters.minWaitTime || {});
    this.playwrightBrowser = null;
    this.context = null;
    this.page = null;
    this.assetsFolder = path.join(process.cwd(), 'tests', 'assets');
  }

  async openBrowser(extraContextOptions) {
    const { browser: browserName, launchOptions } = playwrightConfig;
    this.playwrightBrowser = await playwright[browserName].launch(launchOptions);
    await this.openContext(extraContextOptions);
  }

  /**
   * Open a browser context and its page with everything a scenario relies
   * on: the context options of playwright.config.ts, the scenario's own (the
   * viewport of an @mobile / @desktop tag, video recording while it is on),
   * then `extraContextOptions`; the smart-wait init script; and the page
   * setups registered with onNewPage() (JavaScript-error capture, the
   * response tracker, the request log, a pending dialog handler).
   *
   * @param {import('playwright').BrowserContextOptions} [extraContextOptions]
   * @returns {Promise<void>}
   */
  async openContext(extraContextOptions) {
    const options = Object.assign({}, playwrightConfig.contextOptions, this._scenarioContextOptions || {});
    if (this._videoRequested && this._videoSettings) {
      fs.mkdirSync(this._videoSettings.dir, { recursive: true });
      options.recordVideo = { dir: this._videoSettings.dir, size: this._videoSettings.size };
    }
    Object.assign(options, extraContextOptions || {});
    this.context = await this.playwrightBrowser.newContext(options);
    await this.context.addInitScript(smartWaitProbes);
    this.page = await this.context.newPage();
    this.frame = null;
    for (const setup of NEW_PAGE_SETUPS) await setup(this, this.page);
  }

  /**
   * Replace the browser context in the middle of a scenario (restoring an
   * auth state, starting a video recording) with one opened by
   * openContext(), so the new page keeps the smart waits, the viewport of the
   * scenario, video recording and every page setup. The cookies and the
   * local storage of the context go over to the new one, unless
   * `extraContextOptions.storageState` gives others. The new page is blank,
   * and a video of the context being replaced is not kept.
   *
   * @param {import('playwright').BrowserContextOptions} [extraContextOptions]
   * @returns {Promise<void>}
   */
  async replaceContext(extraContextOptions) {
    const extra = Object.assign({}, extraContextOptions || {});
    const outgoing = this.context;
    const video = this.page && typeof this.page.video === 'function' ? this.page.video() : null;
    if (outgoing && !('storageState' in extra)) {
      try { extra.storageState = await outgoing.storageState(); } catch { /* a closed context has nothing to carry */ }
    }
    if (outgoing) {
      try { await outgoing.close(); } catch { /* already closed */ }
    }
    if (video) await video.delete().catch(() => {});
    await this.openContext(extra);
  }

  /**
   * Wait for the page to settle the way the built-in action steps do: no
   * request in flight, no pending timer and a DOM quiet for 250 ms, bounded
   * by `budget` ms (by default the settle length after a step,
   * `waitBudget(this, 'settle')`, 1500 unless configured). For a
   * project's own step that changes the page:
   *
   *   When('I add {string} to the cart', async function (item) {
   *     await this.page.click(`[data-add="${item}"]`);
   *     await this.smartSettle();
   *   });
   *
   * @param {number} [budget=waitBudget(this, 'settle')]
   * @returns {Promise<void>}
   */
  async smartSettle(budget) {
    if (!this.page) return;
    await smartSettle(this.page, typeof budget === 'number' && budget > 0 ? budget : waitBudget(this, 'settle'));
  }

  async closeBrowser() {
    if (this.playwrightBrowser) {
      await this.playwrightBrowser.close();
      this.playwrightBrowser = null;
      this.context = null;
      this.page = null;
    }
  }
}

setWorldConstructor(PlaywrightWorld);

// A project extends the World instead of replacing it, so the smart waits,
// the viewport tags, video recording and the page setups stay:
//   const { PlaywrightWorld } = require('webship-js/tests/step-definitions/webship');
//   setWorldConstructor(class extends PlaywrightWorld { … });
module.exports.PlaywrightWorld = PlaywrightWorld;

let foreignWorldReported = false;

// A World set with setWorldConstructor that does not extend PlaywrightWorld
// has none of what webship-js puts on a page: say so once, plainly.
function checkWorld(world) {
  if (world instanceof PlaywrightWorld) return;
  // The hooks below read the pacing of the World: give a World of its own
  // the defaults, so it can still run.
  if (!world.minWaitTime) world.minWaitTime = Object.assign({}, MIN_WAIT_TIME);
  if (typeof world.openBrowser !== 'function') {
    throw friendly(
      'The World of this run is not a PlaywrightWorld of webship-js, and it has no openBrowser().\n' +
      "  Hint: extend it instead of replacing it: const { PlaywrightWorld } = require('webship-js/tests/step-definitions/webship'); setWorldConstructor(class extends PlaywrightWorld { … });"
    );
  }
  if (foreignWorldReported) return;
  foreignWorldReported = true;
  process.stderr.write(
    '\n[webship-js] The World of this run does not extend PlaywrightWorld: the smart waits, the @mobile / @desktop viewport, video recording and the page setups depend on it. ' +
    "Extend it instead: const { PlaywrightWorld } = require('webship-js/tests/step-definitions/webship').\n"
  );
}

// ---------------------------------------------------------------------------
// Video recording — Playwright records at browser-context creation. The
// helpers below resolve config + tags into either an empty {} (no
// recording) or { recordVideo: { dir, size } } that gets merged into the
// context options.
// ---------------------------------------------------------------------------

const VIDEO_MODES = new Set(['off', 'on', 'on-failure', 'tag']);

// WEBSHIP_VIDEO_SIZE: "<width>x<height>", such as "1280x720".
function videoSizeFromEnv() {
  const m = String(process.env.WEBSHIP_VIDEO_SIZE || '').trim().match(/^(\d+)\s*[x×]\s*(\d+)$/i);
  return m && parseInt(m[1], 10) > 0 && parseInt(m[2], 10) > 0
    ? { width: parseInt(m[1], 10), height: parseInt(m[2], 10) }
    : null;
}

function videoSettings(world, scope) {
  const cfg = (world.parameters && world.parameters.video) || {};
  let mode = process.env.WEBSHIP_VIDEO || cfg.mode || 'off';
  if (!VIDEO_MODES.has(mode)) mode = 'off';
  return {
    mode,
    dir: process.env.WEBSHIP_VIDEO_DIR || cfg.dir || './videos',
    size: videoSizeFromEnv() || cfg.size || { width: 1280, height: 720 },
    filenamePattern: cfg.filenamePattern || '{datetime}.{feature_file}.{scenario}.{status}.{ext}',
  };
}

function videoHasTag(scope, name) {
  return !!(scope && scope.pickle && Array.isArray(scope.pickle.tags) &&
            scope.pickle.tags.some((t) => t.name === name));
}

function shouldRecordAtStart(s, scope) {
  if (videoHasTag(scope, '@no-video')) return false;
  if (videoHasTag(scope, '@video')) return true;
  return s.mode === 'on' || s.mode === 'on-failure';
}

function sanitisePart(s) {
  return String(s || '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
}

// The file name of a scenario's video: {datetime} is when the recording
// started, {status} the scenario's result in lower case (passed, failed, …),
// or the word given for a recording a step stopped. A null status leaves
// "<status>" in the name, for a name printed before the scenario ends.
function buildVideoFilename(template, scope, status, startedAt) {
  const featurePath = (scope && scope.gherkinDocument && scope.gherkinDocument.uri) || 'unknown';
  const feature = (scope && scope.gherkinDocument && scope.gherkinDocument.feature && scope.gherkinDocument.feature.name) || 'feature';
  const scenario = (scope && scope.pickle && scope.pickle.name) || 'scenario';
  const featureFile = featurePath.split('/').pop().replace(/\.feature$/, '');
  const dt = (startedAt instanceof Date ? startedAt : new Date()).toISOString().replace(/[:.]/g, '-');
  return template
    .replace('{datetime}', dt)
    .replace('{feature_file}', sanitisePart(featureFile))
    .replace('{feature}', sanitisePart(feature))
    .replace('{scenario}', sanitisePart(scenario))
    .replace('{status}', status === null ? '<status>' : sanitisePart(String(status).toLowerCase()))
    .replace('{ext}', 'webm');
}

/**
 * The file name the current video of the scenario is saved under: the name a
 * step reserved ("I save the current video as"), else the filenamePattern of
 * worldParameters.video with the given status (null: "<status>").
 *
 * @param {WebshipWorld} world
 * @param {?string} status
 * @returns {string}
 */
function videoFileName(world, status) {
  if (world._videoSaveAsName) return world._videoSaveAsName;
  const settings = world._videoSettings || videoSettings(world);
  return buildVideoFilename(settings.filenamePattern, world._scenarioScope, status, world._videoStartedAt);
}

// ---------------------------------------------------------------------------
// Breakpoints: one registry of named viewport sizes for every step and tag
// that names a size — the @mobile and @desktop tags, "I set the viewport to
// the "…" breakpoint" and "I am viewing the site on a … screen".
//
// The built-in names come first, then worldParameters.selectors.breakpoints,
// then the JSON object of WEBSHIP_SELECTORS_BREAKPOINTS, then the names a
// scenario adds with "the following responsive breakpoints:"; each replaces
// the sizes of the names it gives and keeps the others. `desktop` stands for
// the breakpoint marked `default: true` when the project gives no `desktop`
// of its own.
// ---------------------------------------------------------------------------

const BUILT_IN_BREAKPOINTS = Object.freeze({
  xs: { width: 375, height: 667 },
  sm: { width: 576, height: 800 },
  md: { width: 768, height: 1024 },
  lg: { width: 992, height: 768 },
  xl: { width: 1200, height: 900 },
  xxl: { width: 1400, height: 900 },
  xxxl: { width: 1920, height: 1080 },
  mobile: { width: 375, height: 667 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1200, height: 900 },
});

let badBreakpointsReported = false;

/**
 * The named sizes of WEBSHIP_SELECTORS_BREAKPOINTS, or an empty object when
 * it is not set. A value that is not a JSON object of sizes is reported once
 * and ignored.
 *
 * @returns {Object<string, {width: number, height: number}>}
 */
function breakpointsFromEnv() {
  const raw = process.env.WEBSHIP_SELECTORS_BREAKPOINTS;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* reported below */ }
  if (!badBreakpointsReported) {
    badBreakpointsReported = true;
    process.stderr.write('\n[webship-js] WEBSHIP_SELECTORS_BREAKPOINTS is not a JSON object of named sizes, such as {"tablet":{"width":800,"height":1280}}; it is ignored.\n');
  }
  return {};
}

/**
 * A `{ width, height }` of whole positive pixels, or null.
 *
 * @param {*} size
 * @returns {{width: number, height: number}|null}
 */
function breakpointSize(size) {
  const width = parseInt(size && size.width, 10);
  const height = parseInt(size && size.height, 10);
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * Every named viewport size the scenario can use, in the order of precedence
 * described above.
 *
 * @param {WebshipWorld} world
 * @returns {Object<string, {width: number, height: number}>}
 */
function breakpoints(world) {
  const configured = (world && world.parameters && world.parameters.selectors && world.parameters.selectors.breakpoints) || {};
  const fromEnv = breakpointsFromEnv();
  const named = Object.assign({}, BUILT_IN_BREAKPOINTS);
  for (const source of [configured, fromEnv]) {
    for (const [name, value] of Object.entries(source)) {
      const size = breakpointSize(value);
      if (size) named[name] = size;
    }
  }
  if (!('desktop' in configured) && !('desktop' in fromEnv)) {
    const marked = Object.values(Object.assign({}, configured, fromEnv)).find((value) => value && value.default === true);
    const size = breakpointSize(marked);
    if (size) named.desktop = size;
  }
  return Object.assign(named, (world && world.__scenarioBreakpoints) || {});
}

/**
 * The size of a named breakpoint. Throws a tester-facing error that lists the
 * known names when there is no such breakpoint.
 *
 * @param {WebshipWorld} world
 * @param {string} name
 * @returns {{width: number, height: number}}
 */
function breakpoint(world, name) {
  const named = breakpoints(world);
  const key = String(name === undefined || name === null ? '' : name).trim();
  if (Object.prototype.hasOwnProperty.call(named, key)) return Object.assign({}, named[key]);
  throw failure(world && world.page, `There is no breakpoint named "${key}".`, {
    found: `the breakpoints ${Object.keys(named).join(', ')}`,
    hint: 'name a size in worldParameters.selectors.breakpoints of cucumber.js, in WEBSHIP_SELECTORS_BREAKPOINTS (a JSON object), or for one scenario with "Given the following responsive breakpoints:".',
  });
}

// A scenario tagged @mobile or @desktop opens at the size of the `mobile` or
// the `desktop` breakpoint. Without either tag the viewport stays fluid
// (contextOptions.viewport). A step can still change the viewport inside the
// scenario.
const TAG_BREAKPOINTS = [['@mobile', 'mobile'], ['@desktop', 'desktop']];

function tagViewport(world, scope) {
  const tags = new Set(((scope && scope.pickle && scope.pickle.tags) || []).map((t) => t.name));
  const entry = TAG_BREAKPOINTS.find(([tag]) => tags.has(tag));
  return entry ? breakpoint(world, entry[1]) : null;
}

// The order of the hooks is the order they are registered in: cucumber-js
// runs the Before hooks in that order and the After hooks in the reverse one
// (it has no `order` option). This file is loaded before any other hook is
// registered — the first step file of the glob and every step file with
// hooks of its own require it at their top — so the Before hook below opens
// the browser before any other Before hook runs, and the After hook below
// closes it after every other After hook ran.
Before(async function (scope) {
  checkWorld(this);
  this._scenarioScope = scope;
  this._videoSettings = videoSettings(this, scope);
  this._videoRequested = shouldRecordAtStart(this._videoSettings, scope);
  this._videoForcedByTag = videoHasTag(scope, '@video');
  this._videoStartedAt = this._videoRequested ? new Date() : null;

  // Kept for the whole scenario: a step that replaces the browser context
  // opens the new one with the same viewport and touch (see openContext).
  // @touch opens the context with touch on, so "I tap on" fires touch events.
  const viewport = tagViewport(this, scope);
  this._scenarioContextOptions = viewport ? { viewport } : {};
  if (videoHasTag(scope, '@touch')) this._scenarioContextOptions.hasTouch = true;

  await this.openBrowser();
  if (this.minWaitTime.before_scenario > 0) {
    await this.page.waitForTimeout(this.minWaitTime.before_scenario);
  }
});

After(async function (scope) {
  if (this.minWaitTime.after_scenario > 0) {
    try { await this.page.waitForTimeout(this.minWaitTime.after_scenario); } catch { /* page already closed */ }
  }

  const status = (scope && scope.result && scope.result.status) || 'unknown';
  const videoRef = (this._videoRequested && this.page) ? this.page.video() : null;
  // Capture the raw Playwright path BEFORE closing the context — after
  // close, the remote handle is gone and video.path() throws.
  let rawPath = null;
  if (videoRef) {
    try { rawPath = await videoRef.path(); } catch { /* may throw on remote */ }
  }

  // Close the *context* (flushes the webm to disk). Browser stays up so
  // saveAs() / delete() can still talk to it.
  if (this.context) {
    try { await this.context.close(); } catch { /* ignore */ }
  }

  if (videoRef) {
    const settings = this._videoSettings;
    const filename = videoFileName(this, status);
    const dest = require('path').join(settings.dir, filename);
    try {
      const passed = status === 'PASSED' || status === 'passed';
      // on-failure keeps a passing scenario's video only when the @video tag
      // or "I save the current video as" asked for it.
      if (settings.mode === 'on-failure' && passed && !this._videoForcedByTag && !this._videoSaveAsName) {
        await videoRef.delete().catch(() => {});
      } else {
        await videoRef.saveAs(dest);
        await videoRef.delete().catch(() => {});
        process.stderr.write(`\n[webship-js] video saved → ${dest}\n`);
      }
    } catch (e) {
      process.stderr.write(`\n[webship-js] video save failed: ${e.message}\n`);
    }
    // Fallback: remove the Playwright scratch file via fs if it still exists.
    if (rawPath) {
      try { require('fs').unlinkSync(rawPath); } catch { /* already gone */ }
    }
  }

  // Finally close the browser.
  if (this.playwrightBrowser) {
    try { await this.playwrightBrowser.close(); } catch { /* ignore */ }
    this.playwrightBrowser = null;
  }
  this.context = null;
  this.page = null;
});

BeforeStep(async function () {
  if (this.page && this.minWaitTime.before_step > 0) {
    await this.page.waitForTimeout(this.minWaitTime.before_step);
  }
});

// BBR: the verbs of a step that changes the page — the built-in ones (click,
// press, fill, …) and the ones a project's own steps use (add, open, delete,
// save, log in, …). After such a step, run a short smartSettle (the settle
// length, waitBudget(this, 'settle'): 1500 ms unless configured) so the next
// step observes the post-action edge instead of a mid-transition state. The
// verbs are read in the step's own words, not in its quoted arguments: "Then
// I should see "Delete"" is no action. "scroll" is left out on purpose: a
// scroll often starts a loader that the next step checks while it shows. A
// project step whose words carry none of them can settle itself with
// `await this.smartSettle()`.
const STATE_MUTATING_STEP = /\b(click|press|fill|submit|select|check|uncheck|choose|attach|upload|reload|move (?:back|forward)|go to|navigate|on (?:the )?(?:home|front)page|open|close|add|remove|insert|delete|save|publish|edit|update|create|enter|type|clear|reset|drag|drop|hover|tap|toggle|expand|collapse|search|send|request|flush|confirm|cancel|accept|dismiss|log ?in|log ?out|sign ?in|sign ?out)\b/i;

// The words of a step without its quoted arguments.
function stepWords(text) {
  return String(text).replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

AfterStep(async function (scope) {
  if (!this.page) return;
  if (this.minWaitTime.after_step > 0) {
    await this.page.waitForTimeout(this.minWaitTime.after_step);
  }
  // Auto-settle only after state-changing steps. Skip if disabled via env var.
  if (process.env.WEBSHIP_AUTO_SETTLE === 'off') return;
  const text = scope && scope.pickleStep && scope.pickleStep.text;
  if (typeof text !== 'string') return;
  if (!STATE_MUTATING_STEP.test(stepWords(text))) return;
  try { await smartSettle(this.page, waitBudget(this, 'settle')); } catch { /* best effort */ }
});


// ===========================================================================
// All step definitions previously defined in this file have been split out
// by topic. Cucumber-js auto-loads every *.steps.js in tests/step-definitions/,
// so feature files keep working unchanged.
//
// Topical homes:
//   navigation.steps.js  Given/When/Then for sessions, homepage, paths, history
//   action.steps.js      press, click (text/attr/row), follow, attach file
//   form.steps.js        fill, select, additionally select, check, uncheck, radio
//   assertion.steps.js   should see / not see, in row, in element, response,
//                        text matching, link href, count, status code
//   field.steps.js       field/checkbox/radio state assertions
//   modal.steps.js       modal visibility, content, button click, close
//   wait.steps.js        every BBR wait phrasing
//   scroll.steps.js      page + scoped element scrolling
//   debug.steps.js       print URL / response (debug only)
// ===========================================================================
