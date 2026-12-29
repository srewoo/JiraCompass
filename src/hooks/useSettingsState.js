import { useEffect, useRef, useState } from 'react';
import { DEFAULT_MODEL } from '../llmService';
import { log, storageRateLimiter } from '../utils';
import { downloadFile } from '../download.js';
import { readSettings, withoutSecrets } from '../settingsStore';

// Settings the panel edits, with their defaults before storage loads.
const DEFAULTS = {
    apiKey: '', llmProvider: 'Gemini', llmModel: DEFAULT_MODEL.Gemini, openAIApiKey: '', claudeApiKey: '',
    tokenSize: 8000, temperature: 0.2, topP: 0.9, refreshInterval: 0,
    jiraUrl: '', jiraEmail: '', jiraToken: '',
};
const KEYS = Object.keys(DEFAULTS);

const pick = (data) => Object.fromEntries(KEYS.filter(k => k in data).map(k => [k, data[k]]));

/** Debounced auto-save. `saveState`: { status: 'idle' | 'saving' | 'saved' | 'error', message }. */
function useAutoSave(onStorageError) {
    const [saveState, setSaveState] = useState({ status: 'idle', message: '' });
    const pending = useRef(new Map()); // key -> token of its newest write; an older write never reports "Saved"

    const persist = async (key, value) => {
        const token = Symbol(key);
        pending.current.set(key, token);
        setSaveState({ status: 'saving', message: '' });
        try {
            await storageRateLimiter.safeWrite({ [key]: value }, { debounceKey: key });
            if (pending.current.get(key) !== token) return;
            pending.current.delete(key);
            if (!pending.current.size) setSaveState({ status: 'saved', message: '' });
        } catch (error) {
            pending.current.delete(key);
            log.error('Failed to save setting:', error);
            setSaveState({ status: 'error', message: error.message });
            onStorageError(error.message);
        }
    };
    return { persist, saveState };
}

/** Settings shared by the panel and the AI features. `update(key, value)` changes one and saves it. */
export function useSettingsState(onStorageError) {
    const [settings, setSettings] = useState(DEFAULTS);
    const { persist, saveState } = useAutoSave(onStorageError);
    const merge = (data) => setSettings(prev => ({ ...prev, ...pick(data) }));

    useEffect(() => { readSettings(KEYS, merge); }, []);

    const update = (key, value) => {
        setSettings(prev => ({ ...prev, [key]: value }));
        persist(key, value);
    };

    // API keys and the Jira token stay on this device; re-enter them after import.
    const exportSettings = () => readSettings(null, (data) =>
        downloadFile(JSON.stringify(withoutSecrets(data), null, 2), 'jira_compass_settings.json'));

    /** Resolves to { ok, message } for the panel to show. */
    const importSettings = async (file) => {
        try {
            const data = JSON.parse(await file.text());
            if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('the file is not a settings export');
            await storageRateLimiter.safeWrite(data);
            merge(data);
            return { ok: true, message: 'Settings imported. Enter your Jira token and API keys again; exports leave them out.' };
        } catch (err) {
            log.error('Import settings error:', err);
            const reason = err instanceof SyntaxError ? 'the file is not valid JSON' : err.message;
            return { ok: false, message: `Import failed: ${reason}. Choose a file made with Export settings.` };
        }
    };

    return { settings, update, persist, saveState, exportSettings, importSettings };
}
