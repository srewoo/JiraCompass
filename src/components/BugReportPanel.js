import React, { useEffect, useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { fetchProjectComponents } from '../jiraApi';
import { loadSettings, draftBug, findDuplicates, createBug, getBugCreateMeta } from '../reports/service';
import { attachmentProblem } from '../attachments.js';
import BugDraftForm from './BugDraftForm';
import { Alert, Button, ConfirmButton, Field, IconButton, Section } from './ui';
import { ErrorBox, getActiveJiraContext } from './reportUi';

const PROJECT_KEY = /^[A-Z][A-Z0-9]+$/;

const parseLabels = (text) => text.split(',').map(l => l.trim().replace(/\s+/g, '-')).filter(Boolean);

function Attachments({ files, onAdd, onRemove }) {
    const inputRef = useRef(null);
    return (
        <div>
            <Button onClick={() => inputRef.current.click()}><Paperclip size={16} aria-hidden="true" />Attach screenshots or logs</Button>
            <input ref={inputRef} type="file" multiple hidden aria-label="Attachments" accept="image/*,video/*,.txt,.log,.json,.pdf"
                onChange={e => { onAdd(e.target.files); e.target.value = ''; }} />
            {files.length > 0 && (
                <ul className="mt-2">
                    {files.map((f, i) => (
                        <li key={`${f.name}-${i}`} className="flex items-center gap-2">
                            <span className="min-w-0 truncate" title={f.name}>{f.name}</span>
                            <IconButton label={`Remove ${f.name}`} icon={X} onClick={() => onRemove(i)} />
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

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
    const [fieldError, setFieldError] = useState({});
    const [created, setCreated] = useState(null);
    const draftSeq = useRef(0);
    const successRef = useRef(null);
    const notesRef = useRef(null);
    const projectRef = useRef(null);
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
        const added = [...list];
        const ok = added.filter(f => !attachmentProblem(f));
        setFiles(prev => [...prev, ...ok]);
        setError(added.map(attachmentProblem).filter(Boolean).join('; '));
    };

    const onDraft = async () => {
        if (!notes.trim()) { setFieldError({ notes: 'Describe what went wrong first.' }); notesRef.current?.focus(); return; }
        setFieldError({});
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
        if (!projectKey.trim()) { setFieldError({ project: 'Enter the project key to file the bug in.' }); projectRef.current?.focus(); return; }
        if (!draft.title.trim()) { setFieldError({ title: 'Enter a title.' }); return; }
        setFieldError({});
        if (!meta) { setError(metaError || 'Still loading the project’s create screen. Try again in a moment.'); return; }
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

    const locked = Boolean(busy);
    const project = projectKey.trim();
    const blocked = meta?.unhandledRequired.length > 0;
    const projectHint = meta ? `Files as "${meta.issueTypeName}".` : PROJECT_KEY.test(project) && !metaError ? 'Loading project…' : 'Filled in from the open Jira page.';

    if (created) {
        return (
            <div className="space-y-4">
                <Alert tone="ok" title={`Created ${created.key}`} actions={<Button onClick={reset}>Report another bug</Button>}>
                    <p>{draft.title}</p>
                    <a ref={successRef} href={created.url} target="_blank" rel="noreferrer" className="link">Open {created.key} in Jira</a>
                </Alert>
                <ErrorBox error={error} />
            </div>
        );
    }

    return (
        <Section id="bug-heading" title="Bug report" note="Paste rough notes. AI writes the repro steps and checks for duplicates; you review, then file it.">
            <div className="space-y-4 max-w-prose">
                <Field id="bg-notes" label="What happened?" error={fieldError.notes} hint="Include error messages or console output if you have them.">
                    <textarea ref={notesRef} id="bg-notes" rows={5} className="input" value={notes} onChange={e => setNotes(e.target.value)}
                        placeholder="checkout on safari staging - clicked pay twice, got charged twice, order page shows 1 order. console had 409 on /payments" />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                    <Field id="bg-project" label="Project key" error={fieldError.project || metaError} hint={projectHint}>
                        <input ref={projectRef} id="bg-project" className="input" value={projectKey} onChange={e => setProjectKey(e.target.value.toUpperCase())} placeholder="PAY" />
                    </Field>
                    <Field id="bg-related" label="Related ticket" hint="Optional. Linked to the bug.">
                        <input id="bg-related" className="input" value={relatedKey} onChange={e => setRelatedKey(e.target.value.toUpperCase())} placeholder="PAY-123" />
                    </Field>
                </div>
                {blocked && (
                    <Alert tone="warn" title="This bug has to be created in Jira">
                        <p>The project requires fields Jira Compass can't fill: {meta.unhandledRequired.join(', ')}. You can still draft here and copy the text.</p>
                    </Alert>
                )}
                <Attachments files={files} onAdd={addFiles} onRemove={i => setFiles(fs => fs.filter((_, j) => j !== i))} />
                {draft
                    ? <ConfirmButton disabled={locked} confirmLabel="Replace this draft" onConfirm={onDraft}>{busy === 'draft' ? 'Drafting…' : 'Draft again'}</ConfirmButton>
                    : <Button variant="primary" busy={busy === 'draft'} disabled={locked} onClick={onDraft}>{busy === 'draft' ? 'Drafting…' : 'Draft bug'}</Button>}
                {!draft && <ErrorBox error={error} />}
            </div>
            {draft && (
                <BugDraftForm draft={draft} setDraft={setDraft} dupes={dupes} jiraUrl={jiraUrl} meta={meta} components={components} titleError={fieldError.title}
                    labelsText={labelsText} setLabelsText={setLabelsText} affectsVersionId={affectsVersionId} setAffectsVersionId={setAffectsVersionId}>
                    <ErrorBox error={error} />
                    <Button variant="primary" busy={busy === 'create'} disabled={locked || blocked} onClick={onCreate}>
                        Create bug in {project || 'Jira'}{files.length ? ` with ${files.length} attachment${files.length > 1 ? 's' : ''}` : ''}
                    </Button>
                </BugDraftForm>
            )}
        </Section>
    );
}
