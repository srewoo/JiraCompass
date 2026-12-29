import React, { Fragment, useState } from 'react';
import Papa from 'papaparse';
import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';
import { downloadFile } from '../download.js';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { Alert, Button, PriorityBadge, Section } from './ui';

const PAGE = 50;
const COLUMNS = [
    { key: 'ticket', label: 'Ticket' }, { key: 'summary', label: 'Summary' }, { key: 'rca', label: 'Root cause (AI)' },
    { key: 'impact', label: 'Impact (AI)' }, { key: 'status', label: 'Status' }, { key: 'priority', label: 'Priority' },
    { key: 'created', label: 'Created' }, { key: 'assignee', label: 'Assignee' },
];

// The BOM makes Excel read the file as UTF-8, so non-ASCII names and summaries survive.
const exportCsv = (tickets) => downloadFile(`\uFEFF${Papa.unparse(tickets)}`, 'jira_analysis.csv', 'text/csv;charset=utf-8');
const exportJson = (tickets) => downloadFile(JSON.stringify(tickets, null, 2), 'jira_analysis.json');

const date = (v) => (v ? new Date(v).toLocaleDateString() : '');

export function TicketLink({ id, jiraUrl }) {
    if (!jiraUrl) return <span className="font-mono">{id}</span>;
    return <a className="link font-mono whitespace-nowrap" href={`${jiraUrl.replace(/\/$/, '')}/browse/${id}`} target="_blank" rel="noopener noreferrer">{id}</a>;
}

function ExpandButton({ ticket, open, onToggle }) {
    return (
        <button type="button" className="btn btn-ghost btn-icon" aria-expanded={open} aria-label={`Full analysis of ${ticket.id}`} title="Full analysis" onClick={onToggle}>
            <ChevronDown size={16} aria-hidden="true" className={open ? 'rotate-180' : ''} />
        </button>
    );
}

const FullAnalysis = ({ ticket }) => (
    <p className="whitespace-pre-line break-words max-w-prose p-3 rounded bg-sunken">{ticket.analysis || 'No analysis text for this ticket.'}</p>
);

function WideTable({ tickets, jiraUrl, open, toggle, requestSort, sortOf }) {
    return (
        <div className="panel overflow-x-auto">
            <table className="data-table">
                <thead>
                    <tr>
                        {COLUMNS.map(c => (
                            <th key={c.key} scope="col" aria-sort={sortOf(c.key) || 'none'} className="!px-0 !py-0">
                                <button type="button" className="btn btn-ghost text-xs text-muted" onClick={() => requestSort(c.key)}>
                                    {c.label}
                                    {sortOf(c.key) === 'ascending' && <ArrowUp size={12} aria-hidden="true" />}
                                    {sortOf(c.key) === 'descending' && <ArrowDown size={12} aria-hidden="true" />}
                                </button>
                            </th>
                        ))}
                        <th scope="col"><span className="sr-only">Full analysis</span></th>
                    </tr>
                </thead>
                <tbody>
                    {tickets.map(t => (
                        <Fragment key={t.id}>
                            <tr>
                                <td><TicketLink id={t.id} jiraUrl={jiraUrl} /></td>
                                <td className="wrap-any min-w-cell">{t.summary}</td>
                                <td className="wrap-any min-w-cell">{t.rca}</td>
                                <td>{t.impact}</td>
                                <td>{t.status}</td>
                                <td><PriorityBadge priority={t.priority} /></td>
                                <td className="whitespace-nowrap">{date(t.created)}</td>
                                <td className="break-words">{t.assignee}</td>
                                <td className="!py-1"><ExpandButton ticket={t} open={open.has(t.id)} onToggle={() => toggle(t.id)} /></td>
                            </tr>
                            {open.has(t.id) && <tr><td colSpan={COLUMNS.length + 1}><FullAnalysis ticket={t} /></td></tr>}
                        </Fragment>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function NarrowList({ tickets, jiraUrl, open, toggle }) {
    return (
        <ul className="panel">
            {tickets.map(t => (
                <li key={t.id} className="p-3 border-b last:border-b-0">
                    <div className="flex items-center gap-2">
                        <TicketLink id={t.id} jiraUrl={jiraUrl} />
                        <PriorityBadge priority={t.priority} />
                        <span className="flex-1 min-w-0 truncate text-xs text-muted" title={t.status}>{t.status}</span>
                        <ExpandButton ticket={t} open={open.has(t.id)} onToggle={() => toggle(t.id)} />
                    </div>
                    <p className="font-semibold break-words">{t.summary}</p>
                    <p className="break-words mt-1">{t.rca}</p>
                    <p className="text-xs text-muted break-words mt-1">{[t.impact, t.assignee, date(t.created)].filter(Boolean).join(' · ')}</p>
                    {open.has(t.id) && <div className="mt-2"><FullAnalysis ticket={t} /></div>}
                </li>
            ))}
        </ul>
    );
}

function IncompleteNotice({ tickets }) {
    const missing = tickets.filter(t => t.analysisStatus === 'failed' || t.analysisStatus === 'skipped');
    if (!missing.length) return null;
    const reasons = [...new Set(missing.map(t => t.analysis))];
    const keysFor = (reason) => missing.filter(t => t.analysis === reason).map(t => t.id);
    return (
        <div className="mb-4">
            <Alert tone="warn" title={`${missing.length} of ${tickets.length} tickets have no AI analysis`}>
                {reasons.map(reason => {
                    const keys = keysFor(reason);
                    return <p key={reason}>{reason} ({keys.slice(0, 5).join(', ')}{keys.length > 5 ? ` and ${keys.length - 5} more` : ''})</p>;
                })}
            </Alert>
        </div>
    );
}

/** Every analysed ticket: a table on wide windows, a list in the Jira panel. Rows expand to the full analysis. */
export const ResultsTable = ({ tickets, requestSort, getClassNamesFor, jiraUrl }) => {
    const wide = useMediaQuery('(min-width: 1024px)');
    const [open, setOpen] = useState(() => new Set());
    const [limit, setLimit] = useState(PAGE);
    const toggle = (id) => setOpen(prev => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
    });

    const sorted = COLUMNS.find(c => getClassNamesFor(c.key));
    const ascending = sorted && getClassNamesFor(sorted.key) === 'ascending';
    const rows = { tickets: tickets.slice(0, limit), jiraUrl, open, toggle };

    return (
        <Section id="results-heading" title={`Tickets (${tickets.length})`} actions={(
            <>
                <Button onClick={() => exportCsv(tickets)}>Export CSV</Button>
                <Button onClick={() => exportJson(tickets)}>Export JSON</Button>
            </>
        )}>
            <IncompleteNotice tickets={tickets} />
            {!wide && (
                <div className="flex flex-wrap items-center gap-2 mb-3">
                    <label htmlFor="sort-by" className="text-muted">Sort by</label>
                    <select id="sort-by" className="input w-auto" value={sorted?.key || 'created'} onChange={e => requestSort(e.target.value)}>
                        {COLUMNS.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
                    </select>
                    <Button variant="ghost" onClick={() => requestSort(sorted?.key || 'created')}>
                        {ascending ? <ArrowUp size={16} aria-hidden="true" /> : <ArrowDown size={16} aria-hidden="true" />}
                        {ascending ? 'Ascending' : 'Descending'}
                    </Button>
                </div>
            )}
            {wide ? <WideTable {...rows} requestSort={requestSort} sortOf={getClassNamesFor} /> : <NarrowList {...rows} />}
            {tickets.length > limit && (
                <Button className="mt-3" onClick={() => setLimit(l => l + PAGE)}>Show {Math.min(PAGE, tickets.length - limit)} more</Button>
            )}
        </Section>
    );
};
