Feature: Typing a step pack does with the helpers of webship-js
  As the author of a step pack
  I want to type into a box the way a person types and pick from a list
  So that my steps never set a value in the page or pick the first suggestion blindly

  Scenario: A box drawn again when it takes the focus keeps what is typed
    Given I am on "/helpers-typing.html"
    When I type "Groceries" into the account "Name"
    And I type "1234.5" into the account "Balance"
    And I press "Add account"
    Then I should see "Account Groceries added with 1,234.50"

  Scenario: An autocomplete shows its options once its search has answered
    Given I am on "/helpers-typing.html"
    When I choose the category "Fondue" by typing "Fo"
    Then I should see "Category: Fondue"

  Scenario: A list opened by a button is picked from without typing
    Given I am on "/helpers-typing.html"
    When I choose the payee "Landlord"
    Then I should see "Payee: Landlord"
