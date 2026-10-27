import React from 'react';

// Ticket age buckets, time to resolve and SLA-at-risk tickets.
export const TimeMetrics = ({ tickets }) => (
    <div className="bg-white p-4 rounded-xl shadow-md">
        <h3 className="font-semibold mb-4 flex items-center gap-2">
            <div className="w-3 h-3 bg-gradient-to-r from-amber-400 to-orange-500 rounded-full"></div>
            Time-Based Metrics
        </h3>
        {(() => {
            const now = new Date();
            const doneStatuses = ['done', 'closed', 'resolved', 'complete', 'completed'];
            const DAY_MS = 1000 * 60 * 60 * 24;

            // Compute age and TTR per ticket
            const enriched = tickets.map(ticket => {
                const createdDate = ticket.created ? new Date(ticket.created) : null;
                const validCreated = createdDate && !isNaN(createdDate.getTime());
                const ageInDays = validCreated ? Math.max(0, Math.floor((now - createdDate) / DAY_MS)) : 0;
                const isDone = doneStatuses.some(s => (ticket.status || '').toLowerCase().includes(s));

                let ttrDays = null;
                if (isDone && ticket.resolutiondate && validCreated) {
                    const resolvedDate = new Date(ticket.resolutiondate);
                    if (!isNaN(resolvedDate.getTime())) {
                        ttrDays = Math.max(0, Math.floor((resolvedDate - createdDate) / DAY_MS));
                    }
                }

                let ageCategory;
                if (ageInDays <= 7) ageCategory = '≤7d';
                else if (ageInDays <= 30) ageCategory = '8-30d';
                else if (ageInDays <= 90) ageCategory = '31-90d';
                else ageCategory = '>90d';

                return { ...ticket, ageInDays, ageCategory, isDone, ttrDays };
            });

            // Age distribution
            const ageBuckets = [
                { label: '≤7d', key: '≤7d', color: 'bg-green-400' },
                { label: '8-30d', key: '8-30d', color: 'bg-yellow-400' },
                { label: '31-90d', key: '31-90d', color: 'bg-orange-400' },
                { label: '>90d', key: '>90d', color: 'bg-red-400' },
            ];
            const ageCounts = enriched.reduce((acc, t) => { acc[t.ageCategory] = (acc[t.ageCategory] || 0) + 1; return acc; }, {});
            const total = enriched.length || 1;

            // TTR stats
            const resolved = enriched.filter(t => t.ttrDays !== null);
            const avgTTR = resolved.length > 0 ? Math.round(resolved.reduce((s, t) => s + t.ttrDays, 0) / resolved.length) : null;
            const medianTTR = resolved.length > 0 ? (() => { const sorted = resolved.map(t => t.ttrDays).sort((a, b) => a - b); const mid = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2); })() : null;
            const avgAge = enriched.length > 0 ? Math.round(enriched.reduce((s, t) => s + t.ageInDays, 0) / enriched.length) : 0;

            // SLA risk: open tickets older than 14 days by priority
            const openTickets = enriched.filter(t => !t.isDone);
            const slaThresholds = { 'Highest': 3, 'High': 7, 'Medium': 14, 'Low': 30, 'Lowest': 60 };
            const atRisk = openTickets.filter(t => {
                const threshold = slaThresholds[t.priority] || 14;
                return t.ageInDays > threshold;
            });

            return (
                <div className="space-y-4">
                    {/* Key metrics row */}
                    <div className="grid grid-cols-3 gap-2">
                        <div className="bg-amber-50 rounded-lg p-2 text-center">
                            <div className="text-lg font-bold text-amber-700">{avgAge}d</div>
                            <div className="text-xs text-amber-500">Avg Age</div>
                        </div>
                        <div className="bg-blue-50 rounded-lg p-2 text-center">
                            <div className="text-lg font-bold text-blue-700">{avgTTR !== null ? `${avgTTR}d` : '-'}</div>
                            <div className="text-xs text-blue-500">Avg TTR</div>
                        </div>
                        <div className={`rounded-lg p-2 text-center ${atRisk.length > 0 ? 'bg-red-50' : 'bg-green-50'}`}>
                            <div className={`text-lg font-bold ${atRisk.length > 0 ? 'text-red-700' : 'text-green-700'}`}>{atRisk.length}</div>
                            <div className={`text-xs ${atRisk.length > 0 ? 'text-red-500' : 'text-green-500'}`}>SLA Risk</div>
                        </div>
                    </div>

                    {/* TTR detail if available */}
                    {medianTTR !== null && (
                        <div className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-2">
                            <span className="text-slate-600">Median TTR: <strong>{medianTTR}d</strong></span>
                            <span className="text-slate-600">Resolved: <strong>{resolved.length}</strong> of {enriched.length}</span>
                        </div>
                    )}

                    {/* Age distribution bars */}
                    <div className="space-y-1.5">
                        {ageBuckets.map(bucket => {
                            const count = ageCounts[bucket.key] || 0;
                            const pct = ((count / total) * 100).toFixed(1);
                            return (
                                <div key={bucket.key} className="flex items-center gap-2">
                                    <span className="text-xs text-slate-600 w-12">{bucket.label}</span>
                                    <div className="flex-1 bg-slate-100 rounded-full h-2">
                                        <div className={`h-2 rounded-full transition-all duration-500 ${bucket.color}`} style={{ width: `${pct}%` }}></div>
                                    </div>
                                    <span className="text-xs text-slate-500 w-14 text-right">{count} ({pct}%)</span>
                                </div>
                            );
                        })}
                    </div>

                    {/* SLA at-risk list */}
                    {atRisk.length > 0 && (
                        <div className="border-t pt-3">
                            <div className="text-xs font-semibold text-red-700 mb-2">SLA At-Risk Tickets (open beyond threshold)</div>
                            <div className="space-y-1 max-h-32 overflow-y-auto">
                                {atRisk.sort((a, b) => b.ageInDays - a.ageInDays).slice(0, 8).map(t => (
                                    <div key={t.id} className="flex items-center justify-between text-xs bg-red-50 rounded px-2 py-1">
                                        <span className="font-mono text-red-800">{t.id}</span>
                                        <span className="text-red-600">{t.ageInDays}d old ({t.priority || 'No priority'})</span>
                                    </div>
                                ))}
                                {atRisk.length > 8 && <div className="text-xs text-red-400 text-center">+{atRisk.length - 8} more</div>}
                            </div>
                        </div>
                    )}
                </div>
            );
        })()}
    </div>
);
