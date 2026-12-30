'use strict';

// All "do an action" step definitions live here:
// press, click (text / attr / row / link follow), and file attach.

const { When } = require('@cucumber/cucumber');
const { buildSelector, clickLocator, failure, friendly, resolveAssetFile, registeredNameHint, waitBudget, isTimeout, seconds, excerpt } = require('./webship');

// Wrap a Playwright action with a friendlier error pointing at the
// failing locator + Gherkin step. Pass `label` describing the step
// ("press button", "click link", ...) and the user-supplied target.
async function actOrExplain(label, target, fn, registryHint) {
  try {
    await fn();
  } catch (e) {
    const msg = (e.message || '').split('\n')[0];
    throw friendly(
      `Failed to ${label} "${target}".\n` +
      `  ${msg}\n` +
      `  Hints:\n` +
      (registryHint ? `    - ${registryHint}\n` : '') +
      `    - Check the visible text matches exactly (case-sensitive).\n` +
      `    - Use the "by attr" variant if the element has no readable text.\n` +
      `    - Use "wait for ... to appear" if the element renders late.`
    );
  }
}

// What a press or a click step says when it was given a name of the selector
// registry: the bare-name click and the element click read a selector.
function clickRegistryHint(world, name) {
  return registeredNameHint(world, name, {
    bare: 'I click {name}',
    withSelector: (selector) => `I click on the element "${selector}"`,
  });
}

// The whole text of a link or a button as a person reads it. A template that
// prints the text on its own line (`<a>\n  <span>Products</span>\n</a>`, the
// way Drupal's menus do) gives the element white space around its text, and
// a long label can break across lines: both still match, the text itself is
// matched whole and literally.
function wholeText(text) {
  const words = String(text).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp('^\\s*' + words + '\\s*$');
}

// The roles a person clicks by their text beside links and buttons: the items
// of a menu, the tabs of a tab list and the options of a list box, as most UI
// libraries draw them (`<div role="menuitem">`).
const ITEM_ROLES = ['menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'option'];

const BUTTONS = 'button, input[type="button"], input[type="submit"], input[type="reset"], [role="button"]';
const LINKS_AND_BUTTONS = 'a, button, [role="button"], [role="link"], input[type="button"], input[type="submit"]';

// The element a person means by a name, looked for in turn: by its text, by
// its accessible name (an aria-label, hidden text left out), an item of a menu,
// a tab or an option, then a link or a button that holds an element with that
// whole text (a card whose link also holds a label and a price).
function pressCandidates(page, name) {
  return [
    page.getByRole('button', { name, exact: true }),
    page.locator(BUTTONS).filter({ hasText: wholeText(name) }),
    page.getByRole('link', { name, exact: true }),
    page.locator('a').filter({ hasText: wholeText(name) }),
    ...ITEM_ROLES.map((role) => page.getByRole(role, { name, exact: true })),
    page.locator(LINKS_AND_BUTTONS).filter({ has: page.getByText(name, { exact: true }) }),
  ];
}

function clickCandidates(page, name) {
  return [
    page.locator(LINKS_AND_BUTTONS).filter({ hasText: wholeText(name) }),
    page.getByRole('link', { name, exact: true }),
    page.getByRole('button', { name, exact: true }),
    ...ITEM_ROLES.map((role) => page.getByRole(role, { name, exact: true })),
    page.locator(LINKS_AND_BUTTONS).filter({ has: page.getByText(name, { exact: true }) }),
  ];
}

// Click the first visible element of the first group that has one. Waits for
// any of them to show, for the lookup length of the configuration; a hidden
// match (the copy of a link in a closed menu, a desktop menu kept in a phone's
// page) is passed over. Fails with what was looked for, the page and a hint:
// nothing has that name, or every match is hidden.
async function clickVisible(world, name, groups, what, registryHint, noun) {
  const page = world.page;
  const timeout = waitBudget(world, 'lookup');
  const all = groups.reduce((one, other) => one.or(other));
  const shown = await all.filter({ visible: true }).first()
    .waitFor({ state: 'visible', timeout })
    .then(() => true, () => false);
  if (!shown) {
    const found = await all.count();
    if (found > 0) {
      throw failure(page, `Could not ${what} "${name}": the page has ${found === 1 ? 'an element' : `${found} elements`} with that name, but none is visible.`, {
        hint: registryHint || 'an element in a closed menu, a collapsed section or a tab that is not open shows once that is opened; press or click what opens it first.',
      });
    }
    throw failure(page, `Could not ${what} "${name}": no ${noun || 'link, button, menu item, tab or option with that name'} is on the page.`, {
      hint: registryHint || 'check the text a person reads on it, letter case included; use the "by attr" form for an element with no readable name, or "wait for … to appear" when it renders late.',
    });
  }
  for (const group of groups) {
    const visible = group.filter({ visible: true });
    if (await visible.count() > 0) {
      await clickLocator(page, visible.first(), name, { world, hint: registryHint || undefined });
      return;
    }
  }
  // It went while the groups were read: say why it cannot be clicked.
  await clickLocator(page, all, name, { world, hint: registryHint || undefined });
}

// ---------------------------------------------------------------------------
// Press / click — by visible text
// ---------------------------------------------------------------------------

/**
 * Press a button, submit input, or link by its visible text.
 *
 * Looks, in turn, for a button by its accessible name (an icon button named
 * by its aria-label; hidden text inside a button left out), a button by its
 * text, a link, a menu item, a tab or an option, then a link or a button that
 * holds an element with that whole text (a card). A button wins over a link of
 * the same name, and the first visible match is pressed: a hidden copy in a
 * closed menu is passed over. Waits for the lookup length of the
 * configuration (`worldParameters.timeouts.lookup`).
 *
 * Example #1: When I press "Log In"
 * Example #2: And I press the "Log In" button
 * Example #3: And I press the "Save as" button
 * Example #4: When we press "Submit"
 * Example #5: And press "Cancel"
 *
 */
When(/^(I |we )*press( the)* "([^"]*)?"( button)*$/, async function (pronounCase, theCase, element, buttonCase) {
  await clickVisible(this, element, pressCandidates(this.page, element), 'press', clickRegistryHint(this, element));
});

/**
 * Press a button by its attribute (id, class, name, placeholder, data-*).
 *
 * Example #1: When I press "btn-pressid" by attr
 * Example #2: When I press "btn-pressid" by attribute
 * Example #3: And I press "Your full name" by "placeholder" attribute
 * Example #4: And I press "Your full name" by its "placeholder" attribute
 * Example #5: And I press "save-name" by "data-selector" attr
 *
 */
When(/^(I |we )*press "([^"]*)?" by( its)*(?: "([^"]*)?")* (attribute|attr)$/, async function (pronounCase, attrValue, itsCase, attr, attrWord) {
  await clickVisible(this, attrValue, [this.page.locator(buildSelector(attrValue, attr))], 'press', '', 'element with that attribute');
});

/**
 * Click a link or button by its visible text.
 *
 * Looks, in turn, for a link or a button by its text, by its accessible name
 * (an aria-label), a menu item, a tab or an option, then a link or a button
 * that holds an element with that whole text (a card whose link also holds a
 * label and a price). The first visible match is clicked: a hidden copy in a
 * closed menu is passed over. Waits for the lookup length of the
 * configuration (`worldParameters.timeouts.lookup`).
 *
 * Example #1: When I click "Contact Us"
 * Example #2: And I click "aboutUs"
 * Example #3: When we click "Read more"
 * Example #4: And click "Home"
 * Example #5: When we click "Sign up"
 *
 */
When(/^(I |we )*click "([^"]*)?"$/, async function (pronounCase, item) {
  await clickVisible(this, item, clickCandidates(this.page, item), 'click', clickRegistryHint(this, item));
});

/**
 * Click a link or button by its attribute (id, class, name, data-*).
 *
 * Example #1: When I click "#about-us-id" by attr
 * Example #2: When I click "data-selector-about" by attribute
 * Example #3: And I click "about-us-css" by "class" attr
 * Example #4: And I click "about-us-id" by its "id" attribute
 * Example #5: When we click "submit-button" by its "data-testid" attribute
 *
 */
When(/^(I |we )*click "([^"]*)?" by( its)*(?: "([^"]*)?")* (attribute|attr)$/, async function (pronounCase, attrValue, itsCase, attr, attrWord) {
  await clickVisible(this, attrValue, [this.page.locator(buildSelector(attrValue, attr))], 'click', '', 'element with that attribute');
});

/**
 * Click a clickable element inside a table row identified by text.
 *
 * Waits for the lookup length of the configuration
 * (`worldParameters.timeouts.lookup`) for a visible row that holds the row's
 * text (a table that loads after the page), then for a link or a button of
 * that whole text or accessible name in it, and clicks the visible one. A row
 * or a control that is not there fails at once with what the page shows,
 * not with Playwright's 30-second timeout.
 *
 * Example #1: When I click "Edit" in the "John Smith" row
 * Example #2: When I click "Delete" in the "Product A" row
 * Example #3: When we click "View Details" in the "Order #12345" row
 * Example #4: And I click "Download" in the "Report 2024" row
 * Example #5: When we click "Archive" in the "Invoice 1042" row
 *
 */
When(/^(I |we )*click "([^"]*)?" in( the)* "([^"]*)?" row$/, async function (pronounCase, clickText, theCase, rowIdentifier) {
  const page = this.page;
  const timeout = waitBudget(this, 'lookup');
  const rows = page.locator('tr').filter({ hasText: rowIdentifier });
  const visibleRows = rows.filter({ visible: true });
  try {
    await visibleRows.first().waitFor({ state: 'visible', timeout });
  } catch (e) {
    if (!isTimeout(e)) throw e;
    const shown = (await page.locator('tr').filter({ visible: true }).allInnerTexts().catch(() => []))
      .map((text) => excerpt(text, 80)).filter(Boolean);
    throw failure(page, `Could not click "${clickText}" in the "${rowIdentifier}" row: no visible table row contains "${rowIdentifier}".`, {
      found: shown.length ? shown.slice(0, 10).map((text) => `"${text}"`).join(', ') + (shown.length > 10 ? `, and ${shown.length - 10} more rows` : '') : 'no visible table row on the page',
      hint: `the step waited ${seconds(timeout)} for a visible table row that holds "${rowIdentifier}"; check its spelling and letter case, or wait for the table to load.`,
    });
  }
  const row = visibleRows.first();
  const controls = 'a, button, [role="button"], input[type="submit"], input[type="button"]';
  // The old match first: a link or a button of that whole text; then by its
  // accessible name (an icon button with an aria-label), then any element of
  // that exact text in the row.
  const groups = [
    row.locator(controls).filter({ hasText: wholeText(clickText) }),
    row.getByRole('link', { name: clickText, exact: true }),
    row.getByRole('button', { name: clickText, exact: true }),
    row.getByText(clickText, { exact: true }),
  ];
  try {
    await groups.reduce((any, group) => any.or(group)).filter({ visible: true }).first().waitFor({ state: 'visible', timeout });
  } catch (e) {
    if (!isTimeout(e)) throw e;
    const names = (await row.locator(controls).filter({ visible: true }).evaluateAll((els) => els.map((el) => (el.getAttribute('aria-label') || el.innerText || el.value || '').trim())).catch(() => []))
      .filter(Boolean);
    throw failure(page, `Could not click "${clickText}" in the "${rowIdentifier}" row: the row has no visible link or button "${clickText}".`, {
      found: names.length ? `the row's links and buttons: ${names.map((name) => `"${excerpt(name, 40)}"`).join(', ')}` : 'no link or button in the row',
      hint: 'the text is matched whole, letter case included; a control that shows on hover is reached with: When I hover over "<selector>" first.',
    });
  }
  for (const group of groups) {
    const visible = group.filter({ visible: true });
    if (await visible.count() > 0) {
      await clickLocator(page, visible.first(), clickText, { world: this });
      return;
    }
  }
  // The control went between the wait and the click (the row was drawn again):
  // the click fails with why.
  await clickLocator(page, groups[0].first(), clickText, { world: this });
});

/**
 * Follow a link by its visible text.
 * Uses Playwright's accessibility-first `getByRole('link', { name })` with a
 * text-match fallback, and follows the first link of that name a person can
 * see: a hidden copy in a collapsed menu is passed over.
 *
 * Example #1: When I follow "Contact Us"
 * Example #2: When I follow "About"
 * Example #3: When we follow "Home"
 * Example #4: And follow "Read more"
 * Example #5: When I follow "Documentation"
 * Example #6: When we follow "Sign in"
 * Example #7: When I follow "Log out"
 * Example #8: When I follow "Download report"
 * Example #9: And I follow "Previous"
 * Example #10: When I follow "Next"
 */
When(/^(I |we )*follow "([^"]*)"$/, async function (pronounCase, link) {
  const page = this.page;
  const timeout = waitBudget(this, 'lookup');
  await actOrExplain('follow link', link, async () => {
    const matches = page.getByRole('link', { name: link, exact: true }).or(
      page.locator('a').filter({ hasText: wholeText(link) })
    );
    // A site that repeats its links in a collapsed menu (a dropdown, a mobile
    // menu kept in the page) puts a hidden copy first: the link a person sees
    // and follows is the first visible one.
    const visible = matches.filter({ visible: true }).first();
    if (await visible.waitFor({ state: 'visible', timeout }).then(() => true, () => false)) {
      await visible.click();
      return;
    }
    const found = await matches.count();
    if (found > 0) {
      throw new Error(`the page has ${found === 1 ? 'a link' : `${found} links`} named "${link}", but none is visible (a closed menu, a hidden section).`);
    }
    await matches.first().click();
  });
});

/**
 * Attach a file from tests/assets/ to a file input.
 *
 * A file name is looked for in the project's `tests/assets/`
 * (`this.assetsFolder`), then as written from the project root; a file that
 * is in neither fails with the paths tried. The target selector must address
 * an `<input type="file">`.
 *
 * Example #1: When I attach the file "profile-icon.jpg" to "#profile-icon-upload"
 * Example #2: When we attach file "resume.pdf" to "#resume"
 * Example #3: And I attach the file "logo.svg" to "input[name=logo]"
 * Example #4: When I attach file "report-2026-q1.csv" to "[data-testid=csv-upload]"
 * Example #5: Given I am on "/upload"
 *               When I attach the file "video.mp4" to "#video-input"
 *               And I press "Upload"
 *               Then I should see "Upload complete"
 *
 */
When(/^(I |we )*attach( the)* file "([^"]*)?" to "([^"]*)?"$/, async function (pronounCase, theCase, fileName, element) {
  await this.page.locator(element).setInputFiles(resolveAssetFile(this, fileName));
});
