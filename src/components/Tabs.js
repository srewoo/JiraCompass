import React, { useRef } from 'react';

/**
 * WAI-ARIA tabs: arrows, Home and End move focus and selection.
 * The caller renders panels with id `${idPrefix}-panel-${id}` and aria-labelledby `${idPrefix}-tab-${id}`.
 */
export function Tabs({ idPrefix, label, tabs, active, onChange, className = '' }) {
    const refs = useRef({});

    const onKeyDown = (e) => {
        const i = tabs.findIndex(t => t.id === active);
        const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const { id } = tabs[(next + tabs.length) % tabs.length];
        onChange(id);
        refs.current[id]?.focus();
    };

    return (
        <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={`flex flex-wrap gap-x-2 ${className}`}>
            {tabs.map(t => (
                <button key={t.id} type="button" role="tab" ref={el => { refs.current[t.id] = el; }}
                    id={`${idPrefix}-tab-${t.id}`} aria-controls={`${idPrefix}-panel-${t.id}`}
                    aria-selected={active === t.id} tabIndex={active === t.id ? 0 : -1}
                    onClick={() => onChange(t.id)} className="tab">
                    {t.label}
                </button>
            ))}
        </div>
    );
}

export function TabPanel({ idPrefix, id, active, children, className = '' }) {
    return (
        <div role="tabpanel" id={`${idPrefix}-panel-${id}`} aria-labelledby={`${idPrefix}-tab-${id}`} hidden={active !== id} className={className}>
            {children}
        </div>
    );
}
