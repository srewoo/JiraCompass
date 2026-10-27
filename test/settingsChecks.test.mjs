import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jiraFormProblem, testJira, testAI, testStorage, testAll, refreshIntervalProblem } from '../src/settingsChecks.js';

const good = { jiraUrl: 'https://acme.atlassian.net', email: 'a@acme.com', token: 't' };

test('Jira form problems are caught before any request', () => {
    assert.equal(jiraFormProblem(good), null);
    assert.equal(jiraFormProblem({ ...good, jiraUrl: 'https://acme.atlassian.net/' }), null, 'trailing slash is fine');
    assert.match(jiraFormProblem({ ...good, token: '' }), /Enter the Jira URL/);
    assert.match(jiraFormProblem({ ...good, jiraUrl: 'acme.atlassian.net' }), /not valid/);
    assert.match(jiraFormProblem({ ...good, jiraUrl: 'http://acme.atlassian.net' }), /https/);
    assert.match(jiraFormProblem({ ...good, jiraUrl: 'https://jira.acme.com' }), /Jira Cloud/);
    assert.equal(jiraFormProblem({ ...good, jiraUrl: 'https://acme.atlassian.net/jira/your-work' }), 'Use only the site address: https://acme.atlassian.net');
    assert.match(jiraFormProblem({ ...good, email: 'dana' }), /email/);
});

test('testJira reports who you are connected as, or the Jira error', async () => {
    const seen = [];
    globalThis.fetch = async (url, opts) => {
        seen.push({ url, opts });
        const status = opts.headers.Authorization.endsWith(btoa('a@acme.com:t')) ? 200 : 401;
        return { ok: status === 200, status, json: async () => ({ displayName: 'Dana Q' }), text: async () => '' };
    };
    assert.deepEqual(await testJira(good), { ok: true, message: 'Connected to acme.atlassian.net as Dana Q.' });
    assert.equal(seen[0].url, 'https://acme.atlassian.net/rest/api/3/myself');
    const bad = await testJira({ ...good, token: 'wrong' });
    assert.equal(bad.ok, false);
    assert.match(bad.message, /Authentication failed/);
    seen.length = 0;
    assert.equal((await testJira({ ...good, jiraUrl: 'https://jira.acme.com' })).ok, false);
    assert.equal(seen.length, 0, 'no request for an unsupported host');
});

test('testAI sends one short prompt with the panel values and reports the reply or error', async () => {
    let call;
    const llm = async (prompt, opts) => { call = { prompt, opts }; return { response: ' OK \n' }; };
    let t = 0;
    const now = () => (t += 1500);
    const r = await testAI({ provider: 'OpenAI', model: 'gpt-4.1', openAIApiKey: 'k', temperature: 0.2, topP: 0.9 }, { llm, now });
    assert.deepEqual(r, { ok: true, message: 'OpenAI gpt-4.1 replied in 1.5s: "OK"' });
    assert.equal(call.opts.tokenSize, 1024);
    assert.deepEqual(call.opts.sampling, { temperature: 0.2, topP: 0.9 });
    assert.equal(call.opts.openAIApiKey, 'k');

    const failing = await testAI({ provider: 'Claude' }, { llm: async () => { throw new Error('Invalid Claude API key'); } });
    assert.deepEqual(failing, { ok: false, message: 'Invalid Claude API key' });
    assert.match((await testAI({ provider: 'Gemini', model: '' }, { llm })).message, /^Gemini gemini-2\.5-flash replied/, 'blank model shows the default it resolves to');
});

const fakeChrome = ({ readBack } = {}) => {
    const data = {};
    return {
        runtime: {},
        storage: {
            local: {
                set: (o, cb) => { Object.assign(data, o); cb(); },
                get: (k, cb) => cb(readBack ?? { [k[0]]: data[k[0]] }),
                remove: (k, cb) => { delete data[k]; cb(); },
            },
            sync: { QUOTA_BYTES: 102400, getBytesInUse: (_, cb) => cb(2048) },
        },
    };
};

test('testStorage round-trips a probe value and reports sync usage', async () => {
    assert.deepEqual(await testStorage(fakeChrome()), { ok: true, message: 'Storage works. Synced settings use 2.0 KB of 100 KB.' });
    assert.equal((await testStorage(fakeChrome({ readBack: {} }))).ok, false);
    assert.equal((await testStorage(undefined)).ok, false);
});

test('testAll lists every check and passes only when all pass', async () => {
    assert.equal(refreshIntervalProblem(0), null);
    assert.ok(refreshIntervalProblem(1.5));
    assert.ok(refreshIntervalProblem(2000));
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ displayName: 'Dana' }), text: async () => '' });
    const deps = { llm: async () => 'OK', chromeApi: fakeChrome() };
    const all = await testAll({ ...good, provider: 'Ollama', model: 'qwen2.5', refreshInterval: 15 }, deps);
    assert.equal(all.ok, true);
    assert.deepEqual(all.message.split('\n').map(l => l.split(':')[0]), ['✓ Jira', '✓ AI', '✓ Storage', '✓ Refresh interval']);
    const bad = await testAll({ ...good, provider: 'Ollama', refreshInterval: -1 }, deps);
    assert.equal(bad.ok, false);
    assert.match(bad.message, /✗ Refresh interval/);
});
