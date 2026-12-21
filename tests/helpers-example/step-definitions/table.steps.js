'use strict';

// Steps a step pack would write with readRows: a table or a grid read as
// rows of named cells, waited for with eventually().

const { Then } = require('@cucumber/cucumber');
const { readRows, eventually } = require('../../step-definitions/webship');

// The rows of a failure, one per line, as a person reads them.
function listed(rows) {
  return rows.length ? rows.map((r) => `"${r.text}"`).join(', ') : 'no rows';
}

/**
 * The orders table shows a row with the cells of a data table, by column
 * header. The step reads the table again until such a row is there, for the
 * step length of the configuration.
 *
 * Example #1: Then the orders table should have a row with:
 *               | Order | Status  |
 *               | 1002  | Shipped |
 */
Then(/^the orders table should have a row with:$/, async function (dataTable) {
  const wanted = dataTable.hashes()[0];
  const table = this.page.getByRole('table', { name: 'Orders' });
  await eventually(this, () => readRows(table), (rows) => rows.some((r) => Object.keys(wanted).every((k) => r.cells[k] === wanted[k])), {
    message: `The orders table has no row with ${Object.entries(wanted).map(([k, v]) => `${k} "${v}"`).join(', ')}.`,
    found: listed,
    hint: 'the cells are read by their column header, white space collapsed, letter case included.',
  });
});

/**
 * The activity grid lists a payee on a date, read by the test ids of its
 * cells.
 *
 * Example #1: Then the activity should list "Landlord" on "2026-12-01"
 */
Then(/^the activity should list "([^"]*)" on "([^"]*)"$/, async function (payee, date) {
  const grid = this.page.getByRole('grid', { name: 'Activity' });
  await eventually(this, () => readRows(grid, { by: 'testid' }), (rows) => rows.some((r) => r.cells.payee === payee && r.cells.date === date), {
    message: `The activity does not list "${payee}" on "${date}".`,
    found: listed,
    hint: 'the payee and the date are read from the cells marked data-testid="payee" and "date".',
  });
});
