import React, { useEffect, useState } from 'react';
import { buildDefectJql, loadSettings, runDefectReport } from '../reports/service';
import ReportOutput from './ReportOutput';
import DefectSummary from './DefectSummary';
import { Button, Field, Section } from './ui';
import { Stage, ErrorBox, getActiveJiraContext } from './reportUi';
import { gitConfigured } from '../gitApi';

const SCOPE_PRESETS = [
    { id: 'all', label: 'All bugs', value: '' },
    { id: 'label', label: 'Production label', value: 'labels in (production, prod)' },
    { id: 'env', label: 'Production environment', value: 'environment ~ "prod*"' },
    { id: 'custom', label: 'Custom JQL clause…', value: null },
];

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
    const [fieldError, setFieldError] = useState({});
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
        const invalid = {
            ...(useCustomJql && !customJql.trim() ? { jql: 'Enter a JQL query.' } : {}),
            ...(!useCustomJql && scopeMode === 'custom' && !customScope.trim() ? { scope: 'Enter a JQL clause, or pick another scope.' } : {}),
        };
        setFieldError(invalid);
        if (Object.keys(invalid).length) return;
        setBusy(true); setError(''); setReport(null);
        try {
            if (useCustomJql) {
                setReport(await runDefectReport({ jql: customJql.trim(), title: 'Defect analysis', traceOrigin: gitReady && traceOrigin, onStage: setStage }));
            } else {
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

    return (
        <Section id="defect-heading" title="Defect analysis" note="Groups bugs by root cause and compares fix times and volume with the previous period.">
            <div className="space-y-4 max-w-prose">
                {useCustomJql ? (
                    <Field id="dr-jql" label="JQL" error={fieldError.jql} hint="Custom JQL skips the previous-period comparison and leakage.">
                        <textarea id="dr-jql" rows={3} spellCheck={false} className="input font-mono" value={customJql} onChange={e => setCustomJql(e.target.value)}
                            placeholder="issuetype = Bug AND fixVersion = 2.4 ORDER BY created DESC" />
                    </Field>
                ) : (
                    <>
                        <div className="grid grid-cols-2 gap-4">
                            <Field id="dr-project" label="Project key" hint="Empty covers all projects.">
                                <input id="dr-project" className="input" value={projectKey} onChange={e => setProjectKey(e.target.value.toUpperCase())} placeholder="PAY" />
                            </Field>
                            <Field id="dr-days" label="Period">
                                <select id="dr-days" className="input" value={days} onChange={e => setDays(e.target.value)}>
                                    {[7, 14, 30, 60, 90].map(d => <option key={d} value={d}>Last {d} days</option>)}
                                </select>
                            </Field>
                        </div>
                        <Field id="dr-scope" label="Which bugs" hint="A production scope also reports leakage: production bugs as a share of all bugs.">
                            <select id="dr-scope" className="input" value={scopeMode} onChange={e => setScopeMode(e.target.value)}>
                                {SCOPE_PRESETS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                            </select>
                        </Field>
                        {scopeMode === 'custom' && (
                            <Field id="dr-custom-scope" label="JQL clause" error={fieldError.scope}>
                                <input id="dr-custom-scope" spellCheck={false} className="input font-mono" value={customScope} onChange={e => setCustomScope(e.target.value)} placeholder='labels = "customer-reported"' />
                            </Field>
                        )}
                    </>
                )}
                {gitReady ? (
                    <label className="flex items-start gap-2">
                        <input type="checkbox" className="mt-1" checked={traceOrigin} onChange={e => setTraceOrigin(e.target.checked)} />
                        <span>Trace where bugs came from in git<span className="block text-xs text-muted">Separates regressions from older bugs. Covers up to 25 resolved bugs and adds about a minute.</span></span>
                    </label>
                ) : (
                    <p className="text-xs text-muted">To separate regressions from older bugs, connect GitHub or GitLab in Settings, Git tab.</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                    <Button variant="primary" busy={busy} onClick={run}>Analyze defects</Button>
                    <Button variant="ghost" className="min-h-10" onClick={() => { setUseCustomJql(v => !v); setFieldError({}); }}>{useCustomJql ? 'Use the simple form' : 'Use custom JQL'}</Button>
                </div>
                <Stage text={stage} />
                <ErrorBox error={error} />
            </div>
            {report && <ReportOutput report={report}><DefectSummary report={report} /></ReportOutput>}
        </Section>
    );
}
