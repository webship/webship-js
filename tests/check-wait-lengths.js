#!/usr/bin/env node
'use strict';

// Runs built-in steps under configured wait lengths and checks that each one
// waits for the length the configuration gives it, not a length of its own:
// with worldParameters.timeouts.lookup at 1 second, "I should see", a
// web-first matcher without "within N seconds" and a checkbox step give up
// after 1 second and say so; with WEBSHIP_WAIT_STEP at 14 seconds, "I wait
// for ... to appear" waits for an element that shows after 11 seconds, past
// the 10 seconds of the default; with worldParameters.minWaitTime.page (the
// settle of a navigation, a pacing value) at 1 ms, the navigation steps still
// open the page: they wait for it with the page length, not the pacing value;
// with worldParameters.timeouts.settle at 4 seconds, the settle after a press
// waits for a text the press shows 3 seconds later, past the 1.5 seconds of
// the default.
//
// The pages are data: URLs: no server is needed.
//
// Usage: node tests/check-wait-lengths.js   (npm run test:wait-lengths)

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webship-js-wait-lengths-'));
const report = path.join(tmp, 'wait-lengths.json');
const config = path.join(tmp, 'cucumber.js');
const steps = path.join(tmp, 'wait-lengths.steps.js');
const feature = path.join(tmp, 'wait-lengths.feature');

const QUIET = '<p>Quiet page</p>';
const SHOWS_ON_PRESS = '<button onclick="setTimeout(function () { document.body.insertAdjacentHTML(\'beforeend\', \'<p>Shown</p>\'); }, 3000)">Show</button>';
const SHOWS_LATE = '<p id="late" hidden>Late</p><script>setTimeout(function () { document.getElementById("late").hidden = false; }, 11000);</script>';

const cucumber = path.join(ROOT, 'node_modules', '@cucumber', 'cucumber');
fs.writeFileSync(steps, [
  `const { Given, Then } = require(${JSON.stringify(cucumber)});`,
  `Given('a quiet page', async function () { await this.page.goto('data:text/html,' + encodeURIComponent(${JSON.stringify(QUIET)})); });`,
  `Given('a page whose button shows a text 3 seconds after a press', async function () { await this.page.goto('data:text/html,' + encodeURIComponent(${JSON.stringify(SHOWS_ON_PRESS)})); });`,
  `Then('the text is already there', async function () { if (!(await this.page.evaluate(() => document.body.innerText.includes('Shown')))) throw new Error('The text is not there: the settle after the press did not wait for it.'); });`,
  `Given('a page whose element shows after 11 seconds', async function () { await this.page.goto('data:text/html,' + encodeURIComponent(${JSON.stringify(SHOWS_LATE)})); });`,
  '',
].join('\n'));

// name, steps, the status of the last step, its shortest and longest duration in seconds, a text of its failure
const scenarios = [
  ['A text assertion gives up after the lookup length', 'Given a quiet page\n    Then I should see "Never there"', 'failed', 0.8, 3.5, 'was not found on the page after 1 second'],
  ['A web-first matcher without a length gives up after the lookup length', 'Given a quiet page\n    Then "#never" should be visible', 'failed', 0.8, 3.5, 'Expected "#never" to be visible'],
  ['A checkbox step gives up after the lookup length', 'Given a quiet page\n    When I check the checkbox "Never there"', 'failed', 0.8, 3.5, 'was found after 1 second'],
  ['A navigation waits for the page with the page length, not the pacing value', 'When I go to the homepage\n    And I am on the homepage\n    And I am an anonymous user\n    Then I should see "Home page"', 'passed', 0, 3.5, null],
  ['The settle after a press waits for the settle length', 'Given a page whose button shows a text 3 seconds after a press\n    When I press "Show"\n    Then the text is already there', 'passed', 0, 1, null],
  ['A wait for an element waits for the step length', 'Given a page whose element shows after 11 seconds\n    When I wait for "#late" to appear', 'passed', 10.5, 14.5, null],
];
fs.writeFileSync(feature, ['Feature: Built-in steps wait for the configured lengths', ''].concat(
  scenarios.map(([name, body]) => `  Scenario: ${name}\n    ${body}\n`)
).join('\n'));

const base = require(path.join(ROOT, 'cucumber.js')).default;
const world = JSON.parse(JSON.stringify(base.worldParameters));
world.timeouts = Object.assign({}, world.timeouts, { lookup: 1000, settle: 4000 });
world.minWaitTime = Object.assign({}, world.minWaitTime, { page: 1 });
world.launchUrl = 'data:text/html,' + encodeURIComponent('<p>Home page</p>');
fs.writeFileSync(config, 'module.exports = { default: ' + JSON.stringify({
  requireModule: base.requireModule,
  require: base.require.concat([steps]),
  paths: [feature],
  format: [`json:${report}`],
  worldParameters: world,
}) + ' };');

const env = Object.assign({ SLOW_MO: '0' }, process.env, {
  WEBSHIP_REPORT_DISABLE: '1',
  WEBSHIP_VIDEO: 'off',
  WEBSHIP_JS_ERROR_MODE: 'off',
  WEBSHIP_WAIT_STEP: '14000',
});
delete env.WEBSHIP_WAIT_LOOKUP;
delete env.WEBSHIP_WAIT_SETTLE;
delete env.WEBSHIP_STEP_TIMEOUT;
spawnSync(process.execPath, [path.join(cucumber, 'bin', 'cucumber.js'), '--config', path.relative(ROOT, config)], {
  cwd: ROOT,
  stdio: ['ignore', 'ignore', 'inherit'],
  env,
});

const problems = [];
if (!fs.existsSync(report) || !fs.readFileSync(report, 'utf8').trim()) {
  problems.push('The run wrote no report: cucumber-js did not start.');
} else {
  const found = {};
  for (const f of JSON.parse(fs.readFileSync(report, 'utf8'))) {
    for (const scenario of f.elements || []) found[scenario.name] = scenario;
  }
  for (const [name, , status, shortest, longest, text] of scenarios) {
    const scenario = found[name];
    if (!scenario) { problems.push(`"${name}" did not run.`); continue; }
    const visible = (scenario.steps || []).filter((s) => !s.hidden);
    const last = visible[visible.length - 1];
    const result = (last && last.result) || {};
    const message = String(result.error_message || '');
    const took = (result.duration || 0) / 1e9;
    if (result.status !== status) {
      const earlier = visible.find((s) => s.result && s.result.status === 'failed');
      const why = message || String((earlier && earlier.result.error_message) || '');
      problems.push(`"${name}": the step ${result.status}, it must have ${status}${why ? `: ${why.split('\n')[0]}` : ''}.`);
      continue;
    }
    if (took < shortest || took > longest) problems.push(`"${name}": the step ended after ${took.toFixed(1)} s; it must end after ${shortest} to ${longest} s.`);
    if (text && !message.includes(text)) problems.push(`"${name}": the failure does not say "${text}": ${message.split('\n')[0]}`);
  }
}

fs.rmSync(tmp, { recursive: true, force: true });
if (problems.length) {
  console.error('Built-in steps under configured wait lengths:\n  - ' + problems.join('\n  - '));
  process.exit(1);
}
console.log('Built-in steps under configured wait lengths: each waited for the length the configuration gave it.');
