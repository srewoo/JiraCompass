import React, { useId, useMemo, useState } from 'react';
import showdown from 'showdown';
import { createConfluencePage } from '../jiraApi';
import { loadSettings, saveSetting } from '../reports/service';
import { downloadFile } from '../download.js';
import { Button, Field } from './ui';
import { ErrorBox } from './reportUi';

const converter = new showdown.Converter({ tables: true, openLinksInNewWindow: true, simpleLineBreaks: false });

// Confluence storage format is XHTML: void tags must self-close.
const toXhtml = (html) => html.replace(/<(br|hr|img)([^>]*?)\s*\/?>/g, '<$1$2 />');

// Minute precision so re-publishing the same report on the same day doesn't collide on title.
const stamp = () => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function ReportOutput({ report, children }) {
    const spaceId = useId();
    const html = useMemo(() => converter.makeHtml(report.markdown), [report.markdown]);
    const [copied, setCopied] = useState('');
    const [copyError, setCopyError] = useState('');
    const [publish, setPublish] = useState({ open: false, space: '', busy: false, url: '', error: '' });

    const onCopy = async (what, text) => {
        setCopyError('');
        try {
            await navigator.clipboard.writeText(text);
            setCopied(what);
            setTimeout(() => setCopied(''), 1500);
        } catch (e) {
            setCopyError(`Copy failed: ${e.message}. Use Download instead.`);
        }
    };

    const openPublish = async () => {
        try {
            const s = await loadSettings();
            setPublish({ open: true, space: s.confluenceSpaceKey, busy: false, url: '', error: '' });
        } catch (e) {
            setPublish({ open: true, space: '', busy: false, url: '', error: e.message });
        }
    };

    const doPublish = async () => {
        const space = publish.space.trim();
        if (!space) { setPublish(p => ({ ...p, error: 'Enter a Confluence space key.' })); return; }
        setPublish(p => ({ ...p, busy: true, error: '' }));
        try {
            const s = await loadSettings();
            const page = await createConfluencePage(s.creds, { spaceKey: space, title: `${report.title} (${stamp()})`, html: toXhtml(html) });
            await saveSetting('confluenceSpaceKey', space);
            setPublish(p => ({ ...p, busy: false, url: page.url }));
        } catch (e) {
            setPublish(p => ({ ...p, busy: false, error: e.message }));
        }
    };

    const slug = report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const label = (what, text) => (copied === what ? 'Copied' : text);

    return (
        <div className="panel mt-8">
            {children}
            <div className="flex flex-wrap gap-2 p-4 border-b">
                <Button onClick={() => onCopy('md', report.markdown)}>{label('md', 'Copy Markdown')}</Button>
                {report.slack && <Button onClick={() => onCopy('slack', report.slack)}>{label('slack', 'Copy Slack summary')}</Button>}
                <Button onClick={() => downloadFile(report.markdown, `${slug}.md`, 'text/markdown;charset=utf-8')}>Download .md</Button>
                <Button onClick={openPublish} aria-expanded={publish.open}>Publish to Confluence</Button>
                <span className="sr-only" role="status">{copied ? 'Copied to clipboard' : ''}</span>
            </div>
            {copyError && <div className="p-4 border-b"><ErrorBox error={copyError} /></div>}
            {publish.open && (
                <div className="p-4 border-b">
                    {publish.url ? (
                        <p role="status">Published. <a href={publish.url} target="_blank" rel="noreferrer" className="link">Open the page</a></p>
                    ) : (
                        <form noValidate className="space-y-3 max-w-prose" onSubmit={e => { e.preventDefault(); doPublish(); }}>
                            <Field id={spaceId} label="Confluence space key" error={publish.error} hint="Creates a new page in this space.">
                                <input id={spaceId} className="input" placeholder="ENG" value={publish.space}
                                    onChange={e => setPublish(p => ({ ...p, error: '', space: e.target.value.startsWith('~') ? e.target.value : e.target.value.toUpperCase() }))} />
                            </Field>
                            <div className="flex gap-2">
                                <button type="submit" className="btn btn-secondary" disabled={publish.busy}>{publish.busy ? 'Publishing…' : 'Publish'}</button>
                                <Button variant="ghost" onClick={() => setPublish(p => ({ ...p, open: false }))}>Cancel</Button>
                            </div>
                        </form>
                    )}
                </div>
            )}

            {/* Safe: every Jira/AI string is HTML-escaped in src/reports/markdown.js before conversion. */}
            <article className="report-prose p-4" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
    );
}
