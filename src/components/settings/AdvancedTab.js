import React, { useRef, useState } from 'react';
import { DEBUG, simpleCache } from '../../utils';
import { testAll, testStorage } from '../../settingsChecks';
import { Alert, Button } from '../ui';
import { TestButton } from '../TestButton';
import { NumberField } from './NumberField';

const Group = ({ title, note, children }) => (
    <section>
        <h3 className="font-semibold">{title}</h3>
        {note && <p className="text-xs text-muted max-w-prose">{note}</p>}
        <div className="mt-2 space-y-2">{children}</div>
    </section>
);

function Transfer({ exportSettings, importSettings }) {
    const fileRef = useRef(null);
    const [result, setResult] = useState(null);
    const onFile = async (e) => {
        const [file] = e.target.files;
        e.target.value = ''; // lets the same file be chosen again
        if (file) setResult(await importSettings(file));
    };
    return (
        <Group title="Move settings to another computer" note="The export leaves out your Jira token, API keys and git token.">
            <div className="flex flex-wrap gap-2">
                <Button onClick={exportSettings}>Export settings</Button>
                <Button onClick={() => fileRef.current.click()}>Import settings</Button>
                <input ref={fileRef} type="file" accept=".json" hidden aria-label="Settings file" onChange={onFile} />
            </div>
            {result && <Alert tone={result.ok ? 'ok' : 'danger'}><p>{result.message}</p></Alert>}
        </Group>
    );
}

export function AdvancedTab({ settings, update, exportSettings, importSettings }) {
    const [cleared, setCleared] = useState(false);
    const all = { ...settings, email: settings.jiraEmail, token: settings.jiraToken, provider: settings.llmProvider, model: settings.llmModel };

    const onDebug = (e) => {
        localStorage.setItem('jira_compass_debug', String(e.target.checked));
        window.location.reload(); // the flag is read once at load
    };
    return (
        <div className="space-y-8">
            <NumberField id="refreshInterval" label="Refresh every (minutes)" hint="Runs the current analysis again on a timer, which uses AI tokens each time. 0 turns it off."
                min={0} max={1440} integer value={settings.refreshInterval} onSave={v => update('refreshInterval', v)} />
            <Transfer exportSettings={exportSettings} importSettings={importSettings} />
            <Group title="Troubleshooting">
                <TestButton label="Run all checks" run={() => testAll(all)} resetKey={JSON.stringify(settings)} />
                <TestButton label="Test settings storage" run={() => testStorage()} />
                <div className="flex flex-wrap items-center gap-3">
                    <Button onClick={() => { simpleCache.clear(); setCleared(true); }}>Clear cached Jira results</Button>
                    <span role="status" className="text-ok">{cleared ? 'Cleared. The next search reads from Jira.' : ''}</span>
                </div>
                <label className="flex items-center gap-2 min-h-8">
                    <input type="checkbox" checked={DEBUG} onChange={onDebug} />
                    <span>Write debug logs to the console (reloads this page)</span>
                </label>
            </Group>
        </div>
    );
}
