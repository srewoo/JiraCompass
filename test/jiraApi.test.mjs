import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    JiraError, ERROR_TYPES, fetchJiraTickets, fetchJiraTicket, jiraRequest, fetchIssueChangelog, validateJql,
} from '../src/jiraApi.js';

// Fake fetch: `routes` maps a URL substring to a handler returning { status, body } (body: object or raw string).
let requests;
const respond = ({ status = 200, body = {} }) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});
function installFetch(routes) {
    globalThis.fetch = async (url, opts = {}) => {
        requests.push({ url, ...opts });
        const match = Object.keys(routes).find(k => url.includes(k));
        if (!match) throw new Error(`unexpected request ${url}`);
        const r = routes[match];
        return respond(typeof r === 'function' ? await r(url, opts) : r);
    };
}

// getFieldMap caches per site, so each test uses its own site URL.
let site = 0;
const creds = () => ({ jiraUrl: `https://t${++site}.atlassian.net/`, email: 'a@b.c', token: 'tok' });
const FIELDS = { '/rest/api/3/field': { body: [{ id: 'customfield_10028', name: 'Story Points' }] } };

beforeEach(() => { requests = []; });

test('HTTP errors map to typed JiraErrors', async () => {
    const cases = [
        [401, '', ERROR_TYPES.AUTH, /Authentication failed/],
        [403, '', ERROR_TYPES.PERMISSION, /Permission denied/],
        [429, '', ERROR_TYPES.API_LIMIT, /rate limit/],
        [404, '', ERROR_TYPES.INVALID_INPUT, /Ticket not found/],
    ];
    for (const [status, body, type, msg] of cases) {
        installFetch({ ...FIELDS, '/rest/api/3/issue/': { status, body } });
        const c = creds();
        await assert.rejects(fetchJiraTicket({ ...c, ticketKey: 'ABC-1' }), (e) => {
            assert.ok(e instanceof JiraError, `${status} gives a JiraError`);
            assert.equal(e.type, type);
            assert.match(e.message, msg);
            assert.equal(e.details.status, status);
            return true;
        });
    }
});

test('404 without a ticket key, and Jira error bodies, produce readable messages', async () => {
    installFetch({ '/rest/x': { status: 404, body: '' } });
    await assert.rejects(jiraRequest(creds(), '/rest/x'), /Resource not found/);

    installFetch({ '/rest/x': { status: 400, body: { errorMessages: ['Bad JQL'], errors: { summary: 'required' } } } });
    await assert.rejects(jiraRequest(creds(), '/rest/x'), (e) => e.type === ERROR_TYPES.UNKNOWN && e.message === 'Bad JQL, summary: required');

    installFetch({ '/rest/x': { status: 502, body: '<html>Bad gateway</html>' } });
    await assert.rejects(jiraRequest(creds(), '/rest/x'), /Jira API error: 502 - <html>Bad gateway/);
});

test('network failures become NETWORK errors; other exceptions pass through', async () => {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(jiraRequest(creds(), '/rest/x'), (e) => e instanceof JiraError && e.type === ERROR_TYPES.NETWORK);
    globalThis.fetch = async () => { throw new RangeError('boom'); };
    await assert.rejects(jiraRequest(creds(), '/rest/x'), (e) => e instanceof RangeError);
});

test('missing credentials fail before any request', async () => {
    installFetch({});
    await assert.rejects(jiraRequest({ jiraUrl: 'https://x', email: '', token: 't' }, '/rest/x'), (e) => e.type === ERROR_TYPES.INVALID_INPUT && e.details.missing.email);
    await assert.rejects(fetchJiraTickets({ jiraUrl: '', email: 'a', token: 't', jql: 'x' }), (e) => e.type === ERROR_TYPES.INVALID_INPUT);
    assert.equal(requests.length, 0);
});

const page = (from, n, extra) => ({ body: { issues: Array.from({ length: n }, (_, i) => ({ key: `P-${from + i}`, fields: { customfield_10028: 3 } })), ...extra } });

test('search follows nextPageToken until isLast and aliases site story points', async () => {
    const pages = [page(0, 100, { nextPageToken: 'tok/1', isLast: false }), page(100, 100, { nextPageToken: 'tok 2', isLast: false }), page(200, 7, { isLast: true })];
    installFetch({ ...FIELDS, '/search/jql': () => pages.shift() });
    const c = creds();
    const issues = await fetchJiraTickets({ ...c, jql: 'project = "P" ORDER BY created' });
    assert.equal(issues.length, 207);
    assert.equal(issues[206].key, 'P-206');
    assert.equal(issues[0].fields.storyPoints, 3, 'site story points field copied to fields.storyPoints');

    const searches = requests.filter(r => r.url.includes('/search/jql'));
    assert.equal(searches.length, 3);
    assert.ok(searches[0].url.startsWith(`${c.jiraUrl.replace(/\/$/, '')}/rest/api/3/search/jql?jql=project%20%3D%20%22P%22`), 'trailing slash removed, JQL encoded');
    assert.ok(searches[0].url.includes('customfield_10028'), 'discovered field requested');
    assert.ok(!searches[0].url.includes('nextPageToken'));
    assert.ok(searches[1].url.endsWith('&nextPageToken=tok%2F1'));
    assert.ok(searches[2].url.endsWith('&nextPageToken=tok%202'));
    assert.match(searches[0].headers.Authorization, /^Basic /);
});

test('search stops paging once the limit is reached', async () => {
    installFetch({ ...FIELDS, '/search/jql': (url) => (assert.ok(url.includes('maxResults=30')), page(0, 30, { nextPageToken: 'more', isLast: false })) });
    const issues = await fetchJiraTickets({ ...creds(), jql: 'x', limit: 30 });
    assert.equal(issues.length, 30);
    assert.equal(requests.filter(r => r.url.includes('/search/jql')).length, 1);
});

test('search uses the cache when given one', async () => {
    const store = new Map();
    const cache = { get: (k) => store.get(k), set: (k, v) => store.set(k, v) };
    installFetch({ ...FIELDS, '/search/jql': page(0, 2, { isLast: true }) });
    const c = creds();
    await fetchJiraTickets({ ...c, jql: 'x', cache });
    const before = requests.length;
    const again = await fetchJiraTickets({ ...c, jql: 'x', cache });
    assert.equal(again.length, 2);
    assert.equal(requests.length, before);
});

test('jiraRequest sends JSON bodies, returns null on 204, and leaves FormData alone', async () => {
    installFetch({ '/json': { body: { ok: 1 } }, '/empty': { status: 204, body: '' }, '/form': { body: {} } });
    const c = creds();
    assert.deepEqual(await jiraRequest(c, '/json', { method: 'POST', body: { a: 1 } }), { ok: 1 });
    assert.equal(requests[0].headers['Content-Type'], 'application/json');
    assert.equal(requests[0].body, '{"a":1}');
    assert.equal(await jiraRequest(c, '/empty', { method: 'DELETE' }), null);
    const form = new FormData();
    form.append('f', 'x');
    await jiraRequest(c, '/form', { method: 'POST', body: form });
    assert.equal(requests[2].headers['Content-Type'], undefined, 'browser sets the multipart boundary');
    assert.equal(requests[2].body, form);
});

test('changelog pages until isLast; validateJql returns parser errors', async () => {
    const pages = [{ body: { values: [{ id: 1 }, { id: 2 }], isLast: false } }, { body: { values: [{ id: 3 }], isLast: true } }];
    installFetch({ '/changelog': () => pages.shift(), '/jql/parse': { body: { queries: [{ errors: ['Field x does not exist'] }] } } });
    const c = creds();
    assert.deepEqual((await fetchIssueChangelog(c, 'A-1')).map(h => h.id), [1, 2, 3]);
    assert.ok(requests[1].url.includes('startAt=100'));
    assert.deepEqual(await validateJql(c, 'x = 1'), ['Field x does not exist']);
});
