import { log } from './utils';

export class JiraError extends Error {
    constructor(message, type, details) {
        super(message);
        this.type = type;
        this.details = details;
    }
}

export const ERROR_TYPES = {
    AUTH: 'authentication',
    NETWORK: 'network',
    PERMISSION: 'permission',
    INVALID_INPUT: 'invalid_input',
    API_LIMIT: 'api_limit',
    UNKNOWN: 'unknown'
};

const JIRA_SEARCH_FIELDS = [
    'summary', 'description', 'comment', 'status',
    'priority', 'created', 'assignee', 'resolutiondate',
    'issuetype', 'project', 'labels', 'storyPoints',
    'customfield_10016'
].join(',');

const JIRA_TICKET_FIELDS = [
    'summary', 'description', 'comment', 'status', 'priority',
    'created', 'assignee', 'issuetype', 'customfield_10014',
    'subtasks', 'issuelinks', 'project', 'labels', 'fixVersions',
    'components', 'storyPoints', 'customfield_10016', 'resolutiondate'
].join(',');

function buildAuthHeader(email, token) {
    return 'Basic ' + btoa(`${email}:${token}`);
}

function handleJiraErrorResponse(response, errorBody, context = {}) {
    let errorMessage = `Jira API error: ${response.status}`;

    try {
        const errorJson = JSON.parse(errorBody);
        errorMessage = errorJson.errorMessages?.join(', ') || errorMessage;
    } catch (_) {
        errorMessage += ` - ${errorBody}`;
    }

    if (response.status === 401) {
        throw new JiraError(
            'Authentication failed. Please check your email and API token.',
            ERROR_TYPES.AUTH,
            { status: 401, ...context }
        );
    }
    if (response.status === 403) {
        throw new JiraError(
            'Permission denied. Please check your Jira permissions.',
            ERROR_TYPES.PERMISSION,
            { status: 403, ...context }
        );
    }
    if (response.status === 404) {
        throw new JiraError(
            context.ticketKey
                ? 'Ticket not found. Please check the ticket key.'
                : 'Resource not found.',
            ERROR_TYPES.INVALID_INPUT,
            { status: 404, ...context }
        );
    }
    if (response.status === 429) {
        throw new JiraError(
            'API rate limit exceeded. Please try again later.',
            ERROR_TYPES.API_LIMIT,
            { status: 429, ...context }
        );
    }

    throw new JiraError(errorMessage, ERROR_TYPES.UNKNOWN, { status: response.status, ...context });
}

function handleNetworkError(error) {
    if (error instanceof JiraError) throw error;
    if (error.message.includes('Failed to fetch')) {
        throw new JiraError(
            'Unable to connect to Jira. Please check your URL and network connection.',
            ERROR_TYPES.NETWORK,
            { originalError: error.message }
        );
    }
    throw error;
}

/**
 * Fetches Jira tickets using the new /rest/api/3/search/jql endpoint
 * with cursor-based pagination (nextPageToken) to retrieve ALL matching results.
 *
 * Migrated from the deprecated /rest/api/3/search endpoint per:
 * https://developer.atlassian.com/changelog/#CHANGE-2046
 */
export async function fetchJiraTickets({ jiraUrl, email, token, jql, cache }) {
    if (!jiraUrl || !email || !token) {
        throw new JiraError(
            'Jira URL, email, or token missing in settings.',
            ERROR_TYPES.INVALID_INPUT,
            { missing: { jiraUrl: !jiraUrl, email: !email, token: !token } }
        );
    }

    if (cache) {
        const cacheKey = `tickets_${jql}`;
        const cached = cache.get(cacheKey);
        if (cached) {
            log.debug('Using cached tickets');
            return cached;
        }
    }

    const normalizedUrl = jiraUrl.replace(/\/$/, '');
    const apiUrl = `${normalizedUrl}/rest/api/3/search/jql`;
    const headers = {
        'Authorization': buildAuthHeader(email, token),
        'Accept': 'application/json',
        'Content-Type': 'application/json',
    };

    let allIssues = [];
    let nextPageToken = null;
    let isLast = false;
    const maxResults = 100;

    try {
        while (!isLast) {
            let url = `${apiUrl}?jql=${encodeURIComponent(jql)}` +
                       `&fields=${JIRA_SEARCH_FIELDS}` +
                       `&maxResults=${maxResults}`;

            if (nextPageToken) {
                url += `&nextPageToken=${encodeURIComponent(nextPageToken)}`;
            }

            const response = await fetch(url, { headers, mode: 'cors' });

            if (!response.ok) {
                const errorBody = await response.text();
                handleJiraErrorResponse(response, errorBody);
            }

            const data = await response.json();
            const issues = data.issues || [];
            allIssues = allIssues.concat(issues);

            nextPageToken = data.nextPageToken || null;
            isLast = data.isLast !== false;

            log.debug(`Fetched page: ${issues.length} issues (total so far: ${allIssues.length})`);
        }

        if (cache) {
            cache.set(`tickets_${jql}`, allIssues);
        }

        return allIssues;
    } catch (error) {
        handleNetworkError(error);
    }
}

export async function fetchJiraTicket({ jiraUrl, email, token, ticketKey }) {
    if (!jiraUrl || !email || !token) {
        throw new JiraError(
            'Jira URL, email, or token missing in settings.',
            ERROR_TYPES.INVALID_INPUT,
            { missing: { jiraUrl: !jiraUrl, email: !email, token: !token } }
        );
    }

    const normalizedUrl = jiraUrl.replace(/\/$/, '');
    const apiUrl = `${normalizedUrl}/rest/api/3/issue/${ticketKey}?fields=${JIRA_TICKET_FIELDS}`;

    try {
        const response = await fetch(apiUrl, {
            headers: {
                'Authorization': buildAuthHeader(email, token),
                'Accept': 'application/json',
                'Content-Type': 'application/json',
            },
            mode: 'cors',
        });

        if (!response.ok) {
            const errorBody = await response.text();
            handleJiraErrorResponse(response, errorBody, { ticketKey });
        }

        return await response.json();
    } catch (error) {
        handleNetworkError(error);
    }
}

export async function fetchEpicChildren({ jiraUrl, email, token, epicKey, cache }) {
    if (!jiraUrl || !email || !token || !epicKey) {
        throw new JiraError(
            'Missing required parameters for fetching Epic children.',
            ERROR_TYPES.INVALID_INPUT,
            { missing: { jiraUrl: !jiraUrl, email: !email, token: !token, epicKey: !epicKey } }
        );
    }

    const jql = `parent = "${epicKey}" OR "Epic Link" = "${epicKey}" ORDER BY created ASC`;

    try {
        return await fetchJiraTickets({ jiraUrl, email, token, jql, cache });
    } catch (error) {
        log.error('Error fetching Epic children:', error);
        throw error;
    }
}

export function isEpic(ticket) {
    return ticket?.fields?.issuetype?.name?.toLowerCase() === 'epic';
}

export function calculateEpicProgress(childTickets) {
    if (!childTickets || childTickets.length === 0) {
        return {
            totalStories: 0,
            completedStories: 0,
            inProgressStories: 0,
            todoStories: 0,
            percentComplete: 0,
            totalStoryPoints: 0,
            completedStoryPoints: 0
        };
    }

    const doneStatuses = ['done', 'closed', 'resolved', 'complete', 'completed'];
    const inProgressStatuses = ['in progress', 'in review', 'review', 'testing', 'in development'];

    let completed = 0;
    let inProgress = 0;
    let todo = 0;
    let totalSP = 0;
    let completedSP = 0;

    for (const ticket of childTickets) {
        const status = (ticket.fields?.status?.name || '').toLowerCase();
        const sp = ticket.fields?.customfield_10016 || ticket.fields?.storyPoints || 0;

        totalSP += sp;

        if (doneStatuses.some(s => status.includes(s))) {
            completed++;
            completedSP += sp;
        } else if (inProgressStatuses.some(s => status.includes(s))) {
            inProgress++;
        } else {
            todo++;
        }
    }

    return {
        totalStories: childTickets.length,
        completedStories: completed,
        inProgressStories: inProgress,
        todoStories: todo,
        percentComplete: childTickets.length > 0
            ? Math.round((completed / childTickets.length) * 100)
            : 0,
        totalStoryPoints: totalSP,
        completedStoryPoints: completedSP
    };
}
