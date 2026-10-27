import { useEffect, useState } from 'react';
import { DEFAULT_MODEL } from '../llmService';
import { log, storageRateLimiter } from '../utils';
import { readSettings, withoutSecrets } from '../settingsStore';

// Settings the panel edits, with their defaults before storage loads.
const DEFAULTS = {
    apiKey: '', llmProvider: 'Gemini', llmModel: DEFAULT_MODEL.Gemini, openAIApiKey: '', claudeApiKey: '',
    tokenSize: 8000, temperature: 0.2, topP: 0.9, refreshInterval: 0,
    jiraUrl: '', jiraEmail: '', jiraToken: '',
};
const KEYS = Object.keys(DEFAULTS);

const pick = (data) => Object.fromEntries(KEYS.filter(k => k in data).map(k => [k, data[k]]));
const cap = (k) => k[0].toUpperCase() + k.slice(1);
const download = (text, filename) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
};

/**
 * Settings state shared by the panel and the AI features, loaded from chrome storage.
 * `panelProps` is the value + setter pairs SettingsPanel expects (apiKey/setApiKey, ...).
 */
export function useSettingsState(onStorageError) {
    const [settings, setSettings] = useState(DEFAULTS);
    const merge = (data) => setSettings(prev => ({ ...prev, ...pick(data) }));

    useEffect(() => { readSettings(KEYS, merge); }, []);

    const panelProps = Object.fromEntries(KEYS.flatMap(k => [
        [k, settings[k]],
        [`set${cap(k)}`, (v) => setSettings(prev => ({ ...prev, [k]: v }))],
    ]));
    // The Gemini key is saved here; the panel saves the other fields itself.
    panelProps.setApiKey = (newKey) => {
        setSettings(prev => ({ ...prev, apiKey: newKey }));
        storageRateLimiter.safeWrite({ apiKey: newKey }, { debounceKey: 'apiKey' })
            .catch((error) => { console.error('Failed to save API key:', error); onStorageError(error.message); });
    };

    // API keys and the Jira token stay on this device; re-enter them after import.
    const exportSettings = () => readSettings(null, (data) =>
        download(JSON.stringify(withoutSecrets(data), null, 2), 'jira_compass_settings.json'));

    const importSettings = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (evt) => {
            try {
                const data = JSON.parse(evt.target.result);
                if (!data || typeof data !== 'object') throw new Error('Invalid settings format');
                e.target.value = ''; // allow re-importing the same file
                await storageRateLimiter.safeWrite(data);
                merge(data);
                log.info('Settings imported successfully');
                alert('Settings imported successfully! All values are now reflected in the UI.');
            } catch (err) {
                log.error('Import settings error:', err);
                alert(`Failed to import settings: ${err.message}`);
            }
        };
        reader.onerror = () => alert('Failed to read the file.');
        reader.readAsText(file);
    };

    return { settings, panelProps, exportSettings, importSettings };
}
