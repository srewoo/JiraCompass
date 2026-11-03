import { splitSecrets, setSettings } from './settingsStore.js';
export const DEBUG = typeof localStorage !== 'undefined'
    && localStorage.getItem('jira_compass_debug') === 'true';

export const log = {
    debug: (...args) => DEBUG && console.log('[JiraCompass]', ...args),
    error: (...args) => console.error('[JiraCompass]', ...args),
    info: (...args) => console.info('[JiraCompass]', ...args),
    warn: (...args) => console.warn('[JiraCompass]', ...args),
};

export const validateTicketData = (ticket) => {
    if (!ticket || typeof ticket !== 'object') {
        log.error('Invalid ticket data: not an object', ticket);
        return false;
    }

    const requiredFields = ['id', 'summary'];
    const missingFields = requiredFields.filter(field => !ticket[field]);

    if (missingFields.length > 0) {
        log.error('Invalid ticket data: missing required fields', { ticket, missingFields });
        return false;
    }

    return true;
};

export const validateTicketsArray = (tickets) => {
    if (!Array.isArray(tickets)) {
        log.error('Invalid tickets data: not an array', tickets);
        return false;
    }

    const validTickets = tickets.filter(validateTicketData);
    if (validTickets.length !== tickets.length) {
        log.warn('Some tickets were invalid and filtered out', {
            total: tickets.length,
            valid: validTickets.length
        });
    }

    return validTickets;
};

export const simpleCache = {
    data: new Map(),

    set(key, value, ttl = 300000) {
        this.data.set(key, { value, expires: Date.now() + ttl });
    },

    get(key) {
        const item = this.data.get(key);
        if (!item) return null;
        if (Date.now() > item.expires) {
            this.data.delete(key);
            return null;
        }
        return item.value;
    },

    clear() {
        this.data.clear();
    }
};

export const storageRateLimiter = {
    operations: [],
    pendingWrites: new Map(),

    MAX_OPS_PER_MINUTE: 50,
    MAX_OPS_PER_HOUR: 800,

    canWrite() {
        const now = Date.now();
        const oneMinuteAgo = now - 60000;
        const oneHourAgo = now - 3600000;

        this.operations = this.operations.filter(op => op > oneHourAgo);

        const recentOps = this.operations.filter(op => op > oneMinuteAgo).length;
        const hourlyOps = this.operations.length;

        return recentOps < this.MAX_OPS_PER_MINUTE && hourlyOps < this.MAX_OPS_PER_HOUR;
    },

    async safeWrite(data, options = {}) {
        const { debounceKey, debounceMs = 1000 } = options;

        if (debounceKey) {
            if (this.pendingWrites.has(debounceKey)) {
                clearTimeout(this.pendingWrites.get(debounceKey));
            }

            return new Promise((resolve, reject) => {
                const timeoutId = setTimeout(async () => {
                    this.pendingWrites.delete(debounceKey);
                    try {
                        await this._performWrite(data);
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                }, debounceMs);

                this.pendingWrites.set(debounceKey, timeoutId);
            });
        }

        return this._performWrite(data);
    },

    async _performWrite(data) {
        // Secrets never go to sync storage; local storage has no write-rate quota.
        const { sync, local } = splitSecrets(data);
        if (Object.keys(local).length) await setSettings(local);
        if (!Object.keys(sync).length) return;
        data = sync;

        if (!this.canWrite()) {
            log.warn('Storage quota limit reached, queueing write operation');
            await this._waitForQuota();
        }

        return new Promise((resolve, reject) => {
            try {
                chrome.storage.sync.set(data, () => {
                    if (chrome.runtime.lastError) {
                        log.error('Storage write error:', chrome.runtime.lastError);

                        if (chrome.runtime.lastError.message.includes('MAX_WRITE_OPERATIONS_PER_MINUTE')) {
                            reject(new Error('Storage quota exceeded: Too many save operations per minute. Please wait a moment and try again.'));
                        } else if (chrome.runtime.lastError.message.includes('MAX_WRITE_OPERATIONS_PER_HOUR')) {
                            reject(new Error('Storage quota exceeded: Too many save operations per hour. Please wait before making more changes.'));
                        } else if (chrome.runtime.lastError.message.includes('QUOTA_BYTES_PER_ITEM')) {
                            reject(new Error('Storage quota exceeded: Individual item too large. Try reducing the amount of data being saved.'));
                        } else {
                            reject(new Error(`Storage error: ${chrome.runtime.lastError.message}`));
                        }
                    } else {
                        this.operations.push(Date.now());
                        resolve();
                    }
                });
            } catch (error) {
                reject(error);
            }
        });
    },

    async _waitForQuota() {
        const waitTime = Math.max(1000, 60000 - (Date.now() - Math.min(...this.operations)));
        await new Promise(resolve => setTimeout(resolve, waitTime));
    },

    resetQuota() {
        log.warn('Manually resetting storage quota counter');
        this.operations = [];
        this.pendingWrites.clear();
    },

    getQuotaStatus() {
        const now = Date.now();
        const oneMinuteAgo = now - 60000;
        const oneHourAgo = now - 3600000;

        const recentOps = this.operations.filter(op => op > oneMinuteAgo).length;
        const hourlyOps = this.operations.filter(op => op > oneHourAgo).length;

        return {
            recentOps,
            hourlyOps,
            canWrite: this.canWrite(),
            limits: {
                perMinute: this.MAX_OPS_PER_MINUTE,
                perHour: this.MAX_OPS_PER_HOUR
            }
        };
    }
};

export function getPriorityColor(priority) {
    const name = (typeof priority === 'string' ? priority : priority?.name || '').toLowerCase();
    const colors = {
        highest: '#FF5630', high: '#FF7452',
        medium: '#FFAB00', low: '#36B37E',
        lowest: '#00875A'
    };
    return colors[name] || '#6B778C';
}

export function getStatusColor(status) {
    const name = (typeof status === 'string' ? status : status?.name || '').toLowerCase();
    if (['done', 'closed', 'resolved', 'complete', 'completed'].some(s => name.includes(s))) return '#00875A';
    if (['in progress', 'in review', 'testing', 'in development'].some(s => name.includes(s))) return '#0052CC';
    if (['open', 'to do', 'new', 'backlog', 'created'].some(s => name.includes(s))) return '#6B778C';
    return '#6B778C';
}

/** Runs `fn` over items with at most `limit` in flight, to stay under API rate limits. */
export async function mapLimit(items, limit, fn) {
    const queue = [...items];
    const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
        while (queue.length) await fn(queue.shift());
    });
    await Promise.all(workers);
}
