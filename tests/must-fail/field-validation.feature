Feature: Field validation checks that must fail, and what they say

  Scenario: A field the browser takes, asserted invalid
    Fails with: The field "Email" is valid, but it should be invalid.
    Given I am on "/field-validation.html"
    When I fill in "Email" with "alice@example.com"
    Then the field "Email" should be invalid

  Scenario: A field with no validation message
    Fails with: The field "Postal code" has no validation message: the browser takes its value.
    Given I am on "/field-validation.html"
    Then the field "Postal code" should have the validation message containing "match"

  Scenario: A field that is not on the page
    Fails with: The field "Phone" was not found on the page after
    Given I am on "/field-validation.html"
    Then the field "Phone" should be valid
