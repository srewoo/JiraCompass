import React, { useId, useMemo, useState } from 'react';
import showdown from 'showdown';
import { Copy, Download, Share2, Check, Loader, ExternalLink } from 'lucide-react';
import { createConfluencePage } from '../jiraApi';
import { loadSettings, saveSetting } from '../reports/service';
import { ErrorBox } from './reportUi';

const converter = new showdown.Converter({ tables: true, openLinksInNewWindow: true, simpleLineBreaks: false });

// Confluence storage format is XHTML: void tags must self-close.
const toXhtml = (html) => html.replace(/<(br|hr|img)([^>]*?)\s*\/?>/g, '<$1$2 />');

const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-50 disabled:cursor-not-allowed';

function downloadText(text, filename) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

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
    const copyLabel = (what, label) => (copied === what ? <><Check size={14} /> Copied</> : <><Copy size={14} /> {label}</>);

    return (
        <div className="mt-4 border border-slate-200 rounded-lg bg-white">
            <div className="flex flex-wrap gap-2 p-3 border-b border-slate-200 bg-slate-50 rounded-t-lg">
                <button className={btn} onClick={() => onCopy('md', report.markdown)}>{copyLabel('md', 'Copy Markdown')}</button>
                {report.slack && <button className={btn} onClick={() => onCopy('slack', report.slack)}>{copyLabel('slack', 'Copy Slack summary')}</button>}
                <button className={btn} onClick={() => downloadText(report.markdown, `${slug}.md`)}>
                    <Download size={14} /> Download .md
                </button>
                <button className={btn} onClick={openPublish} aria-expanded={publish.open}>
                    <Share2 size={14} /> Publish to Confluence
                </button>
                <span className="sr-only" aria-live="polite">{copied ? 'Copied to clipboard' : ''}</span>
            </div>
            {copyError && <div className="px-3"><ErrorBox error={copyError} /></div>}

            {publish.open && (
                <div className="p-3 border-b border-slate-200 bg-sky-50 text-sm">
                    {publish.url ? (
                        <a href={publish.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-700 font-semibold underline">
                            Published — open page <ExternalLink size={14} />
                        </a>
                    ) : (
                        <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); doPublish(); }}>
                            <label htmlFor={spaceId} className="font-medium text-slate-700">Space key</label>
                            <input id={spaceId} value={publish.space} onChange={e => setPublish(p => ({ ...p, space: e.target.value.startsWith('~') ? e.target.value : e.target.value.toUpperCase() }))}
                                placeholder="e.g. ENG" className="border border-slate-300 rounded px-2 py-1 w-28" />
                            <button type="submit" className={btn} disabled={publish.busy}>
                                {publish.busy ? <Loader size={14} className="animate-spin" /> : <Share2 size={14} />} Publish
                            </button>
                            <button type="button" className="text-xs text-slate-600 underline" onClick={() => setPublish(p => ({ ...p, open: false }))}>Cancel</button>
                        </form>
                    )}
                    {publish.error && <p role="alert" className="mt-2 text-red-700">{publish.error}</p>}
                </div>
            )}

            {children}

            {/* Safe: every Jira/AI string is HTML-escaped in src/reports/markdown.js before conversion. */}
            <article className="report-prose p-4 text-sm text-slate-800" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
    );
}
