Feature: Waits a step pack writes with the helpers of webship-js
  As the author of a step pack
  I want one configured wait length for my steps
  So that no step of my pack carries a literal timeout

  Scenario: A pack step waits for the configured step length
    Given I am on "/helpers-wait.html"
    When I press "Ask for the report"
    Then the report should be ready

  Scenario: A pack step compares an amount as a number once the page has recalculated it
    Given I am on "/helpers-wait.html"
    When I press "Recalculate"
    Then the total should be 1234.5

  Scenario: The form refuses a message sent at once
    Given I am on "/helpers-wait.html"
    When I press "Send"
    Then I should see "Too fast"

  Scenario: A pack step waits out the time limit the app requires
    Given I am on "/helpers-wait.html"
    When I wait out the form time limit
    And I press "Send"
    Then I should see "Message sent"
