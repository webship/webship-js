# Webship JS

[![Github Actions](https://github.com/webship/webship-js/actions/workflows/github-actions.yml/badge.svg?branch=2.0.x)](https://github.com/webship/webship-js/actions)
[![Gitlab CI](https://gitlab.com/webship/webship-js/badges/2.0.x/pipeline.svg?job=karma&key_text=Gitlab+CI&key_width=60)](https://gitlab.com/webship/webship-js/-/pipelines)
[![CircleCI](https://circleci.com/gh/webship/webship-js/tree/2.0.x.svg?style=svg)](https://circleci.com/gh/webship/webship-js/tree/2.0.x)
[![Bitbucket Pipelines](https://img.shields.io/bitbucket/pipelines/webshipco/webship-js/2.0.x)](https://bitbucket.org/webshipco/webship-js/pipelines)


Webship-js is an Automated Functional Acceptance Testing tool. Helps to ease and speed the work with the End-to-end testing features in web apps or projects. Utilizing [Playwright](https://playwright.dev) and [Cucumber-js](https://github.com/cucumber/cucumber-js). Having custom and advanced general step definitions.

### Webship-js Documentations
All you need to know is at [webship-js Docs](https://webship.co/docs/webship-js/2.0.x).


## Install webship-js using npm

```
npm install webship-js
```

The install script of the package scaffolds the test project. When npm skips it (npm warns that webship-js has "install scripts not yet covered by allowScripts", or `--ignore-scripts` is set), scaffold it with:

```
npx init-webship-js
```

`npm install-scripts approve webship-js` lets the install script run on the next installs.

## Automated Functional Acceptance Testing

The install scaffolds the test project (`cucumber.js`, `playwright.config.ts`, `tests/`) with a starter feature that opens the home page of your site:

```
LAUNCH_URL=https://your-site.example npm test
```

Without `LAUNCH_URL` the suite opens `http://localhost:8080`.

## Reports

Each run writes the HTML report to `tests/reports/cucumber_report.html`. `npm run generate-reports` builds it again from `tests/reports/cucumber_report.json`, and makes only the HTML report.

The PDF report needs `--format all` (HTML and PDF) or `--format pdf`. From npm, the flag goes after `--`:

```
npm run generate-reports -- --format all
```

The PDF is written next to the HTML report, as `tests/reports/cucumber_report.pdf`. For its paper size, orientation and margins, see [Export to PDF](docs/11-debugging.md#export-to-pdf).

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.
