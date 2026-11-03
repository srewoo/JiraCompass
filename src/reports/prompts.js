// Prompt builders + validation of LLM JSON. The LLM writes narrative; it never invents numbers or ticket keys.

// ponytail: hard cap on tickets sent to the LLM, sample/cluster first if teams need more than this.
export const MAX_TICKETS_IN_PROMPT = 150;

const JSON_RULES = `Respond with ONLY a JSON object, no markdown fences, no prose before or after.
Only cite ticket keys that appear in the data above. Never invent numbers; refer to the provided metrics.`;

function ticketLine(i) {
    const parts = [
        `${i.key} [${i.type || 'Issue'}|${i.priority}${i.severity ? `|sev ${i.severity}` : ''}|${i.status}]`,
        i.components.length ? `components=${i.components.join(',')}` : '',
        `"${i.summary}"`,
        i.description ? `desc: ${i.description.slice(0, 300)}` : '',
        i.environment ? `env: ${i.environment}` : '',
        i.comments ? `comments: ${i.comments.slice(0, 300).replace(/\n/g, ' / ')}` : '',
    ];
    return parts.filter(Boolean).join(' | ');
}

function extraBlock(extra) {
    return extra?.trim() ? `\nTEAM-SPECIFIC INSTRUCTIONS (follow these):\n${extra.trim()}\n` : '';
}

/** Git trace facts for the prompt: only classified bugs, with the evidence the verdict rests on. */
function originBlock(origin) {
    const rows = (origin?.items || []).filter(i => i.verdict !== 'unknown');
    if (!rows.length) return '';
    const lines = rows.map(i => `${i.key}: ${i.verdict}, code changed ${i.ageDays}d before report by "${i.cause.prTitle || i.cause.title}"`
        + `${i.cause.jiraKeys?.length ? ` (${i.cause.jiraKeys.join(',')})` : ''}; fixed in "${i.fix.title}"`);
    return `
GIT ORIGIN TRACE (authoritative, computed by blaming the lines each fix changed; "regression" = changed <= ${origin.windowDays}d before the bug was reported):
${JSON.stringify(origin.counts)}
${lines.join('\n')}
`;
}

export function buildDefectPrompt(issues, metrics, extra = '', origin = null) {
    const sample = issues.slice(0, MAX_TICKETS_IN_PROMPT);
    return `You are a principal QA engineer writing a production defect analysis for engineering leadership.

COMPUTED METRICS (authoritative):
${JSON.stringify({
        total: metrics.total, open: metrics.open, resolved: metrics.resolved,
        reopened: metrics.reopened, qaRejected: metrics.qaRejected, mttrMedianDays: metrics.mttrMedianDays,
        byPriority: metrics.byPriority, bySeverity: metrics.bySeverity, byComponent: metrics.byComponent,
    })}

DEFECTS (${sample.length} of ${issues.length}):
${sample.map(ticketLine).join('\n')}
${originBlock(origin)}${extraBlock(extra)}
TASK: Cluster the defects into 3-7 root-cause themes. A theme is a shared underlying cause (e.g. "missing null checks in sync jobs"), not a component name.
For each theme explain why these escaped to production and what would prevent the class of bug.

JSON shape:
{
  "executiveSummary": "3-4 sentences for a VP: what happened, how bad, what to do",
  "themes": [{ "name": "", "rootCause": "", "whyEscaped": "", "prevention": "", "ticketKeys": ["KEY-1"] }],
  "risks": ["forward-looking risk"],
  "recommendations": [{ "action": "", "owner": "QA|Dev|Product|DevOps", "priority": "P0|P1|P2", "metric": "how to measure success" }]${originBlock(origin) ? `,
  "originInsights": [{ "finding": "an inference from the GIT ORIGIN TRACE, e.g. which kinds of change cause regressions and what that says about the process", "evidence": ["KEY-1"] }]` : ''}
}
${originBlock(origin) ? 'For originInsights: state only what the trace supports, cite every bug the finding rests on in "evidence", and say "likely" rather than asserting cause. Findings without evidence are discarded.\n' : ''}${JSON_RULES}`;
}

export function buildDeliveryPrompt(issues, metrics, context, extra = '') {
    const sample = issues.slice(0, MAX_TICKETS_IN_PROMPT);
    return `You are an engineering manager writing a ${context.kind} summary for stakeholders.

${context.kind.toUpperCase()}: ${context.name}${context.goal ? `\nGOAL: ${context.goal}` : ''}${context.dates ? `\nDATES: ${context.dates}` : ''}

COMPUTED METRICS (authoritative):
${JSON.stringify({
        total: metrics.total, done: metrics.doneCount, carryOver: metrics.carryOver.length,
        committed: metrics.committedCount, addedMidway: metrics.addedCount,
        commitmentMetPct: Math.round(metrics.commitmentMet * 100), commitmentBasis: metrics.commitmentBasis,
        removedMidway: metrics.removed.length,
        points: { total: metrics.totalPoints, done: metrics.donePoints },
        cycleMedianDays: metrics.cycleMedianDays,
        bugs: { total: metrics.bugsTotal, fixed: metrics.bugsFixed },
        blockers: metrics.blockers.map(b => b.key),
        openBugs: metrics.openBugs.map(b => b.key),
    })}
${metrics.gate ? `\nRELEASE GATE (decided by rule, do not change it): ${metrics.gate.verdict} — ${metrics.gate.reasons.join('; ')}\n` : ''}

ISSUES:
${sample.map(ticketLine).join('\n')}
${extraBlock(extra)}
JSON shape:
{
  "headline": "one sentence",
  "highlights": ["what shipped that matters to users, cite keys"],
  "risks": ["risk with cited keys"],
${metrics.gate ? '  "gateExplanation": "2-3 sentences explaining the release gate verdict to stakeholders, citing keys",\n' : ''}  "nextFocus": ["concrete next step"]
}
${JSON_RULES}`;
}

export function buildBugPrompt({ notes, contextIssue, components = [] }, extra = '') {
    return `You are a senior QA engineer turning rough notes into a high-quality Jira bug report.

ROUGH NOTES FROM TESTER:
${notes}
${contextIssue ? `\nRELATED TICKET ${contextIssue.key}: "${contextIssue.summary}"\n${contextIssue.description}` : ''}
${components.length ? `\nKNOWN COMPONENTS (pick one if relevant): ${components.join(', ')}` : ''}
${extraBlock(extra)}
Rules: steps must be concrete and numbered; do not invent details that are not implied by the notes — write "TBD" instead.
Severity: Highest = data loss/outage/security, High = major feature broken no workaround, Medium = workaround exists, Low = cosmetic.

JSON shape:
{
  "title": "concise, specific, <= 100 chars",
  "environment": "",
  "preconditions": "",
  "steps": ["step"],
  "expected": "",
  "actual": "",
  "reproducibility": "Always|Intermittent|Once|Unknown",
  "logs": "verbatim error messages / stack traces / status codes from the notes, or empty",
  "severity": "Highest|High|Medium|Low",
  "component": "",
  "labels": ["label"],
  "searchTerms": "3-5 keywords to find duplicates"
}
${JSON_RULES}`;
}

/** Tolerates ```json fences and leading prose. Throws with a clear message on garbage. */
export function parseJsonResponse(text) {
    if (text && typeof text === 'object') return text;
    const raw = String(text || '');
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('AI did not return JSON. Try again or switch model.');
    try {
        return JSON.parse(raw.slice(start, end + 1));
    } catch (e) {
        throw new Error(`AI returned malformed JSON: ${e.message}`);
    }
}

const str = (v, fallback = '') => (typeof v === 'string' ? v.trim() : fallback);
const strList = (v) => (Array.isArray(v) ? v.map(x => str(x)).filter(Boolean) : []);
const keepKnown = (keys, valid) => strList(keys).map(k => k.toUpperCase()).filter(k => valid.has(k));

/** `originKeys`: bugs the git trace classified; an origin insight citing none of them is dropped as ungrounded. */
export function coerceDefectAnalysis(obj, validKeys, originKeys = new Set()) {
    return {
        originInsights: (Array.isArray(obj?.originInsights) ? obj.originInsights : []).map(o => ({
            finding: str(o?.finding), evidence: keepKnown(o?.evidence, originKeys),
        })).filter(o => o.finding && o.evidence.length),
        executiveSummary: str(obj?.executiveSummary),
        themes: (Array.isArray(obj?.themes) ? obj.themes : []).map(t => ({
            name: str(t?.name, 'Unnamed theme'),
            rootCause: str(t?.rootCause),
            whyEscaped: str(t?.whyEscaped),
            prevention: str(t?.prevention),
            ticketKeys: keepKnown(t?.ticketKeys, validKeys),
        })).filter(t => t.ticketKeys.length || t.rootCause),
        risks: strList(obj?.risks),
        recommendations: (Array.isArray(obj?.recommendations) ? obj.recommendations : []).map(r => ({
            action: str(r?.action), owner: str(r?.owner, 'Team'), priority: str(r?.priority, 'P2'), metric: str(r?.metric),
        })).filter(r => r.action),
    };
}

const VERDICTS = ['GO', 'GO WITH RISKS', 'NO-GO'];

/** `gate` is the rule-based verdict; the LLM can only explain it, never override it. */
export function coerceDeliveryAnalysis(obj, gate = null) {
    return {
        headline: str(obj?.headline),
        highlights: strList(obj?.highlights),
        risks: strList(obj?.risks),
        goNoGo: gate && VERDICTS.includes(gate.verdict)
            ? { verdict: gate.verdict, reason: str(obj?.gateExplanation) || gate.reasons.join('; '), reasons: gate.reasons }
            : null,
        nextFocus: strList(obj?.nextFocus),
    };
}

const SEVERITIES = ['Highest', 'High', 'Medium', 'Low'];

export function coerceBugDraft(obj) {
    const sev = SEVERITIES.find(s => s.toLowerCase() === str(obj?.severity).toLowerCase());
    return {
        title: str(obj?.title).slice(0, 255),
        environment: str(obj?.environment),
        preconditions: str(obj?.preconditions),
        steps: strList(obj?.steps),
        expected: str(obj?.expected),
        actual: str(obj?.actual),
        reproducibility: ['Always', 'Intermittent', 'Once'].find(r => r.toLowerCase() === str(obj?.reproducibility).toLowerCase()) || 'Unknown',
        logs: str(obj?.logs),
        severity: sev || 'Medium',
        component: str(obj?.component),
        labels: strList(obj?.labels).map(l => l.replace(/\s+/g, '-')),
        searchTerms: str(obj?.searchTerms),
    };
}
