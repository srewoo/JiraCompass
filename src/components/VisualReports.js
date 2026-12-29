import React from 'react';
import { AiInsightsPanel } from './visual/AiInsightsPanel';
import { Breakdowns } from './visual/Breakdowns';
import { Overview } from './visual/Overview';

/** Everything below the form once tickets are loaded: overview, the tickets themselves, then detail. */
export const VisualReports = ({ tickets, isEpicMode, ticketList, ...insights }) => (
    <div className="space-y-12">
        <Overview tickets={tickets} />
        {ticketList}
        <AiInsightsPanel tickets={tickets} {...insights} />
        <Breakdowns tickets={tickets} isEpicMode={isEpicMode} />
    </div>
);
