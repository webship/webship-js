# Global Settings

Webship-js draws settings from three layers, evaluated in this order:

1. **Environment variables** (CI / shell) — highest precedence.
2. **`worldParameters` in `cucumber.js`** — project-level defaults.
3. **Built-in defaults** — sane fallbacks shipped with the library.

This page documents every supported setting plus its env-var override.

---

## Top-level `cucumber.js` keys

| Key | Type | Default | Notes |
| --- | --- | --- | --- |
| `timeout` | int (ms) | `30000` | Per-step timeout enforced by `setDefaultTimeout`. |
| `requireModule` | array | `['tsx/cjs']` | TypeScript runtime support. |
| `require` | array | step-definition globs | Files Cucumber-js loads at startup. |
| `paths` | array | `['tests/features/**/*.feature']` | Where to find feature files. Left empty when the command line names features, scenarios (`file:line`), folders or a rerun file, so that `npx cucumber-js tests/features/a.feature` runs that feature alone (cucumber-js 12 would add it to `paths`). The scaffolded `cucumber.js` also reads `FEATURES`, comma-separated: `FEATURES=tests/features/a.feature,tests/features/b.feature`. |
| `format` | array | pretty + JSON report | Output formatters. |
| `formatOptions` | object | colour theme | Pretty-formatter colours. |
| `worldParameters` | object | (sections below) | Everything passed to the Playwright World. |

Single profile: `default`. Run with:

```bash
npx cucumber-js
```

To enable `parallel`, `retry`, or `retryTagFilter`, add them inside the
`default` block (or pass `--parallel N`, `--retry N`, `--retry-tag-filter @flaky`
on the command line).

---

## `worldParameters` — runtime configuration

### `launchUrl`

| Type | Default | Env override |
| --- | --- | --- |
| string | `http://localhost:8080` | `LAUNCH_URL` |

Base URL prepended to every relative path in `Given I am on "/path"`. An absolute `http://` or `https://` URL is opened as written.

### `assetsFolder`

The `tests/assets/` folder of the project. `When I attach the file "…" to
"…"`, the XML and YAML file steps and the YAML schema and diff steps look
for a file name there first, then as written from the project root
(`tests/schemas/openapi.json`), then in the package's own `tests/assets/`;
a file found in none of them fails with the paths tried. Override
per-World by extending the world constructor; no env var.

### `minWaitTime` — pacing knobs

```js
minWaitTime: {
  page: 3000,             // ms — page-settle budget for navigation steps
  before_scenario: 0,     // ms — sleep before each Scenario starts
  after_scenario: 0,      // ms — sleep after each Scenario ends
  before_step: 0,         // ms — sleep before each Step
  after_step: 0,          // ms — sleep after each Step
}
```

Every key is optional, and so is the block: a key left out keeps the
default below.

| Key | Default | Purpose |
| --- | --- | --- |
| `page` | `3000` | The settle after a navigation step (`When I go to`, the homepage steps, `I am an anonymous user`): how long it waits for the page to go quiet. It is not a wait for the page itself: the steps wait for the page to load with `timeouts.page`. `0` settles for `timeouts.step`. |
| `before_scenario` | `0` | Forces a fixed delay before each Scenario. Default off — BBR auto-settle replaces it. |
| `after_scenario` | `0` | Same, after Scenario ends. |
| `before_step` | `0` | Per-step sleep. Use only for visual debugging. |
| `after_step` | `0` | Same, after each step. |

> Best practice: leave the four `*_scenario` / `*_step` keys at `0` —
> the BBR auto-settle hook handles real timing. Only raise them when
> demoing a recording in headed mode.

### `timeouts` — the wait lengths of the steps

```js
timeouts: {
  lookup: 5000,   // ms — an element a step is about to act on
  step: 10000,    // ms — what a step waits to see
  page: 30000,    // ms — a page to load
  settle: 1500,   // ms — the settle after an action step
}
```

The lengths the built-in steps wait for, and the ones a step pack's own
steps read with `waitBudget(this, kind)` (see
[Helpers for step packs](17-helpers-for-step-packs.md)), so no step carries
a literal timeout. A built-in step that looks for an element, a text or a
field reads `lookup` (`I should see`, `I check`, `I select`, the web-first
matchers without `within N seconds`); a wait step reads `step` (`I wait for
"…" to appear`, `I wait until the URL contains`, `I wait until the page is
loaded`). A step that names its own length (`within N seconds`, `I wait 2
minutes`) keeps it. Every key is optional, and so is the block.

| Key | Env var | Default | Purpose |
| --- | --- | --- | --- |
| `lookup` | `WEBSHIP_WAIT_LOOKUP` | `5000` | An element a step is about to click, type into or read. |
| `step` | `WEBSHIP_WAIT_STEP` | `10000` | What a step waits to see after an action: a text, a value, a row. |
| `page` | `WEBSHIP_WAIT_PAGE` | `30000` | A page or an app to load. |
| `settle` | `WEBSHIP_WAIT_SETTLE` | `1500` | The settle after a step that changes the page (the auto-settle; `this.smartSettle()` with no length). It ends early when the page is quiet. |

The env var wins over the key. A length is kept at least 5 s below the step
timeout (`WEBSHIP_STEP_TIMEOUT`, 45 s by default), so the wait gives up first
and its own message reaches the tester. For a slow runner, raise the length
here, never in a step.

### `users` — the accounts of step packs

```js
users: {
  editor: { username: 'editor', password: process.env.EDITOR_PASSWORD },
  reviewer: { password: process.env.REVIEWER_PASSWORD },
}
```

The accounts a step pack's login step reads by the handle a scenario names
(`When I log in as "editor"`) with `resolveUser(this, handle)` (see
[Helpers for step packs](17-helpers-for-step-packs.md#resolveuser)).
webship-js ships no login step and the block is commented out in a new
project: the pack that logs in documents the handles it expects.

| Key of an entry | Env var | Default |
| --- | --- | --- |
| `username` | `WEBSHIP_USER_<HANDLE>_USERNAME` | the handle |
| `password` | `WEBSHIP_USER_<HANDLE>_PASSWORD` | none |
| any other (`email`, `roles`) | — | kept as given |

`<HANDLE>` is the handle in capitals, other characters as `_`
(`site-manager` → `WEBSHIP_USER_SITE_MANAGER_PASSWORD`). The env var wins over
the entry, and a handle the env vars alone give is an account too, so CI can
keep its passwords in secrets. An unknown handle fails with the handles there
are; a password is never printed.

### `selectors` — named selector registry

A selector file of `files` is looked for in the `filesPath` folder first (default `./tests/selectors/`), then as written from the project root, so `'auth.json'` and `'tests/selectors/auth.json'` name the same file.

```js
selectors: {
  css: { /* name → CSS selector */ },
  xpath: { /* name → XPath expression */ },
  filesPath: './tests/selectors/',  // base path for JSON presets
  files: [],                         // JSON files to auto-load per scenario
  breakpoints: {                     // named viewport sizes — see "Breakpoints" below
    xs:   { width: 375,  height: 667  },
    sm:   { width: 576,  height: 800  },
    md:   { width: 768,  height: 1024 },
    lg:   { width: 992,  height: 768  },
    xl:   { width: 1200, height: 900, default: true },
    xxl:  { width: 1400, height: 900  },
    xxxl: { width: 1920, height: 1080 },
  },
}
```

| Key | Default | Env override |
| --- | --- | --- |
| `css` | `{}` | — |
| `xpath` | `{}` | — |
| `filesPath` | `./tests/selectors/` | — |
| `files` | `[]` | — |
| `breakpoints` | xs..xxxl, mobile, tablet, desktop | `WEBSHIP_SELECTORS_BREAKPOINTS` (JSON object, merged over the config) |

#### Breakpoints

One registry of named viewport sizes serves every step and tag that names a
size: `Given I am viewing the site on a "md" screen`, `When I set the
viewport to the "tablet" breakpoint`, and the `@mobile` / `@desktop` tags.
The names are looked up in this order, each source replacing the sizes of
the names it gives and keeping all the others:

1. The built-in names: `xs` 375 × 667, `sm` 576 × 800, `md` 768 × 1024,
   `lg` 992 × 768, `xl` 1200 × 900, `xxl` 1400 × 900, `xxxl` 1920 × 1080,
   `mobile` 375 × 667, `tablet` 768 × 1024, `desktop` 1200 × 900.
2. `worldParameters.selectors.breakpoints`.
3. `WEBSHIP_SELECTORS_BREAKPOINTS`, a JSON object of named sizes, for
   example `WEBSHIP_SELECTORS_BREAKPOINTS='{"tablet":{"width":800,"height":1280}}'`.
   A value that is not a JSON object is reported once and ignored.
4. The names a scenario adds with `Given the following responsive breakpoints:`.

`@mobile` opens the scenario at the `mobile` size and `@desktop` at the
`desktop` size. When the project gives no `desktop` of its own, `desktop`
is the breakpoint marked `default: true` (`xl` in the scaffold), so moving
the mark moves the `@desktop` size. Without either tag the viewport stays
fluid (`contextOptions.viewport` of `playwright.config.ts`). An unknown name
fails with the list of the known ones.

### `screenshot` — capture configuration

```js
screenshot: {
  dir: './screenshots',
  purge: false,
  onFailed: true,
  onEveryStep: false,
  alwaysFullscreen: false,
  failedPrefix: 'failed_',
  filenamePattern: '{datetime}.{feature_file}.feature_{step_line}.{ext}',
  filenamePatternFailed: '{failed_prefix}{datetime}.{feature_file}.feature_{step_line}.{ext}',
  infoTypes: '',
}
```

| Key | Default | Env override |
| --- | --- | --- |
| `dir` | `./screenshots` | `WEBSHIP_SCREENSHOT_DIR` |
| `purge` | `false` | `WEBSHIP_SCREENSHOT_PURGE` |
| `onFailed` | `true` | `WEBSHIP_SCREENSHOT_ON_FAILED` |
| `onEveryStep` | `false` | `WEBSHIP_SCREENSHOT_ON_EVERY_STEP` |
| `alwaysFullscreen` | `false` | `WEBSHIP_SCREENSHOT_FULLSCREEN` |
| `failedPrefix` | `failed_` | `WEBSHIP_SCREENSHOT_FAILED_PREFIX` |
| `filenamePattern` | `{datetime}...` | `WEBSHIP_SCREENSHOT_PATTERN` |
| `filenamePatternFailed` | `{failed_prefix}...` | `WEBSHIP_SCREENSHOT_PATTERN_FAIL` |
| `infoTypes` | `''` | `WEBSHIP_SCREENSHOT_INFO_TYPES` (e.g. `"url,feature,step,datetime"`) |

`init-webship-js` writes `dir: './tests/screenshots'` in the scaffolded `cucumber.js`, beside `tests/reports/`.

Filename pattern tokens: `{datetime}`, `{date}`, `{time}`, `{feature_file}`,
`{feature}`, `{scenario}`, `{step_line}`, `{ext}`, `{failed_prefix}`,
`{url}`, `{host}`, `{path}`.

### `video` — Playwright video recording

```js
video: {
  mode: 'off',                                   // WEBSHIP_VIDEO — 'off' | 'on' | 'on-failure' | 'tag'
  dir: './videos',                               // WEBSHIP_VIDEO_DIR
  size: { width: 1280, height: 720 },            // WEBSHIP_VIDEO_SIZE ("1280x720")
  filenamePattern: '{datetime}.{feature_file}.{scenario}.{status}.{ext}',
}
```

Tag overrides per scenario:

| Tag | Effect |
| --- | --- |
| `@video` | Force recording on, in every mode. |
| `@no-video` | Suppress recording. |

Modes:

| Mode | Behaviour |
| --- | --- |
| `off` (default) | No recording, except the scenarios tagged `@video`. |
| `on` | Record every scenario. |
| `on-failure` | Record every scenario, keep only failures — and the videos of `@video` scenarios or with a name reserved by `I save the current video as "…"`. |
| `tag` | The same as `off`: only the scenarios tagged `@video` record. |

A video is saved under `filenamePattern` (default
`{datetime}.{feature_file}.{scenario}.{status}.{ext}`) when the scenario
ends: `{datetime}` is when the recording started, `{status}` the result of
the scenario in lower case (`passed`, `failed`, …), so
`videos/*.failed.webm` lists the videos of the failures. A recording that
`When I stop video recording` ends is saved with the status `manual`, and a
name reserved with `When I save the current video as "…"` wins over the
pattern. `Then print video path` prints that final path (with `<status>`
standing for the result still to come), never Playwright's temporary file.
`When I start video recording` on a scenario that already records changes
nothing.

Mid-scenario start / stop steps live in `video.steps.js`. Recording starts at context creation only — `When I start video recording` opens a new browser context: the cookies and local storage, the viewport, the smart waits, JavaScript-error capture and a running request log go on, the page starts blank. Call it before any navigation.

### `javascript` — page-error / console capture

```js
javascript: {
  mode: 'warn',                  // WEBSHIP_JS_ERROR_MODE — 'warn' | 'fail' | 'off'
  levels: ['error'],             // WEBSHIP_JS_ERROR_LEVELS (csv) — console levels to capture
  ignore: '',                    // WEBSHIP_JS_ERROR_IGNORE — regex of messages to drop (a console message: its text, or "<text> @ <address>")
  beforeScenario: false,         // WEBSHIP_JS_ERROR_BEFORE — snapshot pre-existing errors
  afterScenario: true,           // WEBSHIP_JS_ERROR_AFTER — report at scenario end
  redact: [],                    // more secrets to hide: query parameter names, { path: '<pattern>' }
}
```

Tags override `mode` per scenario:

| Tag | Effect |
| --- | --- |
| `@js-fail` / `@javascript` (legacy) | force `fail` |
| `@js-warn` | force `warn` |
| `@js-off` / `@js-errors` (legacy) | force `off` |

The explicit step `Then there should be no JavaScript errors` always asserts (independent of mode).

A console message keeps the address it came from, so `ignore` can let one known resource through and still count every other error. Each console message is matched as its text and as `<text> @ <address>`. A page that logs a 404 for a favicon its build does not ship (`/vite.svg`) is let through by that address alone:

```js
javascript: {
  mode: 'fail',
  ignore: '\\(Not Found\\) @ https?://[^/]+/vite\\.svg$',
}
```

Secrets stay out of the output and the reports. As an entry is collected, the values of the secret query parameters (`api_key`, `apikey`, `api-key`, `access_token`, `refresh_token`, `id_token`, `token`, `x-emby-token`, `auth`, `key`, `sig`, `signature`, `password`, `client_secret`, in any letter case), of an `Authorization: Bearer …` or `Basic …` value and of a `Token="…"` are replaced with `…`. The `Page:` line of a failure is hidden the same way. `redact` adds an app's own parameter names, and the path segments that are secrets (a password-reset link), as a pattern whose first group is the secret:

```js
javascript: {
  redact: ['X-Plex-Token', { path: '/passwords/([^/]+)/edit' }],
}
```

`ignore` and the checks read the entries with their secrets hidden.

---

## `playwright.config.ts` — browser launch

```ts
const config = {
  browser: process.env.BROWSER || 'chromium',
  launchOptions: {
    headless: process.env.HEADLESS !== 'false',
    slowMo: parseInt(process.env.SLOW_MO || '300', 10),
    args: [...],
  },
  contextOptions: {
    viewport: null,
    ignoreHTTPSErrors: true,
  },
};
```

| Key | Default | Env override |
| --- | --- | --- |
| `browser` | `chromium` | `BROWSER` (`chromium` / `firefox` / `webkit`) |
| `launchOptions.headless` | `true` | `HEADLESS=false` for headed |
| `launchOptions.slowMo` | `300` headed: `800`, on a laptop and in CI alike | `SLOW_MO` (ms); `SLOW_MO=0` for full speed |
| `launchOptions.args` | chromium-only flags | edit file directly |
| `contextOptions.viewport` | `null` (use browser default) | edit file directly |
| `contextOptions.ignoreHTTPSErrors` | `true` | edit file directly |

`ignoreHTTPSErrors: true` and Chromium's `--ignore-certificate-errors` let a
suite run against a local site with a self-signed certificate. They also open
a page served with an expired, self-signed or wrong-host certificate as if
the certificate were valid, and the API and REST steps follow the same
setting: a passing run says nothing about the certificate. To check it, set
`ignoreHTTPSErrors: false` and remove `--ignore-certificate-errors` from the
Chromium arguments; the first navigation to a page with a bad certificate
then fails.

---

## Behaviour toggles

| Env var | Effect |
| --- | --- |
| `WEBSHIP_AUTO_SETTLE` | Set to `off` to disable the BBR auto-settle hook (`smartSettle(page, settle)` after every state-changing step, `timeouts.settle`, 1500 ms by default; see [BBR smart waits](02-bbr-smart-waits.md#auto-settle-after-actions) for the verbs). |
| `WEBSHIP_STEP_TIMEOUT` | Cucumber step timeout in milliseconds. Defaults to `45000`. webship-js calls `setDefaultTimeout()` when its step definitions load, which overrides a `timeout` set in your own `cucumber.js`, so raise it here instead. A step whose length the scenario gives (`I wait 2 minutes`, `… within 60 seconds`) is not cut by it: it runs for that length, and gives up 15 seconds past it on a page that stopped answering. |
| `WEBSHIP_REPORT_DISABLE` | Set to `1` to skip auto-generating the HTML report on cucumber-js process exit. |
| `WEBSHIP_REPORT_JSON` | The JSON report the HTML report is built from at the end of a run. Without it, the file of the `json:` formatter of the command line or of `cucumber.js` is used, else `tests/reports/cucumber_report.json`. With `--parallel`, the report is built once, after the whole JSON report is written. |
| `WEBSHIP_REPORT_ARGS` | Extra CLI flags forwarded to `bin/generate-reports.js`. e.g. `--theme hierarchy --layout 2`. |

---

## Run / pacing env vars

| Env var | Default | Effect |
| --- | --- | --- |
| `LAUNCH_URL` | `http://localhost:8080` | Base URL for navigation steps. |
| `BROWSER` | `chromium` | Browser engine. |
| `HEADLESS` | `true` | `false` opens a visible browser. |
| `SLOW_MO` | `300` (headed: `800`) | Per-action delay (ms). Set to `0` for fast runs. |

---

## npm scripts

| Script | Description |
| --- | --- |
| `npm test` | Default profile, full pretty output, slow-mo on. |
| `npm run test:headed` | `HEADLESS=false`. Watches the browser. |
| `npm run test:fast` | `SLOW_MO=0` on the default profile. |
| `npm run test:chromium` | `BROWSER=chromium npm test`. |
| `npm run test:firefox` | `BROWSER=firefox npm test`. |
| `npm run test:webkit` | `BROWSER=webkit npm test`. |
| `npm start` | Static dev server on port 8080 (`http-server examples`). |
| `npm run generate-reports` | Manually rebuild the HTML report from the JSON output (HTML only). |
| `npm run generate-reports -- --format all` | The HTML report and the PDF report (`tests/reports/cucumber_report.pdf`); `--format pdf` for the PDF only. |

---

## Recipe — typical CI lane

```bash
LAUNCH_URL=https://staging.example.com \
SLOW_MO=0 \
BROWSER=chromium \
WEBSHIP_SCREENSHOT_PURGE=1 \
npx cucumber-js --tags "@critical and not @wip" --parallel 4 --retry 1 --retry-tag-filter @flaky
```

Translation: zero slow-mo, 4 parallel processes, retry `@flaky` once,
fresh `screenshots/` each run, only `@critical` (excluding work-in-progress).

---

## Recipe — run in a Chromium that is already running (CDP)

A project can run its scenarios in a Chromium it did not start, a local one
started with `--remote-debugging-port=9222` or a browser service, by
extending `PlaywrightWorld` in its own World. Load this file after the
webship-js step definitions in the `require` list of `cucumber.js`
(`tests/step-definitions/**/*.js` already comes after them):

```js
// tests/step-definitions/cdp-world.js
const { setWorldConstructor } = require('@cucumber/cucumber');
const { chromium } = require('playwright');
const { PlaywrightWorld } = require('webship-js/tests/step-definitions/webship');

class ProjectWorld extends PlaywrightWorld {
  async openBrowser(extraContextOptions) {
    const endpoint = process.env.WEBSHIP_CDP_URL;
    if (!endpoint) return super.openBrowser(extraContextOptions);

    try {
      this.playwrightBrowser = await chromium.connectOverCDP(endpoint, {
        timeout: 15000,
      });
    } catch {
      // The endpoint can carry a token: do not print it.
      throw new Error('Could not connect to external Chromium');
    }

    await this.openContext(extraContextOptions);
  }
}

setWorldConstructor(ProjectWorld);
```

```bash
WEBSHIP_CDP_URL=http://127.0.0.1:9222 LAUNCH_URL=http://127.0.0.1:8080 \
npx cucumber-js --config cucumber.js --parallel 2
```

- Without `WEBSHIP_CDP_URL` the suite launches its own browser, as before.
- Each scenario gets a new context from `openContext()`, with the context
  options of `playwright.config.ts`, the smart waits and every page setup. It
  shares no cookies or storage with the browser's own tabs or with another
  scenario, `--parallel` included.
- At the end of a scenario webship-js closes the contexts it opened and
  disconnects. The browser and the tabs it already had stay open.
- The site under test must be reachable from that browser, and a
  `WEBSHIP_CDP_URL` with a token in it belongs in a secret, not in
  `cucumber.js`.
