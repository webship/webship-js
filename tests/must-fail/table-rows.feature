Feature: Row checks that must fail, and what they say

  Scenario: The not form on a row that no table holds
    Fails with: No table row contains "Nobody", so "Admin" could not be looked for in it.
    Given I am on "/table-rows-later.html"
    Then I should not see "Admin" in the "Nobody" row

  Scenario: A text the row does not hold
    Fails with: The "Jane Doe" row does not contain "Admin".
    Given I am on "/table-rows-later.html"
    Then I should see "Admin" in the "Jane Doe" row

  Scenario: A text the row holds, asserted absent
    Fails with: The "John Smith" row contains "Admin", but it should not.
    Given I am on "/table-rows-later.html"
    Then I should not see "Admin" in the "John Smith" row
