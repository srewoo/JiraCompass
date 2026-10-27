import React, { useEffect, useState } from 'react';
import { Brain, Flag, RefreshCw } from 'lucide-react';
import { calculateEpicProgress } from '../jiraApi';
import { toPlainText } from '../adf.js';

// Epic Dashboard Component
export const EpicDashboard = ({ epic, childTickets, isLoading, onRefresh, onAnalyzeChildren }) => {
    const [epicProgress, setEpicProgress] = useState(null);
    const [showChildDetails, setShowChildDetails] = useState(false);
    const [childTicketsPage, setChildTicketsPage] = useState(0);
    const [childTicketsPerPage, setChildTicketsPerPage] = useState(10);
    
    useEffect(() => {
        if (childTickets) {
            const progress = calculateEpicProgress(childTickets);
            setEpicProgress(progress);
        }
    }, [childTickets]);
    
    if (!epic) return null;
    
    const getStatusColor = (status) => {
        const statusLower = status?.toLowerCase() || '';
        if (statusLower.includes('done') || statusLower.includes('complete') || statusLower.includes('closed')) return 'text-green-600 bg-green-100';
        if (statusLower.includes('progress') || statusLower.includes('development') || statusLower.includes('review')) return 'text-blue-600 bg-blue-100';
        if (statusLower.includes('todo') || statusLower.includes('open') || statusLower.includes('new')) return 'text-gray-600 bg-gray-100';
        return 'text-orange-600 bg-orange-100';
    };
    
    const getPriorityColor = (priority) => {
        const priorityLower = priority?.toLowerCase() || '';
        if (priorityLower.includes('highest') || priorityLower.includes('critical')) return 'text-red-600 bg-red-100';
        if (priorityLower.includes('high')) return 'text-orange-600 bg-orange-100';
        if (priorityLower.includes('medium')) return 'text-yellow-600 bg-yellow-100';
        if (priorityLower.includes('low')) return 'text-green-600 bg-green-100';
        return 'text-gray-600 bg-gray-100';
    };
    
    return (
        <div className="bg-white rounded-lg shadow-lg p-6 mb-6">
            {/* Epic Header */}
            <div className="flex items-start justify-between mb-6">
                <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                        <div className="flex items-center gap-2">
                            <Flag className="text-purple-600" size={20} />
                            <span className="text-sm font-medium text-purple-600 bg-purple-100 px-2 py-1 rounded">EPIC</span>
                        </div>
                        <h2 className="text-xl font-bold text-gray-900">{epic.key}</h2>
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(epic.fields?.status?.name)}`}>
                            {epic.fields?.status?.name || 'Unknown'}
                        </span>
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${getPriorityColor(epic.fields?.priority?.name)}`}>
                            {epic.fields?.priority?.name || 'No Priority'}
                        </span>
                    </div>
                    <h3 className="text-lg font-semibold text-gray-800 mb-2">{epic.fields?.summary}</h3>
                    {epic.fields?.description && (
                        <p className="text-gray-600 text-sm leading-relaxed">
                            {toPlainText(epic.fields.description, 200) || 'No description available'}
                        </p>
                    )}
                </div>
                <div className="flex gap-2">
                    <button
                        onClick={onRefresh}
                        disabled={isLoading}
                        className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                        title="Refresh Epic Data"
                    >
                        <RefreshCw className={isLoading ? 'animate-spin' : ''} size={16} />
                    </button>
                </div>
            </div>
            
            {/* Epic Metadata */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div className="bg-gray-50 p-3 rounded-lg">
                    <div className="text-xs text-gray-500 uppercase tracking-wide">Assignee</div>
                    <div className="text-sm font-medium text-gray-900 mt-1">
                        {epic.fields?.assignee?.displayName || 'Unassigned'}
                    </div>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg">
                    <div className="text-xs text-gray-500 uppercase tracking-wide">Created</div>
                    <div className="text-sm font-medium text-gray-900 mt-1">
                        {epic.fields?.created ? new Date(epic.fields.created).toLocaleDateString() : 'Unknown'}
                    </div>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg">
                    <div className="text-xs text-gray-500 uppercase tracking-wide">Project</div>
                    <div className="text-sm font-medium text-gray-900 mt-1">
                        {epic.fields?.project?.name || 'Unknown'}
                    </div>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg">
                    <div className="text-xs text-gray-500 uppercase tracking-wide">Labels</div>
                    <div className="text-sm font-medium text-gray-900 mt-1">
                        {epic.fields?.labels?.length > 0 ? epic.fields.labels.slice(0, 2).join(', ') : 'None'}
                    </div>
                </div>
            </div>
            
            {/* Progress Section */}
            {epicProgress && (
                <div className="mb-6">
                    <h4 className="text-lg font-semibold text-gray-800 mb-4">Epic Progress</h4>
                    
                    {/* Progress Stats */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                        <div className="bg-blue-50 p-4 rounded-lg text-center">
                            <div className="text-2xl font-bold text-blue-600">{epicProgress.totalStories}</div>
                            <div className="text-sm text-blue-600">Total Stories</div>
                        </div>
                        <div className="bg-green-50 p-4 rounded-lg text-center">
                            <div className="text-2xl font-bold text-green-600">{epicProgress.completedStories}</div>
                            <div className="text-sm text-green-600">Completed</div>
                        </div>
                        <div className="bg-orange-50 p-4 rounded-lg text-center">
                            <div className="text-2xl font-bold text-orange-600">{epicProgress.inProgressStories}</div>
                            <div className="text-sm text-orange-600">In Progress</div>
                        </div>
                        <div className="bg-gray-50 p-4 rounded-lg text-center">
                            <div className="text-2xl font-bold text-gray-600">{epicProgress.todoStories}</div>
                            <div className="text-sm text-gray-600">To Do</div>
                        </div>
                    </div>
                    
                    {/* Progress Bars */}
                    <div className="space-y-4">
                        <div>
                            <div className="flex justify-between items-center mb-2">
                                <span className="text-sm font-medium text-gray-700">Story Completion</span>
                                <span className="text-sm text-gray-600">{epicProgress.progressPercentage}%</span>
                            </div>
                            <div className="w-full bg-gray-200 rounded-full h-3">
                                <div 
                                    className="bg-green-500 h-3 rounded-full transition-all duration-500"
                                    style={{ width: `${epicProgress.progressPercentage}%` }}
                                />
                            </div>
                        </div>
                        
                        {epicProgress.totalStoryPoints > 0 && (
                            <div>
                                <div className="flex justify-between items-center mb-2">
                                    <span className="text-sm font-medium text-gray-700">
                                        Story Points ({epicProgress.completedStoryPoints}/{epicProgress.totalStoryPoints})
                                    </span>
                                    <span className="text-sm text-gray-600">{epicProgress.storyPointsProgress}%</span>
                                </div>
                                <div className="w-full bg-gray-200 rounded-full h-3">
                                    <div 
                                        className="bg-blue-500 h-3 rounded-full transition-all duration-500"
                                        style={{ width: `${epicProgress.storyPointsProgress}%` }}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
            
            {/* Child Stories Section */}
            {childTickets && childTickets.length > 0 && (
                <div className="mb-6">
                    <div className="flex items-center justify-between mb-4">
                        <h4 className="text-lg font-semibold text-gray-800">Child Stories ({childTickets.length})</h4>
                        <div className="flex gap-2">
                            <button
                                onClick={() => setShowChildDetails(!showChildDetails)}
                                className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
                            >
                                {showChildDetails ? 'Hide Details' : 'Show Details'}
                            </button>
                            <button
                                onClick={() => onAnalyzeChildren(childTickets)}
                                className="px-3 py-1 text-sm bg-blue-100 hover:bg-blue-200 text-blue-700 rounded-lg transition-colors"
                            >
                                <Brain size={14} className="inline mr-1" />
                                Analyze Children
                            </button>
                        </div>
                    </div>
                    
                    {showChildDetails && (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-gray-50">
                                    <tr>
                                        <th className="px-3 py-2 text-left font-medium text-gray-700">Key</th>
                                        <th className="px-3 py-2 text-left font-medium text-gray-700">Summary</th>
                                        <th className="px-3 py-2 text-left font-medium text-gray-700">Status</th>
                                        <th className="px-3 py-2 text-left font-medium text-gray-700">Assignee</th>
                                        <th className="px-3 py-2 text-left font-medium text-gray-700">Story Points</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-200">
                                    {childTickets
                                        .slice(childTicketsPage * childTicketsPerPage, (childTicketsPage + 1) * childTicketsPerPage)
                                        .map((child) => (
                                            <tr key={child.key} className="hover:bg-gray-50">
                                                <td className="px-3 py-2 font-medium text-blue-600">{child.key}</td>
                                                <td className="px-3 py-2 text-gray-900 max-w-xs truncate">
                                                    {child.fields?.summary || 'No summary'}
                                                </td>
                                                <td className="px-3 py-2">
                                                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(child.fields?.status?.name)}`}>
                                                        {child.fields?.status?.name || 'Unknown'}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2 text-gray-600">
                                                    {child.fields?.assignee?.displayName || 'Unassigned'}
                                                </td>
                                                <td className="px-3 py-2 text-gray-600">
                                                    {child.fields?.storyPoints ?? '-'}
                                                </td>
                                            </tr>
                                        ))}
                                </tbody>
                            </table>
                            
                            {/* Pagination Controls */}
                            {childTickets.length > childTicketsPerPage && (
                                <div className="flex items-center justify-between py-3 px-4 bg-gray-50 border-t">
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm text-gray-700">
                                            Showing {childTicketsPage * childTicketsPerPage + 1} to {Math.min((childTicketsPage + 1) * childTicketsPerPage, childTickets.length)} of {childTickets.length} child stories
                                        </span>
                                    </div>
                                    
                                    <div className="flex items-center gap-2">
                                        <select
                                            value={childTicketsPerPage}
                                            onChange={(e) => {
                                                setChildTicketsPerPage(Number(e.target.value));
                                                setChildTicketsPage(0); // Reset to first page when changing page size
                                            }}
                                            className="text-sm border border-gray-300 rounded px-2 py-1"
                                        >
                                            <option value={10}>10 per page</option>
                                            <option value={25}>25 per page</option>
                                            <option value={50}>50 per page</option>
                                            <option value={100}>100 per page</option>
                                        </select>
                                        
                                        <div className="flex gap-1">
                                            <button
                                                onClick={() => setChildTicketsPage(0)}
                                                disabled={childTicketsPage === 0}
                                                className="px-2 py-1 text-sm border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                                                title="First page"
                                            >
                                                ⟪
                                            </button>
                                            <button
                                                onClick={() => setChildTicketsPage(childTicketsPage - 1)}
                                                disabled={childTicketsPage === 0}
                                                className="px-2 py-1 text-sm border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                                                title="Previous page"
                                            >
                                                ‹
                                            </button>
                                            <span className="px-3 py-1 text-sm bg-blue-100 text-blue-700 border border-blue-300 rounded">
                                                {childTicketsPage + 1} of {Math.ceil(childTickets.length / childTicketsPerPage)}
                                            </span>
                                            <button
                                                onClick={() => setChildTicketsPage(childTicketsPage + 1)}
                                                disabled={(childTicketsPage + 1) * childTicketsPerPage >= childTickets.length}
                                                className="px-2 py-1 text-sm border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                                                title="Next page"
                                            >
                                                ›
                                            </button>
                                            <button
                                                onClick={() => setChildTicketsPage(Math.ceil(childTickets.length / childTicketsPerPage) - 1)}
                                                disabled={(childTicketsPage + 1) * childTicketsPerPage >= childTickets.length}
                                                className="px-2 py-1 text-sm border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                                                title="Last page"
                                            >
                                                ⟫
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                            
                            {/* Show All / Back to Pagination Links */}
                            {childTickets.length > 10 && (
                                <div className="text-center py-2">
                                    {childTicketsPerPage < childTickets.length ? (
                                        <button
                                            onClick={() => {
                                                setChildTicketsPerPage(childTickets.length);
                                                setChildTicketsPage(0);
                                            }}
                                            className="text-sm text-blue-600 hover:text-blue-800 hover:underline font-medium"
                                        >
                                            Show all {childTickets.length} child stories
                                        </button>
                                    ) : (
                                        <button
                                            onClick={() => {
                                                setChildTicketsPerPage(10);
                                                setChildTicketsPage(0);
                                            }}
                                            className="text-sm text-blue-600 hover:text-blue-800 hover:underline font-medium"
                                        >
                                            Show paginated view (10 per page)
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
            
            {/* No Child Stories */}
            {childTickets && childTickets.length === 0 && (
                <div className="text-center py-8 text-gray-500">
                    <Flag size={48} className="mx-auto mb-4 text-gray-300" />
                    <p className="text-lg font-medium">No child stories found</p>
                    <p className="text-sm">This Epic doesn't have any linked stories or tasks yet.</p>
                </div>
            )}
        </div>
    );
};
