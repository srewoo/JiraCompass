import React from 'react';
import { log } from '../../utils';

// Tickets grouped by the customer named in the title, labels or description.
export const CustomerImpactWidget = ({ tickets }) => (
    <div className="bg-white p-4 rounded-xl shadow-md">
        <h3 className="font-semibold mb-4 flex items-center gap-2">
            <div className="w-3 h-3 bg-gradient-to-r from-purple-400 to-pink-500 rounded-full"></div>
            Customer Impact Distribution
        </h3>
        {(() => {
            // Function to extract customer names from ticket content
            const extractCustomerName = (ticket) => {
                // Step 1: Extract from ticket title first (highest priority)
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

                // Step 2: Extract from labels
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

                // Step 3: Extract from custom fields (if available)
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

                // Step 4: Extract from email domains
                const extractFromEmail = (email) => {
                    if (!email) return null;
                    const domainMatch = email.match(/@([a-zA-Z0-9.-]+)\./);
                    if (domainMatch && domainMatch[1] && 
                        !['gmail', 'yahoo', 'outlook', 'hotmail', 'company', 'internal'].includes(domainMatch[1])) {
                        return domainMatch[1].charAt(0).toUpperCase() + domainMatch[1].slice(1);
                    }
                    return null;
                };

                // Step 5: Pattern-based extraction from content
                const extractFromContent = () => {
                    const content = [
                        ticket.summary || '',
                        ticket.description || '',
                        (ticket.comments || []).map(c => c.body || '').join(' ')
                    ].join(' ');

                    // Enhanced patterns for customer extraction
                    const patterns = [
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

                    const customers = new Set();

                    for (const pattern of patterns) {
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

                                    // Enhanced filtering
                                    const excludeWords = [
                                        'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
                                        'user', 'users', 'admin', 'system', 'error', 'issue', 'problem', 'bug',
                                        'feature', 'request', 'ticket', 'jira', 'confluence', 'test', 'testing',
                                        'dev', 'development', 'prod', 'production', 'staging', 'qa', 'quality',
                                        'call', 'meeting', 'email', 'display', 'output', 'input', 'data', 'help'
                                    ];

                                    if (customer.length > 2 && customer.length < 50 && 
                                        !excludeWords.includes(customer.toLowerCase()) &&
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

                // Try extraction methods in priority order
                let customer = extractFromTitle(ticket.summary);
                if (customer) return customer;

                customer = extractFromLabels(ticket.labels);
                if (customer) return customer;

                customer = extractFromCustomFields(ticket);
                if (customer) return customer;

                customer = extractFromEmail(ticket.reporter) || extractFromEmail(ticket.assignee);
                if (customer) return customer;

                customer = extractFromContent();
                if (customer) return customer;

                // If no customer found, return default
                return 'Internal/Unknown';
            };

            const customerCounts = tickets.reduce((acc, ticket) => {
                const customer = extractCustomerName(ticket);
                acc[customer] = (acc[customer] || 0) + 1;
                return acc;
            }, {});

            const customerData = Object.entries(customerCounts)
                .map(([name, count]) => ({ name, count }))
                .sort((a, b) => b.count - a.count);

            const colors = [
                '#8B5CF6', '#EC4899', '#EF4444', '#F59E0B', 
                '#10B981', '#3B82F6', '#6366F1', '#8B5A2B',
                '#F97316', '#84CC16', '#06B6D4', '#A855F7'
            ];

            return (
                <div className="space-y-3 max-h-64 overflow-y-auto">
                    {customerData.map((item, index) => {
                        const percentage = tickets.length > 0 ? ((item.count / tickets.length) * 100).toFixed(1) : 0;
                        const isInternal = item.name === 'Internal/Unknown';

                        return (
                            <div key={item.name} className="flex items-center gap-3">
                                <div 
                                    className="w-3 h-3 rounded-full flex-shrink-0"
                                    style={{ backgroundColor: isInternal ? '#94A3B8' : colors[index % colors.length] }}
                                ></div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-center mb-1">
                                        <span className={`text-sm font-medium truncate ${isInternal ? 'text-slate-500' : 'text-slate-700'}`}>
                                            {isInternal ? '🏢 ' : '🏢 '}{item.name}
                                        </span>
                                        <span className="text-xs text-slate-500">{item.count} ({percentage}%)</span>
                                    </div>
                                    <div className="w-full bg-slate-100 rounded-full h-1.5">
                                        <div 
                                            className="h-1.5 rounded-full transition-all duration-500"
                                            style={{ 
                                                width: `${percentage}%`,
                                                backgroundColor: isInternal ? '#94A3B8' : colors[index % colors.length]
                                            }}
                                        ></div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                    {customerData.length === 0 && (
                        <div className="text-center py-8 text-slate-500">
                            <div className="text-2xl mb-2">🏢</div>
                            <p>No customer data available</p>
                        </div>
                    )}
                </div>
            );
        })()}
    </div>
);
