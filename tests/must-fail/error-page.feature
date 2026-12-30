@must-fail
Feature: A failure on a page that answered with an error status says so
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  address of the page and a hint, within a few seconds.

  Scenario: A text looked for on a page that answered 404
    Fails with: (the page answered 404 Not Found)
    Given I am on "/no-such-page.html"
    Then I should see "Welcome"

  Scenario: A field looked for on a page that answered 404
    Fails with: (the page answered 404 Not Found)
    When I go to "/no-such-form.html"
    And I fill in "Your name" with "Alice" by attr
