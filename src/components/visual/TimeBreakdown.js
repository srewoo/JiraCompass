import React from 'react';
import { SLA_DAYS, timeStats } from '../../analysis/ticketStats.js';
import { BarList } from '../ui';

const days = (n) => (n === null ? 'n/a' : `${n} ${n === 1 ? 'day' : 'days'}`);
const LIMITS = Object.entries(SLA_DAYS).map(([p, d]) => `${p} ${d}`).join(', ');

/** Ticket age, time to resolve, and open tickets past their age limit. */
export const TimeBreakdown = ({ tickets }) => {
    const s = timeStats(tickets);
    return (
        <div className="min-w-0">
            <h3 className="font-semibold">Age and resolution</h3>
            <p className="mt-1 text-muted tabular-nums">
                Average age {days(s.avgAge)}. Resolved in {days(s.medianResolve)} median, {days(s.avgResolve)} average ({s.resolvedCount} resolved).
                {s.undated > 0 && ` ${s.undated} without a created date are left out.`}
            </p>
            <h4 className="mt-6 font-semibold">Open tickets by age</h4>
            <p className="text-xs text-muted">Red is High priority or above.</p>
            <div className="mt-3">
                <BarList rows={s.openBuckets.map(b => ({
                    key: b.label,
                    label: b.label,
                    value: `${b.count} open, ${b.urgent} high`,
                    segments: [{ pct: b.urgentPct, tone: 'bg-danger' }, { pct: b.otherPct }],
                }))} />
            </div>
            {s.atRisk.length > 0 && (
                <div className="mt-6">
                    <h4 className="font-semibold">{s.atRisk.length} open past the age limit</h4>
                    <p className="text-xs text-muted">Limits in days: {LIMITS}, others 14.</p>
                    <ul className="mt-2 space-y-1">
                        {s.atRisk.slice(0, 8).map(t => (
                            <li key={t.id} className="flex justify-between gap-3">
                                <span className="font-mono">{t.id}</span>
                                <span className="tabular-nums text-right">{t.priority || 'No priority'}, {days(t.age)}</span>
                            </li>
                        ))}
                    </ul>
                    {s.atRisk.length > 8 && <p className="mt-1 text-xs text-muted">and {s.atRisk.length - 8} more</p>}
                </div>
            )}
        </div>
    );
};
