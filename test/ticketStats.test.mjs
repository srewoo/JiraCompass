import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverage, isDone, overview, projectBreakdown, statusPriorityTable, tally, timeStats, weeklyFlow, workload } from '../src/analysis/ticketStats.js';
import { NO_CUSTOMER, extractCustomerName } from '../src/analysis/customers.js';
import { splitRecommendation } from '../src/analysis/insights.js';
import { emailProblem, jiraUrlProblem } from '../src/settingsChecks.js';

const ticket = (id, over = {}) => ({ id, summary: '', status: 'To Do', priority: 'High', assignee: 'Ana', analysis: 'text', analysisStatus: 'success', rca: 'Race', impact: 'Checkout', labels: [], ...over });

test('isDone ignores negated statuses', () => {
    for (const s of ['Done', 'Closed', 'Resolved - Fixed', 'Completed']) assert.equal(isDone({ status: s }), true, s);
    for (const s of ['Not Done', 'Incomplete', 'Unresolved', 'In Progress', '', undefined]) assert.equal(isDone({ status: s }), false, String(s));
});

test('overview counts each ticket once and leaves unusable analyses out of the causes', () => {
    const o = overview([ticket('A-1'), ticket('A-1'), ticket('A-2', { status: 'Done' }), ticket('A-3', { rca: 'Unknown', impact: 'General' }), ticket('A-4', { analysisStatus: 'failed' })]);
    assert.deepEqual([o.total, o.open, o.done, o.donePct], [4, 3, 1, 25]);
    assert.deepEqual(o.rootCauses, [{ key: 'Race', count: 2, pct: 50 }]);
    assert.equal(overview([]).donePct, 0);
});

test('coverage splits complete from missing', () => {
    const c = coverage([ticket('A-1'), ticket('A-2', { rca: '' }), ticket('A-3', { impact: 'Unknown' })]);
    assert.deepEqual([c.total, c.complete.length, c.missingRca.length, c.missingImpact.length], [3, 1, 1, 1]);
});

test('status by priority keeps custom and missing priorities, and rows add up', () => {
    const { priorities, rows } = statusPriorityTable([ticket('A-1'), ticket('A-2', { priority: null }), ticket('A-3', { priority: 'P0' }), ticket('A-4', { priority: 'Highest', status: 'Done' })]);
    assert.deepEqual(priorities, ['Highest', 'High', 'None', 'P0']);
    for (const r of rows) assert.equal(Object.values(r.counts).reduce((a, b) => a + b, 0), r.total);
    assert.equal(rows.reduce((n, r) => n + r.total, 0), 4);
});

test('workload flags people over 1.5x the average', () => {
    const w = workload([...Array(8)].map((_, i) => ticket(`A-${i}`)).concat(ticket('A-8', { assignee: 'Bo' }), ticket('A-9', { assignee: '', status: 'Done' })));
    assert.deepEqual(w.map(p => [p.name, p.open, p.closed, p.overloaded]), [['Ana', 8, 0, true], ['Bo', 1, 0, false], ['Unassigned', 0, 1, false]]);
});

test('timeStats ages, medians, limits and undated tickets', () => {
    const now = new Date('2026-06-30T00:00:00Z');
    const s = timeStats([
        ticket('A-1', { created: '2026-06-20T00:00:00Z' }),
        ticket('A-2', { created: '2026-06-01T00:00:00Z', status: 'Done', resolutiondate: '2026-06-05T00:00:00Z' }),
        ticket('A-3', { created: '2026-06-29T00:00:00Z' }),
        ticket('A-4', { created: 'nonsense' }),
    ], now);
    assert.equal(s.undated, 1);
    assert.equal(s.medianResolve, 4);
    assert.deepEqual(s.atRisk.map(t => [t.id, t.age]), [['A-1', 10]]);
    assert.deepEqual(s.openBuckets.map(b => [b.count, b.urgent]), [[1, 1], [1, 1], [0, 0], [0, 0]]); // the done ticket is left out
    assert.equal(timeStats([], now).avgAge, null);
});

test('weeklyFlow fills empty weeks, caps the range and reports undated done tickets', () => {
    const now = new Date('2026-06-30T00:00:00Z'); // Tuesday; week starts 2026-06-29
    const f = weeklyFlow([
        ticket('A-1', { created: '2026-06-10T00:00:00Z', status: 'Done', resolutiondate: '2026-06-29T00:00:00Z' }),
        ticket('A-2', { created: '2026-06-30T00:00:00Z' }),
        ticket('A-3', { created: '2026-06-24T00:00:00Z', status: 'Done' }),
        ticket('A-4', { created: '2026-06-24T00:00:00Z', resolutiondate: '2026-06-29T00:00:00Z' }), // reopened, so not resolved
    ], { now });
    assert.deepEqual(f.weekly.map(w => [w.week, w.created, w.resolved]), [['2026-06-08', 1, 0], ['2026-06-15', 0, 0], ['2026-06-22', 2, 0], ['2026-06-29', 1, 1]]);
    assert.equal(f.undatedDone, 1);
    const capped = weeklyFlow([ticket('A-1', { created: '2024-01-01T00:00:00Z' }), ticket('A-2', { created: '2026-06-30T00:00:00Z' })], { now });
    assert.deepEqual([capped.weekly.length, capped.created], [12, 1]);
    assert.deepEqual(weeklyFlow([], { now }).weekly, []);
});

test('projectBreakdown and tally', () => {
    const [first] = projectBreakdown([ticket('PAY-1', { issuetype: 'Bug' }), ticket('PAY-2', { summary: 'Audit log' }), ticket('WEB-1')]);
    assert.deepEqual(first, { project: 'PAY', total: 2, bugs: 1, help: 0, audit: 1, other: 0, bugPct: 50 });
    assert.deepEqual(tally(['a', 'b', 'a'], x => [x]).map(t => t.key), ['a', 'b']);
});

test('extractCustomerName falls back when nothing looks like a name', () => {
    assert.match(extractCustomerName({ summary: '[Acme] Webhook fails' }), /acme/i);
    assert.equal(extractCustomerName({ summary: '' }), NO_CUSTOMER);
});

test('splitRecommendation drops emoji markers and keeps the content', () => {
    const r = splitRecommendation('🎯 HIGH: Add idempotency keys\n📊 Impact: Stops double charges\n⏱️ Timeline: 1 sprint');
    assert.deepEqual(r, { priority: 'High', action: 'Add idempotency keys', details: [{ label: 'Impact', text: 'Stops double charges' }, { label: 'Timeline', text: '1 sprint' }] });
    assert.deepEqual(splitRecommendation('1. Just text'), { priority: null, action: 'Just text', details: [] });
});

test('single-field Jira checks', () => {
    assert.equal(jiraUrlProblem('https://acme.atlassian.net/'), null);
    assert.match(jiraUrlProblem('acme.atlassian.net'), /not valid/);
    assert.match(jiraUrlProblem('https://acme.atlassian.net/browse/A-1'), /only the site address/);
    assert.equal(emailProblem('a@b.co'), null);
    assert.ok(emailProblem('a@b'));
});
