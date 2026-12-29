// Pure counts behind the results overview and breakdowns. The components only render these.
import { weekRange, weekStart } from '../reports/metrics.js';

const DONE = ['done', 'closed', 'resolved', 'complete', 'completed'];
const DAY_MS = 86400000;
const PRIORITY_ORDER = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];
/** Days an open ticket may age before it counts as at risk. */
export const SLA_DAYS = { Highest: 3, High: 7, Medium: 14, Low: 30, Lowest: 60 };
const DEFAULT_SLA_DAYS = 14;

const blank = (v) => !v || v.trim() === '';
const pct = (n, total) => (total > 0 ? (n / total) * 100 : 0);
const sum = (items, f) => items.reduce((s, i) => s + f(i), 0);

// 'Not Done' or 'Incomplete' would match a plain substring test, so negations are excluded.
export const isDone = (ticket) => {
    const s = (ticket.status || '').toLowerCase();
    return DONE.some(d => s.includes(d)) && !/\b(not|un|in)[ -]?(done|closed|resolved|complete)/.test(s);
};
export const uniqueTickets = (tickets) => [...new Map(tickets.map(t => [t.id, t])).values()];

const analysed = (t) => t.analysisStatus === 'success' && !blank(t.analysis);
export const hasRca = (t) => analysed(t) && !blank(t.rca) && !['Unable to determine', 'Unknown'].includes(t.rca);
export const hasImpact = (t) => analysed(t) && !blank(t.impact) && !['Unknown', 'General'].includes(t.impact);

/** [{ key, count, pct }] by count, largest first. `valuesOf` returns the values one item contributes. */
export function tally(items, valuesOf) {
    const counts = new Map();
    items.forEach(item => valuesOf(item).forEach(v => counts.set(v, (counts.get(v) || 0) + 1)));
    return [...counts].map(([key, count]) => ({ key, count, pct: pct(count, items.length) })).sort((a, b) => b.count - a.count);
}

export function overview(tickets) {
    const all = uniqueTickets(tickets);
    const done = all.filter(isDone).length;
    return {
        total: all.length,
        done,
        open: all.length - done,
        donePct: pct(done, all.length),
        rootCauses: tally(all, t => (hasRca(t) ? [t.rca] : [])).slice(0, 5),
        impacts: tally(all, t => (hasImpact(t) ? [t.impact] : [])).slice(0, 5),
        labels: tally(all, t => t.labels || []).slice(0, 5),
    };
}

export function coverage(tickets) {
    const all = uniqueTickets(tickets);
    return {
        total: all.length,
        missingRca: all.filter(t => !hasRca(t)),
        missingImpact: all.filter(t => !hasImpact(t)),
        complete: all.filter(t => hasRca(t) && hasImpact(t)),
    };
}

/** Known priorities in severity order, then any custom names the site uses. */
export function byPriorityOrder(a, b) {
    const rank = (p) => { const i = PRIORITY_ORDER.indexOf(p); return i === -1 ? PRIORITY_ORDER.length : i; };
    return rank(a) - rank(b) || a.localeCompare(b);
}

/** Every ticket lands in exactly one cell, including custom or missing priorities. */
export function statusPriorityTable(tickets) {
    const priorityOf = (t) => t.priority || 'None';
    const statuses = tally(tickets, t => [t.status || 'Unknown']);
    return {
        priorities: [...new Set(tickets.map(priorityOf))].sort(byPriorityOrder),
        rows: statuses.map(s => {
            const inStatus = tickets.filter(t => (t.status || 'Unknown') === s.key);
            return { status: s.key, total: s.count, counts: Object.fromEntries(tally(inStatus, t => [priorityOf(t)]).map(p => [p.key, p.count])) };
        }),
    };
}

/** Ten people with the most open tickets. Overloaded = more than 1.5x the average total per person shown. */
export function workload(tickets) {
    const people = tally(tickets, t => [t.assignee || 'Unassigned']).map(({ key }) => {
        const mine = tickets.filter(t => (t.assignee || 'Unassigned') === key);
        const closed = mine.filter(isDone).length;
        return { name: key, total: mine.length, closed, open: mine.length - closed, points: sum(mine, t => Number(t.storyPoints) || 0) };
    }).sort((a, b) => b.open - a.open).slice(0, 10);
    const limit = (tickets.length / Math.max(people.length, 1)) * 1.5;
    const max = Math.max(...people.map(p => p.total), 1);
    return people.map(p => ({ ...p, overloaded: p.open > limit, openPct: pct(p.open, max), closedPct: pct(p.closed, max) }));
}

const daysBetween = (from, to) => Math.max(0, Math.floor((to - from) / DAY_MS));
const parseDate = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
const mean = (n) => (n.length ? Math.round(sum(n, x => x) / n.length) : null);
const median = (n) => {
    if (!n.length) return null;
    const s = [...n].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};

const AGE_BUCKETS = [
    { label: '7 days or less', max: 7 }, { label: '8 to 30 days', max: 30 },
    { label: '31 to 90 days', max: 90 }, { label: 'Over 90 days', max: Infinity },
];

const isUrgent = (priority) => /^(highest|high|critical|blocker|urgent)$/i.test(priority || '');

/**
 * Created and resolved per week for the last `weeks` weeks, starting later if the oldest ticket is newer.
 * `undatedDone` = done tickets Jira gives no resolution date for, which the resolved bars cannot show.
 */
export function weeklyFlow(tickets, { now = new Date(), weeks = 12 } = {}) {
    const all = uniqueTickets(tickets).map(t => ({ created: parseDate(t.created), resolved: isDone(t) ? parseDate(t.resolutiondate) : null, done: isDone(t) }));
    const undatedDone = all.filter(t => t.done && !t.resolved).length;
    const created = all.map(t => t.created).filter(Boolean);
    if (!created.length) return { weekly: [], created: 0, resolved: 0, undatedDone };
    const range = weekRange(new Date(Math.min(...created)), now).slice(-weeks);
    const byWeek = new Map(range.map(week => [week, { week, created: 0, resolved: 0 }]));
    const count = (date, key) => { const w = date && byWeek.get(weekStart(date)); if (w) w[key] += 1; };
    all.forEach(t => { count(t.created, 'created'); count(t.resolved, 'resolved'); });
    const weekly = [...byWeek.values()];
    return { weekly, created: sum(weekly, w => w.created), resolved: sum(weekly, w => w.resolved), undatedDone };
}

export function timeStats(tickets, now = new Date()) {
    // Tickets without a readable created date cannot be aged, so they are left out and reported as `undated`.
    const dated = tickets.map(t => ({ t, created: parseDate(t.created) })).filter(x => x.created)
        .map(({ t, created }) => {
            const resolved = isDone(t) ? parseDate(t.resolutiondate) : null;
            return { id: t.id, priority: t.priority, done: isDone(t), age: daysBetween(created, now), resolveDays: resolved && daysBetween(created, resolved) };
        });
    const resolveDays = dated.map(d => d.resolveDays).filter(d => d !== null);
    return {
        undated: tickets.length - dated.length,
        avgAge: mean(dated.map(d => d.age)),
        avgResolve: mean(resolveDays),
        medianResolve: median(resolveDays),
        resolvedCount: resolveDays.length,
        openBuckets: AGE_BUCKETS.map((b, i) => {
            const open = dated.filter(d => !d.done);
            const inBucket = open.filter(d => d.age <= b.max && d.age > (AGE_BUCKETS[i - 1]?.max ?? -1));
            const urgent = inBucket.filter(d => isUrgent(d.priority)).length;
            return { label: b.label, count: inBucket.length, urgent, urgentPct: pct(urgent, open.length), otherPct: pct(inBucket.length - urgent, open.length) };
        }),
        atRisk: dated.filter(d => !d.done && d.age > (SLA_DAYS[d.priority] ?? DEFAULT_SLA_DAYS)).sort((a, b) => b.age - a.age),
    };
}

/** Per project key: bug / help / audit / other, by issue type first and summary wording second. */
export function projectBreakdown(tickets) {
    const kindOf = (t) => {
        const type = (t.type || t.issuetype || '').toLowerCase();
        const text = (t.summary || '').toLowerCase();
        if (['bug', 'defect', 'error'].some(w => type.includes(w)) || ['bug', 'error', 'issue'].some(w => text.includes(w))) return 'bugs';
        if (type.includes('help') || text.includes('help')) return 'help';
        if (type.includes('audit') || text.includes('audit')) return 'audit';
        return 'other';
    };
    const projectOf = (t) => (t.id ? t.id.split('-')[0] : 'Unknown');
    return tally(tickets, t => [projectOf(t)]).map(({ key, count }) => {
        const row = { project: key, total: count, bugs: 0, help: 0, audit: 0, other: 0 };
        tickets.filter(t => projectOf(t) === key).forEach(t => { row[kindOf(t)] += 1; });
        return { ...row, bugPct: pct(row.bugs, count) };
    }).sort((a, b) => b.bugs - a.bugs);
}
