import React, { useState, useMemo, useEffect, useRef } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { Compass, Settings, X, Search, Filter, ChevronsRight, Download, Share2, PlusCircle, Bookmark, Star, ExternalLink, Zap, Loader, ChevronDown, Lock, WifiOff, Shield, AlertCircle, Info, Database, Brain, Monitor, Flag, RefreshCw, BarChart3, TrendingUp, Users, Clock, CheckCircle2, XCircle, PlayCircle, HelpCircle } from 'lucide-react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import html2canvas from 'html2canvas';
import showdown from 'showdown';
import { FixedSizeList as List } from 'react-window';

// Debug logging system
const DEBUG = localStorage.getItem('jira_compass_debug') === 'true';

const log = {
    debug: (...args) => DEBUG && console.log('[JiraCompass]', ...args),
    error: (...args) => console.error('[JiraCompass]', ...args),
    info: (...args) => console.info('[JiraCompass]', ...args),
    warn: (...args) => console.warn('[JiraCompass]', ...args),
};

// PRIORITY 1 FIX: Data validation utilities
const validateTicketData = (ticket) => {
    if (!ticket || typeof ticket !== 'object') {
        log.error('Invalid ticket data: not an object', ticket);
        return false;
    }
    
    // Required fields validation
    const requiredFields = ['id', 'summary'];
    const missingFields = requiredFields.filter(field => !ticket[field]);
    
    if (missingFields.length > 0) {
        log.error('Invalid ticket data: missing required fields', { ticket, missingFields });
        return false;
    }
    
    return true;
};

const validateTicketsArray = (tickets) => {
    if (!Array.isArray(tickets)) {
        log.error('Invalid tickets data: not an array', tickets);
        return false;
    }
    
    const validTickets = tickets.filter(validateTicketData);
    if (validTickets.length !== tickets.length) {
        log.warn('Some tickets were invalid and filtered out', { 
            total: tickets.length, 
            valid: validTickets.length 
        });
    }
    
    return validTickets;
};

// PRIORITY 2 FIX: LLM Response validation
const validateLLMResponse = (response, expectedFields = []) => {
    if (!response) {
        log.error('LLM response is null or undefined');
        return { isValid: false, error: 'No response received' };
    }
    
    // Handle different response formats
    let actualResponse = response;
    if (typeof response === 'object' && response.response !== undefined) {
        actualResponse = response.response;
    }
    
    if (typeof actualResponse !== 'string' && typeof actualResponse !== 'object') {
        log.error('LLM response has unexpected type', { type: typeof actualResponse, response });
        return { isValid: false, error: 'Invalid response type' };
    }
    
    // If expectedFields are specified, validate object structure
    if (expectedFields.length > 0 && typeof actualResponse === 'object') {
        const missingFields = expectedFields.filter(field => !(field in actualResponse));
        if (missingFields.length > 0) {
            log.error('LLM response missing expected fields', { missingFields, response: actualResponse });
            return { isValid: false, error: `Missing fields: ${missingFields.join(', ')}` };
        }
    }
    
    return { isValid: true, data: actualResponse };
};

// Error handling system
class JiraError extends Error {
    constructor(message, type, details) {
        super(message);
        this.type = type;
        this.details = details;
    }
}

const ERROR_TYPES = {
    AUTH: 'authentication',
    NETWORK: 'network',
    PERMISSION: 'permission',
    INVALID_INPUT: 'invalid_input',
    API_LIMIT: 'api_limit',
    UNKNOWN: 'unknown'
};

// ErrorDisplay component for user-friendly error messages
const ErrorDisplay = ({ error, onRetry }) => {
    const getErrorIcon = () => {
        switch (error.type) {
            case ERROR_TYPES.AUTH: return <Lock className="text-red-500" />;
            case ERROR_TYPES.NETWORK: return <WifiOff className="text-orange-500" />;
            case ERROR_TYPES.PERMISSION: return <Shield className="text-yellow-500" />;
            default: return <AlertCircle className="text-red-500" />;
        }
    };
    
    const getErrorAction = () => {
        switch (error.type) {
            case ERROR_TYPES.AUTH:
                return (
                    <button 
                        onClick={() => document.querySelector('[aria-label="Open Settings"]').click()}
                        className="mt-2 bg-blue-500 text-white px-4 py-2 rounded"
                    >
                        Update Credentials
                    </button>
                );
            case ERROR_TYPES.NETWORK:
                return (
                    <button 
                        onClick={onRetry}
                        className="mt-2 bg-green-500 text-white px-4 py-2 rounded"
                    >
                        Retry
                    </button>
                );
            default:
                return null;
        }
    };
    
    return (
        <div className="bg-red-50 p-4 rounded-lg">
            <div className="flex items-center gap-3">
                {getErrorIcon()}
                <div className="flex-1">
                    <h3 className="font-semibold">Error</h3>
                    <p className="text-sm">{error.message}</p>
                </div>
            </div>
            {getErrorAction()}
        </div>
    );
};

// Simple caching system
const simpleCache = {
    data: new Map(),
    
    set(key, value, ttl = 300000) { // 5 minutes default
        this.data.set(key, {
            value,
            expires: Date.now() + ttl
        });
    },
    
    get(key) {
        const item = this.data.get(key);
        if (!item) return null;
        if (Date.now() > item.expires) {
            this.data.delete(key);
            return null;
        }
        return item.value;
    },
    
    clear() {
        this.data.clear();
    }
};

// Storage rate limiter to prevent quota exceeded errors
const storageRateLimiter = {
    operations: [],
    pendingWrites: new Map(),
    
    // Chrome storage limits: 120 operations/minute, 1800/hour
    MAX_OPS_PER_MINUTE: 50,  // Very conservative limit (Chrome allows 120)
    MAX_OPS_PER_HOUR: 800,   // Very conservative limit (Chrome allows 1800)
    
    canWrite() {
        const now = Date.now();
        const oneMinuteAgo = now - 60000;
        const oneHourAgo = now - 3600000;
        
        // Clean old operations
        this.operations = this.operations.filter(op => op > oneHourAgo);
        
        const recentOps = this.operations.filter(op => op > oneMinuteAgo).length;
        const hourlyOps = this.operations.length;
        
        return recentOps < this.MAX_OPS_PER_MINUTE && hourlyOps < this.MAX_OPS_PER_HOUR;
    },
    
    async safeWrite(data, options = {}) {
        const { debounceKey, debounceMs = 1000 } = options;
        
        // Debounce rapid writes to same key
        if (debounceKey) {
            if (this.pendingWrites.has(debounceKey)) {
                clearTimeout(this.pendingWrites.get(debounceKey));
            }
            
            return new Promise((resolve, reject) => {
                const timeoutId = setTimeout(async () => {
                    this.pendingWrites.delete(debounceKey);
                    try {
                        await this._performWrite(data);
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                }, debounceMs);
                
                this.pendingWrites.set(debounceKey, timeoutId);
            });
        }
        
        return this._performWrite(data);
    },
    
    async _performWrite(data) {
        if (!this.canWrite()) {
            console.warn('Storage quota limit reached, queueing write operation');
            await this._waitForQuota();
        }
        
        return new Promise((resolve, reject) => {
            try {
                chrome.storage.sync.set(data, () => {
                    if (chrome.runtime.lastError) {
                        console.error('Storage write error:', chrome.runtime.lastError);
                        
                        // Handle specific quota errors
                        if (chrome.runtime.lastError.message.includes('MAX_WRITE_OPERATIONS_PER_MINUTE')) {
                            reject(new Error('Storage quota exceeded: Too many save operations per minute. Please wait a moment and try again.'));
                        } else if (chrome.runtime.lastError.message.includes('MAX_WRITE_OPERATIONS_PER_HOUR')) {
                            reject(new Error('Storage quota exceeded: Too many save operations per hour. Please wait before making more changes.'));
                        } else if (chrome.runtime.lastError.message.includes('QUOTA_BYTES_PER_ITEM')) {
                            reject(new Error('Storage quota exceeded: Individual item too large. Try reducing the amount of data being saved.'));
                        } else {
                            reject(new Error(`Storage error: ${chrome.runtime.lastError.message}`));
                        }
                    } else {
                        this.operations.push(Date.now());
                        resolve();
                    }
                });
            } catch (error) {
                reject(error);
            }
        });
    },
    
    async _waitForQuota() {
        const waitTime = Math.max(1000, 60000 - (Date.now() - Math.min(...this.operations)));
        await new Promise(resolve => setTimeout(resolve, waitTime));
    },
    
    // Manual reset for quota issues (emergency use only)
    resetQuota() {
        console.warn('Manually resetting storage quota counter - use sparingly!');
        this.operations = [];
        this.pendingWrites.clear();
    },
    
    // Get current quota status
    getQuotaStatus() {
        const now = Date.now();
        const oneMinuteAgo = now - 60000;
        const oneHourAgo = now - 3600000;
        
        const recentOps = this.operations.filter(op => op > oneMinuteAgo).length;
        const hourlyOps = this.operations.filter(op => op > oneHourAgo).length;
        
        return {
            recentOps,
            hourlyOps,
            canWrite: this.canWrite(),
            limits: {
                perMinute: this.MAX_OPS_PER_MINUTE,
                perHour: this.MAX_OPS_PER_HOUR
            }
        };
    }
};

// Cost tracking system
const costTracker = {
    costs: [],
    
    // Pricing per 1000 tokens (input/output) in USD
    pricing: {
        'Gemini': {
            'gemini-2.0-flash': { input: 0.000075, output: 0.0003 }, // Gemini 2.0 Flash
            'gemini-1.5-pro': { input: 0.00125, output: 0.005 },
            'default': { input: 0.000075, output: 0.0003 }
        },
        'OpenAI': {
            'gpt-4o': { input: 0.0025, output: 0.01 },
            'gpt-4o-mini': { input: 0.00015, output: 0.0006 },
            'gpt-4-turbo': { input: 0.01, output: 0.03 },
            'gpt-3.5-turbo': { input: 0.0005, output: 0.0015 },
            'default': { input: 0.0025, output: 0.01 }
        },
        'Claude': {
            'claude-3-5-sonnet-20241022': { input: 0.003, output: 0.015 },
            'claude-3-5-haiku-20241022': { input: 0.0008, output: 0.004 },
            'claude-3-opus-20240229': { input: 0.015, output: 0.075 },
            'default': { input: 0.003, output: 0.015 }
        },
        'Ollama': { 'default': { input: 0, output: 0 } }, // Local models are free
        // Note: Ollama pricing is already defined above
    },
    
    // Estimate token count (rough approximation: 1 token ≈ 4 characters)
    estimateTokens(text) {
        if (!text) return 0;
        return Math.ceil(text.length / 4);
    },
    
    // Add cost entry
    addCost(provider, model, inputTokens, outputTokens, prompt, response) {
        const modelPricing = this.pricing[provider]?.[model] || this.pricing[provider]?.['default'] || { input: 0, output: 0 };
        const inputCost = (inputTokens / 1000) * modelPricing.input;
        const outputCost = (outputTokens / 1000) * modelPricing.output;
        const totalCost = inputCost + outputCost;
        
        const costEntry = {
            timestamp: new Date().toISOString(),
            provider,
            model: model || 'default',
            inputTokens,
            outputTokens,
            totalTokens: inputTokens + outputTokens,
            inputCost,
            outputCost,
            totalCost,
            prompt: prompt?.substring(0, 100) + (prompt?.length > 100 ? '...' : ''), // Truncate for storage
            response: response?.substring(0, 100) + (response?.length > 100 ? '...' : '')
        };
        
        this.costs.push(costEntry);
        
        // Keep only last 100 entries to prevent memory bloat
        if (this.costs.length > 100) {
            this.costs = this.costs.slice(-100);
        }
        
        return costEntry;
    },
    
    // Get total costs for current session
    getTotalCosts() {
        return this.costs.reduce((acc, cost) => ({
            totalTokens: acc.totalTokens + cost.totalTokens,
            totalCost: acc.totalCost + cost.totalCost,
            callCount: acc.callCount + 1
        }), { totalTokens: 0, totalCost: 0, callCount: 0 });
    },
    
    // Get costs by provider
    getCostsByProvider() {
        const byProvider = {};
        this.costs.forEach(cost => {
            if (!byProvider[cost.provider]) {
                byProvider[cost.provider] = { totalTokens: 0, totalCost: 0, callCount: 0 };
            }
            byProvider[cost.provider].totalTokens += cost.totalTokens;
            byProvider[cost.provider].totalCost += cost.totalCost;
            byProvider[cost.provider].callCount += 1;
        });
        return byProvider;
    },
    
    // Clear costs
    clear() {
        this.costs = [];
    }
};

// HelpTooltip component for help text
const DebugTicketWidget = ({ tickets }) => {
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

const HelpTooltip = ({ children, content }) => {
    const [show, setShow] = useState(false);
    
    return (
        <div className="relative inline-block">
            <div 
                onMouseEnter={() => setShow(true)}
                onMouseLeave={() => setShow(false)}
            >
                {children}
            </div>
            {show && (
                <div className="absolute z-50 p-2 bg-gray-800 text-white text-sm rounded shadow-lg top-full mt-2 left-1/2 transform -translate-x-1/2 min-w-max max-w-xs">
                    {content}
                    <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 border-4 border-transparent border-b-gray-800" />
                </div>
            )}
        </div>
    );
};

// PRIORITY 2 FIX: Input debouncing utility for better performance
const useDebounce = (value, delay) => {
    const [debouncedValue, setDebouncedValue] = useState(value);

    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedValue(value);
        }, delay);

        return () => {
            clearTimeout(handler);
        };
    }, [value, delay]);

    return debouncedValue;
};

// PRIORITY 2 FIX: Optimized data processing for large datasets
const optimizeTicketsForRendering = (tickets, limit = 1000) => {
    if (!Array.isArray(tickets)) return [];
    
    // For very large datasets, limit processing to prevent UI freezing
    const workingSet = tickets.length > limit ? tickets.slice(0, limit) : tickets;
    
    // Pre-compute expensive operations
    return workingSet.map(ticket => ({
        ...ticket,
        // Cache formatted dates
        formattedCreated: ticket.created ? new Date(ticket.created).toLocaleDateString() : '',
        // Cache priority colors
        priorityColor: getPriorityColorCached(ticket.priority),
        // Cache status colors  
        statusColor: getStatusColorCached(ticket.status)
    }));
};

// Cache color calculations to avoid repeated computations
const priorityColorCache = new Map();
const getPriorityColorCached = (priority) => {
    if (!priority) return '#6b7280';
    if (priorityColorCache.has(priority)) return priorityColorCache.get(priority);
    
    const colors = {
        'Highest': '#ef4444',
        'High': '#f59e0b', 
        'Medium': '#facc15',
        'Low': '#22c55e',
        'Lowest': '#3b82f6'
    };
    const color = colors[priority] || '#6b7280';
    priorityColorCache.set(priority, color);
    return color;
};

const statusColorCache = new Map();
const getStatusColorCached = (status) => {
    if (!status) return '#6b7280';
    if (statusColorCache.has(status)) return statusColorCache.get(status);
    
    const colors = {
        'Done': '#22c55e',
        'In Progress': '#3b82f6',
        'To Do': '#6b7280',
        'Blocked': '#ef4444',
        'Review': '#f59e0b'
    };
    const color = colors[status] || '#6b7280';
    statusColorCache.set(status, color);
    return color;
};

// Error Boundary Component for better error handling
class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { 
            hasError: false, 
            error: null, 
            errorInfo: null,
            errorId: null // Add unique ID for each error
        };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true };
    }

    componentDidCatch(error, errorInfo) {
        // Generate unique error ID for tracking
        const errorId = `ERR_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        
        // Safely handle error info that might be null or undefined
        const safeErrorInfo = errorInfo || { componentStack: 'Component stack not available' };
        
        this.setState({
            error: error,
            errorInfo: safeErrorInfo,
            errorId: errorId
        });
        
        // Log error with safe fallbacks
        try {
            log.error('Error Boundary caught an error:', {
                errorId: errorId,
                error: error?.message || error?.toString() || 'Unknown error',
                stack: error?.stack || 'Stack not available',
                componentStack: safeErrorInfo.componentStack || 'Component stack not available',
                timestamp: new Date().toISOString()
            });
        } catch (logError) {
            // Fallback if logging fails
            console.error('Error Boundary caught an error (ID: ' + errorId + '):', error);
            console.error('Error Info:', safeErrorInfo);
        }
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="min-h-screen bg-red-50 flex items-center justify-center p-8">
                    <div className="bg-white rounded-lg shadow-lg p-6 max-w-2xl w-full">
                        <div className="flex items-center gap-3 mb-4">
                            <AlertCircle className="text-red-500 w-8 h-8" />
                            <h1 className="text-2xl font-bold text-red-700">Application Error</h1>
                        </div>
                        <p className="text-gray-700 mb-4">
                            Something went wrong with the Jira Compass application. Please try refreshing the page.
                            {this.state.errorId && (
                                <span className="block text-sm text-gray-500 mt-2">
                                    Error ID: <code className="bg-gray-100 px-1 rounded">{this.state.errorId}</code>
                                </span>
                            )}
                        </p>
                        <details className="bg-gray-100 p-4 rounded text-sm mb-4">
                            <summary className="cursor-pointer font-semibold">Error Details</summary>
                            <div className="mt-2 space-y-2">
                                {this.state.error && (
                                    <div>
                                        <strong>Error Message:</strong>
                                        <pre className="text-xs overflow-auto bg-red-50 p-2 rounded mt-1">
                                            {this.state.error.message || this.state.error.toString()}
                                        </pre>
                                    </div>
                                )}
                                {this.state.error?.stack && (
                                    <div>
                                        <strong>Stack Trace:</strong>
                                        <pre className="text-xs overflow-auto bg-gray-50 p-2 rounded mt-1 max-h-32">
                                            {this.state.error.stack}
                                        </pre>
                                    </div>
                                )}
                                {this.state.errorInfo?.componentStack && (
                                    <div>
                                        <strong>Component Stack:</strong>
                                        <pre className="text-xs overflow-auto bg-blue-50 p-2 rounded mt-1 max-h-32">
                                            {this.state.errorInfo.componentStack}
                                        </pre>
                                    </div>
                                )}
                            </div>
                        </details>
                        <div className="flex gap-4">
                            <button 
                                onClick={() => window.location.reload()}
                                className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600"
                            >
                                Refresh Page
                            </button>
                            <button 
                                onClick={() => this.setState({ hasError: false, error: null, errorInfo: null, errorId: null })}
                                className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600"
                            >
                                Try Again
                            </button>
                        </div>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

// Initial Mock Data (some fields will be populated by AI)
// const initialMockTickets = [...];
// const initialPriorityData = [...];

// Main App Component
function App() {
    // **FIXED: All useState declarations MUST be at the top before any useEffect**
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const theme = 'light';
    const [tickets, setTickets] = useState([]); // Start with empty tickets
    const [sortConfig, setSortConfig] = useState({ key: 'created', direction: 'descending' });
    
    // AI-related states
    const [apiKey, setApiKey] = useState(''); // State for the API Key
    const [generatedJql, setGeneratedJql] = useState('');
    const [aiSuggestions, setAiSuggestions] = useState([]); // Start with no suggestions
    const [isLoading, setIsLoading] = useState({ jql: false, insights: false, filter: false, ticket: false });
    const [analysisProgress, setAnalysisProgress] = useState(0);
    const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0, currentBatch: 0, totalBatches: 0 });
    const [progressDetails, setProgressDetails] = useState({ stage: '', message: '' });
    const [analysisAbortController, setAnalysisAbortController] = useState(null);
    
    // **MOVED: LLM settings state variables moved to top**
    const [llmProvider, setLlmProvider] = useState('Gemini');
    const [llmModel, setLlmModel] = useState('gemini-pro');
    const [openAIApiKey, setOpenAIApiKey] = useState('');
    const [claudeApiKey, setClaudeApiKey] = useState('');
    const [ollamaApiKey, setOllamaApiKey] = useState('');
    const [tokenSize, setTokenSize] = useState(8000);
    const [temperature, setTemperature] = useState(0.2);
    const [topP, setTopP] = useState(0.9);
    const [refreshInterval, setRefreshInterval] = useState(0);
    const [jiraUrl, setJiraUrl] = useState('');
    const [jiraEmail, setJiraEmail] = useState('');
    const [jiraToken, setJiraToken] = useState('');
    
    // Other state variables
    const [selectedTicketIds, setSelectedTicketIds] = useState([]);
    const [customPrompt, setCustomPrompt] = useState('');
    const [customAnalysisResults, setCustomAnalysisResults] = useState([]);
    const [analysisBookmarks, setAnalysisBookmarks] = useState([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(25);
    const [showTrend, setShowTrend] = useState(true);
    const [showBurndown, setShowBurndown] = useState(true);
    const [showPriority, setShowPriority] = useState(true);
    const [showRCA, setShowRCA] = useState(true);
    const [analysisError, setAnalysisError] = useState('');
    const [storageQuotaError, setStorageQuotaError] = useState('');
    const [currentEpic, setCurrentEpic] = useState(null);
    const [epicChildTickets, setEpicChildTickets] = useState(null);
    const [isEpicMode, setIsEpicMode] = useState(false);
    const [totalCosts, setTotalCosts] = useState({ totalTokens: 0, totalCost: 0, callCount: 0 });
    const [sessionCosts, setSessionCosts] = useState([]);

    // Debug tickets state changes
    useEffect(() => {
        log.debug('Tickets state changed:', { count: tickets.length, tickets });
    }, [tickets]);

    // PRIORITY 1 FIX: Race condition prevention for tickets state
    const ticketsUpdateRef = useRef(null);
    const safeSetTickets = (newTickets) => {
        // Cancel any pending ticket updates
        if (ticketsUpdateRef.current) {
            clearTimeout(ticketsUpdateRef.current);
        }
        
        // Validate tickets data before setting state
        const validatedTickets = validateTicketsArray(newTickets);
        log.debug('safeSetTickets called with:', { 
            originalCount: newTickets?.length || 0, 
            validatedCount: validatedTickets?.length || 0,
            validatedTickets 
        });
        
        // Debounce rapid updates to prevent race conditions
        ticketsUpdateRef.current = setTimeout(() => {
            log.debug('Setting tickets state with:', validatedTickets);
            setTickets(validatedTickets);
            ticketsUpdateRef.current = null;
        }, 10); // Reduced delay for faster UI updates
    };
    
    // Cleanup timer on unmount
    useEffect(() => {
        return () => {
            if (ticketsUpdateRef.current) {
                clearTimeout(ticketsUpdateRef.current);
            }
        };
    }, []);

    // PRIORITY 1 FIX: Standardize pagination between pop-out and regular modes
    // Always use the same pagination logic regardless of mode
    const paginatedTickets = useMemo(() => {
        const validSortedTickets = sortedTickets || [];
        return validSortedTickets.slice(page * rowsPerPage, (page + 1) * rowsPerPage);
    }, [sortedTickets, page, rowsPerPage]);

    // Update cost tracking periodically
    useEffect(() => {
        const interval = setInterval(() => {
            updateCostTracking();
        }, 1000); // Update every second during active analysis
        
        return () => clearInterval(interval);
    }, []);
    
    // Update costs when analysis progress changes
    useEffect(() => {
        updateCostTracking();
    }, [analysisProgress, batchProgress.current]);
    
    // Trend line data
    const trendData = useMemo(() => {
        const byDate = {};
        tickets.forEach(t => {
            const d = ((t.created || '') + '').slice(0, 10);
            if (d) byDate[d] = (byDate[d] || 0) + 1;
        });
        return Object.entries(byDate).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
    }, [tickets]);
    
    // Burndown data
    const burndownData = useMemo(() => {
        const allDates = Array.from(new Set(tickets.map(t => ((t.created || '') + '').slice(0, 10)))).sort();
        let open = tickets.length;
        const data = allDates.map(date => {
            const closed = tickets.filter(t => t.status === 'Done' && ((t.created || '') + '').slice(0, 10) <= date).length;
            open = tickets.length - closed;
            return { date, open };
        });
        return data;
    }, [tickets]);

    // **FIXED: Chrome storage callback function with proper structure**
    useEffect(() => {
        // Load settings from Chrome storage on startup
        chrome.storage.sync.get([
            'apiKey', 'llmProvider', 'llmModel', 'openAIApiKey', 'claudeApiKey', 'ollamaApiKey',
            'analysisBookmarks', 'queryBookmarks',
            'jiraUrl', 'jiraEmail', 'jiraToken',
            'tokenSize', 'temperature', 'topP', 'refreshInterval'
        ], (result) => {
            // Use 'in' operator to properly check for existence, not truthiness
            if ('apiKey' in result) setApiKey(result.apiKey);
            if ('llmProvider' in result) setLlmProvider(result.llmProvider);
            if ('llmModel' in result) setLlmModel(result.llmModel);
            if ('openAIApiKey' in result) setOpenAIApiKey(result.openAIApiKey);
            if ('claudeApiKey' in result) setClaudeApiKey(result.claudeApiKey);
            if ('ollamaApiKey' in result) setOllamaApiKey(result.ollamaApiKey);
            if ('tokenSize' in result) setTokenSize(result.tokenSize);
            if ('temperature' in result) setTemperature(result.temperature);
            if ('topP' in result) setTopP(result.topP);
            if ('refreshInterval' in result) setRefreshInterval(result.refreshInterval);
            if ('analysisBookmarks' in result) setAnalysisBookmarks(result.analysisBookmarks);
            
            // Note: queryBookmarks are loaded by the MainAnalysis component
            // All other settings including Jira credentials are now loaded here for unified state management
            if ('jiraUrl' in result) setJiraUrl(result.jiraUrl);
            if ('jiraEmail' in result) setJiraEmail(result.jiraEmail);
            if ('jiraToken' in result) setJiraToken(result.jiraToken);
        });
    }, []);

    // Keyboard shortcuts
    useEffect(() => {
        const handleKeyPress = (e) => {
            // Cmd/Ctrl + K: Focus search
            if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
                e.preventDefault();
                document.querySelector('input[placeholder*="Show all critical"]')?.focus();
            }
            
            // Cmd/Ctrl + /: Show help (toggle settings for now)
            if ((e.metaKey || e.ctrlKey) && e.key === '/') {
                e.preventDefault();
                setIsSettingsOpen(prev => !prev);
            }
            
            // Escape: Close modals
            if (e.key === 'Escape') {
                setIsSettingsOpen(false);
            }
        };
        
        window.addEventListener('keydown', handleKeyPress);
        return () => window.removeEventListener('keydown', handleKeyPress);
    }, []);
    
    // Global error handling for uncaught storage quota errors
    useEffect(() => {
        const handleUnhandledRejection = (event) => {
            if (event.reason && event.reason.message && 
                (event.reason.message.includes('MAX_WRITE_OPERATIONS') || 
                 event.reason.message.includes('QUOTA_BYTES') ||
                 event.reason.message.includes('Storage quota exceeded'))) {
                console.error('Unhandled storage quota error:', event.reason);
                setStorageQuotaError(event.reason.message);
                event.preventDefault(); // Prevent the error from being logged to console
            }
        };
        
        window.addEventListener('unhandledrejection', handleUnhandledRejection);
        return () => window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    }, []);

    const handleApiKeyChange = (newKey) => {
        setApiKey(newKey);
        storageRateLimiter.safeWrite({ apiKey: newKey }, { debounceKey: 'apiKey' })
            .catch(error => {
                console.error('Failed to save API key:', error);
                setStorageQuotaError(error.message);
            });
    };

    // Removed theme toggle function - keeping light theme only
    
    const sortedTickets = useMemo(() => {
        let sortableItems = [...tickets];
        if (sortConfig !== null) {
            sortableItems.sort((a, b) => {
                if (a[sortConfig.key] < b[sortConfig.key]) {
                    return sortConfig.direction === 'ascending' ? -1 : 1;
                }
                if (a[sortConfig.key] > b[sortConfig.key]) {
                    return sortConfig.direction === 'ascending' ? 1 : -1;
                }
                return 0;
            });
        }
        return sortableItems;
    }, [tickets, sortConfig]);

    const requestSort = (key) => {
        let direction = 'ascending';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setSortConfig({ key, direction });
    };
    
    const getClassNamesFor = (name) => {
        if (!sortConfig) return;
        return sortConfig.key === name ? sortConfig.direction : undefined;
    };
    
    const rcaData = useMemo(() => {
        const rcaCounts = tickets.reduce((acc, ticket) => {
            if (ticket.rca && ticket.rca !== 'Unable to determine') {
                // Clean RCA text but preserve more content for better analysis
                let cleanRca = ticket.rca
                    .replace(/[^\w\s\-.,!?]/g, '') // Remove special characters except basic punctuation
                    .trim();
                
                // Intelligent truncation - preserve meaning while keeping readable
                if (cleanRca.length > 80) {
                    // Try to break at sentence boundary
                    const sentences = cleanRca.split(/[.!?]+/);
                    if (sentences.length > 1 && sentences[0].length <= 80) {
                        cleanRca = sentences[0].trim();
                    } else {
                        // Break at word boundary
                        const words = cleanRca.substring(0, 77).split(' ');
                        words.pop(); // Remove potentially truncated last word
                        cleanRca = words.join(' ') + '...';
                    }
                }
                
                acc[cleanRca] = (acc[cleanRca] || 0) + 1;
            }
            return acc;
        }, {});
        
        // Sort by count descending and limit to top 10 for better display
        return Object.entries(rcaCounts)
            .map(([name, count]) => ({name, count, fullText: name})) // Keep full text for tooltips
            .sort((a, b) => b.count - a.count)
            .slice(0, 10);
    }, [tickets]);

    const priorityData = useMemo(() => {
        const counts = tickets.reduce((acc, t) => {
            if (t.priority) acc[t.priority] = (acc[t.priority] || 0) + 1;
            return acc;
        }, {});
        const colors = {
            Highest: '#ef4444',
            High: '#f59e42',
            Medium: '#facc15',
            Low: '#22c55e',
        };
        return Object.entries(counts).map(([name, value]) => ({ name, value, color: colors[name] || '#38bdf8' }));
    }, [tickets]);

    const handleCopyToClipboard = (text) => {
        navigator.clipboard.writeText(text);
    };

    const handleExportJSON = (data, filename) => {
        const json = JSON.stringify(data, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleShare = (data) => {
        // MVP: copy JSON to clipboard
        navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    };

    const handleSaveAnalysisBookmark = () => {
        const newBookmark = {
            ts: Date.now(),
            prompt: customPrompt,
            ticketIds: [...selectedTicketIds],
            result: customAnalysisResults,
        };
        const updated = [newBookmark, ...(analysisBookmarks || [])].slice(0, 20);
        setAnalysisBookmarks(updated);
        storageRateLimiter.safeWrite({ analysisBookmarks: updated }, { debounceKey: 'analysisBookmarks' })
            .catch(error => {
                console.error('Failed to save bookmark:', error);
                setStorageQuotaError(error.message);
            });
    };

    const handleDeleteAnalysisBookmark = (idx) => {
        const updated = analysisBookmarks.filter((_, i) => i !== idx);
        setAnalysisBookmarks(updated);
        storageRateLimiter.safeWrite({ analysisBookmarks: updated }, { debounceKey: 'analysisBookmarks' })
            .catch(error => {
                console.error('Failed to delete bookmark:', error);
                setStorageQuotaError(error.message);
            });
    };

    const handlePopout = () => {
        // Responsive window sizing based on screen dimensions
        const screenWidth = window.screen.availWidth;
        const screenHeight = window.screen.availHeight;
        
        // Calculate responsive dimensions (ensure integers for Chrome API)
        const windowWidth = Math.round(Math.min(
            Math.max(1200, screenWidth * 0.85), // Minimum 1200px, maximum 85% of screen
            1800 // Cap at 1800px for very large screens
        ));
        
        const windowHeight = Math.round(Math.min(
            Math.max(700, screenHeight * 0.8), // Minimum 700px, maximum 80% of screen
            1000 // Cap at 1000px
        ));
        
        console.log('🖥️ Pop-out window dimensions:', {
            screenWidth,
            screenHeight,
            calculatedWidth: windowWidth,
            calculatedHeight: windowHeight,
            widthPercentage: Math.round((windowWidth / screenWidth) * 100) + '%',
            heightPercentage: Math.round((windowHeight / screenHeight) * 100) + '%'
        });
        
        if (window.chrome && chrome.windows && chrome.windows.create) {
            // Try to get screen dimensions to center the window
            if (chrome.system && chrome.system.display) {
                chrome.system.display.getInfo((displays) => {
                    const primaryDisplay = displays.find(d => d.isPrimary) || displays[0];
                    const screenWidth = primaryDisplay.bounds.width;
                    const screenHeight = primaryDisplay.bounds.height;
                    
                    // Calculate center position
                    const left = Math.round((screenWidth - windowWidth) / 2);
                    const top = Math.round((screenHeight - windowHeight) / 2);
                    
                    chrome.windows.create({
                        url: window.location.href,
                        type: 'popup',
                        width: windowWidth,
                        height: windowHeight,
                        left: left,
                        top: top
                    });
                });
            } else {
                // Fallback: Use screen API if available, otherwise let Chrome decide
                let left, top;
                if (window.screen) {
                    const screenWidth = window.screen.availWidth;
                    const screenHeight = window.screen.availHeight;
                    left = Math.round((screenWidth - windowWidth) / 2);
                    top = Math.round((screenHeight - windowHeight) / 2);
                }
                
                const windowOptions = {
                    url: window.location.href,
                    type: 'popup',
                    width: windowWidth,
                    height: windowHeight
                };
                
                if (left !== undefined && top !== undefined) {
                    windowOptions.left = left;
                    windowOptions.top = top;
                }
                
                chrome.windows.create(windowOptions);
            }
        } else {
            // Fallback for non-Chrome environments
            const screenWidth = window.screen.availWidth;
            const screenHeight = window.screen.availHeight;
            
            const left = Math.round((screenWidth - windowWidth) / 2);
            const top = Math.round((screenHeight - windowHeight) / 2);
            
            window.open(
                window.location.href, 
                '_blank', 
                `width=${windowWidth},height=${windowHeight},left=${left},top=${top},resizable=yes,scrollbars=yes`
            );
        }
    };

    // Note: PDF export functionality removed to comply with Chrome Web Store Manifest V3 requirements
    // The jspdf library includes remote CDN references which violate the policy
    const handleExportMarkdown = (text, filename) => {
        const converter = new showdown.Converter();
        const md = converter.makeMarkdown ? converter.makeMarkdown(text) : text;
        const blob = new Blob([md], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };
    // Settings import/export
    const handleExportSettings = () => {
        chrome.storage.sync.get(null, (data) => {
            const json = JSON.stringify(data, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'jira_compass_settings.json');
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        });
    };
    const handleImportSettings = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = async (evt) => {
            try {
                const data = JSON.parse(evt.target.result);
                
                // Validate the data structure
                if (!data || typeof data !== 'object') {
                    throw new Error('Invalid settings format');
                }
                
                // Clear the file input for re-upload
                e.target.value = '';
                
                // Use rate-limited storage API
                await storageRateLimiter.safeWrite(data);
                
                // Update all main App component state variables
                if ('apiKey' in data) setApiKey(data.apiKey);
                if ('llmProvider' in data) setLlmProvider(data.llmProvider);
                if ('llmModel' in data) setLlmModel(data.llmModel);
                if ('openAIApiKey' in data) setOpenAIApiKey(data.openAIApiKey);
                if ('claudeApiKey' in data) setClaudeApiKey(data.claudeApiKey);
                if ('ollamaApiKey' in data) setOllamaApiKey(data.ollamaApiKey);
                if ('tokenSize' in data) setTokenSize(data.tokenSize);
                if ('temperature' in data) setTemperature(data.temperature);
                if ('topP' in data) setTopP(data.topP);
                if ('refreshInterval' in data) setRefreshInterval(data.refreshInterval);
                if ('jiraUrl' in data) setJiraUrl(data.jiraUrl);
                if ('jiraEmail' in data) setJiraEmail(data.jiraEmail);
                if ('jiraToken' in data) setJiraToken(data.jiraToken);
                if ('analysisBookmarks' in data) setAnalysisBookmarks(data.analysisBookmarks || []);
                
                log.info('Settings imported successfully');
                alert('Settings imported successfully! All values are now reflected in the UI.');
                
            } catch (err) {
                log.error('Import settings error:', err);
                alert(`Failed to import settings: ${err.message}`);
            }
        };
        
        reader.onerror = () => {
            alert('Failed to read the file.');
        };
        
        reader.readAsText(file);
    };

    const handleCancelAnalysis = () => {
        if (analysisAbortController) {
            analysisAbortController.abort();
            setAnalysisAbortController(null);
        }
        
        // Reset all progress indicators
        setAnalysisProgress(0);
        setBatchProgress({ current: 0, total: 0, currentBatch: 0, totalBatches: 0 });
        setProgressDetails({ stage: 'cancelled', message: 'Analysis cancelled by user' });
        
        // Reset loading states
        setIsLoading({ jql: false, insights: false, filter: false, ticket: false });
        
        // Clear progress after a moment
        setTimeout(() => {
            setProgressDetails({ stage: '', message: '' });
        }, 3000);
    };
    
    // Update cost tracking state
    const updateCostTracking = () => {
        const costs = costTracker.getTotalCosts();
        setTotalCosts(costs);
        setSessionCosts([...costTracker.costs]); // Create a copy for state
    };
    
    // Handle LLM response and extract text/cost
    const handleLLMResponse = (response) => {
        if (response && typeof response === 'object' && response.response !== undefined) {
            // Response includes cost tracking
            updateCostTracking();
            return response.response;
        }
        // Legacy response format (no cost tracking)
        return response;
    };
    
    // Clear cost tracking
    const handleClearCosts = () => {
        costTracker.clear();
        setTotalCosts({ totalTokens: 0, totalCost: 0, callCount: 0 });
        setSessionCosts([]);
    };

    // Epic-specific handlers
    const handleEpicAnalysis = async (epicKey) => {
        if (!epicKey) return;
        
        setIsLoading(prev => ({ ...prev, ticket: true }));
        setAnalysisError('');
        setCurrentEpic(null);
        setEpicChildTickets(null);
        setIsEpicMode(false);
        
        try {
            // Load Jira settings from Chrome storage
            chrome.storage.sync.get(['jiraUrl', 'jiraEmail', 'jiraToken'], async (result) => {
                if (!result.jiraUrl || !result.jiraEmail || !result.jiraToken) {
                    setAnalysisError('Jira settings missing. Please configure them in Settings.');
                    setIsLoading(prev => ({ ...prev, ticket: false }));
                    return;
                }
                
                try {
                    // Fetch the Epic ticket
                    const epicTicket = await fetchJiraTicket({
                        jiraUrl: result.jiraUrl,
                        email: result.jiraEmail,
                        token: result.jiraToken,
                        ticketKey: epicKey
                    });
                    
                    // Check if it's actually an Epic
                    if (!isEpic(epicTicket)) {
                        setAnalysisError(`${epicKey} is not an Epic. Please provide an Epic ticket key.`);
                        setIsLoading(prev => ({ ...prev, ticket: false }));
                        return;
                    }
                    
                    setCurrentEpic(epicTicket);
                    
                    // Fetch child tickets
                    const childTickets = await fetchEpicChildren({
                        jiraUrl: result.jiraUrl,
                        email: result.jiraEmail,
                        token: result.jiraToken,
                        epicKey: epicKey
                    });
                    
                    setEpicChildTickets(childTickets);
                    setIsEpicMode(true);
                    
                    log.debug('Epic analysis completed:', { 
                        epic: epicTicket.key, 
                        childCount: childTickets.length 
                    });
                    
                } catch (error) {
                    log.error('Epic analysis error:', error);
                    if (error instanceof JiraError) {
                        setAnalysisError(error);
                    } else {
                        setAnalysisError(error.message);
                    }
                }
                
                setIsLoading(prev => ({ ...prev, ticket: false }));
            });
            
        } catch (error) {
            log.error('Epic analysis error:', error);
            setAnalysisError(error.message);
            setIsLoading(prev => ({ ...prev, ticket: false }));
        }
    };
    
    const handleRefreshEpic = async () => {
        if (!currentEpic) return;
        await handleEpicAnalysis(currentEpic.key);
    };
    
    const handleAnalyzeEpicChildren = async (childTickets) => {
        if (!childTickets || childTickets.length === 0) return;
        
        setIsLoading(prev => ({ ...prev, filter: true }));
        setAnalysisError('');
        setAnalysisProgress(0);
        
        try {
            // Load LLM settings from Chrome storage
            chrome.storage.sync.get([
                'llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey'
            ], async (result) => {
                console.log('🔍 DEBUG: Loaded LLM settings from storage:', {
                    provider: result.llmProvider,
                    model: result.llmModel,
                    apiKey: result.apiKey ? `${result.apiKey.substring(0, 10)}...` : 'NOT SET',
                    openAIApiKey: result.openAIApiKey ? `${result.openAIApiKey.substring(0, 10)}...` : 'NOT SET',
                    claudeApiKey: result.claudeApiKey ? `${result.claudeApiKey.substring(0, 10)}...` : 'NOT SET'
                });
                
                const llmSettings = {
                    provider: result.llmProvider || 'Gemini',
                    model: result.llmModel,
                    apiKey: result.apiKey,
                    openAIApiKey: result.openAIApiKey,
                    claudeApiKey: result.claudeApiKey,
                };
                
                try {
                    const analyzedTickets = await batchAnalyzeTickets(
                        childTickets.map(ticket => ({
                            key: ticket.key,
                            id: ticket.key,
                            summary: ticket.fields.summary,
                            description: typeof ticket.fields.description === 'string' 
                                ? ticket.fields.description 
                                : (ticket.fields.description?.content 
                                    ? JSON.stringify(ticket.fields.description.content) 
                                    : ''),
                            status: ticket.fields.status?.name || '',
                            priority: ticket.fields.priority?.name || '',
                            created: ticket.fields.created ? new Date(ticket.fields.created).toLocaleDateString() : '',
                            assignee: ticket.fields.assignee?.displayName || 'Unassigned',
                            comments: ''
                        })), 
                        llmSettings,
                        {
                            setAnalysisProgress,
                            setBatchProgress,
                            setProgressDetails
                        },
                        3 // Smaller batch size for Epic children
                    );
                    
                    // Transform results for display
                    const results = analyzedTickets.map(ticket => ({
                        id: ticket.key || ticket.id,
                        summary: ticket.summary,
                        rca: ticket.analysis ? extractRCA(ticket.analysis) : 'Unable to determine',
                        impact: ticket.analysis ? extractImpactFromAnalysis(ticket.analysis, ticket) : 'Unknown',
                        status: ticket.status,
                        priority: ticket.priority,
                        created: ticket.created,
                        assignee: ticket.assignee,
                        analysisStatus: ticket.analysisStatus || 'unknown'
                    }));
                    
                                                safeSetTickets(results);
                    setAnalysisProgress(100);
                    
                    // Reset progress after showing completion
                    setTimeout(() => {
                        setAnalysisProgress(0);
                        setBatchProgress({ current: 0, total: 0, currentBatch: 0, totalBatches: 0 });
                        setProgressDetails({ stage: '', message: '' });
                    }, 5000);
                    
                } catch (error) {
                    log.error('Epic children analysis error:', error);
                    if (error instanceof JiraError) {
                        setAnalysisError(error);
                    } else {
                        setAnalysisError(error.message);
                    }
                    // Reset progress on error
                    setAnalysisProgress(0);
                    setBatchProgress({ current: 0, total: 0, currentBatch: 0, totalBatches: 0 });
                    setProgressDetails({ stage: '', message: '' });
                }
                
                setIsLoading(prev => ({ ...prev, filter: false }));
            });
            
        } catch (error) {
            log.error('Epic children analysis error:', error);
            setAnalysisError(error.message);
            setIsLoading(prev => ({ ...prev, filter: false }));
        }
    };
    
    // Helper functions for Epic analysis
    const extractRCA = (analysis) => {
        if (!analysis || typeof analysis !== 'string') return 'Unable to determine';
        
        // Try to extract structured RCA with improved regex that captures complete sentences
        const rcaMatch = analysis.match(/(?:root cause|rca|cause)[:\s]*([^.!?\n]*(?:[.!?][^.!?\n]*)*?)(?:\.|$)/i);
        if (rcaMatch && rcaMatch[1].trim().length > 0) {
            let rca = rcaMatch[1].trim();
            // Remove trailing punctuation if present
            rca = rca.replace(/[.!?]+$/, '');
            return rca;
        }
        
        // Fallback: look for common RCA patterns
        const patterns = [
            /(?:due to|because of|caused by)[:\s]*([^.!?\n]+)/i,
            /(?:issue|problem)[:\s]*([^.!?\n]+)/i,
            /(?:error|failure)[:\s]*([^.!?\n]+)/i
        ];
        
        for (const pattern of patterns) {
            const match = analysis.match(pattern);
            if (match && match[1].trim().length > 0) {
                return match[1].trim().replace(/[.!?]+$/, '');
            }
        }
        
        // Final fallback: first meaningful sentence
        const sentences = analysis.split(/[.!?]+/).filter(s => s.trim().length > 10);
        if (sentences.length > 0) {
            return sentences[0].trim().slice(0, 150) + (sentences[0].trim().length > 150 ? '...' : '');
        }
        
        return analysis.slice(0, 100) + (analysis.length > 100 ? '...' : '');
    };

    const extractImpactFromAnalysis = (analysis, ticket = {}) => {
        if (!analysis || typeof analysis !== 'string') {
            // If no analysis, try to extract from ticket content
            if (ticket) {
                const ticketContent = [
                    ticket.summary || '',
                    ticket.description || '',
                    (ticket.comments || []).map(c => c.body || '').join(' ')
                ].join(' ').toLowerCase();
                
                if (ticketContent) {
                    return extractImpactFromTicketContent(ticketContent);
                }
            }
            return 'Unknown';
        }
        
        // Clean up the analysis text first
        let cleanAnalysis = analysis
            .replace(/[*_`#]/g, '') // Remove markdown formatting
            .replace(/\s+/g, ' ') // Normalize whitespace
            .trim();
        
        // First, try to extract structured impact
        const structuredMatch = cleanAnalysis.match(/impact:\s*([^.\n]+)/i);
        if (structuredMatch) {
            let impact = structuredMatch[1].trim();
            impact = impact.replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
            
            if (impact.length > 2 && impact.length < 80 && !impact.includes(',')) {
                return impact;
            }
        }
        
        // Try to extract from verbose responses
        const verbosePatterns = [
            /(?:impact area is|impact is|affects?|impacts?)\s+(?:primarily\s+)?([^,.\n]{3,60})/i,
            /(?:area affected|affected area)[:\s]*([^,.\n]{3,60})/i,
            /(?:the impact is on|impacts?)\s+([^,.\n]{3,60})/i,
            /(?:affecting|impacting)\s+([^,.\n]{3,60})/i
        ];
        
        for (const pattern of verbosePatterns) {
            const match = cleanAnalysis.match(pattern);
            if (match && match[1].trim().length > 2) {
                let impact = match[1].trim();
                impact = impact.replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
                if (impact.length > 2 && impact.length < 60) {
                    return impact;
                }
            }
        }
        
        // Extract specific functionality mentions
        const functionalityPattern = /(?:unable to|cannot|can't|fails? to|problem with|issue with)\s+([^,.\n]{5,60})/i;
        const functionalityMatch = cleanAnalysis.match(functionalityPattern);
        if (functionalityMatch) {
            let functionality = functionalityMatch[1].trim();
            functionality = functionality.replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
            if (functionality.length > 4 && functionality.length < 60) {
                return functionality;
            }
        }
        
        // Fallback to content-based extraction
        return extractImpactFromTicketContent(cleanAnalysis);
    };
    
    const extractImpactFromTicketContent = (content) => {
        const lowercaseContent = content.toLowerCase();
        
        // Specific functional areas first
        if (lowercaseContent.match(/\b(unable to login|login|authentication|access denied|permission|sign in|log in)\b/)) {
            return 'User Authentication';
        }
        if (lowercaseContent.match(/\b(unable to add comment|comment|commenting|reply)\b/)) {
            return 'Commenting System';
        }
        if (lowercaseContent.match(/\b(unable to add attachment|attachment|file upload|upload|download)\b/)) {
            return 'File Management';
        }
        if (lowercaseContent.match(/\b(application not accessible|app not accessible|service unavailable|site down)\b/)) {
            return 'Application Access';
        }
        if (lowercaseContent.match(/\b(search|sorting|filter|navigation|menu)\b/)) {
            return 'Search & Navigation';
        }
        if (lowercaseContent.match(/\b(notification|email|alert|reminder)\b/)) {
            return 'Notification System';
        }
        if (lowercaseContent.match(/\b(report|dashboard|analytics|chart|graph)\b/)) {
            return 'Reporting & Analytics';
        }
        if (lowercaseContent.match(/\b(integration|api|sync|webhook|third.party)\b/)) {
            return 'System Integration';
        }
        if (lowercaseContent.match(/\b(workflow|approval|status|transition)\b/)) {
            return 'Workflow Management';
        }
        if (lowercaseContent.match(/\b(export|import|backup|restore)\b/)) {
            return 'Data Export/Import';
        }
        if (lowercaseContent.match(/\b(mobile|responsive|tablet|phone)\b/)) {
            return 'Mobile Experience';
        }
        if (lowercaseContent.match(/\b(configuration|settings|preferences|admin)\b/)) {
            return 'System Configuration';
        }
        
        // General categories as fallback
        if (lowercaseContent.match(/\b(user experience|ux|ui|interface|usability|display)\b/)) {
            return 'User Interface';
        }
        if (lowercaseContent.match(/\b(performance|speed|slow|timeout|loading|lag)\b/)) {
            return 'System Performance';
        }
        if (lowercaseContent.match(/\b(security|auth|authorization|access control|vulnerability)\b/)) {
            return 'Security';
        }
        if (lowercaseContent.match(/\b(data|database|storage|corruption|integrity|loss)\b/)) {
            return 'Data Management';
        }
        if (lowercaseContent.match(/\b(backend|api|server|service|system|infrastructure)\b/)) {
            return 'Backend Systems';
        }
        if (lowercaseContent.match(/\b(frontend|client|browser|rendering|css|javascript)\b/)) {
            return 'Frontend Systems';
        }
        
        return 'General';
    };
    


    // LLM batching
    const batchAnalyzeTickets = async (tickets, llmSettings, progressCallbacks = {}, batchSize = 5) => {
        const { 
            setAnalysisProgress: setProgress = () => {}, 
            setBatchProgress: setBatch = () => {}, 
            setProgressDetails: setDetails = () => {} 
        } = progressCallbacks;
        
        // PRIORITY 2 FIX: Enhanced input validation
        if (!tickets || !Array.isArray(tickets) || tickets.length === 0) {
            log.error('Invalid tickets input for batch analysis', { tickets });
            throw new JiraError('No valid tickets provided for analysis', ERROR_TYPES.INVALID_INPUT);
        }
        
        // Validate tickets data
        const validTickets = validateTicketsArray(tickets);
        if (validTickets.length === 0) {
            throw new JiraError('No valid tickets found after validation', ERROR_TYPES.INVALID_INPUT);
        }
        
        // Validate LLM settings
        if (!llmSettings || typeof llmSettings !== 'object') {
            log.error('Invalid LLM settings for batch analysis', { llmSettings });
            throw new JiraError('Invalid LLM configuration', ERROR_TYPES.INVALID_INPUT);
        }
        
        log.debug('Starting batch analysis', { ticketCount: validTickets.length, batchSize });
        
        // Initialize progress tracking
        const totalTickets = validTickets.length;
        const batches = [];
        for (let i = 0; i < totalTickets; i += batchSize) {
            batches.push(validTickets.slice(i, i + batchSize));
        }
        
        setBatch({ current: 0, total: totalTickets, currentBatch: 0, totalBatches: batches.length });
        setDetails({ stage: 'initializing', message: 'Preparing batch analysis...' });
        
        let results = [];
        let processedCount = 0;
        const failedTickets = [];
        
        try {
            for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
                const batch = batches[batchIndex];
                
                // Update batch progress
                setBatch(prev => ({ ...prev, currentBatch: batchIndex + 1 }));
                setDetails({ 
                    stage: 'processing', 
                    message: `Processing batch ${batchIndex + 1} of ${batches.length} (${batch.length} tickets)...` 
                });
                
                // Process batch with retry logic
                const batchResults = await Promise.allSettled(
                    batch.map(async (ticket, ticketIndex) => {
                        try {
                            const globalIndex = batchIndex * batchSize + ticketIndex;
                            setDetails(prev => ({ 
                                ...prev, 
                                message: `Analyzing ticket ${ticket.key || ticket.id} (${globalIndex + 1}/${totalTickets})...` 
                            }));
                            
                            const prompt = `As a senior software engineer and technical lead, analyze this Jira ticket to provide actionable insights that will help prevent similar issues and improve team efficiency.

TICKET DETAILS:
Title: ${ticket.summary || 'N/A'}
Description: ${(ticket.description || 'No description').slice(0, 500)}
Status: ${ticket.status || 'N/A'}
Priority: ${ticket.priority || 'N/A'}
Assignee: ${ticket.assignee || 'Unassigned'}

ANALYSIS REQUIREMENTS:
- Identify the most likely root cause based on available information
- Categorize impact area using functional categories (Authentication, Commenting, File Management, Application Access, Search & Navigation, Data Processing, UI/UX, Integration, Performance, Security)
- Consider technical debt, code quality, and process gaps
- Suggest preventive measures, not just fixes

RESPONSE FORMAT:
Root Cause: [Specific technical or process cause - be precise and actionable]
Impact: [Functional area affected - use specific categories like "Authentication", "File Management", etc.]

Technical Assessment:
- [Key technical issue or gap identified]
- [Code quality or architectural concern if applicable]

Prevention Strategy:
- [Specific action to prevent recurrence]
- [Process or technical improvement needed]

Keep response under 200 words. Focus on actionable insights that improve code quality and prevent similar issues.`;
                            
                            const llmResult = await callLLM(prompt, llmSettings);
                            
                            // PRIORITY 2 FIX: Validate LLM response
                            const responseValidation = validateLLMResponse(llmResult);
                            if (!responseValidation.isValid) {
                                throw new Error(`LLM response validation failed: ${responseValidation.error}`);
                            }
                            
                            // Handle response with potential cost tracking
                            const analysis = typeof llmResult === 'object' && llmResult.response !== undefined 
                                ? llmResult.response 
                                : llmResult;
                            
                            // Update individual ticket progress
                            processedCount++;
                            setBatch(prev => ({ ...prev, current: processedCount }));
                            setProgress(Math.round((processedCount / totalTickets) * 100));
                            
                            return {
                                ...ticket,
                                analysis: analysis || 'Analysis failed',
                                analysisStatus: analysis ? 'success' : 'failed',
                                rca: analysis ? extractRCA(analysis) : 'Unable to determine',
                                impact: analysis ? extractImpactFromAnalysis(analysis, ticket) : 'Unknown'
                            };
                            
                        } catch (error) {
                            log.error('Ticket analysis failed:', error, { ticket: ticket.key || ticket.id });
                            processedCount++;
                            setBatch(prev => ({ ...prev, current: processedCount }));
                            setProgress(Math.round((processedCount / totalTickets) * 100));
                            
                            failedTickets.push({ ticket: ticket.key || ticket.id, error: error.message });
                            return {
                                ...ticket,
                                analysis: `Analysis failed: ${error.message}`,
                                analysisStatus: 'failed'
                            };
                        }
                    })
                );
                
                // Process batch results
                const batchTickets = batchResults.map(result => 
                    result.status === 'fulfilled' ? result.value : result.reason
                );
                results = results.concat(batchTickets);
                
                // Add small delay between batches to avoid rate limiting
                if (batchIndex < batches.length - 1) {
                    setDetails(prev => ({ 
                        ...prev, 
                        message: 'Waiting before next batch to avoid rate limits...' 
                    }));
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }
            
            // Final progress update
            setDetails({ 
                stage: 'complete', 
                message: `Analysis complete! Processed ${processedCount} tickets${failedTickets.length > 0 ? ` (${failedTickets.length} failed)` : ''}` 
            });
            
            if (failedTickets.length > 0) {
                log.warn('Some tickets failed analysis:', failedTickets);
            }
            
            log.debug('Batch analysis completed', { 
                total: totalTickets, 
                processed: processedCount, 
                failed: failedTickets.length 
            });
            
            return results;
            
        } catch (error) {
            log.error('Batch analysis error:', error);
            setDetails({ 
                stage: 'error', 
                message: `Batch analysis failed: ${error.message}` 
            });
            throw error;
        }
    };

    // Detect if we're in pop-out mode (wider window)
            const isPopoutMode = window.innerWidth >= 3500; // Updated for 3x wider pop-out window
    
    // PRIORITY 2 FIX: Use optimized tickets for better performance
    const optimizedTickets = useMemo(() => optimizeTicketsForRendering(tickets), [tickets]);

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900">
            <Header onToggleSettings={() => setIsSettingsOpen(true)} />
            {isPopoutMode ? (
                // Pop-out layout: Two-column design for better space utilization
                <div className="flex h-[calc(100vh-4rem)]">
                    {/* Main Content Column */}
                    <main className="flex-1 px-8 py-6 overflow-y-auto max-w-[calc(100%-400px)]">
                        <div className="flex justify-end mb-4 space-x-4">
                            <button onClick={handlePopout} className="bg-slate-200 px-3 py-1.5 rounded text-xs font-semibold hover:bg-slate-300">Pop-out</button>
                            <button onClick={handleExportSettings} className="bg-slate-200 px-3 py-1.5 rounded text-xs font-semibold hover:bg-slate-300">Export Settings</button>
                            <label className="bg-slate-200 px-3 py-1.5 rounded text-xs font-semibold hover:bg-slate-300 cursor-pointer">
                                Import Settings
                                <input type="file" className="hidden" onChange={handleImportSettings} accept=".json" />
                            </label>
                        </div>
                        
                        <MainAnalysis 
                            setGeneratedJql={setGeneratedJql}
                            generatedJql={generatedJql}
                            isLoading={isLoading}
                            setIsLoading={setIsLoading}
                            apiKey={apiKey}
                            setTickets={safeSetTickets}
                            analysisError={analysisError}
                            setAnalysisError={setAnalysisError}
                            batchAnalyzeTickets={batchAnalyzeTickets}
                            progressCallbacks={{
                                setAnalysisProgress,
                                setBatchProgress,
                                setProgressDetails
                            }}
                            onEpicAnalysis={handleEpicAnalysis}
                            analysisProgress={analysisProgress}
                            progressDetails={progressDetails}
                        />
                        
                        {isEpicMode && currentEpic && (
                            <EpicDashboard
                                epic={currentEpic}
                                childTickets={epicChildTickets}
                                isLoading={isLoading.ticket}
                                onRefresh={handleRefreshEpic}
                                onAnalyzeChildren={handleAnalyzeEpicChildren}
                            />
                        )}
                        
                        <CostAnalysis
                            totalCosts={totalCosts}
                            sessionCosts={sessionCosts}
                            onClearCosts={handleClearCosts}
                        />
                        
                        {analysisError && (
                            <ErrorDisplay 
                                error={analysisError instanceof JiraError ? analysisError : new JiraError(analysisError, ERROR_TYPES.UNKNOWN)} 
                                onRetry={() => {
                                    setAnalysisError('');
                                    // Retry last action - could be analyze, generate JQL, etc.
                                }} 
                            />
                        )}
                        
                        {storageQuotaError && (
                            <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg">
                                <div className="flex items-center gap-2 mb-2">
                                    <div className="w-5 h-5 text-red-600">🚫</div>
                                    <h3 className="font-semibold text-red-800">Storage Quota Exceeded</h3>
                                </div>
                                <p className="text-red-700 text-sm mb-3">{storageQuotaError}</p>
                                
                                {/* Quota Status Display */}
                                <div className="mb-3 p-3 bg-white rounded border text-xs">
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <div className="text-gray-500 mb-1">Recent (1 minute):</div>
                                            <div className="flex items-center gap-2">
                                                <span className={`font-mono ${storageRateLimiter.getQuotaStatus().recentOps >= 40 ? 'text-red-600 font-bold' : 'text-gray-700'}`}>
                                                    {storageRateLimiter.getQuotaStatus().recentOps}/50
                                                </span>
                                                <div className="flex-1 bg-gray-200 rounded-full h-2">
                                                    <div 
                                                        className={`h-2 rounded-full ${storageRateLimiter.getQuotaStatus().recentOps >= 40 ? 'bg-red-500' : 'bg-blue-500'}`}
                                                        style={{ width: `${(storageRateLimiter.getQuotaStatus().recentOps / 50) * 100}%` }}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                        <div>
                                            <div className="text-gray-500 mb-1">Hourly:</div>
                                            <div className="flex items-center gap-2">
                                                <span className={`font-mono ${storageRateLimiter.getQuotaStatus().hourlyOps >= 600 ? 'text-red-600 font-bold' : 'text-gray-700'}`}>
                                                    {storageRateLimiter.getQuotaStatus().hourlyOps}/800
                                                </span>
                                                <div className="flex-1 bg-gray-200 rounded-full h-2">
                                                    <div 
                                                        className={`h-2 rounded-full ${storageRateLimiter.getQuotaStatus().hourlyOps >= 600 ? 'bg-red-500' : 'bg-blue-500'}`}
                                                        style={{ width: `${(storageRateLimiter.getQuotaStatus().hourlyOps / 800) * 100}%` }}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                
                                <div className="flex gap-2 flex-wrap">
                                    <button 
                                        onClick={() => setStorageQuotaError('')} 
                                        className="px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm rounded font-medium"
                                    >
                                        Dismiss
                                    </button>
                                    <button 
                                        onClick={() => {
                                            storageRateLimiter.resetQuota();
                                            setStorageQuotaError('');
                                            console.log('Storage quota manually reset - this should only be used if the counter is incorrect');
                                        }} 
                                        className="px-3 py-1 bg-orange-100 hover:bg-orange-200 text-orange-700 text-sm rounded font-medium"
                                        title="Emergency reset - use only if you're sure the quota counter is wrong"
                                    >
                                        Reset Counter
                                    </button>
                                    <button 
                                        onClick={() => {
                                            setStorageQuotaError('');
                                            handleClearCosts(); // Clear cost history to reduce storage usage
                                        }} 
                                        className="px-3 py-1 bg-blue-100 hover:bg-blue-200 text-blue-700 text-sm rounded font-medium"
                                    >
                                        Clear Cost History
                                    </button>
                                </div>
                            </div>
                        )}
                        
                        {tickets.length > 0 && (
                            <>
                                <div className="mt-6">
                                    <VisualReports
                                        tickets={tickets}
                                        rcaData={showRCA ? rcaData : []}
                                        priorityData={showPriority ? priorityData : []}
                                        trendData={showTrend ? trendData : []}
                                        burndownData={showBurndown ? burndownData : []}
                                        aiSuggestions={aiSuggestions}
                                        setAiSuggestions={setAiSuggestions}
                                        isLoading={isLoading}
                                        setIsLoading={setIsLoading}
                                        apiKey={apiKey}
                                        llmProvider={llmProvider}
                                        llmModel={llmModel}
                                        openAIApiKey={openAIApiKey}
                                        claudeApiKey={claudeApiKey}
                                        ollamaApiKey={ollamaApiKey}
                                        analysisError={analysisError}
                                        setAnalysisError={setAnalysisError}
                                        onCopySuggestions={() => handleCopyToClipboard(aiSuggestions.join('\n'))}
                                        onExportSuggestions={() => handleExportJSON(aiSuggestions, 'jira_insights.json')}
                                        onShareSuggestions={() => handleShare(aiSuggestions)}
                                    />
                                </div>
                                {/* Analysis Results table for all types of analysis */}
                                <div className="mt-6">
                                                                    <ResultsTable
                                    tickets={paginatedTickets.length > 0 ? paginatedTickets : tickets}
                                    setTickets={setTickets}
                                    requestSort={requestSort}
                                    getClassNamesFor={getClassNamesFor}
                                    isLoading={isLoading}
                                    setIsLoading={setIsLoading}
                                    apiKey={apiKey}
                                    selectedTicketIds={selectedTicketIds}
                                    onSelectTicket={setSelectedTicketIds}
                                    onSelectAllTickets={setSelectedTicketIds}
                                    ListComponent={List}
                                    rowsPerPage={rowsPerPage}
                                    page={page}
                                    setPage={setPage}
                                    setRowsPerPage={setRowsPerPage}
                                    totalRows={sortedTickets.length > 0 ? sortedTickets.length : tickets.length}
                                    analysisError={analysisError}
                                    setAnalysisError={setAnalysisError}
                                />
                                </div>
                            </>
                        )}
                    </main>
                    
                    {/* Settings Sidebar - Always visible in pop-out mode */}
                    <aside className="w-[400px] bg-white border-l border-slate-200 overflow-y-auto">
                        <SettingsPanel
                            isOpen={true}
                            onClose={() => {}} // No-op in pop-out mode
                            apiKey={apiKey}
                            setApiKey={handleApiKeyChange}
                            llmProvider={llmProvider}
                            setLlmProvider={setLlmProvider}
                            llmModel={llmModel}
                            setLlmModel={setLlmModel}
                            openAIApiKey={openAIApiKey}
                            setOpenAIApiKey={setOpenAIApiKey}
                            claudeApiKey={claudeApiKey}
                            setClaudeApiKey={setClaudeApiKey}
                            ollamaApiKey={ollamaApiKey}
                            setOllamaApiKey={setOllamaApiKey}
                            tokenSize={tokenSize}
                            setTokenSize={setTokenSize}
                            temperature={temperature}
                            setTemperature={setTemperature}
                            topP={topP}
                            setTopP={setTopP}
                            refreshInterval={refreshInterval}
                            setRefreshInterval={setRefreshInterval}
                            jiraUrl={jiraUrl}
                            setJiraUrl={setJiraUrl}
                            jiraEmail={jiraEmail}
                            setJiraEmail={setJiraEmail}
                            jiraToken={jiraToken}
                            setJiraToken={setJiraToken}
                        />
                    </aside>
                </div>
            ) : (
                // Regular popup layout: Current design for small popup
                <main className="max-w-none mx-auto px-4 sm:px-6 lg:px-8 py-8">
                <div className="flex justify-end mb-4 space-x-4">
                    <button onClick={handlePopout} className="bg-slate-200 px-3 py-1.5 rounded text-xs font-semibold hover:bg-slate-300">Pop-out</button>
                    <button onClick={handleExportSettings} className="bg-slate-200 px-3 py-1.5 rounded text-xs font-semibold hover:bg-slate-300">Export Settings</button>
                    <label className="bg-slate-200 px-3 py-1.5 rounded text-xs font-semibold hover:bg-slate-300 cursor-pointer">
                        Import Settings
                        <input type="file" className="hidden" onChange={handleImportSettings} accept=".json" />
                    </label>
                </div>
                
                                    <MainAnalysis 
                        setGeneratedJql={setGeneratedJql}
                        generatedJql={generatedJql}
                        isLoading={isLoading}
                        setIsLoading={setIsLoading}
                        apiKey={apiKey}
                        setTickets={safeSetTickets}
                        analysisError={analysisError}
                        setAnalysisError={setAnalysisError}
                        batchAnalyzeTickets={batchAnalyzeTickets}
                        progressCallbacks={{
                            setAnalysisProgress,
                            setBatchProgress,
                            setProgressDetails
                        }}
                        onEpicAnalysis={handleEpicAnalysis}
                        analysisProgress={analysisProgress}
                        progressDetails={progressDetails}
                    />
                
                {isEpicMode && currentEpic && (
                    <EpicDashboard
                        epic={currentEpic}
                        childTickets={epicChildTickets}
                        isLoading={isLoading.ticket}
                        onRefresh={handleRefreshEpic}
                        onAnalyzeChildren={handleAnalyzeEpicChildren}
                    />
                )}
                
                <CostAnalysis
                    totalCosts={totalCosts}
                    sessionCosts={sessionCosts}
                    onClearCosts={handleClearCosts}
                />
                
                {analysisError && (
                    <ErrorDisplay 
                        error={analysisError instanceof JiraError ? analysisError : new JiraError(analysisError, ERROR_TYPES.UNKNOWN)} 
                        onRetry={() => {
                            setAnalysisError('');
                            // Retry last action - could be analyze, generate JQL, etc.
                        }} 
                    />
                )}
                
                {storageQuotaError && (
                    <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg">
                        <div className="flex items-center gap-2 mb-2">
                            <div className="w-5 h-5 text-red-600">🚫</div>
                            <h3 className="font-semibold text-red-800">Storage Quota Exceeded</h3>
                        </div>
                        <p className="text-red-700 text-sm mb-3">{storageQuotaError}</p>
                        
                        {/* Quota Status Display */}
                        <div className="mb-3 p-3 bg-white rounded border text-xs">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <div className="text-gray-500 mb-1">Recent (1 minute):</div>
                                    <div className="flex items-center gap-2">
                                        <span className={`font-mono ${storageRateLimiter.getQuotaStatus().recentOps >= 40 ? 'text-red-600 font-bold' : 'text-gray-700'}`}>
                                            {storageRateLimiter.getQuotaStatus().recentOps}/50
                                        </span>
                                        <div className="flex-1 bg-gray-200 rounded-full h-2">
                                            <div 
                                                className={`h-2 rounded-full ${storageRateLimiter.getQuotaStatus().recentOps >= 40 ? 'bg-red-500' : 'bg-blue-500'}`}
                                                style={{ width: `${(storageRateLimiter.getQuotaStatus().recentOps / 50) * 100}%` }}
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div>
                                    <div className="text-gray-500 mb-1">Hourly:</div>
                                    <div className="flex items-center gap-2">
                                        <span className={`font-mono ${storageRateLimiter.getQuotaStatus().hourlyOps >= 600 ? 'text-red-600 font-bold' : 'text-gray-700'}`}>
                                            {storageRateLimiter.getQuotaStatus().hourlyOps}/800
                                        </span>
                                        <div className="flex-1 bg-gray-200 rounded-full h-2">
                                            <div 
                                                className={`h-2 rounded-full ${storageRateLimiter.getQuotaStatus().hourlyOps >= 600 ? 'bg-red-500' : 'bg-blue-500'}`}
                                                style={{ width: `${(storageRateLimiter.getQuotaStatus().hourlyOps / 800) * 100}%` }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        
                        <div className="flex gap-2 flex-wrap">
                            <button 
                                onClick={() => setStorageQuotaError('')} 
                                className="px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm rounded font-medium"
                            >
                                Dismiss
                            </button>
                            <button 
                                onClick={() => {
                                    storageRateLimiter.resetQuota();
                                    setStorageQuotaError('');
                                    console.log('Storage quota manually reset - this should only be used if the counter is incorrect');
                                }} 
                                className="px-3 py-1 bg-orange-100 hover:bg-orange-200 text-orange-700 text-sm rounded font-medium"
                                title="Emergency reset - use only if you're sure the quota counter is wrong"
                            >
                                Reset Counter
                            </button>
                            <button 
                                onClick={() => {
                                    setStorageQuotaError('');
                                    handleClearCosts(); // Clear cost history to reduce storage usage
                                }} 
                                className="px-3 py-1 bg-blue-100 hover:bg-blue-200 text-blue-700 text-sm rounded font-medium"
                            >
                                Clear Cost History
                            </button>
                        </div>
                    </div>
                )}
                
                {tickets.length > 0 && (
                    <>
                        <div className="mt-6">
                            <VisualReports
                                tickets={tickets}
                                rcaData={showRCA ? rcaData : []}
                                priorityData={showPriority ? priorityData : []}
                                trendData={showTrend ? trendData : []}
                                burndownData={showBurndown ? burndownData : []}
                                aiSuggestions={aiSuggestions}
                                setAiSuggestions={setAiSuggestions}
                                isLoading={isLoading}
                                setIsLoading={setIsLoading}
                                apiKey={apiKey}
                                llmProvider={llmProvider}
                                llmModel={llmModel}
                                openAIApiKey={openAIApiKey}
                                claudeApiKey={claudeApiKey}
                                ollamaApiKey={ollamaApiKey}
                                analysisError={analysisError}
                                setAnalysisError={setAnalysisError}
                                onCopySuggestions={() => handleCopyToClipboard(aiSuggestions.join('\n'))}
                                onExportSuggestions={() => handleExportJSON(aiSuggestions, 'jira_insights.json')}
                                onShareSuggestions={() => handleShare(aiSuggestions)}
                            />
                        </div>
                        {/* Analysis Results table for all types of analysis */}
                        <div className="mt-6">
                            <ResultsTable
                                tickets={paginatedTickets.length > 0 ? paginatedTickets : tickets}
                                setTickets={setTickets}
                                requestSort={requestSort}
                                getClassNamesFor={getClassNamesFor}
                                isLoading={isLoading}
                                setIsLoading={setIsLoading}
                                apiKey={apiKey}
                                selectedTicketIds={selectedTicketIds}
                                onSelectTicket={setSelectedTicketIds}
                                onSelectAllTickets={setSelectedTicketIds}
                                ListComponent={List}
                                rowsPerPage={rowsPerPage}
                                page={page}
                                setPage={setPage}
                                setRowsPerPage={setRowsPerPage}
                                totalRows={sortedTickets.length > 0 ? sortedTickets.length : tickets.length}
                                analysisError={analysisError}
                                setAnalysisError={setAnalysisError}
                            />
                        </div>
                    </>
                )}
                
                <SettingsPanel
                    isOpen={isSettingsOpen}
                    onClose={() => setIsSettingsOpen(false)}
                    apiKey={apiKey}
                    setApiKey={handleApiKeyChange}
                    llmProvider={llmProvider}
                    setLlmProvider={setLlmProvider}
                    llmModel={llmModel}
                    setLlmModel={setLlmModel}
                    openAIApiKey={openAIApiKey}
                    setOpenAIApiKey={setOpenAIApiKey}
                    claudeApiKey={claudeApiKey}
                    setClaudeApiKey={setClaudeApiKey}
                    ollamaApiKey={ollamaApiKey}
                    setOllamaApiKey={setOllamaApiKey}
                    tokenSize={tokenSize}
                    setTokenSize={setTokenSize}
                    temperature={temperature}
                    setTemperature={setTemperature}
                    topP={topP}
                    setTopP={setTopP}
                    refreshInterval={refreshInterval}
                    setRefreshInterval={setRefreshInterval}
                    jiraUrl={jiraUrl}
                    setJiraUrl={setJiraUrl}
                    jiraEmail={jiraEmail}
                    setJiraEmail={setJiraEmail}
                    jiraToken={jiraToken}
                    setJiraToken={setJiraToken}
                />
                </main>
            )}
            
            {/* Progress indicator for both layouts */}
            {(isLoading.filter || isLoading.ticket || (analysisProgress > 0 && analysisProgress < 100)) && (
                <LoadingOverlay 
                    message="Analyzing tickets..." 
                    progress={analysisProgress}
                    progressDetails={progressDetails}
                />
            )}
        </div>
    );
}

// --- API Helper ---
async function callLLM(prompt, options = {}) {
    // options: { provider, model, apiKey, openAIApiKey, claudeApiKey, ollamaApiKey, isJson, trackCost }
    const { provider, model, apiKey, openAIApiKey, claudeApiKey, ollamaApiKey, isJson, trackCost = true } = options;
    
    // PRIORITY 2 FIX: Enhanced input validation for LLM calls
    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
        log.error('Invalid prompt for LLM call', { prompt });
        throw new JiraError('Invalid or empty prompt provided', ERROR_TYPES.INVALID_INPUT);
    }
    
    if (!provider || typeof provider !== 'string') {
        log.error('Invalid provider for LLM call', { provider });
        throw new JiraError('Invalid LLM provider specified', ERROR_TYPES.INVALID_INPUT);
    }
    
    const inputTokens = costTracker.estimateTokens(prompt);
    if (provider === 'Gemini') {
        if (!apiKey) {
            console.error("Gemini API key is missing. Please set it in the settings panel.");
            return null;
        }
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;
        const payload = {
            contents: [{ role: "user", parts: [{ text: prompt }] }],
        };
        if (isJson) {
            payload.generationConfig = {
                responseMimeType: "application/json",
                responseSchema: {
                    type: "OBJECT",
                    properties: {
                        rca: { type: "STRING" },
                        impact: { type: "STRING" },
                    },
                    required: ["rca", "impact"],
                },
            };
        }
        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (!response.ok) {
                const errorBody = await response.text();
                throw new Error(`API call failed with status: ${response.status}. Body: ${errorBody}`);
            }
            const result = await response.json();
            if (result.candidates && result.candidates.length > 0) {
                const content = result.candidates[0].content;
                if (content.parts && content.parts.length > 0) {
                    const text = content.parts[0].text;
                    const responseText = isJson ? JSON.parse(text) : text;
                    
                    // Track cost if enabled
                    if (trackCost) {
                        const outputTokens = costTracker.estimateTokens(typeof responseText === 'string' ? responseText : JSON.stringify(responseText));
                        const costEntry = costTracker.addCost(provider, model || 'gemini-2.0-flash', inputTokens, outputTokens, prompt, typeof responseText === 'string' ? responseText : JSON.stringify(responseText));
                        
                        // Return response with cost info
                        return {
                            response: responseText,
                            cost: costEntry
                        };
                    }
                    
                    return responseText;
                }
            }
            throw new Error("Invalid response structure from API");
        } catch (error) {
            log.error("Gemini API call error:", error);
            // PRIORITY 2 FIX: Better error handling with specific error types
            if (error.message.includes('API_KEY_INVALID')) {
                throw new JiraError('Invalid Gemini API key', ERROR_TYPES.AUTH_ERROR, { provider: 'Gemini' });
            } else if (error.message.includes('QUOTA_EXCEEDED')) {
                throw new JiraError('Gemini API quota exceeded', ERROR_TYPES.RATE_LIMIT, { provider: 'Gemini' });
            } else if (error.message.includes('NetworkError') || error.message.includes('fetch')) {
                throw new JiraError('Network error connecting to Gemini API', ERROR_TYPES.NETWORK_ERROR, { provider: 'Gemini' });
            } else {
                throw new JiraError(`Gemini API error: ${error.message}`, ERROR_TYPES.LLM_ERROR, { provider: 'Gemini', originalError: error });
            }
        }
    } else if (provider === 'OpenAI') {
        if (!openAIApiKey) {
            console.error("OpenAI API key is missing. Please set it in the settings panel.");
            return null;
        }
        const apiUrl = 'https://api.openai.com/v1/chat/completions';
        const payload = {
            model: model || 'gpt-4o',
            messages: [{ role: "user", content: prompt }],
            temperature: 0.2,
            max_tokens: 8000,
        };
        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${openAIApiKey}`,
                },
                body: JSON.stringify(payload),
            });
            if (!response.ok) {
                const errorBody = await response.text();
                throw new Error(`OpenAI API call failed with status: ${response.status}. Body: ${errorBody}`);
            }
            const result = await response.json();
            if (result.choices && result.choices.length > 0) {
                const responseText = result.choices[0].message.content.trim();
                
                // Track cost if enabled
                if (trackCost) {
                    // Use actual token counts from API response if available, otherwise estimate
                    const actualInputTokens = result.usage?.prompt_tokens || inputTokens;
                    const actualOutputTokens = result.usage?.completion_tokens || costTracker.estimateTokens(responseText);
                    const costEntry = costTracker.addCost(provider, model || 'gpt-4o', actualInputTokens, actualOutputTokens, prompt, responseText);
                    
                    // Return response with cost info
                    return {
                        response: responseText,
                        cost: costEntry
                    };
                }
                
                return responseText;
            }
            throw new Error("Invalid response structure from OpenAI API");
        } catch (error) {
            log.error("OpenAI API call error:", error);
            // PRIORITY 2 FIX: Better error handling with specific error types
            if (error.message.includes('401') || error.message.includes('Unauthorized')) {
                throw new JiraError('Invalid OpenAI API key', ERROR_TYPES.AUTH_ERROR, { provider: 'OpenAI' });
            } else if (error.message.includes('429') || error.message.includes('rate limit')) {
                throw new JiraError('OpenAI API rate limit exceeded', ERROR_TYPES.RATE_LIMIT, { provider: 'OpenAI' });
            } else if (error.message.includes('NetworkError') || error.message.includes('fetch')) {
                throw new JiraError('Network error connecting to OpenAI API', ERROR_TYPES.NETWORK_ERROR, { provider: 'OpenAI' });
            } else {
                throw new JiraError(`OpenAI API error: ${error.message}`, ERROR_TYPES.LLM_ERROR, { provider: 'OpenAI', originalError: error });
            }
        }
    } else if (provider === 'Claude') {
        if (!claudeApiKey) {
            console.error("Claude API key is missing. Please set it in the settings panel.");
            return null;
        }
        const apiUrl = 'https://api.anthropic.com/v1/messages';
        const payload = {
            model: model || 'claude-3.7',
            max_tokens: 8000,
            messages: [
                { role: "user", content: prompt }
            ]
        };
        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'x-api-key': claudeApiKey,
                    'anthropic-version': '2023-06-01',
                    'content-type': 'application/json',
                },
                body: JSON.stringify(payload),
            });
            if (!response.ok) {
                const errorBody = await response.text();
                throw new Error(`Claude API call failed with status: ${response.status}. Body: ${errorBody}`);
            }
            const result = await response.json();
            if (result.content && Array.isArray(result.content) && result.content.length > 0) {
                // Claude returns an array of content blocks
                const responseText = result.content.map(block => block.text).join(' ').trim();
                
                // Track cost if enabled
                if (trackCost) {
                    // Use actual token counts from API response if available, otherwise estimate
                    const actualInputTokens = result.usage?.input_tokens || inputTokens;
                    const actualOutputTokens = result.usage?.output_tokens || costTracker.estimateTokens(responseText);
                    const costEntry = costTracker.addCost(provider, model || 'claude-3-5-sonnet-20241022', actualInputTokens, actualOutputTokens, prompt, responseText);
                    
                    // Return response with cost info
                    return {
                        response: responseText,
                        cost: costEntry
                    };
                }
                
                return responseText;
            }
            throw new Error("Invalid response structure from Claude API");
        } catch (error) {
            console.error("Claude API call error:", error);
            return null;
        }

    } else if (provider === 'Ollama') {
        // Ollama local LLM (http://localhost:11434/api/generate)
        try {
            const response = await fetch('http://localhost:11434/api/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt, model: model || 'llama3', stream: false })
            });
            if (!response.ok) throw new Error('Ollama API error');
            const result = await response.json();
            const responseText = result.response || result.text || JSON.stringify(result);
            
            // Track cost if enabled (local models are free)
            if (trackCost) {
                const outputTokens = costTracker.estimateTokens(responseText);
                const costEntry = costTracker.addCost(provider, model || 'llama3', inputTokens, outputTokens, prompt, responseText);
                
                return {
                    response: responseText,
                    cost: costEntry
                };
            }
            
            return responseText;
        } catch (e) {
            console.error('Ollama API error', e);
            return null;
        }
    }
    return null;
}

// --- Jira API Helper ---
async function fetchJiraTickets({ jiraUrl, email, token, jql }) {
    if (!jiraUrl || !email || !token) {
        throw new Error('Jira URL, email, or token missing in settings.');
    }
    
    // Check cache first
    const cacheKey = `tickets_${jql}`;
    const cached = simpleCache.get(cacheKey);
    if (cached) {
        log.debug('Using cached tickets');
        return cached;
    }
    
    // Normalize URL
    const normalizedUrl = jiraUrl.replace(/\/$/, '');
    const apiUrl = `${normalizedUrl}/rest/api/3/search`;
    
    try {
        const response = await fetch(
            apiUrl + '?jql=' + encodeURIComponent(jql) + 
            '&fields=summary,description,comment,status,priority,created,assignee' +
            '&maxResults=100', // Add pagination limit
            {
                headers: {
                    'Authorization': 'Basic ' + btoa(`${email}:${token}`),
                    'Accept': 'application/json',
                    'Content-Type': 'application/json',
                },
                mode: 'cors',
            }
        );
        
        if (!response.ok) {
            const errorBody = await response.text();
            let errorMessage = `Jira API error: ${response.status}`;
            
            try {
                const errorJson = JSON.parse(errorBody);
                errorMessage = errorJson.errorMessages?.join(', ') || errorMessage;
            } catch (e) {
                errorMessage += ` - ${errorBody}`;
            }
            
            if (response.status === 401) {
                throw new JiraError(
                    'Authentication failed. Please check your email and API token.',
                    ERROR_TYPES.AUTH,
                    { status: 401 }
                );
            } else if (response.status === 403) {
                throw new JiraError(
                    'Permission denied. Please check your Jira permissions.',
                    ERROR_TYPES.PERMISSION,
                    { status: 403 }
                );
            } else if (response.status === 429) {
                throw new JiraError(
                    'API rate limit exceeded. Please try again later.',
                    ERROR_TYPES.API_LIMIT,
                    { status: 429 }
                );
            }
            
            throw new JiraError(errorMessage, ERROR_TYPES.UNKNOWN, { status: response.status });
        }
        
        const data = await response.json();
        const issues = data.issues || [];
        
        // Cache the results
        simpleCache.set(cacheKey, issues);
        
        return issues;
    } catch (error) {
        if (error.message.includes('Failed to fetch')) {
            throw new JiraError(
                'Unable to connect to Jira. Please check your URL and network connection.',
                ERROR_TYPES.NETWORK,
                { originalError: error.message }
            );
        }
        throw error;
    }
}

async function fetchJiraTicket({ jiraUrl, email, token, ticketKey }) {
    if (!jiraUrl || !email || !token) {
        throw new JiraError(
            'Jira URL, email, or token missing in settings.',
            ERROR_TYPES.INVALID_INPUT,
            { missing: { jiraUrl: !jiraUrl, email: !email, token: !token } }
        );
    }
    
    // Normalize URL
    const normalizedUrl = jiraUrl.replace(/\/$/, '');
    const apiUrl = `${normalizedUrl}/rest/api/3/issue/${ticketKey}?fields=summary,description,comment,status,priority,created,assignee,issuetype,customfield_10014,subtasks,issuelinks,project,labels,fixVersions,components,storyPoints,customfield_10016`;
    
    try {
        const response = await fetch(apiUrl, {
            headers: {
                'Authorization': 'Basic ' + btoa(`${email}:${token}`),
                'Accept': 'application/json',
                'Content-Type': 'application/json',
            },
            mode: 'cors',
        });
        
        if (!response.ok) {
            const errorBody = await response.text();
            let errorMessage = `Jira API error: ${response.status}`;
            
            try {
                const errorJson = JSON.parse(errorBody);
                errorMessage = errorJson.errorMessages?.join(', ') || errorMessage;
            } catch (e) {
                errorMessage += ` - ${errorBody}`;
            }
            
            if (response.status === 401) {
                throw new JiraError(
                    'Authentication failed. Please check your email and API token.',
                    ERROR_TYPES.AUTH,
                    { status: 401 }
                );
            } else if (response.status === 403) {
                throw new JiraError(
                    'Permission denied. Please check your Jira permissions.',
                    ERROR_TYPES.PERMISSION,
                    { status: 403 }
                );
            } else if (response.status === 404) {
                throw new JiraError(
                    'Ticket not found. Please check the ticket key.',
                    ERROR_TYPES.INVALID_INPUT,
                    { status: 404, ticketKey }
                );
            } else if (response.status === 429) {
                throw new JiraError(
                    'API rate limit exceeded. Please try again later.',
                    ERROR_TYPES.API_LIMIT,
                    { status: 429 }
                );
            }
            
            throw new JiraError(errorMessage, ERROR_TYPES.UNKNOWN, { status: response.status });
        }
        
        const data = await response.json();
        return data;
    } catch (error) {
        if (error.message.includes('Failed to fetch')) {
            throw new JiraError(
                'Unable to connect to Jira. Please check your URL and network connection.',
                ERROR_TYPES.NETWORK,
                { originalError: error.message }
            );
        }
        throw error;
    }
}

// Epic-specific functions
async function fetchEpicChildren({ jiraUrl, email, token, epicKey }) {
    if (!jiraUrl || !email || !token || !epicKey) {
        throw new JiraError(
            'Missing required parameters for fetching Epic children.',
            ERROR_TYPES.INVALID_INPUT,
            { missing: { jiraUrl: !jiraUrl, email: !email, token: !token, epicKey: !epicKey } }
        );
    }
    
    // Normalize URL
    const normalizedUrl = jiraUrl.replace(/\/$/, '');
    
    // JQL to find all child stories/tasks of the Epic
    // Using both 'parent' field and 'Epic Link' custom field for broader compatibility
    const jql = `parent = "${epicKey}" OR "Epic Link" = "${epicKey}" ORDER BY created ASC`;
    
    try {
        return await fetchJiraTickets({ jiraUrl, email, token, jql });
    } catch (error) {
        log.error('Error fetching Epic children:', error);
        throw error;
    }
}

function isEpic(ticket) {
    return ticket?.fields?.issuetype?.name?.toLowerCase() === 'epic';
}

function calculateEpicProgress(childTickets) {
    if (!childTickets || childTickets.length === 0) {
        return {
            totalStories: 0,
            completedStories: 0,
            inProgressStories: 0,
            todoStories: 0,
            totalStoryPoints: 0,
            completedStoryPoints: 0,
            progressPercentage: 0,
            storyPointsProgress: 0
        };
    }
    
    const doneStatuses = ['done', 'closed', 'resolved', 'complete', 'completed'];
    const inProgressStatuses = ['in progress', 'in development', 'in review', 'testing', 'qa'];
    
    let totalStories = childTickets.length;
    let completedStories = 0;
    let inProgressStories = 0;
    let todoStories = 0;
    let totalStoryPoints = 0;
    let completedStoryPoints = 0;
    
    childTickets.forEach(ticket => {
        const status = ticket.fields?.status?.name?.toLowerCase() || '';
        const storyPoints = ticket.fields?.customfield_10016 || ticket.fields?.storyPoints || 0;
        
        totalStoryPoints += storyPoints;
        
        if (doneStatuses.some(doneStatus => status.includes(doneStatus))) {
            completedStories++;
            completedStoryPoints += storyPoints;
        } else if (inProgressStatuses.some(inProgressStatus => status.includes(inProgressStatus))) {
            inProgressStories++;
        } else {
            todoStories++;
        }
    });
    
    const progressPercentage = totalStories > 0 ? Math.round((completedStories / totalStories) * 100) : 0;
    const storyPointsProgress = totalStoryPoints > 0 ? Math.round((completedStoryPoints / totalStoryPoints) * 100) : 0;
    
    return {
        totalStories,
        completedStories,
        inProgressStories,
        todoStories,
        totalStoryPoints,
        completedStoryPoints,
        progressPercentage,
        storyPointsProgress
    };
}

// Header Component - Light theme only
const Header = ({ onToggleSettings }) => {
    const handleOpenHelp = () => {
        // Open help document in a new tab
        window.open(chrome.runtime.getURL('help.html'), '_blank');
    };

    return (
        <header className="bg-white backdrop-blur-sm shadow-sm sticky top-0 z-40">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex items-center justify-between h-16">
                    <div className="flex items-center space-x-2">
                        <Compass className="text-sky-500" size={28} />
                        <h1 className="text-xl font-bold">Jira Compass</h1>
                    </div>
                    <div className="flex items-center space-x-4">
                        <HelpTooltip content="Open help guide">
                            <button 
                                onClick={handleOpenHelp} 
                                className="p-2 rounded-full hover:bg-slate-200 transition-colors"
                                aria-label="Open Help"
                            >
                                <HelpCircle size={20} />
                            </button>
                        </HelpTooltip>
                        <HelpTooltip content="Open settings panel">
                            <button 
                                onClick={onToggleSettings} 
                                className="p-2 rounded-full hover:bg-slate-200 transition-colors"
                                aria-label="Open Settings"
                            >
                                <Settings size={20} />
                            </button>
                        </HelpTooltip>
                    </div>
                </div>
            </div>
        </header>
    );
};

// Settings Panel Component
const LLM_MODELS = {
    Gemini: [{ label: 'Gemini', value: 'gemini-pro' }],
    OpenAI: [
        { label: 'GPT-4o', value: 'gpt-4o' },
        { label: 'GPT-4o Mini', value: 'gpt-4o-mini' },
        { label: 'GPT-4.1', value: 'gpt-4.1' },
        { label: 'GPT-4.1 Mini', value: 'gpt-4.1-mini' },
    ],
    Claude: [
        { label: 'Claude 3.5', value: 'claude-3.5' },
        { label: 'Claude 3.7', value: 'claude-3.7' },
    ],
    Ollama: [
        { label: 'Gemma', value: 'gemma' },
        { label: 'Llama 3', value: 'llama3' },
        { label: 'Llama 3.1', value: 'llama3.1' },
        { label: 'Llama 3.1 8b', value: 'llama3.1-8b' },
        { label: 'Llama 3.2 70b', value: 'llama3.2-70b' },
    ],
};

const defaultJiraConfig = { url: '', email: '', token: '' };

const SettingsPanel = ({ 
    isOpen, 
    onClose, 
    apiKey, 
    setApiKey,
    llmProvider,
    setLlmProvider,
    llmModel,
    setLlmModel,
    openAIApiKey,
    setOpenAIApiKey,
    claudeApiKey,
    setClaudeApiKey,
    ollamaApiKey,
    setOllamaApiKey,
    tokenSize,
    setTokenSize,
    temperature,
    setTemperature,
    topP,
    setTopP,
    refreshInterval,
    setRefreshInterval,
    jiraUrl,
    setJiraUrl,
    jiraEmail,
    setJiraEmail,
    jiraToken,
    setJiraToken
}) => {
    const [activeTab, setActiveTab] = useState('jira');

    // Persist settings
    const persist = (key, value) => {
        storageRateLimiter.safeWrite({ [key]: value }, { debounceKey: key })
            .catch(error => {
                console.error('Failed to save setting:', error);
                // Note: This is in SettingsPanel, so we can't access setStorageQuotaError directly
                // The error will be logged and user can see it in console
            });
    };

    // Handle provider/model changes - now use props
    const handleProviderChange = (e) => {
        const provider = e.target.value;
        setLlmProvider(provider);
        setLlmModel(LLM_MODELS[provider][0].value);
        persist('llmProvider', provider);
        persist('llmModel', LLM_MODELS[provider][0].value);
    };
    const handleModelChange = (e) => {
        setLlmModel(e.target.value);
        persist('llmModel', e.target.value);
    };

    const tabs = [
        { id: 'jira', label: 'Jira', icon: <Database size={16} /> },
        { id: 'ai', label: 'AI Settings', icon: <Brain size={16} /> },
        { id: 'display', label: 'Display', icon: <Monitor size={16} /> },
        { id: 'advanced', label: 'Advanced', icon: <Settings size={16} /> },
    ];

    return (
        <div className={`fixed top-0 right-0 h-full w-[480px] bg-white shadow-lg z-50 transform transition-transform duration-300 ease-in-out ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}>
            <div className="flex justify-between items-center p-4 border-b border-slate-200">
                <h2 className="font-semibold text-lg">Settings</h2>
                <button onClick={onClose} className="p-2 rounded-full hover:bg-slate-200">
                    <X size={20} />
                </button>
            </div>
            
            {/* Tabs */}
            <div className="flex border-b border-slate-200 overflow-x-auto">
                {tabs.map(tab => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex items-center gap-2 px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0 ${
                            activeTab === tab.id 
                                ? 'border-b-2 border-blue-500 text-blue-500 bg-blue-50' 
                                : 'text-gray-500 hover:text-gray-700'
                        }`}
                    >
                        {tab.icon}
                        {tab.label}
                    </button>
                ))}
            </div>
            
            <div className="p-4 space-y-6 overflow-y-auto h-[calc(100%-8rem)]">
                {/* Jira Tab */}
                {activeTab === 'jira' && (
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <div className="flex items-center gap-2">
                                <h3 className="font-medium text-slate-500 text-sm">Jira Configuration</h3>
                                <HelpTooltip content="Enter your Jira instance URL, email, and API token to connect">
                                    <Info size={14} className="text-gray-400" />
                                </HelpTooltip>
                            </div>
                            <input
                                type="text"
                                placeholder="Jira URL (e.g., https://company.atlassian.net)"
                                className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                                value={jiraUrl}
                                onChange={e => { setJiraUrl(e.target.value); persist('jiraUrl', e.target.value); }}
                            />
                            <input
                                type="email"
                                placeholder="Jira Email"
                                className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                                value={jiraEmail}
                                onChange={e => { setJiraEmail(e.target.value); persist('jiraEmail', e.target.value); }}
                            />
                            <input
                                type="password"
                                placeholder="Jira API Token"
                                className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                                value={jiraToken}
                                onChange={e => { setJiraToken(e.target.value); persist('jiraToken', e.target.value); }}
                            />
                            <div className="text-xs text-slate-500 bg-slate-50 p-2 rounded">
                                💡 Create an API token at: Account Settings → Security → API tokens
                            </div>
                        </div>
                    </div>
                )}

                {/* AI Settings Tab */}
                {activeTab === 'ai' && (
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <div className="flex items-center gap-2">
                                <h3 className="font-medium text-slate-500 text-sm">LLM Provider</h3>
                                <HelpTooltip content="Choose your preferred AI provider for analysis">
                                    <Info size={14} className="text-gray-400" />
                                </HelpTooltip>
                            </div>
                                                <select
                                className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                        value={llmProvider}
                        onChange={handleProviderChange}
                    >
                                <option value="Gemini">Gemini</option>
                                <option value="OpenAI">OpenAI</option>
                                <option value="Claude">Claude</option>
                                <option value="Ollama">Ollama</option>
                            </select>
                                                <select
                                className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                        value={llmModel}
                        onChange={handleModelChange}
                    >
                                {LLM_MODELS[llmProvider].map((m) => (
                                    <option key={m.value} value={m.value}>{m.label}</option>
                                ))}
                            </select>
                        </div>

                        <div className="space-y-2">
                            <h3 className="font-medium text-slate-500 text-sm">API Keys</h3>
                                                {llmProvider === 'Gemini' && (
                        <input
                            type="password"
                            placeholder="Gemini API Key"
                                    className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                            value={apiKey}
                            onChange={e => { setApiKey(e.target.value); persist('apiKey', e.target.value); }}
                        />
                    )}
                    {llmProvider === 'OpenAI' && (
                        <input
                            type="password"
                            placeholder="OpenAI API Key"
                                    className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                            value={openAIApiKey}
                            onChange={e => { setOpenAIApiKey(e.target.value); persist('openAIApiKey', e.target.value); }}
                        />
                    )}
                    {llmProvider === 'Claude' && (
                        <input
                            type="password"
                            placeholder="Claude API Key"
                                    className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                            value={claudeApiKey}
                            onChange={e => { setClaudeApiKey(e.target.value); persist('claudeApiKey', e.target.value); }}
                        />
                    )}
                                        {llmProvider === 'Ollama' && (
                        <input
                            type="password"
                            placeholder="Ollama API Key (optional)"
                            className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                            value={ollamaApiKey}
                            onChange={e => { setOllamaApiKey(e.target.value); persist('ollamaApiKey', e.target.value); }}
                        />
                    )}
                        </div>

                        <div className="space-y-2">
                            <div className="flex items-center gap-2">
                                <h3 className="font-medium text-slate-500 text-sm">Model Parameters</h3>
                                <HelpTooltip content="Fine-tune AI behavior: Token size controls response length, Temperature affects creativity">
                                    <Info size={14} className="text-gray-400" />
                                </HelpTooltip>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                                <div>
                                    <label htmlFor="tokenSize" className="block text-xs text-slate-500 mb-1">Token Size</label>
                                    <input
                                        id="tokenSize"
                                        type="number"
                                        min={64}
                                        max={4096}
                                        step={32}
                                        className="w-full p-2 rounded-md bg-slate-100 border border-slate-300 text-sm"
                                        value={tokenSize}
                                        onChange={e => { setTokenSize(Number(e.target.value)); persist('tokenSize', Number(e.target.value)); }}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="temperature" className="block text-xs text-slate-500 mb-1">Temperature</label>
                                    <input
                                        id="temperature"
                                        type="number"
                                        min={0}
                                        max={2}
                                        step={0.01}
                                        className="w-full p-2 rounded-md bg-slate-100 border border-slate-300 text-sm"
                                        value={temperature}
                                        onChange={e => { setTemperature(Number(e.target.value)); persist('temperature', Number(e.target.value)); }}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="topP" className="block text-xs text-slate-500 mb-1">Top-p</label>
                                    <input
                                        id="topP"
                                        type="number"
                                        min={0}
                                        max={1}
                                        step={0.01}
                                        className="w-full p-2 rounded-md bg-slate-100 border border-slate-300 text-sm"
                                        value={topP}
                                        onChange={e => { setTopP(Number(e.target.value)); persist('topP', Number(e.target.value)); }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Display Tab */}
                {activeTab === 'display' && (
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <div className="flex items-center gap-2">
                                <h3 className="font-medium text-slate-500 text-sm">Debug Mode</h3>
                                <HelpTooltip content="Enable debug logging to troubleshoot issues">
                                    <Info size={14} className="text-gray-400" />
                                </HelpTooltip>
                            </div>
                            <div className="flex items-center gap-3">
                                <label className="flex items-center cursor-pointer">
                                    <input 
                                        type="checkbox" 
                                        checked={DEBUG}
                                        onChange={(e) => {
                                            localStorage.setItem('jira_compass_debug', e.target.checked.toString());
                                            window.location.reload();
                                        }}
                                        className="sr-only"
                                    />
                                    <div className={`w-10 h-6 rounded-full transition-colors ${DEBUG ? 'bg-blue-500' : 'bg-gray-300'}`}>
                                        <div className={`w-4 h-4 bg-white rounded-full mt-1 transition-transform ${DEBUG ? 'translate-x-5' : 'translate-x-1'}`} />
                                    </div>
                                    <span className="ml-2 text-sm">Enable debug logging</span>
                                </label>
                            </div>
                        </div>
                        
                        <div className="space-y-2">
                            <h3 className="font-medium text-slate-500 text-sm">Cache Controls</h3>
                            <button 
                                onClick={() => {
                                    simpleCache.clear();
                                    alert('Cache cleared successfully!');
                                }}
                                className="w-full p-2 bg-orange-500 text-white rounded-md hover:bg-orange-600 transition-colors text-sm"
                            >
                                Clear All Cache
                            </button>
                        </div>
                    </div>
                )}

                {/* Advanced Tab */}
                {activeTab === 'advanced' && (
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <div className="flex items-center gap-2">
                                <h3 className="font-medium text-slate-500 text-sm">Refresh Interval</h3>
                                <HelpTooltip content="Automatically refresh data at specified intervals (0 = disabled)">
                                    <Info size={14} className="text-gray-400" />
                                </HelpTooltip>
                            </div>
                            <input
                                type="number"
                                min={0}
                                max={1440}
                                step={1}
                                placeholder="Minutes (0 = disabled)"
                                className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                                value={refreshInterval}
                                onChange={e => { setRefreshInterval(Number(e.target.value)); persist('refreshInterval', Number(e.target.value)); }}
                            />
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

// Epic Dashboard Component
const EpicDashboard = ({ epic, childTickets, isLoading, onRefresh, onAnalyzeChildren }) => {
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
                            {typeof epic.fields.description === 'string' 
                                ? epic.fields.description.slice(0, 200) + (epic.fields.description.length > 200 ? '...' : '')
                                : 'No description available'
                            }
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
                                                    {child.fields?.customfield_10016 || child.fields?.storyPoints || '-'}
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

// Cost Analysis Component
// LoadingOverlay component - extracted for global access
const LoadingOverlay = ({ message, progress, progressDetails }) => (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" style={{ margin: 0 }}>
        <div className="bg-white p-6 rounded-lg shadow-xl w-full max-w-md mx-auto my-auto min-h-[200px] flex flex-col justify-center">
            {progress < 100 ? (
                <Loader className="animate-spin mx-auto mb-4" size={48} />
            ) : (
                <div className="w-12 h-12 mx-auto mb-4 bg-green-100 rounded-full flex items-center justify-center">
                    <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                </div>
            )}
            <p className="text-center mb-3">{progressDetails?.message || message}</p>
            {progress > 0 && (
                <div className="w-full bg-gray-200 rounded-full h-2">
                    <div 
                        className={`h-2 rounded-full transition-all duration-300 ${progress >= 100 ? 'bg-green-500' : 'bg-blue-600'}`}
                        style={{ width: `${Math.min(progress, 100)}%` }}
                    />
                </div>
            )}
            {progress >= 100 && (
                <p className="text-center text-green-600 text-sm mt-2 font-medium">
                    ✅ Analysis completed successfully!
                </p>
            )}
        </div>
    </div>
);

const CostAnalysis = ({ totalCosts, sessionCosts, onClearCosts }) => {
    const [showDetails, setShowDetails] = useState(false);
    
    if (totalCosts.callCount === 0) return null;
    
    const costsByProvider = costTracker.getCostsByProvider();
    
    return (
        <div className="bg-gradient-to-r from-green-50 to-blue-50 p-4 rounded-xl shadow-md border border-green-200">
            <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                    <div className="w-3 h-3 bg-green-500 rounded-full"></div>
                    <h3 className="font-semibold text-green-800">AI Analysis Cost Summary</h3>
                </div>
                <button
                    onClick={() => setShowDetails(!showDetails)}
                    className="text-sm text-blue-600 hover:text-blue-800 font-medium"
                >
                    {showDetails ? 'Hide Details' : 'Show Details'}
                </button>
            </div>
            
            {/* Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div className="bg-white p-3 rounded-lg shadow-sm border border-green-100">
                    <div className="text-2xl font-bold text-green-600">
                        ${totalCosts.totalCost.toFixed(4)}
                    </div>
                    <div className="text-sm text-gray-600">Total Cost</div>
                </div>
                
                <div className="bg-white p-3 rounded-lg shadow-sm border border-blue-100">
                    <div className="text-2xl font-bold text-blue-600">
                        {totalCosts.totalTokens.toLocaleString()}
                    </div>
                    <div className="text-sm text-gray-600">Total Tokens</div>
                </div>
                
                <div className="bg-white p-3 rounded-lg shadow-sm border border-purple-100">
                    <div className="text-2xl font-bold text-purple-600">
                        {totalCosts.callCount}
                    </div>
                    <div className="text-sm text-gray-600">API Calls</div>
                </div>
            </div>
            
            {/* Provider Breakdown */}
            {Object.keys(costsByProvider).length > 0 && (
                <div className="mb-4">
                    <h4 className="font-medium text-gray-700 mb-2">Cost by Provider</h4>
                    <div className="space-y-2">
                        {Object.entries(costsByProvider).map(([provider, costs]) => (
                            <div key={provider} className="flex justify-between items-center bg-white p-2 rounded border border-gray-100">
                                <span className="font-medium text-gray-700">{provider}</span>
                                <div className="text-right">
                                    <div className="font-semibold text-green-600">${costs.totalCost.toFixed(4)}</div>
                                    <div className="text-xs text-gray-500">
                                        {costs.totalTokens.toLocaleString()} tokens • {costs.callCount} calls
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            
            {/* Detailed Breakdown */}
            {showDetails && sessionCosts.length > 0 && (
                <div className="bg-white p-3 rounded-lg border border-gray-200">
                    <div className="flex justify-between items-center mb-3">
                        <h4 className="font-medium text-gray-700">Detailed Call History</h4>
                        <button
                            onClick={onClearCosts}
                            className="text-xs text-red-500 hover:text-red-700 px-2 py-1 border border-red-200 rounded hover:bg-red-50"
                        >
                            Clear History
                        </button>
                    </div>
                    <div className="max-h-60 overflow-y-auto space-y-2">
                        {sessionCosts.slice(-20).reverse().map((cost, index) => (
                            <div key={index} className="flex justify-between items-start p-2 bg-gray-50 rounded text-sm">
                                <div className="flex-1">
                                    <div className="font-medium text-gray-700">
                                        {cost.provider} • {cost.model}
                                    </div>
                                    <div className="text-xs text-gray-500 truncate" title={cost.prompt}>
                                        {cost.prompt}
                                    </div>
                                    <div className="text-xs text-gray-400">
                                        {new Date(cost.timestamp).toLocaleTimeString()}
                                    </div>
                                </div>
                                <div className="text-right ml-2">
                                    <div className="font-semibold text-green-600">
                                        ${cost.totalCost.toFixed(4)}
                                    </div>
                                    <div className="text-xs text-gray-500">
                                        {cost.totalTokens} tokens
                                    </div>
                                    <div className="text-xs text-gray-400">
                                        {cost.inputTokens}↑ {cost.outputTokens}↓
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                    {sessionCosts.length > 20 && (
                        <div className="text-xs text-gray-500 text-center mt-2">
                            Showing last 20 calls of {sessionCosts.length} total
                        </div>
                    )}
                </div>
            )}
            
            {/* Cost Estimation Note */}
            <div className="mt-3 p-2 bg-yellow-50 rounded border border-yellow-200">
                <div className="text-xs text-yellow-700">
                    <strong>Note:</strong> Costs are estimated based on current API pricing. 
                    Local models (Ollama, Lima) show $0.00 cost. 
                    Actual costs may vary based on your provider's billing.
                </div>
            </div>
        </div>
    );
};

// Main Analysis Input Component
const MainAnalysis = ({ setGeneratedJql, generatedJql, isLoading, setIsLoading, apiKey, setTickets, analysisError, setAnalysisError, batchAnalyzeTickets, progressCallbacks, onEpicAnalysis, analysisProgress, progressDetails }) => {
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
        chrome.storage.sync.get(['queryBookmarks'], (result) => {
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
        // Load LLM settings from Chrome storage
        chrome.storage.sync.get([
            'llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey'
        ], async (result) => {
            const provider = result.llmProvider || 'Gemini';
            const model = result.llmModel;
            const geminiKey = result.apiKey;
            const openAIApiKey = result.openAIApiKey;
            const claudeApiKey = result.claudeApiKey;
            const prompt = `As a Jira expert, convert the following natural language query into an optimized JQL string that follows best practices for performance and accuracy.

OPTIMIZATION GUIDELINES:
- Use efficient field ordering (indexed fields first: project, issuetype, status, priority)
- Apply date ranges appropriately (use >= for recent data, specific ranges for historical)
- Use IN operator for multiple values instead of multiple OR conditions
- Consider performance impact of text searches (summary, description)
- Add relevant filters to reduce result set size

CRITICAL INSTRUCTIONS:
- Return ONLY the raw JQL query string
- NO markdown formatting (no \`\`\`jql or \`\`\` blocks)
- NO explanations, descriptions, or additional text
- NO code blocks or backticks
- Just the optimized JQL string

Natural language query: "${query}"

Example optimized response format:
project = ABC AND issuetype = Bug AND status IN ("Open", "In Progress") AND created >= -1w ORDER BY priority DESC, created DESC

Your optimized JQL response:`;
            const llmResult = await callLLM(prompt, {
                provider,
                model,
                apiKey: geminiKey,
                openAIApiKey,
                claudeApiKey,
            });
            
            // Handle response with potential cost tracking
            let responseText = typeof llmResult === 'object' && llmResult.response !== undefined 
                ? llmResult.response 
                : llmResult;
                
            if (responseText) {
                // Clean up any markdown formatting that might still be present
                let jql = responseText.trim();
                
                // Remove markdown code blocks
                jql = jql.replace(/```jql\s*/gi, '');
                jql = jql.replace(/```\s*/g, '');
                jql = jql.replace(/`([^`]+)`/g, '$1'); // Remove inline backticks
                
                // Remove any explanatory text before or after the JQL
                const lines = jql.split('\n').filter(line => line.trim());
                for (const line of lines) {
                    const trimmedLine = line.trim();
                    // Look for lines that start with common JQL keywords
                    if (trimmedLine.match(/^(project|issuetype|status|priority|assignee|reporter|created|updated|fixVersion|component|labels|summary|description)\s*[=!~<>]/i) ||
                        trimmedLine.match(/^(AND|OR)\s+/i) ||
                        trimmedLine.includes(' = ') || trimmedLine.includes(' != ') || trimmedLine.includes(' ~ ') ||
                        trimmedLine.includes(' IN ') || trimmedLine.includes(' NOT IN ')) {
                        jql = trimmedLine;
                        break;
                    }
                }
                
                // Final cleanup
                jql = jql.trim();
                
                setGeneratedJql(jql);
                setJiraFilter(jql); // Set the JQL directly to the filter input
            } else {
                setGeneratedJql("Error: Could not generate JQL. Is the API Key set correctly in Settings?");
            }
            setIsLoading(prev => ({...prev, jql: false}));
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
            description: typeof issue.fields.description === 'string' 
                ? issue.fields.description 
                : (issue.fields.description?.content 
                    ? JSON.stringify(issue.fields.description.content) 
                    : ''),
            status: issue.fields.status?.name || '',
            priority: issue.fields.priority?.name || '',
            created: issue.fields.created || '',
            assignee: issue.fields.assignee?.displayName || 'Unassigned',
            comments: (issue.fields.comment && issue.fields.comment.comments)
                ? issue.fields.comment.comments
                    .map(c => c.body?.content ? JSON.stringify(c.body.content) : c.body)
                    .join('\n')
                : ''
        }));
        
        try {
            // Use enhanced batch processing with progress tracking
            const analyzedTickets = await batchAnalyzeTickets(simplifiedTickets, llmSettings, progressCallbacks, 5);
            
            // Transform results to expected format
            const results = analyzedTickets.map(ticket => ({
                id: ticket.key || ticket.id,
                summary: ticket.summary,
                rca: ticket.analysis ? extractRCA(ticket.analysis) : 'Unable to determine',
                impact: ticket.analysis ? extractImpact(ticket.analysis, ticket) : (ticket ? extractImpact('', ticket) : 'Unknown'), 
                status: ticket.status,
                priority: ticket.priority,
                created: ticket.created,
                assignee: ticket.assignee,
                analysisStatus: ticket.analysisStatus || 'unknown'
            }));
            
            log.debug('Analysis completed', { processedCount: results.length });
            return results;
            
        } catch (error) {
            log.error('Ticket analysis failed:', error);
            throw error;
        }
    };
    
    // Helper functions to extract RCA and Impact from analysis text
    const extractRCA = (analysis) => {
        if (!analysis || typeof analysis !== 'string') return 'Unable to determine';
        
        // Enhanced extraction with technical focus
        const rcaPatterns = [
            /(?:root cause|rca)[:\s]*([^.!?\n]*(?:[.!?][^.!?\n]*)*?)(?=\n|$)/i,
            /(?:technical assessment|assessment)[:\s\-]*([^.!?\n]*(?:[.!?][^.!?\n]*)*?)(?=\n|prevention|technical|$)/i,
            /(?:caused by|due to|because of)[:\s]*([^.!?\n]+)/i,
            /(?:main.*(?:issue|problem|cause))[:\s]*([^.!?\n]+)/i,
            /(?:error|failure|bug)[:\s]*([^.!?\n]+)/i
        ];
        
        for (const pattern of rcaPatterns) {
            const match = analysis.match(pattern);
            if (match && match[1].trim().length > 10) {
                let rca = match[1].trim();
                // Clean up formatting
                rca = rca.replace(/^[-•*\s]+/, ''); // Remove bullets
                rca = rca.replace(/[.!?]+$/, ''); // Remove trailing punctuation
                if (rca.length > 5) return rca;
            }
        }
        
        // Fallback: Extract first meaningful technical sentence
        const sentences = analysis.split(/[.!?\n]+/).filter(s => {
            const cleaned = s.trim();
            return cleaned.length > 15 && 
                   !cleaned.toLowerCase().includes('impact:') &&
                   !cleaned.toLowerCase().includes('prevention:') &&
                   !cleaned.toLowerCase().includes('next steps:');
        });
        
        if (sentences.length > 0) {
            let rca = sentences[0].trim();
            return rca.slice(0, 120) + (rca.length > 120 ? '...' : '');
        }
        
        return 'Unable to determine';
    };
    
    const extractImpact = (analysis, ticket = {}) => {
        if (!analysis || typeof analysis !== 'string') {
            // If no analysis, try to extract from ticket content
            if (ticket) {
                const ticketContent = [
                    ticket.summary || '',
                    ticket.description || '',
                    (ticket.comments || []).map(c => c.body || '').join(' ')
                ].join(' ').toLowerCase();
                
                if (ticketContent) {
                    return extractImpactFromContent(ticketContent);
                }
            }
            return 'Unknown';
        }
        
        // Clean up the analysis text first - remove markdown formatting, extra whitespace
        let cleanAnalysis = analysis
            .replace(/[*_`#]/g, '') // Remove markdown formatting
            .replace(/\s+/g, ' ') // Normalize whitespace
            .trim();
        
        // First, try to extract structured impact using the exact format from our prompt
        const structuredMatch = cleanAnalysis.match(/impact:\s*([^.\n]+)/i);
        if (structuredMatch) {
            let impact = structuredMatch[1].trim();
            // Clean up and normalize the extracted impact
            impact = impact.replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
            
            // If it's a concise impact (< 80 chars), use it directly
            if (impact.length > 2 && impact.length < 80 && !impact.includes(',')) {
                return impact;
            }
        }
        
        // Try to extract from verbose responses by looking for key phrases
        const verbosePatterns = [
            /(?:impact area is|impact is|affects?|impacts?)\s+(?:primarily\s+)?([^,.\n]{3,60})/i,
            /(?:area affected|affected area)[:\s]*([^,.\n]{3,60})/i,
            /(?:the impact is on|impacts?)\s+([^,.\n]{3,60})/i,
            /(?:affecting|impacting)\s+([^,.\n]{3,60})/i
        ];
        
        for (const pattern of verbosePatterns) {
            const match = cleanAnalysis.match(pattern);
            if (match && match[1].trim().length > 2) {
                let impact = match[1].trim();
                // Clean up common artifacts
                impact = impact.replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
                if (impact.length > 2 && impact.length < 60) {
                    return impact;
                }
            }
        }
        
        // Extract specific functionality/feature mentions
        const functionalityPattern = /(?:unable to|cannot|can't|fails? to|problem with|issue with)\s+([^,.\n]{5,60})/i;
        const functionalityMatch = cleanAnalysis.match(functionalityPattern);
        if (functionalityMatch) {
            let functionality = functionalityMatch[1].trim();
            functionality = functionality.replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
            if (functionality.length > 4 && functionality.length < 60) {
                return functionality;
            }
        }
        
        // Fallback to content-based extraction
        return extractImpactFromContent(cleanAnalysis);
    };
    
    const extractImpactFromContent = (content) => {
        const lowercaseContent = content.toLowerCase();
        
        // Specific functional areas first - extract actual functionality
        if (lowercaseContent.match(/\b(unable to login|login|authentication|access denied|permission|sign in|log in)\b/)) {
            return 'User Authentication';
        }
        if (lowercaseContent.match(/\b(unable to add comment|comment|commenting|reply)\b/)) {
            return 'Commenting System';
        }
        if (lowercaseContent.match(/\b(unable to add attachment|attachment|file upload|upload|download)\b/)) {
            return 'File Management';
        }
        if (lowercaseContent.match(/\b(application not accessible|app not accessible|service unavailable|site down)\b/)) {
            return 'Application Access';
        }
        if (lowercaseContent.match(/\b(search|sorting|filter|navigation|menu)\b/)) {
            return 'Search & Navigation';
        }
        if (lowercaseContent.match(/\b(notification|email|alert|reminder)\b/)) {
            return 'Notification System';
        }
        if (lowercaseContent.match(/\b(report|dashboard|analytics|chart|graph)\b/)) {
            return 'Reporting & Analytics';
        }
        if (lowercaseContent.match(/\b(integration|api|sync|webhook|third.party)\b/)) {
            return 'System Integration';
        }
        if (lowercaseContent.match(/\b(workflow|approval|status|transition)\b/)) {
            return 'Workflow Management';
        }
        if (lowercaseContent.match(/\b(export|import|backup|restore)\b/)) {
            return 'Data Export/Import';
        }
        if (lowercaseContent.match(/\b(mobile|responsive|tablet|phone)\b/)) {
            return 'Mobile Experience';
        }
        if (lowercaseContent.match(/\b(configuration|settings|preferences|admin)\b/)) {
            return 'System Configuration';
        }
        
        // General categories as fallback
        if (lowercaseContent.match(/\b(user experience|ux|ui|interface|usability|display)\b/)) {
            return 'User Interface';
        }
        if (lowercaseContent.match(/\b(performance|speed|slow|timeout|loading|lag)\b/)) {
            return 'System Performance';
        }
        if (lowercaseContent.match(/\b(security|auth|authorization|access control|vulnerability)\b/)) {
            return 'Security';
        }
        if (lowercaseContent.match(/\b(data|database|storage|corruption|integrity|loss)\b/)) {
            return 'Data Management';
        }
        if (lowercaseContent.match(/\b(backend|api|server|service|system|infrastructure)\b/)) {
            return 'Backend Systems';
        }
        if (lowercaseContent.match(/\b(frontend|client|browser|rendering|css|javascript)\b/)) {
            return 'Frontend Systems';
        }
        
        return 'General';
    };

    const handleAnalyzeFilter = () => {
        setIsLoading(prev => ({ ...prev, filter: true }));
        setAnalysisError('');
        setTickets([]); // Clear existing tickets
        progressCallbacks.setAnalysisProgress(0); // Reset progress
        chrome.storage.sync.get([
            'jiraUrl', 'jiraEmail', 'jiraToken', 'llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'ollamaApiKey'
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
                    ollamaApiKey: result.ollamaApiKey,
                });
                
                log.debug('Analyzed tickets:', analyzedTickets);
                setTickets(analyzedTickets); // Make sure we set the tickets state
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
        chrome.storage.sync.get([
            'jiraUrl', 'jiraEmail', 'jiraToken', 'llmProvider', 'llmModel', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'ollamaApiKey'
        ], async (result) => {
            try {
                // Check if Jira credentials are configured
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
                    ollamaApiKey: result.ollamaApiKey,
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

// Results Table Component
const ResultsTable = ({ tickets, setTickets, requestSort, getClassNamesFor, isLoading, setIsLoading, apiKey, selectedTicketIds, onSelectTicket, onSelectAllTickets, ListComponent, rowsPerPage, page, setPage, setRowsPerPage, totalRows, analysisError, setAnalysisError }) => {
    const [showModal, setShowModal] = useState(false);

    const handleExportCSV = () => {
        const csv = Papa.unparse(tickets);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', 'jira_analysis.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleExportJSON = () => {
        const json = JSON.stringify(tickets, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', 'jira_analysis.json');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleExportExcel = () => {
        const ws = XLSX.utils.json_to_sheet(tickets);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'JiraAnalysis');
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([wbout], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', 'jira_analysis.xlsx');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };


    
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
                <HelpTooltip content="Export data as CSV file">
                    <button onClick={handleExportCSV} className="bg-slate-200 px-2 py-1 rounded text-xs font-semibold hover:bg-slate-300">CSV</button>
                </HelpTooltip>
                <HelpTooltip content="Export data as JSON file">
                    <button onClick={handleExportJSON} className="bg-slate-200 px-2 py-1 rounded text-xs font-semibold hover:bg-slate-300">JSON</button>
                </HelpTooltip>
                <HelpTooltip content="Export data as Excel file">
                    <button onClick={handleExportExcel} className="bg-slate-200 px-2 py-1 rounded text-xs font-semibold hover:bg-slate-300">Excel</button>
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

// Export App wrapped with ErrorBoundary for production safety
export default function AppWithErrorBoundary() {
    return (
        <ErrorBoundary>
            <App />
        </ErrorBoundary>
    );
}

// Visual Reports Component
const VisualReports = ({ tickets, rcaData, priorityData, aiSuggestions, setAiSuggestions, isLoading, setIsLoading, apiKey, llmProvider, llmModel, openAIApiKey, claudeApiKey, ollamaApiKey, analysisError, setAnalysisError, onCopySuggestions, onExportSuggestions, onShareSuggestions, trendData, burndownData }) => {
    const handleGenerateInsights = async () => {
        setIsLoading(prev => ({...prev, insights: true}));
        setAnalysisError('');
        const ticketSummaries = tickets.map(t => {
            const parts = [
                `ID: ${t.id}`,
                `Priority: ${t.priority}`,
                `Status: ${t.status}`,
                `Type: ${t.type || 'N/A'}`,
                `Summary: ${t.summary}`,
                t.rca ? `RCA: ${t.rca}` : null,
                t.impact ? `Impact: ${t.impact}` : null,
                t.assignee ? `Assignee: ${t.assignee}` : null
            ].filter(Boolean);
            return parts.join(' | ');
        }).join('\n');
        const prompt = `You are a senior engineering manager with 10+ years of experience analyzing Jira tickets to provide actionable insights for team improvement. Based on the ticket data below, generate 3-4 specific, actionable recommendations that will have measurable business impact.

CONTEXT ANALYSIS:
- Total tickets analyzed: ${tickets.length}
- Priority distribution: ${priorityData.map(p => `${p.name}: ${p.value}`).join(', ')}
- Status breakdown: ${Object.entries(tickets.reduce((acc, t) => { acc[t.status] = (acc[t.status] || 0) + 1; return acc; }, {})).map(([status, count]) => `${status}: ${count}`).join(', ')}
- Common patterns: Look for recurring issues, customer impact areas, and technical debt indicators

REQUIREMENTS:
- Each recommendation must include WHAT to do, WHY it matters, and HOW to measure success
- Focus on high-impact, low-effort improvements first
- Include specific metrics and timeframes where possible
- Address root causes, not just symptoms
- Consider team velocity, customer impact, and technical debt reduction

ANALYSIS FRAMEWORK:
1. Pattern Recognition: Identify recurring issues across tickets
2. Business Impact: Assess customer-facing vs internal issues  
3. Resource Optimization: Suggest ways to reduce manual effort
4. Quality Improvement: Focus on preventing similar issues
5. Team Efficiency: Recommend process improvements

FORMAT: Return each recommendation as a single block with these exact lines:
"🎯 [PRIORITY]: [ACTION VERB] [SPECIFIC RECOMMENDATION]
📊 Impact: [Business/Team benefit]
📈 Success Metric: [How to measure improvement]
⏱️ Timeline: [Expected implementation time]"

IMPORTANT: Each recommendation must be exactly 4 lines as shown above, with no additional text between recommendations.

EXAMPLES OF ENHANCED RECOMMENDATIONS:
🎯 HIGH: Implement mandatory bug triage template requiring severity assessment, customer impact count, and reproduction steps
📊 Impact: Reduces average bug resolution time by 30% and improves customer satisfaction
📈 Success Metric: Track mean time to resolution (MTTR) and customer escalation rate
⏱️ Timeline: 2 weeks to implement, 1 month to see results

🎯 MEDIUM: Establish weekly technical debt review sessions focusing on tickets with "legacy code" or "refactor" labels
📊 Impact: Prevents accumulation of technical debt and improves code maintainability
📈 Success Metric: Reduce tech debt tickets by 25% and decrease feature development time
⏱️ Timeline: Start next sprint, quarterly reviews

Ticket Data:
${ticketSummaries}`;
        try {
            const llmResult = await callLLM(prompt, {
                provider: llmProvider,
                model: llmModel,
                apiKey,
                openAIApiKey,
                claudeApiKey,
                ollamaApiKey,
            });
            
            // Handle response with potential cost tracking
            const result = typeof llmResult === 'object' && llmResult.response !== undefined 
                ? llmResult.response 
                : llmResult;
                
            if(result) {
                // Parse AI response to group related lines into single recommendations
                const parseAIRecommendations = (text) => {
                    const lines = text.split('\n').map(s => s.trim()).filter(s => s.length > 0);
                    const recommendations = [];
                    let currentRecommendation = [];
                    
                    for (let line of lines) {
                        // Check if this line starts a new recommendation (🎯 or starts with priority)
                        if (line.startsWith('🎯') || line.match(/^(HIGH|MEDIUM|LOW):/)) {
                            // If we have a current recommendation, save it
                            if (currentRecommendation.length > 0) {
                                recommendations.push(currentRecommendation.join('\n'));
                            }
                            // Start new recommendation
                            currentRecommendation = [line];
                        } else if (line.startsWith('📊') || line.startsWith('📈') || line.startsWith('⏱️') || 
                                   line.startsWith('Impact:') || line.startsWith('Success Metric:') || line.startsWith('Timeline:')) {
                            // Add to current recommendation
                            currentRecommendation.push(line);
                        } else if (line.length > 10) {
                            // If it's a substantial line that doesn't fit the pattern, treat as new recommendation
                            if (currentRecommendation.length > 0) {
                                recommendations.push(currentRecommendation.join('\n'));
                            }
                            currentRecommendation = [line];
                        }
                    }
                    
                    // Don't forget the last recommendation
                    if (currentRecommendation.length > 0) {
                        recommendations.push(currentRecommendation.join('\n'));
                    }
                    
                    return recommendations.filter(r => r.trim().length > 0);
                };
                
                const suggestions = parseAIRecommendations(result);
                
                if (suggestions.length > 0) {
                    setAiSuggestions(suggestions);
                } else {
                    setAiSuggestions(["No actionable insights could be generated from the current ticket data."]);
                }
            } else {
                setAiSuggestions(["Error: Could not generate insights."]);
            }
        } catch (error) {
            setAnalysisError(`Error generating insights: ${error.message}`);
            setAiSuggestions(["Error: Could not generate insights."]);
        }
        setIsLoading(prev => ({...prev, insights: false}));
    };
    
    return (
    <div className="space-y-6">
        {/* RCA Analysis - Full Width */}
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
        
        {/* Charts Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white p-4 rounded-xl shadow-md">
                <h3 className="font-semibold mb-4 flex items-center gap-2">
                    <div className="w-3 h-3 bg-gradient-to-r from-emerald-400 to-teal-500 rounded-full"></div>
                    Priority Breakdown
                </h3>
                <ResponsiveContainer width="100%" height={300}>
                    <PieChart>
                        <Pie 
                            data={priorityData} 
                            dataKey="value" 
                            nameKey="name" 
                            cx="50%" 
                            cy="45%" 
                            outerRadius={85}
                            innerRadius={35}
                            paddingAngle={2}
                            label={({name, value, percent}) => 
                                `${name}: ${value} (${(percent * 100).toFixed(0)}%)`
                            }
                            labelLine={false}
                        >
                            {priorityData.map((entry, index) => (
                                <Cell 
                                    key={`cell-${index}`} 
                                    fill={entry.color}
                                    stroke="white"
                                    strokeWidth={2}
                                />
                            ))}
                        </Pie>
                        <Tooltip 
                            contentStyle={{ 
                                backgroundColor: 'white', 
                                border: '1px solid #e5e7eb', 
                                borderRadius: '8px',
                                fontSize: '13px',
                                fontWeight: '500',
                                boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)'
                            }}
                            formatter={(value, name) => [`${value} ticket${value !== 1 ? 's' : ''}`, name]}
                        />
                        <Legend 
                            verticalAlign="bottom" 
                            height={36}
                            iconType="circle"
                            wrapperStyle={{
                                fontSize: '12px',
                                fontWeight: '500'
                            }}
                        />
                    </PieChart>
                </ResponsiveContainer>
            </div>
        </div>

        {/* New Widgets Row 1 - Data Quality & Coverage */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* RCA Missing Widget */}
            <div className="bg-white p-4 rounded-xl shadow-md border-l-4 border-red-400">
                <h3 className="font-semibold mb-3 flex items-center gap-2 text-red-700">
                    <div className="w-3 h-3 bg-red-400 rounded-full"></div>
                    RCA Missing
                </h3>
                {(() => {
                    const missingRCA = tickets.filter(t => 
                        !t.rca || 
                        t.rca.trim() === '' || 
                        t.rca === 'Unable to determine' ||
                        t.rca === 'Unknown' ||
                        !t.analysis || 
                        t.analysis.trim() === '' ||
                        t.analysisStatus === 'failed' ||
                        t.analysisStatus === 'unknown' ||
                        t.analysisStatus === undefined
                    );
                    const totalTickets = tickets.length;
                    const percentage = totalTickets > 0 ? ((missingRCA.length / totalTickets) * 100).toFixed(1) : 0;
                    
                    return (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-2xl font-bold text-red-600">{missingRCA.length}</span>
                                <span className="text-sm text-red-500 bg-red-50 px-2 py-1 rounded">
                                    {percentage}% of total
                                </span>
                            </div>
                            <div className="w-full bg-red-100 rounded-full h-2">
                                <div 
                                    className="bg-red-400 h-2 rounded-full transition-all duration-500" 
                                    style={{width: `${percentage}%`}}
                                ></div>
                            </div>
                            <div className="text-xs text-slate-600">
                                {missingRCA.length > 0 ? (
                                    <div className="space-y-1">
                                        <p className="font-medium">Tickets without RCA:</p>
                                        <div className="max-h-20 overflow-y-auto">
                                            {missingRCA.slice(0, 5).map(ticket => (
                                                <div key={ticket.id} className="text-red-600 font-mono text-xs">
                                                    {ticket.id}
                                                </div>
                                            ))}
                                            {missingRCA.length > 5 && (
                                                <div className="text-slate-500">+{missingRCA.length - 5} more...</div>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <p className="text-green-600">✅ All tickets have RCA analysis</p>
                                )}
                            </div>
                        </div>
                    );
                })()}
            </div>

            {/* Impact Area Coverage Widget */}
            <div className="bg-white p-4 rounded-xl shadow-md border-l-4 border-orange-400">
                <h3 className="font-semibold mb-3 flex items-center gap-2 text-orange-700">
                    <div className="w-3 h-3 bg-orange-400 rounded-full"></div>
                    Impact Coverage
                </h3>
                {(() => {
                    const missingImpact = tickets.filter(t => 
                        !t.impact || 
                        t.impact.trim() === '' || 
                        t.impact === 'Unknown' || 
                        t.impact === 'General' ||
                        !t.analysis || 
                        t.analysis.trim() === '' ||
                        t.analysisStatus === 'failed' ||
                        t.analysisStatus === 'unknown' ||
                        t.analysisStatus === undefined
                    );
                    const totalTickets = tickets.length;
                    const percentage = totalTickets > 0 ? ((missingImpact.length / totalTickets) * 100).toFixed(1) : 0;
                    
                    return (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-2xl font-bold text-orange-600">{missingImpact.length}</span>
                                <span className="text-sm text-orange-500 bg-orange-50 px-2 py-1 rounded">
                                    {percentage}% unclear
                                </span>
                            </div>
                            <div className="w-full bg-orange-100 rounded-full h-2">
                                <div 
                                    className="bg-orange-400 h-2 rounded-full transition-all duration-500" 
                                    style={{width: `${percentage}%`}}
                                ></div>
                            </div>
                            <div className="text-xs text-slate-600">
                                {missingImpact.length > 0 ? (
                                    <p>Tickets with unclear impact areas</p>
                                ) : (
                                    <p className="text-green-600">✅ All tickets have clear impact areas</p>
                                )}
                            </div>
                        </div>
                    );
                })()}
            </div>

            {/* Analysis Completeness Widget */}
            <div className="bg-white p-4 rounded-xl shadow-md border-l-4 border-green-400">
                <h3 className="font-semibold mb-3 flex items-center gap-2 text-green-700">
                    <div className="w-3 h-3 bg-green-400 rounded-full"></div>
                    Analysis Complete
                </h3>
                {(() => {
                    const completeAnalysis = tickets.filter(t => 
                        // Must have valid RCA
                        t.rca && t.rca.trim() !== '' && t.rca !== 'Unable to determine' && t.rca !== 'Unknown' &&
                        // Must have valid Impact
                        t.impact && t.impact.trim() !== '' && t.impact !== 'Unknown' && t.impact !== 'General' &&
                        // Must have successful analysis
                        t.analysis && t.analysis.trim() !== '' &&
                        t.analysisStatus === 'success'
                    );
                    const totalTickets = tickets.length;
                    const percentage = totalTickets > 0 ? ((completeAnalysis.length / totalTickets) * 100).toFixed(1) : 0;
                    
                    return (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-2xl font-bold text-green-600">{completeAnalysis.length}</span>
                                <span className="text-sm text-green-500 bg-green-50 px-2 py-1 rounded">
                                    {percentage}% complete
                                </span>
                            </div>
                            <div className="w-full bg-green-100 rounded-full h-2">
                                <div 
                                    className="bg-green-400 h-2 rounded-full transition-all duration-500" 
                                    style={{width: `${percentage}%`}}
                                ></div>
                            </div>
                            <div className="text-xs text-slate-600">
                                Tickets with both RCA and Impact analysis
                            </div>
                        </div>
                    );
                })()}
            </div>
        </div>

        {/* Debug Widget - Show actual ticket analysis status */}
        <DebugTicketWidget tickets={tickets} />

        {/* New Widgets Row 2 - Impact Area Distribution & Status Analysis */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Customer Impact Distribution Widget */}
            <div className="bg-white p-4 rounded-xl shadow-md">
                <h3 className="font-semibold mb-4 flex items-center gap-2">
                    <div className="w-3 h-3 bg-gradient-to-r from-purple-400 to-pink-500 rounded-full"></div>
                    Customer Impact Distribution
                </h3>
                {(() => {
                    // Function to extract customer names from ticket content
                    const extractCustomerName = (ticket) => {
                        // Step 1: Extract from ticket title first (highest priority)
                        const extractFromTitle = (title) => {
                            if (!title) return null;
                            
                            // Look for names in brackets like [FirstSource], [Syndigo], [Sirionlabs]
                            const bracketMatch = title.match(/\[([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})\]/);
                            if (bracketMatch) {
                                return bracketMatch[1].trim();
                            }
                            
                            // Look for company names at the beginning of title
                            const titleWords = title.split(/\s+/);
                            for (let i = 0; i < Math.min(3, titleWords.length); i++) {
                                const word = titleWords[i];
                                // Check if it's a potential company name (capitalized, not common words)
                                if (/^[A-Z][a-zA-Z]{2,20}$/.test(word) && 
                                    !['Call', 'Bot', 'Issue', 'Issues', 'Need', 'Help', 'Audit', 'Update'].includes(word)) {
                                    return word;
                                }
                            }
                            
                            return null;
                        };
                        
                        // Step 2: Extract from labels
                        const extractFromLabels = (labels) => {
                            if (!labels || !Array.isArray(labels)) return null;
                            
                            for (const label of labels) {
                                // Look for customer or company labels
                                if (typeof label === 'string') {
                                    const customerMatch = label.match(/^(customer|client|company)[:-]?([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})$/i);
                                    if (customerMatch) {
                                        return customerMatch[2].trim();
                                    }
                                    
                                    // Check if label itself is a company name
                                    if (/^[A-Z][a-zA-Z0-9]{2,20}$/.test(label) && 
                                        !['Bug', 'Feature', 'Task', 'Epic', 'Story', 'High', 'Medium', 'Low'].includes(label)) {
                                        return label;
                                    }
                                }
                            }
                            return null;
                        };
                        
                        // Step 3: Extract from custom fields (if available)
                        const extractFromCustomFields = (ticket) => {
                            // Common custom field names for customer
                            const customerFields = ['customer', 'client', 'company', 'organization', 'account'];
                            
                            for (const field of customerFields) {
                                if (ticket[field] && typeof ticket[field] === 'string') {
                                    const value = ticket[field].trim();
                                    if (value.length > 2 && value.length < 50) {
                                        return value;
                                    }
                                }
                            }
                            return null;
                        };
                        
                        // Step 4: Extract from email domains
                        const extractFromEmail = (email) => {
                            if (!email) return null;
                            const domainMatch = email.match(/@([a-zA-Z0-9.-]+)\./);
                            if (domainMatch && domainMatch[1] && 
                                !['gmail', 'yahoo', 'outlook', 'hotmail', 'company', 'internal'].includes(domainMatch[1])) {
                                return domainMatch[1].charAt(0).toUpperCase() + domainMatch[1].slice(1);
                            }
                            return null;
                        };
                        
                        // Step 5: Pattern-based extraction from content
                        const extractFromContent = () => {
                            const content = [
                                ticket.summary || '',
                                ticket.description || '',
                                (ticket.comments || []).map(c => c.body || '').join(' ')
                            ].join(' ');
                            
                            // Enhanced patterns for customer extraction
                            const patterns = [
                                // Direct customer mentions with various separators
                                /customer[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
                                /client[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
                                /company[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
                                /organization[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
                                /account[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
                                
                                // Business context patterns
                                /for\s+([A-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$)/g,
                                /([A-Z][a-zA-Z0-9\s&.-]{2,25})\s+(?:team|department|division|group|support|issue|problem)/gi,
                                /([A-Z][a-zA-Z0-9\s&.-]{2,25})\s+(?:inc|corp|ltd|llc|company|solutions|systems|technologies)/gi,
                                
                                // Email domain extraction
                                /@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
                            ];
                            
                            const customers = new Set();
                            
                            for (const pattern of patterns) {
                                try {
                                    const matches = content.matchAll(pattern);
                                    for (const match of matches) {
                                        let customer = match[1];
                                        if (customer) {
                                            // Clean and normalize
                                            customer = customer.trim()
                                                .replace(/[^\w\s&.-]/g, '')
                                                .replace(/\s+/g, ' ')
                                                .split(' ')
                                                .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
                                                .join(' ');
                                            
                                            // Enhanced filtering
                                            const excludeWords = [
                                                'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
                                                'user', 'users', 'admin', 'system', 'error', 'issue', 'problem', 'bug',
                                                'feature', 'request', 'ticket', 'jira', 'confluence', 'test', 'testing',
                                                'dev', 'development', 'prod', 'production', 'staging', 'qa', 'quality',
                                                'call', 'meeting', 'email', 'display', 'output', 'input', 'data', 'help'
                                            ];
                                            
                                            if (customer.length > 2 && customer.length < 50 && 
                                                !excludeWords.includes(customer.toLowerCase()) &&
                                                !/^\d+$/.test(customer) &&
                                                !/^(gmail|yahoo|outlook|hotmail)$/i.test(customer)) {
                                                customers.add(customer);
                                            }
                                        }
                                    }
                                } catch (error) {
                                    log.warn('Pattern matching error:', error, { pattern: pattern.toString() });
                                    continue;
                                }
                            }
                            
                            return customers.size > 0 ? Array.from(customers)[0] : null;
                        };
                        
                        // Try extraction methods in priority order
                        let customer = extractFromTitle(ticket.summary);
                        if (customer) return customer;
                        
                        customer = extractFromLabels(ticket.labels);
                        if (customer) return customer;
                        
                        customer = extractFromCustomFields(ticket);
                        if (customer) return customer;
                        
                        customer = extractFromEmail(ticket.reporter) || extractFromEmail(ticket.assignee);
                        if (customer) return customer;
                        
                        customer = extractFromContent();
                        if (customer) return customer;
                        
                        // If no customer found, return default
                        return 'Internal/Unknown';
                    };
                    
                    const customerCounts = tickets.reduce((acc, ticket) => {
                        const customer = extractCustomerName(ticket);
                        acc[customer] = (acc[customer] || 0) + 1;
                        return acc;
                    }, {});
                    
                    const customerData = Object.entries(customerCounts)
                        .map(([name, count]) => ({ name, count }))
                        .sort((a, b) => b.count - a.count);
                    
                    const colors = [
                        '#8B5CF6', '#EC4899', '#EF4444', '#F59E0B', 
                        '#10B981', '#3B82F6', '#6366F1', '#8B5A2B',
                        '#F97316', '#84CC16', '#06B6D4', '#A855F7'
                    ];
                    
                    return (
                        <div className="space-y-3 max-h-64 overflow-y-auto">
                            {customerData.map((item, index) => {
                                const percentage = tickets.length > 0 ? ((item.count / tickets.length) * 100).toFixed(1) : 0;
                                const isInternal = item.name === 'Internal/Unknown';
                                
                                return (
                                    <div key={item.name} className="flex items-center gap-3">
                                        <div 
                                            className="w-3 h-3 rounded-full flex-shrink-0"
                                            style={{ backgroundColor: isInternal ? '#94A3B8' : colors[index % colors.length] }}
                                        ></div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex justify-between items-center mb-1">
                                                <span className={`text-sm font-medium truncate ${isInternal ? 'text-slate-500' : 'text-slate-700'}`}>
                                                    {isInternal ? '🏢 ' : '🏢 '}{item.name}
                                                </span>
                                                <span className="text-xs text-slate-500">{item.count} ({percentage}%)</span>
                                            </div>
                                            <div className="w-full bg-slate-100 rounded-full h-1.5">
                                                <div 
                                                    className="h-1.5 rounded-full transition-all duration-500"
                                                    style={{ 
                                                        width: `${percentage}%`,
                                                        backgroundColor: isInternal ? '#94A3B8' : colors[index % colors.length]
                                                    }}
                                                ></div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                            {customerData.length === 0 && (
                                <div className="text-center py-8 text-slate-500">
                                    <div className="text-2xl mb-2">🏢</div>
                                    <p>No customer data available</p>
                                </div>
                            )}
                        </div>
                    );
                })()}
            </div>

            {/* Status & Priority Matrix Widget */}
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
        </div>

        {/* New Widgets Row 3 - Assignee Workload & Ticket Age */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Assignee Workload Widget */}
            <div className="bg-white p-4 rounded-xl shadow-md">
                <h3 className="font-semibold mb-4 flex items-center gap-2">
                    <div className="w-3 h-3 bg-gradient-to-r from-cyan-400 to-blue-500 rounded-full"></div>
                    Assignee Workload
                </h3>
                {(() => {
                    const assigneeCounts = tickets.reduce((acc, ticket) => {
                        const assignee = ticket.assignee || 'Unassigned';
                        acc[assignee] = (acc[assignee] || 0) + 1;
                        return acc;
                    }, {});
                    
                    const assigneeData = Object.entries(assigneeCounts)
                        .map(([name, count]) => ({ name, count }))
                        .sort((a, b) => b.count - a.count)
                        .slice(0, 8); // Show top 8 assignees
                    
                    const maxCount = Math.max(...assigneeData.map(a => a.count));
                    
                    return (
                        <div className="space-y-3 max-h-64 overflow-y-auto">
                            {assigneeData.map((assignee, index) => {
                                const percentage = maxCount > 0 ? ((assignee.count / maxCount) * 100) : 0;
                                const isUnassigned = assignee.name === 'Unassigned';
                                
                                return (
                                    <div key={assignee.name} className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                                            {assignee.name === 'Unassigned' ? '?' : assignee.name.charAt(0).toUpperCase()}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex justify-between items-center mb-1">
                                                <span className={`text-sm font-medium truncate ${isUnassigned ? 'text-red-600' : 'text-slate-700'}`}>
                                                    {assignee.name}
                                                </span>
                                                <span className="text-xs text-slate-500">{assignee.count} tickets</span>
                                            </div>
                                            <div className="w-full bg-slate-100 rounded-full h-2">
                                                <div 
                                                    className={`h-2 rounded-full transition-all duration-500 ${
                                                        isUnassigned ? 'bg-red-400' : 'bg-gradient-to-r from-cyan-400 to-blue-500'
                                                    }`}
                                                    style={{ width: `${percentage}%` }}
                                                ></div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                            {assigneeData.length === 0 && (
                                <div className="text-center py-8 text-slate-500">
                                    <div className="text-2xl mb-2">👥</div>
                                    <p>No assignee data available</p>
                                </div>
                            )}
                        </div>
                    );
                })()}
            </div>

            {/* Ticket Age Analysis Widget */}
            <div className="bg-white p-4 rounded-xl shadow-md">
                <h3 className="font-semibold mb-4 flex items-center gap-2">
                    <div className="w-3 h-3 bg-gradient-to-r from-amber-400 to-orange-500 rounded-full"></div>
                    Ticket Age Analysis
                </h3>
                {(() => {
                    const now = new Date();
                    const ticketsWithAge = tickets.map(ticket => {
                        if (!ticket.created) {
                            console.warn('Ticket missing created date:', ticket.id);
                            return { ...ticket, ageInDays: 0, ageCategory: 'Unknown' };
                        }
                        
                        // Handle different date formats from Jira
                        let createdDate;
                        try {
                            // Jira typically returns dates in ISO format like "2024-01-15T10:30:00.000+0000"
                            createdDate = new Date(ticket.created);
                            
                            // Check if date parsing was successful
                            if (isNaN(createdDate.getTime())) {
                                console.warn('Invalid date format for ticket:', ticket.id, ticket.created);
                                return { ...ticket, ageInDays: 0, ageCategory: 'Unknown' };
                            }
                        } catch (error) {
                            console.warn('Date parsing error for ticket:', ticket.id, ticket.created, error);
                            return { ...ticket, ageInDays: 0, ageCategory: 'Unknown' };
                        }
                        
                        const ageInDays = Math.floor((now - createdDate) / (1000 * 60 * 60 * 24));
                        
                        // Debug log for first few tickets
                        if (tickets.indexOf(ticket) < 3) {
                            console.log('Age calculation debug:', {
                                ticketId: ticket.id,
                                created: ticket.created,
                                createdDate: createdDate.toISOString(),
                                now: now.toISOString(),
                                ageInDays: ageInDays
                            });
                        }
                        
                        let ageCategory;
                        if (ageInDays < 0) {
                            // Future dates should be treated as recent
                            ageCategory = 'Recent (≤7 days)';
                        } else if (ageInDays <= 7) {
                            ageCategory = 'Recent (≤7 days)';
                        } else if (ageInDays <= 30) {
                            ageCategory = 'Medium (8-30 days)';
                        } else if (ageInDays <= 90) {
                            ageCategory = 'Old (31-90 days)';
                        } else {
                            ageCategory = 'Very Old (>90 days)';
                        }
                        
                        return { ...ticket, ageInDays: Math.max(0, ageInDays), ageCategory };
                    });
                    
                    const ageCounts = ticketsWithAge.reduce((acc, ticket) => {
                        acc[ticket.ageCategory] = (acc[ticket.ageCategory] || 0) + 1;
                        return acc;
                    }, {});
                    
                    const ageData = [
                        { name: 'Recent (≤7 days)', count: ageCounts['Recent (≤7 days)'] || 0, color: 'bg-green-400' },
                        { name: 'Medium (8-30 days)', count: ageCounts['Medium (8-30 days)'] || 0, color: 'bg-yellow-400' },
                        { name: 'Old (31-90 days)', count: ageCounts['Old (31-90 days)'] || 0, color: 'bg-orange-400' },
                        { name: 'Very Old (>90 days)', count: ageCounts['Very Old (>90 days)'] || 0, color: 'bg-red-400' }
                    ];
                    
                    const totalTickets = tickets.length;
                    const validAges = ticketsWithAge.filter(t => 
                        !isNaN(t.ageInDays) && 
                        t.ageInDays >= 0 && 
                        t.ageCategory !== 'Unknown'
                    );
                    
                    const avgAge = validAges.length > 0 
                        ? Math.round(validAges.reduce((sum, t) => sum + t.ageInDays, 0) / validAges.length)
                        : 0;
                    
                    // Debug log for average calculation
                    console.log('Age calculation summary:', {
                        totalTickets,
                        validAges: validAges.length,
                        avgAge,
                        sampleAges: validAges.slice(0, 5).map(t => ({ id: t.id, age: t.ageInDays, category: t.ageCategory }))
                    });
                    
                    return (
                        <div className="space-y-4">
                            <div className="flex justify-between items-center p-3 bg-amber-50 rounded-lg">
                                <span className="text-sm font-medium text-amber-800">Average Age</span>
                                <span className="text-lg font-bold text-amber-600">{avgAge} days</span>
                            </div>
                            
                            <div className="space-y-2">
                                {ageData.map((item) => {
                                    const percentage = totalTickets > 0 ? ((item.count / totalTickets) * 100).toFixed(1) : 0;
                                    return (
                                        <div key={item.name} className="flex items-center gap-3">
                                            <div className={`w-3 h-3 rounded-full ${item.color} flex-shrink-0`}></div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex justify-between items-center mb-1">
                                                    <span className="text-sm font-medium truncate">{item.name}</span>
                                                    <span className="text-xs text-slate-500">{item.count} ({percentage}%)</span>
                                                </div>
                                                <div className="w-full bg-slate-100 rounded-full h-1.5">
                                                    <div 
                                                        className={`h-1.5 rounded-full transition-all duration-500 ${item.color}`}
                                                        style={{ width: `${percentage}%` }}
                                                    ></div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })()}
            </div>
                 </div>

         {/* New Widgets Row 4 - Project Analysis */}
         <div className="grid grid-cols-1 gap-6">
             {/* Project-wise Bug Distribution Widget */}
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
         </div>
         
         {/* AI Suggestions Full Width Section */}
        <div className="bg-gradient-to-r from-sky-50 to-blue-50 p-6 rounded-xl shadow-md border border-sky-200">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between mb-4 gap-4">
                <div className="flex items-center gap-3">
                    <div className="w-3 h-3 bg-sky-500 rounded-full"></div>
                    <h3 className="text-xl font-bold text-sky-800">AI-Powered Insights & Suggestions</h3>
                    <div className="hidden lg:block text-sm text-sky-600 bg-sky-100 px-3 py-1 rounded-full">
                        {aiSuggestions.length} recommendation{aiSuggestions.length !== 1 ? 's' : ''} generated
                    </div>
                </div>
                
                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex gap-2">
                        <button 
                            onClick={onCopySuggestions} 
                            className="bg-white hover:bg-slate-50 border border-slate-300 px-3 py-2 rounded-lg text-sm font-medium hover:shadow-sm transition-all flex items-center gap-2"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                            </svg>
                            Copy
                        </button>
                        <button 
                            onClick={onExportSuggestions} 
                            className="bg-white hover:bg-slate-50 border border-slate-300 px-3 py-2 rounded-lg text-sm font-medium hover:shadow-sm transition-all flex items-center gap-2"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                            Export
                        </button>
                        <button 
                            onClick={onShareSuggestions} 
                            className="bg-white hover:bg-slate-50 border border-slate-300 px-3 py-2 rounded-lg text-sm font-medium hover:shadow-sm transition-all flex items-center gap-2"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.367 2.684 3 3 0 00-5.367-2.684z" />
                            </svg>
                            Share
                        </button>
                    </div>
                    
                    <button 
                        onClick={handleGenerateInsights} 
                        disabled={isLoading.insights} 
                        className="bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white px-4 py-2 rounded-lg font-semibold transition-all flex items-center gap-2 text-sm disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
                    >
                        {isLoading.insights ? <Loader size={16} className="animate-spin"/> : <Zap size={16} />}
                        ✨ Generate Insights
                    </button>
                </div>
            </div>
            
            <div className="min-h-[200px]">
                {isLoading.insights ? (
                    <div className="flex flex-col items-center justify-center h-48 space-y-4">
                        <Loader className="animate-spin text-sky-500" size={32}/>
                        <p className="text-sky-600 font-medium">Analyzing tickets and generating insights...</p>
                        <div className="w-64 bg-sky-200 rounded-full h-2">
                            <div className="bg-sky-500 h-2 rounded-full animate-pulse" style={{width: '60%'}}></div>
                        </div>
                    </div>
                ) : aiSuggestions.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-48 space-y-4">
                        <div className="w-16 h-16 bg-sky-100 rounded-full flex items-center justify-center">
                            <Zap className="text-sky-500" size={24}/>
                        </div>
                        <div className="text-center">
                            <p className="text-sky-700 font-medium text-lg">Ready to Generate AI Insights</p>
                            <p className="text-sky-600 text-sm mt-1">Click "Generate Insights" to analyze your tickets and get actionable recommendations</p>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {aiSuggestions.map((suggestion, i) => {
                            // Parse the grouped recommendation into its components
                            const lines = suggestion.split('\n').filter(line => line.trim().length > 0);
                            const mainRecommendation = lines[0];
                            const details = lines.slice(1);
                            
                            return (
                                <div key={i} className="bg-white p-6 rounded-lg shadow-sm border border-sky-100 hover:shadow-md transition-shadow">
                                    <div className="space-y-3">
                                        {/* Main recommendation */}
                                        <div className="flex items-start gap-3">
                                            <div className="w-8 h-8 bg-gradient-to-r from-sky-500 to-blue-600 text-white rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 mt-0.5">
                                                {i + 1}
                                            </div>
                                            <div className="flex-1">
                                                <p className="text-gray-800 leading-relaxed font-medium text-lg">
                                                    {mainRecommendation.replace(/^\d+\.\s*/, '').replace(/^-+\s*/, '')}
                                                </p>
                                            </div>
                                        </div>
                                        
                                        {/* Details */}
                                        {details.length > 0 && (
                                            <div className="ml-11 space-y-2">
                                                {details.map((detail, idx) => (
                                                    <div key={idx} className="flex items-start gap-2">
                                                        <div className="text-gray-600 leading-relaxed">
                                                            {detail}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
                
                {aiSuggestions.length > 0 && (
                    <div className="mt-6 p-4 bg-sky-100 rounded-lg border border-sky-200">
                        <div className="flex items-center gap-2 text-sky-700">
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span className="font-medium text-sm">Pro Tip:</span>
                        </div>
                        <p className="text-sky-600 text-sm mt-1">
                            These AI-generated insights are based on your ticket data patterns. Use them to identify trends, 
                            prioritize improvements, and make data-driven decisions for your team.
                        </p>
                    </div>
                )}
            </div>
        </div>
    </div>
)};
