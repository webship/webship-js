'use strict';

// A login step a step pack would write with resolveUser: the account comes
// from worldParameters.users by its handle, the form is filled and sent the
// way a person does, and the session is proven from what the page shows.

const { When } = require('@cucumber/cucumber');
const { resolveUser, fillField, clickLocator, pageTextLocator, waitBudget, failure, isTimeout, excerpt } = require('../../step-definitions/webship');

/**
 * Log in through the form of the login page as an account of
 * worldParameters.users, then wait until the page says who is signed in.
 * A refused login fails with the page's own words.
 *
 * Example #1: When I log in as "editor"
 */
When(/^(?:I |we )*log in as "([^"]*)"$/, async function (handle) {
  const user = resolveUser(this, handle);
  await fillField(this.page, 'Username', user.username, this);
  await fillField(this.page, 'Password', user.password, this);
  await clickLocator(this.page, this.page.getByRole('button', { name: 'Log in' }), 'Log in', { world: this });
  const signedIn = pageTextLocator(this.page, `Signed in as ${user.username}`);
  const refused = this.page.getByRole('alert').filter({ hasText: /\S/ });
  try {
    await signedIn.or(refused).first().waitFor({ state: 'attached', timeout: waitBudget(this) });
  } catch (e) {
    if (!isTimeout(e)) throw e;
  }
  if (await signedIn.count()) return;
  const said = await refused.first().textContent().catch(() => '');
  throw failure(this.page, `Could not log in as "${handle}" (${user.username}).`, {
    found: said ? `the page says "${excerpt(said)}"` : 'no answer from the page',
    hint: `check the password of "${handle}" in worldParameters.users, or its env var WEBSHIP_USER_${handle.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_PASSWORD.`,
  });
});
