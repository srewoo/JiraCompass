import React, { useEffect, useState } from 'react';
import { Alert, Button } from './ui';

/**
 * Runs `run()` (resolving to { ok, message }) and shows the result under the button.
 * The result clears whenever `resetKey` changes, so an edit never leaves a stale "Connected".
 */
export const TestButton = ({ label = 'Test', hint, run, resetKey }) => {
    const [state, setState] = useState({ status: 'idle', message: '' });
    useEffect(() => setState({ status: 'idle', message: '' }), [resetKey]);

    const onClick = async () => {
        setState({ status: 'running', message: '' });
        const r = await run();
        setState({ status: r.ok ? 'ok' : 'fail', message: r.message });
    };

    const running = state.status === 'running';
    const finished = state.status === 'ok' || state.status === 'fail';
    return (
        <div className="space-y-2">
            <Button busy={running} onClick={onClick}>{running ? 'Testing…' : label}</Button>
            {hint && <p className="text-xs text-muted">{hint}</p>}
            {finished && <Alert tone={state.status === 'ok' ? 'ok' : 'danger'}><p className="whitespace-pre-line">{state.message}</p></Alert>}
        </div>
    );
};
