import React, { useEffect, useState } from 'react';
import { Loader, AlertCircle } from 'lucide-react';
import { loadSettings, missingSetup } from '../reports/service';

export const inputCls = 'w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400';

export function Field({ id, label, hint, children }) {
    return (
        <div className="min-w-0">
            <label htmlFor={id} className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
            {children}
            {hint && <p className="text-[11px] text-slate-500 mt-1">{hint}</p>}
        </div>
    );
}

export function RunButton({ busy, disabled, onClick, children }) {
    return (
        <button onClick={onClick} disabled={busy || disabled}
            aria-busy={busy || undefined}
            className="inline-flex items-center gap-2 bg-sky-600 text-white px-4 py-2 rounded-md text-sm font-semibold hover:bg-sky-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-sky-500 disabled:bg-slate-400 disabled:cursor-not-allowed">
            {busy && <Loader size={16} className="animate-spin" />}
            {children}
        </button>
    );
}

export function Stage({ text }) {
    return text ? <p className="text-xs text-slate-600 mt-2" aria-live="polite">{text}</p> : null;
}

export function ErrorBox({ error }) {
    if (!error) return null;
    return (
        <div role="alert" className="mt-3 flex gap-2 p-3 rounded-md border border-red-200 bg-red-50 text-sm text-red-800">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
        </div>
    );
}

const ISSUE_KEY = /\b([A-Z][A-Z0-9]+-\d+)\b/;

/** Reads the active Jira tab URL to prefill project/issue. Host permission on atlassian.net exposes tab.url. */
export function getActiveJiraContext() {
    return new Promise((resolve) => {
        if (!chrome?.tabs?.query) return resolve({});
        chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
            const url = tabs?.[0]?.url || '';
            if (chrome.runtime.lastError || !url.includes('atlassian.net')) return resolve({});
            const u = new URL(url);
            const issueKey = (u.searchParams.get('selectedIssue') || u.pathname.match(ISSUE_KEY)?.[1] || '').toUpperCase() || null;
            const projectKey = issueKey?.split('-')[0] || u.pathname.match(/\/projects\/([A-Z][A-Z0-9]+)/i)?.[1]?.toUpperCase() || null;
            resolve({ issueKey, projectKey });
        });
    });
}

/** Tells the user what to configure before they hit Generate and get an auth error. */
export function SetupNotice() {
    const [missing, setMissing] = useState([]);
    useEffect(() => {
        const check = () => loadSettings().then(s => setMissing(missingSetup(s))).catch(() => {});
        check();
        const onChange = (_, area) => (area === 'sync' || area === 'local') && check();
        chrome.storage?.onChanged?.addListener(onChange);
        return () => chrome.storage?.onChanged?.removeListener(onChange);
    }, []);
    if (!missing.length) return null;
    return (
        <div role="status" className="mb-3 p-3 rounded-md border border-amber-300 bg-amber-50 text-sm text-amber-900">
            <strong>Setup needed:</strong> add your {missing.join(' and ')} in Settings (gear icon, top right) to generate reports.
        </div>
    );
}
