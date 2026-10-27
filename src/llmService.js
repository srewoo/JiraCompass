import { log } from './utils.js';
import { JiraError, ERROR_TYPES } from './jiraApi.js';
import { getSettings } from './settingsStore.js';
import { recordCost } from './costHistory.js';

// Suggested models per provider; users can also type any model ID.
// Prices are USD per 1K tokens (input, output), list prices as of 2026-10. Estimates only.
export const LLM_MODELS = {
    Gemini: [
        { label: 'Gemini 2.5 Flash', value: 'gemini-2.5-flash', input: 0.0003, output: 0.0025 },
        { label: 'Gemini 2.5 Flash-Lite', value: 'gemini-2.5-flash-lite', input: 0.0001, output: 0.0004 },
        { label: 'Gemini 2.5 Pro', value: 'gemini-2.5-pro', input: 0.00125, output: 0.01 },
    ],
    OpenAI: [
        { label: 'GPT-4.1', value: 'gpt-4.1', input: 0.002, output: 0.008 },
        { label: 'GPT-4.1 Mini', value: 'gpt-4.1-mini', input: 0.0004, output: 0.0016 },
        { label: 'GPT-5', value: 'gpt-5', input: 0.00125, output: 0.01 },
        { label: 'GPT-5 Mini', value: 'gpt-5-mini', input: 0.00025, output: 0.002 },
    ],
    Claude: [
        { label: 'Claude Opus 5.5', value: 'claude-opus-5-5', input: 0.004, output: 0.02 },
        { label: 'Claude Sonnet 5.5', value: 'claude-sonnet-5-5', input: 0.002, output: 0.01 },
        { label: 'Claude Haiku 5.5', value: 'claude-haiku-5-5', input: 0.0001, output: 0.0005 },
    ],
    Ollama: [
        { label: 'Gemma 3', value: 'gemma3', input: 0, output: 0 },
        { label: 'Llama 3.3', value: 'llama3.3', input: 0, output: 0 },
        { label: 'Qwen 2.5', value: 'qwen2.5', input: 0, output: 0 },
    ],
};

export const DEFAULT_MODEL = Object.fromEntries(Object.entries(LLM_MODELS).map(([p, list]) => [p, list[0].value]));

// Fallback price for a model ID not in the catalog: the provider's priciest listed model, so estimates err high.
function priceFor(provider, model) {
    const list = LLM_MODELS[provider] || [];
    return list.find(m => m.value === model)
        || list.reduce((max, m) => (m.output > (max?.output ?? -1) ? m : max), null)
        || { input: 0, output: 0 };
}

// Saved by older versions: one never existed, one is retired. Mapped to the provider default.
const RETIRED_MODELS = new Set(['claude-haiku-4-20250414', 'gemini-2.0-flash']);

export function resolveModel(provider, model) {
    const m = (model || '').trim();
    return !m || RETIRED_MODELS.has(m) ? DEFAULT_MODEL[provider] : m;
}

const isOpenAIReasoning = (model) => /^(o\d|gpt-5)/i.test(model || '');
// Google asks to keep Gemini 3+ thinking models at their default temperature.
const isGeminiFixedSampling = (model) => /^gemini-([3-9]|\d{2})/i.test(model || '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

// Learned at runtime: thinking flags from model listings, and models that rejected sampling params.
const thinkingModels = new Set();
const noSamplingModels = new Set();
const modelKey = (provider, model) => `${provider}:${model}`;

/** True for reasoning/thinking models that must not receive temperature/top-p. */
export function isThinkingModel(provider, model) {
    if (noSamplingModels.has(modelKey(provider, model))) return true;
    switch (provider) {
        case 'Claude': return true; // current Claude models reject temperature/top_p with a 400
        case 'OpenAI': return isOpenAIReasoning(model) || thinkingModels.has(modelKey(provider, model));
        case 'Gemini': return isGeminiFixedSampling(model);
        default: return false; // Ollama accepts sampling options on every model, thinking ones included
    }
}

/** Which sampling params a provider/model accepts, in that provider's field names. */
export function samplingFor(provider, model, { temperature, topP } = {}) {
    if (isThinkingModel(provider, model)) return {};
    const t = num(temperature);
    const p = num(topP);
    const pick = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
    switch (provider) {
        case 'Gemini': return pick({ temperature: t, topP: p });
        case 'OpenAI': return pick({ temperature: t, top_p: p });
        case 'Ollama': return pick({ temperature: t, top_p: p });
        default: return {};
    }
}

/** A provider error saying the model refuses temperature/top-p, so the call can be retried without them. */
export function isSamplingRejection(message = '') {
    return /temperature|top_p|topP/i.test(message)
        && /unsupported|not supported|does not support|only the default|not allowed|invalid|deprecated/i.test(message);
}

// --- Live model listing (uses the user's own key; cached per provider + key for the session) ---

const CHAT_EXCLUDE = /(embed|audio|realtime|tts|transcribe|image|imagen|veo|search|moderation|instruct|codex|aqa|live|learnlm|computer-use|robotics)/i;

/** Turns a provider's list-models response into [{ value, label, thinking }], chat-capable models only. */
export function parseModelList(provider, data) {
    let models = [];
    if (provider === 'Gemini') {
        models = (data?.models || [])
            .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
            .map(m => ({ value: String(m.name || '').replace(/^models\//, ''), label: m.displayName || m.name, thinking: !!m.thinking }))
            .filter(m => /^gemini/i.test(m.value));
    } else if (provider === 'OpenAI') {
        models = (data?.data || [])
            .map(m => ({ value: m.id, label: m.id, thinking: isOpenAIReasoning(m.id) }))
            .filter(m => /^(gpt-|o\d|chatgpt-)/i.test(m.value));
    } else if (provider === 'Claude') {
        models = (data?.data || []).map(m => ({ value: m.id, label: m.display_name || m.id, thinking: true }));
    } else if (provider === 'Ollama') {
        models = (data?.models || []).map(m => ({ value: m.name || m.model, label: m.name || m.model, thinking: false }));
    }
    const seen = new Set();
    return models
        .filter(m => m.value && !CHAT_EXCLUDE.test(m.value) && !seen.has(m.value) && seen.add(m.value))
        .sort((a, b) => b.value.localeCompare(a.value, undefined, { numeric: true }));
}

const listCache = new Map();

/** Models the user's key can actually call. Throws with a readable message when the key is wrong. */
export async function listModels(provider, { apiKey, openAIApiKey, claudeApiKey } = {}) {
    const requests = {
        Gemini: apiKey && ['https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { 'x-goog-api-key': apiKey }],
        OpenAI: openAIApiKey && ['https://api.openai.com/v1/models', { Authorization: `Bearer ${openAIApiKey}` }],
        Claude: claudeApiKey && ['https://api.anthropic.com/v1/models?limit=1000', { 'x-api-key': claudeApiKey, 'anthropic-version': '2023-06-01' }],
        Ollama: ['http://localhost:11434/api/tags', {}],
    };
    const req = requests[provider];
    if (!req) return [];
    const [url, headers] = req;
    const cacheKey = `${provider}:${JSON.stringify(headers)}`;
    if (!listCache.has(cacheKey)) {
        const pending = proxyFetch(url, { method: 'GET', headers })
            .then(text => parseModelList(provider, JSON.parse(text)))
            .catch((e) => {
                listCache.delete(cacheKey);
                const m = e.message || '';
                if (/401|403|API_KEY_INVALID|invalid x-api-key|Incorrect API key/i.test(m)) throw new Error(`${provider} rejected this API key.`);
                if (provider === 'Ollama') throw new Error('Ollama is not reachable on localhost:11434.');
                throw new Error(`Could not load ${provider} models: ${m.slice(0, 120)}`);
            });
        listCache.set(cacheKey, pending);
    }
    const models = await listCache.get(cacheKey);
    models.filter(m => m.thinking).forEach(m => thinkingModels.add(modelKey(provider, m.value)));
    return models;
}

export const costTracker = {
    costs: [],

    estimateTokens(text) {
        if (!text) return 0;
        return Math.ceil(text.length / 4);
    },

    addCost(provider, model, inputTokens, outputTokens, prompt, response) {
        const modelPricing = priceFor(provider, model);

        const inputCost = (inputTokens / 1000) * modelPricing.input;
        const outputCost = (outputTokens / 1000) * modelPricing.output;
        const totalCost = inputCost + outputCost;

        const entry = {
            timestamp: Date.now(),
            provider,
            model,
            inputTokens,
            outputTokens,
            inputCost,
            outputCost,
            totalCost,
            promptLength: prompt?.length || 0,
            responseLength: response?.length || 0
        };

        this.costs.push(entry);
        recordCost(entry); // monthly rollup survives closing the panel
        return entry;
    },

    getTotalCost() {
        return this.costs.reduce((sum, entry) => sum + entry.totalCost, 0);
    },

    getTotalCosts() {
        return this.costs.reduce((acc, cost) => ({
            totalTokens: acc.totalTokens + (cost.inputTokens + cost.outputTokens),
            totalCost: acc.totalCost + cost.totalCost,
            callCount: acc.callCount + 1
        }), { totalTokens: 0, totalCost: 0, callCount: 0 });
    },

    getCostsByProvider() {
        const byProvider = {};
        this.costs.forEach(cost => {
            if (!byProvider[cost.provider]) {
                byProvider[cost.provider] = { totalTokens: 0, totalCost: 0, callCount: 0 };
            }
            byProvider[cost.provider].totalTokens += (cost.inputTokens + cost.outputTokens);
            byProvider[cost.provider].totalCost += cost.totalCost;
            byProvider[cost.provider].callCount += 1;
        });
        return byProvider;
    },

    getSessionCosts() {
        return [...this.costs];
    },

    clear() {
        this.costs = [];
    },

    clearCosts() {
        this.costs = [];
    }
};

const OLLAMA_URL = 'http://localhost:11434/api/generate';

// Send fetch through background.js service worker to avoid CORS
function proxyFetch(url, fetchOptions) {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({
            action: 'proxyLLMCall',
            url,
            method: fetchOptions.method || 'POST',
            headers: fetchOptions.headers || {},
            body: fetchOptions.body
        }, (response) => {
            if (chrome.runtime.lastError) {
                reject(new Error(`Background proxy error: ${chrome.runtime.lastError.message}`));
                return;
            }
            if (!response) {
                reject(new Error('No response from background proxy'));
                return;
            }
            if (!response.success) {
                if (response.error) {
                    reject(new Error(response.error));
                } else {
                    reject(new Error(`API call failed with status: ${response.status}. Body: ${response.data}`));
                }
                return;
            }
            resolve(response.data);
        });
    });
}

function buildStructuredErrorFromProvider(error, provider) {
    const msg = error.message || '';
    if (msg.includes('401') || msg.includes('Unauthorized') || msg.includes('API_KEY_INVALID')) {
        throw new JiraError(`Invalid ${provider} API key`, ERROR_TYPES.AUTH, { provider });
    }
    if (msg.includes('429') || msg.includes('rate limit') || msg.includes('QUOTA_EXCEEDED')) {
        throw new JiraError(`${provider} API rate limit exceeded`, ERROR_TYPES.API_LIMIT, { provider });
    }
    if (msg.includes('NetworkError') || msg.includes('Failed to fetch')) {
        throw new JiraError(`Network error connecting to ${provider} API`, ERROR_TYPES.NETWORK, { provider });
    }
    throw new JiraError(`${provider} API error: ${msg}`, ERROR_TYPES.UNKNOWN, { provider, originalError: error });
}

async function callGemini(prompt, options) {
    const { apiKey, model, isJson, trackCost, inputTokens, maxTokens, sampling } = options;
    if (!apiKey) {
        throw new JiraError('Gemini API key is missing. Please set it in the settings panel.', ERROR_TYPES.AUTH, { provider: 'Gemini' });
    }

    const selectedModel = model || DEFAULT_MODEL.Gemini;
    // Key goes in a header, not the URL, so it never lands in logs or history.
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${selectedModel}:generateContent`;
    const payload = {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
            maxOutputTokens: maxTokens || 8000,
            ...samplingFor('Gemini', selectedModel, sampling),
        }
    };

    if (isJson) {
        payload.generationConfig.responseMimeType = "application/json";
    }

    const responseText = await proxyFetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(payload),
    });

    const result = JSON.parse(responseText);
    if (!result.candidates?.[0]?.content?.parts?.[0]?.text) {
        throw new Error("Invalid response structure from Gemini API");
    }

    const text = result.candidates[0].content.parts[0].text;
    const parsedResponse = isJson ? JSON.parse(text) : text;

    if (trackCost) {
        const outputTokens = costTracker.estimateTokens(typeof parsedResponse === 'string' ? parsedResponse : JSON.stringify(parsedResponse));
        const costEntry = costTracker.addCost('Gemini', selectedModel, inputTokens, outputTokens, prompt, typeof parsedResponse === 'string' ? parsedResponse : JSON.stringify(parsedResponse));
        return { response: parsedResponse, cost: costEntry };
    }

    return parsedResponse;
}

async function callOpenAI(prompt, options) {
    const { openAIApiKey, model, isJson, trackCost, inputTokens, maxTokens, sampling } = options;
    if (!openAIApiKey) {
        throw new JiraError('OpenAI API key is missing. Please set it in the settings panel.', ERROR_TYPES.AUTH, { provider: 'OpenAI' });
    }

    const selectedModel = model || DEFAULT_MODEL.OpenAI;
    const payload = {
        model: selectedModel,
        messages: [{ role: "user", content: prompt }],
        // max_completion_tokens works on every current chat model; reasoning models reject max_tokens.
        max_completion_tokens: maxTokens || 8000,
        ...samplingFor('OpenAI', selectedModel, sampling),
        ...(isJson ? { response_format: { type: 'json_object' } } : {}),
    };

    const responseText = await proxyFetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${openAIApiKey}`,
        },
        body: JSON.stringify(payload),
    });

    const result = JSON.parse(responseText);
    if (!result.choices?.[0]?.message?.content) {
        throw new Error("Invalid response structure from OpenAI API");
    }

    const content = result.choices[0].message.content.trim();

    if (trackCost) {
        const actualInputTokens = result.usage?.prompt_tokens || inputTokens;
        const actualOutputTokens = result.usage?.completion_tokens || costTracker.estimateTokens(content);
        const costEntry = costTracker.addCost('OpenAI', selectedModel, actualInputTokens, actualOutputTokens, prompt, content);
        return { response: content, cost: costEntry };
    }

    return content;
}

async function callClaude(prompt, options) {
    const { claudeApiKey, model, trackCost, inputTokens, maxTokens } = options;
    if (!claudeApiKey) {
        throw new JiraError('Claude API key is missing. Please set it in the settings panel.', ERROR_TYPES.AUTH, { provider: 'Claude' });
    }

    const selectedModel = model || DEFAULT_MODEL.Claude;
    const payload = {
        model: selectedModel,
        max_tokens: maxTokens || 8000,
        messages: [{ role: "user", content: prompt }]
    };

    const responseText = await proxyFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': claudeApiKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
    });

    const result = JSON.parse(responseText);
    if (!result.content?.length) {
        throw new Error("Invalid response structure from Claude API");
    }

    if (result.stop_reason === 'refusal') {
        throw new Error('Claude declined this request (refusal). Try rephrasing or another model.');
    }
    const content = result.content.filter(b => b.type === 'text').map(b => b.text).join(' ').trim();

    if (trackCost) {
        const actualInputTokens = result.usage?.input_tokens || inputTokens;
        const actualOutputTokens = result.usage?.output_tokens || costTracker.estimateTokens(content);
        const costEntry = costTracker.addCost('Claude', selectedModel, actualInputTokens, actualOutputTokens, prompt, content);
        return { response: content, cost: costEntry };
    }

    return content;
}

async function callOllama(prompt, options) {
    const { model, isJson, trackCost, inputTokens, maxTokens, sampling } = options;
    const selectedModel = model || DEFAULT_MODEL.Ollama;

    // Through the service worker like other providers; manifest grants localhost:11434.
    let responseText;
    try {
        responseText = await proxyFetch(OLLAMA_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                prompt,
                model: selectedModel,
                stream: false,
                ...(isJson ? { format: 'json' } : {}),
                options: { ...(maxTokens ? { num_predict: maxTokens } : {}), ...samplingFor('Ollama', selectedModel, sampling) },
            }),
        });
    } catch (e) {
        if (/403/.test(e.message)) {
            throw new Error('Ollama rejected the extension origin (403). Start Ollama with OLLAMA_ORIGINS=chrome-extension://* and retry.');
        }
        if (/Failed to fetch|NetworkError/.test(e.message)) {
            throw new Error('Cannot reach Ollama at localhost:11434. Is it running (ollama serve)?');
        }
        throw e;
    }
    const result = JSON.parse(responseText);
    const content = result.response || result.text || JSON.stringify(result);

    if (trackCost) {
        const outputTokens = costTracker.estimateTokens(content);
        const costEntry = costTracker.addCost('Ollama', selectedModel, inputTokens, outputTokens, prompt, content);
        return { response: content, cost: costEntry };
    }

    return content;
}

/** Temperature/top-p from settings; missing settings mean provider defaults. */
async function loadSampling() {
    try {
        const { temperature, topP } = await getSettings(['temperature', 'topP']);
        return { temperature, topP };
    } catch {
        return {};
    }
}

export async function callLLM(prompt, options = {}) {
    const { provider, trackCost = true, tokenSize } = options;

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
        log.error('Invalid prompt for LLM call', { prompt });
        throw new JiraError('Invalid or empty prompt provided', ERROR_TYPES.INVALID_INPUT);
    }

    if (!provider || typeof provider !== 'string') {
        log.error('Invalid provider for LLM call', { provider });
        throw new JiraError('Invalid LLM provider specified', ERROR_TYPES.INVALID_INPUT);
    }

    const inputTokens = costTracker.estimateTokens(prompt);
    const sampling = options.sampling ?? await loadSampling();
    const callOptions = {
        ...options,
        model: resolveModel(provider, options.model),
        sampling,
        inputTokens,
        trackCost,
        maxTokens: tokenSize || options.maxTokens || 8000
    };

    const call = (opts) => {
        switch (provider) {
            case 'Gemini': return callGemini(prompt, opts);
            case 'OpenAI': return callOpenAI(prompt, opts);
            case 'Claude': return callClaude(prompt, opts);
            case 'Ollama': return callOllama(prompt, opts);
            default: throw new JiraError(`Unsupported LLM provider: ${provider}`, ERROR_TYPES.INVALID_INPUT);
        }
    };

    try {
        try {
            return await call(callOptions);
        } catch (error) {
            // A thinking model we did not recognise refused temperature/top-p: remember it and retry once without them.
            if (error instanceof JiraError || !isSamplingRejection(error.message)) throw error;
            noSamplingModels.add(modelKey(provider, callOptions.model));
            log.warn(`${provider} ${callOptions.model} rejected sampling params; retrying without them.`);
            return await call(callOptions);
        }
    } catch (error) {
        if (error instanceof JiraError) throw error;
        log.error(`${provider} API call error:`, error);
        buildStructuredErrorFromProvider(error, provider);
    }
}
