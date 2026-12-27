Feature: Press and click the element a person sees
  As a tester
  I want to press a button and click a link by the name a person reads
  So that a hidden copy, an icon button, a menu item or a card link is not missed

  Scenario: Press an icon button named only by its aria-label
    Given I am on "/press-click-visible.html"
    When I press "Menu"
    Then I should see "The menu is open."

  Scenario: Press the form's button, not a header link of the same name
    Given I am on "/press-click-visible.html"
    When I press "Register"
    Then I should see "The registration form was sent."

  Scenario: Press the visible button when a closed menu holds a link of the same name first
    Given I am on "/press-click-visible.html"
    When I press "Create"
    Then I should see "Created."

  Scenario: Press a button that keeps hidden text inside it
    Given I am on "/press-click-visible.html"
    When I press "Create the network"
    Then I should see "The network was created."

  Scenario: Press the visible element by its attribute when a hidden one comes first
    Given I am on "/press-click-visible.html"
    When I press "save-button" by "class" attribute
    Then I should see "Saved by attribute."

  Scenario: Click the visible link when a hidden menu repeats it first
    Given I am on "/press-click-visible.html"
    When I click "Products"
    Then the url should match "#mobile-products$"

  Scenario: Click a menu item by its text
    Given I am on "/press-click-visible.html"
    When I click "Archive"
    Then I should see "Archived."

  Scenario: Press a menu item by its text
    Given I am on "/press-click-visible.html"
    When I press "Duplicate"
    Then I should see "Duplicated."

  Scenario: Click a tab by its text
    Given I am on "/press-click-visible.html"
    When I click "Billing"
    Then I should see "The Billing tab is open."

  Scenario: Click a card link by the title inside it
    Given I am on "/press-click-visible.html"
    When I click "Laptop Pro"
    Then the url should match "#card-laptop-pro$"

  Scenario: Click the icon button by its aria-label
    Given I am on "/press-click-visible.html"
    When I click "Menu"
    Then I should see "The menu is open."
