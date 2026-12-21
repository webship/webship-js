#!/usr/bin/env node
'use strict';

// Checks this webship-js beside every step pack published on npm
// (@webship-js/*-steps), without a browser:
//
//   1. each pack alone: every JSDoc "* Example #n:" line of its step definitions and
//      every step of the features it ships resolve to exactly one definition
//      among this webship-js and the pack (drupal-cms-steps together with the
//      drupal-core-steps it loads), so a new built-in step never takes a
//      pack's phrase;
//   2. each pack beside @webship-js/diffy-steps, which a project of any
//      platform may add: no step of the two becomes ambiguous.
//
// Packs for two different systems (a store and a CMS, a CMS and Jira) share
// phrases on purpose and are loaded in two profiles of one project, one per
// site (docs/13-faq.md, "Can I load several step packs in one project?"): the
// check prints how many steps such a pair would share, for information.
//
// The packs come from the npm registry (`npm pack`, latest); everything else
// is this checkout and its node_modules, linked, as in check-scaffold.js.
//
// One dry run per pack: each loads the step definitions of webship-js and of
// every pack, and runs the examples and features of its own pack only, so
// what any step matches is read exactly as in one run of them all. A small
// formatter of its own (compact-steps.js) prints, for each step, only the
// definitions it matched; nothing else of a run is kept. With every pack in
// one run, Cucumber's output for the phrases packs share passed 2 GB at 109
// packs and its write failed (#784). Runs go side by side, WEBSHIP_PACKS_JOBS
// at a time (default: up to 4, fewer on a machine with little free memory),
// each with a heap of at most WEBSHIP_PACKS_HEAP_MB (default 2048).
//
// Usage: node tests/check-packs.js   (npm run test:packs)

const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const INIT = path.join(ROOT, 'bin', 'init-webship.js');
const CUCUMBER = path.join(ROOT, 'node_modules', '@cucumber', 'cucumber', 'bin', 'cucumber.js');
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const PACKS = [
  'activepieces', 'adminlte', 'adonisjs', 'angular', 'aspnet-core', 'astro', 'backdrop-cms', 'bbpress', 'bootstrap', 'buddypress', 'bugzilla', 'bulma', 'cakephp', 'codeigniter', 'contao', 'craft-cms', 'daisyui', 'diffy', 'discourse', 'django', 'django-cms', 'dokuwiki', 'docusaurus',
  'drupal-cms', 'drupal-core', 'espocrm', 'express', 'fastapi', 'filament', 'flask', 'flutter', 'freescout', 'gatsby', 'ghost', 'gitea', 'grafana', 'headless-ui', 'home-assistant', 'hubspot-cms', 'hugo', 'huginn', 'immich', 'jekyll', 'jellyfin', 'jira', 'joomla', 'kanboard', 'keycloak', 'laravel', 'laravel-go', 'leantime', 'learnpress', 'magento', 'mantisbt', 'material-ui', 'matomo', 'mautic', 'mediawiki', 'meilisearch', 'metabase', 'moodle',
  'nestjs', 'nextcloud', 'nextjs', 'odoo', 'opencart', 'openproject', 'osticket', 'paperless-ngx', 'payload', 'penpot', 'phoenix', 'phorge', 'phpbb', 'plane', 'prestashop', 'rails', 'react-router', 'redmine', 'request-tracker', 'roundcube', 'shopify', 'shopware', 'spring-boot', 'squarespace', 'statamic', 'strapi', 'suitecrm', 'superset', 'svelte', 'symfony', 'taiga', 'typo3', 'uikit', 'umami', 'uptime-kuma', 'vaultwarden', 'vikunja', 'vue', 'wagtail', 'webflow', 'wekan', 'woocommerce',
  'wordpress', 'appsmith', 'budibase', 'laravel-rust', 'tooljet', 'umbraco',
];
// A pack whose glob loads another pack's steps too, or that is always loaded beside another (AdminLTE's pack covers only
// what AdminLTE adds to Bootstrap, and its features drive the Bootstrap components with the Bootstrap pack's steps).
const BRINGS = { adminlte: ['bootstrap'], bbpress: ['wordpress'], buddypress: ['wordpress'], 'drupal-cms': ['drupal-core'], filament: ['laravel'], 'laravel-go': ['laravel'], 'laravel-rust': ['laravel'], learnpress: ['wordpress'], woocommerce: ['wordpress'] };
// Packs that register their shared phrases once, through a common registry (web-analytics-shared.js, the app-up step
// of the framework's Go and Rust editions): the phrase is defined in whichever of them loads first, and it is that
// pack's definition for every member.
const FAMILIES = [['laravel-go', 'laravel-rust'], ['matomo', 'umami']];
const familyOf = (p) => (FAMILIES.find((f) => f.includes(p)) || [p]);
const COMPANION = 'diffy';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webship-js-packs-'));
const problems = [];

function run(cmd, args, options) {
  const r = spawnSync(cmd, args, Object.assign({ encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }, options));
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.stderr || r.stdout}`);
  return r;
}

// The project: the scaffold, this checkout as webship-js and its dependencies, linked.
function makeProject() {
  run(process.execPath, [INIT, '--cwd', tmp, '--skip-browsers']);
  const modules = path.join(tmp, 'node_modules');
  fs.mkdirSync(path.join(modules, '@webship-js'), { recursive: true });
  for (const entry of fs.readdirSync(path.join(ROOT, 'node_modules'))) {
    if (entry === '@webship-js' || entry === 'webship-js') continue;
    fs.symlinkSync(path.join(ROOT, 'node_modules', entry), path.join(modules, entry));
  }
  fs.symlinkSync(ROOT, path.join(modules, 'webship-js'));
}

// Every pack, as npm serves it today.
function fetchPacks() {
  const tarballs = path.join(tmp, 'tarballs');
  fs.mkdirSync(tarballs);
  const args = ['pack', '--silent', '--pack-destination', tarballs, ...PACKS.map((p) => `@webship-js/${p}-steps@latest`)];
  let out;
  try {
    out = run(NPM, args, { cwd: tmp }).stdout;
  } catch (e) {
    // One more try: a moment's error of the registry is not a finding.
    out = run(NPM, args, { cwd: tmp }).stdout;
  }
  const files = out.split('\n').map((l) => l.trim()).filter((l) => l.endsWith('.tgz'));
  const versions = {};
  for (const p of PACKS) {
    const file = files.find((f) => f.startsWith(`webship-js-${p}-steps-`));
    if (!file) throw new Error(`npm pack gave no tarball for @webship-js/${p}-steps`);
    const into = path.join(tmp, 'unpack', p);
    fs.mkdirSync(into, { recursive: true });
    run('tar', ['-xzf', path.join(tarballs, file), '-C', into]);
    fs.renameSync(path.join(into, 'package'), path.join(tmp, 'node_modules', '@webship-js', `${p}-steps`));
    versions[p] = file.slice(`webship-js-${p}-steps-`.length, -'.tgz'.length);
  }
  return versions;
}

function walk(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, ext) : (e.name.endsWith(ext) ? [p] : []);
  });
}

// One scenario per "Example #n:" line, and the features the pack ships.
function writeCorpus(pack) {
  const dir = path.join(tmp, 'node_modules', '@webship-js', `${pack}-steps`);
  const out = path.join(tmp, 'corpus', pack);
  fs.mkdirSync(out, { recursive: true });
  const lines = ['Feature: The examples of the step definitions', ''];
  let n = 0;
  for (const file of walk(path.join(dir, 'tests', 'step-definitions'), '.js')) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      // A JSDoc line only: code such as a hint string (`Example: When I …`) is not an example.
      const m = line.match(/^\s*\*\s*Example\s*#?\s*\d*\s*:\s*(.*)$/);
      if (!m) continue;
      const text = m[1].trim().replace(/^(Given|When|Then|And|But|\*)\s+/, '');
      if (!text) continue;
      n += 1;
      lines.push(`  Scenario: ${path.relative(dir, file)} example ${n}`, `    Given ${text}`, '');
    }
  }
  fs.writeFileSync(path.join(out, 'examples.feature'), lines.join('\n'));
  let shipped = 0;
  for (const feature of walk(path.join(dir, 'tests', 'features'), '.feature')) {
    const to = path.join(out, 'features', path.relative(path.join(dir, 'tests', 'features'), feature));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(feature, to);
    shipped += 1;
  }
  return { examples: n, shipped };
}

// The formatter of the dry runs: a line for each step definition, then a line
// for each step of the corpus with the definitions it matched, and nothing
// else (no progress, no ambiguity tables, no messages kept).
const FORMATTER = `'use strict';
const { Formatter } = require('@cucumber/cucumber');
module.exports = class CompactSteps extends Formatter {
  constructor(options) {
    super(options);
    const defs = new Map();
    const pickles = new Map();
    options.eventBroadcaster.on('envelope', (e) => {
      if (e.stepDefinition) {
        const ref = e.stepDefinition.sourceReference;
        defs.set(e.stepDefinition.id, defs.size);
        this.log(JSON.stringify({ def: defs.size - 1, uri: ref.uri, line: (ref.location || {}).line }) + '\\n');
      } else if (e.pickle) {
        pickles.set(e.pickle.id, e.pickle);
      } else if (e.testCase) {
        const pickle = pickles.get(e.testCase.pickleId);
        pickles.delete(e.testCase.pickleId);
        const texts = new Map(pickle.steps.map((s) => [s.id, s.text]));
        for (const ts of e.testCase.testSteps) {
          if (!ts.pickleStepId) continue;
          this.log(JSON.stringify({ uri: pickle.uri, text: texts.get(ts.pickleStepId), defs: ts.stepDefinitionIds.map((id) => defs.get(id)) }) + '\\n');
        }
      }
    });
  }
};
module.exports.documentation = 'The steps of a dry run and the definitions each matched, for check-packs.js.';
`;

const packOf = (uri) => { const m = uri.match(/@webship-js\/([a-z0-9-]+)-steps\//); return m ? m[1] : 'webship-js'; };
// Every definition once, whichever run met it: { pack, at }, by file and line.
const definitions = new Map();
function definition(uri, line) {
  const file = uri.includes('node_modules/') ? uri.replace(/^.*node_modules\//, '') : `webship-js/${path.relative(ROOT, path.resolve(tmp, uri))}`;
  const at = `${file}:${line}`;
  if (!definitions.has(at)) definitions.set(at, { pack: packOf(uri), at });
  return definitions.get(at);
}

function writeConfig() {
  fs.writeFileSync(path.join(tmp, 'compact-steps.js'), FORMATTER);
  const requires = ['node_modules/webship-js/tests/step-definitions/**/*.js']
    .concat(PACKS.map((p) => `node_modules/@webship-js/${p}-steps/tests/step-definitions/**/*.js`));
  fs.writeFileSync(path.join(tmp, 'cucumber.packs.js'), `module.exports = { default: ${JSON.stringify({
    requireModule: ['tsx/cjs'],
    require: requires,
    worldParameters: { launchUrl: 'http://localhost:8080' },
  }, null, 2)} };\n`);
}

const HEAP_MB = Number(process.env.WEBSHIP_PACKS_HEAP_MB) > 0 ? Number(process.env.WEBSHIP_PACKS_HEAP_MB) : 2048;

// The dry run of one pack's corpus, read line by line as it prints.
function dryRun(pack) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`--max-old-space-size=${HEAP_MB}`, CUCUMBER, '--config', 'cucumber.packs.js', '--dry-run',
      '--format', './compact-steps.js', `corpus/${pack}/**/*.feature`], {
      cwd: tmp,
      env: Object.assign({}, process.env, { WEBSHIP_REPORT_DISABLE: '1', FORCE_COLOR: '0' }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const local = [];
    const steps = [];
    let stderr = '';
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-8192); });
    readline.createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => {
      if (!line.startsWith('{')) return;
      const m = JSON.parse(line);
      if (m.def !== undefined) local[m.def] = definition(m.uri, m.line);
      else steps.push({ pack: m.uri.split(/[\\/]/)[1], text: m.text, uri: m.uri, defs: m.defs.map((i) => local[i]) });
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(steps);
      else reject(new Error(`The dry run of ${pack}-steps failed (exit ${code}):\n${stderr}`));
    });
  });
}

// Every pack's dry run, `jobs` at a time.
async function dryRuns() {
  const free = Math.floor(os.freemem() / ((HEAP_MB + 512) * 1024 * 1024));
  const jobs = Number(process.env.WEBSHIP_PACKS_JOBS) > 0 ? Number(process.env.WEBSHIP_PACKS_JOBS) : Math.max(1, Math.min(4, os.cpus().length, free));
  const queue = PACKS.slice();
  const steps = [];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      for (const s of await dryRun(p)) steps.push(s);
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  return { steps, jobs };
}

const loaded = (set) => new Set(['webship-js'].concat(...set.map((p) => familyOf(p).concat(BRINGS[p] || []))));
const among = (step, set) => { const l = loaded(set); return step.defs.filter((d) => l.has(d.pack)); };

// For information: the steps two packs for different systems share. A step of
// pack a counts for the pair a+b when it resolves alone and one more
// definition of what b loads (b, its family, the packs it brings) matches it.
function sharedPairs(steps) {
  const counts = new Map();
  for (const s of steps) {
    if (s.pack === COMPANION || among(s, [s.pack]).length !== 1) continue;
    const own = loaded([s.pack]);
    const others = new Set(s.defs.map((d) => d.pack).filter((p) => !own.has(p)));
    if (!others.size) continue;
    for (const b of PACKS) {
      if (b === s.pack) continue;
      if (![...loaded([b])].some((p) => others.has(p))) continue;
      const key = PACKS.indexOf(s.pack) < PACKS.indexOf(b) ? `${s.pack}+${b}` : `${b}+${s.pack}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const shared = [];
  for (let i = 0; i < PACKS.length; i += 1) {
    for (let j = i + 1; j < PACKS.length; j += 1) {
      const [a, b] = [PACKS[i], PACKS[j]];
      if (a === COMPANION || b === COMPANION || (BRINGS[a] || []).includes(b) || (BRINGS[b] || []).includes(a) || familyOf(a).includes(b)) continue;
      const n = counts.get(`${a}+${b}`);
      if (n) shared.push(`${a}+${b} ${n}`);
    }
  }
  return shared;
}

async function main() {
  const started = Date.now();
  makeProject();
  const versions = fetchPacks();
  const sizes = {};
  for (const p of PACKS) sizes[p] = writeCorpus(p);
  writeConfig();
  const { steps, jobs } = await dryRuns();

  // 1. Each pack alone.
  for (const p of PACKS) {
    for (const step of steps.filter((s) => s.pack === p)) {
      const d = among(step, [p]);
      if (d.length === 0) problems.push(`${p}-steps ${versions[p]}: undefined: "${step.text}" (${step.uri})`);
      if (d.length > 1) problems.push(`${p}-steps ${versions[p]}: ambiguous with webship-js: "${step.text}" (${d.map((x) => x.at).join(' | ')})`);
    }
  }
  // 2. Each pack beside the companion.
  for (const p of PACKS.filter((x) => x !== COMPANION)) {
    for (const step of steps.filter((s) => s.pack === p || s.pack === COMPANION)) {
      const alone = among(step, [step.pack]);
      const both = among(step, [p, COMPANION]);
      if (alone.length === 1 && both.length > 1) problems.push(`${p}-steps beside ${COMPANION}-steps: ambiguous: "${step.text}" (${both.map((x) => x.at).join(' | ')})`);
    }
  }
  const shared = sharedPairs(steps);
  const total = PACKS.reduce((n, p) => n + sizes[p].examples, 0);
  console.log(`${PACKS.length} packs (${PACKS.map((p) => `${p} ${versions[p]}`).join(', ')}): ${total} examples and ${steps.length - total} steps of shipped features, with this webship-js.`);
  console.log(`Pairs of packs for two systems that share phrases (one profile per system): ${shared.length}${shared.length ? ` (${shared.join(', ')})` : ''}.`);
  console.log(`${PACKS.length} dry runs, ${jobs} at a time, in ${Math.round((Date.now() - started) / 1000)} s.`);
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):`);
    for (const p of problems.slice(0, 200)) console.error('  ' + p);
    process.exitCode = 1;
  } else {
    console.log('Every pack resolves alone and beside the visual comparison pack: no undefined step, no ambiguous step.');
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
}).finally(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});
