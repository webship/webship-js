Feature: Role elements a person sees, named whole
  As a tester
  I want to check that a link, a button or a tab of a name is visible, or not
  So that a link whose name only holds that name, or a hidden copy, does not decide the check

  Scenario: A link is visible when a hidden copy of it comes first
    Given I am on "/role-visibility.html"
    Then the "Products" link should be visible

  Scenario: A button that shows a moment later is waited for
    Given I am on "/role-visibility.html"
    Then the "Load more" button should be visible

  Scenario: A tab is visible
    Given I am on "/role-visibility.html"
    Then the "Billing" tab should be visible

  Scenario: No "Next" link on the last page, though links hold the word
    Given I am on "/role-visibility.html"
    Then the "Next" link should not be visible

  Scenario: A hidden button is not visible
    Given I am on "/role-visibility.html"
    Then the "Delete" button should not be visible

  Scenario: A button that goes after a press is not visible
    Given I am on "/role-visibility.html"
    When I click on the element "button:text-is('Dismiss')"
    Then the "Dismiss" button should not be visible within 3 seconds
