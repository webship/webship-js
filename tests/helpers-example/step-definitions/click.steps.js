'use strict';

// Steps a step pack would write with the click helpers of webship-js: a
// friendly click through Playwright's actionability (no in-page click), and
// closing a notice that shows only sometimes.

const { When } = require('@cucumber/cucumber');
const { clickLocator, ifShown } = require('../../step-definitions/webship');

/**
 * Close the welcome notice of the clicks page when it shows. Some visits show
 * it a moment after the page loads, some never: ifShown waits for the lookup
 * length of the configuration, then closes it, or goes on.
 *
 * Example #1: When I close the welcome notice if it shows
 */
When(/^(?:I |we )*close the welcome notice if it shows$/, async function () {
  const notice = this.page.getByRole('dialog', { name: 'Welcome' });
  await ifShown(notice, this, (shown) => clickLocator(this.page, shown.getByRole('button', { name: 'Close' }), 'Close', { world: this }));
});

/**
 * Save the draft with the Save button of the toolbar. A notice on top of the
 * button fails the step with the notice named, not with a raw timeout.
 *
 * Example #1: When I save the draft from the toolbar
 */
When(/^(?:I |we )*save the draft from the toolbar$/, async function () {
  const toolbar = this.page.getByRole('toolbar', { name: 'Draft' });
  await clickLocator(this.page, toolbar.getByRole('button', { name: 'Save' }), 'Save', {
    world: this,
    hint: 'close the welcome notice first: When I close the welcome notice if it shows',
  });
});

/**
 * Delete an item with the Delete button its row shows on hover: the row is
 * hovered first, the way a person reaches the button, then the button is
 * clicked through Playwright.
 *
 * Example #1: When I delete the item "Beta"
 */
When(/^(?:I |we )*delete the item "([^"]*)"$/, async function (name) {
  const row = this.page.getByRole('row').filter({ has: this.page.getByRole('cell', { name, exact: true }) });
  await row.hover();
  await clickLocator(this.page, row.getByRole('button', { name: 'Delete' }), `Delete of ${name}`, { world: this });
});
