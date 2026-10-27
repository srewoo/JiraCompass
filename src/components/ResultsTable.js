import React, { useState } from 'react';
import Papa from 'papaparse';
import { ChevronDown, Loader } from 'lucide-react';
import { HelpTooltip } from './HelpTooltip';
import { ErrorDisplay } from './ErrorDisplay';
import { ERROR_TYPES, JiraError } from '../jiraApi';

// Results Table Component
export const ResultsTable = ({ tickets, setTickets, requestSort, getClassNamesFor, isLoading, setIsLoading, apiKey, selectedTicketIds, onSelectTicket, onSelectAllTickets, analysisError, setAnalysisError }) => {
    const [showModal, setShowModal] = useState(false);

    const download = (content, type, filename) => {
        const url = URL.createObjectURL(new Blob([content], { type }));
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    // The BOM makes Excel read the file as UTF-8, so non-ASCII names and summaries survive.
    const handleExportCSV = () => download('﻿' + Papa.unparse(tickets), 'text/csv;charset=utf-8;', 'jira_analysis.csv');
    const handleExportJSON = () => download(JSON.stringify(tickets, null, 2), 'application/json', 'jira_analysis.json');

    const priorityColor = (priority) => {
        switch(priority) {
            case 'Highest': return 'bg-red-500/20 text-red-500 border border-red-500/30';
            case 'High': return 'bg-orange-500/20 text-orange-500 border border-orange-500/30';
            case 'Medium': return 'bg-yellow-500/20 text-yellow-500 border border-yellow-500/30';
            case 'Low': return 'bg-green-500/20 text-green-500 border border-green-500/30';
            default: return 'bg-slate-500/20 text-slate-500';
        }
    };
    
    return (
    <div className="bg-white rounded-xl shadow-md overflow-hidden">
        <div className="p-4 flex justify-between items-center flex-wrap gap-4">
            <h2 className="text-lg font-semibold">Analysis Results</h2>
            <div className="flex items-center space-x-2">
                <HelpTooltip content="Export as CSV (opens in Excel and Google Sheets)">
                    <button onClick={handleExportCSV} className="bg-slate-200 px-2 py-1 rounded text-xs font-semibold hover:bg-slate-300">CSV</button>
                </HelpTooltip>
                <HelpTooltip content="Export data as JSON file">
                    <button onClick={handleExportJSON} className="bg-slate-200 px-2 py-1 rounded text-xs font-semibold hover:bg-slate-300">JSON</button>
                </HelpTooltip>
                <HelpTooltip content="Open results in a larger modal window">
                    <button onClick={() => setShowModal(true)} className="bg-slate-200 px-2 py-1 rounded text-xs font-semibold hover:bg-slate-300">Expand</button>
                </HelpTooltip>
            </div>
        </div>
        <div className="overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[1200px]">
                <thead className="bg-slate-100 border-b border-slate-200">
                    <tr>
                        <th scope="col" className="px-3 py-3 font-medium cursor-pointer w-24" onClick={() => requestSort('ticket')}>
                            Ticket ID 
                            <ChevronDown size={14} className={`inline-block ml-1 transition-transform ${getClassNamesFor('ticket') === 'ascending' ? 'rotate-180' : ''} ${getClassNamesFor('ticket') ? 'opacity-100' : 'opacity-30'}`} />
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium cursor-pointer w-80" onClick={() => requestSort('summary')}>
                            Summary 
                            <ChevronDown size={14} className={`inline-block ml-1 transition-transform ${getClassNamesFor('summary') === 'ascending' ? 'rotate-180' : ''} ${getClassNamesFor('summary') ? 'opacity-100' : 'opacity-30'}`} />
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium cursor-pointer w-64" onClick={() => requestSort('rca')}>
                            RCA (AI) 
                            <ChevronDown size={14} className={`inline-block ml-1 transition-transform ${getClassNamesFor('rca') === 'ascending' ? 'rotate-180' : ''} ${getClassNamesFor('rca') ? 'opacity-100' : 'opacity-30'}`} />
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium cursor-pointer w-40" onClick={() => requestSort('impact')}>
                            Impact Area (AI) 
                            <ChevronDown size={14} className={`inline-block ml-1 transition-transform ${getClassNamesFor('impact') === 'ascending' ? 'rotate-180' : ''} ${getClassNamesFor('impact') ? 'opacity-100' : 'opacity-30'}`} />
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium cursor-pointer w-24" onClick={() => requestSort('status')}>
                            Status 
                            <ChevronDown size={14} className={`inline-block ml-1 transition-transform ${getClassNamesFor('status') === 'ascending' ? 'rotate-180' : ''} ${getClassNamesFor('status') ? 'opacity-100' : 'opacity-30'}`} />
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium cursor-pointer w-24" onClick={() => requestSort('priority')}>
                            Priority 
                            <ChevronDown size={14} className={`inline-block ml-1 transition-transform ${getClassNamesFor('priority') === 'ascending' ? 'rotate-180' : ''} ${getClassNamesFor('priority') ? 'opacity-100' : 'opacity-30'}`} />
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium cursor-pointer w-32" onClick={() => requestSort('created')}>
                            Created Date 
                            <ChevronDown size={14} className={`inline-block ml-1 transition-transform ${getClassNamesFor('created') === 'ascending' ? 'rotate-180' : ''} ${getClassNamesFor('created') ? 'opacity-100' : 'opacity-30'}`} />
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium cursor-pointer w-32" onClick={() => requestSort('assignee')}>
                            Assignee 
                            <ChevronDown size={14} className={`inline-block ml-1 transition-transform ${getClassNamesFor('assignee') === 'ascending' ? 'rotate-180' : ''} ${getClassNamesFor('assignee') ? 'opacity-100' : 'opacity-30'}`} />
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {isLoading.filter || isLoading.ticket ? (
                        <tr>
                            <td colSpan="8" className="px-4 py-8 text-center">
                                <div className="flex flex-col items-center justify-center">
                                    <Loader size={32} className="animate-spin text-sky-500 mb-4" />
                                    <p className="text-slate-500">Fetching and analyzing tickets...</p>
                                </div>
                            </td>
                        </tr>
                    ) : tickets.length === 0 ? (
                        <tr>
                            <td colSpan="8" className="px-4 py-8 text-center">
                                <p className="text-slate-500">No tickets to display. Enter a JQL query or ticket ID and click Analyze.</p>
                                {analysisError && (
                                    <div className="mt-2">
                                        <ErrorDisplay 
                                            error={analysisError instanceof JiraError ? analysisError : new JiraError(analysisError, ERROR_TYPES.UNKNOWN)} 
                                            onRetry={() => setAnalysisError('')} 
                                        />
                                    </div>
                                )}
                            </td>
                        </tr>
                    ) : (
                        tickets.map((ticket) => (
                            <tr key={ticket.id} className="border-b border-slate-200 hover:bg-slate-50">
                                <td className="px-3 py-3 font-mono text-sky-500 w-24">{ticket.id}</td>
                                <td className="px-3 py-3 w-80" title={ticket.summary}>
                                    <div className="truncate">{ticket.summary}</div>
                                </td>
                                <td className="px-3 py-3 w-64">
                                    <div className="truncate" title={ticket.rca}>{ticket.rca}</div>
                                </td>
                                <td className="px-3 py-3 w-40">
                                    <div className="truncate" title={ticket.impact}>{ticket.impact}</div>
                                </td>
                                <td className="px-3 py-3 w-24">{ticket.status}</td>
                                <td className="px-3 py-3 w-24">
                                    <span className={`px-2 py-1 text-xs font-semibold rounded-full ${priorityColor(ticket.priority)}`}>
                                        {ticket.priority}
                                    </span>
                                </td>
                                <td className="px-3 py-3 w-32">{ticket.created ? new Date(ticket.created).toLocaleDateString() : ''}</td>
                                <td className="px-3 py-3 w-32">
                                    <div className="truncate" title={ticket.assignee}>{ticket.assignee}</div>
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
            </table>
        </div>
        {showModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
                <div className="bg-white p-6 rounded-xl shadow-xl max-w-7xl w-full relative">
                    <button onClick={() => setShowModal(false)} className="absolute top-2 right-2 bg-slate-200 px-2 py-1 rounded text-xs font-semibold hover:bg-slate-300">
                        Close
                    </button>
                    <div className="overflow-x-auto max-h-[70vh]">
                        <table className="w-full text-sm text-left min-w-[1200px]">
                            <thead className="bg-slate-100 border-b border-slate-200">
                                <tr>
                                    <th scope="col" className="px-3 py-3 font-medium w-24">Ticket ID</th>
                                    <th scope="col" className="px-3 py-3 font-medium w-80">Summary</th>
                                    <th scope="col" className="px-3 py-3 font-medium w-64">RCA (AI)</th>
                                    <th scope="col" className="px-3 py-3 font-medium w-40">Impact Area (AI)</th>
                                    <th scope="col" className="px-3 py-3 font-medium w-24">Status</th>
                                    <th scope="col" className="px-3 py-3 font-medium w-24">Priority</th>
                                    <th scope="col" className="px-3 py-3 font-medium w-32">Created Date</th>
                                    <th scope="col" className="px-3 py-3 font-medium w-32">Assignee</th>
                                </tr>
                            </thead>
                            <tbody>
                                {isLoading.filter || isLoading.ticket ? (
                                    <tr>
                                        <td colSpan="8" className="px-4 py-8 text-center">
                                            <div className="flex flex-col items-center justify-center">
                                                <Loader size={32} className="animate-spin text-sky-500 mb-4" />
                                                <p className="text-slate-500">Fetching and analyzing tickets...</p>
                                            </div>
                                        </td>
                                    </tr>
                                                ) : tickets.length === 0 ? (
                    <tr>
                        <td colSpan="8" className="px-4 py-8 text-center">
                            <p className="text-slate-500">No tickets to display.</p>
                                            {analysisError && (
                                                <div className="mt-2">
                                                    <ErrorDisplay 
                                                        error={analysisError instanceof JiraError ? analysisError : new JiraError(analysisError, ERROR_TYPES.UNKNOWN)} 
                                                        onRetry={() => setAnalysisError('')} 
                                                    />
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                ) : (
                                    tickets.map((ticket) => (
                                        <tr key={ticket.id} className="border-b border-slate-200 hover:bg-slate-50">
                                            <td className="px-3 py-3 font-mono text-sky-500 w-24">{ticket.id}</td>
                                            <td className="px-3 py-3 w-80" title={ticket.summary}>
                                                <div className="truncate">{ticket.summary}</div>
                                            </td>
                                            <td className="px-3 py-3 w-64">
                                                <div className="truncate" title={ticket.rca}>{ticket.rca}</div>
                                            </td>
                                            <td className="px-3 py-3 w-40">
                                                <div className="truncate" title={ticket.impact}>{ticket.impact}</div>
                                            </td>
                                            <td className="px-3 py-3 w-24">{ticket.status}</td>
                                            <td className="px-3 py-3 w-24">
                                                <span className={`px-2 py-1 text-xs font-semibold rounded-full ${priorityColor(ticket.priority)}`}>{ticket.priority}</span>
                                            </td>
                                            <td className="px-3 py-3 w-32">{ticket.created ? new Date(ticket.created).toLocaleDateString() : ''}</td>
                                            <td className="px-3 py-3 w-32">
                                                <div className="truncate" title={ticket.assignee}>{ticket.assignee}</div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        )}
    </div>
)};
