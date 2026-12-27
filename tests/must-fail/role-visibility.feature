Feature: Role visibility checks fail with what is there

  Scenario: A link whose name only holds the name looked for
    Fails with: No visible link is named "Next".
    Given I am on "/role-visibility.html"
    Then the "Next" link should be visible

  Scenario: A link that is visible, asserted not to be
    Fails with: The link "Products" is visible, but it should not be.
    Given I am on "/role-visibility.html"
    Then the "Products" link should not be visible

  Scenario: A button that is only hidden
    Fails with: No visible button is named "Delete".
    The hidden one is named in what was found.
    Given I am on "/role-visibility.html"
    Then the "Delete" button should be visible
