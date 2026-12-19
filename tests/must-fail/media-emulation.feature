@must-fail
Feature: Media emulation steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one fails
  at its last step with the message its description announces, the address
  of the page and a hint.

  Scenario: Emulating a media feature value that does not exist
    Fails with: Cannot emulate "prefers-color-scheme: purple": it is not a media type or a media feature webship-js can emulate.
    Given I am on "/media.html"
     When I emulate "prefers-color-scheme: purple"
