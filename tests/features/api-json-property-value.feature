Feature: A JSON property that has a value, not only a key
  As a tester
  I want to check that a property of a JSON response holds a value
  So that an API that answers every field with null is not taken for one that kept them

  Background:
    Given the API base URL is "/"
    When I send a GET request to "/api-empty-values.json"

  Scenario: Properties with a value
    Then the JSON property "title" should have a value
    And the JSON property "id" should have a value
    And the JSON property "author.name" should have a value
    And the JSON property "/author/name" should have a value

  Scenario: false and 0 are values
    Then the JSON property "published" should have a value
    And the JSON property "views" should have a value

  Scenario: null, an empty text, an empty list and an empty object are no value
    Then the JSON property "description" should not have a value
    And the JSON property "summary" should not have a value
    And the JSON property "tags" should not have a value
    And the JSON property "meta" should not have a value
    And the JSON property "author.bio" should not have a value

  Scenario: A missing property has no value
    Then the JSON property "deletedAt" should not have a value
    And the JSON property "author.email" should not have a value

  Scenario: The key step still passes on a property that is null
    Then the JSON response should have property "description"
