Feature: Pressing a key a number of times
  As a tester,
  I want to press a key several times in a row,
  so that I can walk a form, a list or a menu with the keyboard the way a person does.

  Scenario: Tab walks the form in its order, Shift+Tab walks back
    Given I am on "/keyboard-walk.html"
    When I focus on the element "#name"
    And I press the key "Tab" 2 times
    Then the focused element should match "#city"
    When we press the key "tab" 2 times
    Then the focused element should match "#save"
    When I press the keys "Shift+Tab" 3 times
    Then the focused element should match "#street"
    When I press the key "Tab" 1 time
    Then the focused element should match "#city"

  Scenario: The keyboard walk reaches the button and submits the form
    Given I am on "/keyboard-walk.html"
    When I focus on the element "#name"
    And I press the key "Tab" 4 times
    And I press the key "Enter"
    Then I should see "Address saved"

  Scenario: Each press goes to the element named
    Given I am on "/keyboard-walk.html"
    When I press the key "End" on the element "#code"
    And I press the key "Backspace" 3 times on the element "#code"
    Then "#code" should have value "12"
    When I press the key "ArrowDown" 2 times on the element "#menu"
    Then "#size" should have text "Size: Large"
    When I press the key "down" 5 times on the element "#menu"
    Then "#size" should have text "Size: Extra large"
    When I press the keys "ArrowUp" 1 time on the element "#menu"
    Then "#size" should have text "Size: Large"
