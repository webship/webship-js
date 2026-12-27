# API Testing

Webship-js scenarios can talk to an HTTP API directly without leaving the cucumber-js runtime. Every request is sent with Playwright's request API and follows the HTTPS setting of the browser context (`ignoreHTTPSErrors` in `playwright.config.ts`), so a site served with a self-signed or locally issued certificate answers these steps the same way it answers the browser.

There are two families of steps, and they differ in one point:

| Steps | Sent | Cookies of the browser |
| --- | --- | --- |
| `I send a REST "<method>" request to "<url>"` (`rest.steps.js`) | through the browser context | shared: a UI login can be followed by REST-level assertions in the same scenario |
| `I send a <METHOD> request to "<endpoint>"` (`api.steps.js`) | outside the browser session | not sent, and none comes back into the browser: the request carries only the base URL, the authentication and the headers the scenario set |

## Setting headers and base URL

```gherkin
Given the API base URL is "https://api.example.com"
 And I set the header "Authorization" to "Bearer abc123"
 And I set the following headers:
   | X-Request-ID | test-123          |
   | Accept       | application/json  |
```

The base URL, like the headers, the body and the placeholders, belongs to the scenario that sets it: it is reset before every scenario, so set it in each scenario or in a `Background`. A path (`"/"`, `"/api/v2"`) is joined to the launch URL of the run (`worldParameters.launchUrl`, which `LAUNCH_URL` sets), the way `I am on "…"` joins one. A request step given a whole URL (`When I send a GET request to "https://api.example.com/users"`) sends it as written; a request to a path in a scenario that set no base URL fails at once and says so.

## Sending requests

```gherkin
When I send a GET request to "/users"
When I send a POST request to "/users" with body:
  """
  {"name": "Alice", "email": "alice@example.com"}
  """
When I send a PUT request to "/users/1" with form data:
  """
  name=Alice
  role=admin
  redirect=/account?tab=profile
  """
```

A body given in a Doc String goes out as written, whatever the `Content-Type`: under `application/json` a body that is not valid JSON (`{not valid json}`) reaches the server as it is, so a test of the API's answer to a malformed body sends one.

Form data takes one `name=value` field per line. Each line is split on its first `=`, so a value keeps the `=` it holds (`redirect=/account?tab=profile` sends `/account?tab=profile`).

## Asserting responses

```gherkin
Then the API response code should be 200
 And the API response should contain "Alice"
 And the API response should not contain "<script>"
 And the response header "content-type" should contain "json"
 And the API response should contain the header "ETag"
 And the API response should not contain the header "X-Powered-By"
 And the response should be valid JSON
 And the JSON property "user.name" should be "Alice"
 And the JSON response should have property "user.id"
 And the JSON response should not have property "password"
 And the JSON property "user.email" should have a value
 And the JSON property "user.deletedAt" should not have a value
```

A response code that is not the one expected fails with the request that was answered (its method and whole URL), the start of the body the server sent and a hint; a request that went to another host than the launch URL's says so, the usual sign of a suite still pointed at another environment.

The JSON property steps name a property by a dot path (`user.name`, `orders.0.status`, `orders[0].status`) or by a JSON Pointer (`/user/name`, `/orders/0/status`), the form the YAML steps take. When a part of the path is missing, the failure says which one and where the path stopped.

`the JSON response should have property "…"` checks that the key is there, so it passes on `null`. `the JSON property "…" should have a value` checks that it holds one: it fails on a missing key, `null`, `""`, `[]` and `{}`, while `false` and `0` are values. Its `not` form passes on a missing key or one of those empty values. After a PATCH it tells a field that was kept from one the update emptied.

`the API response should contain "…"` and `the API response should not contain "…"` read the body of the response the same way: the text is looked for anywhere in it, letter case ignored, after the placeholders set with `I set placeholder` are replaced. A text one of them finds, the other refuses. A failure names the request the response answers.

`the response header "<name>" should be "<value>"` compares the whole value of the header (white space around it trimmed), and `should contain "<text>"` looks for a part of it; the header name is matched in any letter case. A server that sends `application/json; charset=utf-8` passes `should contain "application/json"`, not `should be "application/json"`.

## Combining UI and API

```gherkin
Scenario: Order placed via UI shows up in API
  Given I restore the auth state from "tests/auth/customer.json"
   And I am on "/cart"
  When I press "Place Order"
   And I wait until the URL contains "/orders/"
  When I send a GET request to "/api/orders?latest=1"
  Then the API response code should be 200
   And the JSON property "orders.0.status" should be "Pending"
```

## Date placeholders

API bodies often need fresh dates. Use `[relative:OFFSET#FORMAT]` tokens — they're resolved before the request is sent:

```gherkin
Given I set the request body to '{"start": "[relative:now#YYYY-MM-DD]", "end": "[relative:+7 days#YYYY-MM-DD]"}'
When I send a POST request to "/api/bookings"
Then the API response code should be 201
```

## Other request shapes

Use a data-table when the body is a flat key/value map:

```gherkin
When I send a POST request to "/users" with values:
  | name  | Alice                |
  | email | alice@example.com    |
```

The tables of `with values:`, `I set the request body with:` and `I set the following headers:` send every row, the first one included. A first row that names the columns (`| name | value |`, `| header | value |`, `| field | value |`) is a header row and is left out.

Assert against an exact JSON shape with a doc string:

```gherkin
Then the API response should contain json:
  """
  {"id": 1, "name": "Alice"}
  """
```

Substitute placeholders set in the scenario or saved from an earlier response:

```gherkin
Given I set placeholder "{{userId}}" to "42"
When I send a GET request to "/users/{{userId}}"

When I send a POST request to "/login" with body:
  """
  {"username": "editor", "password": "{{password}}"}
  """
 And I save the JSON property "token" as placeholder "{{token}}"
 And I set the header "Authorization" to "Bearer {{token}}"
 And I send a GET request to "/me"
```

`I save the JSON property "<path>" as placeholder "<name>"` names the property the way the JSON property steps do. Placeholders are replaced as plain text in URLs, headers (when the request is sent, so a header set in a `Background` gets a value saved later), bodies and the checks.

A custom step reaches the same state through the exports of `api.steps.js`:

```js
const api = require('webship-js/tests/step-definitions/api.steps');

Then('the saved token is not empty', function () {
  if (!api.getPlaceholder('{{token}}')) throw new Error('no token was saved');
});
// Also: api.getApiResponse(), api.setPlaceholder(name, value),
// api.setHeader(name, value), api.replacePlaceHolder(text),
// api.getNestedProperty(object, path).
```

`api.setHeader(name, value)` sets a header for the requests the API steps send after it in the scenario, as `I set the header "…" to "…"` does. Placeholders in the value are replaced when a request is sent, and the next scenario starts without the header. A header of the same name in another letter case is replaced, and `null` removes it. A pack's sign-in step can use it to sign the requests of the built-in steps that follow:

```js
const api = require('webship-js/tests/step-definitions/api.steps');

Given('I have a token for {string}', async function (user) {
  const token = await signIn(user);            // the pack's own way to get a token
  api.setHeader('Authorization', `Bearer ${token}`);
});
```

It applies to the API steps of `api.steps.js`; the short-form REST steps below keep their own headers.

For HTTP basic auth on the next page navigation, see also `path.steps.js`:

```gherkin
Given the basic authentication with the username "admin" and the password "secret"
```

The step keeps the scenario's browser context, with its cookies, a running video, the request log and the smart waits, and sends the credentials only to the origin of the launch URL.

## Short-form REST steps

A parallel short-form lives in `rest.steps.js` for quick smoke tests. A path is joined to the launch URL, an absolute URL is requested as written, and the request goes through the browser context: it shares the session cookies and the HTTPS setting of the page.

```gherkin
Given a REST header "Authorization" with value "Bearer abc123"
When I send a REST "GET" request to "/api/users"
Then the REST response status code should be 200
 And the REST response should contain "Alice"
```

## Print response (debugging only)

```gherkin
Then print API response
```

Outputs status, headers, and body to stdout. Strip before committing.
