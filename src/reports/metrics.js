// Pure report math. Numbers are computed here, never by the LLM.
import { toPlainText, commentsToText } from '../adf.js';

// Jira Cloud defaults; overridden per site by discoverFieldMap() in service.js.
export const DEFAULT_FIELD_MAP = Object.freeze({
    storyPoints: 'customfield_10016',
    sprint: 'customfield_10020',
    flagged: 'customfield_10021',
    severity: null,
});

/** Picks custom field ids by name from GET /rest/api/3/field. */
export function fieldMapFrom(fields) {
    const byName = (re) => fields.find(f => re.test(f.name || ''))?.id || null;
    return {
        storyPoints: byName(/^story point estimate$/i) || byName(/^story points?$/i) || DEFAULT_FIELD_MAP.storyPoints,
        sprint: byName(/^sprint$/i) || DEFAULT_FIELD_MAP.sprint,
        flagged: byName(/^flagged$/i) || DEFAULT_FIELD_MAP.flagged,
        severity: byName(/^severity$/i),
    };
}

const DAY_MS = 86400000;

const fieldText = (v) => (v == null ? '' : typeof v === 'string' ? v : v.value || v.name || '');

export function normalizeIssue(issue, fieldMap = DEFAULT_FIELD_MAP) {
    const f = issue.fields || {};
    const points = f[fieldMap.storyPoints] ?? f.storyPoints;
    const changelog = issue.changelog || {};
    return {
        key: issue.key,
        summary: f.summary || '',
        type: f.issuetype?.name || '',
        status: f.status?.name || '',
        statusCategory: f.status?.statusCategory?.key || guessCategory(f.status?.name),
        priority: f.priority?.name || 'None',
        components: (f.components || []).map(c => c.name),
        labels: f.labels || [],
        fixVersions: (f.fixVersions || []).map(v => v.name),
        sprints: Array.isArray(f[fieldMap.sprint]) ? f[fieldMap.sprint] : [],
        assignee: f.assignee?.displayName || 'Unassigned',
        reporter: f.reporter?.displayName || '',
        created: f.created || null,
        resolved: f.resolutiondate || null,
        storyPoints: Number(points ?? 0) || 0,
        estimated: points != null,
        flagged: Array.isArray(f[fieldMap.flagged]) && f[fieldMap.flagged].length > 0,
        severity: fieldMap.severity ? fieldText(f[fieldMap.severity]) : '',
        blockedBy: (f.issuelinks || [])
            .filter(l => /block/i.test(l.type?.name || '') && l.inwardIssue
                && l.inwardIssue.fields?.status?.statusCategory?.key !== 'done')
            .map(l => l.inwardIssue.key),
        description: toPlainText(f.description, 600),
        environment: toPlainText(f.environment, 200),
        comments: commentsToText(f.comment, { last: 3, maxEach: 250 }),
        histories: changelog.histories || [],
        changelogTruncated: (changelog.total ?? 0) > (changelog.histories?.length ?? 0),
    };
}

function guessCategory(statusName = '') {
    const s = statusName.toLowerCase();
    if (/done|closed|resolved|complete|released|won't|cancel/.test(s)) return 'done';
    if (/to ?do|open|backlog|new|selected/.test(s)) return 'new';
    return 'indeterminate';
}

const isDone = (i) => i.statusCategory === 'done';

export function countBy(items, keyFn) {
    const out = {};
    for (const item of items) {
        const keys = [].concat(keyFn(item));
        for (const k of (keys.length ? keys : ['None'])) out[k] = (out[k] || 0) + 1;
    }
    return out;
}

export function sortedEntries(counts, limit = Infinity) {
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
}

export function median(values) {
    if (!values.length) return null;
    const s = [...values].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function percentile(values, p) {
    if (!values.length) return null;
    const s = [...values].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

const daysBetween = (a, b) => (new Date(b) - new Date(a)) / DAY_MS;
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

function statusChanges(issue) {
    return issue.histories
        .flatMap(h => (h.items || [])
            .filter(it => it.field === 'status')
            .map(it => ({ at: h.created, from: it.fromString || '', to: it.toString || '' })))
        .sort((a, b) => new Date(a.at) - new Date(b.at));
}

/** A reopen = leaving a done-category status, or entering a status named like "Reopened". */
export function countReopens(issue, doneStatusNames) {
    return statusChanges(issue).filter(c =>
        /reopen/i.test(c.to) || (doneStatusNames.has(c.from.toLowerCase()) && !doneStatusNames.has(c.to.toLowerCase()))
    ).length;
}

const VERIFY_STATUS = /\b(qa|test|testing|verif\w*|uat|review)\b/i;
const BACK_TO_DEV = /progress|to ?do|open|dev|reopen|backlog|fix/i;

/** QA rejections: moved from a verification status back to development. Counted separately from reopens. */
export function countQaRejections(issue) {
    return statusChanges(issue).filter(c => VERIFY_STATUS.test(c.from) && BACK_TO_DEV.test(c.to) && !VERIFY_STATUS.test(c.to)).length;
}

function doneNamesFrom(issues) {
    const names = new Set(['done', 'closed', 'resolved']);
    issues.filter(isDone).forEach(i => names.add(i.status.toLowerCase()));
    return names;
}

/** ISO week start (Monday) as YYYY-MM-DD. */
export function weekStart(dateLike) {
    const d = new Date(dateLike);
    const day = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - day);
    return d.toISOString().slice(0, 10);
}

/** Every week from `from` to `to` inclusive, so empty weeks show as zero instead of disappearing. */
export function weekRange(from, to) {
    const out = [];
    const end = weekStart(to);
    for (let w = weekStart(from); w <= end; w = weekStart(new Date(new Date(w).getTime() + 7 * DAY_MS))) out.push(w);
    return out;
}

// Release-gate thresholds. 'critical' is the default: on Blocker/Critical/Major schemes "Major" is the
// everyday default priority and must not block a release.
export const GATE_THRESHOLDS = {
    critical: { label: 'Highest / Blocker / Critical / S1', re: /highest|blocker|critical|urgent|\bs1\b|\bp0\b|sev ?1/i },
    high: { label: 'High / Major / S2 and above', re: /highest|blocker|critical|urgent|\bs1\b|\bp0\b|sev ?1|\bhigh\b|major|\bs2\b|\bp1\b|sev ?2/i },
};
const severeFor = (threshold = 'critical') => {
    const re = (GATE_THRESHOLDS[threshold] || GATE_THRESHOLDS.critical).re;
    return (i) => re.test(i.priority) || re.test(i.severity);
};
const isSevere = severeFor('critical');

/**
 * Defect metrics for bugs CREATED in the window.
 * `resolvedCohort` = bugs RESOLVED in the window (any creation date); MTTR uses it to avoid survivorship bias.
 */
export function defectMetrics(issues, { now = new Date(), since = null, resolvedCohort = null } = {}) {
    const doneNames = doneNamesFrom(issues);
    const closed = issues.filter(isDone);
    const open = issues.filter(i => !isDone(i));
    const fixed = (resolvedCohort || issues).filter(i => i.resolved);
    const resolveDays = fixed.map(i => daysBetween(i.created, i.resolved)).filter(d => d >= 0);
    const reopened = issues.filter(i => countReopens(i, doneNames) > 0);
    const qaRejected = issues.filter(i => countQaRejections(i) > 0);

    const firstCreated = issues.reduce((min, i) => (i.created && i.created < min ? i.created : min), now.toISOString());
    const weeks = Object.fromEntries(weekRange(since || firstCreated, now).map(w => [w, { week: w, created: 0, resolved: 0 }]));
    for (const i of issues) if (weeks[weekStart(i.created)]) weeks[weekStart(i.created)].created++;
    for (const i of fixed) if (weeks[weekStart(i.resolved)]) weeks[weekStart(i.resolved)].resolved++;

    return {
        total: issues.length,
        open: open.length,
        closed: closed.length,
        severeOpen: open.filter(isSevere).length,
        resolvedInPeriod: fixed.length,
        mttrBasis: resolvedCohort ? 'resolved in period' : 'created in period',
        mttrMedianDays: round1(median(resolveDays)),
        mttrP90Days: round1(percentile(resolveDays, 90)),
        reopened: reopened.length,
        reopenRate: issues.length ? reopened.length / issues.length : 0,
        qaRejected: qaRejected.length,
        byPriority: countBy(issues, i => i.priority),
        bySeverity: issues.some(i => i.severity) ? countBy(issues, i => i.severity || 'None') : null,
        byComponent: countBy(issues, i => i.components),
        byStatus: countBy(issues, i => i.status),
        byAssignee: countBy(open, i => i.assignee),
        weekly: Object.values(weeks),
        oldestOpen: open
            .map(i => ({ key: i.key, summary: i.summary, priority: i.priority, ageDays: Math.floor(daysBetween(i.created, now)) }))
            .sort((a, b) => b.ageDays - a.ageDays)
            .slice(0, 5),
        reopenedKeys: reopened.map(i => i.key),
        changelogTruncated: issues.filter(i => i.changelogTruncated).length,
    };
}

/** True when the issue joined the sprint after it started (changelog fallback when no sprint report). */
export function addedAfterStart(issue, sprint) {
    if (!sprint?.startDate) return false;
    const start = new Date(sprint.startDate);
    if (issue.created && new Date(issue.created) > start) return true;
    const id = String(sprint.id);
    return issue.histories.some(h => new Date(h.created) > start && (h.items || []).some(it =>
        it.field === 'Sprint' && splitIds(it.to).includes(id) && !splitIds(it.from).includes(id)));
}

const splitIds = (v) => String(v || '').split(',').map(s => s.trim()).filter(Boolean);

function firstWorkStarted(issue) {
    const change = statusChanges(issue).find(c => !/to ?do|open|backlog|new|selected|ready/i.test(c.to));
    return change?.at || null;
}

const isBug = (i) => /bug|defect/i.test(i.type);

/**
 * Release gate is a rule, not an LLM opinion. The LLM only explains it.
 * `extraOpenBugs` = bugs found in the release (Affects Version) but not scheduled into it.
 */
export function releaseGate(issues, { threshold = 'critical', extraOpenBugs = [] } = {}) {
    const rule = GATE_THRESHOLDS[threshold] || GATE_THRESHOLDS.critical;
    const openBugs = [...issues.filter(i => isBug(i) && !isDone(i)), ...extraOpenBugs];
    const severe = openBugs.filter(severeFor(threshold));
    const openOther = issues.filter(i => !isBug(i) && !isDone(i));
    const ruleNote = `Rule: NO-GO if any open bug is ${rule.label}`;
    if (severe.length) return { verdict: 'NO-GO', reasons: [`${severe.length} open blocking bug(s): ${severe.map(i => i.key).join(', ')}`, ruleNote] };
    const reasons = [];
    if (openBugs.length) reasons.push(`${openBugs.length} open lower-severity bug(s)`);
    if (openOther.length) reasons.push(`${openOther.length} unfinished non-bug issue(s)`);
    if (extraOpenBugs.length) reasons.push(`${extraOpenBugs.length} open bug(s) affecting this version but not fixed in it`);
    reasons.push(ruleNote);
    return reasons.length > 1 ? { verdict: 'GO WITH RISKS', reasons } : { verdict: 'GO', reasons: ['All issues done, no open bugs', ruleNote] };
}

/**
 * Sprint or release delivery metrics. Pass sprint=null for a release.
 * `sprintReport` (from Jira's sprint report) is authoritative for done-at-close / added / removed;
 * without it, closed sprints use resolutiondate <= completeDate and scope-add comes from the changelog.
 */
export function deliveryMetrics(issues, sprint = null, sprintReport = null, { gateThreshold = 'critical', extraOpenBugs = [] } = {}) {
    const closedAt = sprint?.state === 'closed' && sprint.completeDate ? new Date(sprint.completeDate) : null;
    const doneInScope = (i) => {
        if (sprintReport) return sprintReport.completedKeys.has(i.key);
        if (closedAt) return i.resolved ? new Date(i.resolved) <= closedAt : isDone(i);
        return isDone(i);
    };
    const done = issues.filter(doneInScope);
    const notDone = issues.filter(i => !doneInScope(i));
    const addedKeys = new Set(sprint
        ? (sprintReport ? [...sprintReport.addedKeys] : issues.filter(i => addedAfterStart(i, sprint)).map(i => i.key))
        : []);
    const removed = sprintReport?.removed || [];
    const committed = issues.filter(i => !addedKeys.has(i.key));
    const committedRemoved = removed.filter(r => !addedKeys.has(r.key));
    const pts = (list) => list.reduce((s, i) => s + (i.storyPoints || 0), 0);
    const hasEstimates = issues.some(i => i.estimated);

    const committedTotal = hasEstimates ? pts(committed) + pts(committedRemoved) : committed.length + committedRemoved.length;
    const committedDone = hasEstimates ? pts(committed.filter(doneInScope)) : committed.filter(doneInScope).length;

    const cycleDays = done
        .map(i => { const s = firstWorkStarted(i); return s && i.resolved ? daysBetween(s, i.resolved) : null; })
        .filter(d => d != null && d >= 0);

    const bugs = issues.filter(isBug);
    const inWindow = (d) => sprint?.startDate && d && new Date(d) >= new Date(sprint.startDate)
        && (!sprint.endDate || new Date(d) <= new Date(sprint.completeDate || sprint.endDate));
    const brief = (i) => ({ key: i.key, summary: i.summary, status: i.status, assignee: i.assignee, priority: i.priority });

    return {
        total: issues.length,
        hasEstimates,
        commitmentBasis: hasEstimates ? 'points' : 'issues',
        committedCount: committed.length + committedRemoved.length,
        committedPoints: pts(committed) + pts(committedRemoved),
        addedCount: addedKeys.size,
        addedPoints: pts(issues.filter(i => addedKeys.has(i.key))),
        removed,
        doneCount: done.length,
        donePoints: pts(done),
        totalPoints: pts(issues),
        completionRate: issues.length ? done.length / issues.length : 0,
        commitmentMet: committedTotal ? committedDone / committedTotal : 0,
        carryOver: notDone.map(brief),
        cycleMedianDays: round1(median(cycleDays)),
        cycleSample: cycleDays.length,
        bugsTotal: bugs.length,
        bugsFixed: bugs.filter(doneInScope).length,
        bugsFoundInWindow: sprint ? bugs.filter(i => inWindow(i.created)).length : bugs.length,
        openBugs: [...bugs.filter(i => !doneInScope(i)), ...extraOpenBugs].map(brief),
        affectedOnlyBugs: extraOpenBugs.length,
        unestimatedCommitted: hasEstimates ? committed.filter(i => !i.estimated).length : 0,
        byType: countBy(issues, i => i.type),
        byStatus: countBy(issues, i => i.status),
        blockers: notDone
            .filter(i => i.flagged || i.blockedBy?.length || /highest|blocker|critical/i.test(i.priority))
            .map(i => ({ key: i.key, summary: i.summary, priority: i.priority, flagged: i.flagged, blockedBy: i.blockedBy || [] })),
        addedKeys: [...addedKeys],
        gate: sprint ? null : releaseGate(issues, { threshold: gateThreshold, extraOpenBugs }),
        source: sprintReport ? 'jira sprint report' : (sprint ? 'changelog' : 'fix version'),
        changelogTruncated: issues.filter(i => i.changelogTruncated).length,
    };
}

/** % change, or null when there is no baseline or the base is too small for % to mean anything. */
export function delta(current, previous, minBase = 5) {
    if (previous == null || current == null || Math.abs(previous) < minBase) return null;
    return Math.round(((current - previous) / previous) * 100);
}

/** Rates (0..1) compare in percentage points, not % of a %. */
export function deltaPoints(current, previous) {
    if (previous == null || current == null) return null;
    return Math.round((current - previous) * 100);
}
