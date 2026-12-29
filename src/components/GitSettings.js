import React, { useEffect, useState } from 'react';
import { getSettings } from '../settingsStore';
import { GIT_PROVIDERS, testGit } from '../gitApi';
import { log } from '../utils';
import { TestButton } from './TestButton';
import { Field } from './ui';
import { NumberField } from './settings/NumberField';

const KEYS = ['gitProvider', 'gitHost', 'gitToken', 'gitScope', 'gitWindowDays'];

const HELP = {
    GitHub: {
        host: 'https://github.com',
        hostHint: 'Leave empty for github.com, or enter your GitHub Enterprise address.',
        scope: 'org:acme repo:acme/api',
        scopeHint: 'An org includes all its repos. Separate several with spaces.',
        token: 'Fine-grained token with read access to Contents, Pull requests and Metadata, or a classic token with "repo".',
    },
    GitLab: {
        host: 'https://gitlab.com',
        hostHint: 'Leave empty for gitlab.com, or enter your self-hosted address.',
        scope: 'your-group',
        scopeHint: 'A top-level group includes all its subgroups and projects. Separate several with spaces.',
        token: 'Personal access token with the read_api scope.',
    },
};

/** Settings → Git. Loads its own values; saving goes through `persist` so the drawer shows the result. */
export function GitSettings({ persist }) {
    const [scopes, setScopes] = useState([]);
    const [v, setV] = useState({ gitProvider: '', gitHost: '', gitToken: '', gitScope: '', gitWindowDays: 30 });
    useEffect(() => {
        getSettings(KEYS).then(r => setV(prev => ({ ...prev, ...r }))).catch(e => log.error('Failed to read git settings:', e));
    }, []);

    const set = (key, value) => {
        setV(prev => ({ ...prev, [key]: value }));
        persist(key, value);
    };
    const test = async () => {
        const r = await testGit({ provider: v.gitProvider, host: v.gitHost, token: v.gitToken, scope: v.gitScope });
        if (r.scopes) setScopes(r.scopes);
        return r;
    };
    const help = HELP[v.gitProvider];

    return (
        <div className="space-y-4">
            <p className="max-w-prose text-muted">
                Lets the defect report tell regressions, caused by a recent change, from bugs already in older code. It only reads from git.
            </p>
            <Field id="gitProvider" label="Provider">
                <select id="gitProvider" className="input" value={v.gitProvider} onChange={e => set('gitProvider', e.target.value)}>
                    <option value="">Not connected</option>
                    {GIT_PROVIDERS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
            </Field>
            {help && (
                <>
                    <Field id="gitToken" label="API token" hint={`${help.token} Stored only on this device.`}>
                        <input id="gitToken" type="password" autoComplete="off" className="input" value={v.gitToken} onChange={e => set('gitToken', e.target.value.trim())} />
                    </Field>
                    <Field id="gitScope" label="Where to search (required)" hint={`${help.scopeHint}${v.gitScope?.trim() ? '' : ' Not sure? Add the token, then test the connection for suggestions.'}`}>
                        <input id="gitScope" list="git-scopes" className="input" placeholder={help.scope} value={v.gitScope} onChange={e => set('gitScope', e.target.value)} spellCheck={false} />
                    </Field>
                    <datalist id="git-scopes">{scopes.map(sc => <option key={sc} value={sc} />)}</datalist>
                    <Field id="gitHost" label="Host" hint={help.hostHint}>
                        <input id="gitHost" className="input" placeholder={help.host} value={v.gitHost} onChange={e => set('gitHost', e.target.value.trim())} spellCheck={false} />
                    </Field>
                    <NumberField id="gitWindowDays" label="Regression window (days)" hint="A bug counts as a regression when the code it broke changed within this many days."
                        min={1} max={365} integer value={Number(v.gitWindowDays) || 30} onSave={n => set('gitWindowDays', n)} />
                    <TestButton label="Test git connection" hint="The first test asks Chrome for permission to call your git host." run={test} resetKey={KEYS.map(k => v[k]).join('|')} />
                </>
            )}
        </div>
    );
}
