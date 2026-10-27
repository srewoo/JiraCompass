import React from 'react';

// Bug counts and ranking per project key.
export const ProjectBugDistribution = ({ tickets }) => (
    <div className="bg-white p-6 rounded-xl shadow-md">
        <h3 className="font-semibold mb-4 flex items-center gap-2">
            <div className="w-3 h-3 bg-gradient-to-r from-rose-400 to-red-500 rounded-full"></div>
            Project-wise Bug Distribution
        </h3>
        {(() => {
            // Extract project from ticket ID (e.g., "CTT-123" -> "CTT")
            const projectBugCounts = tickets.reduce((acc, ticket) => {
                const projectKey = ticket.id ? ticket.id.split('-')[0] : 'Unknown';
                const issueType = (ticket.type || ticket.issuetype || '').toLowerCase();
                const isBug = issueType.includes('bug') || 
                             issueType.includes('defect') || 
                             issueType.includes('error') ||
                             (ticket.summary && ticket.summary.toLowerCase().includes('bug')) ||
                             (ticket.summary && ticket.summary.toLowerCase().includes('error')) ||
                             (ticket.summary && ticket.summary.toLowerCase().includes('issue'));

                if (!acc[projectKey]) {
                    acc[projectKey] = { 
                        total: 0, 
                        bugs: 0, 
                        help: 0, 
                        audit: 0,
                        other: 0
                    };
                }

                acc[projectKey].total++;

                if (isBug) {
                    acc[projectKey].bugs++;
                } else if (issueType.includes('help') || (ticket.summary && ticket.summary.toLowerCase().includes('help'))) {
                    acc[projectKey].help++;
                } else if (issueType.includes('audit') || (ticket.summary && ticket.summary.toLowerCase().includes('audit'))) {
                    acc[projectKey].audit++;
                } else {
                    acc[projectKey].other++;
                }

                return acc;
            }, {});

            const projectData = Object.entries(projectBugCounts)
                .map(([project, counts]) => ({ project, ...counts }))
                .sort((a, b) => b.bugs - a.bugs); // Sort by bug count descending

            const totalBugs = projectData.reduce((sum, p) => sum + p.bugs, 0);
            const totalTickets = tickets.length;

            return (
                <div className="space-y-6">
                    {/* Summary Stats */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="bg-red-50 p-4 rounded-lg border border-red-200">
                            <div className="text-2xl font-bold text-red-600">{totalBugs}</div>
                            <div className="text-sm text-red-500">Total Bugs</div>
                            <div className="text-xs text-red-400">
                                {totalTickets > 0 ? ((totalBugs / totalTickets) * 100).toFixed(1) : 0}% of all tickets
                            </div>
                        </div>
                        <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
                            <div className="text-2xl font-bold text-blue-600">{projectData.length}</div>
                            <div className="text-sm text-blue-500">Projects</div>
                            <div className="text-xs text-blue-400">With tickets</div>
                        </div>
                        <div className="bg-yellow-50 p-4 rounded-lg border border-yellow-200">
                            <div className="text-2xl font-bold text-yellow-600">
                                {projectData.length > 0 ? Math.round(totalBugs / projectData.length) : 0}
                            </div>
                            <div className="text-sm text-yellow-500">Avg Bugs/Project</div>
                            <div className="text-xs text-yellow-400">Across all projects</div>
                        </div>
                        <div className="bg-purple-50 p-4 rounded-lg border border-purple-200">
                            <div className="text-2xl font-bold text-purple-600">
                                {projectData.length > 0 ? projectData[0].project : 'N/A'}
                            </div>
                            <div className="text-sm text-purple-500">Most Bugs</div>
                            <div className="text-xs text-purple-400">
                                {projectData.length > 0 ? `${projectData[0].bugs} bugs` : 'No data'}
                            </div>
                        </div>
                    </div>

                    {/* Project Distribution Table */}
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-slate-100 border-b border-slate-200">
                                <tr>
                                    <th className="text-left py-3 px-4 font-semibold text-slate-700">Project</th>
                                    <th className="text-center py-3 px-4 font-semibold text-red-700">Bugs</th>
                                    <th className="text-center py-3 px-4 font-semibold text-blue-700">Help</th>
                                    <th className="text-center py-3 px-4 font-semibold text-green-700">Audit</th>
                                    <th className="text-center py-3 px-4 font-semibold text-slate-700">Other</th>
                                    <th className="text-center py-3 px-4 font-semibold text-slate-700">Total</th>
                                    <th className="text-center py-3 px-4 font-semibold text-slate-700">Bug %</th>
                                    <th className="text-left py-3 px-4 font-semibold text-slate-700">Distribution</th>
                                </tr>
                            </thead>
                            <tbody>
                                {projectData.map((project, index) => {
                                    const bugPercentage = project.total > 0 ? ((project.bugs / project.total) * 100).toFixed(1) : 0;
                                    const maxBugs = Math.max(...projectData.map(p => p.bugs));
                                    const relativeWidth = maxBugs > 0 ? (project.bugs / maxBugs) * 100 : 0;

                                    return (
                                        <tr key={project.project} className={`${index % 2 === 0 ? 'bg-white' : 'bg-slate-25'} hover:bg-slate-50 transition-colors`}>
                                            <td className="py-3 px-4 font-medium text-slate-800">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-6 h-6 bg-gradient-to-r from-slate-400 to-slate-600 rounded flex items-center justify-center text-white text-xs font-bold">
                                                        {project.project.charAt(0)}
                                                    </div>
                                                    {project.project}
                                                </div>
                                            </td>
                                            <td className="py-3 px-4 text-center">
                                                <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${
                                                    project.bugs > 0 ? 'bg-red-100 text-red-800' : 'text-slate-400'
                                                }`}>
                                                    {project.bugs}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-center">
                                                <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${
                                                    project.help > 0 ? 'bg-blue-100 text-blue-800' : 'text-slate-400'
                                                }`}>
                                                    {project.help}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-center">
                                                <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${
                                                    project.audit > 0 ? 'bg-green-100 text-green-800' : 'text-slate-400'
                                                }`}>
                                                    {project.audit}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-center">
                                                <span className={`inline-block px-2 py-1 rounded text-xs font-medium ${
                                                    project.other > 0 ? 'bg-slate-100 text-slate-800' : 'text-slate-400'
                                                }`}>
                                                    {project.other}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-center font-medium text-slate-700">
                                                {project.total}
                                            </td>
                                            <td className="py-3 px-4 text-center">
                                                <span className={`text-xs font-medium ${
                                                    parseFloat(bugPercentage) > 50 ? 'text-red-600' :
                                                    parseFloat(bugPercentage) > 25 ? 'text-yellow-600' :
                                                    'text-green-600'
                                                }`}>
                                                    {bugPercentage}%
                                                </span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <div className="flex items-center gap-2">
                                                    <div className="flex-1 bg-slate-100 rounded-full h-2 min-w-[100px]">
                                                        <div 
                                                            className="bg-gradient-to-r from-red-400 to-red-600 h-2 rounded-full transition-all duration-500"
                                                            style={{ width: `${relativeWidth}%` }}
                                                        ></div>
                                                    </div>
                                                    <span className="text-xs text-slate-500 min-w-[30px]">
                                                        {project.bugs}
                                                    </span>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                                {projectData.length === 0 && (
                                    <tr>
                                        <td colSpan="8" className="py-8 text-center text-slate-500">
                                            <div className="text-2xl mb-2">📊</div>
                                            <p>No project data available</p>
                                            <p className="text-sm">Analyze tickets to see project distribution</p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Project Bug Ranking */}
                    {projectData.length > 0 && (
                        <div className="mt-6 p-4 bg-gradient-to-r from-red-50 to-rose-50 rounded-lg border border-red-200">
                            <h4 className="font-semibold text-red-800 mb-3 flex items-center gap-2">
                                <div className="w-2 h-2 bg-red-500 rounded-full"></div>
                                Bug Hotspots
                            </h4>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                {projectData.slice(0, 3).map((project, index) => {
                                    const rank = index + 1;
                                    const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : '🥉';
                                    const bgColor = rank === 1 ? 'bg-red-100' : rank === 2 ? 'bg-orange-100' : 'bg-yellow-100';
                                    const textColor = rank === 1 ? 'text-red-800' : rank === 2 ? 'text-orange-800' : 'text-yellow-800';

                                    return (
                                        <div key={project.project} className={`${bgColor} p-3 rounded-lg`}>
                                            <div className="flex items-center gap-2 mb-1">
                                                <span className="text-lg">{medal}</span>
                                                <span className={`font-bold ${textColor}`}>#{rank}</span>
                                                <span className="font-medium text-slate-700">{project.project}</span>
                                            </div>
                                            <div className="text-sm text-slate-600">
                                                <span className="font-medium">{project.bugs} bugs</span> out of {project.total} tickets
                                                <span className={`ml-2 ${textColor}`}>
                                                    ({((project.bugs / project.total) * 100).toFixed(1)}%)
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            );
        })()}
    </div>
);
