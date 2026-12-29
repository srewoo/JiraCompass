import React, { useState } from 'react';
import { emailProblem, jiraUrlProblem, testJira } from '../../settingsChecks';
import { Field } from '../ui';
import { TestButton } from '../TestButton';

const TOKEN_PAGE = 'https://id.atlassian.com/manage-profile/security/api-tokens';

export function JiraTab({ settings, update }) {
    const { jiraUrl, jiraEmail, jiraToken } = settings;
    // Checked on leaving the field, so nobody is told off while still typing.
    const [left, setLeft] = useState({});
    const urlError = left.url && jiraUrl ? jiraUrlProblem(jiraUrl) : '';
    const emailError = left.email && jiraEmail ? emailProblem(jiraEmail) : '';
    return (
        <div className="space-y-4">
            <Field id="jiraUrl" label="Jira site address" error={urlError}>
                <input id="jiraUrl" type="url" className="input" placeholder="https://your-company.atlassian.net" spellCheck={false} value={jiraUrl}
                    onChange={e => update('jiraUrl', e.target.value)} onFocus={() => setLeft(l => ({ ...l, url: false }))} onBlur={() => setLeft(l => ({ ...l, url: true }))} />
            </Field>
            <Field id="jiraEmail" label="Email" error={emailError} hint="The address you sign in to Jira with.">
                <input id="jiraEmail" type="email" className="input" placeholder="you@company.com" value={jiraEmail}
                    onChange={e => update('jiraEmail', e.target.value)} onFocus={() => setLeft(l => ({ ...l, email: false }))} onBlur={() => setLeft(l => ({ ...l, email: true }))} />
            </Field>
            <Field id="jiraToken" label="API token" hint={<>Stored only on this device. <a className="link" href={TOKEN_PAGE} target="_blank" rel="noreferrer">Create a token in your Atlassian account</a>.</>}>
                <input id="jiraToken" type="password" autoComplete="off" className="input" value={jiraToken} onChange={e => update('jiraToken', e.target.value)} />
            </Field>
            <TestButton label="Test Jira connection" run={() => testJira({ jiraUrl, email: jiraEmail, token: jiraToken })} resetKey={`${jiraUrl}|${jiraEmail}|${jiraToken}`} />
        </div>
    );
}
