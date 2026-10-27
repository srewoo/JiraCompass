import React from 'react';
import { AlertCircle } from 'lucide-react';
import { log } from '../utils';

// Error Boundary Component for better error handling
export class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { 
            hasError: false, 
            error: null, 
            errorInfo: null,
            errorId: null // Add unique ID for each error
        };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true };
    }

    componentDidCatch(error, errorInfo) {
        // Generate unique error ID for tracking
        const errorId = `ERR_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        
        // Safely handle error info that might be null or undefined
        const safeErrorInfo = errorInfo || { componentStack: 'Component stack not available' };
        
        this.setState({
            error: error,
            errorInfo: safeErrorInfo,
            errorId: errorId
        });
        
        // Log error with safe fallbacks
        try {
            log.error('Error Boundary caught an error:', {
                errorId: errorId,
                error: error?.message || error?.toString() || 'Unknown error',
                stack: error?.stack || 'Stack not available',
                componentStack: safeErrorInfo.componentStack || 'Component stack not available',
                timestamp: new Date().toISOString()
            });
        } catch (logError) {
            // Fallback if logging fails
            console.error('Error Boundary caught an error (ID: ' + errorId + '):', error);
            console.error('Error Info:', safeErrorInfo);
        }
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="min-h-screen bg-red-50 flex items-center justify-center p-8">
                    <div className="bg-white rounded-lg shadow-lg p-6 max-w-2xl w-full">
                        <div className="flex items-center gap-3 mb-4">
                            <AlertCircle className="text-red-500 w-8 h-8" />
                            <h1 className="text-2xl font-bold text-red-700">Application Error</h1>
                        </div>
                        <p className="text-gray-700 mb-4">
                            Something went wrong with the Jira Compass application. Please try refreshing the page.
                            {this.state.errorId && (
                                <span className="block text-sm text-gray-500 mt-2">
                                    Error ID: <code className="bg-gray-100 px-1 rounded">{this.state.errorId}</code>
                                </span>
                            )}
                        </p>
                        <details className="bg-gray-100 p-4 rounded text-sm mb-4">
                            <summary className="cursor-pointer font-semibold">Error Details</summary>
                            <div className="mt-2 space-y-2">
                                {this.state.error && (
                                    <div>
                                        <strong>Error Message:</strong>
                                        <pre className="text-xs overflow-auto bg-red-50 p-2 rounded mt-1">
                                            {this.state.error.message || this.state.error.toString()}
                                        </pre>
                                    </div>
                                )}
                                {this.state.error?.stack && (
                                    <div>
                                        <strong>Stack Trace:</strong>
                                        <pre className="text-xs overflow-auto bg-gray-50 p-2 rounded mt-1 max-h-32">
                                            {this.state.error.stack}
                                        </pre>
                                    </div>
                                )}
                                {this.state.errorInfo?.componentStack && (
                                    <div>
                                        <strong>Component Stack:</strong>
                                        <pre className="text-xs overflow-auto bg-blue-50 p-2 rounded mt-1 max-h-32">
                                            {this.state.errorInfo.componentStack}
                                        </pre>
                                    </div>
                                )}
                            </div>
                        </details>
                        <div className="flex gap-4">
                            <button 
                                onClick={() => window.location.reload()}
                                className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600"
                            >
                                Refresh Page
                            </button>
                            <button 
                                onClick={() => this.setState({ hasError: false, error: null, errorInfo: null, errorId: null })}
                                className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600"
                            >
                                Try Again
                            </button>
                        </div>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}
