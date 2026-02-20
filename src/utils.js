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

export const validateLLMResponse = (response, expectedFields = []) => {
    if (!response) {
        log.error('LLM response is null or undefined');
        return { isValid: false, error: 'No response received' };
    }

    let actualResponse = response;
    if (typeof response === 'object' && response.response !== undefined) {
        actualResponse = response.response;
    }

    if (typeof actualResponse !== 'string' && typeof actualResponse !== 'object') {
        log.error('LLM response has unexpected type', { type: typeof actualResponse, response });
        return { isValid: false, error: 'Invalid response type' };
    }

    if (expectedFields.length > 0 && typeof actualResponse === 'object') {
        const missingFields = expectedFields.filter(field => !(field in actualResponse));
        if (missingFields.length > 0) {
            log.error('LLM response missing expected fields', { missingFields, response: actualResponse });
            return { isValid: false, error: `Missing fields: ${missingFields.join(', ')}` };
        }
    }

    return { isValid: true, data: actualResponse };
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

export function extractRCA(analysis) {
    if (!analysis || typeof analysis !== 'string') return 'Unable to determine';

    const rcaPatterns = [
        /(?:root cause|rca)[:\s]*([^.!?\n]*(?:[.!?][^.!?\n]*)*?)(?=\n|$)/i,
        /(?:technical assessment|assessment)[:\s\-]*([^.!?\n]*(?:[.!?][^.!?\n]*)*?)(?=\n|prevention|technical|$)/i,
        /(?:caused by|due to|because of)[:\s]*([^.!?\n]+)/i,
        /(?:main.*(?:issue|problem|cause))[:\s]*([^.!?\n]+)/i,
        /(?:error|failure|bug)[:\s]*([^.!?\n]+)/i
    ];

    for (const pattern of rcaPatterns) {
        const match = analysis.match(pattern);
        if (match && match[1].trim().length > 10) {
            let rca = match[1].trim();
            rca = rca.replace(/^[-\u2022*\s]+/, '');
            rca = rca.replace(/[.!?]+$/, '');
            if (rca.length > 5) return rca;
        }
    }

    const sentences = analysis.split(/[.!?\n]+/).filter(s => {
        const cleaned = s.trim();
        return cleaned.length > 15 &&
               !cleaned.toLowerCase().includes('impact:') &&
               !cleaned.toLowerCase().includes('prevention:') &&
               !cleaned.toLowerCase().includes('next steps:');
    });

    if (sentences.length > 0) {
        const rca = sentences[0].trim();
        return rca.slice(0, 120) + (rca.length > 120 ? '...' : '');
    }

    return 'Unable to determine';
}

export function extractImpactFromContent(content) {
    const lowercaseContent = content.toLowerCase();

    const functionalAreas = [
        [/\b(unable to login|login|authentication|access denied|permission|sign in|log in)\b/, 'User Authentication'],
        [/\b(unable to add comment|comment|commenting|reply)\b/, 'Commenting System'],
        [/\b(unable to add attachment|attachment|file upload|upload|download)\b/, 'File Management'],
        [/\b(application not accessible|app not accessible|service unavailable|site down)\b/, 'Application Access'],
        [/\b(search|sorting|filter|navigation|menu)\b/, 'Search & Navigation'],
        [/\b(notification|email|alert|reminder)\b/, 'Notification System'],
        [/\b(report|dashboard|analytics|chart|graph)\b/, 'Reporting & Analytics'],
        [/\b(integration|api|sync|webhook|third.party)\b/, 'System Integration'],
        [/\b(workflow|approval|status|transition)\b/, 'Workflow Management'],
        [/\b(export|import|backup|restore)\b/, 'Data Export/Import'],
        [/\b(mobile|responsive|tablet|phone)\b/, 'Mobile Experience'],
        [/\b(configuration|settings|preferences|admin)\b/, 'System Configuration'],
    ];

    const generalCategories = [
        [/\b(user experience|ux|ui|interface|usability|display)\b/, 'User Interface'],
        [/\b(performance|speed|slow|timeout|loading|lag)\b/, 'System Performance'],
        [/\b(security|auth|authorization|access control|vulnerability)\b/, 'Security'],
        [/\b(data|database|storage|corruption|integrity|loss)\b/, 'Data Management'],
        [/\b(backend|api|server|service|system|infrastructure)\b/, 'Backend Systems'],
        [/\b(frontend|client|browser|rendering|css|javascript)\b/, 'Frontend Systems'],
    ];

    for (const [pattern, label] of functionalAreas) {
        if (lowercaseContent.match(pattern)) return label;
    }
    for (const [pattern, label] of generalCategories) {
        if (lowercaseContent.match(pattern)) return label;
    }

    return 'General';
}

export function extractImpact(analysis, ticket = {}) {
    if (!analysis || typeof analysis !== 'string') {
        if (ticket) {
            const ticketContent = [
                ticket.summary || '',
                ticket.description || '',
                (ticket.comments || []).map(c => c.body || '').join(' ')
            ].join(' ').toLowerCase();

            if (ticketContent) return extractImpactFromContent(ticketContent);
        }
        return 'Unknown';
    }

    let cleanAnalysis = analysis
        .replace(/[*_`#]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const structuredMatch = cleanAnalysis.match(/impact:\s*([^.\n]+)/i);
    if (structuredMatch) {
        let impact = structuredMatch[1].trim().replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
        if (impact.length > 2 && impact.length < 80 && !impact.includes(',')) {
            return impact;
        }
    }

    const verbosePatterns = [
        /(?:impact area is|impact is|affects?|impacts?)\s+(?:primarily\s+)?([^,.\n]{3,60})/i,
        /(?:area affected|affected area)[:\s]*([^,.\n]{3,60})/i,
        /(?:the impact is on|impacts?)\s+([^,.\n]{3,60})/i,
        /(?:affecting|impacting)\s+([^,.\n]{3,60})/i
    ];

    for (const pattern of verbosePatterns) {
        const match = cleanAnalysis.match(pattern);
        if (match && match[1].trim().length > 2) {
            const impact = match[1].trim().replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
            if (impact.length > 2 && impact.length < 60) return impact;
        }
    }

    const functionalityMatch = cleanAnalysis.match(
        /(?:unable to|cannot|can't|fails? to|problem with|issue with)\s+([^,.\n]{5,60})/i
    );
    if (functionalityMatch) {
        const functionality = functionalityMatch[1].trim().replace(/^[:\-\s]+/, '').replace(/[.!?]+$/, '');
        if (functionality.length > 4 && functionality.length < 60) return functionality;
    }

    return extractImpactFromContent(cleanAnalysis);
}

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
