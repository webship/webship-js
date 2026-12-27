'use strict';

const { friendly, failure, registeredNameHint, waitBudget, readUntil } = require('./webship');

// Web-first assertion steps — each matcher polls the live page until the
// condition holds or the per-step timeout elapses. The assertion IS the
// wait, so no `wait for AJAX` is required between an action and its check.
//
// Pattern (all steps):  "<selector>" should [not] be <state>  [within N seconds]
// Default budget is the lookup length (worldParameters.timeouts.lookup, 5 s by
// default); override with the trailing "within N seconds" clause.

const { Then, When } = require('@cucumber/cucumber');
const assert = require('assert');
const { OWN_LENGTH } = require('./wait.steps');

function parseTimeout(secondsStr, world) {
  const n = secondsStr ? parseInt(secondsStr, 10) : 0;
  return n > 0 ? n * 1000 : waitBudget(world, 'lookup');
}

// Collapse every run of whitespace (line breaks, tabs, non-breaking spaces) to
// one space and trim, so markup that wraps a line does not change the text a
// visitor reads.
function normalizeText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

// Read fn() until `predicate` passes, or timeout, with readUntil() (bounded by
// withinTimeLimit). Returns the last value seen. The matchers that call it take
// OWN_LENGTH: "within 60 seconds" runs past the step timeout. A read that
// throws is seen as its error. `context.hint`, when the step was given a name
// of the selector registry, goes into the failure with the page.
async function poll(fn, predicate, timeout, message, context) {
  let last;
  let passed = false;
  const read = async () => {
    try {
      last = await fn();
    } catch (e) {
      last = e;
    }
    return last;
  };
  await readUntil(context, read, (v) => !(v instanceof Error) && (passed = !!predicate(v)), timeout);
  if (passed) return last;
  const seen = typeof last === 'object' ? JSON.stringify(last) : String(last);
  if (context && context.hint) {
    throw failure(context.page, `${message}.`, { found: `last seen: ${seen}`, hint: context.hint });
  }
  throw friendly(`${message} (last seen: ${seen})`);
}

// The " within N seconds" a step was given, to repeat it in a hint.
function within(sec) {
  return sec ? ` within ${sec} seconds` : '';
}

// The failure context of a web-first step given a name of the selector
// registry: the same step with the selector, and the bare-name step that
// reads the registry when there is one.
function registryContext(world, selector, sameStep, bare) {
  return { page: world.page, hint: registeredNameHint(world, selector, { bare, withSelector: sameStep }) };
}

async function checkState(locator, state) {
  switch (state) {
    case 'visible':  return locator.first().isVisible();
    case 'hidden':   return !(await locator.first().isVisible().catch(() => false));
    case 'attached': return (await locator.count()) > 0;
    case 'focused':  return locator.first().evaluate((el) => el === document.activeElement);
    case 'enabled':  return locator.first().isEnabled();
    case 'disabled': return locator.first().isDisabled();
    case 'editable': return locator.first().isEditable();
  }
  return false;
}

// ---------------------------------------------------------------------------
// State matchers
// ---------------------------------------------------------------------------

/**
 * Auto-retrying state assertion. Polls the live page until the matcher passes
 * or the budget elapses. Default budget: the lookup length (5 s by default).
 *
 * Example #1: Then "#dashboard" should be visible
 * Example #2: Then ".success-banner" should be visible within 10 seconds
 * Example #3: And "[data-testid=signup-cta]" should be focused
 * Example #4: Then "button.submit" should be enabled
 * Example #5: Then "input#email" should be editable
 *
 */
Then(/^"([^"]*)" should be (visible|hidden|attached|focused|enabled|disabled|editable)(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, state, sec) {
  const loc = this.page.locator(selector);
  await poll(
    () => checkState(loc, state),
    (v) => v === true,
    parseTimeout(sec, this),
    `Expected "${selector}" to be ${state}`,
    registryContext(this, selector, (s) => `"${s}" should be ${state}${within(sec)}`,
      { visible: 'I see visible {name}', hidden: "I don't see {name}", focused: 'I see {name} has focus' }[state])
  );
});

/**
 * Auto-retrying negated state assertion.
 *
 * Example #1: Then "#loading-spinner" should not be visible
 * Example #2: Then ".error" should not be visible within 5 seconds
 * Example #3: And "button.submit" should not be disabled
 * Example #4: Then "input#email" should not be editable
 * Example #5: Then "[data-testid=password]" should not be focused
 *
 */
Then(/^"([^"]*)" should not be (visible|hidden|attached|focused|enabled|disabled|editable)(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, state, sec) {
  const loc = this.page.locator(selector);
  await poll(
    () => checkState(loc, state),
    (v) => v === false,
    parseTimeout(sec, this),
    `Expected "${selector}" to not be ${state}`,
    registryContext(this, selector, (s) => `"${s}" should not be ${state}${within(sec)}`,
      { visible: "I don't see {name}", hidden: 'I see visible {name}' }[state])
  );
});

/**
 * Assert an element's bounding box overlaps the visible viewport rectangle.
 *
 * Example #1: Then "#hero" should be in the viewport
 * Example #2: Then "[data-testid=cta]" should be in the viewport within 3 seconds
 * Example #3: When I scroll to the element "#footer"
 *               Then "#footer" should be in the viewport
 * Example #4: Then "h1" should be in the viewport
 * Example #5: Then ".banner" should be in the viewport
 *
 */
Then(/^"([^"]*)" should be in the viewport(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, sec) {
  const loc = this.page.locator(selector).first();
  await poll(
    async () => loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < (window.innerHeight || 0)
          && r.right > 0 && r.left < (window.innerWidth || 0);
    }),
    (v) => v === true,
    parseTimeout(sec, this),
    `Expected "${selector}" to be in viewport`,
    registryContext(this, selector, (s) => `"${s}" should be in the viewport${within(sec)}`)
  );
});

/**
 * Assert an element is OUTSIDE the visible viewport rectangle.
 *
 * Example #1: Then "#footer" should not be in the viewport
 * Example #2: Then "[data-testid=hidden]" should not be in the viewport within 3 seconds
 * Example #3: And ".off-screen" should not be in the viewport
 * Example #4: Then "section.below-fold" should not be in the viewport
 * Example #5: When I scroll to the top
 *               Then "#footer" should not be in the viewport
 *
 */
Then(/^"([^"]*)" should not be in the viewport(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, sec) {
  const loc = this.page.locator(selector).first();
  await poll(
    async () => loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < (window.innerHeight || 0)
          && r.right > 0 && r.left < (window.innerWidth || 0);
    }).catch(() => false),
    (v) => v === false,
    parseTimeout(sec, this),
    `Expected "${selector}" to not be in viewport`,
    registryContext(this, selector, (s) => `"${s}" should not be in the viewport${within(sec)}`)
  );
});

/**
 * Assert exactly N elements match a selector (auto-retry).
 *
 * Example #1: Then ".product-card" should have a count of 12
 * Example #2: Then ".error" should have a count of 0 within 5 seconds
 * Example #3: And "tr" should have a count of 21
 * Example #4: Then "[data-testid=item]" should have a count of 5
 * Example #5: Then ".feed-item" should have a count of 25 within 10 seconds
 *
 */
Then(/^"([^"]*)" should have a count of (\d+)(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, count, sec) {
  const expected = parseInt(count, 10);
  const loc = this.page.locator(selector);
  await poll(
    () => loc.count(),
    (v) => v === expected,
    parseTimeout(sec, this),
    `Expected "${selector}" count to be ${expected}`,
    registryContext(this, selector, (s) => `"${s}" should have a count of ${expected}${within(sec)}`)
  );
});

/**
 * Assert an element's textContent equals an expected string (trimmed).
 *
 * Example #1: Then "h1" should have text "Welcome"
 * Example #2: Then ".badge" should have text "12" within 3 seconds
 * Example #3: And ".total" should have text "$99.00"
 * Example #4: Then "[data-testid=subtitle]" should have text "Premium"
 * Example #5: Then ".alert" should have text "Saved"
 *
 */
Then(/^"([^"]*)" should have text "([^"]*)"(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, text, sec) {
  const loc = this.page.locator(selector).first();
  await poll(
    () => loc.textContent(),
    (v) => (v || '').trim() === text,
    parseTimeout(sec, this),
    `Expected "${selector}" text to be "${text}"`,
    registryContext(this, selector, (s) => `"${s}" should have text "${text}"${within(sec)}`)
  );
});

/**
 * Assert an element's textContent contains an expected substring. Runs of
 * whitespace are collapsed to one space and trimmed on both sides first, so
 * markup that wraps a line still matches. Use `should have text` for the
 * exact match.
 *
 * Example #1: Then "h1" should contain text "Welcome"
 * Example #2: Then ".badge" should contain text "unread" within 3 seconds
 * Example #3: And ".total" should contain text "$99"
 * Example #4: Then "[data-testid=subtitle]" should contain text "Premium"
 * Example #5: Then ".alert" should contain text "Saved"
 *
 */
Then(/^"([^"]*)" should contain text "([^"]*)"(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, text, sec) {
  const loc = this.page.locator(selector).first();
  const expected = normalizeText(text);
  await poll(
    async () => normalizeText(await loc.textContent()),
    (v) => v.includes(expected),
    parseTimeout(sec, this),
    `Expected "${selector}" to contain text "${text}"`,
    registryContext(this, selector, (s) => `"${s}" should contain text "${text}"${within(sec)}`)
  );
});

/**
 * Assert an input's `value` property equals an expected string.
 *
 * Example #1: Then "#email" should have value "alice@example.com"
 * Example #2: Then "input[name=q]" should have value "laptops"
 * Example #3: And "[data-testid=phone]" should have value "0790000000"
 * Example #4: Then "#bio" should have value "" within 3 seconds
 * Example #5: Then "select#country" should have value "JO"
 *
 */
Then(/^"([^"]*)" should have value "([^"]*)"(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, value, sec) {
  const loc = this.page.locator(selector).first();
  await poll(
    () => loc.inputValue(),
    (v) => v === value,
    parseTimeout(sec, this),
    `Expected "${selector}" value to be "${value}"`,
    registryContext(this, selector, (s) => `"${s}" should have value "${value}"${within(sec)}`)
  );
});

/**
 * Assert an element's attribute equals an expected value.
 *
 * Example #1: Then "#tab-1" should have attribute "aria-selected" with value "true"
 * Example #2: Then "[data-testid=cta]" should have attribute "data-state" with value "open"
 * Example #3: And "img.logo" should have attribute "alt" with value "Webship.co"
 * Example #4: Then "a.signup" should have attribute "href" with value "/signup"
 * Example #5: Then "input#email" should have attribute "type" with value "email"
 *
 */
Then(/^"([^"]*)" should have attribute "([^"]*)" with value "([^"]*)"(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, attr, value, sec) {
  const loc = this.page.locator(selector).first();
  await poll(
    () => loc.getAttribute(attr),
    (v) => v === value,
    parseTimeout(sec, this),
    `Expected "${selector}" attribute "${attr}" to be "${value}"`,
    registryContext(this, selector, (s) => `"${s}" should have attribute "${attr}" with value "${value}"${within(sec)}`)
  );
});

/**
 * Assert an element's `class` attribute contains a class token.
 *
 * Example #1: Then "#tab-1" should have class "is-active"
 * Example #2: Then ".modal" should have class "show" within 3 seconds
 * Example #3: And ".dropdown" should have class "open"
 * Example #4: Then "tr.row-1" should have class "selected"
 * Example #5: Then "[data-testid=card]" should have class "highlighted"
 *
 */
Then(/^"([^"]*)" should have class "([^"]*)"(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (selector, cls, sec) {
  const loc = this.page.locator(selector).first();
  await poll(
    () => loc.getAttribute('class'),
    (v) => (v || '').split(/\s+/).includes(cls),
    parseTimeout(sec, this),
    `Expected "${selector}" to have class "${cls}"`,
    registryContext(this, selector, (s) => `"${s}" should have class "${cls}"${within(sec)}`)
  );
});

/**
 * Click an element by its accessible role + name (Playwright `getByRole`).
 *
 * Example #1: When I click the "Sign in" button
 * Example #2: When I click the "Profile" link
 * Example #3: And we click the "Notifications" tab
 * Example #4: When I click the "Subscribe" checkbox
 * Example #5: When I click the "Premium" radio
 *
 */
When(/^(I |we )*click the "([^"]*)" (button|link|tab|menuitem|checkbox|radio|option)$/, async function (pronoun, name, role) {
  await this.page.getByRole(role, { name }).first().click();
});

/**
 * Assert a role-addressed element is visible, or not (auto-retry).
 *
 * The name is the element's accessible name, matched whole (letter case and
 * all): `the "Next" link` is not passed by a "Next steps" link. The positive
 * form passes when any element of that role and name is visible, so a hidden
 * copy (a collapsed menu's) does not fail it; the `not` form passes when none
 * is visible, missing ones included. Waits for the lookup length of the
 * configuration (`worldParameters.timeouts.lookup`), or the time given.
 *
 * Example #1: Then the "Save changes" button should be visible
 * Example #2: Then the "Profile" link should be visible within 5 seconds
 * Example #3: And the "Privacy" tab should be visible
 * Example #4: Then the "I agree" checkbox should be visible
 * Example #5: Then the "Premium" radio should be visible
 * Example #6: Then the "Next" link should not be visible
 * Example #7: And the "Delete" button should not be visible within 3 seconds
 * Example #8: Then the "Billing" tab should not be visible
 */
Then(/^the "([^"]*)" (button|link|tab|menuitem|checkbox|radio|option) should (not )?be visible(?: within (\d+) seconds?)?$/, OWN_LENGTH, async function (name, role, not, sec) {
  const page = this.page;
  const named = page.getByRole(role, { name, exact: true });
  const count = () => named.filter({ visible: true }).count();
  const shown = await readUntil(this, count, (n) => (not ? n === 0 : n > 0), parseTimeout(sec, this));
  if (typeof shown === 'number' && (not ? shown === 0 : shown > 0)) return;
  if (not) {
    throw failure(page, `The ${role} "${name}" is visible, but it should not be.`, {
      found: shown === 1 ? `one visible ${role} named "${name}"` : `${shown} visible ${role}s named "${name}"`,
      hint: `the step waited ${sec ? `${sec} seconds` : 'the lookup length'} for it to go; a ${role} that goes after an action is gone once that action is done.`,
    });
  }
  const hidden = await page.getByRole(role, { name, exact: true, includeHidden: true }).count();
  const similar = await visibleNames(page.getByRole(role, { name }).filter({ visible: true }));
  throw failure(page, `No visible ${role} is named "${name}".`, {
    found: [
      hidden ? `${hidden === 1 ? `a ${role}` : `${hidden} ${role}s`} named "${name}", hidden` : '',
      similar.length ? `visible ${role}s whose name holds it: ${similar.map((n) => `"${n}"`).join(', ')}` : `no visible ${role} whose name holds "${name}"`,
    ].filter(Boolean).join('; '),
    hint: 'the name is matched whole, letter case included; a hidden one shows once what holds it (a menu, a tab) is opened.',
  });
});

// The names of the elements a locator matches, as a person reads them: the
// aria-label, else the text. Read only, for a failure.
async function visibleNames(loc) {
  try {
    return await loc.evaluateAll((nodes) => nodes.slice(0, 5).map((node) =>
      (node.getAttribute('aria-label') || node.innerText || node.value || '').replace(/\s+/g, ' ').trim()));
  } catch {
    return [];
  }
}
