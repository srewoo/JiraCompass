import React, { useEffect, useRef, useState } from 'react';
import { Loader } from 'lucide-react';
import { fetchBoards, fetchSprints, fetchProjectVersions } from '../jiraApi';
import { loadSettings, runDeliveryReport } from '../reports/service';
import ReportOutput from './ReportOutput';
import { Field, RunButton, Stage, ErrorBox, inputCls, getActiveJiraContext } from './reportUi';

const VERDICT_STYLE = {
    'GO': 'bg-emerald-50 border-emerald-300 text-emerald-800',
    'GO WITH RISKS': 'bg-amber-50 border-amber-300 text-amber-900',
    'NO-GO': 'bg-red-50 border-red-300 text-red-800',
};
const VERDICT_ICON = { 'GO': '✔', 'GO WITH RISKS': '⚠', 'NO-GO': '✖' };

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
    const [report, setReport] = useState(null);
    const loadSeq = useRef(0);

    const loadLists = async (key = projectKey.trim(), k = kind) => {
        if (!key) { setError('Enter a project key first.'); return; }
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
        setBoards([]); setSprints([]); setVersions([]); setBoardId(''); setSelectedId(''); setLoadedFor('');
    };

    const switchKind = (k) => {
        setKind(k); setReport(null); setError(''); setSelectedId('');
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
        <div>
            <p className="text-sm text-slate-600 mb-3">What shipped, how much of the plan got done, scope added or removed, what's carrying over, and for releases a rule-based go/no-go.</p>
            <div aria-label="Summary for" role="group" className="inline-flex rounded-md border border-slate-300 overflow-hidden mb-3">
                {['sprint', 'release'].map(k => (
                    <button key={k} aria-pressed={kind === k} onClick={() => switchKind(k)}
                        className={`px-4 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400 ${kind === k ? 'bg-sky-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>
                        {k === 'sprint' ? 'Sprint' : 'Release'}
                    </button>
                ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <Field id="dl-project" label="Project key">
                    <div className="flex gap-2">
                        <input id="dl-project" className={inputCls} value={projectKey} onChange={e => onProjectChange(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && !loadingLists && loadLists()} placeholder="e.g. PAY" />
                        <button onClick={() => loadLists()} disabled={loadingLists} aria-busy={loadingLists || undefined}
                            className="inline-flex items-center gap-1 px-3 rounded-md border border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
                            {loadingLists ? <><Loader size={14} className="animate-spin" aria-hidden="true" /> Loading</> : 'Load'}
                        </button>
                    </div>
                </Field>
                {kind === 'sprint' && boards.length > 0 && (
                    <Field id="dl-board" label="Board">
                        <select id="dl-board" className={inputCls} value={boardId} onChange={e => setBoardId(e.target.value)}>
                            {boards.map(b => <option key={b.id} value={b.id}>{b.name}{b.type ? ` (${b.type})` : ''}</option>)}
                        </select>
                    </Field>
                )}
                {options.length > 0 && (
                    <Field id="dl-item" label={kind === 'sprint' ? 'Sprint' : 'Fix version'}>
                        <select id="dl-item" className={inputCls} value={selectedId} onChange={e => setSelectedId(e.target.value)}>
                            {options.map(o => (
                                <option key={o.id} value={o.id}>
                                    {o.name}{kind === 'sprint' ? ` (${o.state})` : o.released ? ' (released)' : ''}
                                </option>
                            ))}
                        </select>
                    </Field>
                )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
                <RunButton busy={busy} disabled={!selectedId || loadingLists} onClick={run}>Generate {kind} summary</RunButton>
                {!selectedId && !loadingLists && <span className="text-xs text-slate-500">Load a project and pick a {kind === 'sprint' ? 'sprint' : 'fix version'} first.</span>}
            </div>
            <Stage text={stage} />
            <ErrorBox error={error} />

            {report && (
                <ReportOutput report={report}>
                    {verdict && (
                        <div className={`m-3 p-3 rounded-md border text-sm ${VERDICT_STYLE[verdict.verdict] || 'bg-slate-50 border-slate-300 text-slate-800'}`}>
                            <span className="font-bold">{VERDICT_ICON[verdict.verdict] || '•'} Release gate: {verdict.verdict}</span>
                            <span className="block text-xs mt-1">{verdict.reasons.join(' · ')}</span>
                        </div>
                    )}
                </ReportOutput>
            )}
        </div>
    );
}
