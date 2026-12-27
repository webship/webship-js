# CI / CD setup

Webship-js ships ready-to-use config files for every major CI/CD provider. The pattern is the same everywhere: Node 24 (or the Node of the official Playwright image), install Playwright's chromium with its system deps, start the fixture server on port 8080, run `npm test`, and keep `tests/reports/`, `screenshots/` and `videos/` as artifacts of the run, passed or failed, wherever the provider keeps artifacts. No build step — `tsx` transpiles `.ts` step files on the fly.

The configs that run in the official Playwright image (Jenkins, Google Cloud Build, TeamCity, Drone, Bamboo, Codefresh) use the image of the Playwright version a fresh `npm install` brings, `mcr.microsoft.com/playwright:v1.65.1-noble` today, and still run `npx playwright install --with-deps chromium`: when a newer Playwright gets installed, its browser is downloaded, and moving the image tag to that version skips the download again.

Prices, free minutes, credits and plan names change without notice, so this page and the config comments do not quote them: each provider's own pricing page has the current ones.

## Supported providers

| Provider | File | Account needed | Badge |
| --- | --- | --- | --- |
| GitHub Actions | `.github/workflows/github-actions.yml` | GitHub | yes |
| GitLab CI | `.gitlab-ci.yml` | GitLab | yes |
| CircleCI | `.circleci/config.yml` | CircleCI | yes |
| Bitbucket Pipelines | `bitbucket-pipelines.yml` | Bitbucket | yes |
| Travis CI | `.travis.yml` | travis-ci.com | yes |
| Jenkins | `Jenkinsfile` | self-hosted | no |
| Azure Pipelines | `azure-pipelines.yml` | dev.azure.com | yes |
| AWS CodeBuild | `buildspec.yml` | aws.amazon.com | indirect (via CloudWatch) |
| Google Cloud Build | `cloudbuild.yaml` | console.cloud.google.com | indirect (via shields.io endpoint) |
| TeamCity | `.teamcity/settings.kts` (+ `pom.xml`) | jetbrains.com/teamcity | yes (shields.io endpoint) |
| Semaphore | `.semaphore/semaphore.yml` | semaphoreci.com | yes |
| Drone CI | `.drone.yml` | self-hosted | yes (shields.io endpoint) |
| Woodpecker CI | reuses `.drone.yml` | self-hosted | yes |
| Forgejo Actions | reuses `.github/workflows/*` | Forgejo/Codeberg | yes |
| Harness CI | `.harness/webship-js-pipeline.yml` | app.harness.io | yes |
| Bamboo Data Center | `bamboo-specs/bamboo.yml` | self-hosted (Atlassian) | yes |
| Codefresh | `codefresh.yml` | codefresh.io | yes |
| Octopus Deploy | (no test runner — CD only, see notes) | octopus.com | n/a |
| ~~Codeship~~ | retired — do not use | — | — |

Each provider's setup notes live in its own section below.

---

## GitHub Actions

**File**: `.github/workflows/github-actions.yml`.

GitHub's native CI/CD.

### Setup steps — open account + connect repo

1. **Sign up for GitHub** at <https://github.com/signup>. Free.
2. **Fork or push the repo**. Workflows under `.github/workflows/` are picked up automatically — no UI step needed.
3. **Enable Actions** if you forked: `repo → Settings → Actions → General → Allow all actions`. New repos have Actions enabled by default.
4. **Add secrets** (optional, only if a step needs them): `Settings → Secrets and variables → Actions → New repository secret`. None are required for the shipped workflow.

### Workflow contents

Runs on a push to `2.0.x`, on a pull request to `2.0.x` and by hand (`Actions → Github Actions → Run workflow`). The token is read-only (`permissions: contents: read`). A newer push to the same pull request cancels the run in progress. A run on `2.0.x` and a run started by hand have a concurrency group of their own: they are never queued behind another run and never cancelled.

Job `build` on `ubuntu-latest`, once on Node.js 24 and once on Node.js 26 (`strategy.matrix.node`, a failure in one does not cancel the other), 45-minute limit each:

1. `actions/checkout@v7` — pulls the repo.
2. `actions/setup-node@v7` — the job's Node.js (24 or 26), with the npm cache keyed on `package.json`.
3. `npm install`.
4. `npm run test:report` — generates an HTML report from a small JSON and checks it: no third-party icon, the project's own version, the place of execution.
5. `npx playwright install --with-deps chromium`.
6. `npm run test:dry-run` — no server: a dry run with the pretty formatter prints the steps, `? undefined` and the summary with no `- skipped` line for each hook or step; a real run still shows a skipped step.
7. `npm run test:api-launch-url` — no server: a relative API base URL follows `worldParameters.launchUrl`, and a scenario without a base URL fails plainly instead of reusing the previous one.
8. `npm run test:examples` — no browser: every step definition is documented with at least five examples that use it, every example step and every feature step resolves to exactly one definition.
9. `npm run test:packs` — no browser: every `@webship-js/*-steps` pack on npm (latest) beside this webship-js. One dry run per pack loads every definition and runs that pack's examples and features: no step undefined or ambiguous alone or beside `diffy-steps`, and the count of phrases shared by packs for two systems, for information. The runs go side by side (`WEBSHIP_PACKS_JOBS`, default up to 4) with a capped heap (`WEBSHIP_PACKS_HEAP_MB`, default 2048); only the summary and the problems are printed.
10. `npm run test:time-limit` — no server: under a short `WEBSHIP_STEP_TIMEOUT`, the waits that take a length and the web-first `within N seconds` matchers run past the step timeout and pass, or fail with their own message.
11. `npm run test:wait-lengths` — no server: built-in steps under configured wait lengths: with `timeouts.lookup` at 1 second, `I should see`, a web-first matcher without `within N seconds` and a checkbox step give up after 1 second and say so; with `WEBSHIP_WAIT_STEP=14000`, `I wait for "…" to appear` waits for an element that shows after 11 seconds.
12. `npm run test:helpers` — no server: the unit tests of the helpers for step packs ([17](17-helpers-for-step-packs.md)): each helper on the example pages, and each failure with the page, a hint and no call log (it serves its own pages).
13. `npm run test:paths` — no browser: a feature or a scenario (`file:line`) named on the command line runs alone, and naming none runs the whole suite (dry runs).
14. `npm run test:attachments` — the print steps (accessibility violations, …) attach what they print to the step in the JSON report.
15. `npm run test:js-errors` — no server: with warnings captured, the errors check counts errors only and the warnings check warnings only; what a check did not read is reported at the end of the scenario, in warn and in fail mode.
16. `npm run test:screenshots` — runs a skipped, a pending and a failing scenario and checks that only the failing one leaves a failure screenshot.
17. `npm run test:assets` — no server: in a project of its own, the attach, XML-file and YAML-file steps read its `tests/assets/` and paths from its root, and a missing file fails plainly.
18. `npm run test:config` — runs a scenario with a `cucumber.js` whose `worldParameters` carry only the launch URL, and checks that it passes and that the run ends by itself.
19. `npm run test:exit-report` — no server: the HTML report built at the end of a run is built once with `--parallel`, from a JSON report written elsewhere, and says so in one line when there is none.
20. `npm run test:breakpoints` — the `@mobile` / `@desktop` tags and the two named-viewport steps open at the sizes of one registry: the config, `WEBSHIP_SELECTORS_BREAKPOINTS`, the breakpoint marked `default: true` and the names a scenario adds.
21. `npm run test:context` — runs scenarios that restore an auth state and start and stop a video recording, and checks that the new page keeps the viewport of the `@mobile` tag, the smart waits, the cookies, JavaScript-error capture and the request log, and that the basic-authentication step keeps the context with its video (it serves its own page).
22. `npm run test:video` — runs recorded scenarios in the `on`, `on-failure` and `off` modes and checks the video folder: final names with the status in lower case, no temporary `page@….webm` left, `print video path` printing the saved path, a reserved name kept on failure, a stopped recording named by the pattern, `WEBSHIP_VIDEO_SIZE` read.
23. `npm run test:world` — runs a project World that extends `PlaywrightWorld` with a project step ending in `this.smartSettle()`, then a World that replaces it, and checks the first keeps the `@mobile` viewport and the settle and the second is reported (it serves its own page).
24. `npm run test:clock` — installs a fake clock and checks that a navigation and a press still settle as soon as the page is quiet, and that advancing a clock nobody installed prints a note (it serves its own page).
25. `npm run test:settle-verbs` — runs a project's own steps whose words carry a page-changing verb (add, log out, enter, open, delete, save) and checks that the settle after each one waited for the page; `wait for ajax to finish` in lower case is a step (it serves its own page).
26. `npm run test:timers` — checks that the settle waits for the `setTimeout` timers due within its budget and only those: a page with a one-hour timer settles as soon as it is quiet, a 300 ms timer and one of 2 seconds that change the page are waited for, and neither a 60 s interval nor a 1 s ticker holds a step; the scenarios run three times, with Node's clock as it is, an hour ahead of the page's and an hour behind it (it serves its own pages).
27. `npm run test:same-origin` — a page posts a form to its own site with `fetch`, and the site answers only a POST that carries the page's `Origin`, as a check against cross-site forms does; a second scenario fills in a field of a frame from another origin (it serves its own pages, on two ports).
28. `npm start &` — backgrounds the fixture server.
29. Waits until the server answers on port 8080 (30 seconds at most).
30. `npm run test:must-fail` — runs the scenarios of `tests/must-fail/`, which must fail, and checks that each fails at its last step with the message it announces, the address of the page and a hint.
31. `npm run test:helpers-example` — the example project `tests/helpers-example/`: the steps a pack writes with the helpers, against the example pages.
32. `npm test`.
33. `npm run test:scaffold` — scaffolds a new project, runs its first `npm test` and one feature named on the command line (see the notes below).
34. `actions/upload-artifact@v7` — uploads the report, screenshots and videos, on success and on failure.

`FORCE_COLOR=1` is set on the job so cucumber-js v10 emits ANSI colours.

### Badge

Already shipped in `README.md`:

```markdown
[![Github Actions](https://github.com/webship/webship-js/actions/workflows/github-actions.yml/badge.svg?branch=2.0.x)](https://github.com/webship/webship-js/actions)
```

The badge follows the workflow file name and branch — no extra setup.

### Reports

Every run, passed or failed, uploads one artifact named `cucumber-report`, kept 14 days (`run page → Artifacts`):

```yaml
- uses: actions/upload-artifact@v7
  if: always()
  with:
    name: cucumber-report
    path: |
      tests/reports/
      screenshots/
      videos/
    retention-days: 14
    if-no-files-found: ignore
```

- `tests/reports/` — `cucumber_report.json` and the HTML report `cucumber_report.html`.
- `screenshots/` — the screenshot of each failed step (`failed_*.png`) and the ones the screenshot steps save.
- `videos/` — the recordings, when `WEBSHIP_VIDEO` or a `@video` tag turns recording on.

For a PDF next to the HTML report, add `npx generate-reports --format pdf` as a step with `if: always()` before the upload.

### Notes

- The fixture server is a tiny `http-server` static site on port 8080 — no Docker daemon required on the runner.
- After the suite, `npm run test:scaffold` scaffolds a new project in a temporary folder the way the post-install does after `npm init -y`, checks its files and scripts, and runs its first `npm test` against the `examples/` pages.
- The repository tracks no `package-lock.json`, so the npm cache is keyed on `package.json` (`cache-dependency-path`).
- For per-browser matrix: add `strategy.matrix.browser: [chromium, firefox, webkit]` + `BROWSER: ${{ matrix.browser }}` to the env block, and replace `chromium` in the playwright install line with `${{ matrix.browser }}`.

---

## GitLab CI

**File**: `.gitlab-ci.yml`.

GitLab's first-party CI/CD, on GitLab.com's shared runners or on runners of your own.

### Setup steps — open account + connect repo

1. **Sign up for GitLab.com**: <https://gitlab.com/users/sign_up> (free) or stand up a self-hosted GitLab.
2. **Push the repo** (or mirror it from GitHub via `Settings → Repository → Mirroring repositories`).
3. **Enable CI/CD**: `repo → Settings → CI/CD → General pipelines`. On by default for new projects.
4. **Shared runners**: enabled by default on GitLab.com. Self-hosted? Register a runner via `gitlab-runner register` against the controller URL.
5. **Set CI/CD variables** (optional): `Settings → CI/CD → Variables`. None required for the shipped pipeline.

### Pipeline contents

Pipelines run only on a schedule, by hand (`Build → Pipelines → Run pipeline`) or through the API, never on a push (`workflow: rules` on `$CI_PIPELINE_SOURCE`): CI minutes are a limited budget. Add a schedule in `Build → Pipeline schedules`, or drop the `workflow:` block to run on every push.

Two jobs on the `node:24` image:

- `webship-js-checks` runs in every pipeline, with no browser (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`): `npm install`, then `npm run test:report`, `npm run test:dry-run` and `npm run test:examples`.
- `webship-js-test` is the full suite, started by hand from the pipeline page (`when: manual`):
  1. `npm install`.
  2. `npx playwright install --with-deps chromium` (installs the system libraries Chromium needs, nothing else).
  3. `npm start &` + `sleep 3`.
  4. `npm test`.
  5. Keeps `tests/reports/`, `screenshots/` and `videos/` as the `cucumber-report` artifact for 14 days, passed or failed.

`FORCE_COLOR: "1"` is set in the `variables:` block.

### Badge

Already shipped in `README.md`:

```markdown
[![Gitlab CI](https://gitlab.com/webship/webship-js/badges/2.0.x/pipeline.svg?job=karma&key_text=Gitlab+CI&key_width=60)](https://gitlab.com/webship/webship-js/-/pipelines)
```

The `job=` query param targets a specific job's status; drop it to show the whole pipeline.

### Reports

The job keeps its report, passed or failed:

```yaml
  artifacts:
    name: cucumber-report
    when: always
    expire_in: 14 days
    paths:
      - tests/reports/
      - screenshots/
      - videos/
```

Download it from the job page. For test results on the merge-request page, add `reports: junit: tests/reports/junit.xml` to the block and a `--format junit:tests/reports/junit.xml` formatter to the run.

### Notes

- The `node:24` Docker image carries no browser: `--with-deps` installs Chromium and its system libraries on each run. Use `cache:` keyed on a lockfile to skip the npm part on reruns.
- Push and merge-request pipelines are off (`workflow: rules`); add `push` or `merge_request_event` to the rule to turn them on.
- For self-hosted runners on macOS / Windows, set `tags:` on the job and on the runner registration so the right runner picks up the work.
- Per-browser matrix: use `parallel.matrix` with `BROWSER: [chromium, firefox, webkit]`.

---

## Bitbucket Pipelines

**File**: `bitbucket-pipelines.yml`.

Atlassian Bitbucket's native CI/CD, linked tightly to Jira / Confluence / Trello, so handy in Atlassian-stack shops.

### Setup steps — open account + connect repo

1. **Sign up for Bitbucket**: <https://bitbucket.org/account/signup> → email or Google / Apple / Microsoft SSO.
2. **Create a workspace** (e.g. `webshipco`). Required — every repo lives inside a workspace.
3. **Create or import the repo**. Bitbucket can import from GitHub directly.
4. **Enable Pipelines**: `repo → Repository settings → Pipelines → Settings → Enable Pipelines`. Toggle is off by default until you read & accept the runner terms.
5. **(Optional) Self-hosted runners**: `Repository settings → Pipelines → Runners → Add runner`.

### Pipeline contents

`bitbucket-pipelines.yml` defines two custom pipelines and no `default:` one, so a push starts nothing: CI minutes are a limited budget. Run one from `Pipelines → Run pipeline`, or add a schedule in `Pipelines → Schedules`.

```yaml
image: node:24

pipelines:
  custom:
    # The light checks: no browser is downloaded.
    checks:
      - step:
          name: Checks
          script:
            - export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
            - npm install
            - npm run test:report
            - npm run test:dry-run
            - npm run test:examples
    # The full suite in Chromium against the examples/ pages.
    full-suite:
      - step:
          name: Install and Test
          caches:
            - node
          script:
            - npm install
            - npx playwright install --with-deps chromium
            - npm start &
            - sleep 3
            - FORCE_COLOR=1 npm test
          artifacts:
            - tests/reports/**
            - screenshots/**
            - videos/**
```

`FORCE_COLOR=1` is set on the `npm test` line. Rename `full-suite:` to `default:` to run the suite on every push.

### Badge

Already shipped in `README.md`:

```markdown
[![Bitbucket Pipelines](https://img.shields.io/bitbucket/pipelines/webshipco/webship-js/2.0.x)](https://bitbucket.org/webshipco/webship-js/pipelines)
```

Uses shields.io as a proxy because Bitbucket does not expose a native SVG endpoint. Replace `webshipco/webship-js` with your workspace + repo slug.

### Reports

The `full-suite` step's `artifacts:` keep `tests/reports/`, `screenshots/` and `videos/`; Bitbucket captures artifacts whether the step passed or failed. Download them from the build page; how long they are kept depends on the plan (see the Bitbucket docs).

### Notes

- `size: 2x` on the step gives it twice the memory and CPU, for a slower site or a bigger suite.
- `pipelines.default` would run on every branch, `pipelines.branches.<name>` on one, and `pull-requests:` on PR builds; the shipped file uses none of them.
- Atlassian's Pipes (`pipe:`) catalogue covers Slack notifications, AWS deploys, Jira issue transitions, etc. — drop them into the `script:` section as named steps.
- Per-browser matrix: define three steps under `parallel:` with `BROWSER` env variations.

---

## CircleCI

**File**: `.circleci/config.yml`.

Hosted CI with Docker executors and a long-standing open-source following.

### Setup steps — open account + connect repo

1. **Sign up**: <https://circleci.com/signup/> → "Sign Up with GitHub" → authorise the CircleCI GitHub App on `webship/webship-js`.
2. **Choose an organisation** (your GitHub org / user). CircleCI mirrors the GitHub permissions model.
3. **Set up the project**: dashboard → `Projects → Set up project` → pick `webship-js` → "Use the .circleci/config.yml in my repo" → branch `2.0.x`.
4. **Pick a plan**: see CircleCI's pricing page for what the free plan covers today.

### Pipeline contents

`.circleci/config.yml` uses the `cimg/node:24` Docker executor (Node 24 + npm preinstalled, the newest 24.x). Steps:

1. `checkout`.
2. `npm install`.
3. `npx playwright install --with-deps chromium`.
4. `npm start &` + `sleep 3`.
5. `npm test`.
6. `store_artifacts` for `tests/reports`, `screenshots` and `videos`.

`FORCE_COLOR: "1"` is exported in the job environment. Filter `branches.only: /^2.0.x/` keeps feature-branch pushes off the queue.

### Badge

Already shipped in `README.md`:

```markdown
[![CircleCI](https://circleci.com/gh/webship/webship-js/tree/2.0.x.svg?style=svg)](https://circleci.com/gh/webship/webship-js/tree/2.0.x)
```

`/gh/` is the legacy VCS path (still works); `/circleci/<org-slug>` is the newer form.

### Reports + screenshots

The job ends with three `store_artifacts` steps:

```yaml
- store_artifacts:
    path: tests/reports
    destination: cucumber-report
- store_artifacts:
    path: screenshots
    destination: screenshots
- store_artifacts:
    path: videos
    destination: videos
```

`store_artifacts` runs even when an earlier step failed, so a failed run keeps its report too. The files are links on the job's Artifacts tab.

### Notes

- `cimg/node:24` is CircleCI's "convenience image" for the newest Node 24.x; pin a minor (`cimg/node:24.22`) for repeatable runs.
- The earlier config used `cimg/base:stable-20.04` with manual `apt upgrade` and a NodeSource curl-pipe. That path hit 200-package apt upgrades and PPA 503s (issue #280) and was replaced with the slim form documented above.
- Docker layer caching is a paid feature — toggle it in the executor block with `docker_layer_caching: true` on a plan that has it.
- Per-browser matrix: use a `matrix` block under `jobs:` or duplicate the job per browser.

---

## Travis CI

**File**: `.travis.yml`.

Hosted CI on travis-ci.com. The shipped file runs Node 24 on Ubuntu 22.04 (`dist: jammy`) for the `2.0.x` branch and its tags: it caches npm and `~/.cache/ms-playwright`, installs Chromium with `--with-deps`, starts the fixture server, checks that it answers and runs `npm test`.

### Reports

Travis CI keeps no build artifacts of its own: the report, the screenshots and the videos (`tests/reports/`, `screenshots/`, `videos/`) stay on the build machine and are lost with it. To keep them, upload them to storage of your own in an `after_script` step (an S3 bucket, for example), or run the suite on another provider of this page.

---

## Jenkins

**File**: `Jenkinsfile` (declarative pipeline, at repo root).

Jenkins has no SaaS — you run a controller yourself. The shipped `Jenkinsfile` uses the official `mcr.microsoft.com/playwright:v1.65.1-noble` Docker image, of the Playwright version the install brings, so chromium and every apt dependency are already inside.

### Setup steps

1. **Run a Jenkins controller**. Fastest path is Docker:
   ```bash
   docker run -d --name jenkins \
     -p 8080:8080 -p 50000:50000 \
     -v jenkins_home:/var/jenkins_home \
     -v /var/run/docker.sock:/var/run/docker.sock \
     --group-add $(stat -c '%g' /var/run/docker.sock) \
     jenkins/jenkins:lts
   ```
   The mount + `--group-add` are critical — the pipeline spawns a sibling container for the Playwright image and needs the host's Docker socket.
2. **First-run unlock**: `docker logs jenkins | grep -A 1 "initialAdminPassword"` → paste at `http://localhost:8080`. Pick **Install suggested plugins**. That set already includes the Docker Pipeline plugin we rely on.
3. **Create an admin user** when prompted.
4. **Configure GitHub credentials**: *Manage Jenkins → Credentials → System → Global → Add* → kind `Username with password` (or `SSH Username with private key`), id `github-creds`.
5. **New Item → Pipeline**. Name `webship-js`.
   - *Build Triggers*: `Poll SCM` `H/5 * * * *` or `GitHub hook trigger`.
   - *Pipeline*: `Pipeline script from SCM` → Git → repo URL → credential `github-creds` → branch `*/2.0.x` → script path `Jenkinsfile`.
6. **Save** → **Build Now**. First run pulls the Playwright image (~1 GB) — cached afterwards.

### Reports + screenshots

The `post { always }` block archives `tests/reports/**`, `screenshots/**` and `videos/**`, passed or failed. Browse them per build in the Jenkins UI under "Build Artifacts".

### Badge

Jenkins has no public badge endpoint by default — the controller is usually private. If you expose Jenkins publicly, use the **Embeddable Build Status** plugin which provides `BASE/buildStatus/icon?job=webship-js&style=plastic` and paste that URL in `README.md`.

### Notes

- `args '-u root:root'` runs the container as root so `npm install` and `npx playwright install --with-deps` can touch system paths. Switch to a non-root image if you tighten security.
- The Playwright image already has the browser of its own Playwright version and every browser dep: `npx playwright install --with-deps chromium` is a no-op while the installed Playwright matches the image, and downloads the newer browser when it does not.
- Need parallelism? Wrap the `Test` stage in `parallel { stage('chromium') {...}; stage('firefox') {...} }` and switch the image to `mcr.microsoft.com/playwright` (latest) which includes all three browsers.

---

## Azure Pipelines

**File**: `azure-pipelines.yml` at repo root.

Microsoft's hosted CI. Microsoft-hosted `ubuntu-latest` agents already have Node + most browser deps; the pipeline installs Node 24 (`NodeTool@0`) and still calls `--with-deps` for safety.

### Setup steps — open account + connect repo

1. **Microsoft account**: if you do not already have one, create at <https://account.microsoft.com/>. Free.
2. **Sign in to Azure DevOps**: <https://dev.azure.com> → "Start free with GitHub" *or* sign in with the Microsoft account.
3. **Create an Organization**. Pick a unique slug (used in the URL `https://dev.azure.com/<org>/`). Example: `webship`.
4. **Create a Project**. Name `webship-js`. The free parallel jobs and minutes depend on the visibility and on Microsoft's current terms: see the Azure DevOps "parallel jobs" page.
5. **Pipelines → Create Pipeline → GitHub**. Authorise the **Azure Pipelines** GitHub app, scope it to `webship/webship-js`.
6. **Configure your pipeline**: choose **"Existing Azure Pipelines YAML file"** → branch `2.0.x` → path `/azure-pipelines.yml` → **Continue → Run**.

### Badge

After the first build runs, copy the badge URL from `Pipelines → … → Status badge`:

```markdown
[![Azure Pipelines](https://dev.azure.com/<org>/<project>/_apis/build/status/webship-js?branchName=2.0.x)](https://dev.azure.com/<org>/<project>/_build/latest?definitionId=<id>&branchName=2.0.x)
```

Replace `<org>`, `<project>`, `<id>`. Paste into `README.md` next to the other badges.

### Reports

The pipeline publishes three build artefacts, passed or failed:

- `cucumber-report` — `tests/reports/` (the HTML and JSON report, and the PDF when it is generated)
- `screenshots` — every `screenshots/**/*` capture
- `videos` — the recordings, when recording is on (`continueOnError`: a run without videos is not a failure)

Browse via **Pipelines → Run → Artifacts → 1 published**.

### Caching

Two `Cache@2` tasks are configured:

| Key | Path | Effect |
| --- | --- | --- |
| `npm \| <os> \| package.json` | `$(Pipeline.Workspace)/.npm` | Cuts `npm install` to seconds when `package.json` is unchanged. |
| `playwright \| <os>` | `$(HOME)/.cache/ms-playwright` | Skips the chromium download (~120 MB) on reruns. |

### Notes

- `trigger.tags` matches `2.0.*` so a tag push runs the pipeline once. Adjust if you tag differently.
- `pr.branches` triggers on PRs targeting `2.0.x` — Azure runs the PR head against the target branch.
- `npm start &` backgrounds the fixture server; `curl -sf` then fails fast if the bind never landed.
- If you want a per-browser matrix, replace `steps:` with `jobs:` + `strategy.matrix: { chromium: {BROWSER: chromium}, firefox: {BROWSER: firefox} }` and add `--with-deps $(BROWSER)`.

---

## AWS CodeBuild

**File**: `buildspec.yml` at repo root.

AWS-managed build service. For the free tier and the price of a build minute, see the CodeBuild pricing page.

### Setup steps — open account + create project

1. **Create an AWS account** at <https://aws.amazon.com/>. Requires a credit card, phone verification, and an email confirmation.
2. **Sign in to the AWS Console** → switch to a region close to you (e.g. `us-east-1`, `eu-west-1`).
3. **IAM → Roles → Create role**:
   - Trusted entity: **AWS service** → **CodeBuild**.
   - Permissions: attach `AmazonS3FullAccess` (artefact upload) and `CloudWatchLogsFullAccess`.
   - Name: `webship-js-codebuild-role`.
4. **S3 → Create bucket** for artefacts (e.g. `webship-js-reports`). Region must match the CodeBuild region.
5. **CodeBuild → Create build project**:
   - Project name: `webship-js`.
   - Source provider: **GitHub** → "Connect using OAuth" → authorise the AWS CodeBuild GitHub app → pick `webship/webship-js` → branch `2.0.x`.
   - Webhook: tick "Rebuild every time a code change is pushed".
   - Environment: **Managed image** → operating system **Ubuntu** → runtime **Standard** → image `aws/codebuild/standard:8.0` (its Node runtimes include the `nodejs: 24` of `buildspec.yml`) → privileged unchecked.
   - Service role: pick the existing `webship-js-codebuild-role` you just created.
   - Build spec: **Use a buildspec file** → buildspec name `buildspec.yml` (default).
   - Artifacts: **Amazon S3** → bucket `webship-js-reports` → name `webship-js-report-$(date)`.
   - Logs: tick CloudWatch Logs → group `/aws/codebuild/webship-js`.
6. **Create build project → Start build**.

### Badge

CodeBuild has no native badge endpoint. Two common patterns:

1. **GitHub commit status**: CodeBuild posts the build status to the GitHub commit, so the GitHub UI shows pass / fail next to each commit.
2. **shields.io custom badge**: write a tiny Lambda that polls CodeBuild's `BatchGetBuilds` API and exposes a JSON endpoint; shields.io renders it via `https://img.shields.io/endpoint?url=https://...`.

### Reports

`buildspec.yml` declares artefacts:

```
tests/reports/**/*
screenshots/**/*
videos/**/*
```

CodeBuild uploads them after the build phase, passed or failed. They land in the configured S3 bucket. Grant pre-signed URLs or make the bucket public if you want links you can share.

### Caching

`cache.paths` lists `node_modules`, `/root/.cache/ms-playwright`, and the npm cache. Enable caching in the CodeBuild project: **Artifacts → Additional configuration → Cache type → Local → Custom cache**. Skips most of `npm install` and the chromium download on reruns.

### Notes

- For multi-AZ or multi-region resilience, place the buildspec in `aws-codebuild/buildspec.yml` and point the CodeBuild project at that path — the file is just a relative source path.
- CodeBuild can run inside a VPC if your dev server needs private network access — toggle in **VPC configuration** before starting the first build.

---

## Google Cloud Build

**File**: `cloudbuild.yaml` at repo root.

Google's managed CI inside GCP. For the free tier and the prices, see the Cloud Build pricing page.

### Setup steps — open account + connect repo

1. **Create a Google Cloud account** at <https://console.cloud.google.com/>. Sign in with a Google account and accept the terms (a card is required for verification).
2. **Create a Project**: top bar → "Select a project" → "New project" → name `webship-js`. Note the project ID — Cloud Build references it implicitly.
3. **Enable billing** on the project: `Billing → Link a billing account`. Required even for free-tier-only usage.
4. **Enable the Cloud Build API**: `APIs & Services → Library → Cloud Build API → Enable`. Wait ~30 s.
5. **Create the artefact bucket**: `Cloud Storage → Buckets → Create` → name `webship-js-reports` (must be globally unique — prepend your project ID if taken) → region matching your build region.
6. **Grant Cloud Build write to the bucket**: bucket → `Permissions → Grant access` → principal `<project-number>@cloudbuild.gserviceaccount.com` → role `Storage Object Creator`.
7. **Connect GitHub**: `Cloud Build → Triggers → Manage repositories → Connect Repository` → GitHub (Cloud Build GitHub App) → install on `webship/webship-js`.
8. **Create a Trigger**:
   - Name `webship-js-2-0-x`.
   - Event: **Push to a branch**.
   - Source: select the GitHub repo + branch regex `^2\.0\.x$`.
   - Configuration: **Cloud Build configuration file (yaml or json)** → location `Repository` → `/cloudbuild.yaml`.
   - Service account: leave default (`<project-number>@cloudbuild.gserviceaccount.com`).
   - Substitution variables (optional): override `_ARTIFACT_BUCKET` if your bucket differs.
   - **Create**.
9. **Test**: `Run trigger` → first build pulls the Playwright image (~1 GB, cached on the build pool afterwards).

### Badge

Cloud Build has no native badge. Two workarounds:

1. **Custom shields.io endpoint**: deploy a Cloud Function that calls `builds.list` filtered by the trigger ID + branch, returns shields.io JSON, then embed `https://img.shields.io/endpoint?url=https://<region>-<project>.cloudfunctions.net/buildBadge`.
2. **Workflow Run badge via mirror**: if you mirror to GitHub Actions, the GH Actions badge already covers green/red status.

### Reports

Cloud Build uploads the files of an `artifacts:` block only when every step succeeds, so the pipeline keeps its report in steps of its own: the test step records a failure instead of stopping the build, `keep-report` copies `tests/reports/`, `screenshots/` and `videos/` to `gs://webship-js-reports/<BUILD_ID>/`, and `test-result` then fails the build when the suite failed. Browse via the Cloud Storage UI or share pre-signed URLs.

### Caching

Cloud Build does not have a first-class cache step. Common patterns:

1. **Kaniko image cache** for Docker-based builds (not what this pipeline does).
2. **Volume cache via `dir` + GCS sync**: copy `node_modules` and `~/.cache/ms-playwright` to GCS at the end of each build, restore at the start. Adds two extra steps and shortens a rerun.

### Notes

- `options.logging: CLOUD_LOGGING_ONLY` skips the legacy log bucket and avoids the IAM warning Cloud Build prints by default.
- `timeout: 1800s` is a 30-minute cap on the whole build.
- `_BRANCH_NAME` and `_ARTIFACT_BUCKET` are substitution variables — override per-trigger to point at a different bucket without forking the YAML.
- For per-browser parallelism, replace the single `step` with three steps, each setting `BROWSER=chromium/firefox/webkit` — `--with-deps` will fetch the matching browser deps inside the container.

---

## TeamCity Cloud

**Files**: `.teamcity/settings.kts` + `.teamcity/pom.xml` at repo root.

JetBrains' CI server, available as Cloud (SaaS, no install) or self-hosted. For the plans of TeamCity Cloud, see the TeamCity pricing page.

### Setup steps — open account + connect repo

1. **JetBrains account**: <https://account.jetbrains.com/> → sign up (free, OAuth via GitHub / Google / Microsoft also works).
2. **Start TeamCity Cloud**: <https://www.jetbrains.com/teamcity/cloud/> → confirm the JetBrains-issued instance URL (e.g. `https://webship.teamcity.com`).
3. **Create a Project**: top bar `Administration → Projects → Create project`. Pick "From a repository URL" → paste the GitHub HTTPS URL → "Proceed". TeamCity creates a VCS root.
4. **Authorise GitHub OAuth**: TeamCity asks for GitHub credentials the first time it touches the repo. Use a Personal Access Token with `repo` scope or the OAuth flow.
5. **Enable Versioned Settings**: open the project → `Versioned Settings → Synchronization enabled → Kotlin DSL`. TeamCity will offer to scan the repo for `.teamcity/settings.kts` — point it at the file we shipped. Commit any generated config UUIDs back to the repo so the next clone is identical.
6. **Add the GitHub token credential**: `Project → Connections → Add → GitHub.com` (used by the `commitStatusPublisher` feature). Name the credential `webship-js-github-token` to match the DSL reference.
7. **First build**: open the **Test** build configuration → **Run**. TeamCity pulls the Playwright Docker image (~1 GB once) and runs the script step.

### Badge

TeamCity has no native public badge. Common patterns:

1. **shields.io endpoint** wrapping `app/rest/builds/buildType:WebshipJsTest/status.json`.
2. **GitHub commit status** (already wired by the `commitStatusPublisher` feature in the DSL) — the GitHub UI shows pass / fail next to each commit.

### Reports

`artifactRules` archives `tests/reports/**`, `screenshots/**` and `videos/**`, and `publishArtifacts = PublishMode.ALWAYS` keeps them for a failed build too. Browse per build under `Artifacts` in the TeamCity UI.

### Notes

- `dockerImage = "mcr.microsoft.com/playwright:v1.65.1-noble"` runs the script inside the official Playwright image of the version the install brings — chromium and every apt dep are already there.
- `dockerRunParameters = "--user root:root --network host"` keeps the steps simple (no `sudo`, the local fixture server on `localhost:8080` is reachable without port mapping).
- `pom.xml` exists only so IntelliJ can resolve `configs-dsl-kotlin` types and give completion / inspections in the IDE. TeamCity Cloud ignores it at build time.
- Kotlin DSL version `2024.03` matches TeamCity Cloud at time of writing — TeamCity warns and offers an auto-upgrade when the server version moves past it.
- For per-browser matrix, wrap the `script` step in a `buildType.dependencies` chain or define three `BuildType` objects sharing a common parent — Kotlin DSL favours composition over YAML-style matrix.

---

## Semaphore

**File**: `.semaphore/semaphore.yml`.

Hosted CI with a developer-friendly UI and fast cold-build queues. For the plans and their minutes, see the Semaphore pricing page.

### Setup steps — open account + connect repo

1. **Sign up**: <https://semaphoreci.com/> → "Sign up with GitHub" → authorise the Semaphore GitHub App on `webship/webship-js`.
2. **Pick a plan** (see the Semaphore pricing page for what each one covers).
3. **Create project**: dashboard → "Create new project" → pick `webship-js` → branch `2.0.x` (Semaphore can auto-detect other branches later).
4. **Choose pipeline source**: select "Customise the workflow" → "I have a configuration file in my repository" → point at `.semaphore/semaphore.yml`. Semaphore validates the YAML and shows a graph preview.
5. **Add the project** → Semaphore queues the first run on a fresh worker. The `--with-deps` step pulls chromium apt deps; the cache stores `node_modules` + `~/.cache/ms-playwright` so reruns are fast.

### Badge

Open the project → `Settings → Badge`. Semaphore emits the markdown directly:

```markdown
[![Build Status](https://<org>.semaphoreci.com/badges/webship-js/branches/2.0.x.svg)](https://<org>.semaphoreci.com/projects/webship-js)
```

Replace `<org>` with the organisation slug you picked at signup. Paste in `README.md`.

### Reports

`epilogue.always` uploads `tests/reports/`, `screenshots/` and `videos/` to the per-job artefact store (`Artifacts` tab in the UI), passed or failed. `--expire-in 30d` purges them after a month — raise it for longer retention.

### Caching

Two cache slots are populated in the `Install` block and restored in `prologue` for every job:

| Key | Path |
| --- | --- |
| `node-modules-$(checksum package.json)` | `node_modules` |
| `ms-playwright` | `~/.cache/ms-playwright` |

`checksum` busts the cache automatically when `package.json` changes.

### Notes

- `sem-version node 24` is Semaphore's runtime switcher — preinstalled on every `os_image: ubuntu2204` agent.
- `agent.machine.type: e1-standard-2` is a small machine; a bigger one (`e2-standard-4`) shortens the run.
- `nohup npm start > /tmp/srv.log 2>&1 &` keeps the fixture server alive after the `commands` block exits; `curl -sf` is the same ready-probe as the other lanes.
- Add a `promotions` block (e.g. tag release, deploy to staging) once the test pipeline is stable — see Semaphore docs for the `auto_promote` shape.
- For per-browser matrix, add three jobs under the `Test` task and parameterise via env (`BROWSER=chromium` etc.) — Semaphore runs them in parallel within the concurrency of your plan.

---

## Drone CI

**File**: `.drone.yml` at repo root.

Open-source CI/CD that pipelines via simple YAML and runs steps in Docker containers. The open-source path is **self-host**. The shipped `.drone.yml` is provider-agnostic — anyone running a Drone server can enable the repo and go.

### Setup steps — open account + bring up a server

There is **no SaaS sign-up** for the free version. You have two routes:

#### Route A — self-host Drone (recommended for OSS)

1. Pick a host with Docker + a TLS-terminated domain (e.g. `ci.example.com`).
2. Create a GitHub OAuth App at <https://github.com/settings/developers> →
   New OAuth App → Homepage `https://ci.example.com` →
   Authorization callback `https://ci.example.com/login`.
   Save the Client ID and Client Secret.
3. Generate a shared secret: `openssl rand -hex 16`.
4. Run the server:
   ```bash
   docker run -d \
     -e DRONE_GITHUB_CLIENT_ID=... \
     -e DRONE_GITHUB_CLIENT_SECRET=... \
     -e DRONE_RPC_SECRET=... \
     -e DRONE_SERVER_HOST=ci.example.com \
     -e DRONE_SERVER_PROTO=https \
     -p 80:80 -p 443:443 \
     -v /var/lib/drone:/data \
     --restart=always --name=drone drone/drone:2
   ```
5. Run at least one runner (Docker is the common choice):
   ```bash
   docker run -d \
     -e DRONE_RPC_PROTO=https \
     -e DRONE_RPC_HOST=ci.example.com \
     -e DRONE_RPC_SECRET=... \
     -e DRONE_RUNNER_CAPACITY=2 \
     -v /var/run/docker.sock:/var/run/docker.sock \
     --restart=always --name=drone-runner drone/drone-runner-docker:1
   ```
6. Visit `https://ci.example.com` → sign in with GitHub → **Activate** `webship/webship-js`. Drone reads `.drone.yml` on the next push.

#### Route B — hosted Drone

<https://drone.io> lists the hosted offers. Point it at the same `.drone.yml`; no further config differences.

### Badge

```markdown
[![Build Status](https://ci.example.com/api/badges/webship/webship-js/status.svg?branch=2.0.x)](https://ci.example.com/webship/webship-js)
```

Replace `ci.example.com` with your server hostname.

### Reports

The `archive-reports` step, passed or failed, tars `tests/reports/`, `screenshots/` and `videos/` into `/var/lib/drone/artifacts/cucumber-report-<build>.tar.gz` on the host. Serve the directory via a static file server (e.g. `python3 -m http.server` behind nginx) or copy to S3/GCS via an extra step.

### Notes

- Pull-request runs are filtered out by `trigger.ref.exclude: refs/pull/**` — flip to allow forks once you have secret management figured out.
- The `archive-reports` step uses a host-mounted volume; if your runner is ephemeral (e.g. Kubernetes), swap the volume for an `s3` plugin or `drone/s3-cache`.
- `DRONE_BUILD_NUMBER` is provided by the server. Other handy vars: `DRONE_COMMIT_SHA`, `DRONE_BRANCH`, `DRONE_TAG`.
- Per-browser matrix: duplicate the `test` step three times with different `BROWSER` env values, or use the `matrix` keyword (Drone 1.x style).

---

## Woodpecker CI

**File**: reuses `.drone.yml`.

Woodpecker is a community-driven fork of Drone 0.8 that preserves the original Apache-2 licence. The pipeline syntax is a near-superset of `.drone.yml` — most files (ours included) run unchanged. Self-hosted only.

### Setup steps

1. Self-host Woodpecker: <https://woodpecker-ci.org/docs/administration/getting-started>. The Docker Compose example takes ~5 minutes to bring up.
2. Enable the repo in the Woodpecker UI and trigger a build.
3. If Woodpecker complains about Drone-specific keys, rename `.drone.yml` → `.woodpecker.yml` (or `.woodpecker/*.yml` for split pipelines). Most projects keep both as symlinks.

### Badge

```markdown
[![Build Status](https://ci.example.com/api/badges/webship/webship-js/status.svg?branch=2.0.x)](https://ci.example.com/repos/webship/webship-js)
```

### Notes

- Woodpecker reads the same `trigger`, `steps`, `image`, `commands` keys we already use.
- `when:` syntax matches Drone 1.x.
- For maximum compatibility, prefer `.woodpecker.yml`; some Drone-only keywords (e.g. `kind: pipeline` is optional in Woodpecker but tolerated).

---

## Forgejo Actions

**Files**: reuses `.github/workflows/*.yml`.

Forgejo is a hard fork of Gitea (used by Codeberg.org and many self-hosted shops). It implements a GitHub Actions-compatible runner via the [act_runner](https://forgejo.org/docs/latest/admin/actions/) project, so the existing `.github/workflows/github-actions.yml` runs without modification.

### Setup steps

1. Push the repo to a Forgejo instance (e.g. <https://codeberg.org/> for OSS — sign up with email).
2. Enable Actions: `Repo Settings → Actions → Enable Repository Actions`.
3. Make sure at least one `act_runner` is registered against the instance. Codeberg provides shared runners for OSS; self-hosted instances need a manual `act_runner register` step (see Forgejo docs).
4. Push to branch `2.0.x` — the existing GitHub workflow YAML runs on the Forgejo runner.

### Badge

```markdown
[![Build Status](https://codeberg.org/webship/webship-js/badges/workflows/github-actions.yml/badge.svg?branch=2.0.x)](https://codeberg.org/webship/webship-js/actions)
```

Adjust to your Forgejo host.

### Notes

- `uses: actions/checkout@v3` and friends are pulled from the public GitHub registry by default — Forgejo proxies them. If you need to pin actions to a private registry, set `ACTIONS_RUNNER_HOOK_*` env vars on the runner.
- Forgejo does not run reusable workflows (`workflow_call`) yet (as of Forgejo 7) — split shared logic into shell scripts under `scripts/` and call them from the YAML if you need portability.
- Secret handling, matrix builds, and concurrency groups all work the same way as on GitHub.

---

## Harness CI

**File**: `.harness/webship-js-pipeline.yml`.

Harness ships an enterprise Software Delivery Platform; Harness CI is the build/test module. For the free plan and its build credits, see the Harness pricing page.

### Setup steps — open account + connect repo

1. **Sign up**: <https://app.harness.io/auth/#/signup> → email or Google/Microsoft SSO → confirm via email.
2. **Onboarding wizard**: choose **Continuous Integration** as the first module. Harness creates a Project + Org with the names you pick. Record both IDs — they replace `<ORG_ID>` and `<PROJECT_ID>` in the shipped pipeline file.
3. **GitHub connector**: `Project Setup → Connectors → Create Connector → GitHub` → "Github App" or "OAuth" → install the **Harness GitHub App** on `webship/webship-js`. Save the connector ID and replace `<GITHUB_CONNECTOR_ID>` in the pipeline.
4. **Optional Docker / S3 connectors** (only if you want artefact upload):
   - `Connectors → Docker Registry → Docker Hub anonymous` (used by `plugins/s3`).
   - `Secrets → Add Encrypted Text → aws_access_key`, `aws_secret_key`.
5. **Import the pipeline**:
   - `Pipelines → New Pipeline → Import from Git`.
   - Repo `webship/webship-js`, branch `2.0.x`, file path `.harness/webship-js-pipeline.yml`.
   - Harness validates the YAML and renders the visual graph.
6. **Trigger**:
   - `Triggers → New Trigger → Webhook → GitHub → On Push`.
   - Branch regex `^2\.0\.x$`. Save.
   - First push runs the pipeline.

### Badge

Expose the status via the GitHub commit status that the Harness GitHub App posts automatically, or write a tiny shields.io endpoint backed by the Harness REST API (`GET /pipeline/api/pipelines/execution`).

### Reports

The shipped pipeline includes an optional `Upload report artefacts` step (run whatever the stage status) that uses the `plugins/s3` connector to upload `tests/reports/`, `screenshots/` and `videos/`. Replace the secret IDs and bucket name; or rip the step out entirely and pull reports from Harness's built-in **CI Insights** tab (test logs are retained per-build).

### Notes

- `runtime.type: Cloud` uses Harness-hosted infra (no agents to manage). For self-hosted runners, switch to `runtime.type: KubernetesCluster` and point at a connector.
- Placeholders to fill before first run: `<ORG_ID>`, `<PROJECT_ID>`, `<GITHUB_CONNECTOR_ID>`, `<DOCKER_CONNECTOR_ID>`. Harness's UI does the substitution if you start from "Import from Git".
- `step.type: Background` is the Harness equivalent of `nohup ... &` — keeps `npm start` alive across following steps.
- The `reports.type: JUnit` block expects a junit XML; cucumber-js can emit one with `--format junit:tests/reports/junit.xml`. Add to a CI-only `WEBSHIP_REPORT_ARGS` env if you want it.

---

## Bamboo Data Center

**File**: `bamboo-specs/bamboo.yml`.

Atlassian's on-prem CI/CD: Atlassian offers Bamboo as **Data Center** only, self-hosted. The shipped YAML targets the official YAML Specs format introduced in Bamboo 7+.

### Setup steps — open account + connect repo

There is no Atlassian-hosted Bamboo any more. You bring your own server.

1. **Get a Bamboo Data Center licence** (or an evaluation licence) from Atlassian: <https://www.atlassian.com/software/bamboo>.
2. **Install Bamboo Data Center**:
   - Recommended path: official Docker image `atlassian/bamboo` on a host with at least 4 GB RAM and a persistent volume.
   - Database: PostgreSQL 13+ or MySQL 8+ is supported; SQLite for tiny installs.
   - Follow the Atlassian "Installing Bamboo" guide for your platform.
3. **Sign in as admin** at `https://bamboo.example.com` → run the setup wizard → activate the licence.
4. **Link the GitHub repository**: `Bamboo administration → Linked repositories → Add → Git`. Use HTTPS + a Personal Access Token, or SSH with a deploy key. Name the linked repo `webship-js`.
5. **Enable Bamboo Specs scanning** on that repo: `Bamboo administration → Specs → Repositories → Add`. Bamboo reads `bamboo-specs/bamboo.yml` on every push, recreating plan + permissions from the file.
6. **Build agent**: at least one Docker-capable agent must be online. The plan runs inside `mcr.microsoft.com/playwright:v1.65.1-noble`, so the host needs Docker installed and the Bamboo agent needs the Docker plugin enabled.

### Badge

Bamboo emits chat-style status webhooks (Slack, MS Teams) but no native badge image. Two options:

1. **GitHub commit status** — install the *Bamboo for GitHub* add-on: `<https://marketplace.atlassian.com/apps/1214095/bamboo-for-github>`. Posts pass/fail on every build.
2. **shields.io endpoint** — wrap Bamboo's `/rest/api/latest/result/<key>-latest` REST call in a tiny proxy and embed `https://img.shields.io/endpoint?url=...`.

### Reports

`Cucumber.artifacts` declares three shared artefacts:

- `cucumber-report` → `tests/reports/**`
- `screenshots`     → `screenshots/**`
- `videos`          → `videos/**`

Browse per build under `Plan Result → Artifacts`. The `shared: true` flag makes them available to downstream plans and to the Bamboo REST API.

### Notes

- The YAML uses Bamboo's *two-document* format: the first document is the plan, the second is the plan permissions. Both are required by the Specs scanner.
- `docker.image` + `docker-run-arguments` runs every script task inside the Playwright image — no need to install Node or chromium on the agent itself.
- `triggers.polling` is used instead of webhook triggers; webhooks are also supported but need network access from GitHub to the Bamboo server.
- `branches.create: manually` and `delete: never` keep branch hygiene strict — flip if you want feature-branch builds.
- For per-browser matrix, duplicate the `Cucumber` job under `stages.Test.jobs` and override `BROWSER` per copy.

---

## Codefresh

**File**: `codefresh.yml` at repo root.

Kubernetes-native CI/CD. The Classic pipeline format reads `codefresh.yml` from the repo. For the plans and their build capacity, see the Codefresh pricing page.

### Setup steps — open account + connect repo

1. **Sign up**: <https://g.codefresh.io/signup> → "Sign up with GitHub" → authorise the Codefresh GitHub App on `webship/webship-js`.
2. **Pick a runtime**: dashboard prompts you to "Add Runtime" → pick **Codefresh Hosted** for the managed one. (Self-hosted runtimes via `cf-runtime install` are also available but out of scope here.)
3. **Create a pipeline**:
   - `Pipelines → New Pipeline → From Git`.
   - Repository `webship/webship-js`, branch `2.0.x`.
   - Choose **"Inline YAML from repository"** → path `codefresh.yml`.
4. **Add a trigger**:
   - `Triggers → Git → push events on branch ^2\.0\.x$`.
   - First push runs the pipeline.

### Badge

```markdown
[![Codefresh build status](https://g.codefresh.io/api/badges/pipeline/<account>/webship-js?type=cf-1)](https://g.codefresh.io/pipelines/edit/new/builds?id=<pipeline-id>)
```

Replace `<account>` with the Codefresh account slug picked at signup and `<pipeline-id>` with the value from the URL of the pipeline editor.

### Reports

The `upload_reports` step, passed or failed, copies `tests/reports/`, `screenshots/` and `videos/` to `/codefresh/volume/cucumber-report/` — a Codefresh-managed shared volume that persists across pipeline runs. From there you can:

1. Mount the same volume in a follow-up step that uploads to S3/GCS.
2. Browse via the **Codefresh storage browser**, on the plans that have it.
3. Pipe to the built-in **Test Reports** feature by emitting JUnit XML — add a `--format junit:tests/reports/junit.xml` argument to the cucumber-js call.

### Notes

- `type: git-clone` + `working_directory: ${{main_clone}}` is the canonical Codefresh pattern; the variable expands to the path of the cloned repo on the runtime.
- Both `freestyle` steps reuse the Playwright base image to skip apt installs entirely.
- `successOnly` / `failureToo` inside `when.condition.any` is Codefresh's way of saying "always" — keeps the upload step running even when tests fail so artefacts are still collected.
- For per-browser matrix, replace `test_suite` with a parallel `steps` block (Codefresh 1.0 spec supports `mode: parallel`) and parameterise `BROWSER`.
- Codefresh's GitOps platform (Argo Workflows / Argo CD) reads a different format (`csdp` workflow definitions). This file is for the Classic pipeline runtime — the more common path.

---

## Octopus Deploy

**Files**: none — Octopus is **Continuous Deployment only**.

Octopus Deploy is a release-orchestration tool. It does not run unit / integration test suites — its job starts after a build artefact exists. Webship-js therefore does not ship an Octopus config file, but you can wire any of the CI lanes above to call Octopus once tests pass.

### When you might use Octopus alongside webship-js

- The webship-js test suite is part of a larger product release flow.
- You already use Octopus for production deployments and want a single pane of glass for release tracking.
- You need release approvals, audit logs, or environment-promotion gates that the CI tools above do not provide.

### Setup steps — open account

1. **Octopus Cloud** (SaaS): <https://octopus.com/start> → sign in with email or Google. See the Octopus pricing page for the free and paid plans.
2. **Octopus Server** (self-hosted): download the Windows / Linux installer from <https://octopus.com/downloads>.

### Wire any CI lane into Octopus

After a webship-js CI build passes:

1. Package the report bundle (or the entire repo) as a NuGet / zip artefact.
2. Push it to Octopus's built-in repository or to an S3 / Azure Blob / Artifactory feed Octopus polls.
3. Trigger a release via the Octopus REST API or CLI:
   ```bash
   octo create-release \
     --project webship-js \
     --packageVersion $CI_BUILD_NUMBER \
     --server https://octopus.example.com \
     --apiKey API-XXXXXXXXXXXX \
     --deployTo Production
   ```

Plug that snippet into any of the YAML files we ship — Octopus does not care which CI triggered it.

### Why webship-js does not ship `.octopus/` configs

- The test-runner phase is done by the time Octopus picks up. Octopus reads its own `OctopusProjectFile` / `process.ocl` configs from a different repo (the "Octopus Project") in most installations — it is not driven by a YAML in the application repo.
- Even when Octopus Config-as-Code is enabled, the OCL files live in a project-scoped repo, not the application repo.

---

## Codeship

**Service retired by CloudBees.** Do not add a Codeship config. Existing `codeship-steps.yml` / `codeship-services.yml` files on the internet are dead. If a tutorial references Codeship, treat it as Tier-1 advice for **Travis** or **CircleCI** instead — both ship the same `npm test` pattern.
