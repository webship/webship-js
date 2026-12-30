'use strict';

// All navigation step definitions live in this file: anonymous user, going
// to the homepage / a specific path, browser history (back/forward), reload,
// and URL/path assertions.

const { Given, When, Then } = require('@cucumber/cucumber');
const { gotoUrl, resolveUrl, waitForPageLoad, smartSettle, failure, waitBudget, readUntil, isTimeout, seconds } = require('./webship');

/**
 * Wait for the page a navigation step opened to have its body, for the page
 * length (`waitBudget(world, 'page')`, 30 s by default). The settle of a
 * navigation (`minWaitTime.page`) is a pacing value, not a wait for the page:
 * a short one there must not stop the step with a raw timeout.
 *
 * @param {WebshipWorld} world
 * @param {string} url - The address the step opened, for the failure.
 * @returns {Promise<void>}
 */
async function waitForBody(world, url) {
  const timeout = waitBudget(world, 'page');
  try {
    await world.page.waitForSelector('body', { state: 'attached', timeout });
  } catch (e) {
    if (!isTimeout(e)) throw e;
    throw failure(world.page, `The page "${url}" showed no content after ${seconds(timeout)}.`, {
      hint: 'the page did not finish loading. Check that it answers in a browser; for a slow site raise worldParameters.timeouts.page (WEBSHIP_WAIT_PAGE).',
    });
  }
}

/**
 * The settle of a navigation step: `minWaitTime.page` (3 s by default), or
 * the step length when it is set to 0.
 *
 * @param {WebshipWorld} world
 * @returns {number} ms
 */
function navigationSettle(world) {
  const page = Number(world.minWaitTime && world.minWaitTime.page);
  return page > 0 ? page : waitBudget(world, 'step');
}

// ---------------------------------------------------------------------------
// Sessions / visits
// ---------------------------------------------------------------------------

/**
 * Clear cookies and navigate to the launch URL as an anonymous visitor.
 *
 * Example #1: Given I am an anonymous user
 * Example #2: Given we are an anonymous user
 * Example #3: Given an anonymous user
 * Example #4: Given I am an anonymous user
 *               And I am on "/user/login"
 * Example #5: Given we are an anonymous user
 *               When we go to "/admin"
 *
 */
Given(/^(I am |we are )?an anonymous user$/, async function (pronounCase) {
  await this.context.clearCookies();
  await gotoUrl(this.page, this.launchUrl);
  await waitForBody(this, this.launchUrl);
  await waitForPageLoad(this.page, navigationSettle(this));
});

/**
 * Open the homepage.
 *
 * Example #1: Given I am on homepage
 * Example #2: Given I am on the homepage
 * Example #3: Given I am on frontpage
 * Example #4: Given I am on the frontpage
 * Example #5: Given we are on homepage
 * Example #6: Given we are on the frontpage
 * Example #7: Given on homepage
 * Example #8: Given on the homepage
 * Example #9: Given on frontpage
 * Example #10: Given on the frontpage
 *
 */
Given(/^(I am |we are )?on( the)* (homepage|frontpage)$/, async function (pronounCase, theCase, pageCase) {
  await gotoUrl(this.page, this.launchUrl);
  await waitForBody(this, this.launchUrl);
  await waitForPageLoad(this.page, navigationSettle(this));
  rememberHomepageShown(this);
});

/**
 * Open a specific page: a path is opened under the launch URL, an absolute
 * `http://` or `https://` URL is opened as written.
 *
 * Example #1: Given I am on "/about-us.html"
 * Example #2: Given I am on the "/about-us.html" page
 * Example #3: Given we are on "/user/login"
 * Example #4: Given we are on the "/contact-us.html" page
 * Example #5: Given on "/about-us.html"
 * Example #6: Given on the "/about-us.html" page
 * Example #7: Given I am on "https://un.org"
 *
 */
Given(/^(I am |we are )*on( the)* "([^"]*)?"( page)*$/, async function (pronounCase, theCase, url, pageCase) {
  const address = resolveUrl(this.launchUrl, url);
  await gotoUrl(this.page, address);
  await waitForBody(this, address);
  await waitForPageLoad(this.page, waitBudget(this, 'step'));
});

/**
 * Navigate to the homepage.
 *
 * Example #1: When I go to homepage
 * Example #2: When I go to the homepage
 * Example #3: When I navigate to the homepage
 * Example #4: When navigating to the homepage
 * Example #5: When navigating to homepage
 * Example #6: When navigating to the frontpage
 * Example #7: When we go to the homepage
 * Example #8: When we navigate to the homepage
 *
 */
When(/^(I go |I navigate |we go |we navigate |navigating )?to( the)* (homepage|frontpage)$/, async function (pronounCase, theCase, pageCase) {
  await gotoUrl(this.page, this.launchUrl);
  await waitForBody(this, this.launchUrl);
  await waitForPageLoad(this.page, navigationSettle(this));
  rememberHomepageShown(this);
});

/**
 * Navigate to a specific page: a path is opened under the launch URL, an
 * absolute `http://` or `https://` URL is opened as written.
 *
 * Example #1: When I go to "/contact-us.html"
 * Example #2: When I go to "/user/login"
 * Example #3: When I navigate to "/admin/dashboard"
 * Example #4: When navigating to "/products"
 * Example #5: When we go to "/products"
 * Example #6: When we navigate to "/terms"
 * Example #7: When I go to "https://un.org"
 *
 */
When(/^(I go |I navigate |we go |we navigate |navigating )?to "([^"]*)?"$/, async function (pronounCase, url) {
  const address = resolveUrl(this.launchUrl, url);
  await gotoUrl(this.page, address);
  await waitForBody(this, address);
  await waitForPageLoad(this.page, navigationSettle(this));
});

// ---------------------------------------------------------------------------
// Browser history + reload
// ---------------------------------------------------------------------------

/**
 * Moves forward one page in browser history.
 *
 * Example #1: When I move forward one page
 * Example #2: When we move forward one page
 * Example #3: And move forward one page
 * Example #4: When I move backward one page
 *               And I move forward one page
 * Example #5: Then we move forward one page
 *
 */
When(/^(I |we )*move forward one page$/, async function (pronounCase) {
  await this.page.goForward();
});

/**
 * Moves backward one page in browser history.
 *
 * Example #1: When I move backward one page
 * Example #2: When we move backward one page
 * Example #3: And move backward one page
 * Example #4: When I follow "About Us"
 *               And I move backward one page
 * Example #5: Then we move backward one page
 *
 */
When(/^(I |we )*move backward one page$/, async function (pronounCase) {
  await this.page.goBack();
});

/**
 * Reloads the current page.
 *
 * Example #1: When I reload
 * Example #2: And I reload the page
 * Example #3: And we reload page
 * Example #4: And we reload the page
 * Example #5: When I press "Save"
 *               And I reload the page
 *
 */
When(/^(I |we )*reload( the)*( page)*$/, async function (pronounCase, theCase, pageCase) {
  await this.page.reload();
});

// ---------------------------------------------------------------------------
// URL / path assertions
// ---------------------------------------------------------------------------

/**
 * The address of a page without its query and fragment, its path ending in a
 * slash: "https://site.example/en" and "https://site.example/en/?a=1#top"
 * are the same page.
 *
 * @param {string} url
 * @returns {string}
 */
function pageAddress(url) {
  try {
    const parsed = new URL(url);
    return parsed.origin + (parsed.pathname.endsWith('/') ? parsed.pathname : parsed.pathname + '/');
  } catch {
    return String(url);
  }
}

/**
 * The addresses that are the homepage: `launchUrl`, the address it redirects
 * to (a site that sends "/" to a language prefix such as "/en/"), and the
 * address the browser showed once a step of this scenario had opened it (a
 * home page that rewrites its own address while it loads, as Jira's dashboard
 * does with `history.replaceState`). The redirect is asked once per scenario.
 *
 * @param {object} world
 * @returns {Promise<string[]>}
 */
async function homepageAddresses(world) {
  if (!world.homepageAddresses) {
    const addresses = [pageAddress(world.launchUrl)];
    try {
      const response = await world.page.request.get(world.launchUrl, { maxRedirects: 10, failOnStatusCode: false, timeout: waitBudget(world, 'step') });
      const landed = pageAddress(response.url());
      if (!addresses.includes(landed)) addresses.push(landed);
    } catch { /* launchUrl alone */ }
    world.homepageAddresses = addresses;
  }
  const shown = world.homepageShownAddress;
  return shown && !world.homepageAddresses.includes(shown) ? [...world.homepageAddresses, shown] : world.homepageAddresses;
}

/**
 * Remember the address the browser shows after a step opened `launchUrl`:
 * a home page may rewrite it while it loads, with no HTTP redirect.
 *
 * @param {object} world
 */
function rememberHomepageShown(world) {
  world.homepageShownAddress = pageAddress(world.page.url());
}

/**
 * Assert that the current page is or is not the homepage: `launchUrl`, the
 * address `launchUrl` redirects to (a language prefix such as "/en/"), or the
 * address the browser showed once "I am on the homepage" or "I go to the
 * homepage" had opened it (a home page that rewrites its own address). The
 * query and the fragment do not count, nor a trailing slash. The step waits
 * up to 5 seconds (the lookup length) for a navigation in progress (the back button, a redirect
 * after a form). Any other page of the site is not the homepage; assert it
 * with `I should be on "/path"`.
 *
 * Example #1: Then I should be on homepage
 * Example #2: And I should be on the homepage
 * Example #3: Then I should be on frontpage
 * Example #4: And should be on the homepage
 * Example #5: Then should be on homepage
 * Example #6: And we should be on homepage
 * Example #7: Then should be on frontpage
 * Example #8: And we should be on the homepage
 * Example #9: Then I should not be on homepage
 * Example #10: And I should not be on the homepage
 *
 */
Then(/^(I |we )*should( not)* be on( the)* (homepage|frontpage)$/, async function (pronounCase, notCase, theCase, pageCase) {
  const homes = await homepageAddresses(this);
  const onHome = () => homes.includes(pageAddress(this.page.url()));
  const wanted = !notCase;
  if (await readUntil(this, onHome, (home) => home === wanted, waitBudget(this, 'lookup')) === wanted) return;
  throw failure(this.page, notCase
    ? 'Expected not to be on the homepage, but the page is the homepage.'
    : 'Expected to be on the homepage, but the page is another one.', {
    found: `the homepage is ${homes.join(' or ')}`,
    hint: notCase
      ? 'The homepage is launchUrl, or the address launchUrl redirects to.'
      : 'The homepage is launchUrl, or the address launchUrl redirects to; the query, the fragment and a trailing slash do not count. To check another page, use: Then I should be on "/path".',
  });
});

/**
 * Assert that the address of the page contains, or does not contain, the
 * text given. The step waits up to the lookup length
 * (`worldParameters.timeouts.lookup`, 5 seconds by default) for a navigation
 * in progress: a click or a key press that starts it, a redirect.
 *
 * Example #1: Then I should be on "/"
 * Example #2: And I should be on "/user/login"
 * Example #3: And I should be on "https://un.org"
 * Example #4: Then we should be on the "/" page
 * Example #5: And we should be on "/user/login"
 * Example #6: Then should be on the "/user/reset" page
 * Example #7: Then I should not be on "/"
 * Example #8: And I should not be on "/user/login"
 * Example #9: And I should not be on "https://un.org"
 * Example #10: And we should not be on the "https://un.org" page
 *
 */
Then(/^(I |we )*should( not)* be on( the)* "([^"]*)?"( page)*$/, async function (pronounCase, notCase, theCase, url, pageCase) {
  const holds = (address) => (notCase ? !address.includes(url) : address.includes(url));
  const timeout = waitBudget(this, 'lookup');
  const last = await readUntil(this, () => this.page.url(), holds, timeout);
  if (typeof last === 'string' && holds(last)) return;
  throw failure(this.page, notCase
    ? `Expected not to be on "${url}", but the address contains it.`
    : `Expected to be on "${url}", but the address does not contain it.`, {
    found: `the address after ${seconds(timeout)}: ${last}`,
    hint: 'the step checks that the whole address contains the text, letter case included; for the path alone, use: Then the path should be "/path".',
  });
});

/**
 * Assert that the current URL matches or does not match a regex pattern.
 * The step waits up to the lookup length (`worldParameters.timeouts.lookup`,
 * 5 seconds by default) for a navigation in progress.
 *
 * Example #1: Then the url should match "/contact-us.html"
 * Example #2: Then the url should not match "/contact-us.html"
 * Example #3: And the url should match "^https://"
 * Example #4: Then the url should match "/user/[0-9]+"
 * Example #5: And the url should not match "/admin"
 *
 */
Then(/^(the )*url should( not)* match "([^"]*)?"$/, async function (theCase, notCase, pattern) {
  let regex;
  try {
    regex = new RegExp(pattern);
  } catch (e) {
    throw failure(this.page, `"${pattern}" is not a valid regular expression: ${e.message}`, {
      hint: 'escape the characters that have a meaning in a regular expression, such as ( ) [ ] ? + * and .',
    });
  }
  const holds = (address) => regex.test(address) !== !!notCase;
  const timeout = waitBudget(this, 'lookup');
  const last = await readUntil(this, () => this.page.url(), holds, timeout);
  if (typeof last === 'string' && holds(last)) return;
  throw failure(this.page, notCase
    ? `The address should not match "${pattern}", but it does.`
    : `The address should match "${pattern}", but it does not.`, {
    found: `the address after ${seconds(timeout)}: ${last}`,
    hint: 'the pattern is a regular expression tried against the whole address, query included.',
  });
});
