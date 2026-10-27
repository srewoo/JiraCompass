import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addToRollup, monthKey, MONTHS_KEPT, recordCost, getCostHistory, clearCostHistory } from '../src/costHistory.js';
import { sortTickets, priorityCounts } from '../src/hooks/useTicketTable.js';
import { parseRecommendations, buildInsightsPrompt } from '../src/analysis/insights.js';

const at = (y, m) => new Date(y, m - 1, 15).getTime();

test('cost rollup sums per month and provider, keeping the newest months only', () => {
    let h = addToRollup({}, { timestamp: at(2026, 10), provider: 'Gemini', inputTokens: 100, outputTokens: 50, totalCost: 0.01 });
    h = addToRollup(h, { timestamp: at(2026, 10), provider: 'Claude', inputTokens: 10, outputTokens: 5, totalCost: 0.02 });
    h = addToRollup(h, { timestamp: at(2026, 10), provider: 'Gemini', inputTokens: 1, outputTokens: 1, totalCost: 0.005 });
    const oct = h['2026-10'];
    assert.equal(oct.callCount, 3);
    assert.equal(oct.totalTokens, 167);
    assert.ok(Math.abs(oct.totalCost - 0.035) < 1e-12);
    assert.deepEqual(oct.byProvider.Gemini, { totalCost: 0.015, totalTokens: 152, callCount: 2 });
    assert.equal(oct.byProvider.Claude.callCount, 1);

    for (let m = 1; m <= 12; m++) h = addToRollup(h, { timestamp: at(2027, m), provider: 'X', totalCost: 0 });
    h = addToRollup(h, { timestamp: at(2024, 1), provider: 'X', totalCost: 0 }); // older than everything kept
    const months = Object.keys(h).sort();
    assert.equal(months.length, MONTHS_KEPT);
    assert.equal(months.at(-1), '2027-12');
    assert.ok(!months.includes('2024-01'), 'oldest months dropped');
    assert.equal(monthKey(at(2026, 3)), '2026-03');
});

test('recordCost persists through chrome.storage.local and serialises concurrent writes', async () => {
    const store = {};
    globalThis.chrome = {
        runtime: {},
        storage: { local: {
            get: (keys, cb) => setTimeout(() => cb({ costHistory: store.costHistory }), 1),
            set: (data, cb) => setTimeout(() => { Object.assign(store, structuredClone(data)); cb(); }, 1),
        } },
    };
    const entry = { timestamp: Date.now(), provider: 'OpenAI', inputTokens: 1, outputTokens: 1, totalCost: 0.001 };
    recordCost(entry); recordCost(entry); recordCost(entry);
    const h = await getCostHistory();
    assert.equal(h[monthKey()].callCount, 3, 'no lost updates');
    await clearCostHistory();
    assert.deepEqual(await getCostHistory(), {});
    delete globalThis.chrome;
});

test('table sort orders a copy, and the Ticket column sorts by id', () => {
    const rows = [{ id: 'B-2', created: '2026-01-02' }, { id: 'A-1', created: '2026-01-03' }, { id: 'C-3', created: '2026-01-01' }];
    assert.deepEqual(sortTickets(rows, { key: 'created', direction: 'descending' }).map(r => r.id), ['A-1', 'B-2', 'C-3']);
    assert.deepEqual(sortTickets(rows, { key: 'ticket', direction: 'ascending' }).map(r => r.id), ['A-1', 'B-2', 'C-3']);
    assert.equal(rows[0].id, 'B-2', 'input not mutated');
    assert.deepEqual(priorityCounts([{ priority: 'High' }, { priority: 'High' }, { priority: 'P9' }, {}]),
        [{ name: 'High', value: 2, color: '#f59e42' }, { name: 'P9', value: 1, color: '#38bdf8' }]);
});

test('insights reply is grouped into one entry per recommendation', () => {
    const reply = `Here you go:
🎯 HIGH: Add triage template
📊 Impact: Faster fixes
📈 Success Metric: MTTR
⏱️ Timeline: 2 weeks

🎯 LOW: Tidy labels
📊 Impact: Cleaner reports`;
    const recs = parseRecommendations(reply);
    assert.equal(recs.length, 3, 'leading prose line kept as its own entry, as before');
    assert.equal(recs[1].split('\n').length, 4);
    assert.match(recs[2], /^🎯 LOW: Tidy labels\n📊 Impact: Cleaner reports$/);
    const prompt = buildInsightsPrompt([{ id: 'A-1', priority: 'High', status: 'Open', summary: 'S', rca: 'R' }], [{ name: 'High', value: 1 }]);
    assert.match(prompt, /Priority distribution: High: 1/);
    assert.match(prompt, /ID: A-1 \| Priority: High \| Status: Open \| Type: N\/A \| Summary: S \| RCA: R/);
});
