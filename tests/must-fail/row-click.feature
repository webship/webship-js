@must-fail
Feature: Row click steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  address of the page and a hint, within a few seconds.

  Scenario: A row that is not on the page
    Fails with: Could not click "Edit" in the "Ann Lee" row: no visible table row contains "Ann Lee".
    Given I am on "/row-click.html"
    When I press "Load the people"
    And I click "Edit" in the "Ann Lee" row

  Scenario: A row without that control
    Fails with: Could not click "Archive" in the "Jane Doe" row: the row has no visible link or button "Archive".
    Given I am on "/row-click.html"
    When I press "Load the people"
    And I click "Archive" in the "Jane Doe" row
