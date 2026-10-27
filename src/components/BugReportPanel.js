import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Paperclip, X } from 'lucide-react';
import { fetchProjectComponents } from '../jiraApi';
import { loadSettings, draftBug, findDuplicates, createBug, getBugCreateMeta } from '../reports/service';
import { Field, RunButton, ErrorBox, inputCls, getActiveJiraContext } from './reportUi';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = /^(image\/|video\/|text\/plain|application\/json|application\/pdf)/;
const PROJECT_KEY = /^[A-Z][A-Z0-9]+$/;

const parseLabels = (text) => text.split(',').map(l => l.trim().replace(/\s+/g, '-')).filter(Boolean);

export default function BugReportPanel() {
    const [notes, setNotes] = useState('');
    const [relatedKey, setRelatedKey] = useState('');
    const [projectKey, setProjectKey] = useState('');
    const [components, setComponents] = useState([]);
    const [meta, setMeta] = useState(null);
    const [metaError, setMetaError] = useState('');
    const [files, setFiles] = useState([]);
    const [draft, setDraft] = useState(null);
    const [labelsText, setLabelsText] = useState('');
    const [affectsVersionId, setAffectsVersionId] = useState('');
    const [dupes, setDupes] = useState({ status: 'idle', items: [] });
    const [jiraUrl, setJiraUrl] = useState('');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [created, setCreated] = useState(null);
    const draftSeq = useRef(0);
    const successRef = useRef(null);
    const notesRef = useRef(null);
    const focusNotes = useRef(false);

    useEffect(() => {
        if (created) successRef.current?.focus();
        else if (focusNotes.current) { focusNotes.current = false; notesRef.current?.focus(); }
    }, [created]);

    useEffect(() => {
        getActiveJiraContext().then(c => {
            if (c.issueKey) setRelatedKey(k => k || c.issueKey);
            if (c.projectKey) setProjectKey(p => p || c.projectKey);
        });
        loadSettings().then(s => setJiraUrl(s.creds.jiraUrl || '')).catch(() => {});
    }, []);

    // Load the project's create screen + components once the key looks valid.
    useEffect(() => {
        const key = projectKey.trim();
        setMeta(null); setMetaError(''); setComponents([]);
        if (!PROJECT_KEY.test(key)) return;
        let cancelled = false;
        const t = setTimeout(async () => {
            try {
                const s = await loadSettings();
                const [m, comps] = await Promise.all([
                    getBugCreateMeta(key),
                    fetchProjectComponents(s.creds, key).catch(() => []),
                ]);
                if (!cancelled) { setMeta(m); setComponents(comps); }
            } catch (e) {
                if (!cancelled) setMetaError(e.message);
            }
        }, 400);
        return () => { cancelled = true; clearTimeout(t); };
    }, [projectKey]);

    const addFiles = (list) => {
        const rejected = [];
        const ok = [...list].filter(f => {
            if (f.size > MAX_FILE_BYTES) { rejected.push(`${f.name} is over 10 MB`); return false; }
            if (!ALLOWED_TYPES.test(f.type)) { rejected.push(`${f.name} is not an image, video, PDF or text file`); return false; }
            return true;
        });
        setFiles(prev => [...prev, ...ok]);
        setError(rejected.join('; '));
    };

    const onDraft = async () => {
        if (!notes.trim()) { setError('Describe what went wrong first.'); return; }
        const seq = ++draftSeq.current;
        setBusy('draft'); setError(''); setDupes({ status: 'idle', items: [] });
        try {
            const d = await draftBug({ notes, relatedKey: relatedKey.trim() || null, components });
            if (seq !== draftSeq.current) return;
            setDraft(d);
            setLabelsText(d.labels.join(', '));
            if (!projectKey.trim()) { setDupes({ status: 'skipped', items: [] }); return; }
            setDupes({ status: 'checking', items: [] });
            findDuplicates({ projectKey: projectKey.trim(), terms: d.searchTerms || d.title })
                .then(items => seq === draftSeq.current && setDupes({ status: 'done', items }))
                .catch(() => seq === draftSeq.current && setDupes({ status: 'failed', items: [] }));
        } catch (e) {
            if (seq === draftSeq.current) setError(e.message);
        } finally {
            if (seq === draftSeq.current) setBusy('');
        }
    };

    const onCreate = async () => {
        if (!projectKey.trim()) { setError('Enter the project key to file the bug in.'); return; }
        if (!meta) { setError(metaError || 'Still loading the project’s create screen — try again in a moment.'); return; }
        if (!draft.title.trim()) { setError('Title is required.'); return; }
        setBusy('create'); setError('');
        try {
            const res = await createBug({
                projectKey: projectKey.trim(), meta, files, affectsVersionId,
                draft: { ...draft, labels: parseLabels(labelsText) }, relatedKey: relatedKey.trim() || null,
            });
            setCreated(res);
            if (res.warnings.length) setError(`Bug created, but: ${res.warnings.join('; ')}`);
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy('');
        }
    };

    const reset = () => {
        draftSeq.current++;
        focusNotes.current = true;
        setDraft(null); setCreated(null); setNotes(''); setFiles([]); setLabelsText('');
        setAffectsVersionId(''); setDupes({ status: 'idle', items: [] }); setError('');
    };

    const set = (field) => (e) => setDraft(d => ({ ...d, [field]: e.target.value }));
    const browse = (key) => `${jiraUrl.replace(/\/$/, '')}/browse/${key}`;
    const locked = Boolean(busy) || Boolean(created);

    if (created) {
        return (
            <div className="space-y-3" role="status">
                <a ref={successRef} href={created.url} target="_blank" rel="noreferrer"
                    className="focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 flex items-center gap-1.5 p-3 rounded-md bg-emerald-50 border border-emerald-300 text-emerald-800 font-semibold text-sm">
                    ✔ Created {created.key}: {draft.title} <ExternalLink size={14} aria-hidden="true" />
                </a>
                <ErrorBox error={error} />
                <button onClick={reset} className="px-4 py-2 rounded-md border border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50">Report another bug</button>
            </div>
        );
    }

    return (
        <div>
            <p className="text-sm text-slate-600 mb-3">Paste rough notes and get a complete bug with repro steps, severity and a duplicate check. Then file it in Jira.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field id="bg-project" label="Project key" hint={meta ? `Files as “${meta.issueTypeName}”` : metaError ? undefined : PROJECT_KEY.test(projectKey.trim()) ? 'Loading project…' : 'Pre-filled from the open Jira page'}>
                    <input id="bg-project" className={inputCls} value={projectKey} onChange={e => setProjectKey(e.target.value.toUpperCase())} placeholder="e.g. PAY" />
                </Field>
                <Field id="bg-related" label="Related ticket (optional)" hint="Story being tested. Used as context and linked to the bug.">
                    <input id="bg-related" className={inputCls} value={relatedKey} onChange={e => setRelatedKey(e.target.value.toUpperCase())} placeholder="e.g. PAY-123" />
                </Field>
            </div>
            {metaError && <ErrorBox error={metaError} />}
            {meta?.unhandledRequired.length > 0 && (
                <ErrorBox error={`This project requires fields Jira Compass can't fill (${meta.unhandledRequired.join(', ')}). You can still draft here, but create the bug in Jira.`} />
            )}
            <div className="mt-3">
                <Field id="bg-notes" label="What happened?" hint="Paste error messages or console output too. They go into a Logs section.">
                    <textarea ref={notesRef} id="bg-notes" rows={4} className={inputCls} value={notes} onChange={e => setNotes(e.target.value)}
                        placeholder="checkout on safari staging - clicked pay twice, got charged twice, order page shows 1 order. console had 409 on /payments" />
                </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50 cursor-pointer focus-within:ring-2 focus-within:ring-sky-400">
                    <Paperclip size={14} aria-hidden="true" /> Attach screenshots / logs
                    <input type="file" multiple className="sr-only" accept="image/*,video/*,.txt,.log,.json,.pdf"
                        onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
                </label>
                {files.map((f, i) => (
                    <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 text-xs bg-slate-100 rounded pl-2">
                        <span className="truncate max-w-[12rem]" title={f.name}>{f.name}</span>
                        <button aria-label={`Remove ${f.name}`} className="w-6 h-6 inline-flex items-center justify-center rounded hover:bg-slate-200"
                            onClick={() => setFiles(fs => fs.filter((_, j) => j !== i))}><X size={12} aria-hidden="true" /></button>
                    </span>
                ))}
            </div>
            <div className="mt-3">
                <RunButton busy={busy === 'draft'} disabled={locked} onClick={onDraft}>{draft ? 'Re-draft with AI' : 'Draft bug with AI'}</RunButton>
            </div>
            <ErrorBox error={error} />

            {draft && (
                <div className="mt-4 border border-slate-200 rounded-lg p-4 bg-white space-y-3">
                    <div aria-live="polite">
                        {dupes.status === 'checking' && <p className="text-xs text-slate-600">Checking for duplicates…</p>}
                        {dupes.status === 'skipped' && <p className="text-xs text-slate-600">Duplicate check skipped: enter a project key.</p>}
                        {dupes.status === 'failed' && <p className="text-xs text-slate-600">Duplicate check unavailable. Search Jira before filing.</p>}
                        {dupes.status === 'done' && dupes.items.length === 0 && <p className="text-xs text-emerald-700">✔ No likely duplicates found.</p>}
                        {dupes.items.length > 0 && (
                            <div className="p-3 rounded-md border border-amber-300 bg-amber-50 text-sm">
                                <p className="font-semibold text-amber-900 mb-1">⚠ Possible duplicates. Check before filing:</p>
                                <ul className="list-disc pl-5">
                                    {dupes.items.map(d => (
                                        <li key={d.key}>
                                            <a className="text-sky-700 underline" target="_blank" rel="noreferrer" href={browse(d.key)}>{d.key}</a> {d.summary} <em className="text-slate-500">({d.status})</em>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                    <Field id="bd-title" label="Title">
                        <input id="bd-title" className={inputCls} value={draft.title} onChange={set('title')} maxLength={255} />
                    </Field>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Field id="bd-sev" label={meta?.severityField ? 'Severity / priority' : 'Priority'}>
                            <select id="bd-sev" className={inputCls} value={draft.severity} onChange={set('severity')}>
                                {['Highest', 'High', 'Medium', 'Low'].map(s => <option key={s}>{s}</option>)}
                            </select>
                        </Field>
                        <Field id="bd-repro" label="Reproducibility">
                            <select id="bd-repro" className={inputCls} value={draft.reproducibility} onChange={set('reproducibility')}>
                                {['Always', 'Intermittent', 'Once', 'Unknown'].map(s => <option key={s}>{s}</option>)}
                            </select>
                        </Field>
                        <Field id="bd-comp" label="Component">
                            <select id="bd-comp" className={inputCls} value={components.includes(draft.component) ? draft.component : ''} onChange={set('component')}>
                                <option value="">None</option>
                                {components.map(c => <option key={c}>{c}</option>)}
                            </select>
                        </Field>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {meta?.versions.length > 0 && (
                            <Field id="bd-ver" label="Affects version">
                                <select id="bd-ver" className={inputCls} value={affectsVersionId} onChange={e => setAffectsVersionId(e.target.value)}>
                                    <option value="">Not set</option>
                                    {meta.versions.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                                </select>
                            </Field>
                        )}
                        <Field id="bd-labels" label="Labels" hint="Comma separated">
                            <input id="bd-labels" className={inputCls} value={labelsText} onChange={e => setLabelsText(e.target.value)} />
                        </Field>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field id="bd-env" label="Environment">
                            <input id="bd-env" className={inputCls} value={draft.environment} onChange={set('environment')} placeholder="e.g. staging, Safari 17, build 2.4.1" />
                        </Field>
                        <Field id="bd-pre" label="Preconditions">
                            <input id="bd-pre" className={inputCls} value={draft.preconditions} onChange={set('preconditions')} />
                        </Field>
                    </div>
                    <Field id="bd-steps" label="Steps to reproduce" hint="One step per line">
                        <textarea id="bd-steps" rows={Math.max(3, draft.steps.length)} className={inputCls} value={draft.steps.join('\n')}
                            onChange={e => setDraft(d => ({ ...d, steps: e.target.value.split('\n') }))} />
                    </Field>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field id="bd-exp" label="Expected">
                            <textarea id="bd-exp" rows={2} className={inputCls} value={draft.expected} onChange={set('expected')} />
                        </Field>
                        <Field id="bd-act" label="Actual">
                            <textarea id="bd-act" rows={2} className={inputCls} value={draft.actual} onChange={set('actual')} />
                        </Field>
                    </div>
                    <Field id="bd-logs" label="Logs / errors (optional)">
                        <textarea id="bd-logs" rows={3} className={`${inputCls} font-mono text-xs`} value={draft.logs} onChange={set('logs')} />
                    </Field>
                    <RunButton busy={busy === 'create'} disabled={locked || !meta || meta.unhandledRequired.length > 0} onClick={onCreate}>
                        Create bug in {projectKey || 'Jira'}{files.length ? ` with ${files.length} attachment${files.length > 1 ? 's' : ''}` : ''}
                    </RunButton>
                </div>
            )}
        </div>
    );
}
