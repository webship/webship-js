@must-fail
Feature: API response code checks that must fail, and what they say
  Every scenario expects a response code the example site does not answer.
  tests/check-must-fail.js runs them and checks that each one fails at its
  last step with the message its description announces, the request it was
  sent with and a hint.

  Background:
    Given the API base URL is "/"

  Scenario: A response that answered 200 where 404 was expected
    Fails with: Expected status code 404, but got 200.
    When I send a GET request to "/example-api.json"
    Then the API response code should be 404

  Scenario: A path nothing answers at
    Fails with: nothing answers at that path
    When I send a GET request to "/no-such-endpoint.json"
    Then the API response code should be 200
