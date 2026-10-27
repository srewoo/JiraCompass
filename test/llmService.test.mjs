import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { callLLM, costTracker } from '../src/llmService.js';
import { JiraError, ERROR_TYPES } from '../src/jiraApi.js';

// Fake background proxy: every provider call goes through chrome.runtime.sendMessage({ action: 'proxyLLMCall' }).
// `reply(req)` returns { status, body } like the service worker's fetch would.
let sent;
function installProxy(reply) {
    sent = [];
    globalThis.chrome = {
        runtime: {
            lastError: undefined,
            sendMessage(msg, cb) {
                const req = { ...msg, json: msg.body ? JSON.parse(msg.body) : null };
                sent.push(req);
                const { status = 200, body } = reply(req, sent.length);
                const data = typeof body === 'string' ? body : JSON.stringify(body);
                queueMicrotask(() => cb({ success: status < 300, status, data }));
            },
        },
    };
}
const S = { temperature: 0.3, topP: 0.8 };

beforeEach(() => costTracker.clear());

test('Gemini: key in header not URL, sampling and JSON mode in generationConfig', async () => {
    installProxy(() => ({ body: { candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] } }));
    const out = await callLLM('hi', { provider: 'Gemini', apiKey: 'G-KEY', model: 'gemini-2.5-flash', isJson: true, tokenSize: 1234, sampling: S });
    const [req] = sent;
    assert.equal(req.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    assert.ok(!req.url.includes('G-KEY'));
    assert.equal(req.headers['x-goog-api-key'], 'G-KEY');
    assert.deepEqual(req.json.generationConfig, { maxOutputTokens: 1234, temperature: 0.3, topP: 0.8, responseMimeType: 'application/json' });
    assert.deepEqual(req.json.contents, [{ role: 'user', parts: [{ text: 'hi' }] }]);
    assert.deepEqual(out.response, { a: 1 });
    assert.equal(out.cost.provider, 'Gemini');
});

test('OpenAI: max_completion_tokens, sampling only for non-reasoning models, real usage for cost', async () => {
    installProxy(() => ({ body: { choices: [{ message: { content: ' done ' } }], usage: { prompt_tokens: 1000, completion_tokens: 1000 } } }));
    const out = await callLLM('hi', { provider: 'OpenAI', openAIApiKey: 'O-KEY', model: 'gpt-4.1-mini', isJson: true, sampling: S });
    let { json, headers, url } = sent[0];
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(headers.Authorization, 'Bearer O-KEY');
    assert.equal(json.max_completion_tokens, 8000);
    assert.equal(json.max_tokens, undefined);
    assert.equal(json.temperature, 0.3);
    assert.equal(json.top_p, 0.8);
    assert.deepEqual(json.response_format, { type: 'json_object' });
    assert.equal(out.response, 'done');
    assert.equal(out.cost.inputTokens, 1000);
    assert.ok(Math.abs(out.cost.totalCost - 0.002) < 1e-9, 'gpt-4.1-mini list price for 1K in + 1K out');

    await callLLM('hi', { provider: 'OpenAI', openAIApiKey: 'O-KEY', model: 'gpt-5-mini', sampling: S });
    ({ json } = sent[1]);
    assert.equal(json.temperature, undefined, 'reasoning models get no sampling params');
    assert.equal(json.response_format, undefined);
});

test('Claude: API headers, no sampling, text blocks joined, refusal surfaced', async () => {
    installProxy(() => ({ body: { content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'Hello' }, { type: 'text', text: 'world' }], usage: { input_tokens: 5, output_tokens: 2 } } }));
    const out = await callLLM('hi', { provider: 'Claude', claudeApiKey: 'C-KEY', model: 'claude-haiku-5-5', sampling: S });
    const { headers, json, url } = sent[0];
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(headers['x-api-key'], 'C-KEY');
    assert.equal(headers['anthropic-version'], '2023-06-01');
    assert.deepEqual(json, { model: 'claude-haiku-5-5', max_tokens: 8000, messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(out.response, 'Hello world');

    installProxy(() => ({ body: { content: [{ type: 'text', text: '' }], stop_reason: 'refusal' } }));
    await assert.rejects(callLLM('hi', { provider: 'Claude', claudeApiKey: 'C-KEY', sampling: {} }), /declined this request/);
});

test('Ollama: local endpoint, JSON format and num_predict; 403 explains OLLAMA_ORIGINS', async () => {
    installProxy(() => ({ body: { response: 'ok' } }));
    const out = await callLLM('hi', { provider: 'Ollama', model: 'qwen2.5', isJson: true, tokenSize: 500, sampling: S });
    const { url, json } = sent[0];
    assert.equal(url, 'http://localhost:11434/api/generate');
    assert.deepEqual(json, { prompt: 'hi', model: 'qwen2.5', stream: false, format: 'json', options: { num_predict: 500, temperature: 0.3, top_p: 0.8 } });
    assert.equal(out.response, 'ok');
    assert.equal(out.cost.totalCost, 0);

    installProxy(() => ({ status: 403, body: 'forbidden' }));
    await assert.rejects(callLLM('hi', { provider: 'Ollama', sampling: {} }), /OLLAMA_ORIGINS=chrome-extension/);
});

test('a model that rejects temperature is retried once without it, and remembered', async () => {
    const model = 'gpt-4.1-custom-for-retry-test';
    installProxy((req) => (req.json.temperature !== undefined
        ? { status: 400, body: { error: { message: "Unsupported parameter: 'temperature' is not supported with this model." } } }
        : { body: { choices: [{ message: { content: 'fine' } }] } }));
    const out = await callLLM('hi', { provider: 'OpenAI', openAIApiKey: 'k', model, sampling: S });
    assert.equal(out.response, 'fine');
    assert.equal(sent.length, 2);
    assert.equal(sent[0].json.temperature, 0.3);
    assert.equal(sent[1].json.temperature, undefined);

    await callLLM('again', { provider: 'OpenAI', openAIApiKey: 'k', model, sampling: S });
    assert.equal(sent.length, 3, 'no second rejection for a remembered model');
    assert.equal(sent[2].json.temperature, undefined);
});

test('other provider errors are not retried and map to typed errors', async () => {
    installProxy(() => ({ status: 400, body: 'context length exceeded' }));
    await assert.rejects(callLLM('hi', { provider: 'OpenAI', openAIApiKey: 'k', model: 'gpt-4.1', sampling: S }), (e) => e instanceof JiraError && e.type === ERROR_TYPES.UNKNOWN);
    assert.equal(sent.length, 1);

    installProxy(() => ({ status: 401, body: 'Unauthorized' }));
    await assert.rejects(callLLM('hi', { provider: 'Gemini', apiKey: 'bad', sampling: {} }), (e) => e.type === ERROR_TYPES.AUTH && /Invalid Gemini API key/.test(e.message));

    installProxy(() => ({ status: 429, body: 'rate limit' }));
    await assert.rejects(callLLM('hi', { provider: 'Claude', claudeApiKey: 'k', sampling: {} }), (e) => e.type === ERROR_TYPES.API_LIMIT);
});

test('input validation fails before any request', async () => {
    installProxy(() => assert.fail('no request expected'));
    await assert.rejects(callLLM('  ', { provider: 'Gemini' }), (e) => e.type === ERROR_TYPES.INVALID_INPUT);
    await assert.rejects(callLLM('hi', { provider: 'Nope', sampling: {} }), /Unsupported LLM provider/);
    await assert.rejects(callLLM('hi', { provider: 'OpenAI', sampling: {} }), (e) => e.type === ERROR_TYPES.AUTH && /key is missing/.test(e.message));
    assert.equal(sent.length, 0);
});
