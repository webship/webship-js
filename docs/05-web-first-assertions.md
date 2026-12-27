# Web-first Assertions

A "web-first" assertion is an auto-retrying matcher: it polls the page until the condition holds or a budget elapses, instead of taking a single snapshot. Webship-js exposes a thin BDD wrapper over Playwright's locator state-checks so feature files never need explicit waits between an action and its assertion.

## Default timeout

Every web-first step has a 5-second budget. Override per step with the trailing `within N seconds` clause:

```gherkin
Then "#dashboard" should be visible
Then "#dashboard" should be visible within 12 seconds
```

A `within N seconds` longer than the step timeout (45 seconds, `WEBSHIP_STEP_TIMEOUT`) is kept: the step waits the N seconds it was given, as `I wait 2 minutes` and `eventually I should see "…" within 90 seconds` do, and fails with its own message, not with "function timed out". Such a step bounds itself at its length plus 15 seconds, so a page that stopped answering cannot hang the run.

## State matchers

```gherkin
Then "<sel>" should be visible
Then "<sel>" should be hidden
Then "<sel>" should be attached
Then "<sel>" should be focused
Then "<sel>" should be enabled
Then "<sel>" should be disabled
Then "<sel>" should be editable
```

Negated form:

```gherkin
Then "<sel>" should not be visible
Then "<sel>" should not be focused
```

## Viewport

```gherkin
Then "<sel>" should be in the viewport
Then "<sel>" should not be in the viewport within 3 seconds
```

`the element "<sel>" should be at the top of the viewport` passes when the top of the element is between 0 and 100 pixels from the top of the viewport. It looks again for up to 5 seconds, so an element still on its way after a smooth scroll gets there, and its failure gives the measured top.

## Count

```gherkin
Then "<sel>" should have a count of 5
Then "<sel>" should have a count of 0 within 10 seconds
```

## Text / value

```gherkin
Then "<sel>" should have text "Total: $99.00"
Then "<sel>" should contain text "$99"
Then "<sel>" should have value "alice@example.com"
```

`should have text` is the exact match: the element's text, trimmed. `should contain text` collapses every run of whitespace to one space, on the element's text and on the expected text, before it looks for the substring, so a line the markup wraps still matches.

For a text anywhere on the page, `I should see "text"` and `I should not see "text"` wait up to 5 seconds and `eventually I should see "text" within N seconds` longer. They ignore letter case and count the text of hidden elements, unlike `should have text` and `should contain text`, which match the letter case of the one element they read. See [Then I should see](step-definitions/then-i-should-see.md).

`the text "A" should appear after the text "B"` (and its `in the "<selector>" element` form) waits up to the lookup length too, for the order to show: a list that an action reorders (drag and drop, Move up, a sort) is read once it shows its new order, with no wait step before it.

## Attributes / classes

```gherkin
Then "<sel>" should have attribute "data-state" with value "open"
Then "<sel>" should have class "is-active"
```

## Role-based interactions

When you want accessibility-aligned tests, use the role family. These resolve via `page.getByRole(role, { name })` — the same rules screen readers use:

```gherkin
When I click the "Sign in" button
When I click the "Profile" link
When I click the "Notifications" tab
Then the "Save changes" button should be visible
Then the "Privacy" tab should be visible within 3 seconds
Then the "Next" link should not be visible
```

Supported roles: `button`, `link`, `tab`, `menuitem`, `checkbox`, `radio`, `option`.

The visibility check matches the accessible name whole, letter case included: `the "Next" link should be visible` is not passed by a "Next steps" link, and its failure lists the visible links whose name holds "Next". It passes when any element of that role and name is visible, so a hidden copy in a collapsed menu does not fail it. The `not` form passes when none is visible (a "Next" that is grey text on the last page, a "Delete" button a reader does not get).

## Why prefer web-first

A boolean check + sleep is brittle:

```gherkin
# BAD — sleep then check; fails if the server is 1ms slower than expected.
When I press "Save"
And I wait 2 seconds
Then "<sel>" should be visible

# GOOD — wait IS the assertion; passes the moment the element appears.
When I press "Save"
Then "<sel>" should be visible within 5 seconds
```

The web-first wrapper is also strictly faster on the happy path: it returns the instant the matcher passes, instead of always sleeping the full configured duration.
