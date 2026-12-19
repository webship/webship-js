Feature: Media emulation
  As a tester,
  I want to emulate what the system of a visitor asks for, and the print media,
  so that I can check that the page follows a dark colour scheme, reduced motion,
  more contrast, forced colours and print.

  Scenario: The first paint follows an emulated dark colour scheme
    Given I emulate "prefers-color-scheme: dark"
    When I am on "/media.html"
    Then "html" should have attribute "data-theme" with value "dark"
    And "#colour-scheme" should have text "Dark colour scheme"

  Scenario: An open page follows each media feature as it changes
    Given I am on "/media.html"
    Then "html" should have attribute "data-theme" with value "light"
    And "#motion" should have text "Full motion"
    And "#contrast" should have text "Usual contrast"
    And "#forced-colours" should have text "Own colours"
    When I emulate "prefers-reduced-motion: reduce"
    Then "html" should have attribute "data-motion" with value "reduced"
    When I emulate "prefers-contrast: more"
    Then "body" should have class "contrast-more" within 1 second
    When we emulate "forced-colors: active"
    Then "#forced-colours" should have text "Forced colours"
    When I emulate "(prefers-color-scheme: dark)"
    Then "#colour-scheme" should have text "Dark colour scheme"
    And "#motion" should have text "Reduced motion"
    And "#contrast" should have text "More contrast"

  Scenario: The print media hides what is not printed
    Given I am on "/media.html"
    Then "nav" should be visible
    When I emulate "print"
    Then "nav" should be hidden
    And ".no-print" should be hidden
    And "h1" should be visible
    And "#media-type" should have text "Print media"
    When I emulate "screen"
    Then "nav" should be visible

  Scenario: Stopping the emulation gives the browser's own settings back
    Given I emulate "prefers-color-scheme: dark"
    And I emulate "print"
    And I am on "/media.html"
    Then "nav" should be hidden
    When I stop emulating media
    Then "nav" should be visible
    And "html" should have attribute "data-theme" with value "light"
    And "#media-type" should have text "Screen media"
