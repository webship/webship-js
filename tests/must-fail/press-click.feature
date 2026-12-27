Feature: Press and click fail with what was looked for

  Scenario: Press a link that only a closed menu holds
    Fails with: Could not press "Delete": the page has an element with that name, but none is visible.
    Given I am on "/press-click-visible.html"
    When I press "Delete"

  Scenario: Click a name nothing on the page carries
    Fails with: Could not click "Checkout": no link, button, menu item, tab or option with that name is on the page.
    Given I am on "/press-click-visible.html"
    When I click "Checkout"

  Scenario: Press by an attribute nothing on the page carries
    Fails with: Could not press "no-such-button": no element with that attribute is on the page.
    Given I am on "/press-click-visible.html"
    When I press "no-such-button" by "class" attribute
