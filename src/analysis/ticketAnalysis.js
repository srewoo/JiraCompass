// Per-ticket AI root-cause analysis: several tickets per LLM call, structured JSON back, a few calls in flight.
import { log, validateTicketsArray } from '../utils.js';
import { JiraError, ERROR_TYPES } from '../jiraApi.js';
import { parseJsonResponse } from '../reports/prompts.js';

// ponytail: fixed caps; make them settings if teams routinely need more.
export const TICKETS_PER_PROMPT = 10;
export const MAX_AI_TICKETS = 300; // 30 AI calls at most

export const IMPACT_AREAS = [
    'Authentication', 'Commenting', 'File Management', 'Application Access', 'Search & Navigation',
    'Data Processing', 'UI/UX', 'Integration', 'Performance', 'Security',
];

const NO_RCA = 'Unable to determine';
const NO_IMPACT = 'Unknown';
const keyOf = (t) => String(t.key || t.id).toUpperCase();

function ticketBlock(t) {
    return `### ${keyOf(t)}
Title: ${t.summary || 'N/A'}
Status: ${t.status || 'N/A'} | Priority: ${t.priority || 'N/A'} | Assignee: ${t.assignee || 'Unassigned'}
Description: ${(t.description || 'No description').slice(0, 1000)}
Recent comments: ${(t.comments || 'None').slice(0, 600)}`;
}

export function buildBatchTicketPrompt(tickets) {
    return `As a senior software engineer and technical lead, analyze each Jira ticket below to provide actionable insights that will help prevent similar issues and improve team efficiency.

TICKETS (${tickets.length}):
${tickets.map(ticketBlock).join('\n\n')}

For EACH ticket:
- Identify the most likely root cause based on available information. Be precise and actionable.
- Pick the impact area from: ${IMPACT_AREAS.join(', ')}.
- Consider technical debt, code quality and process gaps.
- Suggest preventive measures, not just fixes.

Respond with ONLY a JSON object, no markdown fences, no prose:
{
  "results": [
    { "key": "ABC-1", "rootCause": "", "impact": "", "technicalAssessment": ["key technical issue or gap"], "prevention": ["specific action to prevent recurrence"] }
  ]
}
Include exactly one result per ticket, using the ticket keys above. Keep each result under 150 words.`;
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : []);

/** Readable text for the `analysis` column, in the same layout the single-ticket prompt used to return. */
function analysisText(r) {
    const bullets = (items) => items.map(i => `- ${i}`).join('\n');
    return [
        `Root Cause: ${r.rootCause || NO_RCA}`,
        `Impact: ${r.impact || NO_IMPACT}`,
        r.technicalAssessment.length ? `\nTechnical Assessment:\n${bullets(r.technicalAssessment)}` : '',
        r.prevention.length ? `\nPrevention Strategy:\n${bullets(r.prevention)}` : '',
    ].filter(Boolean).join('\n');
}

const resultList = (obj) => (Array.isArray(obj?.results) ? obj.results : Array.isArray(obj) ? obj : []);
const resultKey = (item) => str(item?.key).toUpperCase();

/** LLM JSON -> Map(key -> result). Drops keys we did not send and entries without a root cause. */
export function coerceTicketAnalyses(obj, validKeys) {
    const out = new Map();
    for (const item of resultList(obj)) {
        const key = resultKey(item);
        const rootCause = str(item?.rootCause).replace(/[.!?]+$/, '');
        if (!validKeys.has(key) || !rootCause || out.has(key)) continue;
        const impactRaw = str(item?.impact);
        const impact = IMPACT_AREAS.find(a => a.toLowerCase() === impactRaw.toLowerCase()) || impactRaw.slice(0, 60) || NO_IMPACT;
        const r = { rootCause, impact, technicalAssessment: strList(item?.technicalAssessment), prevention: strList(item?.prevention) };
        out.set(key, { ...r, analysis: analysisText(r) });
    }
    return out;
}

const failed = (ticket, reason) => ({ ...ticket, analysis: `Analysis failed: ${reason}`, analysisStatus: 'failed', rca: NO_RCA, impact: NO_IMPACT });

const NOT_INCLUDED = 'the AI response did not include this ticket. Try again or switch model.';
const NO_CAUSE = 'the AI found no root cause. Add more detail to the ticket in Jira, then analyze it again.';

/** One LLM call. `results`: usable analyses by key; `answered`: every key the AI replied about, usable or not. */
async function askAboutTickets(tickets, llmSettings, llm) {
    const raw = await llm(buildBatchTicketPrompt(tickets), { ...llmSettings, isJson: true });
    const obj = parseJsonResponse(raw?.response !== undefined ? raw.response : raw);
    return { results: coerceTicketAnalyses(obj, new Set(tickets.map(keyOf))), answered: new Set(resultList(obj).map(resultKey)) };
}

/** Asks once more about tickets the first answer missed. If that call fails, the first answer still stands. */
async function retryMissed(missed, llmSettings, llm) {
    try {
        return await askAboutTickets(missed, llmSettings, llm);
    } catch (error) {
        log.error('Retry of missed tickets failed:', error, { tickets: missed.map(keyOf) });
        return { results: new Map(), answered: new Set() };
    }
}

/** Analyses a chunk of tickets, retrying missed ones once. Never throws: failures are recorded per ticket. */
async function analyzeChunk(chunk, llmSettings, llm) {
    try {
        const { results, answered } = await askAboutTickets(chunk, llmSettings, llm);
        const missed = chunk.filter(t => !results.has(keyOf(t)));
        if (missed.length) {
            const retry = await retryMissed(missed, llmSettings, llm);
            retry.results.forEach((r, key) => results.set(key, r));
            retry.answered.forEach(key => answered.add(key));
        }
        return chunk.map((t) => {
            const r = results.get(keyOf(t));
            if (!r) return failed(t, answered.has(keyOf(t)) ? NO_CAUSE : NOT_INCLUDED);
            return { ...t, analysis: r.analysis, analysisStatus: 'success', rca: r.rootCause, impact: r.impact };
        });
    } catch (error) {
        log.error('Ticket chunk analysis failed:', error, { tickets: chunk.map(keyOf) });
        return chunk.map(t => failed(t, error.message));
    }
}

/**
 * `concurrency` is how many AI calls run at once; each call covers up to TICKETS_PER_PROMPT tickets.
 * Results come back in input order, followed by tickets past MAX_AI_TICKETS marked 'skipped'.
 */
export async function batchAnalyzeTickets(tickets, llmSettings, progressCallbacks = {}, concurrency = 3, { llm, delayMs = 1000 } = {}) {
    if (typeof llm !== 'function') throw new Error('batchAnalyzeTickets needs an llm function');
    const {
        setAnalysisProgress: setProgress = () => {},
        setBatchProgress: setBatch = () => {},
        setProgressDetails: setDetails = () => {},
    } = progressCallbacks;

    if (!Array.isArray(tickets) || tickets.length === 0) {
        throw new JiraError('No valid tickets provided for analysis', ERROR_TYPES.INVALID_INPUT);
    }
    const allValid = validateTicketsArray(tickets);
    if (allValid.length === 0) throw new JiraError('No valid tickets found after validation', ERROR_TYPES.INVALID_INPUT);
    if (!llmSettings || typeof llmSettings !== 'object') throw new JiraError('Invalid LLM configuration', ERROR_TYPES.INVALID_INPUT);

    const valid = allValid.slice(0, MAX_AI_TICKETS);
    const skipped = allValid.slice(MAX_AI_TICKETS).map(t => ({
        ...t,
        analysis: `Not analysed: AI analysis is limited to the first ${MAX_AI_TICKETS} tickets. Narrow the JQL to analyse these.`,
        analysisStatus: 'skipped', rca: NO_RCA, impact: NO_IMPACT,
    }));

    const chunks = [];
    for (let i = 0; i < valid.length; i += TICKETS_PER_PROMPT) chunks.push(valid.slice(i, i + TICKETS_PER_PROMPT));
    const waveSize = Math.max(1, concurrency);
    const totalWaves = Math.ceil(chunks.length / waveSize);

    setBatch({ current: 0, total: valid.length, currentBatch: 0, totalBatches: totalWaves });
    setDetails({ stage: 'initializing', message: `Analysing ${valid.length} tickets in ${chunks.length} AI call(s)...` });

    let results = [];
    for (let w = 0; w < totalWaves; w++) {
        const wave = chunks.slice(w * waveSize, (w + 1) * waveSize);
        setBatch(prev => ({ ...prev, currentBatch: w + 1 }));
        setDetails({ stage: 'processing', message: `AI call group ${w + 1} of ${totalWaves} (${wave.flat().length} tickets)...` });

        const waveResults = await Promise.all(wave.map(chunk => analyzeChunk(chunk, llmSettings, llm)));
        results = results.concat(...waveResults);
        setBatch(prev => ({ ...prev, current: results.length }));
        setProgress(Math.round((results.length / valid.length) * 100));

        if (w < totalWaves - 1 && delayMs) {
            setDetails(prev => ({ ...prev, message: 'Waiting before next group to avoid rate limits...' }));
            await new Promise(resolve => setTimeout(resolve, delayMs));
        }
    }

    const failedCount = results.filter(t => t.analysisStatus === 'failed').length;
    // Info, not a warning: the results show these, and failed AI calls were already logged as errors.
    if (failedCount) log.info(`${failedCount} ticket(s) failed analysis`);
    setDetails({
        stage: 'complete',
        message: `Analysis complete! Processed ${results.length} tickets${failedCount ? ` (${failedCount} failed)` : ''}${skipped.length ? `; ${skipped.length} not analysed (limit ${MAX_AI_TICKETS})` : ''}`,
    });
    return results.concat(skipped);
}

/** Shape of one row in the results table, from an analysed ticket. */
export const toResultRow = (ticket) => ({
    id: ticket.key || ticket.id,
    summary: ticket.summary,
    rca: ticket.rca || NO_RCA,
    impact: ticket.impact || NO_IMPACT,
    analysis: ticket.analysis || '',
    status: ticket.status,
    priority: ticket.priority,
    created: ticket.created,
    resolutiondate: ticket.resolutiondate || '',
    assignee: ticket.assignee,
    storyPoints: ticket.storyPoints || 0,
    project: ticket.project || '',
    issuetype: ticket.issuetype || '',
    labels: ticket.labels || [],
    analysisStatus: ticket.analysisStatus || 'unknown',
});
