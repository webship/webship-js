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
| [`eventually(world, read, test, options)`](#eventually) | Wait until a value read in Node passes a check. |
| [`readUntil(world, read, test, timeout)`](#readuntil) | The same wait, returning the last value read for a failure of the step's own. |
| [`waitOut(world, ms, what)`](#waitout) | Wait out a delay the app itself requires. |
| [`OWN_LENGTH`, `withinTimeLimit(ms, what, work)`](#own_length-and-withintimelimit) | A step whose length the scenario gives. |
| [`clickLocator(page, loc, name, options)`](#clicklocator) | Click a located element, with a failure that says why not. |
| [`ifShown(loc, lengthOrWorld, action)`](#ifshown) | Act on an element only if it shows. |
| [`typeLocator(page, loc, value, options)`](#typelocator) | Type into a box the way a person types, then check the value. |
| [`chooseOption(page, input, value, options)`](#chooseoption) | Pick from an autocomplete, a combobox or a popover list. |
| [`resolveUser(world, handle)`](#resolveuser) | An account of `worldParameters.users`, by its handle. |
| [`readRows(locator, options)`](#readrows) | Read a table or a grid as rows of named cells. |
| [`uniqueValue(world)`](#uniquevalue) | The scenario's unique value, the one its `[unique]` tokens give. |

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
| `settle` | `WEBSHIP_WAIT_SETTLE` | `settle` | 1.5 s | The settle after an action step (the auto-settle, and `this.smartSettle()` with no length). |

The env var wins over the key, the key over the default. Every length is kept
at least 5 s below the step timeout (`WEBSHIP_STEP_TIMEOUT`, 45 s), so the wait
gives up first and the step's own message reaches the tester. An unknown kind
fails with the kinds there are. The built-in steps of webship-js read the same
lengths, so one setting raises the waits of the whole run.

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

## eventually

```js
eventually(world, read, test, { timeout, message, hint, found }) // → the value that passed
```

Wait until a value read in Node passes a check, for what no locator can
express: an amount compared as a number, a row matching a table of fields,
a state a server API reports in an `After` hook. It replaces the deadline
loop (`while (Date.now() < deadline) { read; sleep }`).

- `read()` runs in Node, may be async, and may need no page at all. It is
  read again, a tenth of a second apart, until `test(value)` is truthy.
- A read that throws counts as "not yet".
- The length is `options.timeout`, else `waitBudget(world, 'step')`. The
  whole wait is bounded by `withinTimeLimit`, so a read that never returns
  ends the step plainly.
- On a miss it throws `failure(page, message, { found, hint })`: `Found:` is
  the last value (or `options.found(last)`), with the time it was read for;
  `Page:` is the World's page, when it has one; it says "(the page answered 404 Not Found)" when the document the page shows answered with an error status.

```js
Then(/^the total should be (-?[\d.,]+)$/, async function (wanted) {
  const total = this.page.locator('#total');
  await eventually(this, () => total.textContent(), (text) => amount(text) === amount(wanted), {
    message: `The total did not become ${wanted}.`,
    hint: 'recalculate it first: When I press "Recalculate"',
  });
});
```

```
The total did not become 99.
  Found: "$1,234.50" (read for 10 seconds)
  Page: http://localhost:8080/helpers-wait.html
  Hint: recalculate it first: When I press "Recalculate"
```

For a text on the page, `pageTextLocator(page, text).waitFor(...)` is enough;
for a probe that must run in the page, `pollPage(page, probe, arg, ms)`.
`eventually` is for a value Node reads and compares.

## readUntil

```js
readUntil(world, read, test, timeout = waitBudget(world, 'step')) // → the value that passed, else the last value read
```

`eventually` for a step that says what went wrong in its own words: it reads
the value until `test(value)` holds or the length is spent, and returns the
last value read either way, without throwing. A read that throws counts as
"not yet"; when no read succeeded, it returns `undefined`.

```js
const state = await readUntil(this, () => toggle.getAttribute('aria-pressed'), (v) => v === 'true', waitBudget(this, 'lookup'));
if (state !== 'true') {
  throw failure(this.page, 'The toggle did not turn on.', { found: `aria-pressed="${state}"`, hint: 'click it once: When I press "Dark mode"' });
}
```

## waitOut

```js
waitOut(world, ms, what)
```

The one wall-clock wait a step may make: a delay the app itself requires,
such as an anti-spam form time limit or a rate limit between two requests.

- The length comes from the configuration (a key of the pack's
  `worldParameters`, or its env var), never from a literal; a missing or
  non-numeric length fails plainly.
- The step's own words say it waits: `When I wait out the form time limit`.
- The wait is bounded by `withinTimeLimit`. A length past the step timeout
  (45 s, `WEBSHIP_STEP_TIMEOUT`) needs a step defined with `OWN_LENGTH`.

```js
When(/^(?:I |we )*wait out the form time limit$/, async function () {
  await waitOut(this, this.parameters.myPack.formTimeLimit, 'the form time limit');
});
```

Any other wait is a web-first wait for what the page shows, never a sleep.

## OWN_LENGTH and withinTimeLimit

```js
When(/^(?:I |we )*wait for the import(?: for (\d+) seconds)?$/, OWN_LENGTH, async function (sec) {
  const ms = sec ? sec * 1000 : waitBudget(this, 'page');
  await withinTimeLimit(ms, 'The wait for the import', () => importDone(this, ms));
});
```

A step whose length the scenario gives ("within 90 seconds") takes
`OWN_LENGTH` (no cucumber time limit) and bounds itself with
`withinTimeLimit(ms, what, work)`: the work is ended with a plain failure 15 s
past its length, so a page that stopped answering cannot hang the run. Both
are exported by `webship.js` (and still by `wait.steps.js`).

## clickLocator

```js
clickLocator(page, loc, name, { world, timeout, button, modifiers, hint })
```

Click an element a step located, the way a person does:

- the one visible match when the locator names hidden copies too
  (`oneVisible`);
- a Playwright click: visible, stable, enabled and not covered, waited for
  the lookup length (`waitBudget(world, 'lookup')`, or `timeout`);
- `button: 'right'` for a context menu, `modifiers` for Shift or
  ControlOrMeta.

No in-page `el.click()` and no synthetic mouse event: when the click cannot
happen, the step says why.

| Cause | Failure |
| --- | --- |
| Nothing matches | `Could not click "Print": nothing on the page matches it.` |
| Several visible matches | `Could not click "Edit": 2 visible elements match it: button "Edit", button "Edit".` |
| Hidden | `Could not click "Archive": it is on the page but hidden.` |
| Disabled | `Could not click "Publish": it is disabled.` |
| Covered | `Could not click "Save": another element is on top of it: div#welcome[role=dialog] "Welcome".` |

Each comes with the page and a hint of its own; `options.hint` replaces it
with the step's next step in Gherkin.

A control that shows on hover is reached as a person reaches it: hover its
row, then click it.

```js
When(/^(?:I |we )*delete the item "([^"]*)"$/, async function (name) {
  const row = this.page.getByRole('row').filter({ has: this.page.getByRole('cell', { name, exact: true }) });
  await row.hover();
  await clickLocator(this.page, row.getByRole('button', { name: 'Delete' }), `Delete of ${name}`, { world: this });
});
```

## ifShown

```js
ifShown(loc, lengthOrWorld, action) // → true when it showed
```

Act on an element that shows only sometimes: a welcome notice, a tour, a
cookie banner. It waits for a visible match for a bounded length (a number in
ms, or the World for its lookup length), runs `action(match)` and returns
`true`; it returns `false` when nothing showed in time. Any other error (the
page closed) fails plainly.

```js
When(/^(?:I |we )*close the welcome notice if it shows$/, async function () {
  const notice = this.page.getByRole('dialog', { name: 'Welcome' });
  await ifShown(notice, this, (shown) => clickLocator(this.page, shown.getByRole('button', { name: 'Close' }), 'Close', { world: this }));
});
```

It replaces `if (await notice.count())` (a notice that shows a moment later
is missed), `isVisible({ timeout })` (Playwright ignores that timeout and
returns at once) and a swallowed `.catch(() => {})`.

## typeLocator

```js
typeLocator(page, loc, value, { world, name, leave, expect, timeout, hint })
```

Type into a box the way a person types. For a box that re-renders while it
takes the focus (a controlled input of a script framework): `fill()` sets a
value the next render resets, or the text lands in the box that had the
focus, and the step passes anyway.

1. Click the box (the one visible match), then let the page settle: a box
   drawn again when it takes the focus is drawn by then.
2. Select what it holds and type the value key by key (`pressSequentially`);
   `""` empties it.
3. Leave it with `leave` (`'Tab'`, `'Enter'`, `'Escape'`), or stay.
4. Wait web-first (`eventually`) until the box holds the value, or `expect`
   (a text or a RegExp: what the box shows once it is left, such as a
   formatted amount). `expect: false` skips the check for a box that goes
   away when it is left; check where the value lands instead.

No value setter in the page and no retry loop. On a miss, the failure says
what the box holds and where the text went:

```
The field "Notes" does not hold "Weekly" after typing "Weekly".
  Found: it holds "W" (read for 5 seconds); the focus moved to "Balance", which holds "eekly"
  Page: http://localhost:8080/helpers-typing.html
  Hint: the page draws the field again or moves the focus while it is typed into: wait for what opens the field first, then type.
```

```js
When(/^(?:I |we )*type "([^"]*)" into the account "([^"]*)"$/, async function (value, field) {
  const box = this.page.getByRole('region', { name: 'New account' }).getByLabel(field, { exact: true });
  await typeLocator(this.page, box, value, { world: this, name: field, leave: 'Tab' });
});
```

For an ordinary form field, `fillField` and `fillLocator` stay the way to
fill: they are faster and fail as plainly.

## chooseOption

```js
chooseOption(page, input, value, { world, name, type, expect, listbox, exact, timeout, hint })
```

Pick an option of an autocomplete, a combobox or a popover list:

1. Type into `input` with `typeLocator`: the value, or `type` (the first
   letters a person types). The box must then start with what was typed
   (`expect` changes that). With `type: null` nothing is typed: `input` is
   clicked to open the list.
2. Wait for the option a person reads, `getByRole('option', { name: value })`
   (whole text; `exact: false` for a part), inside `listbox` when given, for
   the lookup length. A list that loads from a server is waited for.
3. Click it with `clickLocator`.

On a miss it lists what the list offered, or says that no list opened:

```
"Category" offered no option "Football".
  Found: the options "Food", "Fondue"
  Page: http://localhost:8080/helpers-typing.html
  Hint: use the text of an option as the list shows it, letter case included.
```

```js
When(/^(?:I |we )*choose the category "([^"]*)" by typing "([^"]*)"$/, async function (category, typed) {
  await chooseOption(this.page, this.page.getByRole('combobox', { name: 'Category' }), category, { world: this, name: 'Category', type: typed });
});
```

A native `<select>` is chosen with the built-in `I select "…" from "…"` step,
not with this helper.

## resolveUser

```js
resolveUser(world, handle) // → { handle, username, password, …the entry's other keys }
```

An account of `worldParameters.users` by the handle a scenario names it with
(`When I log in as "editor"`). Every pack that logs in reads its accounts the
same way:

- `WEBSHIP_USER_<HANDLE>_USERNAME` and `WEBSHIP_USER_<HANDLE>_PASSWORD` win
  over the entry (`<HANDLE>` in capitals, other characters as `_`); a handle
  the env vars alone give is an account too;
- the username defaults to the handle; other keys (`email`, `roles`) are
  kept;
- an unknown handle fails with the handles there are and a near match. A
  password is never printed.

```
There is no account "Editor" in worldParameters.users.
  Found: the accounts "editor", "reviewer"
  Page: http://localhost:8080/helpers-login.html
  Hint: did you mean "editor"? add it to worldParameters.users in cucumber.js ({ username, password }), or set WEBSHIP_USER_EDITOR_USERNAME and WEBSHIP_USER_EDITOR_PASSWORD.
```

The login step itself stays the pack's: it fills the platform's own form,
then proves the session from what the page shows.

```js
When(/^(?:I |we )*log in as "([^"]*)"$/, async function (handle) {
  const user = resolveUser(this, handle);
  await fillField(this.page, 'Username', user.username, this);
  await fillField(this.page, 'Password', user.password, this);
  await clickLocator(this.page, this.page.getByRole('button', { name: 'Log in' }), 'Log in', { world: this });
  await pageTextLocator(this.page, `Signed in as ${user.username}`).waitFor({ state: 'attached', timeout: waitBudget(this) });
});
```

See [Global settings](global-settings.md#users--the-accounts-of-step-packs)
for the `users` block.

## readRows

```js
readRows(locator, { by: 'header' | 'testid', attribute, row }) // → [{ cells, values, text }]
```

Read a table or a grid the way a person reads it: rows of named cells. One
read of the page; pair it with `eventually` to wait for a row.

- The locator names a `<table>`, a `role="table"`, `"grid"` or `"treegrid"`,
  or an element that holds one. Its own rows are read (`tr`,
  `[role="row"]`); a table inside a cell is not. The header row names the
  columns and is not returned.
- `by: 'header'` (default): `cells` is keyed by the column header text, or
  the column number when there is no header.
- `by: 'testid'`: `cells` is keyed by the cell's test id (`attribute`,
  default `data-testid`), or that of the first element inside it that has
  one. With `row` (a CSS selector of the rows), every element of a row that
  has a test id is a cell, for a list of plain `div`s.
- `values` is the cells in column order and `text` the whole row, white
  space collapsed. A cell that holds only a field gives the field's value.
- No table, or several visible ones, fails with `failure()`.

```js
Then(/^the orders table should have a row with:$/, async function (dataTable) {
  const wanted = dataTable.hashes()[0];
  const table = this.page.getByRole('table', { name: 'Orders' });
  await eventually(this, () => readRows(table), (rows) => rows.some((r) => Object.keys(wanted).every((k) => r.cells[k] === wanted[k])), {
    message: 'The orders table has no such row.',
    found: (rows) => rows.map((r) => `"${r.text}"`).join(', '),
    hint: 'the cells are read by their column header, white space collapsed.',
  });
});
```

```js
await readRows(page.locator('#transactions'), { by: 'testid', row: '[data-testid="row"]' });
// [{ cells: { payee: 'Power company', amount: '-80.00' }, values: [...], text: 'Power company -80.00' }, …]
```

For a text in a row, the built-in `I should see "…" in the "…" row` reads
the page as it is; `readRows` is for a pack step that compares cells.

## uniqueValue

```js
uniqueValue(world) // → 'mjq4z1k82x7f'
```

The value the scenario's `[unique]` tokens are replaced by: made on the first
call, then the same for the whole scenario; another one in the next scenario,
in another worker of a `--parallel` run and in a retry. Lower-case letters
and digits. A pack step that makes data with it, or an `After` hook that
removes that data, reads the same value as the scenario's steps:

```js
After(async function () {
  await sendRequest(this, { method: 'DELETE', url: `/api/users/tester-${uniqueValue(this)}`, session: true });
});
```
