import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { calculateEpicProgress } from '../jiraApi';
import { toPlainText } from '../adf.js';
import { Bar, Button, EmptyState, PriorityBadge, Section } from './ui';
import { TicketLink } from './ResultsTable';

const PAGE_SIZES = [10, 25, 50, 100];
const share = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);

function EpicProgress({ childTickets }) {
    const p = calculateEpicProgress(childTickets);
    return (
        <div className="max-w-prose">
            <p>
                <span className="text-2xl font-semibold tracking-tight tabular-nums">{p.percentComplete}%</span>{' '}
                <span className="text-muted">of {p.totalStories} child tickets done</span>
            </p>
            <Bar className="mt-2" segments={[{ pct: p.percentComplete, tone: 'bg-ok' }, { pct: share(p.inProgressStories, p.totalStories), tone: 'bg-bar' }]} />
            <p className="mt-2 text-muted tabular-nums">
                {p.completedStories} done, {p.inProgressStories} in progress, {p.todoStories} to do
                {p.totalStoryPoints > 0 && `. ${p.completedStoryPoints} of ${p.totalStoryPoints} story points done (${share(p.completedStoryPoints, p.totalStoryPoints)}%)`}
            </p>
        </div>
    );
}

function Facts({ fields }) {
    const facts = [
        ['Status', fields.status?.name || 'Unknown'],
        ['Priority', <PriorityBadge key="p" priority={fields.priority?.name} />],
        ['Assignee', fields.assignee?.displayName || 'Unassigned'],
        ['Created', fields.created ? new Date(fields.created).toLocaleDateString() : 'Unknown'],
        ['Project', fields.project?.name || 'Unknown'],
        ['Labels', fields.labels?.join(', ') || 'None'],
    ];
    return (
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
            {facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-muted">{k}</dt><dd className="break-words">{v}</dd></div>)}
        </dl>
    );
}

function ChildTable({ items, jiraUrl }) {
    const [page, setPage] = useState(0);
    const [size, setSize] = useState(PAGE_SIZES[0]);
    const pages = Math.ceil(items.length / size);
    const current = Math.min(page, pages - 1);
    const start = current * size;
    return (
        <>
            <div className="panel overflow-x-auto">
                <table className="data-table">
                    <thead><tr><th scope="col">Ticket</th><th scope="col">Summary</th><th scope="col">Status</th><th scope="col">Assignee</th><th scope="col" className="num">Points</th></tr></thead>
                    <tbody>
                        {items.slice(start, start + size).map(c => (
                            <tr key={c.key}>
                                <td><TicketLink id={c.key} jiraUrl={jiraUrl} /></td>
                                <td className="wrap-any min-w-cell">{c.fields?.summary || 'No summary'}</td>
                                <td>{c.fields?.status?.name || 'Unknown'}</td>
                                <td>{c.fields?.assignee?.displayName || 'Unassigned'}</td>
                                <td className="num">{c.fields?.storyPoints ?? '–'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {items.length > PAGE_SIZES[0] && (
                <div className="flex flex-wrap items-center gap-2 mt-3">
                    <span className="text-muted tabular-nums">{start + 1}–{Math.min(start + size, items.length)} of {items.length}</span>
                    <Button disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
                    <Button disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</Button>
                    <label htmlFor="epic-page-size" className="sr-only">Tickets per page</label>
                    <select id="epic-page-size" className="input w-auto" value={size} onChange={e => { setSize(Number(e.target.value)); setPage(0); }}>
                        {PAGE_SIZES.map(n => <option key={n} value={n}>{n} per page</option>)}
                    </select>
                </div>
            )}
        </>
    );
}

/** Epic progress and children. Progress leads; the child table is one click away. */
export const EpicDashboard = ({ epic, childTickets, isLoading, jiraUrl, onRefresh, onAnalyzeChildren }) => {
    if (!epic) return null;
    const fields = epic.fields || {};
    const children = childTickets || [];
    return (
        <Section id="epic-heading" title={fields.summary || epic.key} note={<>Epic <TicketLink id={epic.key} jiraUrl={jiraUrl} /></>} actions={(
            <Button busy={isLoading} onClick={onRefresh}>{!isLoading && <RefreshCw size={16} aria-hidden="true" />}Refresh</Button>
        )}>
            <div className="space-y-6">
                {children.length > 0 ? <EpicProgress childTickets={children} /> : (
                    <EmptyState title="No child tickets yet">Add tickets to this epic in Jira, then choose Refresh to see progress here.</EmptyState>
                )}
                <Facts fields={fields} />
                {fields.description && <p className="max-w-prose text-muted break-words">{toPlainText(fields.description, 200)}</p>}
                {children.length > 0 && (
                    <>
                        <Button disabled={isLoading} onClick={() => onAnalyzeChildren(children)}>Analyze {children.length} child tickets</Button>
                        <details>
                            <summary className="py-2 font-semibold">Child tickets ({children.length})</summary>
                            <div className="mt-2"><ChildTable items={children} jiraUrl={jiraUrl} /></div>
                        </details>
                    </>
                )}
            </div>
        </Section>
    );
};
