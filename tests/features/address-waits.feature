Feature: The address checks wait for a navigation in progress
  As a tester,
  I want the path, address and query checks to wait for the address to change,
  so that a check right after a click or a redirect reads the new address.

  Scenario: Every address check waits for a route change a moment after a press
    Given I am on "/address-late.html"
     When I press "Go to step two"
     Then the path should be "/checkout/step-2"

  Scenario: The address, the pattern and the query
    Given I am on "/address-late.html"
     When I press "Go to step two"
     Then I should be on "/checkout/step-2"
      And the url should match "step-2\?lang=en$"
      And current url should have the "lang" parameter
      And current url should have the "lang" parameter with the "en" value
      And the path should not be "/address-late.html"
      And current url should not have the "step" parameter
      And current url should not have the "lang" parameter with the "fr" value
      And I should not be on "/address-late.html"
      And the url should not match "address-late"
