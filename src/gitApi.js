// GitHub / GitLab calls for tracing bug origin (see reports/origin.js). Read-only.
// The token lives in chrome.storage.local (settingsStore SECRET_KEYS) and is sent only to the configured host.

export const GIT_PROVIDERS = ['GitHub', 'GitLab'];
const DEFAULT_HOST = { GitHub: 'https://github.com', GitLab: 'https://gitlab.com' };

/** API roots for a web host: github.com → api.github.com; GitHub Enterprise → /api/v3; GitLab → /api/v4. */
export function gitEndpoints(provider, host) {
    const raw = (host || DEFAULT_HOST[provider] || '').trim().replace(/\/+$/, '');
    let url;
    try { url = new URL(raw); } catch { throw new Error(`"${raw}" is not a valid URL.`); }
    if (url.protocol !== 'https:') throw new Error('Git host must use https:// so the token is never sent in clear text.');
    const web = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
    if (provider === 'GitHub') {
        if (/^(www\.)?github\.com$/i.test(url.hostname)) {
            return { web: 'https://github.com', rest: 'https://api.github.com', graphql: 'https://api.github.com/graphql', origin: 'https://api.github.com/*' };
        }
        return { web, rest: `${web}/api/v3`, graphql: `${web}/api/graphql`, origin: `${url.origin}/*` };
    }
    return { web, rest: `${web}/api/v4`, origin: `${url.origin}/*` };
}

// Scope is required: without it, search would match public PRs anywhere on github.com / gitlab.com.
export const gitConfigured = (cfg) => Boolean(cfg?.provider && cfg?.token && cfg?.scope?.trim());

/** GitHub search qualifiers; a bare name means an org ("acme" → "org:acme"). */
/** GitLab groups from the scope box: several allowed, separated by spaces or commas. */
export const gitlabGroups = (scope) => scope.trim().split(/[\s,]+/).filter(Boolean);

export const githubScope = (scope) => scope.trim().split(/\s+/).map(t => (t.includes(':') ? t : `org:${t}`)).join(' ');

const permissions = () => (typeof chrome !== 'undefined' ? chrome.permissions : null);

/** Whether the user granted the optional host permission for this git host. */
export function hasGitAccess(cfg) {
    const p = permissions();
    if (!p?.contains) return Promise.resolve(true);
    return new Promise((resolve) => p.contains({ origins: [gitEndpoints(cfg.provider, cfg.host).origin] }, resolve));
}

/** Must run from a click: Chrome only shows the permission prompt on a user gesture. */
export function requestGitAccess(cfg) {
    const p = permissions();
    if (!p?.request) return Promise.resolve(true);
    return new Promise((resolve) => p.request({ origins: [gitEndpoints(cfg.provider, cfg.host).origin] }, (ok) => resolve(Boolean(ok))));
}

const KEPT_HEADERS = ['x-ratelimit-remaining', 'ratelimit-remaining', 'retry-after'];

/** Runs the request in the service worker (like LLM calls); direct fetch only outside the extension (tests). */
function send(url, init) {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        return fetch(url, init).then(async (res) => ({
            status: res.status, ok: res.ok, body: await res.text(),
            headers: Object.fromEntries(KEPT_HEADERS.map(h => [h, res.headers.get(h)]).filter(([, v]) => v != null)),
        }));
    }
    return new Promise((resolve, reject) => chrome.runtime.sendMessage({ action: 'proxyGitCall', url, ...init }, (r) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!r || r.error) return reject(new Error(r?.error || 'No response from the extension background worker.'));
        resolve(r);
    }));
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** One retry when the host says "slow down" (429 + Retry-After, capped at 60s); everything else fails at once. */
async function gitFetch(cfg, url, opts = {}) {
    try {
        return await gitFetchOnce(cfg, url, opts);
    } catch (e) {
        if (e.status !== 429 || opts.retried) throw e;
        await sleep(Math.min(60, Number(e.retryAfter) || 10) * 1000);
        return gitFetch(cfg, url, { ...opts, retried: true });
    }
}

async function gitFetchOnce(cfg, url, { method = 'GET', body } = {}) {
    const headers = cfg.provider === 'GitHub'
        ? { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' }
        : { 'PRIVATE-TOKEN': cfg.token };
    if (body) headers['Content-Type'] = 'application/json';
    const where = `${new URL(url).host}${new URL(url).pathname}`;
    let res;
    try {
        res = await send(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
        throw Object.assign(new Error(`Cannot reach ${cfg.provider} (${where}): ${e.message}`), { fatal: true });
    }
    if (res.ok) return JSON.parse(res.body);
    const h = res.headers || {};
    const limited = res.status === 429 || (res.status === 403 && (h['x-ratelimit-remaining'] === '0' || h['ratelimit-remaining'] === '0' || h['retry-after']));
    const message = res.status === 401 ? `${cfg.provider} rejected the token (401).`
        : limited ? `${cfg.provider} rate limit reached; try again in a few minutes.`
        : res.status === 403 ? `${cfg.provider} denied access (403). Check the token's scopes.`
        : res.status === 404 ? `${cfg.provider} returned 404 for ${where} (missing, or the token can't see it).`
        : res.status === 408 || res.status >= 500 ? `${cfg.provider} timed out or failed (${res.status}) on ${where}; this bug was skipped.`
        : `${cfg.provider} API error ${res.status} on ${where}.`;
    // Auth and rate-limit errors hit every bug the same way, so tracing stops instead of repeating them.
    throw Object.assign(new Error(message), {
        status: res.status, rateLimited: Boolean(limited), retryAfter: h['retry-after'],
        fatal: res.status === 401 || res.status === 403 || Boolean(limited),
    });
}

/**
 * Oldest merged PR/MR whose title or branch carries the key; a description-only mention is a fallback,
 * because descriptions also cite related tickets ("DP-10232 is in progress").
 */
export function pickFix(items, key, strong, weak) {
    return items.find(i => mentionsKey(strong(i), key)) || items.find(i => mentionsKey(weak(i), key)) || null;
}

/** True when `text` mentions `key` as a whole key: PAY-12 does not match PAY-123. */
export function mentionsKey(text, key) {
    const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^A-Z0-9])${k}(?![0-9])`, 'i').test(String(text || ''));
}

function githubClient(cfg, ep) {
    return {
        async findFix(key) {
            // Oldest merged PR first: later ones are usually backports or follow-ups.
            const q = `"${key}" type:pr is:merged ${githubScope(cfg.scope)}`;
            const data = await gitFetch(cfg, `${ep.rest}/search/issues?q=${encodeURIComponent(q)}&sort=created&order=asc&per_page=10`);
            const hit = pickFix(data.items || [], key, i => i.title, i => i.body);
            if (!hit) return null;
            const repo = hit.repository_url.split('/repos/')[1];
            const pr = await gitFetch(cfg, `${ep.rest}/repos/${repo}/pulls/${hit.number}`);
            return { repo, number: hit.number, title: hit.title, url: hit.html_url, baseSha: pr.base?.sha, mergedAt: pr.merged_at };
        },
        async files(fix) {
            const files = await gitFetch(cfg, `${ep.rest}/repos/${fix.repo}/pulls/${fix.number}/files?per_page=100`);
            return files.filter(f => f.status !== 'added' && f.patch).map(f => ({ path: f.previous_filename || f.filename, patch: f.patch }));
        },
        // REST has no blame; GraphQL blames every file in one request.
        async blame(fix, files) {
            const [owner, name] = fix.repo.split('/');
            const fields = files.map((f, i) => `f${i}: blame(path: ${JSON.stringify(f.path)}) { ranges { startingLine endingLine commit {
                oid committedDate messageHeadline url associatedPullRequests(first: 1) { nodes { title url } } } } }`).join('\n');
            const query = `query($owner: String!, $name: String!, $sha: GitObjectID!) {
                repository(owner: $owner, name: $name) { object(oid: $sha) { ... on Commit { ${fields} } } } }`;
            const data = await gitFetch(cfg, ep.graphql, { method: 'POST', body: { query, variables: { owner, name, sha: fix.baseSha } } });
            if (!data.data && data.errors?.length) throw new Error(`GitHub blame failed: ${data.errors[0].message}`);
            const commit = data.data?.repository?.object || {};
            return files.flatMap((f, i) => (commit[`f${i}`]?.ranges || []).flatMap((r) => {
                const c = r.commit;
                const pr = c.associatedPullRequests?.nodes?.[0];
                return f.lines.filter(l => l >= r.startingLine && l <= r.endingLine).map(line => ({
                    path: f.path, line, sha: c.oid, date: c.committedDate, title: c.messageHeadline, url: c.url, prTitle: pr?.title, prUrl: pr?.url,
                }));
            }));
        },
    };
}

function gitlabClient(cfg, ep) {
    const enc = encodeURIComponent;
    const project = (fix) => `${ep.rest}/projects/${fix.projectId}`;
    return {
        async findFix(key) {
            // The Search API uses GitLab's search index; the MR list's `search=` scans the DB and times out (408)
            // on large groups. A group search covers all subgroups and projects; several groups are merged.
            const lists = [];
            for (const g of gitlabGroups(cfg.scope)) {
                lists.push(await gitFetch(cfg, `${ep.rest}/groups/${enc(g)}/search?scope=merge_requests&search=${enc(key)}&state=merged&per_page=20`));
            }
            const list = lists.flat().filter(m => m.state === 'merged')
                .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
            const hit = pickFix(list, key, m => `${m.title} ${m.source_branch}`, m => m.description);
            if (!hit) return null;
            const mr = await gitFetch(cfg, `${ep.rest}/projects/${hit.project_id}/merge_requests/${hit.iid}`);
            return {
                projectId: hit.project_id, iid: hit.iid, title: hit.title, url: hit.web_url,
                projectUrl: hit.web_url.split('/-/')[0], baseSha: mr.diff_refs?.base_sha, mergedAt: hit.merged_at,
            };
        },
        async files(fix) {
            let diffs;
            try {
                diffs = await gitFetch(cfg, `${project(fix)}/merge_requests/${fix.iid}/diffs?per_page=100`);
            } catch (e) {
                if (e.status !== 404) throw e; // GitLab < 15.7 has only /changes
                diffs = (await gitFetch(cfg, `${project(fix)}/merge_requests/${fix.iid}/changes`)).changes || [];
            }
            return diffs.filter(d => !d.new_file && d.diff).map(d => ({ path: d.old_path, patch: d.diff }));
        },
        // One blame call per file, limited to the span of changed lines.
        async blame(fix, files) {
            const out = [];
            for (const f of files) {
                const start = Math.min(...f.lines);
                const end = Math.max(...f.lines);
                const wanted = new Set(f.lines);
                const groups = await gitFetch(cfg, `${project(fix)}/repository/files/${enc(f.path)}/blame?ref=${fix.baseSha}&range%5Bstart%5D=${start}&range%5Bend%5D=${end}`);
                let line = start;
                for (const g of groups) {
                    for (let i = 0; i < g.lines.length; i += 1, line += 1) {
                        if (wanted.has(line)) {
                            out.push({ path: f.path, line, sha: g.commit.id, date: g.commit.committed_date, title: g.commit.title, url: `${fix.projectUrl}/-/commit/${g.commit.id}` });
                        }
                    }
                }
            }
            return out;
        },
        async causePr(fix, sha) {
            const mrs = await gitFetch(cfg, `${project(fix)}/repository/commits/${sha}/merge_requests`);
            return mrs[0] ? { prTitle: mrs[0].title, prUrl: mrs[0].web_url } : {};
        },
    };
}

/** Provider-specific client with the same shape: findFix, files, blame, causePr?. */
export function gitClient(cfg) {
    const ep = gitEndpoints(cfg.provider, cfg.host);
    return cfg.provider === 'GitHub' ? githubClient(cfg, ep) : gitlabClient(cfg, ep);
}

/** Scopes the token can see, to fill the scope picker: GitLab group paths, GitHub orgs plus the user. */
async function listScopes(cfg, ep, login) {
    if (cfg.provider === 'GitLab') {
        const paths = (await gitFetch(cfg, `${ep.rest}/groups?min_access_level=10&order_by=path&per_page=100`)).map(g => g.full_path);
        const roots = [...new Set(paths.map(p => p.split('/')[0]))].sort();
        return [...roots, ...paths.filter(p => !roots.includes(p))]; // top-level first: one root covers everything under it
    }
    const orgs = await gitFetch(cfg, `${ep.rest}/user/orgs?per_page=100`);
    return [...orgs.map(o => `org:${o.login}`), `user:${login}`];
}

/**
 * Settings "Test" button: token works, and the search scope is visible to it.
 * With a token but no scope, it returns `scopes` the token can see so the user can pick one.
 */
export async function testGit(cfg) {
    try {
        const missing = [!cfg.provider && 'Provider', !cfg.token && 'API token', !cfg.scope?.trim() && 'Search scope'].filter(Boolean);
        if (!cfg.provider || !cfg.token) return { ok: false, message: `Fill in: ${missing.join(', ')}.` };
        const ep = gitEndpoints(cfg.provider, cfg.host);
        if (!(await requestGitAccess(cfg))) return { ok: false, message: `Access to ${ep.origin.replace('/*', '')} was not granted.` };
        const user = await gitFetch(cfg, `${ep.rest}/user`);
        const who = user.login || user.username;
        if (!cfg.scope?.trim()) {
            const scopes = await listScopes(cfg, ep, who);
            const what = cfg.provider === 'GitLab' ? 'group' : 'org (or user)';
            const top = cfg.provider === 'GitLab' ? scopes.filter(sc => !sc.includes('/')) : scopes;
            return scopes.length
                ? { ok: false, scopes, message: `Token works (signed in as ${who}). Now set the Search scope. `
                    + (cfg.provider === 'GitLab'
                        ? `A group covers all its subgroups and projects, so the top-level group(s) are usually all you need. Suggested:\n${top.join(' ')}\n\nPaste that into Search scope (or pick narrower groups from its list), then test again.`
                        : `Use your org(s), separated by spaces. Suggested:\n${top.slice(0, 5).join(' ')}\n\nPaste that into Search scope, then test again.`) }
                : { ok: false, scopes, message: `Token works (signed in as ${who}), but it can't see any ${what}. Type the ${what} path into Search scope, or check the token's access.` };
        }
        if (cfg.provider === 'GitLab') {
            for (const g of gitlabGroups(cfg.scope)) {
                await gitFetch(cfg, `${ep.rest}/groups/${encodeURIComponent(g)}`).catch((e) => {
                    throw e.status === 404 ? Object.assign(new Error(`Group "${g}" was not found, or the token can't see it.`), { status: 0 }) : e;
                });
            }
        }
        else await gitFetch(cfg, `${ep.rest}/search/issues?q=${encodeURIComponent(`type:pr ${githubScope(cfg.scope)}`)}&per_page=1`);
        return { ok: true, message: `Connected to ${cfg.provider} as ${who}; scope ${cfg.provider === 'GitHub' ? githubScope(cfg.scope) : gitlabGroups(cfg.scope).join(', ')} is visible (including all subgroups and projects).` };
    } catch (e) {
        return { ok: false, message: e.status === 404 && cfg.scope ? `Scope "${cfg.scope.trim()}" was not found, or the token can't see it. Clear the Search scope and test again to list what the token can see.` : e.message };
    }
}
