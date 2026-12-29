import React from 'react';
import { overview, weeklyFlow } from '../../analysis/ticketStats.js';
import { Bar, BarList, Section } from '../ui';
import { WeeklyChart } from '../WeeklyChart';

const percent = (n) => `${Math.round(n)}%`;

const TopList = ({ title, items, empty }) => (
    <div className="min-w-0">
        <h3 className="font-semibold mb-3">{title}</h3>
        {items.length ? <BarList rows={items.map(i => ({ key: i.key, label: i.key, value: `${i.count} (${percent(i.pct)})`, pct: i.pct }))} />
            : <p className="text-muted">{empty}</p>}
    </div>
);

const trendText = ({ created, resolved, weekly }) => {
    const net = created - resolved;
    const change = net === 0 ? 'so the backlog held steady' : `so ${Math.abs(net)} ${net > 0 ? 'more' : 'fewer'} open`;
    return `Last ${weekly.length} weeks: ${created} created, ${resolved} resolved, ${change}.`;
};

function Trend({ tickets }) {
    const flow = weeklyFlow(tickets);
    if (flow.weekly.length < 2) return null;
    const missing = flow.undatedDone > 0 ? ` ${flow.undatedDone} done without a resolution date ${flow.undatedDone === 1 ? 'is' : 'are'} not shown.` : '';
    return <div className="mt-8"><WeeklyChart title="Created and resolved per week" note={`${trendText(flow)}${missing} Counts only the tickets loaded here.`} weekly={flow.weekly} /></div>;
}

/** What is still open, then the causes and areas behind it. */
export const Overview = ({ tickets }) => {
    const s = overview(tickets);
    return (
        <Section id="overview-heading" title="Overview">
            <p>
                <span className="text-2xl font-semibold tracking-tight tabular-nums">{s.open} open</span>{' '}
                <span className="text-muted tabular-nums">of {s.total} {s.total === 1 ? 'ticket' : 'tickets'}, {percent(s.donePct)} done</span>
            </p>
            <Bar className="mt-2 max-w-prose" segments={[{ pct: s.donePct, tone: 'bg-ok' }]} />
            <Trend tickets={tickets} />
            <div className="grid gap-8 mt-8 md:grid-cols-[3fr_2fr]">
                <TopList title="Most common root causes" items={s.rootCauses} empty="No root causes found. Tickets need a completed AI analysis." />
                <TopList title="Most affected areas" items={s.impacts} empty="No impact areas found. Tickets need a completed AI analysis." />
            </div>
            {s.labels.length > 0 && (
                <p className="mt-6 break-words"><span className="text-muted">Frequent labels: </span>{s.labels.map(l => `${l.key} (${l.count})`).join(', ')}</p>
            )}
        </Section>
    );
};
