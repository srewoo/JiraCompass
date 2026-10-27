import React from 'react';
import { Loader, Zap } from 'lucide-react';
import { callLLM } from '../../llmService';
import { buildInsightsPrompt, parseRecommendations } from '../../analysis/insights.js';

// AI recommendations for the loaded tickets, with copy/export/share actions.
export const AiInsightsPanel = ({ tickets, priorityData, aiSuggestions, setAiSuggestions, isLoading, setIsLoading, setAnalysisError, llm, onCopySuggestions, onExportSuggestions, onShareSuggestions }) => {
    const handleGenerateInsights = async () => {
        setIsLoading(prev => ({ ...prev, insights: true }));
        setAnalysisError('');
        try {
            const llmResult = await callLLM(buildInsightsPrompt(tickets, priorityData), llm);
            const result = typeof llmResult === 'object' && llmResult.response !== undefined ? llmResult.response : llmResult;
            if (result) {
                const suggestions = parseRecommendations(result);
                setAiSuggestions(suggestions.length > 0 ? suggestions : ["No actionable insights could be generated from the current ticket data."]);
            } else {
                setAiSuggestions(["Error: Could not generate insights."]);
            }
        } catch (error) {
            setAnalysisError(`Error generating insights: ${error.message}`);
            setAiSuggestions(["Error: Could not generate insights."]);
        }
        setIsLoading(prev => ({ ...prev, insights: false }));
    };

    return (
    <div className="bg-gradient-to-r from-sky-50 to-blue-50 p-6 rounded-xl shadow-md border border-sky-200">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between mb-4 gap-4">
            <div className="flex items-center gap-3">
                <div className="w-3 h-3 bg-sky-500 rounded-full"></div>
                <h3 className="text-xl font-bold text-sky-800">AI-Powered Insights & Suggestions</h3>
                <div className="hidden lg:block text-sm text-sky-600 bg-sky-100 px-3 py-1 rounded-full">
                    {aiSuggestions.length} recommendation{aiSuggestions.length !== 1 ? 's' : ''} generated
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <div className="flex gap-2">
                    <button 
                        onClick={onCopySuggestions} 
                        className="bg-white hover:bg-slate-50 border border-slate-300 px-3 py-2 rounded-lg text-sm font-medium hover:shadow-sm transition-all flex items-center gap-2"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                        </svg>
                        Copy
                    </button>
                    <button 
                        onClick={onExportSuggestions} 
                        className="bg-white hover:bg-slate-50 border border-slate-300 px-3 py-2 rounded-lg text-sm font-medium hover:shadow-sm transition-all flex items-center gap-2"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        Export
                    </button>
                    <button 
                        onClick={onShareSuggestions} 
                        className="bg-white hover:bg-slate-50 border border-slate-300 px-3 py-2 rounded-lg text-sm font-medium hover:shadow-sm transition-all flex items-center gap-2"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.367 2.684 3 3 0 00-5.367-2.684z" />
                        </svg>
                        Share
                    </button>
                </div>

                <button 
                    onClick={handleGenerateInsights} 
                    disabled={isLoading.insights} 
                    className="bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white px-4 py-2 rounded-lg font-semibold transition-all flex items-center gap-2 text-sm disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
                >
                    {isLoading.insights ? <Loader size={16} className="animate-spin"/> : <Zap size={16} />}
                    ✨ Generate Insights
                </button>
            </div>
        </div>

        <div className="min-h-[200px]">
            {isLoading.insights ? (
                <div className="flex flex-col items-center justify-center h-48 space-y-4">
                    <Loader className="animate-spin text-sky-500" size={32}/>
                    <p className="text-sky-600 font-medium">Analyzing tickets and generating insights...</p>
                    <div className="w-64 bg-sky-200 rounded-full h-2">
                        <div className="bg-sky-500 h-2 rounded-full animate-pulse" style={{width: '60%'}}></div>
                    </div>
                </div>
            ) : aiSuggestions.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-48 space-y-4">
                    <div className="w-16 h-16 bg-sky-100 rounded-full flex items-center justify-center">
                        <Zap className="text-sky-500" size={24}/>
                    </div>
                    <div className="text-center">
                        <p className="text-sky-700 font-medium text-lg">Ready to Generate AI Insights</p>
                        <p className="text-sky-600 text-sm mt-1">Click "Generate Insights" to analyze your tickets and get actionable recommendations</p>
                    </div>
                </div>
            ) : (
                <div className="space-y-4">
                    {aiSuggestions.map((suggestion, i) => {
                        // Parse the grouped recommendation into its components
                        const lines = suggestion.split('\n').filter(line => line.trim().length > 0);
                        const mainRecommendation = lines[0];
                        const details = lines.slice(1);

                        return (
                            <div key={i} className="bg-white p-6 rounded-lg shadow-sm border border-sky-100 hover:shadow-md transition-shadow">
                                <div className="space-y-3">
                                    {/* Main recommendation */}
                                    <div className="flex items-start gap-3">
                                        <div className="w-8 h-8 bg-gradient-to-r from-sky-500 to-blue-600 text-white rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 mt-0.5">
                                            {i + 1}
                                        </div>
                                        <div className="flex-1">
                                            <p className="text-gray-800 leading-relaxed font-medium text-lg">
                                                {mainRecommendation.replace(/^\d+\.\s*/, '').replace(/^-+\s*/, '')}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Details */}
                                    {details.length > 0 && (
                                        <div className="ml-11 space-y-2">
                                            {details.map((detail, idx) => (
                                                <div key={idx} className="flex items-start gap-2">
                                                    <div className="text-gray-600 leading-relaxed">
                                                        {detail}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {aiSuggestions.length > 0 && (
                <div className="mt-6 p-4 bg-sky-100 rounded-lg border border-sky-200">
                    <div className="flex items-center gap-2 text-sky-700">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <span className="font-medium text-sm">Pro Tip:</span>
                    </div>
                    <p className="text-sky-600 text-sm mt-1">
                        These AI-generated insights are based on your ticket data patterns. Use them to identify trends, 
                        prioritize improvements, and make data-driven decisions for your team.
                    </p>
                </div>
            )}
        </div>
    </div>
    );
};
