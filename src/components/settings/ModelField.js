import React, { useState } from 'react';
import { useModelList } from '../useModelList';
import { Field } from '../ui';

const CUSTOM = '__custom__';

const statusText = ({ status, error, models }, provider) => ({
    loading: 'Loading the models your key can use…',
    live: `${models.length} ${models.length === 1 ? 'model' : 'models'} available ${provider === 'Ollama' ? 'in your local Ollama' : 'to your key'}.`,
    suggested: 'Showing suggestions. Add your API key to load the models your account can use.',
    error: `${error} Showing suggestions.`,
}[status]);

const optionText = (m) => `${m.label}${m.label !== m.value ? ` (${m.value})` : ''}${m.thinking ? ', thinking' : ''}`;

/** Live model list for the provider, with a free-text escape hatch. */
export function ModelField({ settings, update }) {
    const { llmProvider: provider, llmModel: model } = settings;
    const [custom, setCustom] = useState(false);
    const list = useModelList(provider, settings);
    const listed = list.models.some(m => m.value === model);

    const onSelect = (e) => {
        setCustom(e.target.value === CUSTOM);
        if (e.target.value !== CUSTOM) update('llmModel', e.target.value);
    };
    return (
        <>
            <Field id="llmModel" label="Model" hint={<span role="status">{statusText(list, provider)}</span>}>
                <select id="llmModel" className="input" value={custom ? CUSTOM : model} onChange={onSelect}>
                    {!listed && model && <option value={model}>{model} (saved, not in {list.status === 'live' ? 'your account list' : 'suggestions'})</option>}
                    {list.models.map(m => <option key={m.value} value={m.value}>{optionText(m)}</option>)}
                    <option value={CUSTOM}>Other model ID…</option>
                </select>
            </Field>
            {custom && (
                <Field id="customModel" label="Model ID" hint="Exactly as the provider writes it.">
                    <input id="customModel" className="input font-mono" spellCheck={false} value={model} onChange={e => update('llmModel', e.target.value.trim())} />
                </Field>
            )}
        </>
    );
}
