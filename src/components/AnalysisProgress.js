import React from 'react';

/** Inline progress plus placeholder rows shaped like the results list, so nothing jumps when they arrive. */
export const AnalysisProgress = ({ progress, details }) => (
    <section aria-label="Analysis progress">
        <div className="flex justify-between gap-4 mb-2">
            <p role="status">{details?.message || 'Fetching tickets from Jira…'}</p>
            <span className="tabular-nums text-muted">{Math.min(progress, 100)}%</span>
        </div>
        <div role="progressbar" aria-label="Analysis" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(progress, 100)}
            className="h-2 rounded-sm overflow-hidden bg-sunken">
            <div className="h-full bg-accent" style={{ width: `${Math.min(progress, 100)}%`, transition: 'width 300ms ease-out' }} />
        </div>
        <div className="panel mt-6" aria-hidden="true">
            {[0, 1, 2, 3].map(i => (
                <div key={i} className="p-3 border-b last:border-b-0 space-y-2">
                    <div className="skeleton h-4 w-24" />
                    <div className="skeleton h-4" />
                    <div className="skeleton h-4 w-2/3" />
                </div>
            ))}
        </div>
    </section>
);
