Feature: Clicks a step pack writes with the helpers of webship-js
  As the author of a step pack
  I want a friendly click and a way to close an optional notice
  So that my steps never click in the page or wait on a notice that may not come

  Scenario: A notice that shows a moment after the page loads is closed before the click
    Given I am on "/helpers-click.html"
    When I close the welcome notice if it shows
    And I save the draft from the toolbar
    Then I should see "Draft saved"

  Scenario: A visit with no notice goes on at once
    Given I am on "/helpers-click.html?welcome=off"
    When I close the welcome notice if it shows
    And I save the draft from the toolbar
    Then I should see "Draft saved"

  Scenario: A button that shows on hover is reached by hovering its row
    Given I am on "/helpers-click.html?welcome=off"
    When I delete the item "Beta"
    Then I should not see "Beta"
    And I should see "Alpha"
