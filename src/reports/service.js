// Orchestration: settings -> Jira fetch -> computed metrics -> one LLM call -> Markdown.
import {
    fetchJiraTickets, fetchJiraTicket, countIssues, createJiraIssue, addAttachment, escapeJql,
    getFieldMap, fetchSprintReport, fetchIssueChangelog, fetchCreateIssueTypes, fetchCreateFields, createIssueLink,
    fetchBoardEstimationField,
} from '../jiraApi';
import { callLLM } from '../llmService';
import { getSettings, setSettings } from '../settingsStore';
import { markdownToAdf } from '../adf.js';
import { mapLimit } from '../utils.js';
import { gitClient, gitConfigured, hasGitAccess } from '../gitApi.js';
import { traceOrigins } from './origin.js';
import { normalizeIssue, defectMetrics, deliveryMetrics } from './metrics.js';
import {
    buildDefectPrompt, buildDeliveryPrompt, buildBugPrompt, parseJsonResponse,
    coerceDefectAnalysis, coerceDeliveryAnalysis, coerceBugDraft, MAX_TICKETS_IN_PROMPT,
} from './prompts.js';
import {
    defectReportMarkdown, deliveryReportMarkdown, defectSlackSummary, deliverySlackSummary, bugDescriptionMarkdown,
} from './markdown.js';

const SETTINGS_KEYS = [
    'jiraUrl', 'jiraEmail', 'jiraToken', 'llmProvider', 'llmModel',
    'apiKey', 'openAIApiKey', 'claudeApiKey', 'tokenSize', 'reportInstructions', 'confluenceSpaceKey',
    'releaseGateThreshold', 'gitProvider', 'gitHost', 'gitToken', 'gitScope', 'gitWindowDays',
];

// ponytail: caps keep a report to a few dozen requests; raise once proven on big projects.
export const MAX_REPORT_ISSUES = 500;
const MAX_CHANGELOG_REFETCH = 40;
const CHANGELOG_CONCURRENCY = 5;

export function loadSettings() {
    return getSettings(SETTINGS_KEYS).then((r) => ({
        creds: { jiraUrl: r.jiraUrl, email: r.jiraEmail, token: r.jiraToken },
        llm: {
            provider: r.llmProvider || 'Gemini', model: r.llmModel, apiKey: r.apiKey,
            openAIApiKey: r.openAIApiKey, claudeApiKey: r.claudeApiKey, tokenSize: r.tokenSize || 8000,
        },
        instructions: r.reportInstructions || {},
        confluenceSpaceKey: r.confluenceSpaceKey || '',
        gateThreshold: r.releaseGateThreshold || 'critical',
        git: { provider: r.gitProvider || '', host: r.gitHost || '', token: r.gitToken || '', scope: r.gitScope || '', windowDays: Number(r.gitWindowDays) || 30 },
    }));
}

export function saveSetting(key, value) {
    return setSettings({ [key]: value });
}

/** Which settings are missing, so the UI can say "connect Jira" before the user clicks Generate. */
export function missingSetup(settings) {
    const missing = [];
    const { creds, llm } = settings;
    if (!creds.jiraUrl || !creds.email || !creds.token) missing.push('Jira connection');
    const keyFor = { Gemini: llm.apiKey, OpenAI: llm.openAIApiKey, Claude: llm.claudeApiKey, Ollama: 'local' };
    if (!keyFor[llm.provider]) missing.push(`${llm.provider} API key`);
    return missing;
}

async function askJson(prompt, llm) {
    const result = await callLLM(prompt, { ...llm, isJson: true });
    return parseJsonResponse(result?.response !== undefined ? result.response : result);
}

export { getFieldMap };

const stripOrder = (jql) => jql.replace(/\s+ORDER\s+BY\s+.*$/i, '');

async function searchNormalized(creds, jql, { changelog = true, fieldOverrides = {} } = {}) {
    const fieldMap = { ...(await getFieldMap(creds)), ...fieldOverrides };
    const raw = await fetchJiraTickets({
        jiraUrl: creds.jiraUrl, email: creds.email, token: creds.token, jql,
        expand: changelog ? 'changelog' : '', limit: MAX_REPORT_ISSUES,
        extraFields: Object.values(fieldMap).filter(Boolean),
    }) || [];
    if (changelog) {
        // Search truncates long histories; refetch the worst offenders so reopen/scope/cycle metrics are right.
        const truncated = raw.filter(i => (i.changelog?.total ?? 0) > (i.changelog?.histories?.length ?? 0)).slice(0, MAX_CHANGELOG_REFETCH);
        await mapLimit(truncated, CHANGELOG_CONCURRENCY, async (i) => {
            try {
                const histories = await fetchIssueChangelog(creds, i.key);
                i.changelog = { histories, total: histories.length };
            } catch { /* keep partial history; metrics flag it as truncated */ }
        });
    }
    return raw.map(i => normalizeIssue(i, fieldMap));
}

/**
 * Builds JQL from the simple form. `scope` is an optional production clause,
 * e.g. `labels = production`; when set, leakage = scoped bugs / all bugs.
 */
export function buildDefectJql({ projectKey, days, scope }) {
    const proj = projectKey ? ` AND project = "${escapeJql(projectKey)}"` : '';
    const scoped = scope?.trim() ? ` AND (${scope.trim()})` : '';
    const base = `issuetype = Bug${proj}${scoped}`;
    const cur = `created >= -${days}d`;
    const prev = `created >= -${days * 2}d AND created < -${days}d`;
    return {
        current: `${base} AND ${cur} ORDER BY created DESC`,
        previous: `${base} AND ${prev}`,
        resolvedCurrent: `${base} AND resolved >= -${days}d`,
        resolvedPrevious: `${base} AND resolved >= -${days * 2}d AND resolved < -${days}d`,
        allBugs: scoped ? { current: `issuetype = Bug${proj} AND ${cur}`, previous: `issuetype = Bug${proj} AND ${prev}` } : null,
        since: new Date(Date.now() - days * 86400000).toISOString(),
    };
}

async function leakageFor(creds, scopedJql, allJql) {
    const [prod, all] = await Promise.all([countIssues(creds, stripOrder(scopedJql)), countIssues(creds, allJql)]);
    return all ? { prod, all, rate: prod / all } : null;
}

/** Git trace for the report. A git failure is reported in the section, never fails the whole report. */
async function traceGit(git, issues, onStage) {
    if (!gitConfigured(git)) return { error: 'Git is not set up. Add a GitHub/GitLab token and search scope in Settings → Git.' };
    if (!(await hasGitAccess(git))) return { error: 'The extension has no access to your git host yet. Click "Test git connection" in Settings → Git to grant it.' };
    onStage('Tracing bug origin in git…');
    try {
        return await traceOrigins(gitClient(git), issues, { windowDays: git.windowDays, onStage });
    } catch (e) {
        return { error: e.message };
    }
}

export async function runDefectReport({ jql, queries = null, title, traceOrigin = false, onStage = () => {} }) {
    const s = await loadSettings();
    onStage('Fetching defects from Jira…');
    const [issues, totalMatched] = await Promise.all([
        searchNormalized(s.creds, jql),
        countIssues(s.creds, stripOrder(jql)).catch(() => null),
    ]);
    if (!issues.length) throw new Error('No defects matched that query. Widen the date range or check the scope clause.');

    let resolvedCohort = null;
    let previous = null;
    let leakage = null;
    if (queries) {
        onStage('Fetching resolved bugs and previous period for comparison…');
        const [resolvedNow, prevIssues, resolvedPrev] = await Promise.all([
            searchNormalized(s.creds, queries.resolvedCurrent, { changelog: false }),
            searchNormalized(s.creds, queries.previous),
            searchNormalized(s.creds, queries.resolvedPrevious, { changelog: false }),
        ]);
        resolvedCohort = resolvedNow;
        resolvedCohort.capped = resolvedNow.length >= MAX_REPORT_ISSUES;
        previous = defectMetrics(prevIssues, { resolvedCohort: resolvedPrev });
        if (queries.allBugs) {
            const [cur, prev] = await Promise.all([
                leakageFor(s.creds, jql, queries.allBugs.current),
                leakageFor(s.creds, queries.previous, queries.allBugs.previous),
            ]);
            leakage = cur && { ...cur, previousRate: prev?.rate ?? null };
        }
    }
    const metrics = defectMetrics(issues, { since: queries?.since, resolvedCohort });
    const origin = traceOrigin ? await traceGit(s.git, issues, onStage) : null;
    const originKeys = new Set((origin?.items || []).filter(i => i.verdict !== 'unknown').map(i => i.key));

    onStage(`Clustering ${Math.min(issues.length, MAX_TICKETS_IN_PROMPT)} defects into root-cause themes…`);
    const raw = await askJson(buildDefectPrompt(issues, metrics, s.instructions.defect, origin), s.llm);
    const analysis = coerceDefectAnalysis(raw, new Set(issues.map(i => i.key)), originKeys);

    const ctx = {
        title, jql, metrics, previous, analysis, leakage, origin, jiraUrl: s.creds.jiraUrl,
        totalMatched: totalMatched ?? issues.length, analysedCount: Math.min(issues.length, MAX_TICKETS_IN_PROMPT),
        resolvedCapped: Boolean(resolvedCohort?.capped),
    };
    return { ...ctx, markdown: defectReportMarkdown(ctx), slack: defectSlackSummary(ctx), issues };
}

export async function runDeliveryReport({ kind, sprint, version, boardId, onStage = () => {} }) {
    const s = await loadSettings();
    const jql = kind === 'sprint' ? `sprint = ${Number(sprint.id)}` : `fixVersion = ${Number(version.id)}`;
    onStage(`Fetching ${kind} issues…`);
    // The board's estimation field beats name-based discovery (classic boards use "Story Points").
    const estimationField = kind === 'sprint' && boardId ? await fetchBoardEstimationField(s.creds, boardId).catch(() => null) : null;
    // Time-based estimation (seconds) is not story points; fall back to discovered points field / issue counts.
    const fieldOverrides = estimationField && !/^time/i.test(estimationField) ? { storyPoints: estimationField } : {};
    const affectedJql = kind === 'release'
        ? `issuetype = Bug AND affectedVersion = ${Number(version.id)} AND statusCategory != Done AND (fixVersion is EMPTY OR fixVersion != ${Number(version.id)})`
        : null;
    const [issues, sprintReport, affectedBugs] = await Promise.all([
        searchNormalized(s.creds, `${jql} ORDER BY rank`, { fieldOverrides }),
        kind === 'sprint' && boardId
            ? fetchSprintReport(s.creds, boardId, sprint.id).catch(() => null) // fall back to changelog inference
            : Promise.resolve(null),
        affectedJql ? searchNormalized(s.creds, affectedJql, { changelog: false }).catch(() => null) : Promise.resolve([]),
    ]);
    if (!issues.length) throw new Error(`No issues found in this ${kind}.`);

    const metrics = deliveryMetrics(issues, kind === 'sprint' ? sprint : null, sprintReport,
        { gateThreshold: s.gateThreshold, extraOpenBugs: affectedBugs || [] });
    metrics.affectedLookupFailed = affectedBugs === null;
    const fmt = (d) => (d ? d.slice(0, 10) : '?');
    const context = kind === 'sprint'
        ? { kind, name: sprint.name, goal: sprint.goal, closed: sprint.state === 'closed', dates: `${fmt(sprint.startDate)} → ${fmt(sprint.completeDate || sprint.endDate)} (${sprint.state})` }
        : { kind, name: version.name, goal: version.description, dates: version.releaseDate ? `release ${version.releaseDate}${version.released ? ' (released)' : ''}` : '' };

    onStage('Writing summary…');
    const raw = await askJson(buildDeliveryPrompt(issues, metrics, context, s.instructions[kind]), s.llm);
    const analysis = coerceDeliveryAnalysis(raw, metrics.gate);
    const title = `${kind === 'sprint' ? 'Sprint' : 'Release'} summary — ${context.name}`;
    const ctx = { title, context, metrics, analysis, jiraUrl: s.creds.jiraUrl };
    return { ...ctx, jql, markdown: deliveryReportMarkdown(ctx), slack: deliverySlackSummary(ctx), issues };
}

export async function draftBug({ notes, relatedKey, components }) {
    const s = await loadSettings();
    let contextIssue = null;
    if (relatedKey) {
        const t = await fetchJiraTicket({ jiraUrl: s.creds.jiraUrl, email: s.creds.email, token: s.creds.token, ticketKey: relatedKey });
        const n = normalizeIssue(t);
        contextIssue = { key: n.key, summary: n.summary, description: n.description };
    }
    const raw = await askJson(buildBugPrompt({ notes, contextIssue, components }, s.instructions.bug), s.llm);
    return coerceBugDraft(raw);
}

/** Likely duplicates: bugs matching ANY search term, open or closed in the last 30 days. */
export async function findDuplicates({ projectKey, terms }) {
    if (!projectKey || !terms?.trim()) return [];
    const s = await loadSettings();
    const words = [...new Set(terms.split(/[\s,]+/).filter(w => w.length > 3))].slice(0, 6).map(escapeJql);
    if (!words.length) return [];
    const text = words.map(w => `text ~ "${w}"`).join(' OR ');
    const jql = `project = "${escapeJql(projectKey)}" AND issuetype = Bug AND (${text}) AND (statusCategory != Done OR resolved >= -30d) ORDER BY updated DESC`;
    const issues = await fetchJiraTickets({ jiraUrl: s.creds.jiraUrl, email: s.creds.email, token: s.creds.token, jql, limit: 5 });
    return (issues || []).map(i => ({ key: i.key, summary: i.fields?.summary || '', status: i.fields?.status?.name || '' }));
}

const HANDLED_FIELDS = new Set(['project', 'issuetype', 'summary', 'description', 'reporter', 'labels', 'priority', 'components', 'environment', 'versions', 'attachment', 'issuelinks']);

const SEVERITY_MATCH = {
    Highest: /critical|blocker|s1\b|sev ?1|highest|urgent/i,
    High: /major|high|s2\b|sev ?2/i,
    Medium: /medium|moderate|normal|s3\b|sev ?3/i,
    Low: /low|minor|trivial|cosmetic|s4\b|sev ?4/i,
};

/** Reads the project's create screen so we only send fields that exist and can warn about required ones. */
export async function getBugCreateMeta(projectKey) {
    const s = await loadSettings();
    const types = await fetchCreateIssueTypes(s.creds, projectKey);
    const type = types.find(t => /^bug$/i.test(t.name)) || types.find(t => /bug|defect/i.test(t.name));
    if (!type) throw new Error(`Project ${projectKey} has no Bug issue type (available: ${types.map(t => t.name).join(', ') || 'none'}).`);
    const fieldList = await fetchCreateFields(s.creds, projectKey, type.id);
    const fields = Object.fromEntries(fieldList.map(f => [f.fieldId || f.key, f]));
    const fieldMap = await getFieldMap(s.creds);
    const severityField = fieldMap.severity && fields[fieldMap.severity] ? fields[fieldMap.severity] : null;
    return {
        issueTypeId: type.id,
        issueTypeName: type.name,
        fields,
        severityField,
        versions: fields.versions?.allowedValues || [],
        unhandledRequired: fieldList
            .filter(f => f.required && !f.hasDefaultValue && !HANDLED_FIELDS.has(f.fieldId || f.key) && (f.fieldId || f.key) !== severityField?.fieldId)
            .map(f => f.name),
    };
}

const allowed = (field, re) => (field?.allowedValues || []).find(v => re.test(v.name || v.value || ''));

export async function createBug({ projectKey, draft, relatedKey, files = [], affectsVersionId, meta }) {
    const s = await loadSettings();
    if (meta.unhandledRequired.length) {
        throw new Error(`This project requires fields Jira Compass can't fill: ${meta.unhandledRequired.join(', ')}. Create the bug in Jira, or ask your admin to make them optional.`);
    }
    const has = (id) => Boolean(meta.fields[id]);
    // Exact name first (Highest/High/Medium/Low schemes), then by meaning (Blocker/Critical/Major/Minor schemes).
    const priority = allowed(meta.fields.priority, new RegExp(`^${draft.severity}$`, 'i'))
        || allowed(meta.fields.priority, SEVERITY_MATCH[draft.severity]);
    const severity = meta.severityField && allowed(meta.severityField, SEVERITY_MATCH[draft.severity]);
    const fields = {
        project: { key: projectKey },
        issuetype: { id: meta.issueTypeId },
        summary: draft.title,
        description: markdownToAdf(bugDescriptionMarkdown(draft, { relatedKey })),
        ...(has('labels') && draft.labels.length ? { labels: draft.labels } : {}),
        ...(priority ? { priority: { id: priority.id } } : {}),
        ...(severity ? { [meta.severityField.fieldId]: { id: severity.id } } : {}),
        ...(has('components') && draft.component ? { components: [{ name: draft.component }] } : {}),
        ...(has('environment') && draft.environment ? { environment: markdownToAdf(draft.environment) } : {}),
        ...(has('versions') && affectsVersionId ? { versions: [{ id: String(affectsVersionId) }] } : {}),
    };
    const created = await createJiraIssue(s.creds, fields);

    const warnings = [];
    if (relatedKey) {
        try { await createIssueLink(s.creds, { fromKey: created.key, toKey: relatedKey }); } catch (e) { warnings.push(`link to ${relatedKey}: ${e.message}`); }
    }
    for (const file of files) {
        try { await addAttachment(s.creds, created.key, file); } catch (e) { warnings.push(`${file.name}: ${e.message}`); }
    }
    return { key: created.key, url: `${s.creds.jiraUrl.replace(/\/$/, '')}/browse/${created.key}`, warnings };
}
