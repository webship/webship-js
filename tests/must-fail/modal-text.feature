Feature: Modal text checks that must fail, and what they say

  Scenario: The text of a closed dialog, with no modal open
    Fails with: No modal is open: none was visible after
    Given I am on "/modal-open-only.html"
    Then I should see "john@example.com" in the modal

  Scenario: The title of a closed dialog, with another modal open
    Fails with: The open modal has no title "Delete John Smith".
    Given I am on "/modal-open-only.html"
    When I click on the element "button:text-is('Delete Jane')"
    Then I should see a modal with title "Delete John Smith"

  Scenario: A text the open modal holds, asserted absent
    Fails with: The open modal contains "Delete Jane Doe", but it should not.
    Given I am on "/modal-open-only.html"
    When I click on the element "button:text-is('Delete Jane')"
    Then the modal should not contain "Delete Jane Doe"
