import React, { cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle, Info, Loader } from 'lucide-react';

// The one button set, badge, bar, alert and empty state. Tokens and rules: DESIGN.md.

export function Button({ variant = 'secondary', busy = false, disabled, className = '', children, ...rest }) {
    return (
        <button type="button" disabled={busy || disabled} aria-busy={busy || undefined} className={`btn btn-${variant} ${className}`} {...rest}>
            {busy && <Loader size={16} className="animate-spin" aria-hidden="true" />}
            {children}
        </button>
    );
}

export function IconButton({ label, icon: Icon, className = '', ...rest }) {
    return (
        <button type="button" aria-label={label} title={label} className={`btn btn-ghost btn-icon ${className}`} {...rest}>
            <Icon size={16} aria-hidden="true" />
        </button>
    );
}

/** Two-step button for actions that delete or overwrite something. Disarms itself after 6 seconds. */
export function ConfirmButton({ children, confirmLabel, onConfirm, variant = 'secondary', disabled }) {
    const [armed, setArmed] = useState(false);
    const confirmRef = useRef(null);
    useEffect(() => {
        if (!armed) return undefined;
        confirmRef.current?.focus();
        const t = setTimeout(() => setArmed(false), 6000);
        return () => clearTimeout(t);
    }, [armed]);

    if (!armed) return <Button variant={variant} disabled={disabled} onClick={() => setArmed(true)}>{children}</Button>;
    return (
        <span className="inline-flex flex-wrap gap-2">
            <button ref={confirmRef} type="button" className="btn btn-danger" onClick={() => { setArmed(false); onConfirm(); }}>{confirmLabel}</button>
            <Button variant="ghost" onClick={() => setArmed(false)}>Cancel</Button>
        </span>
    );
}

/** Label, control, then hint or error. A single child control gets aria-describedby / aria-invalid. */
export function Field({ id, label, hint, error, children }) {
    const noteId = `${id}-note`;
    const describe = { 'aria-describedby': error || hint ? noteId : undefined, 'aria-invalid': error ? true : undefined };
    return (
        <div className="min-w-0">
            <label htmlFor={id} className="block text-sm font-semibold mb-1">{label}</label>
            {isValidElement(children) ? cloneElement(children, describe) : children}
            {(error || hint) && (
                <p id={noteId} className={`text-xs mt-1 max-w-prose ${error ? 'text-danger' : 'text-muted'}`}>
                    {error ? <><AlertCircle size={12} className="inline align-middle mr-1" aria-hidden="true" />{error}</> : hint}
                </p>
            )}
        </div>
    );
}

/** One-of-few choice, as real radios. `options`: [{ value, label }]. */
export function Segmented({ name, label, value, onChange, options }) {
    return (
        <fieldset className="min-w-0">
            <legend className="sr-only">{label}</legend>
            <div className="segmented">
                {options.map(o => (
                    <label key={o.value}>
                        <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
                        {o.label}
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

const TONES = {
    danger: { cls: 'bg-danger-soft text-danger', icon: AlertCircle },
    warn: { cls: 'bg-warn-soft text-warn', icon: AlertTriangle },
    ok: { cls: 'bg-ok-soft text-ok', icon: CheckCircle },
    info: { cls: 'bg-sunken text-ink', icon: Info },
};

export function Alert({ tone = 'info', title, children, actions, role }) {
    const { cls, icon: Icon } = TONES[tone];
    return (
        <div role={role ?? (tone === 'danger' ? 'alert' : 'status')} className={`flex gap-2 p-3 rounded text-sm ${cls}`}>
            <Icon size={16} className="shrink-0 mt-1" aria-hidden="true" />
            <div className="min-w-0 break-words max-w-prose">
                {title && <p className="font-semibold">{title}</p>}
                {children}
                {actions && <div className="flex flex-wrap gap-2 mt-2">{actions}</div>}
            </div>
        </div>
    );
}

export function Section({ id, title, note, actions, children }) {
    return (
        <section aria-labelledby={id} className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 mb-4">
                <div className="min-w-0">
                    <h2 id={id} className="text-lg font-semibold tracking-tight">{title}</h2>
                    {note && <p className="text-sm text-muted max-w-prose">{note}</p>}
                </div>
                {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
            </div>
            {children}
        </section>
    );
}

export function EmptyState({ title, children, actions }) {
    return (
        <div className="py-4 max-w-prose">
            <p className="font-semibold">{title}</p>
            {children && <p className="text-muted">{children}</p>}
            {actions && <div className="flex flex-wrap gap-2 mt-3">{actions}</div>}
        </div>
    );
}

/** Track plus one or more segments. The numbers beside it carry the meaning, so it is hidden from screen readers. */
export function Bar({ segments, className = '' }) {
    return (
        <div aria-hidden="true" className={`flex h-2 rounded-sm overflow-hidden bg-sunken ${className}`}>
            {segments.map((s, i) => <div key={i} className={s.tone || 'bg-bar'} style={{ width: `${Math.min(100, Math.max(0, s.pct))}%` }} />)}
        </div>
    );
}

/** Labelled bars. rows: [{ key, label, value, pct, tone, note }]. */
export function BarList({ rows, limit = 8 }) {
    const [all, setAll] = useState(false);
    const shown = all ? rows : rows.slice(0, limit);
    return (
        <>
            <ul className="space-y-3">
                {shown.map(r => (
                    <li key={r.key}>
                        <div className="flex justify-between gap-3 mb-1">
                            <span className="min-w-0 break-words">{r.label}{r.note && <span className="text-xs text-muted"> {r.note}</span>}</span>
                            <span className="shrink-0 tabular-nums text-right">{r.value}</span>
                        </div>
                        <Bar segments={r.segments || [{ pct: r.pct, tone: r.tone }]} />
                    </li>
                ))}
            </ul>
            {rows.length > limit && (
                <Button variant="ghost" className="mt-2" onClick={() => setAll(v => !v)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</Button>
            )}
        </>
    );
}

const PRIORITY_TONE = { highest: 'bg-danger-soft text-danger', critical: 'bg-danger-soft text-danger', blocker: 'bg-danger-soft text-danger', high: 'bg-warn-soft text-warn' };

/** Always shows the priority name; colour only adds urgency for the top two levels. */
export const PriorityBadge = ({ priority }) => (
    <span className={`badge ${PRIORITY_TONE[(priority || '').toLowerCase()] || ''}`}>{priority || 'No priority'}</span>
);
