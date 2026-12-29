import React, { useState } from 'react';
import { callLLM } from '../../llmService';
import { buildInsightsPrompt, parseRecommendations, splitRecommendation } from '../../analysis/insights.js';
import { Button, PriorityBadge, Section } from '../ui';
import { ErrorDisplay } from '../ErrorDisplay';

const Skeleton = () => (
    <div className="panel" role="status">
        <span className="sr-only">Writing recommendations…</span>
        {[0, 1, 2].map(i => (
            <div key={i} aria-hidden="true" className="p-4 border-b last:border-b-0 space-y-2">
                <div className="skeleton h-4 w-2/3" /><div className="skeleton h-4" /><div className="skeleton h-4 w-1/2" />
            </div>
        ))}
    </div>
);

const Recommendation = ({ text }) => {
    const { priority, action, details } = splitRecommendation(text);
    return (
        <li className="p-4 border-b last:border-b-0">
            {priority && <PriorityBadge priority={priority} />}
            <p className="font-semibold max-w-prose break-words mt-1">{action}</p>
            <dl className="mt-2 space-y-1 max-w-prose">
                {details.map((d, i) => (
                    <div key={i} className="break-words">
                        {d.label && <dt className="inline text-muted">{d.label}: </dt>}
                        <dd className="inline">{d.text}</dd>
                    </div>
                ))}
            </dl>
        </li>
    );
};

/** AI recommendations for the loaded tickets, with copy and export once there is something to share. */
export const AiInsightsPanel = ({ tickets, priorityData, aiSuggestions, setAiSuggestions, isLoading, setIsLoading, llm, onCopyMarkdown, onExportSuggestions, onOpenSettings }) => {
    const [error, setError] = useState('');
    const [copied, setCopied] = useState(false);
    const busy = isLoading.insights;
    const has = aiSuggestions.length > 0;

    const generate = async () => {
        setIsLoading(prev => ({ ...prev, insights: true }));
        setError('');
        try {
            const reply = await callLLM(buildInsightsPrompt(tickets, priorityData), llm);
            const suggestions = parseRecommendations(String(reply?.response ?? reply ?? ''));
            if (!suggestions.length) throw new Error('The AI reply had no recommendations. Try again or switch model.');
            setAiSuggestions(suggestions);
        } catch (e) {
            setError(e);
        } finally {
            setIsLoading(prev => ({ ...prev, insights: false }));
        }
    };

    const copy = async () => {
        setError('');
        try {
            await onCopyMarkdown();
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch (e) {
            setError(`Copy failed: ${e.message}. Use Export JSON instead.`);
        }
    };

    return (
        <Section id="insights-heading" title="Recommendations" note={has ? undefined : 'AI suggests three or four process changes based on these tickets.'} actions={(
            <>
                {has && <Button onClick={copy}>{copied ? 'Copied' : 'Copy as Markdown'}</Button>}
                {has && <Button onClick={onExportSuggestions}>Export JSON</Button>}
                <Button busy={busy} onClick={generate}>{busy ? 'Writing…' : has ? 'Write again' : 'Write recommendations'}</Button>
            </>
        )}>
            <span className="sr-only" role="status">{copied ? 'Copied to clipboard' : ''}</span>
            {error && <div className="mb-4"><ErrorDisplay error={error} onRetry={generate} onOpenSettings={onOpenSettings} /></div>}
            {busy && <Skeleton />}
            {!busy && has && <ol className="panel">{aiSuggestions.map((s, i) => <Recommendation key={i} text={s} />)}</ol>}
        </Section>
    );
};
