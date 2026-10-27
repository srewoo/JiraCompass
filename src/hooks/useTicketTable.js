import { useEffect, useMemo, useRef, useState } from 'react';
import { log, validateTicketsArray } from '../utils.js';

// Column header -> row field, where they differ.
const SORT_FIELD = { ticket: 'id' };

const PRIORITY_COLORS = { Highest: '#ef4444', High: '#f59e42', Medium: '#facc15', Low: '#22c55e' };

/** Pure: tickets sorted by `key` in `direction`, without mutating the input. */
export function sortTickets(tickets, { key, direction }) {
    const field = SORT_FIELD[key] || key;
    const sign = direction === 'ascending' ? 1 : -1;
    return [...tickets].sort((a, b) => (a[field] < b[field] ? -sign : a[field] > b[field] ? sign : 0));
}

/** Pure: [{ name, value, color }] counts per priority for the pie chart. */
export function priorityCounts(tickets) {
    const counts = tickets.reduce((acc, t) => {
        if (t.priority) acc[t.priority] = (acc[t.priority] || 0) + 1;
        return acc;
    }, {});
    return Object.entries(counts).map(([name, value]) => ({ name, value, color: PRIORITY_COLORS[name] || '#38bdf8' }));
}

/** Analysed tickets, their sort order, and row selection for the results table. */
export function useTicketTable() {
    const [tickets, setTickets] = useState([]);
    const [sortConfig, setSortConfig] = useState({ key: 'created', direction: 'descending' });
    const [selectedTicketIds, setSelectedTicketIds] = useState([]);

    // Validates and debounces updates so two analyses finishing together don't interleave.
    const pending = useRef(null);
    const safeSetTickets = (newTickets) => {
        if (pending.current) clearTimeout(pending.current);
        const validated = validateTicketsArray(newTickets);
        log.debug('safeSetTickets called with:', { originalCount: newTickets?.length || 0, validatedCount: validated?.length || 0 });
        pending.current = setTimeout(() => {
            setTickets(validated);
            pending.current = null;
        }, 10);
    };
    useEffect(() => () => pending.current && clearTimeout(pending.current), []);

    const sortedTickets = useMemo(() => sortTickets(tickets, sortConfig), [tickets, sortConfig]);
    const priorityData = useMemo(() => priorityCounts(tickets), [tickets]);

    const requestSort = (key) => {
        const direction = sortConfig.key === key && sortConfig.direction === 'ascending' ? 'descending' : 'ascending';
        setSortConfig({ key, direction });
    };
    const getClassNamesFor = (name) => (sortConfig.key === name ? sortConfig.direction : undefined);

    return {
        tickets, setTickets, safeSetTickets, sortedTickets, priorityData,
        requestSort, getClassNamesFor, selectedTicketIds, setSelectedTicketIds,
    };
}
