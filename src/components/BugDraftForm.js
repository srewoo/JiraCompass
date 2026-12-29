import React from 'react';
import { Alert, Field } from './ui';
import { TicketLink } from './ResultsTable';

const SEVERITIES = ['Highest', 'High', 'Medium', 'Low'];
const REPRO = ['Always', 'Intermittent', 'Once', 'Unknown'];
const DUPE_TEXT = {
    checking: 'Checking for duplicates…',
    skipped: 'Duplicate check skipped: enter a project key.',
    failed: 'Duplicate check unavailable. Search Jira before filing.',
    done: 'No likely duplicates found.',
};

const DuplicateCheck = ({ dupes, jiraUrl }) => (dupes.items.length ? (
    <Alert tone="warn" title="Possible duplicates. Check before filing.">
        <ul className="space-y-1">
            {dupes.items.map(d => <li key={d.key}><TicketLink id={d.key} jiraUrl={jiraUrl} /> {d.summary} ({d.status})</li>)}
        </ul>
    </Alert>
) : <p role="status" className="text-muted">{DUPE_TEXT[dupes.status]}</p>);

const Pick = ({ id, label, value, onChange, options, empty }) => (
    <Field id={id} label={label}>
        <select id={id} className="input" value={value} onChange={onChange}>
            {empty && <option value="">{empty}</option>}
            {options.map(o => <option key={o.id ?? o} value={o.id ?? o}>{o.name ?? o}</option>)}
        </select>
    </Field>
);

/** The AI draft, editable before it is filed. `children` is the create action. */
export default function BugDraftForm({ draft, setDraft, dupes, jiraUrl, meta, components, titleError, labelsText, setLabelsText, affectsVersionId, setAffectsVersionId, children }) {
    const set = (field) => (e) => setDraft(d => ({ ...d, [field]: e.target.value }));
    const text = (id, label, field, rows) => (
        <Field id={id} label={label}>
            {rows ? <textarea id={id} rows={rows} className="input" value={draft[field]} onChange={set(field)} />
                : <input id={id} className="input" value={draft[field]} onChange={set(field)} />}
        </Field>
    );
    return (
        <section aria-labelledby="draft-heading" className="mt-12 max-w-prose space-y-4">
            <h3 id="draft-heading" className="text-md font-semibold">Review the draft</h3>
            <DuplicateCheck dupes={dupes} jiraUrl={jiraUrl} />
            <Field id="bd-title" label="Title" error={titleError}>
                <input id="bd-title" className="input" value={draft.title} onChange={set('title')} maxLength={255} />
            </Field>
            <Field id="bd-steps" label="Steps to reproduce" hint="One step per line.">
                <textarea id="bd-steps" rows={Math.max(3, draft.steps.length)} className="input" value={draft.steps.join('\n')}
                    onChange={e => setDraft(d => ({ ...d, steps: e.target.value.split('\n') }))} />
            </Field>
            {text('bd-exp', 'Expected', 'expected', 2)}
            {text('bd-act', 'Actual', 'actual', 2)}
            <div className="grid gap-4 grid-cols-2">
                <Pick id="bd-sev" label={meta?.severityField ? 'Severity / priority' : 'Priority'} value={draft.severity} onChange={set('severity')} options={SEVERITIES} />
                <Pick id="bd-repro" label="Reproducibility" value={draft.reproducibility} onChange={set('reproducibility')} options={REPRO} />
                <Pick id="bd-comp" label="Component" empty="None" value={components.includes(draft.component) ? draft.component : ''} onChange={set('component')} options={components} />
                {meta?.versions.length > 0 && (
                    <Pick id="bd-ver" label="Affects version" empty="Not set" value={affectsVersionId} onChange={e => setAffectsVersionId(e.target.value)} options={meta.versions} />
                )}
            </div>
            {text('bd-env', 'Environment', 'environment')}
            {text('bd-pre', 'Preconditions', 'preconditions')}
            <Field id="bd-labels" label="Labels" hint="Separate with commas.">
                <input id="bd-labels" className="input" value={labelsText} onChange={e => setLabelsText(e.target.value)} />
            </Field>
            <Field id="bd-logs" label="Logs or errors">
                <textarea id="bd-logs" rows={3} spellCheck={false} className="input font-mono" value={draft.logs} onChange={set('logs')} />
            </Field>
            {children}
        </section>
    );
}
