Feature: Click a link or a button in a table row
  As a tester,
  I want "I click … in the … row" to wait for the row and click the control
  a person sees in it,
  so that a table drawn late and an icon button work, and a missing row says so.

  Scenario: A row drawn a moment after a press
    Given I am on "/row-click.html"
     When I press "Load the people"
      And I click "Edit" in the "Jane Doe" row
     Then I should see "Editing Jane Doe"

  Scenario: The visible link, not a copy in a closed menu
    Given I am on "/row-click.html"
     When I press "Load the people"
      And I click "Edit" in the "John Smith" row
     Then I should see "Editing John Smith"
      And I should not see "Editing (hidden) John Smith"

  Scenario: An icon button by its accessible name
    Given I am on "/row-click.html"
     When I press "Load the people"
      And I click "Delete" in the "John Smith" row
     Then I should see "Deleting John Smith"
