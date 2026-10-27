import React, { useState } from 'react';
import { costTracker } from '../llmService';
import { monthKey } from '../costHistory';

export const CostAnalysis = ({ totalCosts, sessionCosts, history = {}, onClearCosts, onClearHistory }) => {
    const [showDetails, setShowDetails] = useState(false);
    
    const months = Object.keys(history).sort().reverse();
    if (totalCosts.callCount === 0 && months.length === 0) return null;
    const thisMonth = history[monthKey()];
    
    const costsByProvider = costTracker.getCostsByProvider();
    
    return (
        <div className="bg-gradient-to-r from-green-50 to-blue-50 p-4 rounded-xl shadow-md border border-green-200">
            <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                    <div className="w-3 h-3 bg-green-500 rounded-full"></div>
                    <h3 className="font-semibold text-green-800">AI Analysis Cost Summary</h3>
                </div>
                <button
                    onClick={() => setShowDetails(!showDetails)}
                    className="text-sm text-blue-600 hover:text-blue-800 font-medium"
                >
                    {showDetails ? 'Hide Details' : 'Show Details'}
                </button>
            </div>
            
            {/* Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div className="bg-white p-3 rounded-lg shadow-sm border border-green-100">
                    <div className="text-2xl font-bold text-green-600">
                        ${totalCosts.totalCost.toFixed(4)}
                    </div>
                    <div className="text-sm text-gray-600">This Session</div>
                    {thisMonth && (
                        <div className="text-xs text-gray-500 mt-1">${thisMonth.totalCost.toFixed(4)} this month · {thisMonth.callCount} calls</div>
                    )}
                </div>
                
                <div className="bg-white p-3 rounded-lg shadow-sm border border-blue-100">
                    <div className="text-2xl font-bold text-blue-600">
                        {totalCosts.totalTokens.toLocaleString()}
                    </div>
                    <div className="text-sm text-gray-600">Total Tokens</div>
                </div>
                
                <div className="bg-white p-3 rounded-lg shadow-sm border border-purple-100">
                    <div className="text-2xl font-bold text-purple-600">
                        {totalCosts.callCount}
                    </div>
                    <div className="text-sm text-gray-600">API Calls</div>
                </div>
            </div>
            
            {/* Provider Breakdown */}
            {Object.keys(costsByProvider).length > 0 && (
                <div className="mb-4">
                    <h4 className="font-medium text-gray-700 mb-2">Cost by Provider</h4>
                    <div className="space-y-2">
                        {Object.entries(costsByProvider).map(([provider, costs]) => (
                            <div key={provider} className="flex justify-between items-center bg-white p-2 rounded border border-gray-100">
                                <span className="font-medium text-gray-700">{provider}</span>
                                <div className="text-right">
                                    <div className="font-semibold text-green-600">${costs.totalCost.toFixed(4)}</div>
                                    <div className="text-xs text-gray-500">
                                        {costs.totalTokens.toLocaleString()} tokens • {costs.callCount} calls
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            
            {/* Detailed Breakdown */}
            {showDetails && sessionCosts.length > 0 && (
                <div className="bg-white p-3 rounded-lg border border-gray-200">
                    <div className="flex justify-between items-center mb-3">
                        <h4 className="font-medium text-gray-700">Detailed Call History</h4>
                        <button
                            onClick={onClearCosts}
                            className="text-xs text-red-500 hover:text-red-700 px-2 py-1 border border-red-200 rounded hover:bg-red-50"
                        >
                            Clear History
                        </button>
                    </div>
                    <div className="max-h-60 overflow-y-auto space-y-2">
                        {sessionCosts.slice(-20).reverse().map((cost, index) => (
                            <div key={index} className="flex justify-between items-start p-2 bg-gray-50 rounded text-sm">
                                <div className="flex-1">
                                    <div className="font-medium text-gray-700">
                                        {cost.provider} • {cost.model}
                                    </div>
                                    <div className="text-xs text-gray-400">
                                        {new Date(cost.timestamp).toLocaleTimeString()}
                                    </div>
                                </div>
                                <div className="text-right ml-2">
                                    <div className="font-semibold text-green-600">
                                        ${cost.totalCost.toFixed(4)}
                                    </div>
                                    <div className="text-xs text-gray-500">
                                        {cost.inputTokens + cost.outputTokens} tokens
                                    </div>
                                    <div className="text-xs text-gray-400">
                                        {cost.inputTokens}↑ {cost.outputTokens}↓
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                    {sessionCosts.length > 20 && (
                        <div className="text-xs text-gray-500 text-center mt-2">
                            Showing last 20 calls of {sessionCosts.length} total
                        </div>
                    )}
                </div>
            )}
            
            {/* Monthly history, kept on this device for 12 months */}
            {showDetails && months.length > 0 && (
                <div className="bg-white p-3 rounded-lg border border-gray-200 mt-4">
                    <div className="flex justify-between items-center mb-3">
                        <h4 className="font-medium text-gray-700">Monthly History</h4>
                        <button
                            onClick={onClearHistory}
                            className="text-xs text-red-500 hover:text-red-700 px-2 py-1 border border-red-200 rounded hover:bg-red-50"
                        >
                            Reset Monthly History
                        </button>
                    </div>
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-left text-xs text-gray-500">
                                <th className="py-1">Month</th><th className="py-1 text-right">Calls</th><th className="py-1 text-right">Tokens</th><th className="py-1 text-right">Cost</th>
                            </tr>
                        </thead>
                        <tbody>
                            {months.map(m => (
                                <tr key={m} className="border-t border-gray-100" title={Object.entries(history[m].byProvider || {}).map(([p, c]) => `${p}: $${c.totalCost.toFixed(4)}`).join(' · ')}>
                                    <td className="py-1 font-medium text-gray-700">{m}</td>
                                    <td className="py-1 text-right">{history[m].callCount}</td>
                                    <td className="py-1 text-right">{history[m].totalTokens.toLocaleString()}</td>
                                    <td className="py-1 text-right font-semibold text-green-600">${history[m].totalCost.toFixed(4)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Cost Estimation Note */}
            <div className="mt-3 p-2 bg-yellow-50 rounded border border-yellow-200">
                <div className="text-xs text-yellow-700">
                    <strong>Note:</strong> Costs are estimated based on current API pricing. 
                    Local models (Ollama, Lima) show $0.00 cost. 
                    Actual costs may vary based on your provider's billing.
                </div>
            </div>
        </div>
    );
};
