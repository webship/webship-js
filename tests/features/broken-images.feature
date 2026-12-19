Feature: Broken images
  As a tester,
  I want to check that every image of a page loaded,
  so that a missing file or a wrong path is caught before a visitor sees it.

  Scenario: A page whose images all load has no broken images
    Given I am on "/images.html"
    Then there should be no broken images
    And there should be no broken images in "#gallery"
    And there should be no broken images in "#gallery img"

  Scenario: An image still on its way is waited for
    Given the URL "**/blue-square.png?size=large" is delayed by 1500 ms
    When I go to "/images.html"
    Then there should be no broken images in "#gallery"

  @js-off
  Scenario: A broken image in one part of the page leaves the other parts clean
    Given I am on "/images.html"
    When I press "Show the news"
    Then there should be no broken images in "#gallery"
    And "#news-list img" should be attached

  Scenario: A lazy image the browser has not loaded yet is left out
    Given I am on "/images.html"
    Then there should be no broken images in "#footer-images"
