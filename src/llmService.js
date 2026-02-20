import { log } from './utils';
import { JiraError, ERROR_TYPES } from './jiraApi';

export const costTracker = {
    costs: [],

    pricing: {
        'Gemini': {
            'gemini-2.0-flash': { input: 0.000075, output: 0.0003 },
            'gemini-1.5-pro': { input: 0.00125, output: 0.005 },
            'default': { input: 0.000075, output: 0.0003 }
        },
        'OpenAI': {
            'gpt-4o': { input: 0.0025, output: 0.01 },
            'gpt-4o-mini': { input: 0.00015, output: 0.0006 },
            'gpt-4.1': { input: 0.002, output: 0.008 },
            'gpt-4.1-mini': { input: 0.0004, output: 0.0016 },
            'gpt-4.1-nano': { input: 0.0001, output: 0.0004 },
            'gpt-4-turbo': { input: 0.01, output: 0.03 },
            'gpt-3.5-turbo': { input: 0.0005, output: 0.0015 },
            'default': { input: 0.0025, output: 0.01 }
        },
        'Claude': {
            'claude-3-5-sonnet-20241022': { input: 0.003, output: 0.015 },
            'claude-3-5-haiku-20241022': { input: 0.0008, output: 0.004 },
            'claude-3-opus-20240229': { input: 0.015, output: 0.075 },
            'claude-3-7-sonnet-20250219': { input: 0.003, output: 0.015 },
            'default': { input: 0.003, output: 0.015 }
        },
        'Ollama': {
            'default': { input: 0, output: 0 }
        }
    },

    estimateTokens(text) {
        if (!text) return 0;
        return Math.ceil(text.length / 4);
    },

    addCost(provider, model, inputTokens, outputTokens, prompt, response) {
        const providerPricing = this.pricing[provider] || this.pricing['Gemini'];
        const modelPricing = providerPricing[model] || providerPricing['default'];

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
    const { apiKey, model, isJson, trackCost, inputTokens } = options;
    if (!apiKey) {
        throw new JiraError('Gemini API key is missing. Please set it in the settings panel.', ERROR_TYPES.AUTH, { provider: 'Gemini' });
    }

    const selectedModel = model || 'gemini-2.0-flash';
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${selectedModel}:generateContent?key=${apiKey}`;
    const payload = {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
    };

    if (isJson) {
        payload.generationConfig = {
            responseMimeType: "application/json",
            responseSchema: {
                type: "OBJECT",
                properties: {
                    rca: { type: "STRING" },
                    impact: { type: "STRING" },
                },
                required: ["rca", "impact"],
            },
        };
    }

    const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });

    if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`API call failed with status: ${response.status}. Body: ${errorBody}`);
    }

    const result = await response.json();
    if (!result.candidates?.[0]?.content?.parts?.[0]?.text) {
        throw new Error("Invalid response structure from Gemini API");
    }

    const text = result.candidates[0].content.parts[0].text;
    const responseText = isJson ? JSON.parse(text) : text;

    if (trackCost) {
        const outputTokens = costTracker.estimateTokens(typeof responseText === 'string' ? responseText : JSON.stringify(responseText));
        const costEntry = costTracker.addCost('Gemini', selectedModel, inputTokens, outputTokens, prompt, typeof responseText === 'string' ? responseText : JSON.stringify(responseText));
        return { response: responseText, cost: costEntry };
    }

    return responseText;
}

async function callOpenAI(prompt, options) {
    const { openAIApiKey, model, trackCost, inputTokens } = options;
    if (!openAIApiKey) {
        throw new JiraError('OpenAI API key is missing. Please set it in the settings panel.', ERROR_TYPES.AUTH, { provider: 'OpenAI' });
    }

    const selectedModel = model || 'gpt-4o';
    const payload = {
        model: selectedModel,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.2,
        max_tokens: 8000,
    };

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${openAIApiKey}`,
        },
        body: JSON.stringify(payload),
    });

    if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`OpenAI API call failed with status: ${response.status}. Body: ${errorBody}`);
    }

    const result = await response.json();
    if (!result.choices?.[0]?.message?.content) {
        throw new Error("Invalid response structure from OpenAI API");
    }

    const responseText = result.choices[0].message.content.trim();

    if (trackCost) {
        const actualInputTokens = result.usage?.prompt_tokens || inputTokens;
        const actualOutputTokens = result.usage?.completion_tokens || costTracker.estimateTokens(responseText);
        const costEntry = costTracker.addCost('OpenAI', selectedModel, actualInputTokens, actualOutputTokens, prompt, responseText);
        return { response: responseText, cost: costEntry };
    }

    return responseText;
}

async function callClaude(prompt, options) {
    const { claudeApiKey, model, trackCost, inputTokens } = options;
    if (!claudeApiKey) {
        throw new JiraError('Claude API key is missing. Please set it in the settings panel.', ERROR_TYPES.AUTH, { provider: 'Claude' });
    }

    const selectedModel = model || 'claude-3-5-sonnet-20241022';
    const payload = {
        model: selectedModel,
        max_tokens: 8000,
        messages: [{ role: "user", content: prompt }]
    };

    const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': claudeApiKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
    });

    if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Claude API call failed with status: ${response.status}. Body: ${errorBody}`);
    }

    const result = await response.json();
    if (!result.content?.length) {
        throw new Error("Invalid response structure from Claude API");
    }

    const responseText = result.content.map(block => block.text).join(' ').trim();

    if (trackCost) {
        const actualInputTokens = result.usage?.input_tokens || inputTokens;
        const actualOutputTokens = result.usage?.output_tokens || costTracker.estimateTokens(responseText);
        const costEntry = costTracker.addCost('Claude', selectedModel, actualInputTokens, actualOutputTokens, prompt, responseText);
        return { response: responseText, cost: costEntry };
    }

    return responseText;
}

async function callOllama(prompt, options) {
    const { model, trackCost, inputTokens } = options;
    const selectedModel = model || 'llama3';

    const response = await fetch('http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, model: selectedModel, stream: false })
    });

    if (!response.ok) {
        throw new Error(`Ollama API error: ${response.status}`);
    }

    const result = await response.json();
    const responseText = result.response || result.text || JSON.stringify(result);

    if (trackCost) {
        const outputTokens = costTracker.estimateTokens(responseText);
        const costEntry = costTracker.addCost('Ollama', selectedModel, inputTokens, outputTokens, prompt, responseText);
        return { response: responseText, cost: costEntry };
    }

    return responseText;
}

export async function callLLM(prompt, options = {}) {
    const { provider, trackCost = true } = options;

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
        log.error('Invalid prompt for LLM call', { prompt });
        throw new JiraError('Invalid or empty prompt provided', ERROR_TYPES.INVALID_INPUT);
    }

    if (!provider || typeof provider !== 'string') {
        log.error('Invalid provider for LLM call', { provider });
        throw new JiraError('Invalid LLM provider specified', ERROR_TYPES.INVALID_INPUT);
    }

    const inputTokens = costTracker.estimateTokens(prompt);
    const callOptions = { ...options, inputTokens, trackCost };

    try {
        switch (provider) {
            case 'Gemini':
                return await callGemini(prompt, callOptions);
            case 'OpenAI':
                return await callOpenAI(prompt, callOptions);
            case 'Claude':
                return await callClaude(prompt, callOptions);
            case 'Ollama':
                return await callOllama(prompt, callOptions);
            default:
                throw new JiraError(`Unsupported LLM provider: ${provider}`, ERROR_TYPES.INVALID_INPUT);
        }
    } catch (error) {
        if (error instanceof JiraError) throw error;
        log.error(`${provider} API call error:`, error);
        buildStructuredErrorFromProvider(error, provider);
    }
}
