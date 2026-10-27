import React from 'react';

// simpleCache imported from src/utils.js

// storageRateLimiter imported from src/utils.js

// costTracker imported from src/llmService.js

// HelpTooltip component for help text
export const DebugTicketWidget = ({ tickets }) => {
    const [showAllTickets, setShowAllTickets] = React.useState(false);
    const displayTickets = showAllTickets ? tickets : tickets.slice(0, 10);
    
    return (
        <div className="grid grid-cols-1 gap-6">
            <div className="bg-white p-4 rounded-xl shadow-md border-l-4 border-blue-400">
                <h3 className="font-semibold mb-3 flex items-center gap-2 text-blue-700">
                    <div className="w-3 h-3 bg-blue-400 rounded-full"></div>
                    Ticket Analysis Debug Info
                </h3>
                <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                    {displayTickets.map(ticket => (
                        <div key={ticket.id} className="border border-slate-200 rounded p-2">
                            <div className="font-mono text-blue-600 mb-1">{ticket.id}</div>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                                <div>
                                    <span className="font-medium">RCA:</span> 
                                    <span className={`ml-1 ${!ticket.rca || ticket.rca === 'Unable to determine' || ticket.rca === 'Unknown' ? 'text-red-600' : 'text-green-600'}`}>
                                        {ticket.rca || 'NOT SET'}
                                    </span>
                                </div>
                                <div>
                                    <span className="font-medium">Impact:</span> 
                                    <span className={`ml-1 ${!ticket.impact || ticket.impact === 'Unknown' || ticket.impact === 'General' ? 'text-red-600' : 'text-green-600'}`}>
                                        {ticket.impact || 'NOT SET'}
                                    </span>
                                </div>
                                <div>
                                    <span className="font-medium">Analysis Status:</span> 
                                    <span className={`ml-1 ${ticket.analysisStatus === 'success' ? 'text-green-600' : 'text-red-600'}`}>
                                        {ticket.analysisStatus || 'NOT SET'}
                                    </span>
                                </div>
                                <div>
                                    <span className="font-medium">Analysis Text:</span> 
                                    <span className={`ml-1 ${ticket.analysis && ticket.analysis.trim() ? 'text-green-600' : 'text-red-600'}`}>
                                        {ticket.analysis && ticket.analysis.trim() ? 
                                            `${ticket.analysis.slice(0, 30)}${ticket.analysis.length > 30 ? '...' : ''}` : 
                                            'NO TEXT'
                                        }
                                    </span>
                                </div>
                            </div>
                        </div>
                    ))}
                    {tickets.length > 10 && (
                        <div className="text-center">
                            <button 
                                onClick={() => setShowAllTickets(!showAllTickets)}
                                className="text-blue-500 hover:text-blue-700 underline cursor-pointer text-sm"
                            >
                                {showAllTickets ? 
                                    `Show only first 10 tickets` : 
                                    `Showing first 10 tickets. Total: ${tickets.length} - Click to show all`
                                }
                            </button>
                        </div>
                    )}
                    {tickets.length === 0 && (
                        <div className="text-slate-500 text-center py-4">
                            No tickets loaded yet
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
