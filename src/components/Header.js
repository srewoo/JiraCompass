import React from 'react';
import { Compass, HelpCircle, Settings } from 'lucide-react';
import { HelpTooltip } from './HelpTooltip';

// callLLM, fetchJiraTickets, fetchJiraTicket, fetchEpicChildren, isEpic, calculateEpicProgress
// have been extracted to src/jiraApi.js and src/llmService.js


// Header Component - Light theme only
export const Header = ({ onToggleSettings }) => {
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
