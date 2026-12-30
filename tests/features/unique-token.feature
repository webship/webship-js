Feature: The unique value of a scenario

  [unique] in a step argument is replaced by one value per scenario: the
  same in every step of the scenario, another one in the next scenario, in
  another worker of a --parallel run and in a retry.

  Scenario: The same value in every step of a scenario
    Given I am on "/fill-unreachable.html"
     When I fill in "Your name" with "tester-[unique]"
     Then "#visible-name" should have value "tester-[unique]"
     When I fill in "Your name" with:
       """
       tester-[unique]
       """
     Then "#visible-name" should have value "tester-[unique]"

  Scenario: A dated and unique value side by side
    Given I am on "/fill-unreachable.html"
     When I fill in "Your name" with "[relative:now#YYYY]-[unique]"
     Then "#visible-name" should have value "[relative:now#YYYY]-[unique]"
