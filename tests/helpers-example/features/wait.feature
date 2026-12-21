Feature: Waits a step pack writes with the helpers of webship-js
  As the author of a step pack
  I want one configured wait length for my steps
  So that no step of my pack carries a literal timeout

  Scenario: A pack step waits for the configured step length
    Given I am on "/helpers-wait.html"
    When I press "Ask for the report"
    Then the report should be ready
