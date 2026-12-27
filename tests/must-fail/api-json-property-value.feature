@must-fail
Feature: JSON property value checks that must fail, and what they say
  Every scenario asserts a value /api-empty-values.json does not have.
  tests/check-must-fail.js checks the message, the request and the hint.

  Background:
    Given the API base URL is "/"
    When I send a GET request to "/api-empty-values.json"

  Scenario: A property that is there with null
    Fails with: The JSON property "description" has no value: it is null.
    Then the JSON property "description" should have a value

  Scenario: A property that is an empty list
    Fails with: The JSON property "tags" has no value: it is [].
    Then the JSON property "tags" should have a value

  Scenario: A property that is missing
    Fails with: The JSON response has no "author.email": "author" has no "email".
    Then the JSON property "author.email" should have a value

  Scenario: A property with a value, asserted to have none
    Fails with: The JSON property "title" has a value, but it should not.
    Then the JSON property "title" should not have a value
