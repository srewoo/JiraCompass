import React from 'react';
import { Compass, HelpCircle, Settings, Maximize2 } from 'lucide-react';
import { openPopout } from '../popout';
import { IconButton } from './ui';
import { Tabs } from './Tabs';

export const VIEWS = [
    { id: 'tickets', label: 'Tickets' },
    { id: 'reports', label: 'Reports' },
];

// Inside Jira, content.js already draws a title bar with the name around this page.
const EMBEDDED = window.self !== window.top;

export const Header = ({ view, onViewChange, onOpenSettings }) => (
    <header className="sticky top-0 z-40 bg-surface border-b">
        <div className="max-w-page mx-auto px-4 flex items-center gap-2 sm:gap-4">
            <h1 className={EMBEDDED ? 'sr-only' : 'flex items-center gap-2 font-semibold'}>
                <Compass size={20} aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Jira Compass</span>
            </h1>
            <Tabs idPrefix="view" label="Main" tabs={VIEWS} active={view} onChange={onViewChange} className="flex-1" />
            <div className="flex items-center sm:gap-1 py-1">
                <IconButton label="Open in a larger window" icon={Maximize2} onClick={openPopout} />
                <IconButton label="Help" icon={HelpCircle} onClick={() => window.open(chrome.runtime.getURL('help.html'), '_blank')} />
                <IconButton label="Settings" icon={Settings} onClick={onOpenSettings} />
            </div>
        </div>
    </header>
);
