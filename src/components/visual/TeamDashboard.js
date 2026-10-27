import React from 'react';

// Aggregated completion, velocity and workload view of the loaded tickets.
export const TeamDashboard = ({ tickets }) => (
    <div className="bg-white p-6 rounded-xl shadow-md border border-slate-200">
        <h3 className="text-xl font-bold mb-4 flex items-center gap-3">
            <div className="w-3 h-3 bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full"></div>
            Team Dashboard
        </h3>
        {(() => {
            const doneStatuses = ['done', 'closed', 'resolved', 'complete', 'completed'];
            const uniqueTickets = [...new Map(tickets.map(t => [t.id, t])).values()];
            const total = uniqueTickets.length;
            if (total === 0) return <div className="text-center py-8 text-slate-400">No ticket data to analyze</div>;

            const openTickets = uniqueTickets.filter(t => !doneStatuses.some(s => (t.status || '').toLowerCase().includes(s)));
            const closedTickets = uniqueTickets.filter(t => doneStatuses.some(s => (t.status || '').toLowerCase().includes(s)));

            // Top RCA categories — use same strict criteria as RCA Missing widget
            const hasValidRCA = (t) => t.rca && t.rca.trim() !== '' && t.rca !== 'Unable to determine' && t.rca !== 'Unknown'
                && t.analysis && t.analysis.trim() !== '' && t.analysisStatus === 'success';
            const hasValidImpact = (t) => t.impact && t.impact.trim() !== '' && t.impact !== 'Unknown' && t.impact !== 'General'
                && t.analysis && t.analysis.trim() !== '' && t.analysisStatus === 'success';

            const rcaCounts = uniqueTickets.reduce((acc, t) => {
                if (hasValidRCA(t)) { acc[t.rca] = (acc[t.rca] || 0) + 1; }
                return acc;
            }, {});
            const topRCAs = Object.entries(rcaCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

            // Top impact areas — same strict criteria
            const impactCounts = uniqueTickets.reduce((acc, t) => {
                if (hasValidImpact(t)) { acc[t.impact] = (acc[t.impact] || 0) + 1; }
                return acc;
            }, {});
            const topImpacts = Object.entries(impactCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

            // Priority breakdown
            const prioCounts = uniqueTickets.reduce((acc, t) => {
                const p = t.priority || 'Unknown';
                acc[p] = (acc[p] || 0) + 1;
                return acc;
            }, {});

            // Recurring patterns: assignees with most open tickets
            const assigneeOpen = openTickets.reduce((acc, t) => {
                const a = t.assignee || 'Unassigned';
                acc[a] = (acc[a] || 0) + 1;
                return acc;
            }, {});
            const busiestAssignees = Object.entries(assigneeOpen).sort((a, b) => b[1] - a[1]).slice(0, 3);

            // Labels/tags frequency
            const labelCounts = uniqueTickets.reduce((acc, t) => {
                (t.labels || []).forEach(l => { acc[l] = (acc[l] || 0) + 1; });
                return acc;
            }, {});
            const topLabels = Object.entries(labelCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

            const completionRate = total > 0 ? ((closedTickets.length / total) * 100).toFixed(1) : 0;
            const rcaCoverage = total > 0 ? ((Object.values(rcaCounts).reduce((s, c) => s + c, 0) / total) * 100).toFixed(1) : 0;

            const rcaColors = ['bg-red-500', 'bg-orange-500', 'bg-yellow-500', 'bg-blue-500', 'bg-purple-500'];
            const impactColors = ['bg-indigo-500', 'bg-teal-500', 'bg-pink-500', 'bg-cyan-500', 'bg-emerald-500'];

            return (
                <div className="space-y-6">
                    {/* Summary stats */}
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                        <div className="bg-slate-50 rounded-lg p-3 text-center">
                            <div className="text-2xl font-bold text-slate-800">{total}</div>
                            <div className="text-xs text-slate-500">Total Tickets</div>
                        </div>
                        <div className="bg-orange-50 rounded-lg p-3 text-center">
                            <div className="text-2xl font-bold text-orange-700">{openTickets.length}</div>
                            <div className="text-xs text-orange-500">Open</div>
                        </div>
                        <div className="bg-green-50 rounded-lg p-3 text-center">
                            <div className="text-2xl font-bold text-green-700">{closedTickets.length}</div>
                            <div className="text-xs text-green-500">Resolved</div>
                        </div>
                        <div className="bg-blue-50 rounded-lg p-3 text-center">
                            <div className="text-2xl font-bold text-blue-700">{completionRate}%</div>
                            <div className="text-xs text-blue-500">Completion</div>
                        </div>
                        <div className="bg-purple-50 rounded-lg p-3 text-center">
                            <div className="text-2xl font-bold text-purple-700">{rcaCoverage}%</div>
                            <div className="text-xs text-purple-500">RCA Coverage</div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Top RCA Categories */}
                        <div>
                            <h4 className="font-semibold text-sm text-slate-700 mb-3">Top Root Cause Categories</h4>
                            {topRCAs.length > 0 ? (
                                <div className="space-y-2">
                                    {topRCAs.map(([rca, count], i) => {
                                        const pct = ((count / total) * 100).toFixed(1);
                                        return (
                                            <div key={rca} className="flex items-center gap-2">
                                                <div className={`w-2.5 h-2.5 rounded-full ${rcaColors[i]} flex-shrink-0`}></div>
                                                <span className="text-sm text-slate-700 truncate flex-1">{rca}</span>
                                                <span className="text-xs text-slate-500 flex-shrink-0">{count} ({pct}%)</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : <p className="text-sm text-slate-400">No RCA data — run analysis first</p>}
                        </div>

                        {/* Top Impact Areas */}
                        <div>
                            <h4 className="font-semibold text-sm text-slate-700 mb-3">Top Impact Areas</h4>
                            {topImpacts.length > 0 ? (
                                <div className="space-y-2">
                                    {topImpacts.map(([impact, count], i) => {
                                        const pct = ((count / total) * 100).toFixed(1);
                                        return (
                                            <div key={impact} className="flex items-center gap-2">
                                                <div className={`w-2.5 h-2.5 rounded-full ${impactColors[i]} flex-shrink-0`}></div>
                                                <span className="text-sm text-slate-700 truncate flex-1">{impact}</span>
                                                <span className="text-xs text-slate-500 flex-shrink-0">{count} ({pct}%)</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : <p className="text-sm text-slate-400">No impact data — run analysis first</p>}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t pt-4">
                        {/* Priority breakdown */}
                        <div>
                            <h4 className="font-semibold text-sm text-slate-700 mb-3">Priority Breakdown</h4>
                            <div className="space-y-1.5">
                                {Object.entries(prioCounts).sort((a, b) => b[1] - a[1]).map(([prio, count]) => (
                                    <div key={prio} className="flex items-center justify-between text-sm">
                                        <span className={`font-medium ${prio === 'Highest' || prio === 'High' ? 'text-red-600' : prio === 'Medium' ? 'text-orange-600' : 'text-slate-600'}`}>{prio}</span>
                                        <span className="text-slate-500">{count}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Busiest assignees (open) */}
                        <div>
                            <h4 className="font-semibold text-sm text-slate-700 mb-3">Most Open Work</h4>
                            <div className="space-y-1.5">
                                {busiestAssignees.map(([name, count]) => (
                                    <div key={name} className="flex items-center justify-between text-sm">
                                        <span className={`font-medium truncate ${name === 'Unassigned' ? 'text-red-600' : 'text-slate-700'}`}>{name}</span>
                                        <span className="text-orange-600 font-semibold">{count} open</span>
                                    </div>
                                ))}
                                {busiestAssignees.length === 0 && <p className="text-sm text-slate-400">No open tickets</p>}
                            </div>
                        </div>

                        {/* Top Labels */}
                        <div>
                            <h4 className="font-semibold text-sm text-slate-700 mb-3">Frequent Labels</h4>
                            {topLabels.length > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                    {topLabels.map(([label, count]) => (
                                        <span key={label} className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 text-xs px-2 py-1 rounded-full">
                                            {label} <span className="text-slate-400">({count})</span>
                                        </span>
                                    ))}
                                </div>
                            ) : <p className="text-sm text-slate-400">No labels found</p>}
                        </div>
                    </div>
                </div>
            );
        })()}
    </div>
);
