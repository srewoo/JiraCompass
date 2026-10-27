import { log } from './utils.js';
import { fieldMapFrom, DEFAULT_FIELD_MAP } from './reports/metrics.js';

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
    'priority', 'created', 'updated', 'assignee', 'reporter', 'resolutiondate',
    'issuetype', 'project', 'labels', 'components', 'fixVersions',
    'environment', 'issuelinks',
    // Site-specific story points / sprint / flagged ids are added from getFieldMap().
].join(',');

const JIRA_TICKET_FIELDS = [
    'summary', 'description', 'comment', 'status', 'priority',
    'created', 'assignee', 'issuetype', 'customfield_10014',
    'subtasks', 'issuelinks', 'project', 'labels', 'fixVersions',
    'components', 'resolutiondate'
].join(',');

function buildAuthHeader(email, token) {
    return 'Basic ' + btoa(`${email}:${token}`);
}

function handleJiraErrorResponse(response, errorBody, context = {}) {
    let errorMessage = `Jira API error: ${response.status}`;

    try {
        const errorJson = JSON.parse(errorBody);
        const fieldErrors = Object.entries(errorJson.errors || {}).map(([field, msg]) => `${field}: ${msg}`);
        errorMessage = [...(errorJson.errorMessages || []), ...fieldErrors].join(', ') || errorMessage;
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
export async function fetchJiraTickets({ jiraUrl, email, token, jql, cache, expand = '', limit = Infinity, extraFields = [] }) {
    if (!jiraUrl || !email || !token) {
        throw new JiraError(
            'Jira URL, email, or token missing in settings.',
            ERROR_TYPES.INVALID_INPUT,
            { missing: { jiraUrl: !jiraUrl, email: !email, token: !token } }
        );
    }

    if (cache) {
        const cacheKey = `tickets_${jql}_${expand}_${limit}_${extraFields}`;
        const cached = cache.get(cacheKey);
        if (cached) {
            log.debug('Using cached tickets');
            return cached;
        }
    }

    const fieldMap = await getFieldMap({ jiraUrl, email, token });
    const siteFields = [fieldMap.storyPoints, fieldMap.sprint, fieldMap.flagged].filter(Boolean);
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
    const maxResults = Math.min(100, limit);

    try {
        while (!isLast && allIssues.length < limit) {
            let url = `${apiUrl}?jql=${encodeURIComponent(jql)}` +
                       `&fields=${[...new Set([JIRA_SEARCH_FIELDS, ...siteFields, ...extraFields])].join(',')}` +
                       `&maxResults=${maxResults}` +
                       (expand ? `&expand=${encodeURIComponent(expand)}` : '');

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

        allIssues.forEach(i => aliasStoryPoints(i, fieldMap));
        if (cache) {
            cache.set(`tickets_${jql}_${expand}_${limit}_${extraFields}`, allIssues);
        }

        return allIssues.slice(0, limit);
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

    const fieldMap = await getFieldMap({ jiraUrl, email, token });
    const normalizedUrl = jiraUrl.replace(/\/$/, '');
    const fields = [JIRA_TICKET_FIELDS, fieldMap.storyPoints].filter(Boolean).join(',');
    const apiUrl = `${normalizedUrl}/rest/api/3/issue/${encodeURIComponent(ticketKey)}?fields=${fields}`;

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

        return aliasStoryPoints(await response.json(), fieldMap);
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

    const key = escapeJql(epicKey);
    const jql = `parent = "${key}" OR "Epic Link" = "${key}" ORDER BY created ASC`;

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

    // Status category is workflow-independent; names are only a fallback for issues without one.
    const doneStatuses = ['done', 'closed', 'resolved', 'complete', 'completed'];
    const inProgressStatuses = ['in progress', 'in review', 'review', 'testing', 'in development'];

    let completed = 0;
    let inProgress = 0;
    let todo = 0;
    let totalSP = 0;
    let completedSP = 0;

    for (const ticket of childTickets) {
        const status = (ticket.fields?.status?.name || '').toLowerCase();
        const category = ticket.fields?.status?.statusCategory?.key;
        const sp = Number(ticket.fields?.storyPoints ?? ticket.fields?.customfield_10016) || 0;

        totalSP += sp;

        const isDone = category ? category === 'done' : doneStatuses.some(s => status.includes(s));
        const isInProgress = category ? category === 'indeterminate' : inProgressStatuses.some(s => status.includes(s));
        if (isDone) {
            completed++;
            completedSP += sp;
        } else if (isInProgress) {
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

let fieldMapCache = null;
/** Story points / sprint / flagged / severity ids differ per Jira site; discovered once per site per session. */
export async function getFieldMap(creds) {
    if (!fieldMapCache || fieldMapCache.site !== creds.jiraUrl) {
        const map = await fetchFields({ jiraUrl: creds.jiraUrl, email: creds.email, token: creds.token })
            .then(fieldMapFrom)
            .catch(() => ({ ...DEFAULT_FIELD_MAP }));
        fieldMapCache = { site: creds.jiraUrl, map };
    }
    return fieldMapCache.map;
}

/** Copies this site's story points value to fields.storyPoints so callers need not know the custom field id. */
export function aliasStoryPoints(issue, fieldMap) {
    const f = issue?.fields;
    if (f && fieldMap?.storyPoints && f[fieldMap.storyPoints] != null) f.storyPoints = f[fieldMap.storyPoints];
    return issue;
}

// --- Generic authenticated request (Jira REST, Agile, Confluence share the same site + token) ---

function requireCreds({ jiraUrl, email, token }) {
    if (!jiraUrl || !email || !token) {
        throw new JiraError(
            'Jira URL, email, or token missing in settings.',
            ERROR_TYPES.INVALID_INPUT,
            { missing: { jiraUrl: !jiraUrl, email: !email, token: !token } }
        );
    }
}

export async function jiraRequest(creds, path, { method = 'GET', body, headers = {}, context } = {}) {
    requireCreds(creds);
    const url = `${creds.jiraUrl.replace(/\/$/, '')}${path}`;
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    try {
        const response = await fetch(url, {
            method,
            mode: 'cors',
            headers: {
                'Authorization': buildAuthHeader(creds.email, creds.token),
                'Accept': 'application/json',
                ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
                ...headers,
            },
            body: body == null ? undefined : (isForm ? body : JSON.stringify(body)),
        });
        if (!response.ok) {
            handleJiraErrorResponse(response, await response.text(), context);
        }
        return response.status === 204 ? null : await response.json();
    } catch (error) {
        handleNetworkError(error);
    }
}

export async function fetchBoards(creds, projectKey) {
    const q = projectKey ? `&projectKeyOrId=${encodeURIComponent(projectKey)}` : '';
    const data = await jiraRequest(creds, `/rest/agile/1.0/board?maxResults=50${q}`);
    return data?.values || [];
}

/** Most recent first: active, then closed sprints. */
export async function fetchSprints(creds, boardId) {
    const data = await jiraRequest(creds, `/rest/agile/1.0/board/${boardId}/sprint?state=active,closed&maxResults=50`);
    const sprints = data?.values || [];
    // Agile API returns oldest first and pages at 50; if more exist, fetch the last page.
    if (data && !data.isLast && data.total > 50) {
        const tail = await jiraRequest(creds, `/rest/agile/1.0/board/${boardId}/sprint?state=active,closed&startAt=${data.total - 50}&maxResults=50`);
        return (tail?.values || []).reverse();
    }
    return sprints.reverse();
}

export async function fetchProjectVersions(creds, projectKey) {
    const data = await jiraRequest(creds, `/rest/api/3/project/${encodeURIComponent(projectKey)}/versions`);
    return (data || []).sort((a, b) => (b.releaseDate || '9999').localeCompare(a.releaseDate || '9999'));
}

export async function fetchProjectComponents(creds, projectKey) {
    const data = await jiraRequest(creds, `/rest/api/3/project/${encodeURIComponent(projectKey)}/components`);
    return (data || []).map(c => c.name);
}

export async function countIssues(creds, jql) {
    const data = await jiraRequest(creds, '/rest/api/3/search/approximate-count', { method: 'POST', body: { jql } });
    return data?.count ?? 0;
}

export async function createJiraIssue(creds, fields) {
    return jiraRequest(creds, '/rest/api/3/issue', { method: 'POST', body: { fields } });
}

export async function addAttachment(creds, issueKey, file) {
    const form = new FormData();
    form.append('file', file, file.name);
    return jiraRequest(creds, `/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`, {
        method: 'POST', body: form, headers: { 'X-Atlassian-Token': 'no-check' },
    });
}

/** Creates a page via Confluence REST v1 (space key, storage-format XHTML). */
export async function createConfluencePage(creds, { spaceKey, title, html, parentId }) {
    const body = {
        type: 'page',
        title,
        space: { key: spaceKey },
        body: { storage: { value: html, representation: 'storage' } },
        ...(parentId ? { ancestors: [{ id: String(parentId) }] } : {}),
    };
    const page = await jiraRequest(creds, '/wiki/rest/api/content', { method: 'POST', body });
    return { id: page.id, url: `${creds.jiraUrl.replace(/\/$/, '')}/wiki${page._links?.webui || ''}` };
}

export function escapeJql(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Jira's own parser; returns error strings, empty when the query is valid for this site. */
export async function validateJql(creds, jql) {
    const data = await jiraRequest(creds, '/rest/api/3/jql/parse?validation=strict', {
        method: 'POST', body: { queries: [jql] },
    });
    return data?.queries?.[0]?.errors || [];
}

export async function fetchFields(creds) {
    return (await jiraRequest(creds, '/rest/api/3/field')) || [];
}

/**
 * Jira's own sprint report: what was completed at close, added mid-sprint, and removed ("punted").
 * Undocumented GreenHopper endpoint used by Jira's UI; callers must fall back when it fails.
 */
export async function fetchSprintReport(creds, boardId, sprintId) {
    const data = await jiraRequest(creds, `/rest/greenhopper/1.0/rapid/charts/sprintreport?rapidViewId=${Number(boardId)}&sprintId=${Number(sprintId)}`);
    const c = data?.contents;
    if (!c) throw new Error('Sprint report unavailable');
    const pts = (i) => Number(i.currentEstimateStatistic?.statFieldValue?.value ?? i.estimateStatistic?.statFieldValue?.value ?? 0) || 0;
    return {
        completedKeys: new Set((c.completedIssues || []).map(i => i.key)),
        addedKeys: new Set(Object.keys(c.issueKeysAddedDuringSprint || {})),
        removed: (c.puntedIssues || []).map(i => ({ key: i.key, summary: i.summary || '', storyPoints: pts(i) })),
    };
}

/** Full changelog for one issue (search results truncate long histories). */
export async function fetchIssueChangelog(creds, issueKey) {
    const histories = [];
    for (let startAt = 0; ; startAt += 100) {
        const page = await jiraRequest(creds, `/rest/api/3/issue/${encodeURIComponent(issueKey)}/changelog?startAt=${startAt}&maxResults=100`);
        histories.push(...(page?.values || []));
        if (!page || page.isLast || !page.values?.length) return histories;
    }
}

/** The board's own estimation field (Story Points vs Story point estimate vs custom). */
export async function fetchBoardEstimationField(creds, boardId) {
    const data = await jiraRequest(creds, `/rest/agile/1.0/board/${Number(boardId)}/configuration`);
    return data?.estimation?.field?.fieldId || null;
}

export async function fetchCreateIssueTypes(creds, projectKey) {
    const data = await jiraRequest(creds, `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes?maxResults=100`);
    return data?.issueTypes || data?.values || [];
}

/** Fields on the create screen for a project + issue type: [{ fieldId, name, required, allowedValues }]. */
export async function fetchCreateFields(creds, projectKey, issueTypeId) {
    const data = await jiraRequest(creds, `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes/${encodeURIComponent(issueTypeId)}?maxResults=200`);
    return data?.fields || data?.values || [];
}

export async function createIssueLink(creds, { fromKey, toKey, type = 'Relates' }) {
    return jiraRequest(creds, '/rest/api/3/issueLink', {
        method: 'POST', body: { type: { name: type }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } },
    });
}
