'use strict';

const { friendly, failure, breakpoint, onNewPage } = require('./webship');

// Set viewport dimensions and named breakpoints. The named sizes come from
// the one breakpoint registry of webship.js: the built-in names (xs, sm, md,
// lg, xl, xxl, xxxl, mobile, tablet, desktop), then
// worldParameters.selectors.breakpoints, then WEBSHIP_SELECTORS_BREAKPOINTS,
// then the names a scenario adds with "the following responsive breakpoints:".
// The media steps emulate what the system of a visitor asks for (a dark
// colour scheme, reduced motion, more contrast, forced colours) and the print
// media type, through Playwright's page.emulateMedia().

const { Given, When } = require('@cucumber/cucumber');

/**
 * Add named breakpoints for the current scenario from a data table: one row
 * per name, `| name | width | height |`. The names replace the sizes of the
 * same names; every other breakpoint (built in or configured) stays.
 *
 * Example #1: Given the following responsive breakpoints:
 *               | mobile  | 375  | 667  |
 *               | tablet  | 768  | 1024 |
 *               | desktop | 1200 | 900  |
 * Example #2: Given the following responsive breakpoints:
 *               | watch   | 280  | 280  |
 *               | phablet | 414  | 896  |
 * Example #3: And the following responsive breakpoints:
 *               | xs      | 320  | 480  |
 *               | sm      | 480  | 800  |
 * Example #4: Given the following responsive breakpoints:
 *               | hd      | 1280 | 720  |
 *               | full-hd | 1920 | 1080 |
 * Example #5: Given the following responsive breakpoints:
 *               | a11y    | 320  | 480  |
 *               | print   | 794  | 1123 |
 *
 */
Given('the following responsive breakpoints:', async function (table) {
  const added = {};
  for (const row of table.raw()) {
    const [name, w, h] = row;
    const width = parseInt(w, 10);
    const height = parseInt(h, 10);
    if (!name || !(width > 0) || !(height > 0)) {
      throw friendly(
        `The breakpoint row | ${row.join(' | ')} | is not a name, a width and a height.\n` +
        '  Hint: write each row as | name | width | height |, with the sizes in whole pixels, such as | tablet | 768 | 1024 |.'
      );
    }
    added[name.trim()] = { width, height };
  }
  this.__scenarioBreakpoints = Object.assign({}, this.__scenarioBreakpoints, added);
});

/**
 * Resize the viewport to a named breakpoint.
 *
 * Built-in names: `xs`, `sm`, `md`, `lg`, `xl`, `xxl`, `xxxl`, `mobile`,
 * `tablet`, `desktop`. A project's names (worldParameters.selectors.breakpoints,
 * WEBSHIP_SELECTORS_BREAKPOINTS) and a scenario's own (the table step above)
 * replace the built-in sizes of the same names. An unknown name fails with
 * the list of the known ones.
 *
 * Example #1: When I set the viewport to the "mobile" breakpoint
 * Example #2: When I set the viewport to the "tablet" breakpoint
 * Example #3: And we set the viewport to the "desktop" breakpoint
 * Example #4: When I set the viewport to the "xl" breakpoint
 * Example #5: When I set the viewport to the "xxxl" breakpoint
 *
 */
When(/^(I |we )*set the viewport to the "([^"]*)" breakpoint$/, async function (pronoun, name) {
  await this.page.setViewportSize(breakpoint(this, name));
});

/**
 * Resize the viewport width while keeping the current height.
 *
 * Example #1: When I set the viewport width to 1200
 * Example #2: When I set the viewport width to 375
 * Example #3: And we set the viewport width to 1920
 * Example #4: When I set the viewport width to 768
 * Example #5: When I set the viewport width to 1024
 *
 */
When(/^(I |we )*set the viewport width to (\d+)$/, async function (pronoun, w) {
  w = parseInt(w, 10);
  const cur = this.page.viewportSize() || { height: 800 };
  await this.page.setViewportSize({ width: w, height: cur.height });
});

/**
 * Resize the viewport height while keeping the current width.
 *
 * Example #1: When I set the viewport height to 800
 * Example #2: When I set the viewport height to 1024
 * Example #3: And we set the viewport height to 1080
 * Example #4: When I set the viewport height to 667
 * Example #5: When I set the viewport height to 900
 *
 */
When(/^(I |we )*set the viewport height to (\d+)$/, async function (pronoun, h) {
  h = parseInt(h, 10);
  const cur = this.page.viewportSize() || { width: 1200 };
  await this.page.setViewportSize({ width: cur.width, height: h });
});

/**
 * Resize the viewport to an explicit width-by-height pair.
 *
 * Example #1: When I set the viewport to 1200 by 800
 * Example #2: When I set the viewport to 375 by 667
 * Example #3: And we set the viewport to 1920 by 1080
 * Example #4: When I set the viewport to 768 by 1024
 * Example #5: When I set the viewport to 1024 by 768
 *
 */
When(/^(I |we )*set the viewport to (\d+) by (\d+)$/, async function (pronoun, w, h) {
  w = parseInt(w, 10); h = parseInt(h, 10);
  await this.page.setViewportSize({ width: w, height: h });
});

// ---------------------------------------------------------------------------
// Media emulation
// ---------------------------------------------------------------------------

// The media features a scenario can emulate: the name in the CSS media query,
// the option of page.emulateMedia() it sets, and the values it takes.
const MEDIA_FEATURES = {
  'prefers-color-scheme': { option: 'colorScheme', values: ['light', 'dark', 'no-preference'] },
  'prefers-reduced-motion': { option: 'reducedMotion', values: ['reduce', 'no-preference'] },
  'prefers-contrast': { option: 'contrast', values: ['more', 'no-preference'] },
  'forced-colors': { option: 'forcedColors', values: ['active', 'none'] },
};
const MEDIA_TYPES = ['print', 'screen'];
const MEDIA_RESET = { media: null, colorScheme: null, reducedMotion: null, contrast: null, forcedColors: null };

function mediaHint() {
  const features = Object.keys(MEDIA_FEATURES).map((name) => `"${name}: ${MEDIA_FEATURES[name].values.join('|')}"`);
  return `emulate a media type ("print" or "screen") or a media feature with its value: ${features.join(', ')}.`;
}

/**
 * Read "print", "screen" or "<feature>: <value>" into the option of
 * page.emulateMedia() it stands for, or null when it names none.
 *
 * @param {string} text
 * @returns {Object|null}
 */
function parseMedia(text) {
  const value = String(text || '').trim().toLowerCase().replace(/^\(|\)$/g, '').trim();
  if (MEDIA_TYPES.includes(value)) return { media: value };
  const m = value.match(/^([a-z-]+)\s*:\s*([a-z-]+)$/);
  if (!m || !MEDIA_FEATURES[m[1]] || !MEDIA_FEATURES[m[1]].values.includes(m[2])) return null;
  return { [MEDIA_FEATURES[m[1]].option]: m[2] };
}

// A step that replaces the browser context (restoring an auth state, a video
// recording) opens a new page: the media the scenario emulates goes on with it.
onNewPage(async (world, page) => {
  if (world._mediaEmulation) await page.emulateMedia(world._mediaEmulation);
});

/**
 * Emulate a media type or a media feature of the system of a visitor: the
 * page then matches the CSS media queries (and `window.matchMedia()`) as if
 * the visitor's system asked for it. "print" or "screen" set the media type;
 * "prefers-color-scheme: dark|light|no-preference",
 * "prefers-reduced-motion: reduce|no-preference",
 * "prefers-contrast: more|no-preference" and "forced-colors: active|none" set
 * a media feature. The parentheses of a media query may be kept:
 * "(prefers-color-scheme: dark)".
 *
 * The emulation lasts for the rest of the scenario and adds up: a later step
 * changes only what it names. Emulate before the page is opened to test its
 * first paint, or on an open page to test how it follows the change; check
 * the result with a web-first step, which waits for the page to react.
 *
 * Example #1: Given I emulate "prefers-color-scheme: dark"
 *               When I am on "/"
 *               Then "html" should have attribute "data-theme" with value "dark"
 * Example #2: When I emulate "prefers-reduced-motion: reduce"
 *               Then "html" should have attribute "data-motion" with value "reduced"
 * Example #3: When I emulate "prefers-contrast: more"
 *               Then "body" should have class "contrast-more" within 1 second
 * Example #4: Given I am on "/articles/sample-title"
 *               When I emulate "print"
 *               Then "nav" should be hidden
 * Example #5: And we emulate "forced-colors: active"
 * Example #6: When I emulate "(prefers-color-scheme: light)"
 *
 */
When(/^(I |we )*emulate "([^"]*)"$/, async function (pronoun, text) {
  const option = parseMedia(text);
  if (!option) {
    throw failure(this.page, `Cannot emulate "${text}": it is not a media type or a media feature webship-js can emulate.`, { hint: mediaHint() });
  }
  const wanted = Object.assign({}, this._mediaEmulation || {}, option);
  try { await this.page.emulateMedia(wanted); }
  catch (e) { throw friendly({ action: `emulate "${text}"`, cause: e, hint: 'the browser context may have been closed; try a fresh scenario.' }); }
  this._mediaEmulation = wanted;
});

/**
 * Stop every media emulation of the scenario: the page matches the media
 * queries of the browser's own settings again (the screen media type, the
 * colour scheme the browser was opened with).
 *
 * Example #1: When I stop emulating media
 * Example #2: Given I emulate "print"
 *               When I stop emulating media
 *               Then "nav" should be visible
 * Example #3: And we stop emulating media
 * Example #4: When I emulate "prefers-color-scheme: dark"
 *               And I stop emulating media
 *               Then "html" should have attribute "data-theme" with value "light"
 * Example #5: Then I stop emulating media
 *
 */
When(/^(I |we )*stop emulating media$/, async function (pronoun) {
  try { await this.page.emulateMedia(MEDIA_RESET); }
  catch (e) { throw friendly({ action: 'stop emulating media', cause: e, hint: 'the browser context may have been closed; try a fresh scenario.' }); }
  this._mediaEmulation = null;
});
