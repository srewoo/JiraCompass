import React from 'react';

// Root cause per analysed ticket, with priority badge and summary.
export const RcaTable = ({ tickets }) => (
    <div className="bg-white p-6 rounded-xl shadow-md">
        <h3 className="font-semibold mb-4 flex items-center gap-2">
            <div className="w-3 h-3 bg-gradient-to-r from-sky-400 to-blue-500 rounded-full"></div>
            RCA Analysis
        </h3>
        {tickets.length > 0 && tickets.some(t => t.rca) ? (
            <div className="max-h-96 overflow-y-auto overflow-x-hidden">
                <div className="min-w-full overflow-x-auto">
                    <table className="w-full text-sm table-fixed">
                        <thead className="bg-slate-50 sticky top-0">
                            <tr>
                                <th className="text-left py-3 px-4 font-semibold text-slate-700 border-b border-slate-200 w-32">
                                    Ticket ID
                                </th>
                                <th className="text-left py-3 px-4 font-semibold text-slate-700 border-b border-slate-200">
                                    Root Cause Analysis
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {tickets
                                .filter(ticket => ticket.rca && ticket.rca.trim())
                                .map((ticket, index) => (
                                    <tr key={ticket.id} className={`${index % 2 === 0 ? 'bg-white' : 'bg-slate-25'} hover:bg-blue-50 transition-colors`}>
                                        <td className="py-3 px-4 border-b border-slate-100 align-top w-32">
                                            <div className="font-medium text-blue-600 hover:text-blue-800">
                                                <a 
                                                    href={`${ticket.jiraUrl}/browse/${ticket.id}`} 
                                                    target="_blank" 
                                                    rel="noopener noreferrer"
                                                    className="hover:underline break-all"
                                                >
                                                    {ticket.id}
                                                </a>
                                            </div>
                                            <div className="text-xs text-slate-500 mt-1">
                                                {ticket.priority && (
                                                    <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${
                                                        ticket.priority === 'High' || ticket.priority === 'Highest' 
                                                            ? 'bg-red-100 text-red-800' 
                                                            : ticket.priority === 'Medium' 
                                                            ? 'bg-yellow-100 text-yellow-800'
                                                            : ticket.priority === 'Low' || ticket.priority === 'Lowest'
                                                            ? 'bg-green-100 text-green-800'
                                                            : 'bg-blue-100 text-blue-800'
                                                    }`}>
                                                        {ticket.priority}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="py-3 px-4 border-b border-slate-100">
                                            <div className="text-slate-700 leading-relaxed break-words">
                                                {ticket.rca}
                                            </div>
                                            {ticket.summary && (
                                                <div className="text-xs text-slate-500 mt-2 pt-2 border-t border-slate-100 break-words">
                                                    <strong>Summary:</strong> {ticket.summary}
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                ))
                            }
                        </tbody>
                    </table>
                </div>
                {tickets.filter(t => t.rca && t.rca.trim()).length === 0 && (
                    <div className="text-center py-8 text-slate-500">
                        <div className="text-4xl mb-2">📋</div>
                        <p>No RCA analysis available</p>
                        <p className="text-sm">Generate RCA analysis for tickets to see detailed breakdown</p>
                    </div>
                )}
            </div>
        ) : (
            <div className="text-center py-12 text-slate-500">
                <div className="text-4xl mb-4">🔍</div>
                <p className="text-lg font-medium">No RCA Data Available</p>
                <p className="text-sm mt-2">Analyze tickets to generate Root Cause Analysis</p>
            </div>
        )}
    </div>
);
