Feature: The AJAX wait ends with the requests, not with a message that closes itself
  As a tester,
  I want "I wait for AJAX to finish" to end once the requests are done,
  so that a message the save shows, and that closes itself, is still there to check.

  Scenario: A message that counts down and closes itself after the save
    Given I am on "/ajax-toast.html"
     When I press "Save"
      And I wait for AJAX to finish
     Then I should see "Product created"

  Scenario: A request a short timer starts after the press is waited for
    Given the URL "**/ajax-toast.html?stock=1" is delayed by 2000 ms
      And I am on "/ajax-toast.html"
     When I press "Load the stock"
      And I wait for AJAX to finish
     Then I should see "12 loaves in stock"
