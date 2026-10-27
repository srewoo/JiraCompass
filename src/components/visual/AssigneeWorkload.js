import React from 'react';

// Tickets, story points and status mix per assignee.
export const AssigneeWorkload = ({ tickets }) => (
    <div className="bg-white p-4 rounded-xl shadow-md">
        <h3 className="font-semibold mb-4 flex items-center gap-2">
            <div className="w-3 h-3 bg-gradient-to-r from-cyan-400 to-blue-500 rounded-full"></div>
            Assignee Workload
        </h3>
        {(() => {
            const doneStatuses = ['done', 'closed', 'resolved', 'complete', 'completed'];
            const assigneeMap = tickets.reduce((acc, ticket) => {
                const assignee = ticket.assignee || 'Unassigned';
                if (!acc[assignee]) acc[assignee] = { total: 0, open: 0, closed: 0, points: 0 };
                acc[assignee].total += 1;
                const isDone = doneStatuses.some(s => (ticket.status || '').toLowerCase().includes(s));
                if (isDone) { acc[assignee].closed += 1; } else { acc[assignee].open += 1; }
                acc[assignee].points += Number(ticket.storyPoints) || 0;
                return acc;
            }, {});

            const assigneeData = Object.entries(assigneeMap)
                .map(([name, data]) => ({ name, ...data }))
                .sort((a, b) => b.open - a.open)
                .slice(0, 10);

            const maxTotal = Math.max(...assigneeData.map(a => a.total), 1);
            const hasStoryPoints = assigneeData.some(a => a.points > 0);

            return (
                <div className="space-y-3">
                    {/* Summary row */}
                    <div className="grid grid-cols-3 gap-2 mb-2">
                        <div className="bg-blue-50 rounded-lg p-2 text-center">
                            <div className="text-lg font-bold text-blue-700">{assigneeData.length}</div>
                            <div className="text-xs text-blue-500">Assignees</div>
                        </div>
                        <div className="bg-orange-50 rounded-lg p-2 text-center">
                            <div className="text-lg font-bold text-orange-700">{assigneeData.reduce((s, a) => s + a.open, 0)}</div>
                            <div className="text-xs text-orange-500">Open</div>
                        </div>
                        {hasStoryPoints && (
                            <div className="bg-purple-50 rounded-lg p-2 text-center">
                                <div className="text-lg font-bold text-purple-700">{assigneeData.reduce((s, a) => s + a.points, 0)}</div>
                                <div className="text-xs text-purple-500">Story Pts</div>
                            </div>
                        )}
                        {!hasStoryPoints && (
                            <div className="bg-green-50 rounded-lg p-2 text-center">
                                <div className="text-lg font-bold text-green-700">{assigneeData.reduce((s, a) => s + a.closed, 0)}</div>
                                <div className="text-xs text-green-500">Closed</div>
                            </div>
                        )}
                    </div>
                    {/* Per-assignee rows */}
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                        {assigneeData.map((assignee) => {
                            const isUnassigned = assignee.name === 'Unassigned';
                            const openPct = assignee.total > 0 ? (assignee.open / maxTotal) * 100 : 0;
                            const closedPct = assignee.total > 0 ? (assignee.closed / maxTotal) * 100 : 0;
                            const isOverloaded = assignee.open > (tickets.length / Math.max(assigneeData.length, 1)) * 1.5;
                            return (
                                <div key={assignee.name} className={`flex items-center gap-3 p-2 rounded-lg ${isOverloaded ? 'bg-red-50 border border-red-200' : ''}`}>
                                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0 ${isUnassigned ? 'bg-slate-400' : 'bg-gradient-to-r from-cyan-400 to-blue-500'}`}>
                                        {isUnassigned ? '?' : assignee.name.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex justify-between items-center mb-1">
                                            <span className={`text-sm font-medium truncate ${isUnassigned ? 'text-red-600' : isOverloaded ? 'text-red-700' : 'text-slate-700'}`}>
                                                {assignee.name} {isOverloaded && <span className="text-xs text-red-500 ml-1">overloaded</span>}
                                            </span>
                                            <span className="text-xs text-slate-500 flex-shrink-0">
                                                {assignee.open} open / {assignee.closed} done
                                                {hasStoryPoints && assignee.points > 0 && <span className="ml-1 text-purple-500">({assignee.points} pts)</span>}
                                            </span>
                                        </div>
                                        <div className="w-full bg-slate-100 rounded-full h-2 flex overflow-hidden">
                                            <div className="bg-orange-400 h-2 transition-all duration-500" style={{ width: `${openPct}%` }}></div>
                                            <div className="bg-green-400 h-2 transition-all duration-500" style={{ width: `${closedPct}%` }}></div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                        {assigneeData.length === 0 && (
                            <div className="text-center py-8 text-slate-500"><p>No assignee data available</p></div>
                        )}
                    </div>
                    {/* Legend */}
                    <div className="flex items-center gap-4 text-xs text-slate-500 pt-1 border-t">
                        <span className="flex items-center gap-1"><span className="w-2 h-2 bg-orange-400 rounded-full"></span> Open</span>
                        <span className="flex items-center gap-1"><span className="w-2 h-2 bg-green-400 rounded-full"></span> Done</span>
                        {hasStoryPoints && <span className="flex items-center gap-1"><span className="w-2 h-2 bg-purple-400 rounded-full"></span> Story Points</span>}
                    </div>
                </div>
            );
        })()}
    </div>
);
