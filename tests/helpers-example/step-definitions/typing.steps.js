'use strict';

// Steps a step pack would write with the typing helpers of webship-js: type
// into a box that is drawn again while it takes the focus, and pick from an
// autocomplete or a popover list.

const { When } = require('@cucumber/cucumber');
const { typeLocator, chooseOption } = require('../../step-definitions/webship');

/**
 * Type a value into a box of the new account form, the way a person types,
 * then leave it with Tab; the step waits until the box holds the value.
 * Balance shows its amount formatted once it is left.
 *
 * Example #1: When I type "Groceries" into the account "Name"
 */
When(/^(?:I |we )*type "([^"]*)" into the account "([^"]*)"$/, async function (value, field) {
  const box = this.page.getByRole('region', { name: 'New account' }).getByLabel(field, { exact: true });
  const formatted = field === 'Balance' && value
    ? Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : undefined;
  await typeLocator(this.page, box, value, { world: this, name: field, leave: 'Tab', expect: formatted });
});

/**
 * Pick a category: type its first letters, then choose it from the list the
 * page shows once its search has answered.
 *
 * Example #1: When I choose the category "Food" by typing "Fo"
 */
When(/^(?:I |we )*choose the category "([^"]*)" by typing "([^"]*)"$/, async function (category, typed) {
  await chooseOption(this.page, this.page.getByRole('combobox', { name: 'Category' }), category, { world: this, name: 'Category', type: typed });
});

/**
 * Pick a payee from the list a button opens; nothing is typed.
 *
 * Example #1: When I choose the payee "Landlord"
 */
When(/^(?:I |we )*choose the payee "([^"]*)"$/, async function (payee) {
  await chooseOption(this.page, this.page.getByRole('region', { name: 'Payee' }).getByRole('button'), payee, {
    world: this,
    name: 'Payee',
    type: null,
    listbox: this.page.getByRole('listbox', { name: 'Payees' }),
  });
});
