// Atlassian Document Format (ADF) <-> plain text / Markdown-lite.
// Jira v3 returns description/comment bodies as ADF trees; LLMs need text.

const BLOCK_TYPES = new Set([
    'paragraph', 'heading', 'blockquote', 'codeBlock', 'listItem',
    'tableRow', 'panel', 'rule', 'mediaSingle', 'expand'
]);

export function adfToText(node) {
    if (node == null) return '';
    if (typeof node === 'string') return node;
    if (Array.isArray(node)) return node.map(adfToText).join('');

    switch (node.type) {
        case 'text': return node.text || '';
        case 'hardBreak': return '\n';
        case 'mention': return node.attrs?.text || '@user';
        case 'emoji': return node.attrs?.text || node.attrs?.shortName || '';
        case 'inlineCard': return node.attrs?.url || '';
        case 'status': return `[${node.attrs?.text || ''}]`;
        case 'date': return node.attrs?.timestamp
            ? new Date(Number(node.attrs.timestamp)).toISOString().slice(0, 10) : '';
        case 'tableCell':
        case 'tableHeader': return adfToText(node.content).trim() + ' | ';
        case 'listItem': return '- ' + adfToText(node.content).trim() + '\n';
        default: break;
    }

    const inner = adfToText(node.content);
    return BLOCK_TYPES.has(node.type) ? inner.trimEnd() + '\n' : inner;
}

/** Collapse whitespace so truncation budgets go to words, not blank lines. */
export function toPlainText(value, maxLength = Infinity) {
    const text = adfToText(value).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    return text.length > maxLength ? text.slice(0, maxLength) + '…' : text;
}

export function commentsToText(commentField, { last = 5, maxEach = 400 } = {}) {
    const comments = commentField?.comments || [];
    return comments.slice(-last)
        .map(c => `${c.author?.displayName || 'Someone'}: ${toPlainText(c.body, maxEach)}`)
        .join('\n');
}

// --- Markdown-lite -> ADF, for writing bug descriptions back to Jira ---

const textNode = (text) => ({ type: 'text', text });

function paragraph(text) {
    return { type: 'paragraph', content: text ? [textNode(text)] : [] };
}

/** Supports `## heading`, `- bullet`, `1. ordered`, ``` code fences and paragraphs. Enough for bug bodies. */
export function markdownToAdf(markdown) {
    const content = [];
    let list = null;
    let code = null;

    const flushList = () => { if (list) { content.push(list); list = null; } };

    for (const raw of String(markdown || '').split('\n')) {
        const line = raw.trimEnd();
        if (/^```/.test(line.trim())) {
            if (code) {
                content.push({ type: 'codeBlock', content: code.length ? [textNode(code.join('\n'))] : [] });
                code = null;
            } else {
                flushList();
                code = [];
            }
            continue;
        }
        if (code) { code.push(raw); continue; }
        const heading = line.match(/^(#{1,6})\s+(.*)$/);
        const bullet = line.match(/^\s*[-*]\s+(.*)$/);
        const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);

        if (bullet || ordered) {
            const type = bullet ? 'bulletList' : 'orderedList';
            if (!list || list.type !== type) { flushList(); list = { type, content: [] }; }
            list.content.push({ type: 'listItem', content: [paragraph((bullet || ordered)[1])] });
            continue;
        }
        flushList();
        if (heading) {
            content.push({ type: 'heading', attrs: { level: heading[1].length }, content: [textNode(heading[2])] });
        } else if (line.trim()) {
            content.push(paragraph(line));
        }
    }
    flushList();
    if (code) content.push({ type: 'codeBlock', content: code.length ? [textNode(code.join('\n'))] : [] });
    return { type: 'doc', version: 1, content };
}
