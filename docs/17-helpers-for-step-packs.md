# Helpers for step packs

A step pack (`@webship-js/<name>-steps`) writes the steps of one platform on
top of webship-js. Its steps wait, click, type and read the way webship-js's
own steps do, through the helpers below, so that no pack writes a literal
timeout, a sleep, a deadline loop, a DOM value setter or an in-page click
again.

Each helper:

- is web-first: it waits for what must be true, never for a time;
- takes every length from the configuration (`worldParameters.timeouts`,
  [Global settings](global-settings.md#timeouts--the-wait-lengths-of-step-packs)),
  never from a literal;
- fails through `failure()` / `friendly()`: what was looked for, what was
  found, the page, a hint; no call log, no stack.

Require them from the one entry point:

```js
const { waitBudget } = require('webship-js/tests/step-definitions/webship');
```

The example project `tests/helpers-example/` runs a step of each helper
against the example pages of this repo (`npm run test:helpers-example`, with
`npm start`), and `npm run test:helpers` holds their unit tests.

| Helper | For |
| --- | --- |
| [`waitBudget(world, kind)`](#waitbudget) | The configured length of a wait. |

## waitBudget

```js
waitBudget(world, kind = 'step') // → ms
```

The configured length of a wait, for every `timeout:` of a pack's steps.

| Kind | Env var | `worldParameters.timeouts` | Default | For |
| --- | --- | --- | --- | --- |
| `lookup` | `WEBSHIP_WAIT_LOOKUP` | `lookup` | 5 s | An element a step is about to click, type into or read. |
| `step` | `WEBSHIP_WAIT_STEP` | `step` | 10 s | What a step waits to see after an action. |
| `page` | `WEBSHIP_WAIT_PAGE` | `page` | 30 s | A page or an app to load. |

The env var wins over the key, the key over the default. Every length is kept
at least 5 s below the step timeout (`WEBSHIP_STEP_TIMEOUT`, 45 s), so the wait
gives up first and the step's own message reaches the tester. An unknown kind
fails with the kinds there are.

```js
Then(/^the report should be ready$/, async function () {
  const report = this.page.getByRole('status');
  try {
    await report.filter({ hasText: 'Report ready' }).waitFor({ state: 'visible', timeout: waitBudget(this) });
  } catch (e) {
    if (!isTimeout(e)) throw e;
    throw failure(this.page, 'The report did not get ready.', {
      found: `"${excerpt(await report.textContent())}"`,
      hint: 'ask for it first: When I press "Ask for the report"',
    });
  }
});
```

A flow that is really slower gets a larger length in the configuration, never
a multiple of the configured one (`waitBudget(this) * 2`) in a step.
