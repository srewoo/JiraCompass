import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { delta, deltaPoints } from '../reports/metrics.js';
import { WeeklyChart } from './WeeklyChart';

/** Change against the previous period. All metrics here are lower-is-better. */
function Change({ value, unit = '%' }) {
    if (value == null) return null;
    if (value === 0) return <span className="text-xs text-muted">no change</span>;
    const Icon = value > 0 ? ArrowUp : ArrowDown;
    return (
        <span className={`text-xs whitespace-nowrap ${value > 0 ? 'text-danger' : 'text-ok'}`}>
            <Icon size={12} aria-hidden="true" className="inline align-middle" /> {Math.abs(value)}{unit} {value > 0 ? 'more, worse' : 'less, better'}
        </span>
    );
}

const Metric = ({ label, value, ...change }) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <dt className="text-muted">{label}</dt>
        <dd className="text-right tabular-nums"><Change {...change} value={change.change} /> <span className="font-semibold">{value}</span></dd>
    </div>
);

/** Defect volume leads; the supporting measures and the weekly chart follow. */
export default function DefectSummary({ report }) {
    const { metrics: m, previous: p, leakage } = report;
    return (
        <div className="p-4 border-b grid gap-8 md:grid-cols-[2fr_3fr]">
            <div>
                <p><span className="text-2xl font-semibold tracking-tight tabular-nums">{m.total}</span> <span className="text-muted">defects created</span></p>
                <Change value={delta(m.total, p?.total)} />
                <dl className="mt-4 space-y-2">
                    <Metric label="Open" value={m.open} change={delta(m.open, p?.open)} />
                    <Metric label="Open, high severity" value={m.severeOpen} />
                    <Metric label="Median time to resolve" value={m.mttrMedianDays == null ? 'n/a' : `${m.mttrMedianDays} days`} change={delta(m.mttrMedianDays, p?.mttrMedianDays, 1)} />
                    {leakage
                        ? <Metric label="Leakage to production" value={`${Math.round(leakage.rate * 100)}%`} unit=" pts" change={deltaPoints(leakage.rate, leakage.previousRate)} />
                        : <Metric label="Reopen rate" value={`${Math.round(m.reopenRate * 100)}%`} unit=" pts" change={deltaPoints(m.reopenRate, p?.reopenRate)} />}
                </dl>
            </div>
            <WeeklyChart title="Bugs created and resolved per week" weekly={m.weekly} />
        </div>
    );
}
