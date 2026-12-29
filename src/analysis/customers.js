// Best-effort guess of which customer a ticket is about, for the "Customers" breakdown.
import { log } from '../utils.js';

export const NO_CUSTOMER = 'Internal/Unknown';

// Enhanced patterns for customer extraction
const CONTENT_PATTERNS = [
    // Direct customer mentions with various separators
    /customer[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
    /client[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
    /company[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
    /organization[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,
    /account[:\s-]+([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$|,|\.|;)/gi,

    // Business context patterns
    /for\s+([A-Z][a-zA-Z0-9\s&.-]{2,25})(?:\s|$)/g,
    /([A-Z][a-zA-Z0-9\s&.-]{2,25})\s+(?:team|department|division|group|support|issue|problem)/gi,
    /([A-Z][a-zA-Z0-9\s&.-]{2,25})\s+(?:inc|corp|ltd|llc|company|solutions|systems|technologies)/gi,

    // Email domain extraction
    /@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
];

const EXCLUDED_WORDS = [
    'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
    'user', 'users', 'admin', 'system', 'error', 'issue', 'problem', 'bug',
    'feature', 'request', 'ticket', 'jira', 'confluence', 'test', 'testing',
    'dev', 'development', 'prod', 'production', 'staging', 'qa', 'quality',
    'call', 'meeting', 'email', 'display', 'output', 'input', 'data', 'help'
];

// Bracketed names first ([Acme]), then a capitalised word near the start of the title.
const extractFromTitle = (title) => {
    if (!title) return null;

    // Look for names in brackets like [FirstSource], [Syndigo], [Sirionlabs]
    const bracketMatch = title.match(/\[([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})\]/);
    if (bracketMatch) {
        return bracketMatch[1].trim();
    }

    // Look for company names at the beginning of title
    const titleWords = title.split(/\s+/);
    for (let i = 0; i < Math.min(3, titleWords.length); i++) {
        const word = titleWords[i];
        // Check if it's a potential company name (capitalized, not common words)
        if (/^[A-Z][a-zA-Z]{2,20}$/.test(word) && 
            !['Call', 'Bot', 'Issue', 'Issues', 'Need', 'Help', 'Audit', 'Update'].includes(word)) {
            return word;
        }
    }

    return null;
};

const extractFromLabels = (labels) => {
    if (!labels || !Array.isArray(labels)) return null;

    for (const label of labels) {
        // Look for customer or company labels
        if (typeof label === 'string') {
            const customerMatch = label.match(/^(customer|client|company)[:-]?([a-zA-Z][a-zA-Z0-9\s&.-]{2,25})$/i);
            if (customerMatch) {
                return customerMatch[2].trim();
            }

            // Check if label itself is a company name
            if (/^[A-Z][a-zA-Z0-9]{2,20}$/.test(label) && 
                !['Bug', 'Feature', 'Task', 'Epic', 'Story', 'High', 'Medium', 'Low'].includes(label)) {
                return label;
            }
        }
    }
    return null;
};

const extractFromCustomFields = (ticket) => {
    // Common custom field names for customer
    const customerFields = ['customer', 'client', 'company', 'organization', 'account'];

    for (const field of customerFields) {
        if (ticket[field] && typeof ticket[field] === 'string') {
            const value = ticket[field].trim();
            if (value.length > 2 && value.length < 50) {
                return value;
            }
        }
    }
    return null;
};

const extractFromEmail = (email) => {
    if (!email) return null;
    const domainMatch = email.match(/@([a-zA-Z0-9.-]+)\./);
    if (domainMatch && domainMatch[1] && 
        !['gmail', 'yahoo', 'outlook', 'hotmail', 'company', 'internal'].includes(domainMatch[1])) {
        return domainMatch[1].charAt(0).toUpperCase() + domainMatch[1].slice(1);
    }
    return null;
};

const extractFromContent = (ticket) => {
    const content = [
        ticket.summary || '',
        ticket.description || '',
        (ticket.comments || []).map(c => c.body || '').join(' ')
    ].join(' ');


    const customers = new Set();

    for (const pattern of CONTENT_PATTERNS) {
        try {
            const matches = content.matchAll(pattern);
            for (const match of matches) {
                let customer = match[1];
                if (customer) {
                    // Clean and normalize
                    customer = customer.trim()
                        .replace(/[^\w\s&.-]/g, '')
                        .replace(/\s+/g, ' ')
                        .split(' ')
                        .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
                        .join(' ');

                    if (customer.length > 2 && customer.length < 50 && 
                        !EXCLUDED_WORDS.includes(customer.toLowerCase()) &&
                        !/^\d+$/.test(customer) &&
                        !/^(gmail|yahoo|outlook|hotmail)$/i.test(customer)) {
                        customers.add(customer);
                    }
                }
            }
        } catch (error) {
            log.warn('Pattern matching error:', error, { pattern: pattern.toString() });
            continue;
        }
    }

    return customers.size > 0 ? Array.from(customers)[0] : null;
};

/** Tries title, labels, custom fields, email domains, then free text. */
export function extractCustomerName(ticket) {
    return extractFromTitle(ticket.summary)
        || extractFromLabels(ticket.labels)
        || extractFromCustomFields(ticket)
        || extractFromEmail(ticket.reporter) || extractFromEmail(ticket.assignee)
        || extractFromContent(ticket)
        || NO_CUSTOMER;
}
