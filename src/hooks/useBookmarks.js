import { useEffect, useState } from 'react';
import { readSettings } from '../settingsStore';
import { storageRateLimiter } from '../utils';

/** Saved queries in chrome.storage.sync: [{ label, value, type: 'NL'|'Filter'|'Ticket'|'Epic', ts, generatedJql? }]. */
export function useBookmarks() {
    const [bookmarks, setBookmarks] = useState([]);
    const [error, setError] = useState('');

    useEffect(() => {
        readSettings(['queryBookmarks'], (r) => { if ('queryBookmarks' in r) setBookmarks(r.queryBookmarks || []); });
        // Importing settings writes storage directly.
        const onChange = (changes, area) => {
            if (area === 'sync' && changes.queryBookmarks) setBookmarks(changes.queryBookmarks.newValue || []);
        };
        chrome.storage.onChanged.addListener(onChange);
        return () => chrome.storage.onChanged.removeListener(onChange);
    }, []);

    const save = (next) => {
        setBookmarks(next);
        setError('');
        storageRateLimiter.safeWrite({ queryBookmarks: next }, { debounceKey: 'queryBookmarks' })
            .catch((e) => { console.error('Failed to save queries:', e); setError(`Could not save: ${e.message}`); });
    };

    return {
        bookmarks,
        error,
        add: (bookmark) => save([...bookmarks, { ...bookmark, ts: Date.now() }]),
        remove: (index) => save(bookmarks.filter((_, i) => i !== index)),
        restore: (index, bookmark) => save([...bookmarks.slice(0, index), bookmark, ...bookmarks.slice(index)]),
    };
}
