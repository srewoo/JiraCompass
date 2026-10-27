import React, { useEffect, useState } from 'react';
import { CheckCircle, Loader, PlayCircle, XCircle } from 'lucide-react';

/**
 * Runs `run()` (resolving to { ok, message }) and shows the result under the button.
 * The result clears whenever `resetKey` changes, so an edit never leaves a stale "Connected".
 */
export const TestButton = ({ label = 'Test', run, resetKey }) => {
    const [state, setState] = useState({ status: 'idle', message: '' });
    useEffect(() => setState({ status: 'idle', message: '' }), [resetKey]);

    const onClick = async () => {
        setState({ status: 'running', message: '' });
        const r = await run();
        setState({ status: r.ok ? 'ok' : 'fail', message: r.message });
    };

    const running = state.status === 'running';
    return (
        <div className="space-y-2">
            <button
                type="button"
                onClick={onClick}
                disabled={running}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-md text-sm font-semibold border border-blue-300 text-blue-700 bg-white hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-60 disabled:cursor-wait"
            >
                {running ? <Loader size={16} className="animate-spin" /> : <PlayCircle size={16} />}
                {running ? 'Testing…' : label}
            </button>
            <div role="status" aria-live="polite">
                {(state.status === 'ok' || state.status === 'fail') && (
                    <div className={`flex items-start gap-2 p-2 rounded-md text-xs border ${state.status === 'ok' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
                        {state.status === 'ok' ? <CheckCircle size={14} className="mt-0.5 flex-shrink-0" /> : <XCircle size={14} className="mt-0.5 flex-shrink-0" />}
                        <span className="whitespace-pre-line break-words">{state.message}</span>
                    </div>
                )}
            </div>
        </div>
    );
};
