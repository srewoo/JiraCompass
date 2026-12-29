import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useBookmarks } from '../hooks/useBookmarks';
import { Button, Field, IconButton } from './ui';

const TYPE_LABEL = { NL: 'Description', Filter: 'JQL', Ticket: 'Ticket', Epic: 'Epic' };

/** Saved queries, collapsed by default. `current` is what "Save" would store, or null when the form is empty. */
export function SavedQueries({ current, onSelect }) {
    const { bookmarks, error, add, remove, restore } = useBookmarks();
    const [label, setLabel] = useState('');
    const [removed, setRemoved] = useState(null);

    const onSave = (e) => {
        e.preventDefault();
        if (!current) return;
        add({ ...current, label: label.trim() || current.value.slice(0, 32) });
        setLabel('');
        setRemoved(null);
    };

    return (
        <details>
            <summary className="inline-block py-2 font-semibold text-accent-ink">Saved queries ({bookmarks.length})</summary>
            <div className="panel p-3 mt-1 space-y-3">
                {bookmarks.length === 0 && <p className="text-muted">Nothing saved yet. Fill in the form above, then save it here to reuse it.</p>}
                <ul>
                    {bookmarks.map((bm, i) => (
                        <li key={`${bm.ts}-${i}`} className="flex items-center gap-2">
                            <button type="button" onClick={() => onSelect(bm)} title={bm.generatedJql || bm.value}
                                className="btn btn-ghost flex-1 min-w-0 text-left">
                                <span className="flex-1 truncate">{bm.label}</span>
                                <span className="text-xs font-normal text-muted">{TYPE_LABEL[bm.type] || bm.type}</span>
                            </button>
                            <IconButton label={`Delete saved query ${bm.label}`} icon={X} onClick={() => { remove(i); setRemoved({ i, bm }); }} />
                        </li>
                    ))}
                </ul>
                <div role="status">
                    {removed && (
                        <span className="flex items-center gap-2">
                            <span className="min-w-0 truncate">Deleted “{removed.bm.label}”.</span>
                            <Button variant="ghost" onClick={() => { restore(removed.i, removed.bm); setRemoved(null); }}>Undo</Button>
                        </span>
                    )}
                </div>
                <form onSubmit={onSave} className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                        <Field id="bookmark-label" label="Save the current query as">
                            <input id="bookmark-label" className="input" value={label} onChange={e => setLabel(e.target.value)} placeholder="Name (optional)" />
                        </Field>
                    </div>
                    <button type="submit" className="btn btn-secondary mb-1" disabled={!current}>Save</button>
                </form>
                {error && <p role="alert" className="text-danger">{error}</p>}
            </div>
        </details>
    );
}
