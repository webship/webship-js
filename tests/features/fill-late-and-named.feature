Feature: Fill a field drawn late, and the visible one of fields that share a name
  As a tester,
  I want "I fill in" to wait for a field that is drawn a moment later and to
  pass over a hidden copy of a field name,
  so that the step fills the field a person sees.

  Scenario: A field drawn a moment after a press is filled
    Given I am on "/fill-late-and-named.html"
     When I press "Open the form"
      And I fill in "First name" with "Jane"
     Then "#first-name" should have value "Jane"

  Scenario: Of the fields named q, the visible one is filled
    Given I am on "/fill-late-and-named.html"
     When I fill in "q" with "router"
     Then "#page-q" should have value "router"
      And "#flyout-q" should have value ""
