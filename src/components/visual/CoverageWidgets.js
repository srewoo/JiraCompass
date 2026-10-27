import React from 'react';

// Data-quality row: how many tickets lack an RCA, lack a clear impact area, or have a complete analysis.

const PALETTE = {
    green: { border: 'border-green-400', head: 'text-green-700', dot: 'bg-green-400', num: 'text-green-600', badge: 'text-green-500 bg-green-50', barBg: 'bg-green-100', bar: 'bg-green-400' },
    amber: { border: 'border-amber-400', head: 'text-amber-700', dot: 'bg-amber-400', num: 'text-amber-600', badge: 'text-amber-500 bg-amber-50', barBg: 'bg-amber-100', bar: 'bg-amber-400' },
    red: { border: 'border-red-400', head: 'text-red-700', dot: 'bg-red-400', num: 'text-red-600', badge: 'text-red-500 bg-red-50', barBg: 'bg-red-100', bar: 'bg-red-400' },
};

const blank = (v) => !v || v.trim() === '';
const unanalysed = (t) => blank(t.analysis) || t.analysisStatus === 'failed' || t.analysisStatus === 'unknown' || t.analysisStatus === undefined;
const noRca = (t) => blank(t.rca) || t.rca === 'Unable to determine' || t.rca === 'Unknown';
const noImpact = (t) => blank(t.impact) || t.impact === 'Unknown' || t.impact === 'General';

/** Pure counts behind the three cards; `percentage` is a one-decimal string as before. */
export function coverageStats(tickets) {
    const unique = [...new Map(tickets.map(t => [t.id, t])).values()];
    const pct = (n) => (unique.length > 0 ? ((n / unique.length) * 100).toFixed(1) : 0);
    const missingRCA = unique.filter(t => noRca(t) || unanalysed(t));
    const missingImpact = unique.filter(t => noImpact(t) || unanalysed(t));
    const complete = unique.filter(t => !noRca(t) && !noImpact(t) && !blank(t.analysis) && t.analysisStatus === 'success');
    return {
        missingRCA, missingRCAPct: pct(missingRCA.length),
        missingImpact, missingImpactPct: pct(missingImpact.length),
        complete, completePct: pct(complete.length),
    };
}

// "Missing" cards are green at 0%, red at 100%; the "complete" card is the reverse.
const missingColor = (p) => (Number(p) === 0 ? 'green' : Number(p) < 100 ? 'amber' : 'red');
const completeColor = (p) => (Number(p) === 100 ? 'green' : Number(p) > 0 ? 'amber' : 'red');

const CoverageCard = ({ title, count, percentage, badge, color, children }) => {
    const c = PALETTE[color];
    return (
        <div className={`bg-white p-4 rounded-xl shadow-md border-l-4 ${c.border}`}>
            <h3 className={`font-semibold mb-3 flex items-center gap-2 ${c.head}`}>
                <div className={`w-3 h-3 ${c.dot} rounded-full`}></div>
                {title}
            </h3>
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <span className={`text-2xl font-bold ${c.num}`}>{count}</span>
                    <span className={`text-sm ${c.badge} px-2 py-1 rounded`}>{percentage}% {badge}</span>
                </div>
                <div className={`w-full ${c.barBg} rounded-full h-2`}>
                    <div className={`${c.bar} h-2 rounded-full transition-all duration-500`} style={{ width: `${percentage}%` }}></div>
                </div>
                <div className="text-xs text-slate-600">{children}</div>
            </div>
        </div>
    );
};

export const CoverageWidgets = ({ tickets }) => {
    const s = coverageStats(tickets);
    return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <CoverageCard title="RCA Missing" count={s.missingRCA.length} percentage={s.missingRCAPct} badge="of total" color={missingColor(s.missingRCAPct)}>
                {s.missingRCA.length > 0 ? (
                    <div className="space-y-1">
                        <p className="font-medium">Tickets without RCA:</p>
                        <div className="max-h-20 overflow-y-auto">
                            {s.missingRCA.slice(0, 5).map(ticket => (
                                <div key={ticket.id} className="text-red-600 font-mono text-xs">{ticket.id}</div>
                            ))}
                            {s.missingRCA.length > 5 && <div className="text-slate-500">+{s.missingRCA.length - 5} more...</div>}
                        </div>
                    </div>
                ) : (
                    <p className="text-green-600">All tickets have RCA analysis</p>
                )}
            </CoverageCard>

            <CoverageCard title="Impact Coverage" count={s.missingImpact.length} percentage={s.missingImpactPct} badge="unclear" color={missingColor(s.missingImpactPct)}>
                {s.missingImpact.length > 0
                    ? <p>Tickets with unclear impact areas</p>
                    : <p className="text-green-600">All tickets have clear impact areas</p>}
            </CoverageCard>

            <CoverageCard title="Analysis Complete" count={s.complete.length} percentage={s.completePct} badge="complete" color={completeColor(s.completePct)}>
                Tickets with both RCA and Impact analysis
            </CoverageCard>
        </div>
    );
};
