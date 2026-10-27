// AI cost estimates persisted across sessions as a monthly rollup in chrome.storage.local (this device only).
// Shape: { 'YYYY-MM': { totalCost, totalTokens, callCount, byProvider: { Gemini: { totalCost, totalTokens, callCount } } } }

const KEY = 'costHistory';
export const MONTHS_KEPT = 12;

/** Local calendar month, e.g. '2026-10'. */
export function monthKey(ts = Date.now()) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const emptyTotals = () => ({ totalCost: 0, totalTokens: 0, callCount: 0 });

function addTo(totals, entry) {
    return {
        totalCost: totals.totalCost + (entry.totalCost || 0),
        totalTokens: totals.totalTokens + (entry.inputTokens || 0) + (entry.outputTokens || 0),
        callCount: totals.callCount + 1,
    };
}

/** Pure: returns a new history with `entry` added to its month, keeping the newest MONTHS_KEPT months. */
export function addToRollup(history, entry) {
    const month = monthKey(entry.timestamp);
    const prev = history?.[month] || { ...emptyTotals(), byProvider: {} };
    const provider = entry.provider || 'Unknown';
    const next = {
        ...(history || {}),
        [month]: {
            ...addTo(prev, entry),
            byProvider: { ...prev.byProvider, [provider]: addTo(prev.byProvider[provider] || emptyTotals(), entry) },
        },
    };
    const keep = Object.keys(next).sort().slice(-MONTHS_KEPT);
    return Object.fromEntries(keep.map(m => [m, next[m]]));
}

const store = () => globalThis.chrome?.storage?.local;

const read = () => new Promise((resolve) => {
    const s = store();
    if (!s) return resolve({});
    s.get([KEY], (r) => resolve(r?.[KEY] || {}));
});

const write = (history) => new Promise((resolve, reject) => {
    const s = store();
    if (!s) return resolve();
    s.set({ [KEY]: history }, () => (globalThis.chrome.runtime?.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve()));
});

// Serialises read-modify-write so concurrent AI calls in this page don't drop each other's entries.
// ponytail: two extension pages open at once (panel + pop-out) can still race; fine for estimates, use a service-worker owner if it matters.
let queue = Promise.resolve();

export function recordCost(entry) {
    queue = queue
        .then(async () => write(addToRollup(await read(), entry)))
        .catch((e) => console.warn('[JiraCompass] Could not save cost history:', e.message));
    return queue;
}

/** Waits for pending writes, so a read right after an AI call includes it. */
export function getCostHistory() {
    return queue.then(read);
}

export function clearCostHistory() {
    queue = queue.then(() => write({}));
    return queue;
}
