import React from 'react';
import { LLM_MODELS, isThinkingModel } from '../../llmService';
import { testAI } from '../../settingsChecks';
import { Alert, Field } from '../ui';
import { TestButton } from '../TestButton';
import { ModelField } from './ModelField';
import { NumberField } from './NumberField';

const PROVIDERS = {
    Gemini: { company: 'Google', keyField: 'apiKey' },
    OpenAI: { company: 'OpenAI', keyField: 'openAIApiKey' },
    Claude: { company: 'Anthropic', keyField: 'claudeApiKey' },
    Ollama: { company: null, keyField: null },
};

const DataNotice = ({ company }) => (company ? (
    <Alert tone="warn" role="note" title={`Ticket data is sent to ${company}`}>
        <p>Summaries, descriptions, comments, statuses and assignee names go to {company} with your API key. Check your company's policy before analyzing confidential projects. Nothing is sent to the extension's authors.</p>
    </Alert>
) : (
    <Alert role="note" title="Data stays on this computer"><p>Ticket text is sent only to your local Ollama server.</p></Alert>
));

function Sampling({ settings, update }) {
    const off = isThinkingModel(settings.llmProvider, settings.llmModel);
    return (
        <details>
            <summary className="py-2 font-semibold">Model parameters</summary>
            <div className="mt-2 space-y-4">
                <NumberField id="tokenSize" label="Max tokens" hint="Longest reply the AI may write." min={256} max={32000} step={256} integer value={settings.tokenSize} onSave={v => update('tokenSize', v)} />
                <div className="grid grid-cols-2 gap-4">
                    <NumberField id="temperature" label="Temperature" hint="Lower is more consistent." min={0} max={2} step={0.01} disabled={off} value={settings.temperature} onSave={v => update('temperature', v)} />
                    <NumberField id="topP" label="Top-p" min={0} max={1} step={0.01} disabled={off} value={settings.topP} onSave={v => update('topP', v)} />
                </div>
                {off && <p className="text-xs text-muted">{settings.llmModel} is a thinking model. It uses its own temperature and top-p, so these are not sent.</p>}
            </div>
        </details>
    );
}

export function AiTab({ settings, update }) {
    const { llmProvider: provider, llmModel: model, apiKey, openAIApiKey, claudeApiKey, temperature, topP } = settings;
    const { company, keyField } = PROVIDERS[provider] || PROVIDERS.Gemini;
    const values = { provider, model, apiKey, openAIApiKey, claudeApiKey, temperature, topP };

    const onProvider = (e) => {
        update('llmProvider', e.target.value);
        update('llmModel', LLM_MODELS[e.target.value][0].value);
    };
    return (
        <div className="space-y-4">
            <Field id="llmProvider" label="Provider">
                <select id="llmProvider" className="input" value={provider} onChange={onProvider}>
                    {Object.keys(PROVIDERS).map(p => <option key={p} value={p}>{p}</option>)}
                </select>
            </Field>
            {keyField ? (
                <Field id={keyField} label={`${provider} API key`} hint="Stored only on this device, never synced.">
                    <input key={keyField} id={keyField} type="password" autoComplete="off" className="input" value={settings[keyField]} onChange={e => update(keyField, e.target.value)} />
                </Field>
            ) : (
                <p className="text-muted">No key needed. Ollama must run on port 11434 and allow this extension: <code className="font-mono text-xs break-words">OLLAMA_ORIGINS=chrome-extension://*</code></p>
            )}
            <ModelField key={provider} settings={settings} update={update} />
            <DataNotice company={company} />
            <Sampling settings={settings} update={update} />
            <TestButton label="Test AI provider" hint="Sends one short prompt with your key, so it uses a few tokens." run={() => testAI(values)} resetKey={Object.values(values).join('|')} />
        </div>
    );
}
