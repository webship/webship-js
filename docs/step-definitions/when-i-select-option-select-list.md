
# When I select "option" from "select list"

## Step Definition

```
When (I|we)* select "([^"]*)?" from "([^"]*)?"
```

## Description

"This step definition acts as a command to select an option from a dropdown list." The mechanism identifies a select element by its associated label, then selects the matching option based on its displayed text.

The select list is named by the exact text of its label (one word or several; a label that wraps the list, `<label>Pickup day <select>…</select></label>`, counts), else by its name, else by its id; a name that starts with `#`, `.` or `[` is a CSS selector. The option is named by its text, else by its value; a selection by the value prints a note with the text a person reads (`[webship-js] Selected "124" from "Country" by its value; a person reads "Canada".`). The step waits up to the lookup length (`worldParameters.timeouts.lookup`, 5 seconds by default) for the list and for the option (a list a request fills in); when either is not there, the step fails and lists the options the list has.

## Example

**Selection by label:**

```
When we select "Mercedes" from "Cars"
```

This syntax allows test authors to select dropdown values using human-readable option names and field labels rather than technical selectors.

## More examples

<!-- generated: extended-examples -->

### Example 1

```gherkin
When I select "Mercedes" from "Cars"
   Then I should see "Mercedes selected"
```

### Example 2

```gherkin
When I select "saab" from "#cars"
```

### Example 3

```gherkin
When we select "English" from "Language"
```

### Example 4

```gherkin
When I select "Premium" from "Plan"
   And I press "Continue"
```

