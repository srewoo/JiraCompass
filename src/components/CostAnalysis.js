import React from 'react';
import { costTracker } from '../llmService';
import { monthKey } from '../costHistory';
import { ConfirmButton } from './ui';

const RECENT = 20;
const usd = (n) => `$${n.toFixed(4)}`;
const calls = (n) => `${n} ${n === 1 ? 'call' : 'calls'}`;

const CostTable = ({ title, columns, rows, action }) => (
    <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="font-semibold">{title}</h3>
            {action}
        </div>
        <div className="panel overflow-x-auto">
            <table className="data-table">
                <thead><tr>{columns.map((c, i) => <th key={c} scope="col" className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
                <tbody>
                    {rows.map(r => <tr key={r.key}>{r.cells.map((c, i) => <td key={i} className={i ? 'num whitespace-nowrap' : 'break-words'}>{c}</td>)}</tr>)}
                </tbody>
            </table>
        </div>
    </div>
);

/** One quiet line of AI spend; provider, call and monthly tables open on request. */
export const CostAnalysis = ({ totalCosts, sessionCosts, history = {}, onClearCosts, onClearHistory }) => {
    const months = Object.keys(history).sort().reverse();
    if (totalCosts.callCount === 0 && months.length === 0) return null;
    const thisMonth = history[monthKey()];
    const totals = (key, c) => ({ key, cells: [key, calls(c.callCount), c.totalTokens.toLocaleString(), usd(c.totalCost)] });
    const providers = Object.entries(costTracker.getCostsByProvider());

    return (
        <details>
            <summary className="py-2 text-muted tabular-nums">
                AI usage: {usd(totalCosts.totalCost)} this session, {calls(totalCosts.callCount)}{thisMonth && `. ${usd(thisMonth.totalCost)} this month`}
            </summary>
            <div className="mt-4 space-y-8 max-w-prose">
                <p className="text-muted">Estimated from list prices and approximate token counts, so your provider's bill may differ. Local Ollama models cost nothing.</p>
                {providers.length > 0 && <CostTable title="By provider" columns={['Provider', 'Calls', 'Tokens', 'Cost']} rows={providers.map(([p, c]) => totals(p, c))} />}
                {sessionCosts.length > 0 && (
                    <CostTable title={sessionCosts.length > RECENT ? `Last ${RECENT} of ${sessionCosts.length} calls` : 'This session'}
                        columns={['Model', 'Tokens in / out', 'Cost']}
                        rows={sessionCosts.slice(-RECENT).reverse().map((c, i) => ({
                            key: `${c.timestamp}-${i}`,
                            cells: [<>{c.model}<span className="block text-xs text-muted">{c.provider}, {new Date(c.timestamp).toLocaleTimeString()}</span></>, `${c.inputTokens.toLocaleString()} / ${c.outputTokens.toLocaleString()}`, usd(c.totalCost)],
                        }))}
                        action={<ConfirmButton confirmLabel="Clear session usage" onConfirm={onClearCosts}>Clear</ConfirmButton>} />
                )}
                {months.length > 0 && (
                    <CostTable title="By month" columns={['Month', 'Calls', 'Tokens', 'Cost']} rows={months.map(m => totals(m, history[m]))}
                        action={<ConfirmButton confirmLabel="Delete all monthly usage" onConfirm={onClearHistory}>Reset</ConfirmButton>} />
                )}
            </div>
        </details>
    );
};
