import React, { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from 'recharts';
import { buildDefectJql, runDefectReport } from '../reports/service';
import { delta, deltaPoints } from '../reports/metrics.js';
import ReportOutput from './ReportOutput';
import { Field, RunButton, Stage, ErrorBox, inputCls, getActiveJiraContext } from './reportUi';
import { loadSettings } from '../reports/service';
import { gitConfigured } from '../gitApi';

// Validated categorical slots 1-2 (dataviz validator: CVD ΔE 24.7, all checks pass on light surface).
const CREATED_COLOR = '#2a78d6';
const RESOLVED_COLOR = '#eb6834';

const SCOPE_PRESETS = [
    { id: 'all', label: 'All bugs', value: '' },
    { id: 'label', label: 'Production label', value: 'labels in (production, prod)' },
    { id: 'env', label: 'Environment ~ prod', value: 'environment ~ "prod*"' },
    { id: 'custom', label: 'Custom clause…', value: null },
];

/** change = % for counts/durations, or percentage points when `unit` is 'pts'. */
function Tile({ label, value, change, unit = '%', lowerIsBetter = true }) {
    const worse = change != null && change !== 0 && (change > 0) === lowerIsBetter;
    return (
        <div className="p-3 rounded-md border border-slate-200 bg-white min-w-0">
            <div className="text-[11px] uppercase tracking-wide text-slate-500 truncate">{label}</div>
            <div className="text-xl font-bold text-slate-900">{value}</div>
            {change != null && (
                <div className={`text-xs ${change === 0 ? 'text-slate-600' : worse ? 'text-red-700' : 'text-emerald-700'}`}>
                    {change > 0 ? '▲' : change < 0 ? '▼' : '■'} {Math.abs(change)}{unit === 'pts' ? ' pts' : '%'}
                    {change !== 0 && <span> {worse ? 'worse' : 'better'}</span>}
                </div>
            )}
        </div>
    );
}

export default function DefectReportPanel() {
    const [projectKey, setProjectKey] = useState('');
    const [days, setDays] = useState(30);
    const [scopeMode, setScopeMode] = useState('all');
    const [customScope, setCustomScope] = useState('');
    const [useCustomJql, setUseCustomJql] = useState(false);
    const [customJql, setCustomJql] = useState('');
    const [busy, setBusy] = useState(false);
    const [stage, setStage] = useState('');
    const [error, setError] = useState('');
    const [report, setReport] = useState(null);
    const [gitReady, setGitReady] = useState(false);
    const [traceOrigin, setTraceOrigin] = useState(true);

    useEffect(() => {
        const check = () => loadSettings().then(s => setGitReady(gitConfigured(s.git))).catch(() => {});
        check();
        const onChange = (changes) => Object.keys(changes).some(k => k.startsWith('git')) && check();
        chrome.storage?.onChanged?.addListener(onChange);
        return () => chrome.storage?.onChanged?.removeListener(onChange);
    }, []);
    useEffect(() => { getActiveJiraContext().then(c => c.projectKey && setProjectKey(p => p || c.projectKey)); }, []);

    const scope = scopeMode === 'custom' ? customScope : SCOPE_PRESETS.find(s => s.id === scopeMode).value;

    const run = async () => {
        setBusy(true); setError(''); setReport(null);
        try {
            if (useCustomJql) {
                if (!customJql.trim()) throw new Error('Enter a JQL query.');
                setReport(await runDefectReport({ jql: customJql.trim(), title: 'Defect analysis', traceOrigin: gitReady && traceOrigin, onStage: setStage }));
            } else {
                if (scopeMode === 'custom' && !customScope.trim()) throw new Error('Enter a custom scope clause or pick a preset.');
                const queries = buildDefectJql({ projectKey: projectKey.trim(), days: Number(days), scope });
                const title = `Defect analysis: ${projectKey.trim() || 'all projects'}, last ${days} days`;
                setReport(await runDefectReport({ jql: queries.current, queries, title, traceOrigin: gitReady && traceOrigin, onStage: setStage }));
            }
        } catch (e) {
            setError(e.message);
        } finally {
            setBusy(false); setStage('');
        }
    };

    const m = report?.metrics;
    const p = report?.previous;
    const weeklySummary = m && `${m.weekly.length} weeks: ${m.weekly.reduce((s, w) => s + w.created, 0)} created, ${m.weekly.reduce((s, w) => s + w.resolved, 0)} resolved`;

    return (
        <div>
            <p className="text-sm text-slate-600 mb-3">Groups bugs into root-cause themes, tracks how quickly they're fixed and how many reach production, and compares with the previous period.</p>
            {!useCustomJql ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field id="dr-project" label="Project key">
                        <input id="dr-project" className={inputCls} value={projectKey} onChange={e => setProjectKey(e.target.value.toUpperCase())} placeholder="e.g. PAY" />
                    </Field>
                    <Field id="dr-days" label="Period">
                        <select id="dr-days" className={inputCls} value={days} onChange={e => setDays(e.target.value)}>
                            {[7, 14, 30, 60, 90].map(d => <option key={d} value={d}>Last {d} days</option>)}
                        </select>
                    </Field>
                    <Field id="dr-scope" label="Production scope" hint="Limits to production defects and turns on the leakage %.">
                        <select id="dr-scope" className={inputCls} value={scopeMode} onChange={e => setScopeMode(e.target.value)}>
                            {SCOPE_PRESETS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                        </select>
                        {scopeMode === 'custom' && (
                            <input aria-label="Custom scope JQL clause" className={`${inputCls} mt-2 font-mono`} value={customScope}
                                onChange={e => setCustomScope(e.target.value)} placeholder='labels = "customer-reported"' />
                        )}
                    </Field>
                </div>
            ) : (
                <Field id="dr-jql" label="JQL" hint="Custom JQL skips the previous-period comparison and leakage.">
                    <textarea id="dr-jql" rows={2} className={`${inputCls} font-mono`} value={customJql} onChange={e => setCustomJql(e.target.value)}
                        placeholder="issuetype = Bug AND fixVersion = 2.4 ORDER BY created DESC" />
                </Field>
            )}
            {gitReady ? (
                <label className="flex items-start gap-2 mt-3 text-xs text-slate-700">
                    <input type="checkbox" className="mt-0.5" checked={traceOrigin} onChange={e => setTraceOrigin(e.target.checked)} />
                    <span>Trace where bugs came from in git: likely regression vs existing bug (resolved bugs only, up to 25; adds about a minute).</span>
                </label>
            ) : (
                <p className="mt-3 text-xs text-slate-600 p-2 rounded-md bg-slate-50 border border-slate-200">
                    Want to know which bugs are regressions from recent changes and which were already there? Add a GitHub or GitLab API token in <strong>Settings → Git</strong>.
                </p>
            )}
            <div className="flex flex-wrap items-center gap-3 mt-3">
                <RunButton busy={busy} onClick={run}>Generate defect analysis</RunButton>
                <button className="text-xs text-sky-700 underline" onClick={() => setUseCustomJql(v => !v)}>
                    {useCustomJql ? 'Use simple form' : 'Use custom JQL'}
                </button>
            </div>
            <Stage text={stage} />
            <ErrorBox error={error} />

            {report && (
                <ReportOutput report={report}>
                    <div className="p-3 grid grid-cols-2 md:grid-cols-4 gap-2 bg-slate-50 border-b border-slate-200">
                        <Tile label="Defects created" value={m.total} change={delta(m.total, p?.total)} />
                        <Tile label="Open" value={<>{m.open}<span className="text-xs font-normal text-slate-600"> · {m.severeOpen} high sev</span></>} change={delta(m.open, p?.open)} />
                        <Tile label="Median resolve" value={m.mttrMedianDays == null ? 'n/a' : `${m.mttrMedianDays}d`} change={delta(m.mttrMedianDays, p?.mttrMedianDays, 1)} />
                        {report.leakage
                            ? <Tile label="Leakage" value={`${Math.round(report.leakage.rate * 100)}%`} unit="pts" change={deltaPoints(report.leakage.rate, report.leakage.previousRate)} />
                            : <Tile label="Reopen rate" value={`${Math.round(m.reopenRate * 100)}%`} unit="pts" change={deltaPoints(m.reopenRate, p?.reopenRate)} />}
                    </div>
                    <figure className="p-3 border-b border-slate-200">
                        <figcaption className="text-xs font-semibold text-slate-700 mb-1">Bugs created vs resolved per week</figcaption>
                        {m.weekly.length > 1 ? (
                            <div style={{ height: 200 }} role="img" aria-label={`Bar chart, ${weeklySummary}`}>
                                <ResponsiveContainer>
                                    <BarChart data={m.weekly} barGap={2} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                                        <CartesianGrid vertical={false} stroke="#e2e8f0" />
                                        <XAxis dataKey="week" tick={{ fontSize: 10, fill: '#475569' }} tickFormatter={w => w.slice(5)} />
                                        <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#475569' }} />
                                        <Tooltip cursor={{ fill: '#f1f5f9' }} labelFormatter={w => `Week of ${w}`} />
                                        <Legend wrapperStyle={{ fontSize: 11 }} />
                                        <Bar dataKey="created" name="Created" fill={CREATED_COLOR} radius={[4, 4, 0, 0]} maxBarSize={18} />
                                        <Bar dataKey="resolved" name="Resolved" fill={RESOLVED_COLOR} radius={[4, 4, 0, 0]} maxBarSize={18} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        ) : (
                            <p className="text-xs text-slate-500">Not enough weeks to chart ({weeklySummary}).</p>
                        )}
                    </figure>
                </ReportOutput>
            )}
        </div>
    );
}
