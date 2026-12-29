import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './ui';
import { TabPanel, Tabs } from './Tabs';
import { GitSettings } from './GitSettings';
import { JiraTab } from './settings/JiraTab';
import { AiTab } from './settings/AiTab';
import { AdvancedTab } from './settings/AdvancedTab';

const TABS = [{ id: 'jira', label: 'Jira' }, { id: 'ai', label: 'AI' }, { id: 'git', label: 'Git' }, { id: 'advanced', label: 'Advanced' }];

const SaveStatus = ({ state }) => {
    const text = { idle: 'Changes save as you type.', saving: 'Saving…', saved: 'Saved', error: `Could not save: ${state.message}` }[state.status];
    return <p role="status" className={`text-xs ${state.status === 'error' ? 'text-danger' : 'text-muted'}`}>{text}</p>;
};

/** Settings drawer. A native modal dialog, so Esc, focus trapping and focus return come from the browser. */
export const SettingsPanel = ({ isOpen, onClose, settings, update, persist, saveState, exportSettings, importSettings }) => {
    const [tab, setTab] = useState('jira');
    const ref = useRef(null);

    useEffect(() => {
        const dialog = ref.current;
        if (isOpen && !dialog.open) dialog.showModal();
        if (!isOpen && dialog.open) dialog.close();
    }, [isOpen]);

    return (
        <dialog ref={ref} className="drawer" aria-labelledby="settings-heading" onClose={onClose}
            onMouseDown={e => { if (e.target === ref.current) onClose(); }}>
            <div className="flex items-start justify-between gap-4 pl-4 pr-2 pt-3">
                <div>
                    <h2 id="settings-heading" className="text-lg font-semibold tracking-tight">Settings</h2>
                    <SaveStatus state={saveState} />
                </div>
                <IconButton label="Close settings" icon={X} onClick={onClose} />
            </div>
            <Tabs idPrefix="settings" label="Settings" tabs={TABS} active={tab} onChange={setTab} className="px-2 mt-2 border-b" />
            <div className="flex-1 overflow-y-auto p-4">
                <TabPanel idPrefix="settings" id="jira" active={tab}><JiraTab settings={settings} update={update} /></TabPanel>
                <TabPanel idPrefix="settings" id="ai" active={tab}><AiTab settings={settings} update={update} /></TabPanel>
                <TabPanel idPrefix="settings" id="git" active={tab}><GitSettings persist={persist} /></TabPanel>
                <TabPanel idPrefix="settings" id="advanced" active={tab}>
                    <AdvancedTab settings={settings} update={update} exportSettings={exportSettings} importSettings={importSettings} />
                </TabPanel>
            </div>
        </dialog>
    );
};
