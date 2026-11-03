import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deletedLines, isSourcePath, classifyOrigin, extractJiraKeys, traceOrigins, originFindings } from '../src/reports/origin.js';
import { gitEndpoints, githubScope, mentionsKey, gitConfigured } from '../src/gitApi.js';
import { coerceDefectAnalysis, buildDefectPrompt } from '../src/reports/prompts.js';
import { defectReportMarkdown } from '../src/reports/markdown.js';

test('deletedLines returns old line numbers of real changes, skipping trivial and whitespace-only edits', () => {
    const patch = [
        '@@ -10,6 +10,6 @@ function pay() {',
        '   const a = 1;',
        '-  if (amount > 0) {',      // line 11: logic change
        '+  if (amount >= 0) {',
        '-',                          // line 12: blank
        '-  // old comment',          // line 13: comment
        '-    return  total;',        // line 14: whitespace-only, re-added below
        '+  return total;',
        '   }',
        '@@ -40,2 +40,2 @@',
        '-  }',                       // line 40: lone bracket
        '-  save(x);',                // line 41
        '+  save(x, y);',
        '\\ No newline at end of file',
    ].join('\n');
    assert.deepEqual(deletedLines(patch), [11, 41]);
    assert.deepEqual(deletedLines('--- a/x\n+++ b/x\n'), [], 'file headers before a hunk are not deletions');
    assert.deepEqual(deletedLines(''), []);
});

test('isSourcePath skips tests, docs and lockfiles', () => {
    for (const p of ['src/pay.js', 'api/Order.java', 'lib/test_helpers_util.rb']) assert.equal(isSourcePath(p), true, p);
    for (const p of ['src/__tests__/pay.js', 'pay.test.ts', 'svc/pay_test.go', 'OrderTest.java', 'README.md', 'package-lock.json', 'docs/a.js']) {
        assert.equal(isSourcePath(p), false, p);
    }
});

test('classifyOrigin uses the newest commit before the bug and ignores commits after it', () => {
    const blamed = [
        { sha: 'old', date: '2025-01-01T00:00:00Z' },
        { sha: 'recent', date: '2026-10-20T00:00:00Z' },
        { sha: 'after', date: '2026-10-29T00:00:00Z' },
    ];
    const r = classifyOrigin({ bugCreated: '2026-10-25T00:00:00Z', blamed, windowDays: 30 });
    assert.equal(r.verdict, 'regression');
    assert.equal(r.cause.sha, 'recent');
    assert.equal(r.ageDays, 5);
    const e = classifyOrigin({ bugCreated: '2026-10-25T00:00:00Z', blamed: [blamed[0]], windowDays: 30 });
    assert.equal(e.verdict, 'existing');
    assert.equal(classifyOrigin({ bugCreated: '2026-10-25T00:00:00Z', blamed: [blamed[2]], windowDays: 30 }).verdict, 'unknown');
    assert.equal(classifyOrigin({ bugCreated: '2026-10-25T00:00:00Z', blamed: [], windowDays: 30 }).verdict, 'unknown');
});

test('key matching is exact: PAY-12 does not match PAY-123', () => {
    assert.equal(mentionsKey('fix PAY-12 crash', 'PAY-12'), true);
    assert.equal(mentionsKey('feature/pay-12-null', 'PAY-12'), true);
    assert.equal(mentionsKey('fix PAY-123 crash', 'PAY-12'), false);
    assert.equal(mentionsKey('XPAY-12', 'PAY-12'), false);
    assert.deepEqual(extractJiraKeys('PAY-1 refactor (pay-2) PAY-1', 'PAY-2'), ['PAY-1']);
});

test('gitEndpoints maps hosts to API roots and refuses plain http', () => {
    assert.equal(gitEndpoints('GitHub', '').rest, 'https://api.github.com');
    assert.equal(gitEndpoints('GitHub', 'https://github.acme.com/').graphql, 'https://github.acme.com/api/graphql');
    assert.equal(gitEndpoints('GitLab', 'https://git.acme.com').rest, 'https://git.acme.com/api/v4');
    assert.equal(gitEndpoints('GitLab', '').origin, 'https://gitlab.com/*');
    assert.throws(() => gitEndpoints('GitLab', 'http://git.acme.com'), /https/);
    assert.equal(githubScope('acme repo:x/y'), 'org:acme repo:x/y');
    assert.equal(gitConfigured({ provider: 'GitHub', token: 't', scope: ' ' }), false, 'scope is required');
});

const bug = (key, created, extra = {}) => ({ key, summary: `${key} s`, statusCategory: 'done', created, resolved: '2026-10-30', components: ['Billing'], ...extra });

function fakeClient(byKey) {
    return {
        findFix: async (key) => byKey[key]?.fix ?? null,
        files: async (fix) => byKey[fix.key].files,
        blame: async (fix, files) => files.flatMap(f => f.lines.map(line => ({ line, ...byKey[fix.key].commit }))),
    };
}

test('traceOrigins classifies bugs, keeps failures as unknown rows, and computes findings with evidence', async () => {
    const patch = '@@ -5,1 +5,1 @@\n-  pay(a);\n+  pay(a, b);';
    const fix = (key) => ({ key, title: `Fix ${key}`, url: `https://gh/pr/${key}`, baseSha: 'base' });
    const recent = { sha: 'c1', date: '2026-10-15T00:00:00Z', title: 'PAY-9 refactor billing', url: 'https://gh/c1' };
    const client = fakeClient({
        'PAY-1': { fix: fix('PAY-1'), files: [{ path: 'src/a.js', patch }], commit: recent },
        'PAY-2': { fix: fix('PAY-2'), files: [{ path: 'src/b.js', patch }], commit: recent },
        'PAY-3': { fix: fix('PAY-3'), files: [{ path: 'src/c.js', patch }], commit: { sha: 'c0', date: '2024-01-01T00:00:00Z', title: 'init' } },
        'PAY-4': { fix: fix('PAY-4'), files: [{ path: 'src/a.test.js', patch }] },
    });
    client.findFix = ((orig) => async (key) => { if (key === 'PAY-6') throw new Error('boom'); return orig(key); })(client.findFix);
    const issues = [
        bug('PAY-1', '2026-10-20T00:00:00Z'), bug('PAY-2', '2026-10-21T00:00:00Z'), bug('PAY-3', '2026-10-22T00:00:00Z'),
        bug('PAY-4', '2026-10-22T00:00:00Z'), bug('PAY-5', '2026-10-22T00:00:00Z'), bug('PAY-6', '2026-10-22T00:00:00Z'),
        bug('PAY-7', '2026-10-22T00:00:00Z', { statusCategory: 'new' }),
    ];
    const o = await traceOrigins(client, issues, { windowDays: 30 });
    assert.equal(o.checked, 6, 'open bugs are not traced');
    assert.deepEqual(o.counts, { regression: 2, existing: 1, unknown: 3 });
    assert.equal(o.items[0].verdict, 'regression');
    assert.deepEqual(o.items.find(i => i.key === 'PAY-1').cause.jiraKeys, ['PAY-9']);
    assert.match(o.items.find(i => i.key === 'PAY-6').reason, /boom/);
    assert.match(o.items.find(i => i.key === 'PAY-4').reason, /tests\/config/);
    assert.deepEqual(o.causes[0].bugs.sort(), ['PAY-1', 'PAY-2']);

    const texts = o.findings.map(f => f.text).join('\n');
    assert.match(texts, /2 of 3 classified bugs \(67%\) are likely regressions/);
    assert.match(texts, /"PAY-9 refactor billing" \(PAY-9\), is behind 2 regressions/);
    assert.match(texts, /2 of 2 regressions are in Billing/);
    assert.match(texts, /3 of 6 traced bugs stayed unknown/);
    assert.ok(o.findings.every(f => Array.isArray(f.keys)));

    const prompt = buildDefectPrompt([], { byPriority: {}, byComponent: {} }, '', o);
    assert.match(prompt, /GIT ORIGIN TRACE/);
    assert.match(prompt, /PAY-1: regression/);
    assert.doesNotMatch(prompt, /PAY-5:/, 'unknown bugs are not presented as facts');
    assert.match(prompt, /originInsights/);
});

test('originFindings says so when nothing could be classified', () => {
    const f = originFindings({ windowDays: 30, counts: { regression: 0, existing: 0, unknown: 2 }, items: [{}, {}], causes: [] });
    assert.equal(f.length, 1);
    assert.match(f[0].text, /None of the 2 traced bugs/);
});

test('AI origin insights without evidence from the trace are dropped', () => {
    const a = coerceDefectAnalysis({ originInsights: [
        { finding: 'Billing refactors cause regressions', evidence: ['PAY-1', 'FAKE-9'] },
        { finding: 'Invented claim', evidence: ['FAKE-1'] },
        { finding: 'No evidence at all' },
    ] }, new Set(['PAY-1', 'FAKE-1']), new Set(['PAY-1']));
    assert.deepEqual(a.originInsights, [{ finding: 'Billing refactors cause regressions', evidence: ['PAY-1'] }]);
});

test('report renders the origin section with findings before the table, and git errors inline', () => {
    const m = { total: 1, open: 0, severeOpen: 0, closed: 1, resolvedInPeriod: 1, mttrBasis: 'x', mttrMedianDays: 1, mttrP90Days: 1, reopenRate: 0, reopened: 0, qaRejected: 0, byPriority: {}, byComponent: {}, oldestOpen: [], reopenedKeys: [] };
    const origin = {
        windowDays: 30, checked: 1, resolvedTotal: 1, counts: { regression: 1, existing: 0, unknown: 0 },
        findings: [{ text: '1 of 1 classified bugs (100%) are likely regressions', keys: ['PAY-1'] }],
        items: [{ key: 'PAY-1', verdict: 'regression', ageDays: 3, cause: { title: 'x', prTitle: 'Refactor', prUrl: 'javascript:alert(1)', jiraKeys: [] }, fix: { title: 'Fix', url: 'https://gh/pr/1' } }],
    };
    const md = defectReportMarkdown({ title: 'T', jql: 'j', metrics: m, analysis: { originInsights: [{ finding: 'AI says', evidence: ['PAY-1'] }] }, origin, jiraUrl: 'https://x.atlassian.net', totalMatched: 1, analysedCount: 1 });
    assert.ok(md.indexOf('Findings (computed') < md.indexOf('| Bug |'));
    assert.match(md, /AI interpretation[\s\S]*AI says Evidence: \[PAY-1\]/);
    assert.doesNotMatch(md, /javascript:/, 'non-https links render as text');
    assert.match(md, /\[Fix\]\(https:\/\/gh\/pr\/1\)/);
    const err = defectReportMarkdown({ title: 'T', jql: 'j', metrics: m, origin: { error: 'token rejected' }, totalMatched: 1, analysedCount: 1 });
    assert.match(err, /Not traced: token rejected/);
});

test('testGit names missing fields, and with a token but no scope lists the groups it can see', async () => {
    const { testGit } = await import('../src/gitApi.js');
    assert.match((await testGit({ provider: 'GitLab', token: '', scope: '' })).message, /Fill in: API token, Search scope/);
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => ({
        ok: true, status: 200, headers: new Map(),
        text: async () => JSON.stringify(url.endsWith('/user') ? { username: 'sharaj' } : [{ full_path: 'acme/backend' }, { full_path: 'call-ai' }, { full_path: 'acme/qa/auto' }]),
    });
    try {
        const r = await testGit({ provider: 'GitLab', host: '', token: 't', scope: '' });
        assert.equal(r.ok, false);
        assert.deepEqual(r.scopes, ['acme', 'call-ai', 'acme/backend', 'acme/qa/auto'], 'top-level groups first');
        assert.match(r.message, /Suggested:\nacme call-ai\n/);
    } finally {
        globalThis.fetch = realFetch;
    }
});

test('GitLab scope accepts several groups and merges their MRs, oldest first', async () => {
    const { gitClient, gitlabGroups } = await import('../src/gitApi.js');
    assert.deepEqual(gitlabGroups(' mindtickle, call-ai  '), ['mindtickle', 'call-ai']);
    const seen = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        seen.push(url);
        const body = url.includes('/groups/mindtickle/') ? [{ state: 'merged', title: 'PAY-1 late fix', created_at: '2026-10-05', project_id: 1, iid: 9, web_url: 'https://gitlab.com/mindtickle/p/-/merge_requests/9', source_branch: 'x' }]
            : url.includes('/groups/call-ai/') ? [{ state: 'merged', title: 'Fix PAY-1', created_at: '2026-10-01', project_id: 2, iid: 3, web_url: 'https://gitlab.com/call-ai/q/-/merge_requests/3', source_branch: 'y' }]
            : { diff_refs: { base_sha: 'b' } };
        return { ok: true, status: 200, headers: new Map(), text: async () => JSON.stringify(body) };
    };
    try {
        const fix = await gitClient({ provider: 'GitLab', host: '', token: 't', scope: 'mindtickle call-ai' }).findFix('PAY-1');
        assert.equal(fix.projectId, 2, 'oldest merged MR across groups wins');
        assert.equal(fix.baseSha, 'b');
        assert.equal(seen.filter(u => u.includes('/search?scope=merge_requests')).length, 2);
    } finally {
        globalThis.fetch = realFetch;
    }
});

test('a fatal git error stops tracing and is reported once, not per bug', async () => {
    let calls = 0;
    const client = { findFix: async () => { calls += 1; throw Object.assign(new Error('GitLab rejected the token (401).'), { fatal: true }); } };
    const issues = Array.from({ length: 10 }, (_, i) => bug(`PAY-${i}`, '2026-10-20T00:00:00Z'));
    const o = await traceOrigins(client, issues, { windowDays: 30 });
    assert.ok(calls <= 3, `stopped after the in-flight batch, made ${calls} calls`);
    assert.match(o.stopped, /401/);
    assert.match(o.findings[0].text, /Tracing stopped early: GitLab rejected the token/);
    assert.equal(o.findings.length, 1);
    assert.ok(o.items.filter(i => /Skipped/.test(i.reason)).length >= 7);
});

// Real gitlab.com data for DP-10232 (search results + the fix's sv_config.py patch), captured 2026-11-02.
test('GitLab client on real DP-10232 data: Search API, right MR despite a description-only mention, real patch blamed', async () => {
    const { gitClient } = await import('../src/gitApi.js');
    const { svPatch, mdPatch } = JSON.parse((await import('node:fs')).readFileSync(new URL('./fixtures-gitlab-dp10232.json', import.meta.url), 'utf8'));
    const mr = (iid, project_id, title, created_at, source_branch, description = '') => ({
        iid, project_id, title, created_at, source_branch, description, state: 'merged',
        web_url: `https://gitlab.com/mindtickle/${project_id === 48560829 ? 'data-platform/dp-airflow-learning-applications' : 'mindtickle-mcp'}/-/merge_requests/${iid}`,
    });
    const search = [ // as returned by /groups/mindtickle/search (newest first)
        mr(232, 78072875, 'feat(snowflake-agents): [DP-10232] contact details only when asked (into dev)', '2026-10-30T07:52:58.326Z', 'feature/DP-10232-email-handling'),
        mr(2189, 48560829, '[DP-10232]: Never select learner contact details unasked (into main)', '2026-10-30T07:52:57.256Z', 'feature/DP-10232-email-handling'),
        mr(2188, 48560829, '[DP-10232]: Never select learner contact details unasked (into dev)', '2026-10-30T07:52:36.677Z', 'feature/DP-10232-email-handling'),
        mr(2186, 48560829, '[DP-10231]: Document the chart types (into dev)', '2026-10-30T07:28:54.276Z', 'feature/DP-10231-chart-types',
            'The agent YAML is also touched by DP-10232 (work in progress).'),
    ];
    const calls = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        calls.push(url);
        const body = url.includes('/search?') ? search
            : /merge_requests\/2188$/.test(url) ? { diff_refs: { base_sha: 'base2188' } }
            : url.includes('/merge_requests/2188/diffs') ? [
                { old_path: 'dags/queries/CODP/semantic_views/scripts/sv_config.py', new_file: false, diff: svPatch },
                { old_path: 'dags/queries/CODP/semantic_views/HANDOFF.md', new_file: false, diff: mdPatch },
            ]
            : url.includes('/blame?') ? [{ commit: { id: 'c9', committed_date: '2026-10-10T00:00:00Z', title: 'DP-10100 email rule' }, lines: ['a', 'b', 'c'] }]
            : null;
        return { ok: body != null, status: body != null ? 200 : 404, headers: new Map(), text: async () => JSON.stringify(body) };
    };
    try {
        const client = gitClient({ provider: 'GitLab', host: '', token: 't', scope: 'mindtickle' });
        const fix = await client.findFix('DP-10232');
        assert.equal(fix.iid, 2188, 'oldest MR with the key in its title, not !2186 which only mentions it');
        assert.equal(fix.baseSha, 'base2188');
        assert.ok(calls[0].includes('/groups/mindtickle/search?scope=merge_requests&search=DP-10232&state=merged'), calls[0]);
        assert.ok(!calls.some(u => u.includes('/merge_requests?')), 'never the slow MR-list search (408 on large groups)');

        const o = await traceOrigins(client, [bug('DP-10232', '2026-10-28T00:00:00Z')], { windowDays: 30 });
        const blameUrl = calls.find(u => u.includes('/blame?'));
        assert.match(blameUrl, /sv_config\.py\/blame\?ref=base2188&range%5Bstart%5D=269&range%5Bend%5D=271/);
        assert.ok(!calls.some(u => u.includes('HANDOFF')), 'docs are not blamed');
        assert.equal(o.items[0].verdict, 'regression');
        assert.equal(o.items[0].ageDays, 18);
        assert.deepEqual(o.items[0].cause.jiraKeys, ['DP-10100']);
    } finally {
        globalThis.fetch = realFetch;
    }
});
