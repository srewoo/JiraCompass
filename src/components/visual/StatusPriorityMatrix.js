import React from 'react';

// Count of tickets per status x priority.
export const StatusPriorityMatrix = ({ tickets }) => (
    <div className="bg-white p-4 rounded-xl shadow-md">
        <h3 className="font-semibold mb-4 flex items-center gap-2">
            <div className="w-3 h-3 bg-gradient-to-r from-indigo-400 to-purple-500 rounded-full"></div>
            Status & Priority Matrix
        </h3>
        {(() => {
            const statusPriorityMatrix = tickets.reduce((acc, ticket) => {
                const status = ticket.status || 'Unknown';
                const priority = ticket.priority || 'Unknown';
                const key = `${status}-${priority}`;

                if (!acc[status]) acc[status] = {};
                acc[status][priority] = (acc[status][priority] || 0) + 1;

                return acc;
            }, {});

            const statuses = Object.keys(statusPriorityMatrix);
            const priorities = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];

            return (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                    {statuses.length > 0 ? (
                        <div className="grid grid-cols-1 gap-2">
                            {statuses.map(status => (
                                <div key={status} className="border border-slate-200 rounded-lg p-2">
                                    <div className="font-medium text-sm text-slate-700 mb-2">{status}</div>
                                    <div className="flex flex-wrap gap-1">
                                        {priorities.map(priority => {
                                            const count = statusPriorityMatrix[status]?.[priority] || 0;
                                            if (count === 0) return null;

                                            const priorityColor = 
                                                priority === 'Highest' || priority === 'High' ? 'bg-red-100 text-red-800' :
                                                priority === 'Medium' ? 'bg-yellow-100 text-yellow-800' :
                                                priority === 'Low' || priority === 'Lowest' ? 'bg-green-100 text-green-800' :
                                                'bg-blue-100 text-blue-800';

                                            return (
                                                <span 
                                                    key={priority}
                                                    className={`inline-block px-2 py-1 rounded text-xs font-medium ${priorityColor}`}
                                                >
                                                    {priority}: {count}
                                                </span>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-8 text-slate-500">
                            <div className="text-2xl mb-2">📋</div>
                            <p>No status data available</p>
                        </div>
                    )}
                </div>
            );
        })()}
    </div>
);
