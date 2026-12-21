'use strict';

// Steps a step pack would write with the wait helpers of webship-js. Each
// wait takes its length from the configuration (waitBudget), and each
// failure goes through failure().

const { Then } = require('@cucumber/cucumber');
const { waitBudget, failure, isTimeout, excerpt } = require('../../step-definitions/webship');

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
