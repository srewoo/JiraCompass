import { useState } from 'react';
import { getSettings } from '../settingsStore';
import { log, simpleCache } from '../utils';
import { JiraError, fetchEpicChildren, fetchJiraTicket, isEpic } from '../jiraApi';
import { toResultRow } from '../analysis/ticketAnalysis.js';
import { toAnalysisInput } from './useTicketAnalysis';

const IDLE_BATCH = { current: 0, total: 0, currentBatch: 0, totalBatches: 0 };
const IDLE_DETAILS = { stage: '', message: '' };

/** Loads an epic and its children, and runs the batch AI analysis over the children. */
export function useEpicAnalysis({ setIsLoading, setAnalysisError, progress, batchAnalyzeTickets, safeSetTickets }) {
    const [currentEpic, setCurrentEpic] = useState(null);
    const [epicChildTickets, setEpicChildTickets] = useState(null);
    const [isEpicMode, setIsEpicMode] = useState(false);
    const showError = (error) => setAnalysisError(error instanceof JiraError ? error : error.message);

    const clearEpic = () => {
        setCurrentEpic(null);
        setEpicChildTickets(null);
        setIsEpicMode(false);
    };

    const handleEpicAnalysis = async (epicKey) => {
        if (!epicKey) return;
        setIsLoading(prev => ({ ...prev, ticket: true }));
        setAnalysisError('');
        clearEpic();
        safeSetTickets([]);
        try {
            const s = await getSettings(['jiraUrl', 'jiraEmail', 'jiraToken']);
            if (!s.jiraUrl || !s.jiraEmail || !s.jiraToken) {
                setAnalysisError('Jira credentials not configured. Add your Jira URL, email and API token in Settings.');
                return;
            }
            const creds = { jiraUrl: s.jiraUrl, email: s.jiraEmail, token: s.jiraToken };
            const epicTicket = await fetchJiraTicket({ ...creds, ticketKey: epicKey });
            if (!isEpic(epicTicket)) {
                setAnalysisError(`${epicKey} is not an epic. Enter an epic key, or choose One ticket.`);
                return;
            }
            setCurrentEpic(epicTicket);
            const childTickets = await fetchEpicChildren({ ...creds, epicKey, cache: simpleCache });
            setEpicChildTickets(childTickets);
            setIsEpicMode(true);
            log.debug('Epic analysis completed:', { epic: epicTicket.key, childCount: childTickets.length });
        } catch (error) {
            log.error('Epic analysis error:', error);
            showError(error);
        } finally {
            setIsLoading(prev => ({ ...prev, ticket: false }));
        }
    };

    const handleRefreshEpic = async () => {
        if (currentEpic) await handleEpicAnalysis(currentEpic.key);
    };

    const resetProgress = () => {
        progress.setAnalysisProgress(0);
        progress.setBatchProgress(IDLE_BATCH);
        progress.setProgressDetails(IDLE_DETAILS);
    };

    const handleAnalyzeEpicChildren = async (childTickets) => {
        if (!childTickets || childTickets.length === 0) return;
        setIsLoading(prev => ({ ...prev, filter: true }));
        setAnalysisError('');
        progress.setAnalysisProgress(0);
        try {
            const r = await getSettings(['llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'tokenSize']);
            const llmSettings = {
                provider: r.llmProvider || 'Gemini', model: r.llmModel, apiKey: r.apiKey,
                openAIApiKey: r.openAIApiKey, claudeApiKey: r.claudeApiKey, tokenSize: r.tokenSize || 8000,
            };
            const analyzed = await batchAnalyzeTickets(childTickets.map(toAnalysisInput), llmSettings, progress, 3);
            safeSetTickets(analyzed.map(toResultRow));
            progress.setAnalysisProgress(100);
            setTimeout(resetProgress, 5000); // leave "complete" visible briefly
        } catch (error) {
            log.error('Epic children analysis error:', error);
            showError(error);
            resetProgress();
        } finally {
            setIsLoading(prev => ({ ...prev, filter: false }));
        }
    };

    return { currentEpic, epicChildTickets, isEpicMode, clearEpic, handleEpicAnalysis, handleRefreshEpic, handleAnalyzeEpicChildren };
}
