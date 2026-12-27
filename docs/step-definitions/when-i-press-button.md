
# When I press "button"

## Step Definition

**Gherkin Syntax:**
```
When (I|we)* press "([^"]*)?"
```

## Description

This step definition executes a command to press a button by its text, ensuring the correct execution of the expected action.

It looks, in turn, for:

1. a button by its accessible name: an icon button named only by its `aria-label` (`When I press "Menu"`), and a button that keeps hidden text inside it, such as a spinner label;
2. a button, a submit or a `[role="button"]` by its whole text;
3. a link by its name or its whole text;
4. a menu item, a tab or an option (`role="menuitem"`, `"tab"`, `"option"`) by its name;
5. a link or a button that holds an element with that whole text (a card).

A button wins over a link of the same name. The first visible match is pressed, so a hidden copy in a closed menu is passed over. The step waits up to the lookup length (`worldParameters.timeouts.lookup`, 5 s) for a match to show. When nothing has that name, or every match is hidden, it fails with what it looked for, the page and a hint. The by-attribute form also presses the first visible match.

## Example

**By text:**
```
When I press "Log In"
```

## Related Documentation

This step is part of the Webship JS 2.0.x Step Definitions documentation and has a sub-variant:
- When I press "button" by attribute

## More examples

<!-- generated: extended-examples -->

### Example 1

```gherkin
When I press "Sign in"
   And I wait until the URL contains "/dashboard"
```

### Example 2

```gherkin
When I press the "Submit" button
   And I wait for AJAX to finish
```

### Example 3

```gherkin
When we press "Cancel"
   Then I should not see the modal
```

### Example 4

```gherkin
When I press "save-btn" by attr
   Then I should see "Saved"
```

