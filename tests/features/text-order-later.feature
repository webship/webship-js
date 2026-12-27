Feature: A text order that shows a moment after an action
  As a tester
  I want the order steps to wait for the order
  So that a list reordered by an action is read once it shows its new order

  Scenario: The new order is waited for
    Given I am on "/text-order-later.html"
    Then the text "Contact" should appear after the text "About" in the "#menu" element
    When I click on the element "button:text-is('Move Contact up')"
    Then the text "About" should appear after the text "Contact" in the "#menu" element
    And the text "About" should appear after the text "Contact"
