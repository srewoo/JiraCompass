// Turning an LLM reply into a single JQL string, and the prompts that ask for one.

const JQL_LINE = /^(project|issuetype|type|status|statusCategory|priority|assignee|reporter|created|updated|resolved|resolution|fixVersion|affectedVersion|component|labels|summary|description|text|sprint|parent|key|issuekey|"[^"]+"|cf\[\d+\])\s*(=|!=|~|!~|<=|>=|<|>|\s+(in|not in|is|is not|was|changed)\b)/i;

/** Strips fences/backticks/prose and returns the most JQL-looking line. */
export function extractJql(text) {
    let jql = String(text ?? '').trim()
        .replace(/```[a-z]*\s*/gi, '')
        .replace(/```/g, '')
        .replace(/`([^`]+)`/g, '$1');
    const lines = jql.split('\n').map(l => l.trim()).filter(Boolean);
    const match = lines.find(l => JQL_LINE.test(l)) || lines.find(l => /\s(=|!=|~|in|not in)\s/i.test(l));
    jql = (match || lines[0] || '').replace(/^jql\s*:\s*/i, '').trim();
    return jql.replace(/;+$/, '');
}

export function buildJqlPrompt(query) {
    return `As a Jira expert, convert the following natural language query into an optimized JQL string.

GUIDELINES:
- Put indexed fields first (project, issuetype, status, priority)
- Use IN instead of chained OR conditions
- Use relative dates (e.g. created >= -2w) where the request implies them
- Return ONLY the raw JQL string: no markdown, no backticks, no explanation

Natural language query: "${query}"

Example response:
project = ABC AND issuetype = Bug AND status IN ("Open", "In Progress") AND created >= -1w ORDER BY priority DESC, created DESC`;
}

export function buildJqlRepairPrompt(query, jql, errors) {
    return `This JQL was generated for the request "${query}" but Jira rejected it.

JQL: ${jql}
JIRA ERRORS:
${errors.map(e => `- ${e}`).join('\n')}

Return ONLY a corrected JQL string that Jira will accept. If a field or value does not exist, drop that condition rather than guessing.`;
}

/**
 * Natural language -> JQL with one repair round.
 * `ask(prompt)` returns the raw AI reply; `check(jql)` returns Jira's parse errors ([] when valid).
 * Returns the best JQL and any errors Jira still reports, so the caller can show them.
 */
export async function generateJql(query, { ask, check }) {
    const askJql = async (prompt) => {
        const r = await ask(prompt);
        return extractJql(typeof r === 'object' && r?.response !== undefined ? r.response : r);
    };
    let jql = await askJql(buildJqlPrompt(query));
    if (!jql) throw new Error('The AI returned no JQL.');
    let errors = await check(jql);
    if (errors.length) {
        jql = (await askJql(buildJqlRepairPrompt(query, jql, errors))) || jql;
        errors = await check(jql);
    }
    return { jql, errors };
}
