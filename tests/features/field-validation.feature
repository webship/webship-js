Feature: The browser's own validation of a field
  As a tester
  I want to check that the browser refuses a field's value, and its message
  So that a form the browser stops is tested the way a person meets it

  Scenario: A required email field, empty, then with no @, then right
    Given I am on "/field-validation.html"
    Then the field "Email" should be invalid
    When I fill in "Email" with "not-an-email"
    And I press "Reset"
    Then the field "Email" should be invalid
    And the field "Email" should have the validation message containing "@"
    And I should not see "A confirmation has been sent."
    When I fill in "Email" with "alice@example.com"
    Then the field "Email" should be valid

  Scenario: A pattern, by placeholder and by name
    Given I am on "/field-validation.html"
    When I fill in "5 digits" with "12ab"
    Then the field "5 digits" should be invalid
    And the field "code" should be invalid
    When I fill in "Postal code" with "12345"
    Then the field "Postal code" should be valid
