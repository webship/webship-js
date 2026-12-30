'use strict';

// All form interaction step definitions live here:
// fill in (label, attribute, table), select / additionally select,
// check / uncheck, radio buttons.

const { When } = require('@cucumber/cucumber');
const { buildSelector, fillField, fillLocator, friendly, failure, humanize, isTimeout, oneVisible, setChecked, waitBudget, seconds } = require('./webship');

// ---------------------------------------------------------------------------
// Fill — by label, attribute, table, reverse syntax
// ---------------------------------------------------------------------------

/**
 * Fill an input field located by its label, placeholder, or name.
 * An empty value ("") empties the field. A label that names several fields,
 * one of them visible (the others copies in the page's closed dialogs), fills
 * the visible one; two visible fields under one label are an ambiguity, and
 * the step says so.
 *
 * Example #1: When I fill in "Username" with "John Smith"
 * Example #2: When I fill in "Email" with "jon@example.com"
 * Example #3: And we fill in "Organization" with "Webship.co"
 * Example #4: And I fill in "Password" with "1234"
 * Example #5: When we fill in "Search" with "webship"
 *
 */
When(/^(I |we )*fill in "([^"]*)?" with "([^"]*)?"$/, async function (pronounCase, field, value) {
  await fillField(this.page, field, value, this);
});

/**
 * The form a step names, the way a person names it: a form whose accessible
 * name is the text (`aria-label`, `aria-labelledby`), a form or a fieldset
 * whose heading or legend says it, a form whose button says it, or a form
 * that comes right after a heading that says it. Waits for one of them to be
 * visible for `timeout` ms; null when none is.
 *
 * @param {import('playwright').Page} page
 * @param {string} name
 * @param {number} timeout - ms.
 * @returns {Promise<import('playwright').Locator|null>}
 */
async function namedForm(page, name, timeout) {
  const exact = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}\\s*$`);
  const headings = 'legend, h1, h2, h3, h4, h5, h6, [role="heading"]';
  const groups = [
    page.getByRole('form', { name, exact: true }),
    page.locator('form, fieldset').filter({ has: page.locator(headings).filter({ hasText: exact }) }),
    page.locator('form').filter({ has: page.getByRole('button', { name, exact: true }) }),
  ];
  if (!/["\\]/.test(name)) {
    groups.push(page.locator(`xpath=//*[self::h1 or self::h2 or self::h3 or self::h4 or self::h5 or self::h6][normalize-space(.)="${name.replace(/\s+/g, ' ').trim()}"]/following-sibling::form[1]`));
  }
  try {
    await groups.reduce((any, group) => any.or(group)).filter({ visible: true }).first().waitFor({ state: 'visible', timeout });
  } catch (e) {
    if (!isTimeout(e)) throw e;
    return null;
  }
  for (const group of groups) {
    const visible = group.filter({ visible: true });
    if (await visible.count() > 0) return visible.first();
  }
  return null;
}

/**
 * Fill a field inside one form, for a page with two forms that use the same
 * labels (a sign-in form and a sign-up form side by side). The form is named
 * by its accessible name, its heading or legend, the text of its button, or
 * a heading right before it; the field inside it as `I fill in` finds one
 * (its label, its placeholder, its name). An empty value ("") empties the
 * field. Both wait up to the lookup length (`worldParameters.timeouts.lookup`).
 *
 * Example #1: When I fill in "Email address" with "jane@example.com" in the "Register" form
 * Example #2: When I fill in "Password" with "s3cret-pass" in the "Log In" form
 * Example #3: And we fill in "Email address" with "sam@example.com" in the "Log In" form
 * Example #4: When I fill in "Confirm password" with "s3cret-pass" in the "Register" form
 * Example #5: And I fill in "Search" with "bread" in "Search the shop" form
 *
 */
When(/^(I |we )*fill in "([^"]*)?" with "([^"]*)?" in( the)* "([^"]*)?" form$/, async function (pronounCase, field, value, theCase, formName) {
  const timeout = waitBudget(this, 'lookup');
  const form = await namedForm(this.page, formName, timeout);
  if (!form) {
    const shown = await this.page.locator('form').filter({ visible: true }).evaluateAll((forms) => forms.map((f) => {
      const named = f.getAttribute('aria-label') || (f.querySelector('legend, h1, h2, h3, h4, h5, h6') || {}).textContent ||
        (f.querySelector('button, input[type="submit"]') || {}).textContent || (f.querySelector('input[type="submit"]') || {}).value || '';
      return String(named).replace(/\s+/g, ' ').trim();
    })).catch(() => []);
    throw failure(this.page, `Could not fill in "${field}": no visible form is named "${formName}".`, {
      found: shown.length ? `the forms on the page: ${shown.map((n) => (n ? `"${n}"` : 'a form with no name')).join(', ')}` : 'no visible form on the page',
      hint: `the step waited ${seconds(timeout)} for a form whose accessible name, heading, legend or button is exactly "${formName}", or a form right after a heading of that text; letter case counts.`,
    });
  }
  await fillField(this.page, field, value, this, { within: form, where: ` in the "${formName}" form` });
});

/**
 * Fill an input field located by its attribute. An empty value ("") empties
 * the field.
 *
 * Example #1: When I fill in "#uname" with "John Smith" by attr
 * Example #2: When I fill in "uname" with "John Smith" by attr
 * Example #3: And I fill in "pwordcss" with "1234" by "class" attr
 * Example #4: And I fill in "Your full name" with "John Smith" by its "placeholder" attribute
 * Example #5: When we fill in "email" with "jon@example.com" by its "name" attribute
 *
 */
When(/^(I |we )*fill in "([^"]*)?" with "([^"]*)?" by( its)*(?: "([^"]*)?")* (attribute|attr)$/, async function (pronounCase, attrValue, txtValue, itsCase, attr, attrWord) {
  await fillLocator(this.page, this.page.locator(buildSelector(attrValue, attr)).first(), txtValue, attrValue, this);
});

/**
 * Run a fill step whose Doc String is optional: with no Doc String the field
 * is cleared, with one it is filled with the Doc String's text.
 *
 * cucumber-js gives a step its Doc String as one more argument, and accepts
 * a definition only when it declares as many parameters as the step passes,
 * or one more for a callback. One step text cannot have two definitions, so
 * the definition declares one parameter after the captures and is a plain
 * (not async) function; cucumber-js fills that parameter with:
 *
 * - the Doc String, when the step has one: the definition returns the
 *   promise of the fill, as an async step does;
 * - its callback, when the step has none: the field is cleared and the
 *   callback is called when the fill ends, with its error if it fails.
 *
 * @param {string|Function} docStringOrDone - The last argument of the step.
 * @param {(text: string) => Promise<void>} fill - Fills the field with a text.
 * @returns {Promise<void>|undefined} The fill when the step has a Doc String.
 */
function fillWithOptionalDocString(docStringOrDone, fill) {
  if (typeof docStringOrDone === 'function') {
    const done = docStringOrDone;
    fill('').then(() => done(), done);
    return undefined;
  }
  return fill(docStringOrDone);
}

/**
 * Fill an input field located by its label with the text of a Doc String,
 * or clear it when the step has no Doc String. The text is filled exactly:
 * its line breaks and blank lines are kept, so a textarea gets several
 * lines. The field is found the way "I fill in "…" with "…"" finds it.
 *
 * Example #1: When I fill in "Username" with:
 * Example #2: And we fill in "Email" with:
 * Example #3: And I fill in "Password" with:
 * Example #4: When we fill in "Search" with:
 * Example #5: When I fill in "Comment" with:
 * Example #6: When I fill in "Description" with:
 *               """
 *               Line one
 *
 *               Line two
 *               """
 * Example #7: And we fill in "Comment" with:
 *               """
 *               Thank you for the quick reply.
 *               """
 *
 */
When(/^(I |we )*fill in "([^"]*)?" with:$/, function (pronounCase, field, docStringOrDone) {
  return fillWithOptionalDocString(docStringOrDone, (text) => fillField(this.page, field, text, this));
});

/**
 * Fill an input field located by its attribute with the text of a Doc
 * String, or clear it when the step has no Doc String. The text is filled
 * exactly: its line breaks and blank lines are kept.
 *
 * Example #1: When I fill in "#uname" with: by attr
 * Example #2: When I fill in "uname" with: by attr
 * Example #3: And I fill in "pwordcss" with: by "class" attr
 * Example #4: And I fill in "Your full name" with: by its "placeholder" attribute
 * Example #5: When we fill in "email" with: by its "name" attribute
 * Example #6: When I fill in "#description" with: by attr
 *               """
 *               Line one
 *
 *               Line two
 *               """
 * Example #7: And we fill in "message" with: by its "name" attribute
 *               """
 *               Thank you for the quick reply.
 *               """
 *
 */
When(/^(I |we )*fill in "([^"]*)?" with: by( its)*(?: "([^"]*)?")* (attribute|attr)$/, function (pronounCase, attrValue, itsCase, attr, attrWord, docStringOrDone) {
  return fillWithOptionalDocString(docStringOrDone, (text) => fillLocator(this.page, this.page.locator(buildSelector(attrValue, attr)).first(), text, attrValue, this));
});

/**
 * Fill an input field located by label (reverse syntax). An empty value ("")
 * empties the field.
 *
 * Example #1: When I fill in "jon-smith" for "Username"
 * Example #2: When we fill in "Testing" for "Organization options"
 * Example #3: And I fill in "1234" for "Password"
 * Example #4: When we fill in "jon@example.com" for "Email"
 * Example #5: And I fill in "Webship" for "Search"
 *
 */
When(/^(I |we )*fill in "([^"]*)?" for "([^"]*)?"$/, async function (pronounCase, value, field) {
  await fillField(this.page, field, value, this);
});

/**
 * Fill an input field located by attribute (reverse syntax). An empty value
 * ("") empties the field.
 *
 * Example #1: When I fill in "John Smith" for "#uname" by attr
 * Example #2: When I fill in "John Smith" for "uname" by attr
 * Example #3: And I fill in "1234" for "password" by "class" attr
 * Example #4: And I fill in "John Smith" for "Your full name" by its "placeholder" attribute
 * Example #5: When we fill in "jon@example.com" for "email" by its "name" attribute
 *
 */
When(/^(I |we )*fill in "([^"]*)?" for "([^"]*)?" by( its)*(?: "([^"]*)?")* (attribute|attr)$/, async function (pronounCase, txtValue, attrValue, itsCase, attr, attrWord) {
  await fillLocator(this.page, this.page.locator(buildSelector(attrValue, attr)).first(), txtValue, attrValue, this);
});

/**
 * Fills multiple form fields from a data table, located by their labels.
 *
 * Each row is `| label | value |`. Labels resolve via `<label for=...>`,
 * `placeholder`, or `[name]` — whichever matches first.
 *
 * Example #1: When I fill in the following:
 *               | Username | webshipco       |
 *               | Password | s3cret          |
 * Example #2: When we fill in the following:
 *               | Email        | jon@example.com  |
 *               | Organization | Webship.co       |
 * Example #3: And I fill in the following:
 *               | First name | Alice         |
 *               | Last name  | Smith         |
 *               | Country    | Jordan        |
 * Example #4: When I fill in the following:
 *               | Subject  | Bug report                  |
 *               | Message  | The submit button is hidden |
 * Example #5: When I fill in the following:
 *               | Card number | 4242 4242 4242 4242 |
 *               | Expiry      | 12/30               |
 *               | CVV         | 123                 |
 *
 */
When(/^(I |we )*fill in( the)* following:$/, async function (pronounCase, theCase, table) {
  for (const [field, value] of table.raw()) {
    await fillField(this.page, field, value, this);
  }
});

/**
 * Fills multiple form fields from a data table, located by attribute.
 *
 * Without an explicit attribute, each key is matched against id / class /
 * name / data-testid / data-test-id / data-test / data-cy / aria-label /
 * value / placeholder / title.
 *
 * Example #1: When I fill in the following: by attr
 *               | #uname     | John Smith        |
 *               | password   | s3cret            |
 * Example #2: When I fill in the following: by its "placeholder" attribute
 *               | Your full name | John Smith    |
 *               | Your Password  | s3cret        |
 * Example #3: When I fill in the following: by attribute
 *               | [data-testid=email]    | a@b.c   |
 *               | [data-testid=username] | alice   |
 * Example #4: When we fill in the following: by attr
 *               | first-name | Alice  |
 *               | last-name  | Smith  |
 * Example #5: When I fill in the following: by its "name" attribute
 *               | card_number | 4242 4242 4242 4242 |
 *               | exp_date    | 12/30               |
 *
 */
When(/^(I |we )*fill in( the)* following: by( its)*(?: "([^"]*)?")* (attribute|attr)$/, async function (pronounCase, theCase, itsCase, attr, attrWord, table) {
  for (const [attrValue, value] of table.raw()) {
    await fillLocator(this.page, this.page.locator(buildSelector(attrValue, attr)).first(), value, attrValue, this);
  }
});

// ---------------------------------------------------------------------------
// Select dropdown
// ---------------------------------------------------------------------------

/**
 * Find the select list a step names, waiting for it up to `timeout` ms.
 * A text that starts with `#`, `.` or `[` is a CSS selector, used as written;
 * any other text is the exact text of the label of the select list, else its
 * name, else its id, whatever its length. A label that names several lists,
 * exactly one of them visible, finds that one. A label that wraps its list
 * (`<label>Pickup day <select>…</select></label>`) names it too: the
 * accessible name of such a list takes in its selected option ("Pickup day
 * Friday"), so the exact-label lookup alone misses it.
 *
 * @param {import('playwright').Page} page
 * @param {string} name
 * @param {number} timeout - ms.
 * @returns {Promise<import('playwright').Locator|null>} null when nothing is found in time.
 */
async function selectList(page, name, timeout) {
  if (/^[#.[]/.test(name)) {
    const css = page.locator(name).first();
    try { await css.waitFor({ state: 'attached', timeout }); } catch (e) { if (!isTimeout(e)) throw e; return null; }
    return css;
  }
  const byLabel = page.getByLabel(name, { exact: true });
  const value = name.replace(/["\\]/g, '\\$&');
  const named = byLabel
    .or(page.locator(`select[name="${value}"]`))
    .or(page.locator(`select[id="${value}"]`));
  // The labels that wrap a select list and hold the text; which of them says
  // exactly the text is read once they are there.
  const wrapping = page.locator('label').filter({ has: page.locator('select') }).filter({ hasText: name });
  try {
    await named.or(wrapping.locator('select')).first().waitFor({ state: 'attached', timeout });
  } catch (e) {
    if (!isTimeout(e)) throw e;
    return null;
  }
  if (await named.count() > 0) {
    // A label that names several lists, one of them shown (the others in the page's closed dialogs): that one.
    if (await byLabel.count() > 1) {
      const visible = byLabel.filter({ visible: true });
      if (await visible.count() === 1) return visible;
    }
    return named.first();
  }
  const own = await wrapping.evaluateAll((labels) => labels.map((label) => {
    const copy = label.cloneNode(true);
    copy.querySelectorAll('select').forEach((el) => el.remove());
    return (copy.textContent || '').replace(/\s+/g, ' ').trim();
  }));
  const wanted = name.replace(/\s+/g, ' ').trim();
  const index = own.indexOf(wanted);
  return index === -1 ? null : wrapping.nth(index).locator('select').first();
}

/**
 * Select an option from a dropdown by label, id, class, or name.
 *
 * The select list is named by the exact text of its label (one word or
 * several; a label that wraps the list counts), by its name, by its id, or by
 * a CSS selector that starts with `#`, `.` or `[`. The option is named by its
 * text, else by its value; selecting by the value prints a note with the
 * option's text, the one a person reads. The step waits up to the lookup
 * length (`worldParameters.timeouts.lookup`, 5 seconds by default) for the
 * list and for the option (a list filled in by a request). A list that is not
 * there, or has no such option, fails with the options it has.
 *
 * Example #1: When I select "Mercedes" from "Cars"
 * Example #2: When I select "saab" from "#cars"
 * Example #3: When I select "Mercedes" from "cars"
 * Example #4: And we select "English" from "Language"
 * Example #5: When I select "Red" from "filters[colour]"
 *
 */
When(/^(I |we )*select "([^"]*)?" from "([^"]*)?"$/, async function (pronounCase, option, selectName) {
  const timeout = waitBudget(this, 'lookup');
  const loc = await selectList(this.page, selectName, timeout);
  if (!loc) {
    throw failure(this.page, /^[#.[]/.test(selectName)
      ? `No select list matches "${selectName}" after ${seconds(timeout)}.`
      : `No select list with the label, the name or the id "${selectName}" was found after ${seconds(timeout)}.`, {
      hint: 'name the select list by the exact text of its label, by its name or its id, or by a CSS selector that starts with #, . or [.',
    });
  }
  const text = new RegExp(`^\\s*${option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}\\s*$`);
  const byText = loc.locator('option').filter({ hasText: text });
  const byValue = loc.locator(`option[value="${option.replace(/["\\]/g, '\\$&')}"]`);
  // Wait for the option, by its text or by its value: a list a request fills in.
  try {
    await byText.or(byValue).first().waitFor({ state: 'attached', timeout });
  } catch (e) {
    if (!isTimeout(e)) throw e;
  }
  const options = await loc.evaluate((el) => Array.from(el.options || []).map((o) => o.label || o.text)).catch(() => []);
  const listed = options.length ? options.map((o) => `"${o}"`).join(', ') : 'no option';
  const label = await byText.count() > 0;
  if (!label && await byValue.count() === 0) {
    throw failure(this.page, `The select list "${selectName}" has no option "${option}".`, {
      found: listed,
      hint: 'name the option by its text or by its value, as the page writes it (the letter case counts). For a select list that takes several options, use: I additionally select',
    });
  }
  try {
    if (label) {
      await loc.selectOption({ label: (await byText.first().evaluate((o) => o.label || o.text)) }, { timeout });
    } else {
      await loc.selectOption({ value: option }, { timeout });
      const shown = await byValue.first().evaluate((o) => o.label || o.text).catch(() => '');
      console.warn(`[webship-js] Selected "${option}" from "${selectName}" by its value; a person reads "${shown}". Name the option by its text to select it the way a person does.`);
    }
  } catch (e) {
    throw failure(this.page, `Could not select "${option}" from "${selectName}".`, {
      found: listed,
      hint: `${humanize(e)}. A select list that is hidden or disabled cannot be changed.`,
    });
  }
});

/**
 * Add an option to a <select multiple> without clearing the existing selection.
 * Resolves the select by label, then by [name]/#id fallback.
 *
 * Example #1: When I additionally select "Red" from "Colors"
 * Example #2: When I additionally select "Blue" from "Colors"
 * Example #3: When we additionally select "Green" from "Colors"
 * Example #4: And additionally select "Yellow" from "Colors"
 * Example #5: When I additionally select "Admin" from "Roles"
 * Example #6: When we additionally select "Editor" from "Roles"
 * Example #7: When I additionally select "Viewer" from "Roles"
 * Example #8: And I additionally select "EN" from "Languages"
 * Example #9: When I additionally select "FR" from "Languages"
 * Example #10: When we additionally select "ES" from "Languages"
 *
 * Advanced:
 * Example #11: Build a full multi-selection in sequence:
 *   When I select "Red" from "Colors"
 *   And  I additionally select "Blue" from "Colors"
 *   And  I additionally select "Green" from "Colors"
 * Example #12: Works against a [name] select:
 *   When I additionally select "tag-a" from "tags"
 *   And  I additionally select "tag-b" from "tags"
 * Example #13: Confirm the select stays multi-valued after adds:
 *   When I select "One" from "Items"
 *   And  I additionally select "Two" from "Items"
 */
When(/^(I |we )*additionally select "([^"]*)" from "([^"]*)"$/, async function (pronounCase, option, select) {
  const loc = this.page.getByLabel(select).or(
    this.page.locator(`select[name="${select}"], select#${select}`)
  ).first();

  const currentValues = await loc.evaluate((el) => {
    if (!el || !el.selectedOptions) return [];
    return Array.from(el.selectedOptions).map((o) => o.value);
  });

  const nextValueForLabel = await loc.evaluate((el, label) => {
    const opt = Array.from(el.options || []).find((o) => o.label === label || o.text === label);
    return opt ? opt.value : null;
  }, option);

  if (nextValueForLabel === null) {
    throw friendly(`Option "${option}" not found in select "${select}".`);
  }

  const combined = Array.from(new Set([...currentValues, nextValueForLabel]));
  await loc.selectOption(combined);
});

// ---------------------------------------------------------------------------
// Checkbox / radio
// ---------------------------------------------------------------------------

/**
 * Checks the specified checkbox by label, id, class, or name. A toggle
 * switch whose slider covers its checkbox, and a checkbox whose label draws
 * the box, are clicked through their label, as a person does. A label that
 * names several checkboxes, one of them visible, takes the visible one.
 *
 * Example #1: When I check "Remember me"
 * Example #2: When we check "Put site into maintenance mode"
 * Example #3: And I check "#newsletter"
 * Example #4: And we check ".terms-and-conditions"
 * Example #5: When I check "I agree to the terms"
 *
 */
When(/^(I |we )*check "([^"]*)?"$/, async function (pronounCase, item) {
  try {
    if (item.startsWith('#') || item.startsWith('.')) {
      await setChecked(this.page.locator(item), true, { world: this });
    } else {
      const byLabel = this.page.getByLabel(item, { exact: true });
      if (await byLabel.count() > 0) {
        await setChecked(await oneVisible(byLabel), true, { world: this });
      } else {
        await setChecked(this.page.locator(`input[type="checkbox"][id="${item}"], input[type="checkbox"][name="${item}"], input[type="checkbox"][value="${item}"]`).first(), true, { world: this });
      }
    }
  } catch (e) {
    throw friendly(
      `Could not check "${item}".\n` +
      `  ${(e.message || '').split('\n')[0]}\n` +
      `  Hints: confirm the label / id / class matches; ensure the input is visible and not disabled.`
    );
  }
});

/**
 * Unchecks the specified checkbox by label, id, class, or name. A toggle
 * switch whose slider covers its checkbox, and a checkbox whose label draws
 * the box, are clicked through their label, as a person does. A label that
 * names several checkboxes, one of them visible, takes the visible one.
 *
 * Example #1: When I uncheck "Remember me"
 * Example #2: When we uncheck "Put site into maintenance mode"
 * Example #3: And I uncheck "#newsletter"
 * Example #4: And we uncheck ".terms-and-conditions"
 * Example #5: When I uncheck "Send me the newsletter"
 *
 */
When(/^(I |we )*uncheck "([^"]*)?"$/, async function (pronounCase, item) {
  try {
    if (item.startsWith('#') || item.startsWith('.')) {
      await setChecked(this.page.locator(item), false, { world: this });
    } else {
      const byLabel = this.page.getByLabel(item, { exact: true });
      if (await byLabel.count() > 0) {
        await setChecked(await oneVisible(byLabel), false, { world: this });
      } else {
        await setChecked(this.page.locator(`input[type="checkbox"][id="${item}"], input[type="checkbox"][name="${item}"], input[type="checkbox"][value="${item}"]`).first(), false, { world: this });
      }
    }
  } catch (e) {
    throw friendly(
      `Could not uncheck "${item}".\n` +
      `  ${(e.message || '').split('\n')[0]}\n` +
      `  Hints: confirm the label / id / class matches; ensure the input is visible and not disabled.`
    );
  }
});

/**
 * Selects a radio button by label, value, id, or class. A label that names
 * several radio buttons, one of them visible, takes the visible one.
 *
 * Example #1: When I select radio button "Male"
 * Example #2: When I select radio button "female"
 * Example #3: When I select radio button "#gender-male"
 * Example #4: When we select radio button "option1"
 * Example #5: And we select radio button "Monthly"
 *
 */
When(/^(I |we )*select radio button "([^"]*)?"$/, async function (pronounCase, item) {
  try {
    if (item.startsWith('#') || item.startsWith('.')) {
      await this.page.locator(item).check();
    } else {
      const byValue = this.page.locator(`input[type="radio"][value="${item}"]`);
      if (await byValue.count() > 0) {
        await byValue.first().check();
      } else {
        await (await oneVisible(this.page.getByLabel(item, { exact: true }))).check();
      }
    }
  } catch (e) {
    throw friendly(
      `Could not select radio button "${item}".\n` +
      `  ${(e.message || '').split('\n')[0]}\n` +
      `  Hints: try matching by [value=...], by label text, or by #id / .class.`
    );
  }
});
