import React from 'react';
import { RcaTable } from './visual/RcaTable';
import { PriorityChart } from './visual/PriorityChart';
import { CoverageWidgets } from './visual/CoverageWidgets';
import { CustomerImpactWidget } from './visual/CustomerImpactWidget';
import { StatusPriorityMatrix } from './visual/StatusPriorityMatrix';
import { AssigneeWorkload } from './visual/AssigneeWorkload';
import { TimeMetrics } from './visual/TimeMetrics';
import { ProjectBugDistribution } from './visual/ProjectBugDistribution';
import { TeamDashboard } from './visual/TeamDashboard';
import { AiInsightsPanel } from './visual/AiInsightsPanel';

// Visual Reports tab: charts and widgets over the analysed tickets, plus AI recommendations.
// Data-quality and customer widgets are hidden for epics.
export const VisualReports = ({ tickets, priorityData, aiSuggestions, setAiSuggestions, isLoading, setIsLoading, apiKey, llmProvider, llmModel, openAIApiKey, claudeApiKey, setAnalysisError, onCopySuggestions, onExportSuggestions, onShareSuggestions, isEpicMode }) => (
    <div className="space-y-6">
        <RcaTable tickets={tickets} />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <PriorityChart priorityData={priorityData} />
        </div>

        {!isEpicMode && <CoverageWidgets tickets={tickets} />}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {!isEpicMode && <CustomerImpactWidget tickets={tickets} />}
            <StatusPriorityMatrix tickets={tickets} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <AssigneeWorkload tickets={tickets} />
            <TimeMetrics tickets={tickets} />
        </div>

        <div className="grid grid-cols-1 gap-6">
            <ProjectBugDistribution tickets={tickets} />
        </div>

        <TeamDashboard tickets={tickets} />

        <AiInsightsPanel
            tickets={tickets}
            priorityData={priorityData}
            aiSuggestions={aiSuggestions}
            setAiSuggestions={setAiSuggestions}
            isLoading={isLoading}
            setIsLoading={setIsLoading}
            setAnalysisError={setAnalysisError}
            llm={{ provider: llmProvider, model: llmModel, apiKey, openAIApiKey, claudeApiKey }}
            onCopySuggestions={onCopySuggestions}
            onExportSuggestions={onExportSuggestions}
            onShareSuggestions={onShareSuggestions}
        />
    </div>
);
