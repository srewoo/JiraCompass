import React, { useEffect, useState } from 'react';
import { loadSettings, missingSetup } from '../reports/service';
import { log } from '../utils';
import { Alert, Button } from './ui';

export const Stage = ({ text }) => <p role="status" className="text-muted">{text}</p>;

export const ErrorBox = ({ error }) => (error ? <Alert tone="danger"><p>{error}</p></Alert> : null);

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

/** Says what is missing, with the button that fixes it, before a request fails with an auth error. */
export function SetupNotice({ onOpenSettings }) {
    const [missing, setMissing] = useState([]);
    useEffect(() => {
        const check = () => loadSettings().then(s => setMissing(missingSetup(s))).catch(e => log.error('Setup check failed:', e));
        check();
        const onChange = (_, area) => (area === 'sync' || area === 'local') && check();
        chrome.storage?.onChanged?.addListener(onChange);
        return () => chrome.storage?.onChanged?.removeListener(onChange);
    }, []);
    if (!missing.length) return null;
    return (
        <Alert tone="warn" title="Finish setup to load tickets" actions={<Button onClick={onOpenSettings}>Open settings</Button>}>
            <p>Add your {missing.join(' and ')}.</p>
        </Alert>
    );
}
