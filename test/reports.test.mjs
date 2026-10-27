import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adfToText, toPlainText, commentsToText, markdownToAdf } from '../src/adf.js';
import {
    normalizeIssue, defectMetrics, deliveryMetrics, addedAfterStart, median, weekStart, weekRange, delta, deltaPoints,
    releaseGate, countQaRejections, fieldMapFrom,
} from '../src/reports/metrics.js';
import { parseJsonResponse, coerceDefectAnalysis, coerceDeliveryAnalysis, coerceBugDraft, buildDefectPrompt } from '../src/reports/prompts.js';
import { esc, defectReportMarkdown, deliveryReportMarkdown, bugDescriptionMarkdown } from '../src/reports/markdown.js';

const adf = (...paras) => ({ type: 'doc', version: 1, content: paras.map(t => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

function issue(key, f = {}, histories = []) {
    return {
        key,
        changelog: { histories },
        fields: {
            summary: `${key} summary`, issuetype: { name: f.type || 'Bug' },
            status: { name: f.status || 'Open', statusCategory: { key: f.cat || 'new' } },
            priority: { name: f.priority || 'Medium' }, components: (f.components || []).map(name => ({ name })),
            created: f.created || '2026-10-01T10:00:00.000Z', resolutiondate: f.resolved || null,
            customfield_10016: f.points, description: f.description, comment: f.comment, issuelinks: f.issuelinks,
        },
    };
}

test('adfToText flattens ADF into readable text, not JSON', () => {
    const doc = { type: 'doc', content: [
        { type: 'heading', content: [{ type: 'text', text: 'Steps' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Open app' }] }] }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Hi ' }, { type: 'mention', attrs: { text: '@Sam' } }] },
    ] };
    const text = adfToText(doc);
    assert.match(text, /Steps\n- Open app\nHi @Sam/);
    assert.ok(!text.includes('"type"'));
    assert.equal(toPlainText('abcdef', 3), 'abc…');
    assert.equal(toPlainText(null), '');
});

test('commentsToText keeps the last N with authors', () => {
    const comment = { comments: [1, 2, 3].map(n => ({ author: { displayName: `U${n}` }, body: adf(`c${n}`) })) };
    assert.equal(commentsToText(comment, { last: 2 }), 'U2: c2\nU3: c3');
});

test('markdownToAdf builds headings, ordered and bullet lists', () => {
    const doc = markdownToAdf('## Steps\n1. a\n2. b\n- x\nplain');
    assert.deepEqual(doc.content.map(n => n.type), ['heading', 'orderedList', 'bulletList', 'paragraph']);
    assert.equal(doc.content[1].content.length, 2);
    const code = markdownToAdf('before\n```\nError: boom\n  at x\n```\nafter');
    assert.deepEqual(code.content.map(n => n.type), ['paragraph', 'codeBlock', 'paragraph']);
    assert.equal(code.content[1].content[0].text, 'Error: boom\n  at x');
});

test('median, weekStart, delta', () => {
    assert.equal(median([5, 1, 3]), 3);
    assert.equal(median([1, 2, 3, 4]), 2.5);
    assert.equal(median([]), null);
    assert.equal(weekStart('2026-10-29T12:00:00Z'), '2026-10-26'); // Thursday -> Monday
    assert.equal(delta(150, 100), 50);
    assert.equal(delta(5, 0), null);
    assert.equal(delta(3, 2), null, 'tiny bases are noise, not trends');
    assert.equal(delta(3, 2, 1), 50);
    assert.equal(deltaPoints(0.25, 0.1), 15);
    assert.deepEqual(weekRange('2026-10-01', '2026-10-20'), ['2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19']);
});

test('defectMetrics computes MTTR, reopens, distribution and weekly trend', () => {
    const issues = [
        issue('A-1', { cat: 'done', status: 'Done', created: '2026-10-01T00:00:00Z', resolved: '2026-10-03T00:00:00Z', components: ['API'], priority: 'High' }),
        issue('A-2', { cat: 'done', status: 'Done', created: '2026-10-01T00:00:00Z', resolved: '2026-10-11T00:00:00Z', components: ['API'] }),
        issue('A-3', { status: 'Reopened', created: '2026-10-05T00:00:00Z', components: ['UI'] }, [
            { created: '2026-10-06T00:00:00Z', items: [{ field: 'status', fromString: 'Open', toString: 'Done' }] },
            { created: '2026-10-07T00:00:00Z', items: [{ field: 'status', fromString: 'Done', toString: 'Reopened' }] },
        ]),
    ].map(i => normalizeIssue(i));
    const m = defectMetrics(issues, { now: new Date('2026-10-15T00:00:00Z'), since: '2026-09-15T00:00:00Z' });
    assert.equal(m.total, 3);
    assert.equal(m.open, 1);
    assert.equal(m.closed, 2);
    assert.equal(m.open + m.closed, m.total);
    assert.equal(m.mttrMedianDays, 6);
    assert.ok(m.weekly.length >= 5 && m.weekly.some(w => w.created === 0), 'empty weeks are kept as zero');
    assert.equal(m.reopened, 1);
    assert.deepEqual(m.reopenedKeys, ['A-3']);
    assert.deepEqual(m.byComponent, { API: 2, UI: 1 });
    assert.equal(m.oldestOpen[0].ageDays, 10);
    assert.equal(m.weekly.reduce((s, w) => s + w.created, 0), 3);
});

test('deliveryMetrics separates committed vs scope added after sprint start', () => {
    const sprint = { id: 7, startDate: '2026-10-01T00:00:00Z', endDate: '2026-10-14T00:00:00Z' };
    const issues = [
        issue('S-1', { type: 'Story', cat: 'done', status: 'Done', points: 5, created: '2026-09-20T00:00:00Z', resolved: '2026-10-05T00:00:00Z' }, [
            { created: '2026-10-02T00:00:00Z', items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }] },
        ]),
        issue('S-2', { type: 'Story', points: 3, created: '2026-09-20T00:00:00Z' }, [
            { created: '2026-10-04T00:00:00Z', items: [{ field: 'Sprint', from: '6', to: '6, 7' }] },
        ]),
        issue('S-3', { type: 'Bug', cat: 'done', status: 'Done', points: 1, created: '2026-10-03T00:00:00Z', resolved: '2026-10-04T00:00:00Z' }),
        issue('S-4', { type: 'Story', priority: 'Highest', points: 2, created: '2026-09-25T00:00:00Z' }),
    ].map(i => normalizeIssue(i));

    assert.equal(addedAfterStart(issues[1], sprint), true);
    assert.equal(addedAfterStart(issues[0], sprint), false);

    const m = deliveryMetrics(issues, sprint);
    assert.deepEqual(m.addedKeys.sort(), ['S-2', 'S-3']);
    assert.equal(m.committedCount, 2);
    assert.equal(m.commitmentBasis, 'points');
    assert.equal(m.commitmentMet, 5 / 7);
    assert.equal(m.donePoints, 6);
    assert.equal(m.totalPoints, 11);
    assert.equal(m.cycleMedianDays, 3);
    assert.deepEqual(m.blockers.map(b => b.key), ['S-4']);
    assert.equal(m.bugsFoundInWindow, 1);
    assert.equal(m.carryOver.length, 2);

    const release = deliveryMetrics(issues, null);
    assert.equal(release.addedCount, 0);
    assert.equal(release.gate.verdict, 'GO WITH RISKS');
});

test('closed sprint counts done only if resolved before close; sprint report is authoritative', () => {
    const sprint = { id: 9, state: 'closed', startDate: '2026-10-01T00:00:00Z', endDate: '2026-10-14T00:00:00Z', completeDate: '2026-10-14T00:00:00Z' };
    const issues = [
        issue('C-1', { type: 'Story', cat: 'done', status: 'Done', created: '2026-09-01T00:00:00Z', resolved: '2026-10-10T00:00:00Z' }),
        issue('C-2', { type: 'Story', cat: 'done', status: 'Done', created: '2026-09-01T00:00:00Z', resolved: '2026-10-20T00:00:00Z' }),
    ].map(i => normalizeIssue(i));
    const m = deliveryMetrics(issues, sprint);
    assert.equal(m.doneCount, 1, 'finished after close is carry-over');
    assert.equal(m.commitmentBasis, 'issues');
    assert.equal(m.hasEstimates, false);

    const report = { completedKeys: new Set(['C-2']), addedKeys: new Set(['C-2']), removed: [{ key: 'C-3', summary: 'pulled', storyPoints: 0 }] };
    const r = deliveryMetrics(issues, sprint, report);
    assert.equal(r.source, 'jira sprint report');
    assert.deepEqual(r.addedKeys, ['C-2']);
    assert.equal(r.committedCount, 2, 'C-1 + removed C-3');
    assert.equal(r.commitmentMet, 0);
    assert.equal(r.removed.length, 1);
});

test('release gate is rule-based on open severe bugs', () => {
    const n = (k, f) => normalizeIssue(issue(k, f));
    assert.equal(releaseGate([n('R-1', { type: 'Bug', priority: 'Highest' })]).verdict, 'NO-GO');
    assert.equal(releaseGate([n('R-1', { type: 'Bug', priority: 'Major' })]).verdict, 'GO WITH RISKS', 'Major is everyday priority on classic schemes');
    assert.equal(releaseGate([n('R-1', { type: 'Bug', priority: 'Major' })], { threshold: 'high' }).verdict, 'NO-GO');
    assert.equal(releaseGate([n('R-1', { type: 'Bug', priority: 'Low' })]).verdict, 'GO WITH RISKS');
    const done = [n('R-1', { type: 'Story', cat: 'done', status: 'Done' })];
    assert.equal(releaseGate(done).verdict, 'GO');
    const affected = releaseGate(done, { extraOpenBugs: [n('R-2', { type: 'Bug', priority: 'Blocker' })] });
    assert.equal(affected.verdict, 'NO-GO', 'bugs affecting the version count even if not fixed in it');
    assert.ok(affected.reasons.some(r => r.startsWith('Rule:')));
});

test('blockers come from flags, priority and unresolved "is blocked by" links', () => {
    const blocked = normalizeIssue(issue('B-1', { type: 'Story', issuelinks: [
        { type: { name: 'Blocks' }, inwardIssue: { key: 'B-9', fields: { status: { statusCategory: { key: 'indeterminate' } } } } },
        { type: { name: 'Blocks' }, inwardIssue: { key: 'B-8', fields: { status: { statusCategory: { key: 'done' } } } } },
    ] }));
    assert.deepEqual(blocked.blockedBy, ['B-9']);
    assert.deepEqual(deliveryMetrics([blocked]).blockers.map(b => b.blockedBy), [['B-9']]);
});

test('QA rejections and field discovery', () => {
    const i = normalizeIssue(issue('Q-1', {}, [
        { created: '2026-10-02T00:00:00Z', items: [{ field: 'status', fromString: 'In QA', toString: 'In Progress' }] },
        { created: '2026-10-03T00:00:00Z', items: [{ field: 'status', fromString: 'In Progress', toString: 'In QA' }] },
    ]));
    assert.equal(countQaRejections(i), 1);
    const map = fieldMapFrom([{ id: 'customfield_1', name: 'Story point estimate' }, { id: 'customfield_2', name: 'Severity' }]);
    assert.equal(map.storyPoints, 'customfield_1');
    assert.equal(map.severity, 'customfield_2');
    assert.equal(map.sprint, 'customfield_10020');
});

test('parseJsonResponse tolerates fences and prose, rejects garbage', () => {
    assert.deepEqual(parseJsonResponse('Sure!\n```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(parseJsonResponse({ a: 2 }), { a: 2 });
    assert.throws(() => parseJsonResponse('no json here'), /did not return JSON/);
    assert.throws(() => parseJsonResponse('{bad json}'), /malformed/);
});

test('coerceDefectAnalysis drops hallucinated ticket keys', () => {
    const out = coerceDefectAnalysis({
        themes: [{ name: 'Null checks', rootCause: 'x', ticketKeys: ['a-1', 'FAKE-9'] }, { name: 'empty' }],
        recommendations: [{ action: 'Add contract tests' }, { owner: 'QA' }],
    }, new Set(['A-1']));
    assert.deepEqual(out.themes.map(t => t.ticketKeys), [['A-1']]);
    assert.equal(out.recommendations.length, 1);
    assert.equal(out.recommendations[0].priority, 'P2');
});

test('coerce delivery/bug normalise enums; LLM cannot override the gate', () => {
    assert.equal(coerceDeliveryAnalysis({ goNoGo: { verdict: 'GO' } }).goNoGo, null, 'sprints get no verdict');
    const g = coerceDeliveryAnalysis({ goNoGo: { verdict: 'GO' }, gateExplanation: 'why' }, { verdict: 'NO-GO', reasons: ['x'] });
    assert.equal(g.goNoGo.verdict, 'NO-GO');
    assert.equal(g.goNoGo.reason, 'why');
    const bug = coerceBugDraft({ severity: 'critical', labels: ['qa found'], steps: ['a', 3, ''] });
    assert.equal(bug.severity, 'Medium');
    assert.deepEqual(bug.labels, ['qa-found']);
    assert.deepEqual(bug.steps, ['a']);
});

test('defect prompt caps ticket count and includes metrics', () => {
    const issues = Array.from({ length: 200 }, (_, i) => normalizeIssue(issue(`P-${i}`)));
    const prompt = buildDefectPrompt(issues, defectMetrics(issues), 'Use our test layers');
    assert.match(prompt, /DEFECTS \(150 of 200\)/);
    assert.match(prompt, /Use our test layers/);
    assert.ok(!prompt.includes('P-199 '));
});

test('markdown escapes HTML from Jira/AI and links every key', () => {
    assert.equal(esc('<img onerror=x>'), '&lt;img onerror=x&gt;');
    const issues = [normalizeIssue(issue('A-1', { components: ['API'] }))];
    const md = defectReportMarkdown({
        title: 'T', jql: 'x', metrics: defectMetrics(issues), previous: null, jiraUrl: 'https://acme.atlassian.net/',
        analysis: { executiveSummary: '<script>alert(1)</script>', themes: [{ name: 'n', rootCause: 'r', whyEscaped: '', prevention: '', ticketKeys: ['A-1'] }], risks: [], recommendations: [] },
    });
    assert.ok(!md.includes('<script>'));
    assert.match(md, /\[A-1\]\(https:\/\/acme\.atlassian\.net\/browse\/A-1\)/);

    const dm = deliveryMetrics(issues, null);
    const rel = deliveryReportMarkdown({ title: 'R', context: { kind: 'release', name: 'v1' }, metrics: dm, analysis: null, jiraUrl: '' });
    assert.match(rel, /## Not done \(1\)/);
});

test('bug description drops blank steps and falls back to TBD', () => {
    const base = { environment: '', preconditions: '', expected: '', actual: '' };
    assert.match(bugDescriptionMarkdown({ ...base, steps: ['', ' '] }), /1\. TBD/);
    assert.match(bugDescriptionMarkdown({ ...base, steps: ['open', '', 'click'] }), /1\. open\n2\. click/);
});
