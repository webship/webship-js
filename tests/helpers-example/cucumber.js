// The example project of the helpers for step packs
// (docs/17-helpers-for-step-packs.md): the steps a pack would write with
// them, run against the example pages of this repo (npm start).
//
// Usage: npm run test:helpers-example
//        npx cucumber-js --config tests/helpers-example/cucumber.js tests/helpers-example/features/wait.feature

const base = require('../../cucumber.js').default;

// A feature or a scenario named on the command line runs alone.
const named = process.argv.slice(2).some((arg) => /\.feature(?::\d+)*$/.test(arg));

module.exports = {
  default: Object.assign({}, base, {
    require: base.require.concat(['tests/helpers-example/step-definitions/**/*.js']),
    paths: named ? [] : ['tests/helpers-example/features/**/*.feature'],
    format: ['@cucumber/pretty-formatter', 'json:tests/reports/helpers-example.json'],
    worldParameters: Object.assign({}, base.worldParameters, {
      timeouts: { lookup: 5000, step: 8000, page: 30000 },
      // The settings of the example pack: the time limit of the contact form
      // of examples/helpers-wait.html, in ms.
      helpersExample: { formTimeLimit: 3000 },
      // The accounts of examples/helpers-login.html, read by resolveUser():
      // WEBSHIP_USER_EDITOR_PASSWORD would win over the password here.
      users: {
        editor: { username: 'editor', password: 'editor-pass' },
        reviewer: { password: 'reviewer-pass' },
      },
    }),
  }),
};
