@must-fail
Feature: Address checks that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  address of the page and a hint, within a few seconds.

  Scenario: A path the page is not on
    Fails with: The path should be "/checkout/step-3", but it is not.
    Given I am on "/address-late.html"
    Then the path should be "/checkout/step-3"

  Scenario: An address the page is not on
    Fails with: Expected to be on "/nowhere", but the address does not contain it.
    Given I am on "/address-late.html"
    Then I should be on "/nowhere"

  Scenario: A query parameter the address does not have
    Fails with: The address should have the "lang" parameter, but it does not.
    Given I am on "/address-late.html"
    Then current url should have the "lang" parameter

  Scenario: A pattern that is not a regular expression
    Fails with: "step-(2" is not a valid regular expression
    Given I am on "/address-late.html"
    Then the url should match "step-(2"
