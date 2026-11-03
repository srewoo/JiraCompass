// Secrets live in chrome.storage.local (this device only); everything else in chrome.storage.sync.
// Older versions kept secrets in sync, so reads migrate them out on first sight.

export const SECRET_KEYS = ['jiraToken', 'apiKey', 'openAIApiKey', 'claudeApiKey', 'gitToken'];

const isSecret = (k) => SECRET_KEYS.includes(k);

/** Splits a settings object into { sync, local } by key. */
export function splitSecrets(data) {
    const sync = {};
    const local = {};
    for (const [k, v] of Object.entries(data || {})) (isSecret(k) ? local : sync)[k] = v;
    return { sync, local };
}

/** Returns a copy without secret keys, e.g. for settings export. */
export function withoutSecrets(data) {
    return splitSecrets(data).sync;
}

function area(name) {
    return {
        get: (keys) => new Promise((resolve, reject) => chrome.storage[name].get(keys, (r) =>
            chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve(r || {}))),
        set: (data) => new Promise((resolve, reject) => chrome.storage[name].set(data, () =>
            chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve())),
        remove: (keys) => new Promise((resolve) => chrome.storage[name].remove(keys, () => resolve())),
    };
}

/** Moves secrets still sitting in sync storage into local storage, then deletes them from sync. */
export async function migrateSecrets() {
    const sync = area('sync');
    const local = area('local');
    const inSync = await sync.get(SECRET_KEYS);
    const keys = Object.keys(inSync);
    if (!keys.length) return;
    const inLocal = await local.get(keys);
    const toCopy = Object.fromEntries(keys.filter(k => !(k in inLocal)).map(k => [k, inSync[k]]));
    if (Object.keys(toCopy).length) await local.set(toCopy);
    await sync.remove(keys);
}

/** Same contract as chrome.storage.sync.get (keys array or null), merged across both areas. */
export async function getSettings(keys = null) {
    await migrateSecrets().catch(() => {});
    const syncKeys = keys ? keys.filter(k => !isSecret(k)) : null;
    const localKeys = keys ? keys.filter(isSecret) : SECRET_KEYS;
    const [s, l] = await Promise.all([
        syncKeys && !syncKeys.length ? {} : area('sync').get(syncKeys),
        localKeys.length ? area('local').get(localKeys) : {},
    ]);
    return { ...s, ...l };
}

/** Writes each key to the right area. */
export async function setSettings(data) {
    const { sync, local } = splitSecrets(data);
    await Promise.all([
        Object.keys(sync).length ? area('sync').set(sync) : null,
        Object.keys(local).length ? area('local').set(local) : null,
    ]);
}

/** Callback form matching chrome.storage.sync.get(keys, cb), for existing call sites. */
export function readSettings(keys, cb) {
    getSettings(keys).then(cb).catch((e) => console.error('[JiraCompass] Failed to read settings:', e));
}
