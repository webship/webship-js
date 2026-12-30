Feature: Fill a field inside one form
  As a tester,
  I want to name the form a field is in,
  so that a page with two forms that use the same labels fills the right one.

  Scenario: Two forms with the same labels, each named by its heading or legend
    Given I am on "/two-forms.html"
     When I fill in "Email address" with "sam@example.com" in the "Log In" form
      And I fill in "Email address" with "jane@example.com" in the "Register" form
      And I fill in "Password" with "s3cret-pass" in the "Register" form
     Then "#login-email" should have value "sam@example.com"
      And "#register-email" should have value "jane@example.com"
      And "#register-password" should have value "s3cret-pass"
      And "#login-password" should have value ""

  Scenario: Forms named by their accessible name, their button and the heading before them
    Given I am on "/two-forms.html"
     When I fill in "Email address" with "news@example.com" in the "Newsletter" form
      And I fill in "Email address" with "new@example.com" in the "Create my account" form
      And I fill in "Search" with "bread" in the "Search the shop" form
     Then "#newsletter-email" should have value "news@example.com"
      And "#register-email" should have value "new@example.com"
      And "#search-q" should have value "bread"
