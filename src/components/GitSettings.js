import React, { useEffect, useState } from 'react';
import { getSettings } from '../settingsStore';
import { storageRateLimiter } from '../utils';
import { GIT_PROVIDERS, testGit } from '../gitApi';
import { TestButton } from './TestButton';

const KEYS = ['gitProvider', 'gitHost', 'gitToken', 'gitScope', 'gitWindowDays'];
const field = 'w-full p-2 rounded-md bg-slate-100 border border-slate-300';

const HELP = {
    GitHub: {
        host: 'https://github.com (or your GitHub Enterprise URL)',
        scope: 'org:acme (space-separate several), or repo:acme/api',
        token: 'Fine-grained token with read access to Contents, Pull requests and Metadata on those repos (or a classic token with "repo").',
    },
    GitLab: {
        host: 'https://gitlab.com (or your self-hosted GitLab URL)',
        scope: 'Top-level group(s), e.g. mindtickle  (space-separated)',
        token: 'Personal access token with the read_api scope.',
    },
};

/** Settings → Git. Owns its own storage so SettingsPanel doesn't need more props. */
export function GitSettings() {
    const [scopes, setScopes] = useState([]);
    const [v, setV] = useState({ gitProvider: '', gitHost: '', gitToken: '', gitScope: '', gitWindowDays: 30 });
    useEffect(() => { getSettings(KEYS).then(r => setV(prev => ({ ...prev, ...r }))).catch(() => {}); }, []);

    const set = (key, value) => {
        setV(prev => ({ ...prev, [key]: value }));
        storageRateLimiter.safeWrite({ [key]: value }, { debounceKey: key }).catch(e => console.error('Failed to save git setting:', e));
    };
    const help = HELP[v.gitProvider];
    const cfg = { provider: v.gitProvider, host: v.gitHost, token: v.gitToken, scope: v.gitScope };

    return (
        <div className="space-y-4">
            <div className="space-y-2">
                <h3 className="font-medium text-slate-500 text-sm">Git connection</h3>
                <p className="text-xs text-slate-500">
                    Lets the defect report tell <strong>regressions</strong> (bugs caused by a recent change) from <strong>existing bugs</strong> in older code.
                    It finds each resolved bug's fix PR/MR by its Jira key and blames the lines that fix changed. It only reads; it never writes to git.
                </p>
                <label htmlFor="gitProvider" className="block text-xs text-slate-500">Provider</label>
                <select id="gitProvider" className={field} value={v.gitProvider} onChange={e => set('gitProvider', e.target.value)}>
                    <option value="">Not connected</option>
                    {GIT_PROVIDERS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
            </div>

            {help && (
                <div className="space-y-2">
                    <label htmlFor="gitHost" className="block text-xs text-slate-500">Host</label>
                    <input id="gitHost" className={field} placeholder={help.host} value={v.gitHost} onChange={e => set('gitHost', e.target.value.trim())} spellCheck={false} />
                    <label htmlFor="gitScope" className="block text-xs text-slate-500">Search scope (required)</label>
                    <input id="gitScope" list="git-scopes" className={field} placeholder={help.scope} value={v.gitScope} onChange={e => set('gitScope', e.target.value)} spellCheck={false} />
                    <datalist id="git-scopes">{scopes.map(sc => <option key={sc} value={sc} />)}</datalist>
                    <p className="text-xs text-slate-500">{v.gitProvider === 'GitLab'
                        ? 'A group includes all its subgroups and projects, so you rarely need more than your top-level group. Separate several with spaces.'
                        : 'An org includes all its repos. Separate several with spaces.'}
                        {!v.gitScope?.trim() && <> Not sure? Paste the token and click <em>Test git connection</em> for suggestions.</>}</p>
                    <label htmlFor="gitToken" className="block text-xs text-slate-500">API token</label>
                    <input id="gitToken" type="password" className={field} placeholder={`${v.gitProvider} token`} value={v.gitToken} onChange={e => set('gitToken', e.target.value.trim())} />
                    <p className="text-xs text-slate-500">{help.token} Stored only on this device, not synced.</p>
                    <label htmlFor="gitWindowDays" className="block text-xs text-slate-500">Count a bug as a regression when the code it broke changed within (days)</label>
                    <input id="gitWindowDays" type="number" min={1} max={365} className={field} value={v.gitWindowDays}
                        onChange={e => set('gitWindowDays', Math.min(365, Math.max(1, Number(e.target.value) || 30)))} />
                </div>
            )}
            {help && (
                <div className="space-y-1">
                    <TestButton label="Test git connection" run={async () => { const r = await testGit(cfg); if (r.scopes) setScopes(r.scopes); return r; }} resetKey={KEYS.map(k => v[k]).join('|')} />
                    <p className="text-xs text-slate-500">The first test asks Chrome for permission to call your git host.</p>
                </div>
            )}
        </div>
    );
}
