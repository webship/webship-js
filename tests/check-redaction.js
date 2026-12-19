#!/usr/bin/env node
'use strict';

// Checks that the secrets of a page do not reach the output or the reports
// of a run (#707): a console error with a secret query parameter, an
// Authorization value in a message, a parameter the project names, and a
// secret path segment the project names, which a failure prints in its
// "Page:" line.
//
// The check serves its own pages on a free local port, so no other server is
// needed.
//
// Usage: node tests/check-redaction.js   (npm run test:redaction)

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webship-js-redaction-'));
const steps = path.join(tmp, 'project.steps.js');
const cucumber = path.join(ROOT, 'node_modules', '@cucumber', 'cucumber');

const SECRETS = ['s3cr3t-api-key-0001', 's3cr3t-bearer-0002', 's3cr3t-own-0003', 's3cr3t-reset-0004'];
const page = (script) => `<!doctype html><html lang="en"><head><title>App</title></head><body><main><h1>App</h1></main><script>${script}</script></body></html>`;
const PAGES = {
  '/socket-page': page(`console.error("WebSocket connection to 'ws://127.0.0.1/socket?ApiKey=${SECRETS[0]}&deviceId=1' failed");`
    + `console.error("Request refused: Authorization: Bearer ${SECRETS[1]}");`
    + `console.error("Media at /media?X-Own-Token=${SECRETS[2]}&size=2 failed");`),
  // The reset link a mail would send: the test opens the page that sends the
  // browser there, so the secret is only in the address of the page.
  '/forgot': page(`location.replace('/passwords/${SECRETS[3]}/edit');`),
  [`/passwords/${SECRETS[3]}/edit`]: page(''),
};

fs.writeFileSync(steps, [
  `const { Given } = require(${JSON.stringify(cucumber)});`,
  "Given('the page has settled', async function () { await this.page.waitForTimeout(400); });",
  '',
].join('\n'));

const feature = [
  'Feature: Secrets stay out of the reports',
  '',
  '  Scenario: Console errors that carry secrets',
  '    Given I am on "/socket-page"',
  '    And the page has settled',
  '',
  '  Scenario: A failure on a page whose address holds a secret',
  '    Given I am on "/forgot"',
  '    And the page has settled',
  '    Then I should see "A text that is not on the page"',
  '',
];

const server = http.createServer((req, res) => {
  const body = PAGES[req.url.split('?')[0]];
  if (body) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(body); return; }
  if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

function run(base) {
  const report = path.join(tmp, 'report.json');
  const config = path.join(tmp, 'redaction.cucumber.js');
  const featureFile = path.join(tmp, 'redaction.feature');
  fs.writeFileSync(featureFile, feature.join('\n'));
  const defaults = require(path.join(ROOT, 'cucumber.js')).default;
  const world = JSON.parse(JSON.stringify(defaults.worldParameters));
  world.launchUrl = base;
  world.javascript = Object.assign({}, world.javascript, { redact: ['X-Own-Token', { path: '/passwords/([^/]+)/edit' }] });
  fs.writeFileSync(config, 'module.exports = { default: ' + JSON.stringify({
    requireModule: defaults.requireModule,
    require: defaults.require.concat([steps]),
    paths: [featureFile],
    format: [`json:${report}`],
    worldParameters: world,
  }) + ' };');
  const env = Object.assign({ SLOW_MO: '0' }, process.env, {
    LAUNCH_URL: base,
    WEBSHIP_REPORT_DISABLE: '1',
    WEBSHIP_VIDEO: 'off',
    WEBSHIP_SCREENSHOT_ON_FAILED: 'false',
    WEBSHIP_JS_ERROR_MODE: 'fail',
    WEBSHIP_JS_ERROR_LEVELS: 'error',
  });
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(cucumber, 'bin', 'cucumber.js'), '--config', path.relative(ROOT, config)], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 180000);
    child.on('exit', () => { clearTimeout(timer); resolve({ report, output }); });
  });
}

server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const { report, output } = await run(base);
  server.close();
  const problems = [];
  const json = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '';
  if (!json.trim()) problems.push(`the run wrote no report.\n${output.slice(-1500)}`);
  for (const secret of SECRETS) {
    if (output.includes(secret)) problems.push(`the output carries the secret "${secret}"`);
    if (json.includes(secret)) problems.push(`the JSON report carries the secret "${secret}"`);
  }
  // The entries are still reported, with their secrets hidden.
  const text = output.replace(/\u001b\[[0-9;]*m/g, '');
  for (const kept of ['ApiKey=…&deviceId=1', 'Authorization: Bearer …', 'X-Own-Token=…&size=2', '/passwords/…/edit']) {
    if (!text.includes(kept)) problems.push(`the output does not show "${kept}"`);
  }
  if (process.env.KEEP) console.log(output); else fs.rmSync(tmp, { recursive: true, force: true });
  if (problems.length) {
    console.error('Secrets in the output and the reports:\n  - ' + problems.join('\n  - '));
    process.exit(1);
  }
  console.log('The secrets of the console errors, of the Authorization value and of the named path segment are hidden in the output and the JSON report; the entries are still reported.');
});
