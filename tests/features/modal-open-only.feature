Feature: Only the open modal is read
  As a tester
  I want the modal steps to read the modal a person sees
  So that a closed dialog kept in the page does not pass a check

  Scenario: The text of a closed dialog is not in the modal
    Given I am on "/modal-open-only.html"
    Then I should not see "john@example.com" in the modal
    And I should not see a modal with title "Delete John Smith"
    And the modal should not contain "john@example.com"

  Scenario: The open modal's text that comes a moment later is waited for
    Given I am on "/modal-open-only.html"
    When I click on the element "button:text-is('Delete Jane')"
    Then I should see a modal with title "Delete Jane Doe"
    And I should see "jane@example.com" in the modal
    And the modal should contain "jane@example.com will lose access."
    And I should not see "john@example.com" in the modal
    And I should not see "Loading…" in the modal

  Scenario: The open modal of another row
    Given I am on "/modal-open-only.html"
    When I click on the element "button:text-is('Delete John')"
    Then I should see "john@example.com" in the modal dialog
    And I should not see a modal with title "Delete Jane Doe"
