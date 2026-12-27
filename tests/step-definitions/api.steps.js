const { Given, When, Then, Before } = require('@cucumber/cucumber');
const assert = require('assert');
const { friendly, sendRequest, excerpt } = require('./webship');

// The API steps talk to an API on its own terms: its own base URL, its own
// authentication and headers. A request is sent outside the browser session
// (no cookie of the browser goes with it), and it follows the HTTPS setting
// of the browser context, so a self-signed or locally issued certificate is
// accepted whenever the browser accepts it.
// Placeholders are replaced in the headers when the request is sent, so a
// header set before its value exists (in a Background, before the response
// that carries it) gets it.
function sendApiRequest(world, method, url, headers, data) {
  const sent = {};
  for (const [name, value] of Object.entries(headers || {})) {
    sent[name] = typeof value === 'string' ? replacePlaceHolder(value) : value;
  }
  return sendRequest(world, { method, url, headers: sent, data, session: false });
}

// Global variables to store API response and request data
let apiResponse = null;
let apiRequestData = null;
let apiHeaders = {};
let baseURL = '';
let authorization = '';
let placeHolders = {};

Before(async function () {
  // Reset API state before each scenario: the base URL too, so a scenario
  // sends its requests where it says, alone or after another one.
  apiResponse = null;
  apiRequestData = null;
  apiHeaders = {};
  baseURL = '';
  authorization = '';
  placeHolders = {};
});

/**
 * Replace the placeholders of the scenario in a text, as plain text: no
 * character of a name or a value has a special meaning ("$1.50", "[id]").
 */
function replacePlaceHolder(string) {
  let text = String(string);
  for (const [key, value] of Object.entries(placeHolders)) {
    if (key) text = text.split(key).join(String(value));
  }
  return text;
}

/**
 * The body of an API response as text: the JSON written out when the body is
 * JSON, the text of the body otherwise.
 */
function responseText(response) {
  return typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
}

/**
 * Find a text in another one, letter case ignored. Returns the match (with
 * its index) or null.
 */
function findText(haystack, needle) {
  return new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').exec(haystack);
}

/**
 * A short excerpt of a text around a position, white space collapsed.
 */
function excerptAround(text, index, length) {
  const start = Math.max(0, index - 60);
  const end = Math.min(text.length, index + length + 60);
  return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ') + (end < text.length ? '…' : '');
}

/**
 * Build the failure of an API assertion for a tester: what was expected and
 * did not hold, what was found, the request the response answers and a hint.
 * No stack.
 */
function apiFailure(message, details) {
  const info = details || {};
  const lines = [message];
  if (info.found !== undefined && info.found !== null) lines.push(`  Found: ${info.found}`);
  if (apiResponse && apiResponse.config) {
    lines.push(`  Request: ${String(apiResponse.config.method || '').toUpperCase()} ${apiResponse.config.url} (answered ${apiResponse.status})`);
  }
  if (info.hint) lines.push(`  Hint: ${info.hint}`);
  return friendly(lines.join('\n'));
}

/**
 * The rows of a two-column table of names and values (headers, body fields).
 * Every row is data, as the examples write the table; a first row that names
 * the columns (| name | value |, | header | value |, | field | value |,
 * | key | value |) is a header row and is left out.
 */
function nameValueRows(table) {
  const rows = table.raw();
  if (rows.length === 0) return rows;
  const [name, value] = rows[0].map((cell) => String(cell || '').trim().toLowerCase());
  const header = /^(?:name|header|header name|field|field name|key)$/.test(name || '')
    && /^(?:value|header value|field value)$/.test(value || '');
  return header ? rows.slice(1) : rows;
}

/**
 * Helper function to prepare URL by replacing placeholders and trimming slashes
 */
function prepareUrl(url) {
  return replacePlaceHolder(url).replace(/^\/+/, '');
}

/**
 * The address a request step sends to: a whole `http(s)://` URL as written,
 * else the path joined to the base URL of the scenario. Without a base URL a
 * path has no address, and the step fails before sending anything.
 */
function apiUrl(endpoint, method) {
  const target = replacePlaceHolder(endpoint);
  if (/^https?:\/\//i.test(target)) return target;
  if (!baseURL) {
    throw friendly([
      `No API base URL is set, so "${target}" has no address.`,
      `  Request: ${method} ${target} (not sent)`,
      `  Hint: set one in the scenario or its Background before the request: Given the API base URL is "https://api.example.com" ("/" for the launch URL of the run), or give the request a whole URL.`,
    ].join('\n'));
  }
  return baseURL + '/' + prepareUrl(endpoint);
}

/**
 * Find a property of a JSON value by its path: a dot path (`data.0.id`,
 * `data[0].id`) or a JSON Pointer (`/data/0/id`, with ~1 for "/" and ~0 for
 * "~"), the form the YAML steps take. Returns where it stopped when a part of
 * the path is missing, written the way the path was written.
 *
 * @param {*} obj
 * @param {string} path
 * @returns {{found: boolean, value: *, missing: string, at: string}}
 */
function resolveJsonPath(obj, path) {
  const pointer = path.startsWith('/');
  const parts = pointer
    ? path.slice(1).split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    : path.replace(/\[(\d+)\]/g, '.$1').split('.').filter((part) => part !== '');
  const label = (count) => (pointer ? '/' + parts.slice(0, count).join('/') : parts.slice(0, count).join('.'));
  let current = obj;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const has = current !== null && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, part);
    if (!has) return { found: false, value: undefined, missing: part, at: i ? label(i) : '' };
    current = current[part];
  }
  return { found: true, value: current, missing: '', at: '' };
}

/**
 * The value at a path of a JSON value, or undefined when a part is missing.
 */
function getNestedProperty(obj, path) {
  return resolveJsonPath(obj, path).value;
}

/**
 * The words that say where a path stopped: the part that is missing and the
 * property that does not have it.
 */
function missingPart(result) {
  return result.at
    ? `"${result.at}" has no "${result.missing}"`
    : `the response has no "${result.missing}" at its top level`;
}

const PATH_HINT = 'name a property with a dot path ("data.0.id", "data[0].id") or a JSON Pointer ("/data/0/id").';

/**
 * A value of a JSON response, written for a failure message.
 */
function shownValue(value) {
  return typeof value === 'string' ? `"${value}"` : excerpt(JSON.stringify(value));
}

/**
 * Adds Basic Authentication header to the next request.
 *
 * Example #1: Given I am authenticating as "admin" with "password123" password
 * Example #2: Given we are authenticating as "user@example.com" with "secret" password
 * Example #3: Given I am authenticating as "api-user" with "pass!word" password
 * Example #4: Given we are authenticating as "reader" with "readonly" password
 * Example #5: Given I am authenticating as "editor@example.com" with "s3cret" password
 *
 */
Given(/^(?:I am|we are) authenticating as "([^"]*)" with "([^"]*)" password$/, function (username, password) {
  delete apiHeaders['Authorization'];
  authorization = Buffer.from(username + ':' + password).toString('base64');
  apiHeaders['Authorization'] = 'Basic ' + authorization;
});

/**
 * Sets a single HTTP request header.
 *
 * Example #1: Given I set header "Content-Type" with value "application/json"
 * Example #2: Given I set header "Authorization" with value "Bearer token123"
 * Example #3: Given I set header "Accept" with value "application/xml"
 * Example #4: Given I set header "Accept" with value "application/json"
 * Example #5: Given we set header "X-Api-Key" with value "abcd-1234"
 * Example #6: Given I set header "User-Agent" with value "test-runner"
 * Example #7: Given we set header "Accept-Language" with value "en-US"
 * Example #8: Given I set header "If-None-Match" with value "etag-xyz"
 *
 */
Given(/^(?:I |we )?set header "([^"]*)" with value "([^"]*)"$/, function (name, value) {
  apiHeaders[name] = replacePlaceHolder(value);
});

/**
 * Set the base URL of the API requests of this scenario. A full URL is used as
 * written; a path is joined to the launch URL of the run (worldParameters
 * launchUrl, which LAUNCH_URL sets). The base URL is reset before every
 * scenario: set it in each scenario, or in a Background.
 *
 * Example #1: Given the API base URL is "https://jsonplaceholder.typicode.com"
 * Example #2: Given I set the API base URL to "https://api.example.com/v1"
 * Example #3: Given the base URL is "http://localhost:3000/api"
 * Example #4: Given the API base URL is "https://un.org/api"
 * Example #5: Given I set the API base URL to "/api/v2"
 * Example #6: Given the base URL is "/webship.co/api"
 * Example #7: Given the API base URL is "http://127.0.0.1:8080"
 *
 */
Given(/^(?:the API base URL is|I set the API base URL to|the base URL is) "([^"]*)"$/, function (url) {
  // Check if the input is a full URL (contains protocol)
  if (url.match(/^https?:\/\//)) {
    baseURL = url.replace(/\/$/, ''); // Remove trailing slash
  } else {
    // A path: joined to the launch URL of the run, as "I am on" joins one.
    const launchUrl = String(this.launchUrl || (this.parameters && this.parameters.launchUrl) || process.env.LAUNCH_URL || 'http://localhost:8080').replace(/\/$/, '');
    baseURL = (launchUrl + '/' + url).replace(/\/+/g, '/').replace(/\/$/, '');
    baseURL = baseURL.replace(':/', '://');
  }
});

/**
 * Set a request header. Alternative syntax.
 *
 * Example #1: Given I set the header "Content-Type" to "application/json"
 * Example #2: Given I set the header "Authorization" to "Bearer token123"
 * Example #3: Given the header "Accept" is "application/json"
 * Example #4: Given we set the header "X-Api-Key" to "abcd-1234"
 * Example #5: Given I set the header "If-Match" to "etag-123"
 * Example #6: Given the header "User-Agent" is "test-runner"
 * Example #7: Given we set the header "Accept-Language" to "en-US"
 * Example #8: Given I set the header "Cache-Control" to "no-cache"
 *
 */
Given(/^(?:I set the header|we set the header|the header) "([^"]*)" (?:to|is) "([^"]*)"$/, function (headerName, headerValue) {
  apiHeaders[headerName] = replacePlaceHolder(headerValue);
});

/**
 * Set multiple headers using a table: one `| name | value |` row per header,
 * every row sent (a first row that names the columns is left out).
 *
 * Example #1: Given I set the following headers:
 *               | Content-Type  | application/json    |
 *               | Authorization | Bearer token123     |
 *               | Accept        | application/json    |
 *
 * Example #2: Given we set the following headers:
 *               | Content-Type    | application/json   |
 *               | X-Api-Key       | abcd-1234          |
 *               | Accept-Language | en-US              |
 *
 * Example #3: Given I set the following headers:
 *               | User-Agent    | test-runner        |
 *               | Cache-Control | no-cache           |
 *               | If-None-Match | etag-xyz           |
 *
 * Example #4: Given we set the following headers:
 *               | Authorization | Bearer {{token}}   |
 *               | Accept        | application/json   |
 *               | X-Request-ID  | req-001            |
 * Example #5: Given I set the following headers:
 *               | Accept        | application/json |
 *               | X-Request-Id  | test-runner-42   |
 */
Given(/^(?:I|we) set the following headers:$/, function (table) {
  nameValueRows(table).forEach(row => {
    apiHeaders[row[0]] = replacePlaceHolder(row[1]);
  });
});

/**
 * Set request body data for POST/PUT requests.
 *
 * Example #1: Given I set the request body to '{"name": "John", "email": "john@example.com"}'
 * Example #2: Given the request body is '{"title": "Test Post", "body": "This is a test"}'
 * Example #3: Given we set the request body to '{"org": "Webship.co", "active": true}'
 * Example #4: Given I set the request body to '{"id": 1, "tags": ["qa","api"]}'
 * Example #5: Given the request body is '{"username": "admin", "password": "secret"}'
 * Example #6: Given we set the request body to '{"email": "hello@un.org"}'
 * Example #7: Given I set the request body to '{"status": "published"}'
 */
Given(/^(?:I set the request body to|we set the request body to|the request body is) '([^']*)'$/, function (jsonData) {
  try {
    const processedData = replacePlaceHolder(jsonData);
    apiRequestData = JSON.parse(processedData);
  } catch (error) {
    throw friendly(`Invalid JSON in request body: ${error.message}`);
  }
});

/**
 * Set request body using a table: one `| field | value |` row per field,
 * every row sent (a first row that names the columns is left out). "true",
 * "false" and numbers are sent as JSON booleans and numbers.
 *
 * Example #1: Given I set the request body with:
 *               | name  | John Doe           |
 *               | email | john@example.com   |
 *               | age   | 30                 |
 *
 * Example #2: Given we set the request body with:
 *               | org     | Webship.co       |
 *               | country | UN               |
 *               | active  | true             |
 *
 * Example #3: Given I set the request body with:
 *               | title    | Hello World     |
 *               | body     | First post      |
 *               | userId   | 1               |
 *
 * Example #4: Given we set the request body with:
 *               | status   | published       |
 *               | priority | 5               |
 *               | featured | false           |
 * Example #5: Given I set the request body with:
 *               | title  | Release notes |
 *               | status | draft         |
 */
Given(/^(?:I|we) set the request body with:$/, function (table) {
  apiRequestData = {};
  nameValueRows(table).forEach(row => {
    let value = replacePlaceHolder(row[1]);
    
    // Try to parse as number or boolean, otherwise keep as string
    if (value === 'true') value = true;
    else if (value === 'false') value = false;
    else if (!isNaN(value) && !isNaN(parseFloat(value))) value = parseFloat(value);
    
    apiRequestData[row[0]] = value;
  });
});

/**
 * Sends HTTP request to specific relative URL.
 *
 * Example #1: When I send a GET request to "/users"
 * Example #2: When we send a POST request to "/posts"
 * Example #3: When I send a PUT request to "/users/1"
 * Example #4: When we send a DELETE request to "/posts/1"
 * Example #5: When I send a GET request to "/posts?userId=1"
 * Example #6: When we send a PATCH request to "/users/42"
 * Example #7: When I send a GET request to "/health"
 * Example #8: When we send a HEAD request to "/users"
 * Example #9: When I send a OPTIONS request to "/api"
 * Example #10: When we send a GET request to "/posts/{{postId}}"
 */
When(/^(?:I |we )?send a ([A-Z]+) request to "([^"]+)"$/, async function (method, endpoint) {
  const url = apiUrl(endpoint, method);
  
  try {
    apiResponse = await sendApiRequest(this, method, url, apiHeaders, apiRequestData);
  } catch (error) {
    throw friendly(`${method} request to "${url}" failed.`, error);
  }
});

/**
 * Sends HTTP request to specific URL with field values from Table.
 *
 * Example #1: When I send a POST request to "/users" with values:
 *               | name  | John Doe         |
 *               | email | john@example.com |
 *               | age   | 30               |
 *
 * Example #2: When we send a POST request to "/users" with values:
 *               | name  | Alice            |
 *               | email | alice@un.org     |
 *               | role  | editor           |
 *
 * Example #3: When I send a PUT request to "/users/1" with values:
 *               | name   | Updated Name    |
 *               | active | true            |
 *
 * Example #4: When we send a POST request to "/posts" with values:
 *               | title  | Welcome         |
 *               | body   | Hello Webship.co|
 *               | userId | 1               |
 * Example #5: When I send a PATCH request to "/users/42" with values:
 *               | status | active |
 */
When(/^(?:I |we )?send a ([A-Z]+) request to "([^"]+)" with values:$/, async function (method, endpoint, table) {
  const url = apiUrl(endpoint, method);
  const fields = {};
  
  const rowsHash = table.rowsHash();
  Object.keys(rowsHash).forEach(key => {
    fields[key] = replacePlaceHolder(rowsHash[key]);
  });
  
  try {
    apiResponse = await sendApiRequest(this, method, url, { ...apiHeaders, 'Content-Type': 'application/json' }, JSON.stringify(fields));
  } catch (error) {
    throw friendly(`${method} request with values to "${url}" failed.`, error);
  }
});

/**
 * Sends HTTP request to specific URL with raw body from PyString.
 *
 * Example #1: When I send a POST request to "/users" with body:
 *               """
 *               {
 *                 "name": "John Doe",
 *                 "email": "john@example.com"
 *               }
 *               """
 *
 * Example #2: When we send a POST request to "/posts" with body:
 *               """
 *               {
 *                 "title": "Hello",
 *                 "body": "World",
 *                 "userId": 1
 *               }
 *               """
 *
 * Example #3: When I send a PUT request to "/users/1" with body:
 *               """
 *               {
 *                 "name": "Updated",
 *                 "org": "Webship.co"
 *               }
 *               """
 *
 * Example #4: When we send a POST request to "/contacts" with body:
 *               """
 *               {
 *                 "email": "info@un.org",
 *                 "subscribe": true
 *               }
 *               """
 * Example #5: When I send a PATCH request to "/posts/1" with body:
 *               """
 *               {
 *                 "status": "published"
 *               }
 *               """
 */
When(/^(?:I |we )?send a ([A-Z]+) request to "([^"]+)" with body:$/, async function (method, endpoint, docString) {
  const url = apiUrl(endpoint, method);
  const body = replacePlaceHolder(docString.trim());

  // Parse JSON if the body looks like JSON, otherwise send as string
  let requestData = body;
  try {
    // Check if it's JSON by trying to parse it
    requestData = JSON.parse(body);
  } catch (error) {
    // If parsing fails, use the raw string
    requestData = body;
  }

  // Set appropriate Content-Type header if not already set
  const headers = { ...apiHeaders };
  if (!headers['Content-Type'] && !headers['content-type']) {
    if (typeof requestData === 'object') {
      headers['Content-Type'] = 'application/json';
    }
  }

  try {
    apiResponse = await sendApiRequest(this, method, url, headers, requestData);
  } catch (error) {
    throw friendly(`${method} request with body to "${url}" failed.`, error);
  }
});

/**
 * Sends HTTP request to specific URL with form data: one `name=value` field
 * per line, split on the first "=" only, so a value keeps every "=" after it
 * (a query string, a base64 token). Blank lines are skipped.
 *
 * Example #1: When I send a POST request to "/login" with form data:
 *               """
 *               username=admin
 *               password=secret
 *               remember=true
 *               """
 *
 * Example #2: When we send a POST request to "/subscribe" with form data:
 *               """
 *               email=hello@un.org
 *               list=newsletter
 *               """
 *
 * Example #3: When I send a POST request to "/contact" with form data:
 *               """
 *               name=Alice
 *               org=Webship.co
 *               message=Hello
 *               """
 *
 * Example #4: When we send a PUT request to "/profile" with form data:
 *               """
 *               name=Updated
 *               country=UN
 *               """
 * Example #5: When I send a POST request to "/search" with form data:
 *               """
 *               q=webship
 *               page=2
 *               """
 */
When(/^(?:I |we )?send a ([A-Z]+) request to "([^"]+)" with form data:$/, async function (method, endpoint, docString) {
  const url = apiUrl(endpoint, method);
  const body = replacePlaceHolder(docString.trim());
  
  // Parse form data: one field per line, split on its first "=".
  const fields = {};
  body.split('\n').forEach(line => {
    const at = line.indexOf('=');
    if (at <= 0) return;
    const key = line.slice(0, at).trim();
    if (key) fields[key] = line.slice(at + 1).trim();
  });
  
  // Convert to URL encoded format
  const formData = Object.keys(fields)
    .map(key => encodeURIComponent(key) + '=' + encodeURIComponent(fields[key]))
    .join('&');
  
  try {
    apiResponse = await sendApiRequest(this, method, url, { ...apiHeaders, 'Content-Type': 'application/x-www-form-urlencoded' }, formData);
  } catch (error) {
    throw friendly(`${method} request with form data to "${url}" failed.`, error);
  }
});

/**
 * Checks that API response has specific status code.
 *
 * Example #1: Then the API response code should be 200
 * Example #2: Then API response code should be 404
 * Example #3: Then the API response code should be 201
 * Example #4: Then API response code should be 204
 * Example #5: Then the API response code should be 400
 * Example #6: Then API response code should be 401
 * Example #7: Then the API response code should be 403
 * Example #8: Then API response code should be 500
 * Example #9: Then the API response code should be 301
 * Example #10: Then API response code should be 302
 */
Then(/^(?:the )?API response code should be (\d+)$/, function (expectedCode) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }

  const expected = parseInt(expectedCode, 10);
  const actual = parseInt(apiResponse.status, 10);
  if (actual === expected) return;
  const body = responseText(apiResponse);
  throw apiFailure(`Expected status code ${expected}, but got ${actual}.`, {
    found: body ? `the body ${excerpt(body, 300)}` : 'an empty body',
    hint: responseCodeHint(this, apiResponse),
  });
});

/**
 * The hint of a response code that is not the one expected: a request that
 * went to another host than the launch URL's says so first (a suite copied
 * from another environment that still sends its requests there), then what
 * the body or the code points at.
 */
function responseCodeHint(world, response) {
  const launch = world && world.parameters && world.parameters.launchUrl;
  let sentHost = '';
  let launchHost = '';
  try { sentHost = new URL(response.config.url).host; } catch { /* not a whole URL */ }
  try { launchHost = new URL(launch).host; } catch { /* no launch URL */ }
  if (sentHost && launchHost && sentHost !== launchHost) {
    return `the request went to ${sentHost}, not to the host of the launch URL (${launchHost}, LAUNCH_URL / worldParameters.launchUrl); check the API base URL of the scenario.`;
  }
  if (response.status >= 500) return 'the server failed to answer the request; its body above and the server log say why.';
  if (response.status === 401 || response.status === 403) return 'the request was refused: check its authentication (the token, the user, the headers of the scenario).';
  if (response.status === 404) return 'nothing answers at that path: check the path and the API base URL of the scenario.';
  return 'check the method, the path, the headers and the body of the request; the body of the response above says what the server made of it.';
}

/**
 * Checks that the body of the last API response contains a text. Letter case
 * does not matter, and placeholders set with `I set placeholder` are replaced
 * in the text first. The negative step reads the body the same way.
 *
 * Example #1: Then the API response should contain "success"
 * Example #2: Then API response should contain "John Doe"
 * Example #3: Then the API response should contain "Webship.co"
 * Example #4: Then API response should contain "UN"
 * Example #5: Then the API response should contain "published"
 * Example #6: Then API response should contain "id"
 * Example #7: Then the API response should contain "email"
 * Example #8: Then API response should contain "hello@un.org"
 * Example #9: Then the API response should contain "{{userId}}"
 */
Then(/^(?:the )?API response should contain "([^"]*)"$/, function (expectedText) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  const body = responseText(apiResponse);
  const text = replacePlaceHolder(expectedText);
  if (!findText(body, text)) {
    throw apiFailure(`The API response does not contain "${text}".`, {
      found: `"${excerpt(body)}"`,
      hint: 'the step looks for the text anywhere in the body of the response, letter case ignored, after replacing the placeholders. For a JSON property, use: the JSON response should have "<path>" equal to "<value>"',
    });
  }
});

/**
 * Checks that the body of the last API response does not contain a text.
 * Letter case does not matter, and placeholders are replaced first, exactly
 * as in the positive step: a text that one finds, the other refuses.
 *
 * Example #1: Then the API response should not contain "error"
 * Example #2: Then API response should not contain "failed"
 * Example #3: Then the API response should not contain "forbidden"
 * Example #4: Then API response should not contain "unauthorized"
 * Example #5: Then the API response should not contain "password"
 * Example #6: Then API response should not contain "secret"
 * Example #7: Then the API response should not contain "exception"
 * Example #8: Then API response should not contain "stack trace"
 * Example #9: Then the API response should not contain "{{apiKey}}"
 */
Then(/^(?:the )?API response should not contain "([^"]*)"$/, function (unexpectedText) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  const body = responseText(apiResponse);
  const text = replacePlaceHolder(unexpectedText);
  const match = findText(body, text);
  if (match) {
    throw apiFailure(`The API response contains "${text}", but it should not.`, {
      found: `"${excerptAround(body, match.index, match[0].length)}"`,
      hint: 'the step looks for the text anywhere in the body of the response, letter case ignored, after replacing the placeholders.',
    });
  }
});

/**
 * Checks that API response body contains JSON from PyString.
 *
 * Example #1: Then the API response should contain json:
 *               """
 *               {
 *                 "name": "John Doe",
 *                 "email": "john@example.com"
 *               }
 *               """
 *
 * Example #2: Then API response should contain json:
 *               """
 *               {
 *                 "org": "Webship.co",
 *                 "active": true
 *               }
 *               """
 *
 * Example #3: Then the API response should contain json:
 *               """
 *               {
 *                 "id": 1,
 *                 "title": "Hello"
 *               }
 *               """
 *
 * Example #4: Then API response should contain json:
 *               """
 *               {
 *                 "email": "hello@un.org"
 *               }
 *               """
 * Example #5: Then the API response should contain json:
 *               """
 *               {
 *                 "status": "published"
 *               }
 *               """
 */
Then(/^(?:the )?API response should contain json:$/, function (docString) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  
  let expectedJson;
  let actualJson;
  
  try {
    expectedJson = JSON.parse(replacePlaceHolder(docString.trim()));
  } catch (error) {
    throw friendly(`Cannot convert expected JSON: ${docString}`);
  }
  
  try {
    actualJson = typeof apiResponse.data === 'string' ? 
      JSON.parse(apiResponse.data) : apiResponse.data;
  } catch (error) {
    throw friendly(`Cannot convert actual response to JSON: ${apiResponse.data}`);
  }
  
  // Check that expected properties exist in actual response and match values
  Object.keys(expectedJson).forEach(key => {
    assert(actualJson.hasOwnProperty(key),
      `Expected property "${key}" not found in response. Actual response: ${JSON.stringify(actualJson, null, 2)}`);
    assert.deepStrictEqual(actualJson[key], expectedJson[key],
      `Property "${key}" mismatch. Expected: ${expectedJson[key]}, Actual: ${actualJson[key]}`);
  });
});

/**
 * Alternative syntax for JSON property verification. The property is named by
 * a dot path (`user.role`, `data[0].id`) or a JSON Pointer (`/user/role`).
 *
 * Example #1: Then the JSON response should have "name" equal to "John Doe"
 * Example #2: Then the API response should have "id" equal to 1
 * Example #3: Then the JSON property "active" should be true
 * Example #4: Then the JSON response should have "org" equal to "Webship.co"
 * Example #5: Then the API response should have "email" equal to "hello@un.org"
 * Example #6: Then the JSON property "count" should be 42
 * Example #7: Then the JSON response should have "user.role" equal to "admin"
 * Example #8: Then the JSON property "published" should be false
 * Example #9: Then the JSON response should have "/data/0/type" equal to "articles"
 */
Then(/^(?:the JSON response should have|the API response should have|the JSON property) "([^"]*)" (?:equal to|should be) (.+)$/, function (propertyPath, expectedValue) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  
  // Replace placeholders in expected value first
  const processedExpectedValue = replacePlaceHolder(expectedValue);

  // Parse expected value (remove quotes if string, parse numbers/booleans)
  let parsedExpectedValue = processedExpectedValue;
  if (processedExpectedValue.startsWith('"') && processedExpectedValue.endsWith('"')) {
    parsedExpectedValue = processedExpectedValue.slice(1, -1);
  } else if (processedExpectedValue === 'true') {
    parsedExpectedValue = true;
  } else if (processedExpectedValue === 'false') {
    parsedExpectedValue = false;
  } else if (!isNaN(processedExpectedValue) && !isNaN(parseFloat(processedExpectedValue))) {
    parsedExpectedValue = parseFloat(processedExpectedValue);
  }
  
  // Get the actual value from response
  const result = resolveJsonPath(apiResponse.data, propertyPath);
  if (!result.found) {
    throw apiFailure(`The JSON response has no "${propertyPath}": ${missingPart(result)}.`, {
      hint: PATH_HINT,
    });
  }
  if (result.value !== parsedExpectedValue) {
    throw apiFailure(`The JSON response has "${propertyPath}" equal to ${shownValue(result.value)}, not ${shownValue(parsedExpectedValue)}.`, {
      hint: 'a value in quotes is compared as text; true, false and a number without quotes as JSON booleans and numbers.',
    });
  }
});

/**
 * Verify a JSON property exists, named by a dot path or a JSON Pointer.
 * A property that is there with `null` or `""` passes: to check that it holds
 * a value, use `the JSON property "…" should have a value`.
 *
 * Example #1: Then the JSON response should have property "id"
 * Example #2: Then the API response should contain property "user.email"
 * Example #3: Then the JSON response should have property "title"
 * Example #4: Then the API response should contain property "data"
 * Example #5: Then the JSON response should have property "user.org"
 * Example #6: Then the API response should contain property "meta.total"
 * Example #7: Then the JSON response should have property "createdAt"
 * Example #8: Then the API response should contain property "links.self"
 * Example #9: Then the JSON response should have property "/links/self"
 */
Then(/^(?:the JSON response should have property|the API response should contain property) "([^"]*)"$/, function (propertyPath) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  
  const result = resolveJsonPath(apiResponse.data, propertyPath);
  if (!result.found) {
    throw apiFailure(`The JSON response has no "${propertyPath}": ${missingPart(result)}.`, {
      hint: PATH_HINT,
    });
  }
});

/**
 * Verify a JSON property does not exist, named by a dot path or a JSON
 * Pointer.
 *
 * Example #1: Then the JSON response should not have property "password"
 * Example #2: Then the API response should not contain property "secret"
 * Example #3: Then the JSON response should not have property "token"
 * Example #4: Then the API response should not contain property "apiKey"
 * Example #5: Then the JSON response should not have property "user.password"
 * Example #6: Then the API response should not contain property "internal"
 * Example #7: Then the JSON response should not have property "debug"
 * Example #8: Then the API response should not contain property "stack"
 * Example #9: Then the JSON response should not have property "/user/password"
 */
Then(/^(?:the JSON response should not have property|the API response should not contain property) "([^"]*)"$/, function (propertyPath) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  
  const result = resolveJsonPath(apiResponse.data, propertyPath);
  if (result.found) {
    throw apiFailure(`The JSON response has "${propertyPath}", but it should not.`, {
      found: shownValue(result.value),
      hint: PATH_HINT,
    });
  }
});

/**
 * Verify a JSON property has a value: it is there and it is not `null`, an
 * empty text (`""`), an empty list (`[]`) or an empty object (`{}`). `false`
 * and `0` are values. The `not` form passes when the property is missing or
 * has one of those empty values. The path is a dot path or a JSON Pointer, as
 * in the other property steps.
 *
 * `the JSON response should have property "…"` only checks that the key is
 * there, `null` included; this is the step that tells a PATCH that kept a
 * field from one that emptied it.
 *
 * Example #1: Then the JSON property "description" should have a value
 * Example #2: Then the JSON property "data.0.attributes.title" should have a value
 * Example #3: And the JSON property "/user/email" should have a value
 * Example #4: Then the JSON property "deletedAt" should not have a value
 * Example #5: And the JSON property "errors" should not have a value
 * Example #6: Then the JSON property "items[0].id" should have a value
 */
Then(/^the JSON property "([^"]*)" should (not )?have a value$/, function (propertyPath, not) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  const result = resolveJsonPath(apiResponse.data, propertyPath);
  const empty = !result.found || isEmptyValue(result.value);
  if (!not && empty) {
    if (!result.found) {
      throw apiFailure(`The JSON response has no "${propertyPath}": ${missingPart(result)}.`, { hint: PATH_HINT });
    }
    throw apiFailure(`The JSON property "${propertyPath}" has no value: it is ${shownValue(result.value)}.`, {
      hint: 'null, an empty text, an empty list and an empty object count as no value; false and 0 are values.',
    });
  }
  if (not && !empty) {
    throw apiFailure(`The JSON property "${propertyPath}" has a value, but it should not.`, {
      found: shownValue(result.value),
      hint: 'the not form passes when the property is missing, null, an empty text, an empty list or an empty object.',
    });
  }
});

/**
 * Whether a JSON value counts as no value: null, "", [] or {}.
 */
function isEmptyValue(value) {
  if (value === null || value === undefined || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

/**
 * Verify the response is valid JSON.
 *
 * Two equivalent phrasings.
 *
 * Example #1: Then the response should be valid JSON
 * Example #2: Then the API response should be valid JSON
 * Example #3: And the response should be valid JSON
 * Example #4: When I send a GET request to "/api/users"
 *               Then the API response should be valid JSON
 * Example #5: When I send a POST request to "/api/orders"
 *               Then the response should be valid JSON
 */
Then(/^(?:the response should be valid JSON|the API response should be valid JSON)$/, function () {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  
  assert(typeof apiResponse.data === 'object' && apiResponse.data !== null,
    'Response should be valid JSON');
});

/**
 * Verify a header of the last API response. "should be" compares the whole
 * value (white space around it trimmed); "should contain" looks for a part of
 * it. The header name is matched in any letter case.
 *
 * Example #1: Then the response header "Content-Type" should be "application/json; charset=utf-8"
 * Example #2: Then the header "Cache-Control" should contain "no-cache"
 * Example #3: Then the response header "Content-Type" should contain "charset=utf-8"
 * Example #4: Then the header "X-Powered-By" should be "Webship.co"
 * Example #5: Then the response header "ETag" should contain "etag"
 * Example #6: Then the header "Location" should contain "/users/1"
 * Example #7: Then the response header "Access-Control-Allow-Origin" should be "*"
 * Example #8: Then the header "Content-Length" should be "0"
 */
Then(/^(?:the response header|the header) "([^"]*)" should (be|contain) "([^"]*)"$/, function (headerName, verb, expectedValue) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }

  const actualValue = apiResponse.headers[headerName.toLowerCase()];
  if (actualValue === undefined || actualValue === null) {
    throw apiFailure(`The API response has no "${headerName}" header.`, {
      found: `the headers ${Object.keys(apiResponse.headers).join(', ') || 'none'}`,
      hint: 'check the name of the header; the step reads the headers of the last API response.',
    });
  }
  const actual = String(actualValue).trim();
  const expected = replacePlaceHolder(expectedValue).trim();
  if (verb === 'be' && actual !== expected) {
    throw apiFailure(`The response header "${headerName}" is "${actual}", not "${expected}".`, {
      hint: actual.includes(expected)
        ? `"should be" compares the whole value. For a part of it, use: the response header "${headerName}" should contain "${expected}"`
        : '"should be" compares the whole value, letter case included.',
    });
  }
  if (verb === 'contain' && !actual.includes(expected)) {
    throw apiFailure(`The response header "${headerName}" does not contain "${expected}".`, {
      found: `"${actual}"`,
      hint: '"should contain" looks for a part of the value, letter case included.',
    });
  }
});

/**
 * Prints the most recent API response body to stdout for debugging.
 *
 * Strip before merging — this is a developer aid only.
 *
 * Example #1: Then print API response
 * Example #2: When I send a GET request to "/api/users"
 *               Then print API response
 * Example #3: And print API response
 * Example #4: When I send a POST request to "/api/login"
 *               Then the API response code should be 200
 *               And print API response
 * Example #5: When I send a DELETE request to "/api/orders/1"
 *               Then print API response
 */
Then(/^print API response$/, function () {
  if (!apiResponse) {
    console.log('No API response available');
    return;
  }
  
  console.log(`${apiResponse.config.method.toUpperCase()} ${apiResponse.config.url} => ${apiResponse.status}:`);
  console.log(typeof apiResponse.data === 'string' ? apiResponse.data : JSON.stringify(apiResponse.data, null, 2));
});

/**
 * Verify the last API response has, or has not, a header, whatever its value.
 * The name is matched in any letter case. To check the value, use
 * `the response header "X" should be "Y"` or `should contain "Y"`.
 *
 * Example #1: Then the API response should contain the header "ETag"
 * Example #2: Then the API response should contain the header "Location"
 * Example #3: Then API response should contain the header "Content-Type"
 * Example #4: Then the API response should not contain the header "X-Powered-By"
 * Example #5: Then the API response should not contain the header "Server"
 * Example #6: And API response should not contain the header "Set-Cookie"
 */
Then(/^(?:the )?API response should( not)? contain the header "([^"]*)"$/, function (notCase, headerName) {
  if (!apiResponse) {
    throw friendly('No API response available. Make sure to send a request first.');
  }
  const wanted = headerName.trim().toLowerCase();
  const names = Object.keys(apiResponse.headers || {});
  const present = names.some((name) => name.toLowerCase() === wanted);
  if (!notCase && !present) {
    throw apiFailure(`The API response has no "${headerName}" header.`, {
      found: `the headers ${names.join(', ') || 'none'}`,
      hint: 'check the name of the header; the step reads the headers of the last API response, in any letter case.',
    });
  }
  if (notCase && present) {
    throw apiFailure(`The API response has the header "${headerName}", but it should not.`, {
      found: `"${headerName}: ${apiResponse.headers[wanted]}"`,
      hint: 'the step reads the headers of the last API response, in any letter case, whatever their value.',
    });
  }
});

/**
 * Sets placeholder for replacement in URLs, requests, and responses.
 *
 * Example #1: Given I set placeholder "{{userId}}" to "123"
 * Example #2: Given we set placeholder "{{token}}" to "abcd-1234"
 * Example #3: Given I set placeholder "{{postId}}" to "42"
 * Example #4: Given we set placeholder "{{org}}" to "Webship.co"
 * Example #5: Given I set placeholder "{{email}}" to "hello@un.org"
 * Example #6: Given we set placeholder "{{apiKey}}" to "secret-xyz"
 * Example #7: Given I set placeholder "{{version}}" to "v2"
 * Example #8: Given we set placeholder "{{locale}}" to "en-US"
 */
Given(/^(?:I|we) set placeholder "([^"]*)" to "([^"]*)"$/, function (placeholder, value) {
  placeHolders[placeholder] = value;
});

/**
 * Save a JSON property of the last API response as a placeholder, to carry a
 * value the API returned (a token, the id of a new record) into the URLs,
 * headers and bodies of the next requests and into the checks. The property
 * is named the way the other JSON property steps name it.
 *
 * Example #1: When I save the JSON property "token" as placeholder "{{token}}"
 * Example #2: When we save the JSON property "id" as placeholder "{{postId}}"
 * Example #3: And I save the JSON property "data.0.id" as placeholder "{{articleId}}"
 * Example #4: When I save the JSON property "user.email" as placeholder "{{email}}"
 * Example #5: Then I save the JSON property "meta.total" as placeholder "{{total}}"
 *               And I send a GET request to "/items?count={{total}}"
 */
When(/^(I |we )*save the JSON property "([^"]*)" as placeholder "([^"]*)"$/, function (pronoun, propertyPath, placeholder) {
  if (!apiResponse) {
    throw friendly({
      action: `save the JSON property "${propertyPath}" as placeholder "${placeholder}"`,
      cause: 'no API response yet',
      hint: 'send a request first: When I send a GET request to "/path"',
    });
  }
  const value = getNestedProperty(apiResponse.data, propertyPath);
  if (value === undefined) {
    throw apiFailure(`The JSON response has no "${propertyPath}" to save as placeholder "${placeholder}".`, {
      found: `"${excerpt(responseText(apiResponse))}"`,
      hint: 'name the property the way the JSON property steps do: "token", "data.0.id".',
    });
  }
  placeHolders[placeholder] = typeof value === 'string' ? value : JSON.stringify(value);
});

// The state of the API steps for a custom step: the last response and the
// placeholders of the scenario.
/**
 * Set a header for the requests the API steps send after it in the scenario,
 * the way `I set the header "…" to "…"` sets one: placeholders in the value
 * are replaced when a request is sent, and the next scenario starts without
 * it. A header of the same name in another letter case is replaced. A value
 * of null or undefined removes the header.
 *
 * For a pack's own step, as a sign-in that signs the requests of the steps
 * that follow: api.setHeader('Authorization', `Bearer ${token}`).
 */
function setHeader(name, value) {
  const key = String(name == null ? '' : name).trim();
  if (!key) throw new Error('setHeader needs the name of a header.');
  for (const existing of Object.keys(apiHeaders)) {
    if (existing.toLowerCase() === key.toLowerCase()) delete apiHeaders[existing];
  }
  if (value === null || value === undefined) return;
  apiHeaders[key] = String(value);
}

module.exports = {
  getApiResponse: () => apiResponse,
  setPlaceholder: (name, value) => { placeHolders[name] = String(value); },
  getPlaceholder: (name) => placeHolders[name],
  setHeader,
  replacePlaceHolder,
  getNestedProperty,
};