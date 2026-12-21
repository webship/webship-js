'use strict';

// Steps a step pack would write with the wait helpers of webship-js. Each
// wait takes its length from the configuration (waitBudget), and each
// failure goes through failure().

const { When, Then } = require('@cucumber/cucumber');
const { waitBudget, eventually, waitOut, failure, isTimeout, excerpt } = require('../../step-definitions/webship');

/**
 * The report of the waits page says it is ready. Waits for the step length of
 * worldParameters.timeouts (WEBSHIP_WAIT_STEP), not for a literal.
 *
 * Example #1: Then the report should be ready
 */
Then(/^the report should be ready$/, async function () {
  const report = this.page.getByRole('status');
  try {
    await report.filter({ hasText: 'Report ready' }).waitFor({ state: 'visible', timeout: waitBudget(this) });
  } catch (e) {
    if (!isTimeout(e)) throw e;
    throw failure(this.page, `The report did not get ready within ${waitBudget(this) / 1000} seconds.`, {
      found: `"${excerpt(await report.textContent().catch(() => ''))}"`,
      hint: 'ask for it first: When I press "Ask for the report". On a slow runner, raise worldParameters.timeouts.step (WEBSHIP_WAIT_STEP).',
    });
  }
});

// An amount as a number: "$1,234.50" is 1234.5.
function amount(text) {
  const n = Number(String(text).replace(/[^0-9.-]/g, ''));
  return String(text).trim() && Number.isFinite(n) ? n : NaN;
}

/**
 * The total of the waits page equals an amount, compared as a number, once
 * the page has recalculated it. No locator compares numbers, so the value is
 * read in Node with eventually(), for the step length of the configuration.
 *
 * Example #1: Then the total should be 1234.5
 */
Then(/^the total should be (-?[\d.,]+)$/, async function (wanted) {
  const total = this.page.locator('#total');
  await eventually(this, () => total.textContent(), (text) => amount(text) === amount(wanted), {
    message: `The total did not become ${wanted}.`,
    hint: 'recalculate it first: When I press "Recalculate"',
  });
});

/**
 * Wait out the time limit of the contact form: the one wall-clock wait a step
 * may make, for a delay the app itself requires. Its length comes from
 * worldParameters.helpersExample.formTimeLimit (HELPERS_EXAMPLE_FORM_TIME_LIMIT).
 *
 * Example #1: When I wait out the form time limit
 */
When(/^(?:I |we )*wait out the form time limit$/, async function () {
  const config = (this.parameters && this.parameters.helpersExample) || {};
  await waitOut(this, Number(process.env.HELPERS_EXAMPLE_FORM_TIME_LIMIT) || config.formTimeLimit, 'the form time limit');
});
