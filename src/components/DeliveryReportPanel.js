import React, { useEffect, useRef, useState } from 'react';
import { fetchBoards, fetchSprints, fetchProjectVersions } from '../jiraApi';
import { loadSettings, runDeliveryReport } from '../reports/service';
import ReportOutput from './ReportOutput';
import { Alert, Button, Field, Section, Segmented } from './ui';
import { Stage, ErrorBox, getActiveJiraContext } from './reportUi';

const KINDS = [{ value: 'sprint', label: 'Sprint' }, { value: 'release', label: 'Release' }];
const VERDICT_TONE = { 'GO': 'ok', 'GO WITH RISKS': 'warn', 'NO-GO': 'danger' };

const Verdict = ({ verdict, reasons }) => (
    <div className="p-4 border-b">
        <Alert tone={VERDICT_TONE[verdict] || 'info'} role="status" title={`Release gate: ${verdict}`}>
            <ul>{reasons.map(r => <li key={r}>{r}</li>)}</ul>
        </Alert>
    </div>
);

export default function DeliveryReportPanel() {
    const [kind, setKind] = useState('sprint');
    const [projectKey, setProjectKey] = useState('');
    const [loadedFor, setLoadedFor] = useState('');
    const [boards, setBoards] = useState([]);
    const [boardId, setBoardId] = useState('');
    const [sprints, setSprints] = useState([]);
    const [versions, setVersions] = useState([]);
    const [selectedId, setSelectedId] = useState('');
    const [loadingLists, setLoadingLists] = useState(false);
    const [busy, setBusy] = useState(false);
    const [stage, setStage] = useState('');
    const [error, setError] = useState('');
    const [projectError, setProjectError] = useState('');
    const [report, setReport] = useState(null);
    const loadSeq = useRef(0);

    const loadLists = async (key = projectKey.trim(), k = kind) => {
        if (!key) { setProjectError('Enter a project key, such as PAY.'); return; }
        const seq = ++loadSeq.current; // ignore responses for a project/kind the user has moved on from
        setLoadingLists(true); setError(''); setSelectedId('');
        try {
            const { creds } = await loadSettings();
            if (k === 'sprint') {
                const b = await fetchBoards(creds, key);
                if (seq !== loadSeq.current) return;
                setBoards(b);
                if (!b.length) throw new Error(`No boards found for ${key}.`);
                setBoardId(String((b.find(x => x.type === 'scrum') || b[0]).id));
            } else {
                const v = await fetchProjectVersions(creds, key);
                if (seq !== loadSeq.current) return;
                setVersions(v);
                if (!v.length) throw new Error(`No fix versions found for ${key}.`);
                setSelectedId(String((v.find(x => !x.released) || v[0]).id));
            }
            setLoadedFor(`${k}:${key}`);
        } catch (e) {
            if (seq === loadSeq.current) setError(e.message);
        } finally {
            if (seq === loadSeq.current) setLoadingLists(false);
        }
    };

    useEffect(() => {
        getActiveJiraContext().then(c => {
            if (!c.projectKey) return;
            setProjectKey(p => p || c.projectKey);
            loadLists(c.projectKey, 'sprint');
        });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (kind !== 'sprint' || !boardId) return;
        let cancelled = false;
        (async () => {
            try {
                const { creds } = await loadSettings();
                const s = await fetchSprints(creds, boardId);
                if (cancelled) return;
                setSprints(s);
                setSelectedId(s[0] ? String(s[0].id) : '');
                setError(s.length ? '' : 'This board has no active or closed sprints. Kanban boards have none, so use Release instead.');
            } catch (e) {
                if (!cancelled) setError(e.message);
            }
        })();
        return () => { cancelled = true; };
    }, [boardId, kind]);

    const onProjectChange = (value) => {
        loadSeq.current++;
        setLoadingLists(false);
        setProjectKey(value.toUpperCase());
        setProjectError('');
        setBoards([]); setSprints([]); setVersions([]); setBoardId(''); setSelectedId(''); setLoadedFor('');
    };

    const switchKind = (k) => {
        setKind(k); setReport(null); setError(''); setProjectError(''); setSelectedId('');
        const key = projectKey.trim();
        if (key && loadedFor !== `${k}:${key}`) loadLists(key, k);
        else if (k === 'sprint' && sprints[0]) setSelectedId(String(sprints[0].id));
        else if (k === 'release' && versions[0]) setSelectedId(String((versions.find(x => !x.released) || versions[0]).id));
    };

    const run = async () => {
        setBusy(true); setError(''); setReport(null);
        try {
            const sprint = sprints.find(s => String(s.id) === selectedId);
            const version = versions.find(v => String(v.id) === selectedId);
            if (kind === 'sprint' ? !sprint : !version) throw new Error(`Pick a ${kind} first.`);
            setReport(await runDeliveryReport({ kind, sprint, version, boardId, onStage: setStage }));
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false); setStage('');
        }
    };

    const options = kind === 'sprint' ? sprints : versions;
    const verdict = report?.analysis?.goNoGo;

    return (
        <Section id="delivery-heading" title="Sprint or release summary" note="What shipped, what changed in scope and what carries over. Releases also get a rule-based go or no-go.">
            <div className="space-y-4 max-w-prose">
                <Segmented name="delivery-kind" label="Summary for" options={KINDS} value={kind} onChange={switchKind} />
                <div className="flex items-start gap-2">
                    <div className="flex-1 min-w-0">
                        <Field id="dl-project" label="Project key" error={projectError}>
                            <input id="dl-project" className="input" value={projectKey} onChange={e => onProjectChange(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && !loadingLists && loadLists()} placeholder="PAY" />
                        </Field>
                    </div>
                    <Button className="mt-6 min-h-10" busy={loadingLists} onClick={() => loadLists()}>{kind === 'sprint' ? 'Load sprints' : 'Load versions'}</Button>
                </div>
                {kind === 'sprint' && boards.length > 0 && (
                    <Field id="dl-board" label="Board">
                        <select id="dl-board" className="input" value={boardId} onChange={e => setBoardId(e.target.value)}>
                            {boards.map(b => <option key={b.id} value={b.id}>{b.name}{b.type ? ` (${b.type})` : ''}</option>)}
                        </select>
                    </Field>
                )}
                {options.length > 0 && (
                    <Field id="dl-item" label={kind === 'sprint' ? 'Sprint' : 'Fix version'}>
                        <select id="dl-item" className="input" value={selectedId} onChange={e => setSelectedId(e.target.value)}>
                            {options.map(o => (
                                <option key={o.id} value={o.id}>{o.name}{kind === 'sprint' ? ` (${o.state})` : o.released ? ' (released)' : ''}</option>
                            ))}
                        </select>
                    </Field>
                )}
                <div>
                    <Button variant="primary" busy={busy} disabled={!selectedId || loadingLists} onClick={run}>Write {kind} summary</Button>
                    {!selectedId && !loadingLists && <p className="mt-1 text-xs text-muted">Load a project and pick a {kind === 'sprint' ? 'sprint' : 'fix version'} first.</p>}
                </div>
                <Stage text={stage} />
                <ErrorBox error={error} />
            </div>
            {report && <ReportOutput report={report}>{verdict && <Verdict {...verdict} />}</ReportOutput>}
        </Section>
    );
}
