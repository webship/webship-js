Feature: Row checks on a table that loads after the page
  As a tester
  I want a row check to wait for the row, and its not form to need the row
  So that a list filled by a request is read once it is there

  Scenario: A row that comes a moment after the page
    Given I am on "/table-rows-later.html"
    Then I should see "Admin" in the "John Smith" row
    And I should see "Active" in the "Jane Doe" row

  Scenario: The not form waits for the row, then reads it
    Given I am on "/table-rows-later.html"
    Then I should not see "Editor" in the "John Smith" row

  Scenario: Hidden text in a row is not read
    Given I am on "/table-rows-later.html"
    Then I should not see "Admin" in the "Jane Doe" row
