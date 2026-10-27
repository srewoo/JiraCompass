import { useEffect, useRef, useState } from 'react';
import { costTracker } from '../llmService';
import { clearCostHistory, getCostHistory } from '../costHistory';

const EMPTY = { totalTokens: 0, totalCost: 0, callCount: 0 };

/** Session costs (in memory) plus the persisted monthly history, refreshed when a new AI call is tracked. */
export function useCosts() {
    const [totalCosts, setTotalCosts] = useState(EMPTY);
    const [sessionCosts, setSessionCosts] = useState([]);
    const [history, setHistory] = useState({});
    const seen = useRef(-1);

    useEffect(() => {
        const refresh = () => getCostHistory().then(setHistory).catch(() => {});
        const poll = () => {
            // costTracker is a plain module object, so poll it; only re-render when a call was added or cleared.
            if (costTracker.costs.length === seen.current) return;
            seen.current = costTracker.costs.length;
            setTotalCosts(costTracker.getTotalCosts());
            setSessionCosts([...costTracker.costs]);
            refresh();
        };
        poll();
        const id = setInterval(poll, 1000);
        return () => clearInterval(id);
    }, []);

    const clearSession = () => {
        costTracker.clear();
        seen.current = 0;
        setTotalCosts(EMPTY);
        setSessionCosts([]);
    };

    const clearHistory = async () => {
        await clearCostHistory();
        setHistory({});
    };

    return { totalCosts, sessionCosts, history, clearSession, clearHistory };
}
