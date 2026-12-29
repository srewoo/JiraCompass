// "Test" buttons in Settings. Each check returns { ok, message } and never throws.
import { jiraRequest } from './jiraApi.js';
import { callLLM, resolveModel } from './llmService.js';

const ok = (message) => ({ ok: true, message });
const fail = (message) => ({ ok: false, message });

/** What is wrong with a Jira site address, as a sentence, or null. */
export function jiraUrlProblem(jiraUrl) {
    let u;
    try { u = new URL(jiraUrl); } catch { return 'Jira URL is not valid. Use the site address, e.g. https://your-company.atlassian.net'; }
    if (u.protocol !== 'https:') return 'Jira URL must start with https://';
    // The manifest only grants *.atlassian.net, so other hosts fail with an opaque network error.
    if (!/\.atlassian\.net$/i.test(u.hostname)) return 'Only Jira Cloud sites (*.atlassian.net) are supported.';
    // Every request is built as `${jiraUrl}/rest/...`, so a page path here breaks all of them.
    if (u.pathname.replace(/\/+$/, '') || u.search) return `Use only the site address: ${u.origin}`;
    return null;
}

export const emailProblem = (email) => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? null : 'Email does not look like an email address.');

/** Problems we can spot without a request, as a sentence, or null. */
export function jiraFormProblem({ jiraUrl, email, token }) {
    if (!jiraUrl || !email || !token) return 'Enter the Jira URL, email and API token first.';
    return jiraUrlProblem(jiraUrl) || emailProblem(email);
}

export async function testJira({ jiraUrl, email, token }) {
    const problem = jiraFormProblem({ jiraUrl, email, token });
    if (problem) return fail(problem);
    try {
        const me = await jiraRequest({ jiraUrl, email, token }, '/rest/api/3/myself');
        return ok(`Connected to ${new URL(jiraUrl).hostname} as ${me?.displayName || email}.`);
    } catch (e) {
        return fail(e.message);
    }
}

/** One tiny real request with the current provider, model, key and sampling values. */
export async function testAI({ provider, model, apiKey, openAIApiKey, claudeApiKey, temperature, topP }, { llm = callLLM, now = Date.now } = {}) {
    const start = now();
    try {
        // 1024 leaves room for reasoning models, which spend output tokens thinking before they answer.
        const r = await llm('Reply with the single word OK.', {
            provider, model, apiKey, openAIApiKey, claudeApiKey, tokenSize: 1024, sampling: { temperature, topP },
        });
        const text = String(r?.response ?? r ?? '').trim().slice(0, 40);
        return ok(`${provider} ${resolveModel(provider, model)} replied in ${((now() - start) / 1000).toFixed(1)}s: "${text}"`);
    } catch (e) {
        return fail(e.message);
    }
}

/** Writes, reads back and removes a probe value, then reports how much of the sync quota settings use. */
export async function testStorage(chromeApi = globalThis.chrome) {
    const local = chromeApi?.storage?.local;
    const sync = chromeApi?.storage?.sync;
    if (!local || !sync) return fail('Chrome storage is not available on this page.');
    const call = (fn) => new Promise((resolve, reject) => fn((v) => {
        const err = chromeApi.runtime?.lastError;
        return err ? reject(new Error(err.message)) : resolve(v);
    }));
    try {
        const probe = String(Date.now());
        await call(cb => local.set({ __jiraCompassProbe: probe }, cb));
        const got = await call(cb => local.get(['__jiraCompassProbe'], cb));
        await call(cb => local.remove('__jiraCompassProbe', cb));
        if (got?.__jiraCompassProbe !== probe) return fail('Saved a test value but read back something different.');
        const used = await call(cb => sync.getBytesInUse(null, cb));
        const quota = sync.QUOTA_BYTES || 102400;
        return ok(`Storage works. Synced settings use ${(used / 1024).toFixed(1)} KB of ${Math.round(quota / 1024)} KB.`);
    } catch (e) {
        return fail(`Storage error: ${e.message}`);
    }
}

export function refreshIntervalProblem(minutes) {
    return Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440
        ? null
        : 'Refresh interval must be a whole number of minutes from 0 to 1440.';
}

/** Advanced tab: every check, one line each. */
export async function testAll(values, deps = {}) {
    const interval = refreshIntervalProblem(values.refreshInterval);
    const [jira, ai, storage] = await Promise.all([testJira(values), testAI(values, deps), testStorage(deps.chromeApi)]);
    const lines = [
        ['Jira', jira], ['AI', ai], ['Storage', storage],
        ['Refresh interval', interval ? fail(interval) : ok(values.refreshInterval ? `every ${values.refreshInterval} min` : 'off')],
    ];
    return {
        ok: lines.every(([, r]) => r.ok),
        message: lines.map(([name, r]) => `${r.ok ? '✓' : '✗'} ${name}: ${r.message}`).join('\n'),
    };
}
