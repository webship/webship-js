
# When I fill in

## Overview

"These step definitions are used to simulate user input of data into different fields or form elements." The purpose is to verify website functionality related to data entry and form submission.

## Available Step Definitions

1. **When I fill in "field" with "value"**
2. **When I fill in "field" with "value" by its attribute**
3. **When I fill in "value" for "field"**
4. **When I fill in "value" for "field" by its attribute**
5. **When I fill in "field" with:** (a Doc String fills the field, no Doc String clears it)
6. **When I fill in "field" with: by its attribute** (a Doc String fills the field, no Doc String clears it)
7. **When I fill in the following:**
8. **When I fill in the following: by its attribute**
9. **When I fill in "field" with "value" in the "form" form** (a page with two forms that use the same labels)

Each variant supports different approaches to locating form elements—whether by label text, CSS selectors, or HTML attributes—and accommodates both single-field and multi-field input scenarios.

`I fill in "field" with "value"` looks for the field by its exact label, then its placeholder, then its `name`. A field drawn a moment later (a modal, a client-rendered form) is waited for, up to the lookup length (`worldParameters.timeouts.lookup`, 5 seconds by default). A hidden copy is passed over: a label or a placeholder that also names a field in a closed dialog fills the visible one, and of several fields with one name (a closed search flyout and the page's own box, both `q`) the first visible one is filled. When nothing has that label, placeholder or name, the step fails after the lookup length: `Could not find a field for "Middle name" after 5 seconds.`

A field that is hidden, disabled or read-only cannot be filled: the step fails within 5 seconds and says which of the three it is (`The field "Hidden note" is on the page but hidden, so it cannot be filled.`), with the page and a hint; a field named by attribute that is not on the page fails within 5 seconds too.

On a page with two forms that use the same labels (a sign-in form and a sign-up form side by side), name the form: `When I fill in "Email address" with "jane@example.com" in the "Register" form`. The form is the one whose accessible name (`aria-label`), heading or legend, or button says the text exactly, or the form right after a heading of that text. The field is found inside it as `I fill in` finds one. A form that is not there fails with the forms the page shows.

An empty value empties the field in every form of the step: `When I fill in "Title" with ""`, `When I fill in "" for "Title"`, `When I fill in "#title" with "" by attr`, or an empty cell in the table of `I fill in the following:`.

A value of several lines goes in a Doc String after `with:`, by label or by attribute. The field gets the text exactly, its line breaks and blank lines kept. With no Doc String, the same step clears the field.

```gherkin
When I fill in "Description" with:
  """
  line one

  line two
  """
And I fill in "#message" with: by attr
  """
  Thank you for the quick reply.
  """
When I fill in "Comment" with:
```

## More examples

<!-- generated: extended-examples -->

### Example 1

```gherkin
When I fill in "Email" with "alice@example.com"
   And I press "Sign in"
```

### Example 2

```gherkin
When I fill in "username" with "alice" by attr
   And I fill in "password" with "s3cret" by attr
```

### Example 3

```gherkin
When I fill in the following:
     | First name | Alice |
     | Last name  | Smith |
```

### Example 4

```gherkin
When I fill in "alice" for "#user"
   And I press "Submit"
```

### Example 5

```gherkin
When I fill in "Hello" for "Your message" by its "placeholder" attribute
```

