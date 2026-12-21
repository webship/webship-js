Feature: Tables a step pack reads with the helpers of webship-js
  As the author of a step pack
  I want a table or a grid read as rows of named cells
  So that my steps check a row by its columns, not by its markup

  Scenario: A row of a table is waited for by its column headers
    Given I am on "/helpers-table.html"
    When I press "Ship order 1002"
    Then the orders table should have a row with:
      | Order | Customer    | Status  |
      | 1002  | Alan Turing | Shipped |

  Scenario: A grid is read by the test ids of its cells
    Given I am on "/helpers-table.html"
    Then the activity should list "Grocery store" on "2026-12-02"
