import React, { useEffect, useRef, useState } from 'react';
import { FileText, Bug, CalendarCheck, SlidersHorizontal, ChevronDown } from 'lucide-react';
import DefectReportPanel from './DefectReportPanel';
import DeliveryReportPanel from './DeliveryReportPanel';
import BugReportPanel from './BugReportPanel';
import { loadSettings, saveSetting } from '../reports/service';
import { inputCls, SetupNotice } from './reportUi';
import { GATE_THRESHOLDS } from '../reports/metrics.js';

const TABS = [
    { id: 'bug', label: 'Bug', title: 'Bug report', icon: Bug },
    { id: 'delivery', label: 'Sprint/Release', title: 'Sprint or release summary', icon: CalendarCheck },
    { id: 'defect', label: 'Defects', title: 'Production defect analysis', icon: FileText },
    { id: 'customize', label: 'Customize', title: 'Team instructions for the AI', icon: SlidersHorizontal },
];

const INSTRUCTION_FIELDS = [
    { key: 'bug', label: 'Bug reports', placeholder: 'e.g. Always include browser + build number. Use label "qa-found".' },
    { key: 'sprint', label: 'Sprint summaries', placeholder: 'e.g. Audience is the CPO; call out customer-facing changes first.' },
    { key: 'release', label: 'Release summaries', placeholder: 'e.g. Flag anything touching payments as a release risk.' },
    { key: 'defect', label: 'Defect analysis', placeholder: 'e.g. Map themes to our test layers: unit, contract, e2e.' },
];

const OPEN_KEY = 'jiraCompass.reportsOpen';

function readOpen() {
    try { return localStorage.getItem(OPEN_KEY) !== 'false'; } catch { return true; }
}

function CustomizePanel() {
    const [values, setValues] = useState({});
    const [threshold, setThreshold] = useState('critical');
    const [status, setStatus] = useState('');
    const [saving, setSaving] = useState(false);
    const timer = useRef(null);

    useEffect(() => {
        loadSettings().then(s => { setValues(s.instructions); setThreshold(s.gateThreshold); }).catch(e => setStatus(e.message));
        return () => clearTimeout(timer.current);
    }, []);

    const save = async () => {
        setSaving(true);
        try {
            await saveSetting('reportInstructions', values);
            await saveSetting('releaseGateThreshold', threshold);
            setStatus('Saved.');
        } catch (e) {
            setStatus(`Save failed: ${e.message}`);
        } finally {
            setSaving(false);
        }
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setStatus(''), 2500);
    };

    return (
        <div className="space-y-3">
            <div>
                <label htmlFor="gate-threshold" className="block text-xs font-semibold text-slate-700 mb-1">Release gate: NO-GO when an open bug is</label>
                <select id="gate-threshold" className={inputCls} value={threshold} onChange={e => setThreshold(e.target.value)}>
                    {Object.entries(GATE_THRESHOLDS).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
                </select>
            </div>
            <p className="text-sm text-slate-600">Instructions below are added to every AI prompt for that report. Metrics are always computed from Jira and are not affected.</p>
            {INSTRUCTION_FIELDS.map(f => (
                <div key={f.key}>
                    <label htmlFor={`ins-${f.key}`} className="block text-xs font-semibold text-slate-700 mb-1">{f.label}</label>
                    <textarea id={`ins-${f.key}`} rows={2} maxLength={1000} className={inputCls} placeholder={f.placeholder}
                        value={values[f.key] || ''} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} />
                </div>
            ))}
            <div className="flex items-center gap-3">
                <button onClick={save} disabled={saving} className="bg-sky-600 text-white px-4 py-2 rounded-md text-sm font-semibold hover:bg-sky-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50">Save settings</button>
                <span className="text-xs text-slate-600" aria-live="polite">{status}</span>
            </div>
        </div>
    );
}

export default function ReportsHub() {
    const [open, setOpen] = useState(readOpen);
    const [tab, setTab] = useState('bug');
    const tabRefs = useRef({});

    const toggle = () => setOpen(o => {
        try { localStorage.setItem(OPEN_KEY, String(!o)); } catch { /* per-viewer convenience only */ }
        return !o;
    });

    // WAI-ARIA tabs: arrows/Home/End move focus and selection.
    const onTabKey = (e) => {
        const i = TABS.findIndex(t => t.id === tab);
        const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const id = TABS[(next + TABS.length) % TABS.length].id;
        setTab(id);
        tabRefs.current[id]?.focus();
    };

    return (
        <section className="mb-6 bg-white border border-slate-200 rounded-xl shadow-sm" aria-labelledby="reports-heading">
            <h2 className="m-0">
                <button onClick={toggle} aria-expanded={open} aria-controls="reports-body"
                    className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
                    <span className="min-w-0">
                        <span id="reports-heading" className="text-base font-bold text-slate-900">Reports</span>
                        <span className="block text-xs font-normal text-slate-500">Bug reports · sprint &amp; release summaries · production defect analysis</span>
                    </span>
                    <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
            </h2>
            <div id="reports-body" className="px-4 pb-4" hidden={!open}>
                <SetupNotice />
                <div role="tablist" aria-label="Reports" onKeyDown={onTabKey}
                    className="flex flex-nowrap overflow-x-auto overflow-y-hidden whitespace-nowrap gap-1 border-b border-slate-200 mb-4">
                    {TABS.map(t => {
                        const Icon = t.icon;
                        const active = tab === t.id;
                        return (
                            <button key={t.id} ref={el => { tabRefs.current[t.id] = el; }}
                                role="tab" aria-selected={active} aria-controls={`panel-${t.id}`} id={`tab-${t.id}`}
                                tabIndex={active ? 0 : -1} title={t.title} onClick={() => setTab(t.id)}
                                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold border-b-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400 ${active ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
                                <Icon size={15} aria-hidden="true" /> {t.label}
                            </button>
                        );
                    })}
                </div>
                {/* Panels stay mounted so switching tabs keeps drafts and results. */}
                {TABS.map(t => (
                    <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={tab !== t.id}>
                        {t.id === 'bug' && <BugReportPanel />}
                        {t.id === 'delivery' && <DeliveryReportPanel />}
                        {t.id === 'defect' && <DefectReportPanel />}
                        {t.id === 'customize' && <CustomizePanel />}
                    </div>
                ))}
            </div>
        </section>
    );
}
