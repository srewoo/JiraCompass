import React from 'react';
import { NO_CUSTOMER, extractCustomerName } from '../../analysis/customers.js';
import { byPriorityOrder, coverage, projectBreakdown, statusPriorityTable, tally, workload } from '../../analysis/ticketStats.js';
import { BarList } from '../ui';
import { TimeBreakdown } from './TimeBreakdown';

const percent = (n) => `${Math.round(n)}%`;
const toRow = (i) => ({ key: i.key, label: i.key, value: `${i.count} (${percent(i.pct)})`, pct: i.pct });

export const Block = ({ title, note, wide = false, children }) => (
    <div className={`min-w-0 ${wide ? 'md:col-span-2' : ''}`}>
        <h3 className="font-semibold">{title}</h3>
        {note && <p className="text-xs text-muted max-w-prose">{note}</p>}
        <div className="mt-3">{children}</div>
    </div>
);

const Priority = ({ tickets }) => {
    const rows = tally(tickets, t => [t.priority || 'None']).sort((a, b) => byPriorityOrder(a.key, b.key));
    return <Block title="Priority"><BarList rows={rows.map(r => ({ ...toRow(r), tone: r.key === 'Highest' ? 'bg-danger' : 'bg-bar' }))} /></Block>;
};

const Workload = ({ tickets }) => (
    <Block title="Workload" note="Open and done tickets per person, top 10. Green is done.">
        <BarList limit={10} rows={workload(tickets).map(p => ({
            key: p.name,
            label: p.name,
            note: p.overloaded ? 'over 1.5x the average load' : undefined,
            value: `${p.open} open, ${p.closed} done${p.points ? `, ${p.points} pts` : ''}`,
            segments: [{ pct: p.openPct }, { pct: p.closedPct, tone: 'bg-ok' }],
        }))} />
    </Block>
);

const StatusByPriority = ({ tickets }) => {
    const { priorities, rows } = statusPriorityTable(tickets);
    return (
        <Block wide title="Status by priority">
            <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label="Status by priority table">
                <table className="data-table">
                    <thead><tr><th scope="col">Status</th>{priorities.map(p => <th key={p} scope="col" className="num">{p}</th>)}<th scope="col" className="num">Total</th></tr></thead>
                    <tbody>
                        {rows.map(r => (
                            <tr key={r.status}>
                                <th scope="row" className="!whitespace-normal">{r.status}</th>
                                {priorities.map(p => <td key={p} className={`num ${r.counts[p] ? '' : 'text-muted'}`}>{r.counts[p] || 0}</td>)}
                                <td className="num font-semibold">{r.total}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Block>
    );
};

const Coverage = ({ tickets }) => {
    const c = coverage(tickets);
    const row = (key, label, list) => ({ key, label, value: `${list.length} of ${c.total}`, pct: (list.length / (c.total || 1)) * 100 });
    return (
        <Block title="Analysis coverage">
            <BarList rows={[row('ok', 'Root cause and impact found', c.complete), row('rca', 'No root cause', c.missingRca), row('impact', 'Unclear impact', c.missingImpact)]} />
            {c.missingRca.length > 0 && (
                <p className="mt-3 text-xs text-muted break-words">
                    No root cause: {c.missingRca.slice(0, 5).map(t => t.id).join(', ')}{c.missingRca.length > 5 && ` and ${c.missingRca.length - 5} more`}
                </p>
            )}
        </Block>
    );
};

const Customers = ({ tickets }) => (
    <Block title="Customers" note="Guessed from names in the title, labels and text, so check before you quote it.">
        <BarList limit={6} rows={tally(tickets, t => [extractCustomerName(t)]).map(r => ({ ...toRow(r), label: r.key === NO_CUSTOMER ? 'Internal or unknown' : r.key }))} />
    </Block>
);

const Projects = ({ tickets }) => {
    const rows = projectBreakdown(tickets);
    const COLS = [['bugs', 'Bugs'], ['help', 'Help'], ['audit', 'Audit'], ['other', 'Other'], ['total', 'Total']];
    return (
        <Block wide title="Projects" note="Sorted by bug count.">
            <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label="Projects table">
                <table className="data-table">
                    <thead><tr><th scope="col">Project</th>{COLS.map(([k, l]) => <th key={k} scope="col" className="num">{l}</th>)}<th scope="col" className="num">Bug share</th></tr></thead>
                    <tbody>
                        {rows.map(r => (
                            <tr key={r.project}>
                                <th scope="row">{r.project}</th>
                                {COLS.map(([k]) => <td key={k} className={`num ${k === 'bugs' ? 'font-semibold' : ''}`}>{r[k]}</td>)}
                                <td className="num">{percent(r.bugPct)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Block>
    );
};

/** Coverage and customers do not apply to an epic's children, so they are hidden there. */
export const Breakdowns = ({ tickets, isEpicMode }) => (
    <details open={window.innerWidth >= 768 || undefined}>
        <summary className="py-2 text-lg font-semibold tracking-tight">Breakdowns</summary>
        <div className="grid gap-x-12 gap-y-12 mt-4 md:grid-cols-2">
            <Priority tickets={tickets} />
            <Workload tickets={tickets} />
            <StatusByPriority tickets={tickets} />
            <TimeBreakdown tickets={tickets} />
            {!isEpicMode && <Coverage tickets={tickets} />}
            {!isEpicMode && <Customers tickets={tickets} />}
            <Projects tickets={tickets} />
        </div>
    </details>
);
