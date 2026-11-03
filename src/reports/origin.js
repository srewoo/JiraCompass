// Regression vs existing: blame the lines a bug's fix PR/MR changed (the SZZ approach).
// If the newest commit behind those lines landed shortly before the bug was reported, the bug is
// likely a regression from that change; if the code is older, the bug likely sat there all along.
import { mapLimit } from '../utils.js';

// ponytail: caps keep a report to ~100 git calls (GitHub search allows 30/min); raise if teams need more.
export const MAX_TRACED_BUGS = 25;
const MAX_FILES_PER_FIX = 8;
const CONCURRENCY = 3;

const SKIP_PATH = new RegExp([
    '(^|/)(tests?|__tests__|__mocks__|spec|fixtures|docs?)/',
    '\\.(test|spec)\\.[a-z]+$', '_test\\.go$', 'Tests?\\.(java|kt|cs)$',
    '\\.(md|txt|lock|snap|svg|png|jpe?g|gif)$',
    '(^|/)(package-lock\\.json|yarn\\.lock|pnpm-lock\\.yaml|go\\.sum|Gemfile\\.lock|poetry\\.lock|Cargo\\.lock)$',
].join('|'), 'i');

/** Tests, docs and lockfiles say nothing about where a bug came from. */
export const isSourcePath = (path) => !SKIP_PATH.test(path);

// Blank lines, lone brackets and comments carry no logic, so blaming them points at the wrong commit.
const TRIVIAL = /^([{}()[\];,]*|\/\/.*|#.*|\/?\*.*|<!--.*|--.*)$/;
const squash = (s) => s.replace(/\s+/g, '');

/**
 * Old-file line numbers a unified diff deleted or changed, skipping trivial lines and
 * whitespace-only edits (a deleted line that reappears in the same hunk ignoring whitespace).
 */
export function deletedLines(patch) {
    const out = [];
    let old = 0;
    let inHunk = false;
    let del = [];
    let add = new Set();
    const flush = () => {
        del.filter(d => !TRIVIAL.test(d.text.trim()) && !add.has(squash(d.text))).forEach(d => out.push(d.n));
        del = []; add = new Set();
    };
    for (const raw of String(patch || '').split('\n')) {
        const h = raw.match(/^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/);
        if (h) { flush(); old = Number(h[1]); inHunk = true; continue; }
        if (!inHunk || raw.startsWith('\\')) continue;
        if (raw.startsWith('-')) del.push({ n: old++, text: raw.slice(1) });
        else if (raw.startsWith('+')) add.add(squash(raw.slice(1)));
        else old++;
    }
    flush();
    return out;
}

/** Jira keys in commit/PR text, so a regression links back to the story that caused it. */
export function extractJiraKeys(text, exclude) {
    const keys = String(text || '').toUpperCase().match(/\b[A-Z][A-Z0-9]+-\d+\b/g) || [];
    return [...new Set(keys)].filter(k => k !== exclude);
}

const time = (d) => Date.parse(d);

/**
 * blamed: [{ sha, date, ... }] for each changed line. Commits dated after the bug was reported
 * cannot have caused it, so they are ignored. The newest remaining commit is the likely cause.
 */
export function classifyOrigin({ bugCreated, blamed, windowDays }) {
    if (!blamed.length) return { verdict: 'unknown', reason: 'Could not blame the changed lines' };
    const created = time(bugCreated);
    const before = blamed.filter(b => time(b.date) <= created);
    if (!before.length) return { verdict: 'unknown', reason: 'Changed lines were all edited after the bug was reported' };
    const cause = before.reduce((a, b) => (time(b.date) > time(a.date) ? b : a));
    const ageDays = Math.floor((created - time(cause.date)) / 86400000);
    return { verdict: ageDays <= windowDays ? 'regression' : 'existing', ageDays, cause: { ...cause } };
}

/** One bug: find its fix, blame what the fix changed, classify. `client` comes from gitApi.gitClient. */
async function traceOne(client, bug, windowDays) {
    const fix = await client.findFix(bug.key);
    if (!fix) return { verdict: 'unknown', reason: 'No merged PR/MR mentions this key' };
    if (!fix.baseSha) return { verdict: 'unknown', fix, reason: 'Fix has no base commit to blame' };
    const files = (await client.files(fix))
        .filter(f => isSourcePath(f.path))
        .map(f => ({ path: f.path, lines: deletedLines(f.patch) }))
        .filter(f => f.lines.length)
        .slice(0, MAX_FILES_PER_FIX);
    if (!files.length) return { verdict: 'unknown', fix, reason: 'Fix only added code or touched tests/config' };
    const result = classifyOrigin({ bugCreated: bug.created, blamed: await client.blame(fix, files), windowDays });
    if (result.cause) {
        if (!result.cause.prUrl && client.causePr) Object.assign(result.cause, await client.causePr(fix, result.cause.sha).catch(() => ({})));
        result.cause.jiraKeys = extractJiraKeys(`${result.cause.title} ${result.cause.prTitle || ''}`, bug.key);
    }
    return { ...result, fix };
}

const ORDER = { regression: 0, existing: 1, unknown: 2 };

/** Groups regressions by the change that caused them; a change behind 2+ bugs is worth a retro. */
export function topCauses(items) {
    const groups = new Map();
    for (const it of items.filter(i => i.verdict === 'regression')) {
        const c = it.cause;
        const id = c.prUrl || c.url || c.sha;
        const g = groups.get(id) || { title: c.prTitle || c.title, url: c.prUrl || c.url, jiraKeys: c.jiraKeys || [], bugs: [] };
        g.bugs.push(it.key);
        groups.set(id, g);
    }
    return [...groups.values()].sort((a, b) => b.bugs.length - a.bugs.length);
}

/** Traces the most recently resolved bugs. Per-bug failures become "unknown" rows, never a failed report. */
export async function traceOrigins(client, issues, { windowDays = 30, limit = MAX_TRACED_BUGS, onStage = () => {} } = {}) {
    const resolved = issues.filter(i => i.statusCategory === 'done' && i.created);
    const picked = [...resolved].sort((a, b) => String(b.resolved).localeCompare(String(a.resolved))).slice(0, limit);
    const items = [];
    let rateLimited = false;
    let stopped = '';
    await mapLimit(picked, CONCURRENCY, async (bug) => {
        const base = { key: bug.key, summary: bug.summary, components: bug.components || [] };
        if (stopped) return items.push({ ...base, verdict: 'unknown', reason: 'Skipped: tracing stopped (see above)' });
        try {
            items.push({ ...base, ...(await traceOne(client, bug, windowDays)) });
        } catch (e) {
            if (e.rateLimited) rateLimited = true;
            if (e.fatal) stopped = e.message; // same failure would repeat for every bug
            items.push({ ...base, verdict: 'unknown', reason: e.message });
        }
        onStage(`Tracing bug origin in git… ${items.length}/${picked.length}`);
    });
    items.sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || (a.ageDays ?? 1e9) - (b.ageDays ?? 1e9));
    const counts = { regression: 0, existing: 0, unknown: 0 };
    items.forEach(i => { counts[i.verdict] += 1; });
    const result = { windowDays, checked: picked.length, resolvedTotal: resolved.length, counts, items, causes: topCauses(items), rateLimited, stopped };
    return { ...result, findings: originFindings(result) };
}

const pctOf = (n, d) => Math.round((n / d) * 100);
const medianOf = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2)) : null;
};

/**
 * Rule-based conclusions from the trace. Every sentence is computed from the data, so none can be
 * hallucinated; each carries the bug keys that back it.
 */
export function originFindings({ windowDays, counts, items, causes, stopped }) {
    const out = [];
    if (stopped) out.push({ text: `Tracing stopped early: ${stopped}`, keys: [] });
    const classified = counts.regression + counts.existing;
    if (!classified) {
        if (items.length && !stopped) out.push({ text: `None of the ${items.length} traced bugs could be classified. Fix PRs/MRs must mention the Jira key and change existing code for tracing to work.`, keys: [] });
        return out;
    }
    const regs = items.filter(i => i.verdict === 'regression');
    const olds = items.filter(i => i.verdict === 'existing');
    const share = pctOf(counts.regression, classified);
    out.push({
        text: `${counts.regression} of ${classified} classified bugs (${share}%) are likely regressions: the code their fix changed was modified at most ${windowDays} days before the bug was reported.`,
        keys: regs.map(i => i.key),
    });
    if (share >= 50) out.push({ text: 'Recent changes are the main source of defects in this period. Review and test depth on new merges matters more than coverage of older code.', keys: regs.map(i => i.key) });
    else if (olds.length) out.push({ text: 'Most defects live in older code rather than recent changes. They are latent bugs that testing missed; coverage of those areas matters more than review of new merges.', keys: olds.map(i => i.key) });
    if (olds.length) out.push({ text: `The code behind existing bugs had been in place for a median of ${medianOf(olds.map(i => i.ageDays))} days before the bug was reported.`, keys: olds.map(i => i.key) });
    if (regs.length) out.push({ text: `Regressions surfaced a median of ${medianOf(regs.map(i => i.ageDays))} days after the change that caused them landed.`, keys: regs.map(i => i.key) });
    causes.filter(c => c.bugs.length >= 2).slice(0, 3).forEach(c => out.push({
        text: `One change, "${c.title}"${c.jiraKeys.length ? ` (${c.jiraKeys.join(', ')})` : ''}, is behind ${c.bugs.length} regressions. It is a candidate for a retro and for tests on the code it touched.`,
        keys: c.bugs, url: c.url,
    }));
    const byComp = new Map();
    regs.forEach(i => i.components.forEach(c => byComp.set(c, [...(byComp.get(c) || []), i.key])));
    const [topComp, compKeys] = [...byComp.entries()].sort((a, b) => b[1].length - a[1].length)[0] || [];
    if (compKeys?.length >= 2 && compKeys.length / regs.length >= 0.5) {
        out.push({ text: `${compKeys.length} of ${regs.length} regressions are in ${topComp}. Changes there are breaking things more often than elsewhere.`, keys: compKeys });
    }
    if (counts.unknown / items.length >= 0.4) {
        out.push({ text: `${counts.unknown} of ${items.length} traced bugs stayed unknown, so treat these conclusions as indicative. Putting the Jira key in PR/MR titles improves coverage.`, keys: [] });
    }
    return out;
}
