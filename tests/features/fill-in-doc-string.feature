Feature: Fill in a field with the text of a Doc String
  As a tester,
  I want to fill a field with the text of a Doc String,
  so that a scenario can give a textarea several lines, blank lines kept.

  Scenario: Fill a textarea by its label with a Doc String
    Given I am on "/fill-in-doc-string.html"
     Then I should see "1 line: [Old description]"
     When I fill in "Description" with:
       """
       line one

       line two
       """
     Then I should see "3 lines: [line one] [] [line two]"

  Scenario: Keep the indentation of the lines of a Doc String
    Given I am on "/fill-in-doc-string.html"
     When we fill in "Description" with:
       """
       Steps:
         1. Open the page
         2. Save
       """
     Then I should see "3 lines: [Steps:] [  1. Open the page] [  2. Save]"

  Scenario: Fill a one-line field by its label with a Doc String
    Given I am on "/fill-in-doc-string.html"
     When I fill in "Title" with:
       """
       New title
       """
     Then the "Title" field should contain "New title"

  Scenario: Fill a textarea by attribute with a Doc String
    Given I am on "/fill-in-doc-string.html"
     When I fill in "#message" with: by attr
       """
       Thank you for the quick reply.

       Best regards
       """
     Then I should see "3 lines: [Thank you for the quick reply.] [] [Best regards]"
     When we fill in "description" with: by its "name" attribute
       """
       First line
       Second line
       """
     Then I should see "2 lines: [First line] [Second line]"

  Scenario: Clear a field by its label when the step has no Doc String
    Given I am on "/fill-in-doc-string.html"
     When I fill in "Description" with:
      And I fill in "Title" with:
     Then the field "description" should be empty
      And the field "title" should be empty
      And I should see "Description lines: 0 lines"

  Scenario: Clear a field by attribute when the step has no Doc String
    Given I am on "/fill-in-doc-string.html"
     When I fill in "message-field" with: by its "class" attribute
     Then the field "message" should be empty
