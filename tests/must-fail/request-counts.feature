@must-fail
Feature: Request count steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one fails
  at its last step with the message its description announces, the address
  of the page and a hint.

  Scenario: A Save button without a guard sends two requests where one is wanted
    Fails with: Expected exactly 1 POST request to "/api/save", found 2.
    Given I am on "/network.html"
      And the URL "**/api/save" returns status 200 with body "{}"
      And I start recording network requests
     When I double-click on "#save-note-unguarded"
     Then exactly 1 POST request to "/api/save" should have been made

  Scenario: Counting requests that are not recorded
    Fails with: Cannot count the POST requests to "/api/save": the requests are not being recorded.
    Given I am on "/network.html"
     When I double-click on "#save-note-unguarded"
     Then exactly 2 POST requests to "/api/save" should have been made
