import { useEffect, useState } from 'react';
import { LLM_MODELS, listModels } from '../llmService';

const KEY_FIELD = { Gemini: 'apiKey', OpenAI: 'openAIApiKey', Claude: 'claudeApiKey' };

/**
 * Models available to the user's key for `provider`, loaded live from the provider.
 * Falls back to the built-in suggestions while loading, without a key, or on error.
 * status: 'suggested' | 'loading' | 'live' | 'error'
 */
export function useModelList(provider, keys) {
    const key = KEY_FIELD[provider] ? (keys[KEY_FIELD[provider]] || '').trim() : 'local';
    const fallback = LLM_MODELS[provider] || [];
    const [state, setState] = useState({ models: fallback, status: 'suggested', error: '' });

    useEffect(() => {
        if (!key) {
            setState({ models: fallback, status: 'suggested', error: '' });
            return undefined;
        }
        let cancelled = false;
        setState({ models: fallback, status: 'loading', error: '' });
        // Debounced so typing a key does not fire a request per keystroke.
        const timer = setTimeout(async () => {
            try {
                const models = await listModels(provider, { [KEY_FIELD[provider]]: key });
                if (!cancelled) setState(models.length
                    ? { models, status: 'live', error: '' }
                    : { models: fallback, status: 'error', error: 'No chat models found for this key.' });
            } catch (e) {
                if (!cancelled) setState({ models: fallback, status: 'error', error: e.message });
            }
        }, 600);
        return () => { cancelled = true; clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [provider, key]);

    return state;
}
