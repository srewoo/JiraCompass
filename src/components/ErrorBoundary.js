import React from 'react';
import { log } from '../utils';
import { Button } from './ui';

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
        if (!this.state.hasError) return this.props.children;
        const { error, errorInfo, errorId } = this.state;
        const details = [['Message', error?.message || error?.toString()], ['Stack trace', error?.stack], ['Component stack', errorInfo?.componentStack]];
        return (
            <main className="min-h-screen bg-page text-ink p-6">
                <div className="max-w-prose space-y-4">
                    <h1 className="text-xl font-semibold tracking-tight">Jira Compass stopped working</h1>
                    <p>Reload to start again. Your settings and saved queries are safe; unsaved drafts and results are lost.</p>
                    <div className="flex flex-wrap gap-2">
                        <Button variant="primary" onClick={() => window.location.reload()}>Reload</Button>
                        <Button className="min-h-10" onClick={() => this.setState({ hasError: false, error: null, errorInfo: null, errorId: null })}>Try without reloading</Button>
                    </div>
                    <details>
                        <summary className="py-2 font-semibold">Technical details{errorId && <span className="font-mono text-xs font-normal text-muted"> {errorId}</span>}</summary>
                        {details.filter(([, text]) => text).map(([label, text]) => (
                            <div key={label} className="mt-3">
                                <h2 className="font-semibold">{label}</h2>
                                <pre className="mt-1 p-3 rounded bg-sunken text-xs font-mono whitespace-pre-wrap break-words">{text}</pre>
                            </div>
                        ))}
                    </details>
                </div>
            </main>
        );
    }
}
