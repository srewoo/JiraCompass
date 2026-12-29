import React from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const TICK = { fontSize: 12, fill: 'var(--muted)' };
const TOOLTIP = { background: 'var(--raised)', border: '1px solid var(--line)', borderRadius: 4, color: 'var(--ink)' };

/** Created against resolved per week, with the same numbers as a table. weekly: [{ week, created, resolved }]. */
export function WeeklyChart({ title, note, weekly }) {
    const total = (key) => weekly.reduce((n, w) => n + w[key], 0);
    const summary = `${weekly.length} weeks: ${total('created')} created, ${total('resolved')} resolved`;
    if (weekly.length < 2) return <p className="text-muted">Not enough weeks to chart ({summary}).</p>;
    return (
        <figure className="min-w-0">
            <figcaption className="mb-2">
                <span className="font-semibold">{title}</span>
                {note && <span className="block text-xs text-muted max-w-prose">{note}</span>}
            </figcaption>
            <div style={{ height: 200 }} role="img" aria-label={`Bar chart, ${summary}`}>
                <ResponsiveContainer>
                    <BarChart data={weekly} barGap={2} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke="var(--line)" />
                        <XAxis dataKey="week" tick={TICK} stroke="var(--control)" tickFormatter={w => w.slice(5)} />
                        <YAxis allowDecimals={false} tick={TICK} stroke="var(--control)" />
                        <Tooltip cursor={{ fill: 'var(--sunken)' }} contentStyle={TOOLTIP} itemStyle={{ color: 'var(--ink)' }} labelFormatter={w => `Week of ${w}`} />
                        <Legend wrapperStyle={{ fontSize: 12 }} formatter={name => <span className="text-ink">{name}</span>} />
                        <Bar dataKey="created" name="Created" fill="var(--viz-created)" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                        <Bar dataKey="resolved" name="Resolved" fill="var(--viz-resolved)" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <details>
                <summary className="py-2 text-xs text-muted">Show as table</summary>
                <table className="data-table">
                    <thead><tr><th scope="col">Week of</th><th scope="col" className="num">Created</th><th scope="col" className="num">Resolved</th></tr></thead>
                    <tbody>{weekly.map(w => <tr key={w.week}><th scope="row">{w.week}</th><td className="num">{w.created}</td><td className="num">{w.resolved}</td></tr>)}</tbody>
                </table>
            </details>
        </figure>
    );
}
