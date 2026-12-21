Feature: Accounts a step pack reads with the helpers of webship-js
  As the author of a step pack
  I want the accounts of worldParameters.users by their handle
  So that my login step reads them the way every pack does

  Scenario: An account of worldParameters.users logs in by its handle
    Given I am on "/helpers-login.html"
    When I log in as "editor"
    Then I should see "Signed in as editor"

  Scenario: An account whose username is its handle
    Given I am on "/helpers-login.html"
    When I log in as "reviewer"
    Then I should see "Signed in as reviewer"
