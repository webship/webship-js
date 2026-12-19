'use strict';

const { friendly, failure } = require('./webship');

// Simulate keyboard interactions on the page or on a specific element, once
// or a number of times in a row (a keyboard walk through a form).

const { When } = require('@cucumber/cucumber');

// Common name aliases — lowercase names like "enter", "tab".
function normalizeKey(key) {
  const map = {
    enter: 'Enter', return: 'Enter', tab: 'Tab', escape: 'Escape', esc: 'Escape',
    space: 'Space', backspace: 'Backspace', delete: 'Delete',
    up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
    home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
  };
  const lower = key.toLowerCase();
  return map[lower] || key;
}

/**
 * Press a single key against the page (whatever element is currently focused).
 *
 * Common aliases (`enter`, `tab`, `esc`, `space`, `up/down/left/right`) are
 * normalised to Playwright's canonical key names.
 *
 * Example #1: When I press the key "Enter"
 * Example #2: When I press the key "Escape"
 * Example #3: And I press the key "Tab"
 * Example #4: When I press the key "ArrowDown"
 * Example #5: When I focus on the element "#search"
 *               And I press the key "Enter"
 *
 */
When(/^(I |we )*press the key "([^"]*)"$/, async function (pronoun, key) {
  try {
    await this.page.keyboard.press(normalizeKey(key));
  } catch (e) {
    throw friendly({
      action: `press the key "${key}"`,
      cause: e,
      hint: `use a real key name like Enter, Escape, Tab, ArrowDown, or a short alias (enter, esc, tab, up, down, left, right, space).`,
    });
  }
});

/**
 * Press a single key while a specific element is focused.
 *
 * Example #1: When I press the key "Enter" on the element "#search"
 * Example #2: When I press the key "Tab" on the element "input[type=email]"
 * Example #3: And I press the key "ArrowDown" on the element ".combobox"
 * Example #4: When I press the key "Backspace" on the element "#name"
 * Example #5: When I press the key "Escape" on the element "[role=dialog]"
 *
 */
When(/^(I |we )*press the key "([^"]*)" on the element "([^"]*)"$/, async function (pronoun, key, sel) {
  try {
    await this.page.locator(sel).first().press(normalizeKey(key));
  } catch (e) {
    throw friendly({
      action: `press the key "${key}" on "${sel}"`,
      cause: e,
      hint: `check that "${sel}" matches an element on the page that can be focused (input, button, link).`,
    });
  }
});

/**
 * Press a key combination against the page. Combos use `+` between modifiers
 * and the final key (e.g. `Control+a`, `Meta+s`, `Shift+Tab`).
 *
 * Example #1: When I press the keys "Control+a"
 * Example #2: When I press the keys "Meta+s"
 * Example #3: And I press the keys "Shift+Tab"
 * Example #4: When I press the keys "Alt+ArrowLeft"
 * Example #5: When I press the keys "Control+Shift+P"
 *
 */
When(/^(I |we )*press the keys "([^"]*)"$/, async function (pronoun, keys) {
  try {
    await this.page.keyboard.press(keys);
  } catch (e) {
    throw friendly({
      action: `press the keys "${keys}"`,
      cause: e,
      hint: `use a "+" between modifier and key, e.g. "Control+a", "Meta+s", or "Shift+Tab".`,
    });
  }
});

/**
 * Press a key combination while a specific element is focused.
 *
 * Example #1: When I press the keys "Control+a" on the element "#editor"
 * Example #2: When I press the keys "Meta+s" on the element "form"
 * Example #3: And I press the keys "Shift+Tab" on the element "#email"
 * Example #4: When I press the keys "Control+Enter" on the element "#message"
 * Example #5: When I press the keys "Alt+Down" on the element ".combobox"
 *
 */
When(/^(I |we )*press the keys "([^"]*)" on the element "([^"]*)"$/, async function (pronoun, keys, sel) {
  try {
    await this.page.locator(sel).first().press(keys);
  } catch (e) {
    throw friendly({
      action: `press "${keys}" on "${sel}"`,
      cause: e,
      hint: `check the element exists and use "+" between modifier and key, e.g. "Control+s".`,
    });
  }
});

// The most presses a step makes: a mistyped count (300 for 3) stops at once
// rather than walking the page for minutes.
const MAX_PRESSES = 100;

function pressCount(page, text, what) {
  const n = parseInt(text, 10);
  if (n >= 1 && n <= MAX_PRESSES) return n;
  throw failure(page, `Cannot press ${what} ${text} times: the count must be from 1 to ${MAX_PRESSES}.`, {
    hint: 'press it in steps of a sensible size, or use a step that reaches the place at once (focus on the element, scroll to it).',
  });
}

/**
 * Press a key, or a key combination, a number of times in a row against
 * the page (whatever element is focused at each press): the keyboard walk
 * of a form, a list or a menu. "key" takes one key and its aliases (`tab`,
 * `down`, `esc`), "keys" a combination (`Shift+Tab`). Each press is a real
 * key event, so the browser moves the focus as it would for a person; the
 * page settles once after the last press.
 *
 * Example #1: When I press the key "Tab" 3 times
 *               Then the focused element should match "#email"
 * Example #2: When I press the key "ArrowDown" 2 times
 * Example #3: And we press the key "tab" 4 times
 * Example #4: When I press the keys "Shift+Tab" 2 times
 * Example #5: When I press the key "Backspace" 5 times
 *
 */
When(/^(I |we )*press the (key|keys) "([^"]*)" (\d+) times?$/, async function (pronoun, kind, key, count) {
  const times = pressCount(this.page, count, `the ${kind} "${key}"`);
  const name = kind === 'key' ? normalizeKey(key) : key;
  for (let i = 1; i <= times; i += 1) {
    try {
      await this.page.keyboard.press(name);
    } catch (e) {
      throw friendly({
        action: `press the ${kind} "${key}" (press ${i} of ${times})`,
        cause: e,
        hint: kind === 'key'
          ? 'use a real key name like Enter, Escape, Tab, ArrowDown, or a short alias (enter, esc, tab, up, down, left, right, space).'
          : 'use a "+" between modifier and key, e.g. "Shift+Tab" or "Control+z".',
      });
    }
  }
});

/**
 * Press a key, or a key combination, a number of times in a row while a
 * specific element is focused: the first press focuses it, and every press
 * goes to it (moving the caret in a field, stepping through the options of a
 * list box).
 *
 * Example #1: When I press the key "ArrowDown" 3 times on the element "#country"
 * Example #2: When I press the key "Backspace" 4 times on the element "#name"
 * Example #3: And we press the key "right" 2 times on the element "#slider"
 * Example #4: When I press the keys "Control+z" 2 times on the element "#editor"
 * Example #5: When I press the key "ArrowUp" 1 time on the element "#quantity"
 *
 */
When(/^(I |we )*press the (key|keys) "([^"]*)" (\d+) times? on the element "([^"]*)"$/, async function (pronoun, kind, key, count, sel) {
  const times = pressCount(this.page, count, `the ${kind} "${key}"`);
  const name = kind === 'key' ? normalizeKey(key) : key;
  const target = this.page.locator(sel).first();
  for (let i = 1; i <= times; i += 1) {
    try {
      await target.press(name);
    } catch (e) {
      throw friendly({
        action: `press the ${kind} "${key}" on "${sel}" (press ${i} of ${times})`,
        cause: e,
        hint: `check that "${sel}" matches an element on the page that can be focused (input, button, link).`,
      });
    }
  }
});
