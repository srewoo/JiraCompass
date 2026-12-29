import { useRef } from 'react';
import { getSettings } from '../settingsStore';
import { log, simpleCache } from '../utils';
import { JiraError, fetchJiraTicket, fetchJiraTickets } from '../jiraApi';
import { commentsToText, toPlainText } from '../adf.js';
import { toResultRow } from '../analysis/ticketAnalysis.js';

const SETTINGS = ['jiraUrl', 'jiraEmail', 'jiraToken', 'llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'tokenSize'];
const IDLE_BATCH = { current: 0, total: 0, currentBatch: 0, totalBatches: 0 };
const IDLE_DETAILS = { stage: '', message: '' };
const RESET_AFTER_MS = 3000;

/** Jira issue -> what the AI analysis and the results rows need. */
export const toAnalysisInput = ({ key, fields: f }) => ({
    key,
    id: key,
    summary: f.summary,
    description: toPlainText(f.description),
    status: f.status?.name || '',
    priority: f.priority?.name || '',
    created: f.created || '',
    resolutiondate: f.resolutiondate || '',
    assignee: f.assignee?.displayName || 'Unassigned',
    storyPoints: Number(f.storyPoints) || 0,
    project: f.project?.key || '',
    issuetype: f.issuetype?.name || '',
    labels: f.labels || [],
    comments: commentsToText(f.comment),
});

/** Fetches tickets by JQL or key, runs the batched AI analysis and hands result rows to `setTickets`. */
export function useTicketAnalysis({ setIsLoading, setAnalysisError, setTickets, progress, batchAnalyzeTickets }) {
    const resetTimer = useRef(null);

    const resetProgress = () => {
        progress.setAnalysisProgress(0);
        progress.setBatchProgress(IDLE_BATCH);
        progress.setProgressDetails(IDLE_DETAILS);
    };

    const run = async (loadingKey, fetchIssues) => {
        clearTimeout(resetTimer.current);
        setIsLoading(prev => ({ ...prev, [loadingKey]: true }));
        setAnalysisError('');
        setTickets([]);
        resetProgress();
        try {
            const s = await getSettings(SETTINGS);
            if (!s.jiraUrl || !s.jiraEmail || !s.jiraToken) {
                throw new Error('Jira credentials not configured. Add your Jira URL, email and API token in Settings.');
            }
            const issues = await fetchIssues({ jiraUrl: s.jiraUrl, email: s.jiraEmail, token: s.jiraToken });
            const llm = {
                provider: s.llmProvider || 'Gemini', model: s.llmModel, apiKey: s.apiKey,
                openAIApiKey: s.openAIApiKey, claudeApiKey: s.claudeApiKey, tokenSize: s.tokenSize || 8000,
            };
            const analysed = await batchAnalyzeTickets(issues.map(toAnalysisInput), llm, progress, 5);
            setTickets(analysed.map(toResultRow));
            progress.setAnalysisProgress(100);
            resetTimer.current = setTimeout(resetProgress, RESET_AFTER_MS);
        } catch (e) {
            log.error('Ticket analysis failed:', e);
            setAnalysisError(e instanceof JiraError ? e : e.message);
            resetProgress();
        } finally {
            setIsLoading(prev => ({ ...prev, [loadingKey]: false }));
        }
    };

    const analyzeJql = (jql) => run('filter', async (creds) => {
        const issues = await fetchJiraTickets({ ...creds, jql, cache: simpleCache });
        if (!issues?.length) throw new Error('No tickets matched this JQL. Widen the dates or remove a condition, then analyze again.');
        return issues;
    });

    const analyzeTicket = (keyOrUrl) => run('ticket', async (creds) => {
        const ticketKey = keyOrUrl.match(/browse\/([A-Z0-9-]+)/i)?.[1] || keyOrUrl;
        const issue = await fetchJiraTicket({ ...creds, ticketKey });
        if (!issue?.key) throw new Error('Could not fetch that ticket. Check the key and try again.');
        return [issue];
    });

    return { analyzeJql, analyzeTicket };
}
