@must-fail
Feature: Repeated key press steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one fails
  at its last step with the message its description announces, the address
  of the page and a hint.

  Scenario: A count out of range
    Fails with: Cannot press the key "Tab" 300 times: the count must be from 1 to 100.
    Given I am on "/keyboard-walk.html"
     When I press the key "Tab" 300 times
