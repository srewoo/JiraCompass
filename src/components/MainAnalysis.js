import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Info, Loader, Search, X, Zap } from 'lucide-react';
import { readSettings } from '../settingsStore';
import { log, simpleCache, storageRateLimiter } from '../utils';
import { callLLM } from '../llmService';
import { generateJql } from '../analysis/jql.js';
import { toResultRow } from '../analysis/ticketAnalysis.js';
import { JiraError, fetchJiraTicket, fetchJiraTickets, validateJql } from '../jiraApi';
import { commentsToText, toPlainText } from '../adf.js';
import { LoadingOverlay } from './LoadingOverlay';
import { HelpTooltip } from './HelpTooltip';
import { ErrorDisplay } from './ErrorDisplay';

// Main Analysis Input Component
export const MainAnalysis = ({ setGeneratedJql, generatedJql, isLoading, setIsLoading, apiKey, setTickets, analysisError, setAnalysisError, batchAnalyzeTickets, progressCallbacks, onEpicAnalysis, analysisProgress, progressDetails, refreshInterval }) => {
    const [query, setQuery] = useState('');
    const [jiraFilter, setJiraFilter] = useState('');
    const [jiraTicket, setJiraTicket] = useState('');
    const [jiraEpic, setJiraEpic] = useState('');
    const [bookmarks, setBookmarks] = useState([]);
    const [bookmarkLabel, setBookmarkLabel] = useState('');
    const [showBookmarks, setShowBookmarks] = useState(false);



    // ProgressBar component
    const ProgressBar = ({ progress }) => (
        <div className="w-full bg-gray-200 rounded-full h-2.5">
            <div 
                className="bg-blue-600 h-2.5 rounded-full transition-all duration-300"
                style={{ width: `${progress}%` }}
            />
        </div>
    );

    // Load bookmarks from Chrome storage
    useEffect(() => {
        readSettings(['queryBookmarks'], (result) => {
            if ('queryBookmarks' in result) setBookmarks(result.queryBookmarks || []);
        });
    }, []);
    
    // Listen for storage changes to reload bookmarks when imported
    useEffect(() => {
        const handleStorageChange = (changes, namespace) => {
            if (namespace === 'sync' && changes.queryBookmarks) {
                console.log('🔄 QueryBookmarks changed, reloading...', changes.queryBookmarks.newValue);
                setBookmarks(changes.queryBookmarks.newValue || []);
            }
        };
        
        chrome.storage.onChanged.addListener(handleStorageChange);
        return () => chrome.storage.onChanged.removeListener(handleStorageChange);
    }, []);

    // Auto-refresh: re-run analysis at the configured interval
    const handleAnalyzeRef = useRef(null);
    useEffect(() => {
        if (!refreshInterval || refreshInterval <= 0) return;
        const intervalMs = refreshInterval * 60 * 1000;
        const timer = setInterval(() => {
            if (handleAnalyzeRef.current && !isLoading.jql && !isLoading.ticket) {
                handleAnalyzeRef.current();
            }
        }, intervalMs);
        return () => clearInterval(timer);
    }, [refreshInterval, isLoading.jql, isLoading.ticket]);

    // Save bookmarks to Chrome storage
    const persistBookmarks = (newBookmarks) => {
        setBookmarks(newBookmarks);
        storageRateLimiter.safeWrite({ queryBookmarks: newBookmarks }, { debounceKey: 'queryBookmarks' })
            .catch(error => {
                console.error('Failed to save query bookmarks:', error);
                // Note: This is in MainAnalysis component, so we can't access setStorageQuotaError directly
                // The error will be logged and user can see it in console
            });
    };

    // Save current query as bookmark
    const handleSaveBookmark = () => {
        if (!query && !jiraFilter && !jiraTicket && !jiraEpic) return;
        const type = query ? 'NL' : jiraFilter ? 'Filter' : jiraTicket ? 'Ticket' : 'Epic';
        const value = query || jiraFilter || jiraTicket || jiraEpic;
        const label = bookmarkLabel || value.slice(0, 32);
        
        // Enhanced bookmark structure to include both NL query and generated JQL
        const bookmark = {
            label,
            value,
            type,
            ts: Date.now()
        };
        
        // If it's a natural language query, also save the generated JQL
        if (type === 'NL' && generatedJql) {
            bookmark.generatedJql = generatedJql;
        }
        
        const newBookmarks = [
            ...bookmarks,
            bookmark,
        ];
        persistBookmarks(newBookmarks);
        setBookmarkLabel('');
    };

    // Select a bookmark
    const handleSelectBookmark = (bm) => {
        if (bm.type === 'NL') {
            setQuery(bm.value);
            // If we have a saved generated JQL, populate it to avoid LLM call
            if (bm.generatedJql) {
                setGeneratedJql(bm.generatedJql);
                setJiraFilter(bm.generatedJql); // Also populate the filter field
            }
        }
        if (bm.type === 'Filter') setJiraFilter(bm.value);
        if (bm.type === 'Ticket') setJiraTicket(bm.value);
        if (bm.type === 'Epic') setJiraEpic(bm.value);
        setShowBookmarks(false);
    };

    // Delete a bookmark
    const handleDeleteBookmark = (idx) => {
        const newBookmarks = bookmarks.filter((_, i) => i !== idx);
        persistBookmarks(newBookmarks);
    };

    const handleGenerateJql = async () => {
        if (!query) return;
        setIsLoading(prev => ({...prev, jql: true}));
        setGeneratedJql('');
        readSettings([
            'llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'jiraUrl', 'jiraEmail', 'jiraToken'
        ], async (result) => {
            const llm = {
                provider: result.llmProvider || 'Gemini',
                model: result.llmModel,
                apiKey: result.apiKey,
                openAIApiKey: result.openAIApiKey,
                claudeApiKey: result.claudeApiKey,
            };
            const creds = { jiraUrl: result.jiraUrl, email: result.jiraEmail, token: result.jiraToken };
            const check = (jql) => (creds.jiraUrl && creds.email && creds.token
                ? validateJql(creds, jql).catch(() => []) // validation is best-effort; the search reports real errors
                : Promise.resolve([]));
            try {
                const { jql, errors } = await generateJql(query, { ask: (prompt) => callLLM(prompt, llm), check });
                setGeneratedJql(jql);
                setJiraFilter(jql);
                setAnalysisError(errors.length ? `Jira says this JQL needs fixing before it will run: ${errors.join('; ')}` : '');
            } catch (err) {
                log.error('JQL generation failed:', err);
                setAnalysisError(`Could not generate JQL: ${err.message || 'check your AI settings.'}`);
            } finally {
                setIsLoading(prev => ({...prev, jql: false}));
            }
        });
    };

    // New unified analyze function
    const handleAnalyze = () => {
        if (jiraFilter) {
            handleAnalyzeFilter();
        } else if (jiraTicket) {
            handleAnalyzeTicket();
        } else if (jiraEpic) {
            handleAnalyzeEpic();
        } else {
            setAnalysisError('Please enter a Jira Filter/JQL, Ticket Key, or Epic Key to analyze.');
        }
    };
    handleAnalyzeRef.current = handleAnalyze;

    // Epic analysis handler
    const handleAnalyzeEpic = () => {
        if (!jiraEpic.trim()) {
            setAnalysisError('Please enter an Epic key.');
            return;
        }
        onEpicAnalysis(jiraEpic.trim());
    };

    const analyzeTickets = async (tickets, llmSettings) => {
        if (!tickets || tickets.length === 0) return [];
        
        log.debug('Starting ticket analysis', { ticketCount: tickets.length });
        
        // Convert Jira issues to simplified ticket format for batch processing
        const simplifiedTickets = tickets.map(issue => ({
            key: issue.key,
            id: issue.key,
            summary: issue.fields.summary,
            description: toPlainText(issue.fields.description),
            status: issue.fields.status?.name || '',
            priority: issue.fields.priority?.name || '',
            created: issue.fields.created || '',
            resolutiondate: issue.fields.resolutiondate || '',
            assignee: issue.fields.assignee?.displayName || 'Unassigned',
            storyPoints: Number(issue.fields.storyPoints) || 0,
            project: issue.fields.project?.key || '',
            issuetype: issue.fields.issuetype?.name || '',
            labels: issue.fields.labels || [],
            comments: commentsToText(issue.fields.comment)
        }));
        
        try {
            // Use enhanced batch processing with progress tracking
            const analyzedTickets = await batchAnalyzeTickets(simplifiedTickets, llmSettings, progressCallbacks, 5);
            
            // Transform results to expected format — preserve rca/impact/analysisStatus from batchAnalyzeTickets
            const results = analyzedTickets.map(toResultRow);
            
            log.debug('Analysis completed', { processedCount: results.length });
            return results;
            
        } catch (error) {
            log.error('Ticket analysis failed:', error);
            throw error;
        }
    };
    


    const handleAnalyzeFilter = () => {
        setIsLoading(prev => ({ ...prev, filter: true }));
        setAnalysisError('');
        setTickets([]); // Clear existing tickets
        progressCallbacks.setAnalysisProgress(0); // Reset progress
        readSettings([
            'jiraUrl', 'jiraEmail', 'jiraToken', 'llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'tokenSize'
        ], async (result) => {
            try {
                // Check if Jira credentials are configured
                const { jiraUrl, jiraEmail, jiraToken } = result;

                if (!jiraUrl || !jiraEmail || !jiraToken) {
                    throw new Error('Jira credentials not configured. Please set up your Jira URL, email, and token in Settings.');
                }

                let jql = jiraFilter;
                // If user entered a filter URL or ID, try to extract JQL (for now, treat as JQL)
                if (/^\d+$/.test(jiraFilter)) {
                    // TODO: fetch filter by ID and get its JQL
                    setAnalysisError('Filter ID support not implemented. Please enter JQL.');
                    setIsLoading(prev => ({ ...prev, filter: false }));
                    return;
                }
                const issues = await fetchJiraTickets({
                    jiraUrl,
                    email: jiraEmail,
                    token: jiraToken,
                    jql,
                    cache: simpleCache,
                });
                
                log.debug('Fetched issues:', issues);
                
                if (!issues || issues.length === 0) {
                    setAnalysisError('No issues found for the given JQL query.');
                    setIsLoading(prev => ({ ...prev, filter: false }));
                    return;
                }
                
                log.debug('LLM settings for Filter Analysis:', {
                    provider: result.llmProvider,
                    model: result.llmModel,
                    apiKey: result.apiKey ? 'CONFIGURED' : 'NOT SET',
                    openAIApiKey: result.openAIApiKey ? 'CONFIGURED' : 'NOT SET',
                    claudeApiKey: result.claudeApiKey ? 'CONFIGURED' : 'NOT SET'
                });
                
                const analyzedTickets = await analyzeTickets(issues, {
                    provider: result.llmProvider,
                    model: result.llmModel,
                    apiKey: result.apiKey,
                    openAIApiKey: result.openAIApiKey,
                    claudeApiKey: result.claudeApiKey,
                    tokenSize: result.tokenSize || 8000,
                });

                log.debug('Analyzed tickets:', analyzedTickets);
                setTickets(analyzedTickets);
                progressCallbacks.setAnalysisProgress(100); // Complete progress
                
                // Show completion status briefly before resetting
                progressCallbacks.setProgressDetails({ stage: 'complete', message: 'Analysis completed successfully!' });
                
                // Reset batch progress indicators after a longer delay to show completion
                setTimeout(() => {
                    progressCallbacks.setAnalysisProgress(0);
                    progressCallbacks.setBatchProgress({ current: 0, total: 0, currentBatch: 0, totalBatches: 0 });
                    progressCallbacks.setProgressDetails({ stage: '', message: '' });
                }, 3000);
            } catch (e) {
                if (e instanceof JiraError) {
                    setAnalysisError(e);
                } else {
                    setAnalysisError(e.message);
                }
                // Reset progress on error
                progressCallbacks.setAnalysisProgress(0);
                progressCallbacks.setBatchProgress({ current: 0, total: 0, currentBatch: 0, totalBatches: 0 });
                progressCallbacks.setProgressDetails({ stage: '', message: '' });
            }
            setIsLoading(prev => ({ ...prev, filter: false }));
        });
    };
    
    const handleAnalyzeTicket = () => {
        setIsLoading(prev => ({ ...prev, ticket: true }));
        setAnalysisError('');
        setTickets([]); // Clear existing tickets
        progressCallbacks.setAnalysisProgress(0); // Reset progress
        readSettings([
            'jiraUrl', 'jiraEmail', 'jiraToken', 'llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'tokenSize'
        ], async (result) => {
            try {
                const { jiraUrl, jiraEmail, jiraToken } = result;

                if (!jiraUrl || !jiraEmail || !jiraToken) {
                    throw new Error('Jira credentials not configured. Please set up your Jira URL, email, and token in Settings.');
                }

                let ticketKey = jiraTicket;
                // If user entered a URL, extract ticket key
                const match = ticketKey.match(/browse\/([A-Z0-9\-]+)/i);
                if (match) ticketKey = match[1];
                
                log.debug('Fetching ticket:', ticketKey);
                
                const issue = await fetchJiraTicket({
                    jiraUrl,
                    email: jiraEmail,
                    token: jiraToken,
                    ticketKey,
                });
                
                log.debug('Fetched issue:', issue);
                
                if (!issue || !issue.key) {
                    throw new Error('Could not fetch the specified ticket. Please check the ticket key and try again.');
                }
                
                log.debug('LLM settings for Single Ticket Analysis:', {
                    provider: result.llmProvider,
                    model: result.llmModel,
                    apiKey: result.apiKey ? 'CONFIGURED' : 'NOT SET',
                    openAIApiKey: result.openAIApiKey ? 'CONFIGURED' : 'NOT SET',
                    claudeApiKey: result.claudeApiKey ? 'CONFIGURED' : 'NOT SET'
                });
                
                const analyzedTickets = await analyzeTickets([issue], {
                    provider: result.llmProvider,
                    model: result.llmModel,
                    apiKey: result.apiKey,
                    openAIApiKey: result.openAIApiKey,
                    claudeApiKey: result.claudeApiKey,
                    tokenSize: result.tokenSize || 8000,
                });
                
                log.debug('Analyzed ticket:', analyzedTickets);
                setTickets(analyzedTickets);
                progressCallbacks.setAnalysisProgress(100); // Complete progress
                
                // Show completion status briefly before resetting
                progressCallbacks.setProgressDetails({ stage: 'complete', message: 'Analysis completed successfully!' });
                
                // Reset batch progress indicators after a longer delay to show completion
                setTimeout(() => {
                    progressCallbacks.setAnalysisProgress(0);
                    progressCallbacks.setBatchProgress({ current: 0, total: 0, currentBatch: 0, totalBatches: 0 });
                    progressCallbacks.setProgressDetails({ stage: '', message: '' });
                }, 3000);
            } catch (e) {
                log.error('Analysis error:', e);
                if (e instanceof JiraError) {
                    setAnalysisError(e);
                } else {
                    setAnalysisError(e.message);
                }
                // Reset progress on error
                progressCallbacks.setAnalysisProgress(0);
                progressCallbacks.setBatchProgress({ current: 0, total: 0, currentBatch: 0, totalBatches: 0 });
                progressCallbacks.setProgressDetails({ stage: '', message: '' });
            }
            setIsLoading(prev => ({ ...prev, ticket: false }));
        });
    };

    return (
        <div className="bg-white p-4 rounded-xl shadow-md space-y-4">
            {(isLoading.filter || isLoading.ticket || (analysisProgress > 0 && analysisProgress < 100)) && (
                <LoadingOverlay 
                    message="Analyzing tickets..." 
                    progress={analysisProgress}
                    progressDetails={progressDetails}
                />
            )}
            <div className="relative flex items-center gap-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20}/>
                <input 
                    type="text" 
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Show all critical bugs in the last 7 days..." 
                    className="w-full p-3 pl-10 pr-8 h-12 rounded-lg bg-slate-100 border border-transparent focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition-shadow"
                />
                <HelpTooltip content="Enter a natural language query and we'll convert it to JQL">
                    <Info size={16} className="absolute right-16 top-1/2 -translate-y-1/2 text-gray-400" />
                </HelpTooltip>
                <button onClick={handleGenerateJql} disabled={isLoading.jql} className="bg-sky-500 text-white px-4 h-12 rounded-lg font-semibold hover:bg-sky-600 transition-colors flex items-center gap-2 disabled:bg-sky-800 disabled:cursor-not-allowed whitespace-nowrap">
                    {isLoading.jql ? <Loader size={16} className="animate-spin" /> : <Zap size={16} />}
                    Generate JQL
                </button>
            </div>
            <div className="flex gap-2 items-center">
                <input
                    type="text"
                    value={bookmarkLabel}
                    onChange={e => setBookmarkLabel(e.target.value)}
                    placeholder="Label for bookmark (optional)"
                    className="w-1/2 p-2 h-10 rounded-md bg-slate-100 border border-slate-300 text-xs"
                />
                <button onClick={handleSaveBookmark} className="bg-green-500 text-white px-3 h-10 rounded font-semibold text-xs hover:bg-green-600">Save Query</button>
                <div className="relative">
                    <button 
                        onClick={() => setShowBookmarks(!showBookmarks)} 
                        className="bg-slate-200 text-slate-800 px-4 h-10 rounded font-semibold hover:bg-slate-300 flex items-center gap-1"
                    >
                        <Bookmark size={16} />
                        Bookmarks
                    </button>
                    {showBookmarks && (
                        <div className="absolute right-0 mt-2 w-64 bg-white rounded-lg shadow-lg border border-slate-200 z-10">
                            <div className="p-2 border-b border-slate-200">
                                <h3 className="font-semibold text-sm">Saved Queries</h3>
                            </div>
                            <div className="max-h-60 overflow-y-auto">
                                {bookmarks.length === 0 ? (
                                    <div className="p-3 text-sm text-slate-500">No bookmarks saved</div>
                                ) : (
                                    bookmarks.map((bm, idx) => (
                                        <div key={idx} className="p-2 hover:bg-slate-100 flex justify-between items-center">
                                            <button 
                                                onClick={() => handleSelectBookmark(bm)} 
                                                className="text-left text-sm truncate flex-1"
                                                title={`${bm.value}${bm.generatedJql ? '\n\nSaved JQL: ' + bm.generatedJql : ''}`}
                                            >
                                                <div className="flex items-center gap-1">
                                                    <span className="font-medium">{bm.label}</span>
                                                    <span className="text-xs text-slate-500">({bm.type})</span>
                                                    {bm.type === 'NL' && bm.generatedJql && (
                                                        <span className="text-xs bg-green-100 text-green-600 px-1 rounded" title="Has saved JQL - no API call needed">
                                                            ⚡
                                                        </span>
                                                    )}
                                                </div>
                                            </button>
                                            <button 
                                                onClick={() => handleDeleteBookmark(idx)} 
                                                className="text-red-500 hover:text-red-700"
                                                title="Delete bookmark"
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex flex-col gap-2">
                    <div className="relative">
                        <input
                            type="text"
                            value={jiraFilter}
                            onChange={e => setJiraFilter(e.target.value)}
                            placeholder="Jira Filter (JQL query)"
                            className="w-full p-3 pr-8 h-12 rounded-lg bg-slate-100 border border-transparent focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition-shadow"
                        />
                        <HelpTooltip content="Enter JQL query to analyze multiple tickets at once">
                            <Info size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        </HelpTooltip>
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <div className="relative">
                        <input
                            type="text"
                            value={jiraTicket}
                            onChange={e => setJiraTicket(e.target.value)}
                            placeholder="Ticket Key (single analysis)"
                            className="w-full p-3 pr-8 h-12 rounded-lg bg-slate-100 border border-transparent focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition-shadow"
                        />
                        <HelpTooltip content="Enter a single ticket key (e.g., PROJ-123) for individual analysis">
                            <Info size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        </HelpTooltip>
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <div className="relative">
                        <input
                            type="text"
                            value={jiraEpic}
                            onChange={e => setJiraEpic(e.target.value)}
                            placeholder="Epic Key (dashboard view)"
                            className="w-full p-3 pr-8 h-12 rounded-lg bg-purple-50 border border-transparent focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-shadow"
                        />
                        <HelpTooltip content="Enter an Epic key (e.g., PROJ-123) to view Epic dashboard with child stories">
                            <Info size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        </HelpTooltip>
                    </div>
                </div>
            </div>
            <button 
                onClick={handleAnalyze} 
                disabled={isLoading.filter || isLoading.ticket} 
                className="w-full bg-sky-500 text-white px-4 h-12 rounded-md font-semibold hover:bg-sky-600 transition-colors disabled:bg-sky-800 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
                {(isLoading.filter || isLoading.ticket) ? <Loader size={16} className="animate-spin" /> : null}
                Analyze
            </button>
            {generatedJql && !jiraFilter && (
                 <div className="mt-3 p-3 bg-slate-100 rounded-lg">
                    <p className="text-sm text-slate-500 mb-1 font-semibold">Generated JQL:</p>
                    <code className="text-sky-600 font-mono text-sm">{generatedJql}</code>
                 </div>
            )}
            {analysisError && (
                typeof analysisError === 'object' && analysisError.type ? (
                    <ErrorDisplay 
                        error={analysisError} 
                        onRetry={() => {
                            setAnalysisError('');
                            handleAnalyze();
                        }} 
                    />
                ) : (
                    <div className="mt-3 p-3 bg-red-100 rounded-lg">
                        <p className="text-sm text-red-500 mb-1 font-semibold">Error:</p>
                        <code className="text-red-500 font-mono text-sm">{analysisError}</code>
                        {analysisError.includes('Jira credentials') && (
                            <button 
                                onClick={() => document.querySelector('button[aria-label="Open Settings"]')?.click()}
                                className="mt-2 bg-blue-500 text-white px-3 py-1 rounded text-xs font-semibold hover:bg-blue-600"
                            >
                                Open Settings
                            </button>
                        )}
                    </div>
                )
            )}
        </div>
    );
};
