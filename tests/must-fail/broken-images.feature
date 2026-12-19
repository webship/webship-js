@must-fail
Feature: Broken image steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one fails
  at its last step with the message its description announces, the address
  of the page and a hint.

  Scenario: An image that is not on the server
    Fails with: Expected no broken images, found 1 of 4.
    Given I am on "/images.html"
     When I press "Show the news"
     Then there should be no broken images

  Scenario: The broken image of one part of the page
    Fails with: Expected no broken images in "#news", found 1 of 1.
    Given I am on "/images.html"
     When I press "Show the news"
     Then there should be no broken images in "#news"

  Scenario: Images in a part of the page that is not there
    Fails with: No element matches "#adverts", so its images cannot be checked.
    Given I am on "/images.html"
     Then there should be no broken images in "#adverts"

  Scenario: A lazy image is checked once the page is scrolled to it
    Fails with: Expected no broken images in "#footer-images", found 1 of 1.
    Given I am on "/images.html"
     When I scroll to the element "#footer-images"
     Then there should be no broken images in "#footer-images"
