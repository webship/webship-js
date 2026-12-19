'use strict';

// Auto-detect JavaScript errors during test execution.
//
// Listeners are attached to every page the World opens (onNewPage of
// webship.js), so a step that replaces the browser context — restoring an
// auth state, starting or stopping a video recording — keeps the capture:
//   page.on('pageerror')           → uncaught errors
//   page.on('console', level)      → console messages (filtered by config),
//                                    each with the address it came from
//
// After every scenario the collector reports per the active "mode":
//   - 'warn' (default)  → log a yellow warning, scenario still passes
//   - 'fail'            → assert.fail with the error list
//   - 'off'             → silent
//
// Mode resolution priority (first match wins):
//   1. scenario tag       @js-fail / @js-warn / @js-off / @javascript / @js-errors
//   2. env var            WEBSHIP_JS_ERROR_MODE = warn | fail | off
//   3. worldParameters    parameters.javascript.mode
//   4. default            'warn'
//
// Back-compat: @javascript → fail (legacy "always fail" tag). @js-errors → off.
//
// Secrets: the values of secret query parameters (api_key, access_token,
// token, sig, …), of an Authorization header and of a Token="…" are replaced
// with "…" as an entry is collected, and so are the path segments a project
// names in parameters.javascript.redact. The ignore pattern and the checks
// read the entries with their secrets hidden.

const { Before, After, When, Then } = require('@cucumber/cucumber');
const assert = require('assert');
const { onNewPage, redactSecrets, setRedaction } = require('./webship');

const VALID_MODES = new Set(['warn', 'fail', 'off']);
const DEFAULT_CONSOLE_LEVELS = ['error'];

/**
 * Resolve effective settings for the current scenario.
 *
 * @returns {{ mode: 'warn'|'fail'|'off', levels: string[], ignore: RegExp|null,
 *             beforeScenario: boolean, afterScenario: boolean }}
 */
function resolveSettings(world, scope) {
  const cfg = (world.parameters && world.parameters.javascript) || {};
  const tag = (name) => hasTag(scope, name);

  let mode;
  if (tag('@js-fail') || tag('@javascript'))      mode = 'fail';
  else if (tag('@js-warn'))                        mode = 'warn';
  else if (tag('@js-off') || tag('@js-errors'))    mode = 'off';
  else if (process.env.WEBSHIP_JS_ERROR_MODE)      mode = process.env.WEBSHIP_JS_ERROR_MODE;
  else if (cfg.mode)                               mode = cfg.mode;
  else                                             mode = 'warn';
  if (!VALID_MODES.has(mode)) mode = 'warn';

  const levelsRaw =
    process.env.WEBSHIP_JS_ERROR_LEVELS ||
    (Array.isArray(cfg.levels) ? cfg.levels.join(',') : cfg.levels) ||
    DEFAULT_CONSOLE_LEVELS.join(',');
  const levels = String(levelsRaw).split(',').map((s) => s.trim()).filter(Boolean);

  const ignoreSrc = process.env.WEBSHIP_JS_ERROR_IGNORE || cfg.ignore || null;
  let ignore = null;
  if (ignoreSrc) {
    try { ignore = new RegExp(ignoreSrc); }
    catch { ignore = null; }
  }

  const beforeScenario =
    process.env.WEBSHIP_JS_ERROR_BEFORE === '1'
      ? true
      : cfg.beforeScenario === true;
  const afterScenario  =
    process.env.WEBSHIP_JS_ERROR_AFTER === '0'
      ? false
      : cfg.afterScenario !== false;   // default true

  return { mode, levels, ignore, beforeScenario, afterScenario };
}

function hasTag(scope, name) {
  if (!scope || !Array.isArray(scope.pickle && scope.pickle.tags)) return false;
  return scope.pickle.tags.some((t) => t.name === name);
}

// An entry as a pattern reads it: its text, or, for a console message, its
// text and the address it came from ("<text> @ <address>"). A resource that
// fails to load logs the same text whatever its address, so a pattern can
// name one resource exactly ("\(Not Found\) @ https?://[^/]+/vite\.svg$"),
// and a pattern that names only the text matches as before.
function matches(re, entry) {
  return re.test(entry.message) || (!!entry.url && re.test(`${entry.message} @ ${entry.url}`));
}

function formatErrors(errs) {
  return errs.map((e, i) => `  ${i + 1}. [${e.type}] ${e.message}${e.url ? ` @ ${e.url}` : ''}`).join('\n');
}

function filterErrors(errs, ignore) {
  if (!ignore) return errs;
  return errs.filter((e) => !matches(ignore, e));
}

// The kind of a collected entry: "error" for an uncaught error or a
// console.error, else the console level it was logged at ("warning", ...).
function kindOf(entry) {
  return entry.type === 'pageerror' || entry.type === 'console.error' ? 'error' : String(entry.type).replace(/^console\./, '');
}

// A check handles the kind of entries it read: the end-of-scenario report
// leaves those out and still reports the others.
function markHandled(world, kind) {
  if (!world._jsHandledKinds) world._jsHandledKinds = new Set();
  world._jsHandledKinds.add(kind);
}

function reportWarning(scope, errs) {
  const name = (scope && scope.pickle && scope.pickle.name) || 'scenario';
  // Yellow ANSI when FORCE_COLOR is on, plain otherwise — let the runtime
  // decide. cucumber-js sets FORCE_COLOR=1 by default in interactive shells.
  const head = `[webship-js] JavaScript errors during "${name}" (mode=warn):`;
  process.stderr.write(`\n\x1b[33m${head}\n${formatErrors(errs)}\x1b[0m\n`);
}

// ---------------------------------------------------------------------------
// Before — attach listeners + (optional) pre-snapshot.
// ---------------------------------------------------------------------------

/**
 * Collect the uncaught errors and the console messages of the captured
 * levels of a page into the World's list.
 */
function captureErrors(world, page) {
  const settings = world._jsSettings;
  if (!page || !settings || settings.mode === 'off') return;
  const levels = new Set(settings.levels);
  page.on('pageerror', (err) => {
    world._jsErrors.push({ type: 'pageerror', message: redactSecrets(String(err && err.message || err)) });
  });
  page.on('console', (msg) => {
    if (levels.has(msg.type())) {
      const where = typeof msg.location === 'function' ? msg.location() : null;
      world._jsErrors.push({ type: `console.${msg.type()}`, message: redactSecrets(msg.text()), url: redactSecrets((where && where.url) || '') });
    }
  });
}

// A page opened by a step in a new browser context (the first page of the
// scenario is set up by the Before hook below, which runs after webship.js
// opened it).
onNewPage((world, page) => {
  if (world._jsSettings) captureErrors(world, page);
});

Before(function (scope) {
  // Secrets are hidden as the entries are collected, so no path out of the
  // list (the report, the checks, a pack that reads it) carries them.
  setRedaction(((this.parameters && this.parameters.javascript) || {}).redact);
  this._jsErrors = [];
  this._jsErrorsAsserted = false;
  this._jsSettings = resolveSettings(this, scope);
  if (this._jsSettings.mode === 'off') return;
  if (!this.page) return;

  captureErrors(this, this.page);

  if (this._jsSettings.beforeScenario) {
    // Pre-scenario snapshot — typically empty unless the same page is reused.
    const errs = filterErrors(this._jsErrors, this._jsSettings.ignore);
    if (errs.length > 0) {
      process.stderr.write(
        `\n\x1b[33m[webship-js] Pre-scenario JavaScript errors:\n${formatErrors(errs)}\x1b[0m\n`
      );
    }
  }
});

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

/**
 * Assert that no JavaScript errors have been collected so far: uncaught
 * errors and console.error. A console warning is not an error, even when
 * warnings are captured.
 *
 * Always fails on error (ignoring the active mode) — this is the explicit
 * "hard check" step. Calling it also leaves the errors out of the
 * auto-report at scenario end, so a single error is not reported twice;
 * captured warnings are still reported there.
 *
 * Example #1: Then there should be no JavaScript errors
 * Example #2: And there should be no JavaScript errors
 * Example #3: But there should be no JavaScript errors
 * Example #4: Then there should be no JavaScript errors
 * Example #5: Then there should be no JavaScript errors
 *
 */
Then(/^there should be no JavaScript errors$/, function () {
  markHandled(this, 'error');
  const errs = filterErrors(this._jsErrors || [], this._jsSettings && this._jsSettings.ignore)
    .filter((e) => kindOf(e) === 'error');
  if (errs.length === 0) return;
  assert.fail(`JavaScript errors detected:\n${formatErrors(errs)}`);
});

/**
 * Assert that no JavaScript console warnings were collected. Requires
 * 'warning' to be in the captured console levels (see worldParameters or
 * WEBSHIP_JS_ERROR_LEVELS). The warnings are left out of the auto-report at
 * scenario end; errors are still reported there.
 *
 * Example #1: Then there should be no JavaScript warnings
 * Example #2: And there should be no JavaScript warnings
 * Example #3: But there should be no JavaScript warnings
 * Example #4: Then there should be no JavaScript warnings
 * Example #5: Then there should be no JavaScript warnings
 *
 */
Then(/^there should be no JavaScript warnings$/, function () {
  markHandled(this, 'warning');
  const errs = (this._jsErrors || []).filter((e) => kindOf(e) === 'warning');
  if (errs.length === 0) return;
  assert.fail(`JavaScript warnings detected:\n${formatErrors(errs)}`);
});

/**
 * Assert that no collected JavaScript error message matches a regular
 * expression. Useful when some noise is unavoidable but a specific bug
 * pattern must never appear. A console message is read with the address it
 * came from too ("<text> @ <address>"), so a pattern can name a resource.
 * Like the other two checks, it handles the errors it read: the
 * end-of-scenario report, in "fail" mode too, does not fail the scenario on
 * the noise the step tolerated.
 *
 * Example #1: Then JavaScript errors should not match "TypeError"
 * Example #2: Then JavaScript errors should not match "is not a function"
 * Example #3: And JavaScript errors should not match "Cannot read property"
 * Example #4: Then JavaScript errors should not match "ReferenceError: .* is not defined"
 * Example #5: Then JavaScript errors should not match "Uncaught"
 * Example #6: Then JavaScript errors should not match "@ https?://[^/]+/api/"
 *
 */
Then(/^JavaScript errors should not match "([^"]*)"$/, function (pattern) {
  this._jsErrorsAsserted = true;
  let re;
  try { re = new RegExp(pattern); }
  catch (e) {
    assert.fail(`Invalid regular expression: "${pattern}" — ${e.message}`);
  }
  const errs = (this._jsErrors || []).filter((e) => matches(re, e));
  if (errs.length === 0) return;
  assert.fail(`JavaScript errors matched /${pattern}/:\n${formatErrors(errs)}`);
});

/**
 * Forget the JavaScript errors and warnings collected so far: the scenario
 * starts over from here. Use it after a step that logs an error on purpose
 * (a failure the scenario provokes and checks), so the checks that follow,
 * and the report at the end of the scenario in every mode, read only what
 * comes after it. A check made before it ("there should be no JavaScript
 * errors", "JavaScript errors should not match") no longer covers what comes
 * after: the end-of-scenario report reads it again.
 *
 * Clear after checking the deliberate failure, never before, so the error is
 * still on record while the scenario looks at how the page handled it.
 *
 * Example #1: When I clear the recorded JavaScript errors
 * Example #2: Then ".error-banner" should be visible within 3 seconds
 *               When I clear the recorded JavaScript errors
 *               And I press "Try again"
 *               Then there should be no JavaScript errors
 * Example #3: And we clear the recorded JavaScript errors
 * Example #4: Given I am on "/checkout"
 *               And the URL "**\/api/payment" returns status 500 with body "Internal Server Error"
 *               When I press "Place order"
 *               Then I should see "The payment failed"
 *               When I clear the recorded JavaScript errors
 * Example #5: When I clear the recorded JavaScript errors
 *               Then print JavaScript errors
 *
 */
When(/^(I |we )*clear the recorded JavaScript errors$/, function (pronoun) {
  // Emptied in place: a pack or a project hook may hold the list.
  if (Array.isArray(this._jsErrors)) this._jsErrors.length = 0;
  else this._jsErrors = [];
  this._jsErrorsAsserted = false;
  this._jsHandledKinds = new Set();
});

/**
 * Print the JavaScript errors collected so far. Diagnostic only — never
 * asserts, never fails. Useful inside a scenario being debugged.
 *
 * Example #1: Then print JavaScript errors
 * Example #2: And print JavaScript errors
 * Example #3: But print JavaScript errors
 * Example #4: Then print JavaScript errors
 * Example #5: Then print JavaScript errors
 *
 */
Then(/^print JavaScript errors$/, function () {
  const errs = this._jsErrors || [];
  if (errs.length === 0) {
    console.log('\n--- JavaScript errors: none ---');
    return;
  }
  console.log('\n--- JavaScript errors ---');
  console.log(formatErrors(errs));
});

// ---------------------------------------------------------------------------
// After — report per mode.
// ---------------------------------------------------------------------------

After(function (scope) {
  const s = this._jsSettings || resolveSettings(this, scope);
  if (s.mode === 'off') return;
  if (!s.afterScenario) return;
  if (this._jsErrorsAsserted) return;            // already handled by explicit step

  const handled = this._jsHandledKinds || new Set();
  const errs = filterErrors(this._jsErrors || [], s.ignore).filter((e) => !handled.has(kindOf(e)));
  if (errs.length === 0) return;

  if (s.mode === 'fail') {
    assert.fail(`JavaScript errors detected during scenario:\n${formatErrors(errs)}`);
  } else {
    reportWarning(scope, errs);
  }
});
