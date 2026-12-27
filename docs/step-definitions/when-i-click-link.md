
# When I click "link"

## Step Definition

```gherkin
When (I|we)* click "([^"]*)?"
```

## Description

This step clicks a link or a button by its visible text: the first `a`, `button`, `[role="button"]`, `input[type="button"]` or `input[type="submit"]` whose whole text is the given text.

The match is case-sensitive and covers the whole text, so `When I click "Read more"` does not click "Read more about us". White space around the text and inside it, the way a template prints it, does not count (since 2.0.13): `When I click "Read more"` clicks a link whose markup reads `<a> Read   more </a>`.

When no link or button has that whole text, the step looks for one by its accessible name (an `aria-label`), then for a menu item, a tab or an option (`role="menuitem"`, `"tab"`, `"option"`), then for a link or a button that holds an element with that whole text (a card link whose title is "Laptop Pro" and that also holds a label and a price). The first visible match is clicked, so a hidden copy in a closed menu or a desktop menu kept in a phone's page is passed over. The step waits up to the lookup length (`worldParameters.timeouts.lookup`, 5 s) for a match to show. When nothing has that name, or every match is hidden, it fails with what it looked for, the page and a hint.

To follow a link a person can see, use `When I follow "text"`: it takes the first visible link of that name, passing over a hidden copy in a closed menu, waits up to 5 seconds for one, and says so when every match is hidden (since 2.0.13).

## Example

```gherkin
When I click "Contact Us"
```

## More examples

<!-- generated: extended-examples -->

### Example 1

```gherkin
When I click "About"
   Then I should be on "/about"
```

### Example 2

```gherkin
When I click "Read more"
   And I wait for AJAX to finish
```

### Example 3

```gherkin
When we click "Contact"
   Then "<form#contact>" should be visible
```

### Example 4

```gherkin
When I click "main-nav-link" by attr
   Then I should see "Pricing"
```

