import React, { useEffect, useRef, useState } from 'react';
import { getSettings } from '../settingsStore';
import { log } from '../utils';
import { callLLM } from '../llmService';
import { validateJql } from '../jiraApi';
import { generateJql } from '../analysis/jql.js';
import { useTicketAnalysis } from '../hooks/useTicketAnalysis';
import { Button, EmptyState, Field, Segmented } from './ui';
import { ErrorDisplay } from './ErrorDisplay';
import { SavedQueries } from './SavedQueries';

const MODES = [{ value: 'search', label: 'Search' }, { value: 'ticket', label: 'One ticket' }, { value: 'epic', label: 'Epic' }];
const MISSING = {
    search: 'Enter JQL, or describe the tickets above and choose Write JQL.',
    ticket: 'Enter a ticket key such as PAY-123.',
    epic: 'Enter an epic key such as PAY-100.',
};
const STARTERS = [
    { label: 'My open tickets', jql: 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC' },
    { label: 'Bugs from the last 7 days', jql: 'issuetype = Bug AND created >= -7d ORDER BY created DESC' },
    { label: 'Open high-priority bugs', jql: 'issuetype = Bug AND priority in (Highest, High) AND statusCategory != Done ORDER BY created DESC' },
];
const JQL_SETTINGS = ['llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'jiraUrl', 'jiraEmail', 'jiraToken'];

/** Plain English -> { jql, errors }, checked by Jira's own parser when credentials are set. */
async function writeJql(description) {
    const s = await getSettings(JQL_SETTINGS);
    const llm = { provider: s.llmProvider || 'Gemini', model: s.llmModel, apiKey: s.apiKey, openAIApiKey: s.openAIApiKey, claudeApiKey: s.claudeApiKey };
    const creds = { jiraUrl: s.jiraUrl, email: s.jiraEmail, token: s.jiraToken };
    const check = (jql) => (creds.jiraUrl && creds.email && creds.token
        ? validateJql(creds, jql).catch(() => []) // best-effort; the search reports real errors
        : Promise.resolve([]));
    return generateJql(description, { ask: (prompt) => callLLM(prompt, llm), check });
}

function SearchFields({ query, setQuery, jql, setJql, busy, onWriteJql, queryError, jqlError }) {
    return (
        <>
            <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                    <Field id="query" label="Describe the tickets" error={queryError} hint="Optional. AI turns this into JQL you can edit below.">
                        <input id="query" className="input" value={query} onChange={e => setQuery(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onWriteJql(); } }}
                            placeholder="Critical bugs from last week" />
                    </Field>
                </div>
                <Button className="mt-6 min-h-10" busy={busy} onClick={onWriteJql}>Write JQL</Button>
            </div>
            <Field id="jql" label="JQL" error={jqlError}>
                <textarea id="jql" rows={3} spellCheck={false} className="input font-mono" value={jql} onChange={e => setJql(e.target.value)}
                    placeholder="project = PAY AND issuetype = Bug" />
            </Field>
        </>
    );
}

/** The Tickets view's form: pick what to analyze, then one primary action. */
export const MainAnalysis = ({ isLoading, setIsLoading, setTickets, analysisError, setAnalysisError, batchAnalyzeTickets, progressCallbacks, onEpicAnalysis, onLeaveEpic, refreshInterval, showStarters, onOpenSettings }) => {
    const [mode, setMode] = useState('search');
    const [query, setQuery] = useState('');
    const [jql, setJql] = useState('');
    const [writtenJql, setWrittenJql] = useState('');
    const [ticket, setTicket] = useState('');
    const [epic, setEpic] = useState('');
    const [fieldError, setFieldError] = useState({});
    const { analyzeJql, analyzeTicket } = useTicketAnalysis({ setIsLoading, setAnalysisError, setTickets, progress: progressCallbacks, batchAnalyzeTickets });

    const busy = Boolean(isLoading.filter || isLoading.ticket);
    const value = { search: jql, ticket, epic }[mode].trim();

    const analyze = () => {
        if (busy) return;
        if (!value) { setFieldError({ [mode]: MISSING[mode] }); return; }
        if (mode === 'search' && /^\d+$/.test(value)) {
            setFieldError({ search: 'Filter IDs are not supported. Open the filter in Jira and paste its JQL here.' });
            return;
        }
        setFieldError({});
        if (mode !== 'epic') onLeaveEpic();
        ({ search: analyzeJql, ticket: analyzeTicket, epic: onEpicAnalysis })[mode](value);
    };

    // Auto-refresh re-runs whatever is in the form; an empty form is skipped rather than reported as an error.
    const latest = useRef(null);
    latest.current = () => { if (value && !isLoading.jql) analyze(); };
    useEffect(() => {
        if (!(refreshInterval > 0)) return undefined;
        const timer = setInterval(() => latest.current(), refreshInterval * 60 * 1000);
        return () => clearInterval(timer);
    }, [refreshInterval]);

    const onWriteJql = async () => {
        if (!query.trim()) { setFieldError({ query: 'Describe the tickets first.' }); return; }
        setFieldError({});
        setIsLoading(prev => ({ ...prev, jql: true }));
        try {
            const { jql: written, errors } = await writeJql(query);
            setJql(written);
            setWrittenJql(written);
            if (errors.length) setFieldError({ search: `Jira rejected this JQL: ${errors.join('; ')}` });
        } catch (e) {
            log.error('JQL generation failed:', e);
            setFieldError({ query: `Could not write JQL: ${e.message || 'check your AI settings.'}` });
        } finally {
            setIsLoading(prev => ({ ...prev, jql: false }));
        }
    };

    const onSelectSaved = (bm) => {
        setFieldError({});
        if (bm.type === 'Ticket') { setMode('ticket'); setTicket(bm.value); return; }
        if (bm.type === 'Epic') { setMode('epic'); setEpic(bm.value); return; }
        setMode('search');
        setQuery(bm.type === 'NL' ? bm.value : '');
        // The saved JQL avoids another AI call.
        setJql(bm.type === 'NL' ? bm.generatedJql || '' : bm.value);
        setWrittenJql(bm.generatedJql || '');
    };

    const savable = () => {
        if (mode === 'ticket') return ticket.trim() ? { type: 'Ticket', value: ticket.trim() } : null;
        if (mode === 'epic') return epic.trim() ? { type: 'Epic', value: epic.trim() } : null;
        // Keep the description only while the JQL is still the one written from it.
        if (query.trim() && (!jql || jql === writtenJql)) return { type: 'NL', value: query.trim(), ...(jql ? { generatedJql: jql } : {}) };
        return jql.trim() ? { type: 'Filter', value: jql.trim() } : null;
    };

    return (
        <div className="space-y-4">
            <form noValidate onSubmit={(e) => { e.preventDefault(); analyze(); }} className="space-y-4 max-w-prose">
                <h2 className="text-lg font-semibold tracking-tight">Analyze tickets</h2>
                <Segmented name="analyze-mode" label="What to analyze" options={MODES} value={mode} onChange={(m) => { setMode(m); setFieldError({}); }} />
                {mode === 'search' && (
                    <SearchFields query={query} setQuery={setQuery} jql={jql} setJql={setJql} busy={isLoading.jql} onWriteJql={onWriteJql}
                        queryError={fieldError.query} jqlError={fieldError.search} />
                )}
                {mode === 'ticket' && (
                    <Field id="ticket-key" label="Ticket key or link" error={fieldError.ticket}>
                        <input id="ticket-key" className="input" value={ticket} onChange={e => setTicket(e.target.value)} placeholder="PAY-123" />
                    </Field>
                )}
                {mode === 'epic' && (
                    <Field id="epic-key" label="Epic key" error={fieldError.epic} hint="Shows progress and child tickets. You can analyze the children from there.">
                        <input id="epic-key" className="input" value={epic} onChange={e => setEpic(e.target.value)} placeholder="PAY-100" />
                    </Field>
                )}
                <button type="submit" disabled={busy} aria-busy={busy || undefined} className="btn btn-primary">
                    {busy ? 'Analyzing…' : mode === 'epic' ? 'Open epic' : 'Analyze'}
                </button>
            </form>
            <ErrorDisplay error={analysisError} onRetry={analyze} onOpenSettings={onOpenSettings} />
            <div className="max-w-prose"><SavedQueries current={savable()} onSelect={onSelectSaved} /></div>
            {showStarters && mode === 'search' && !jql && (
                <EmptyState title="Results will appear here" actions={STARTERS.map(s => (
                    <Button key={s.label} onClick={() => { setJql(s.jql); setFieldError({}); }}>{s.label}</Button>
                ))}>
                    Root cause, impact area and workload for every ticket you load. Start from a common search:
                </EmptyState>
            )}
        </div>
    );
};
