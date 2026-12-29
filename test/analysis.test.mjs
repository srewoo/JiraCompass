import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractJql, buildJqlRepairPrompt, generateJql } from '../src/analysis/jql.js';
import { batchAnalyzeTickets, buildBatchTicketPrompt, coerceTicketAnalyses, MAX_AI_TICKETS, TICKETS_PER_PROMPT } from '../src/analysis/ticketAnalysis.js';
import {
    samplingFor, isThinkingModel, isSamplingRejection, parseModelList, resolveModel, DEFAULT_MODEL, LLM_MODELS, costTracker,
} from '../src/llmService.js';
import { splitSecrets, withoutSecrets, SECRET_KEYS } from '../src/settingsStore.js';
import { calculateEpicProgress, aliasStoryPoints } from '../src/jiraApi.js';

test('extractJql strips fences, prose and trailing semicolons', () => {
    assert.equal(extractJql('```jql\nproject = ABC AND status = Open\n```'), 'project = ABC AND status = Open');
    assert.equal(extractJql('Here is your query:\n`assignee = currentUser() ORDER BY created DESC`;'), 'assignee = currentUser() ORDER BY created DESC');
    assert.equal(extractJql('JQL: priority in (High, Highest)'), 'priority in (High, Highest)');
    assert.equal(extractJql('"Story Points" > 3'), '"Story Points" > 3');
    assert.equal(extractJql(''), '');
    assert.match(buildJqlRepairPrompt('bugs', 'projct = X', ['Field projct does not exist']), /Field projct does not exist/);
});

test('sampling params: thinking models get none, others get provider field names', () => {
    const s = { temperature: 0.3, topP: 0.8 };
    assert.deepEqual(samplingFor('Claude', 'claude-sonnet-5-5', s), {});
    assert.deepEqual(samplingFor('OpenAI', 'gpt-5-mini', s), {});
    assert.deepEqual(samplingFor('OpenAI', 'o3-mini', s), {});
    assert.deepEqual(samplingFor('OpenAI', 'gpt-4.1', s), { temperature: 0.3, top_p: 0.8 });
    assert.deepEqual(samplingFor('Gemini', 'gemini-2.5-flash', s), { temperature: 0.3, topP: 0.8 });
    assert.deepEqual(samplingFor('Gemini', 'gemini-3-pro', s), {});
    assert.deepEqual(samplingFor('Ollama', 'qwen3', s), { temperature: 0.3, top_p: 0.8 });
    assert.deepEqual(samplingFor('OpenAI', 'gpt-4.1', {}), {}, 'unset values are not sent');
    assert.equal(isThinkingModel('OpenAI', 'gpt-4.1'), false);
});

test('isSamplingRejection recognises provider errors about temperature/top_p only', () => {
    assert.ok(isSamplingRejection("API call failed with status: 400. Body: {\"error\":{\"message\":\"Unsupported parameter: 'temperature' is not supported with this model.\"}}"));
    assert.ok(isSamplingRejection("'top_p' does not support 0.8 with this model. Only the default (1) value is supported."));
    assert.ok(!isSamplingRejection('API call failed with status: 401. Body: invalid key'));
    assert.ok(!isSamplingRejection('temperature is fine but quota exceeded'));
});

test('parseModelList keeps chat models only and marks thinking models', () => {
    const gemini = parseModelList('Gemini', { models: [
        { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'], thinking: true },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
    ] });
    assert.deepEqual(gemini, [{ value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', thinking: true }]);

    const openai = parseModelList('OpenAI', { data: [
        { id: 'gpt-4.1' }, { id: 'gpt-5-mini' }, { id: 'text-embedding-3-small' }, { id: 'whisper-1' },
        { id: 'gpt-4o-realtime-preview' }, { id: 'dall-e-3' }, { id: 'o3' },
    ] });
    assert.deepEqual(openai.map(m => m.value).sort(), ['gpt-4.1', 'gpt-5-mini', 'o3']);
    assert.equal(openai.find(m => m.value === 'gpt-4.1').thinking, false);
    assert.equal(openai.find(m => m.value === 'o3').thinking, true);

    const claude = parseModelList('Claude', { data: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }] });
    assert.deepEqual(claude, [{ value: 'claude-opus-5-5', label: 'Claude Opus 5.5', thinking: true }]);

    const ollama = parseModelList('Ollama', { models: [{ name: 'llama3.3:latest' }, { name: 'nomic-embed-text' }] });
    assert.deepEqual(ollama.map(m => m.value), ['llama3.3:latest']);
    assert.deepEqual(parseModelList('Gemini', null), []);
});

test('saved invalid or retired model IDs map to the provider default', () => {
    assert.equal(resolveModel('Claude', 'claude-haiku-4-20250414'), DEFAULT_MODEL.Claude);
    assert.equal(resolveModel('Gemini', 'gemini-2.0-flash'), DEFAULT_MODEL.Gemini);
    assert.equal(resolveModel('OpenAI', ''), DEFAULT_MODEL.OpenAI);
    assert.equal(resolveModel('OpenAI', ' gpt-4.1-mini '), 'gpt-4.1-mini');
    assert.ok(!LLM_MODELS.Claude.some(m => m.value === 'claude-haiku-4-20250414'));
});

test('cost estimate uses catalog prices and errs high for unknown models', () => {
    costTracker.clear();
    const known = costTracker.addCost('OpenAI', 'gpt-4.1-mini', 1000, 1000);
    assert.equal(known.totalCost, 0.0004 + 0.0016);
    const unknown = costTracker.addCost('OpenAI', 'some-new-model', 1000, 1000);
    const priciest = Math.max(...LLM_MODELS.OpenAI.map(m => m.output));
    assert.ok(unknown.outputCost >= priciest - 1e-12);
    assert.equal(costTracker.addCost('Ollama', 'anything', 5000, 5000).totalCost, 0);
    costTracker.clear();
});

test('secrets are split out of synced settings and export', () => {
    const data = { jiraUrl: 'https://x.atlassian.net', jiraToken: 't', apiKey: 'g', claudeApiKey: 'c', openAIApiKey: 'o', gitToken: 'gt', llmModel: 'm' };
    const { sync, local } = splitSecrets(data);
    assert.deepEqual(Object.keys(local).sort(), [...SECRET_KEYS].sort());
    assert.deepEqual(sync, { jiraUrl: 'https://x.atlassian.net', llmModel: 'm' });
    assert.deepEqual(withoutSecrets(data), sync);
});

test('epic progress uses status categories so custom workflow names count correctly', () => {
    const t = (name, key, sp) => ({ fields: { status: { name, statusCategory: { key } }, storyPoints: sp } });
    const p = calculateEpicProgress([
        t('Shipped', 'done', 5), t('QA Sign-off', 'indeterminate', 3), t('Backlog', 'new', 2),
        { fields: { status: { name: 'Closed' } } }, // no category: falls back to the name
    ]);
    assert.equal(p.completedStories, 2);
    assert.equal(p.inProgressStories, 1);
    assert.equal(p.todoStories, 1);
    assert.equal(p.totalStoryPoints, 10);
    assert.equal(p.completedStoryPoints, 5);
    assert.equal(p.percentComplete, 50);
});

test('aliasStoryPoints copies the site-specific field', () => {
    const issue = aliasStoryPoints({ fields: { customfield_10028: 8 } }, { storyPoints: 'customfield_10028' });
    assert.equal(issue.fields.storyPoints, 8);
    assert.equal(aliasStoryPoints({ fields: {} }, { storyPoints: 'customfield_1' }).fields.storyPoints, undefined);
});

const ticket = (i) => ({ id: `T-${i}`, key: `T-${i}`, summary: `Ticket ${i}`, description: 'desc', status: 'Open' });

// Fake LLM: answers every ticket key found in the prompt, except those listed in `omit`.
const fakeLlm = ({ omit = [], failIf = null } = {}) => {
    const calls = [];
    const llm = async (prompt, opts) => {
        calls.push({ prompt, opts });
        if (failIf && prompt.includes(failIf)) throw new Error('rate limited');
        const keys = [...prompt.matchAll(/^### (\S+)/gm)].map(m => m[1]).filter(k => !omit.includes(k));
        return { response: JSON.stringify({ results: keys.map(key => ({
            key: key.toLowerCase(), rootCause: `Missing null check in ${key}.`, impact: 'data processing',
            technicalAssessment: ['No input guard'], prevention: 'Add contract tests',
        })) }) };
    };
    return { llm, calls };
};

test('batch analysis sends TICKETS_PER_PROMPT tickets per call, caps the run, keeps skipped tickets', async () => {
    const { llm, calls } = fakeLlm();
    const tickets = Array.from({ length: MAX_AI_TICKETS + 7 }, (_, i) => ticket(i));
    const out = await batchAnalyzeTickets(tickets, { provider: 'Gemini' }, {}, 4, { llm, delayMs: 0 });
    assert.equal(calls.length, MAX_AI_TICKETS / TICKETS_PER_PROMPT);
    assert.equal(calls[0].opts.isJson, true);
    assert.equal(calls[0].opts.provider, 'Gemini');
    assert.equal(out.length, tickets.length);
    assert.deepEqual(out.slice(0, 3).map(t => t.key), ['T-0', 'T-1', 'T-2'], 'input order is kept');
    assert.equal(out.filter(t => t.analysisStatus === 'success').length, MAX_AI_TICKETS);
    const skipped = out.filter(t => t.analysisStatus === 'skipped');
    assert.equal(skipped.length, 7);
    assert.equal(skipped[0].rca, 'Unable to determine');
    assert.equal(out[0].rca, 'Missing null check in T-0');
    assert.equal(out[0].impact, 'Data Processing', 'impact is normalised to the known area');
    assert.match(out[0].analysis, /^Root Cause: Missing null check in T-0\nImpact: Data Processing\n\nTechnical Assessment:\n- No input guard\n\nPrevention Strategy:\n- Add contract tests$/);
});

test('batch analysis records failures per chunk and per missing ticket without failing the run', async () => {
    const tickets = Array.from({ length: 23 }, (_, i) => ticket(i));
    const { llm } = fakeLlm({ omit: ['T-3'], failIf: '### T-12' }); // T-12 is in the second chunk (T-10..T-19)
    const progress = [];
    const out = await batchAnalyzeTickets(tickets, {}, { setAnalysisProgress: (p) => progress.push(p) }, 1, { llm, delayMs: 0 });
    const status = (k) => out.find(t => t.key === k).analysisStatus;
    assert.equal(status('T-0'), 'success');
    assert.equal(status('T-3'), 'failed');
    assert.match(out.find(t => t.key === 'T-3').analysis, /did not include this ticket/);
    assert.equal(out.filter(t => t.analysisStatus === 'failed').length, 11);
    const chunkFail = out.find(t => t.key === 'T-15');
    assert.match(chunkFail.analysis, /rate limited/);
    assert.equal(chunkFail.rca, 'Unable to determine', 'failure text never leaks into the RCA column');
    assert.equal(status('T-22'), 'success');
    assert.equal(progress.at(-1), 100);
    await assert.rejects(batchAnalyzeTickets([], {}, {}, 5, { llm }), /No valid tickets/);
    await assert.rejects(batchAnalyzeTickets([ticket(0)], {}, {}, 5, {}), /needs an llm function/);
});

const reply = (...results) => JSON.stringify({ results });

test('missed tickets are asked about once more, on their own', async () => {
    const prompts = [];
    const replies = [reply({ key: 'T-0', rootCause: 'First' }, { key: 'T-2', rootCause: '' }), reply({ key: 'T-1', rootCause: 'Second' }, { key: 'T-2', rootCause: 'Third' })];
    const llm = async (p) => { prompts.push(p); return replies.shift(); };
    const out = await batchAnalyzeTickets([ticket(0), ticket(1), ticket(2)], {}, {}, 1, { llm, delayMs: 0 });
    assert.deepEqual(out.map(t => t.rca), ['First', 'Second', 'Third']);
    assert.equal(prompts.length, 2, 'one retry at most');
    assert.deepEqual(prompts[1].match(/^### .*$/gm), ['### T-1', '### T-2'], 'the retry leaves out analysed tickets');
});

test('a ticket still without a result says why, and logs no warning', async (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    let calls = 0;
    const llm = async () => { calls += 1; return reply({ key: 'T-0', rootCause: '' }); };
    const out = await batchAnalyzeTickets([ticket(0), ticket(1)], {}, {}, 1, { llm, delayMs: 0 });
    assert.equal(calls, 2);
    assert.match(out[0].analysis, /found no root cause/);
    assert.match(out[1].analysis, /did not include this ticket/);
    assert.equal(warn.mock.callCount(), 0);
});

test('a failed retry keeps the first results and is logged as an error', async (t) => {
    const error = t.mock.method(console, 'error', () => {});
    let calls = 0;
    const llm = async () => { calls += 1; if (calls > 1) throw new Error('rate limited'); return reply({ key: 'T-0', rootCause: 'First' }); };
    const out = await batchAnalyzeTickets([ticket(0), ticket(1)], {}, {}, 1, { llm, delayMs: 0 });
    assert.deepEqual(out.map(t => t.analysisStatus), ['success', 'failed']);
    assert.equal(error.mock.callCount(), 1);
});

test('batch analysis survives fenced or garbage AI output', async () => {
    const fenced = async () => '```json\n{"results":[{"key":"T-0","rootCause":"Race in cache warmup","impact":"Performance"}]}\n```';
    const [ok] = await batchAnalyzeTickets([ticket(0)], {}, {}, 1, { llm: fenced, delayMs: 0 });
    assert.equal(ok.rca, 'Race in cache warmup');
    const garbage = async () => 'Sorry, I cannot help with that.';
    const [bad] = await batchAnalyzeTickets([ticket(0)], {}, {}, 1, { llm: garbage, delayMs: 0 });
    assert.equal(bad.analysisStatus, 'failed');
    assert.match(bad.analysis, /did not return JSON/);
});

test('coerceTicketAnalyses drops unknown keys, duplicates and empty root causes', () => {
    const r = coerceTicketAnalyses({ results: [
        { key: 'A-1', rootCause: 'Real cause', impact: 'Something new and specific' },
        { key: 'A-1', rootCause: 'Duplicate' },
        { key: 'ZZ-9', rootCause: 'Invented ticket' },
        { key: 'A-2', rootCause: '' },
    ] }, new Set(['A-1', 'A-2']));
    assert.deepEqual([...r.keys()], ['A-1']);
    assert.equal(r.get('A-1').rootCause, 'Real cause');
    assert.equal(r.get('A-1').impact, 'Something new and specific');
});

test('batch prompt truncates long fields and lists every ticket key', () => {
    const prompt = buildBatchTicketPrompt([{ key: 'a-1', summary: 'S', description: 'x'.repeat(5000), comments: 'y'.repeat(5000) }, ticket(2)]);
    assert.ok(!prompt.includes('x'.repeat(1001)));
    assert.ok(!prompt.includes('y'.repeat(601)));
    assert.match(prompt, /^### A-1$/m);
    assert.match(prompt, /^### T-2$/m);
});

test('generateJql repairs once with Jira errors and reports what is still wrong', async () => {
    const prompts = [];
    const replies = ['```\nprojct = ABC\n```', { response: 'project = ABC' }];
    const ask = async (p) => { prompts.push(p); return replies.shift(); };
    const checks = [];
    const check = async (jql) => { checks.push(jql); return jql.startsWith('projct') ? ['Field projct does not exist'] : []; };
    assert.deepEqual(await generateJql('bugs in ABC', { ask, check }), { jql: 'project = ABC', errors: [] });
    assert.deepEqual(checks, ['projct = ABC', 'project = ABC']);
    assert.match(prompts[1], /Field projct does not exist/);
    assert.match(prompts[1], /bugs in ABC/);

    // Valid first time: no repair call.
    const once = await generateJql('q', { ask: async () => 'status = Open', check: async () => [] });
    assert.deepEqual(once, { jql: 'status = Open', errors: [] });

    // Repair still invalid: keep the repaired JQL and return the remaining errors.
    const stubborn = await generateJql('q', { ask: async () => 'bad = 1', check: async () => ['still bad'] });
    assert.deepEqual(stubborn, { jql: 'bad = 1', errors: ['still bad'] });

    // Empty repair reply keeps the original JQL.
    const r = ['x = 1', ''];
    const kept = await generateJql('q', { ask: async () => r.shift(), check: async () => ['nope'] });
    assert.equal(kept.jql, 'x = 1');

    await assert.rejects(generateJql('q', { ask: async () => '', check: async () => [] }), /no JQL/);
});
