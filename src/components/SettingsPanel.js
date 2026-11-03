import React, { useState } from 'react';
import { Brain, Database, GitBranch, Info, Monitor, Settings, X } from 'lucide-react';
import { useModelList } from './useModelList';
import { LLM_MODELS, isThinkingModel } from '../llmService';
import { DEBUG, simpleCache, storageRateLimiter } from '../utils';
import { HelpTooltip } from './HelpTooltip';
import { TestButton } from './TestButton';
import { GitSettings } from './GitSettings';
import { testAI, testAll, testJira, testStorage } from '../settingsChecks';

export const SettingsPanel = ({ 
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
    const [customModel, setCustomModel] = useState(false);
    const { models: modelOptions, status: modelStatus, error: modelError } =
        useModelList(llmProvider, { apiKey, openAIApiKey, claudeApiKey });
    const modelListed = modelOptions.some(m => m.value === llmModel);
    const samplingOff = isThinkingModel(llmProvider, llmModel);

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
        setCustomModel(false);
        setLlmProvider(provider);
        setLlmModel(LLM_MODELS[provider][0].value);
        persist('llmProvider', provider);
        persist('llmModel', LLM_MODELS[provider][0].value);
    };
    const handleModelChange = (e) => {
        const value = e.target.value.trim();
        setLlmModel(value);
        persist('llmModel', value);
    };

    const jiraValues = { jiraUrl, email: jiraEmail, token: jiraToken };
    const aiValues = { provider: llmProvider, model: llmModel, apiKey, openAIApiKey, claudeApiKey, temperature, topP };
    const aiKey = [llmProvider, llmModel, apiKey, openAIApiKey, claudeApiKey, temperature, topP].join('|');

    const tabs = [
        { id: 'jira', label: 'Jira', icon: <Database size={16} /> },
        { id: 'ai', label: 'AI Settings', icon: <Brain size={16} /> },
        { id: 'git', label: 'Git', icon: <GitBranch size={16} /> },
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
                        <TestButton label="Test Jira connection" run={() => testJira(jiraValues)} resetKey={`${jiraUrl}|${jiraEmail}|${jiraToken}`} />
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
                            <label htmlFor="llmModel" className="block text-xs text-slate-500">Model</label>
                            <select
                                id="llmModel"
                                className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                                value={customModel ? '__custom__' : llmModel}
                                onChange={e => {
                                    if (e.target.value === '__custom__') { setCustomModel(true); return; }
                                    setCustomModel(false);
                                    handleModelChange(e);
                                }}
                            >
                                {!modelListed && llmModel && (
                                    <option value={llmModel}>{llmModel} (saved, not in {modelStatus === 'live' ? 'your account list' : 'suggestions'})</option>
                                )}
                                {modelOptions.map((m) => (
                                    <option key={m.value} value={m.value}>
                                        {m.label}{m.label !== m.value ? ` (${m.value})` : ''}{m.thinking ? ' · thinking' : ''}
                                    </option>
                                ))}
                                <option value="__custom__">Custom model ID…</option>
                            </select>
                            {customModel && (
                                <input
                                    aria-label="Custom model ID"
                                    placeholder="Exact model ID, e.g. gpt-4.1"
                                    className="w-full p-2 rounded-md bg-slate-100 border border-slate-300"
                                    value={llmModel}
                                    onChange={handleModelChange}
                                    spellCheck={false}
                                />
                            )}
                            <p role="status" className={`text-xs ${modelStatus === 'error' ? 'text-amber-700' : 'text-slate-500'}`}>
                                {modelStatus === 'loading' && 'Loading models available to your key…'}
                                {modelStatus === 'live' && `${modelOptions.length} models available to your ${llmProvider === 'Ollama' ? 'local Ollama' : 'key'}.`}
                                {modelStatus === 'suggested' && 'Add your API key to load the models your account can use. Showing suggestions.'}
                                {modelStatus === 'error' && `${modelError} Showing suggestions.`}
                            </p>
                        </div>

                        <div role="note" className="p-3 rounded-md border border-amber-300 bg-amber-50 text-xs text-amber-900">
                            {llmProvider === 'Ollama'
                                ? <><strong>Data stays on this computer.</strong> Ticket text is sent only to your local Ollama server.</>
                                : <><strong>Data sharing:</strong> ticket summaries, descriptions, comments, statuses and assignee names are sent to {llmProvider === 'Claude' ? 'Anthropic' : llmProvider === 'OpenAI' ? 'OpenAI' : 'Google'} using your API key. Check your company's policy before analysing confidential projects. Nothing is sent to the extension's authors.</>}
                        </div>

                        <div className="space-y-2">
                            <h3 className="font-medium text-slate-500 text-sm">API Keys</h3>
                            <p className="text-xs text-slate-500">Keys and your Jira token are stored only on this device and are not synced to your Google account.</p>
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
                        <p className="text-xs text-slate-500">No key needed. Ollama must run locally on port 11434 and allow this extension (OLLAMA_ORIGINS=chrome-extension://*).</p>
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
                                    <label htmlFor="tokenSize" className="block text-xs text-slate-500 mb-1">Max Tokens</label>
                                    <input
                                        id="tokenSize"
                                        type="number"
                                        min={256}
                                        max={32000}
                                        step={256}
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
                                        className="w-full p-2 rounded-md bg-slate-100 border border-slate-300 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                                        value={temperature}
                                        disabled={samplingOff}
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
                                        className="w-full p-2 rounded-md bg-slate-100 border border-slate-300 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                                        value={topP}
                                        disabled={samplingOff}
                                        onChange={e => { setTopP(Number(e.target.value)); persist('topP', Number(e.target.value)); }}
                                    />
                                </div>
                            </div>
                            {samplingOff && (
                                <p className="text-xs text-slate-500">
                                    {llmModel} is a thinking/reasoning model. Temperature and Top-p are not sent; the model uses its own defaults.
                                </p>
                            )}
                        </div>
                        <div className="space-y-1">
                            <TestButton label="Test AI provider" run={() => testAI(aiValues)} resetKey={aiKey} />
                            <p className="text-xs text-slate-500">Sends one short prompt with your key, so it uses a few tokens.</p>
                        </div>
                    </div>
                )}

                {activeTab === 'git' && <GitSettings />}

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
                        <TestButton label="Test settings storage" run={() => testStorage()} />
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
                        <TestButton
                            label="Run all checks"
                            run={() => testAll({ ...jiraValues, ...aiValues, refreshInterval })}
                            resetKey={`${jiraUrl}|${jiraEmail}|${jiraToken}|${aiKey}|${refreshInterval}`}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};
