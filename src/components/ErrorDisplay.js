import React from 'react';
import { AlertCircle, Lock, Shield, WifiOff } from 'lucide-react';
import { ERROR_TYPES } from '../jiraApi';

// ErrorDisplay component for user-friendly error messages
export const ErrorDisplay = ({ error, onRetry }) => {
    const getErrorIcon = () => {
        switch (error.type) {
            case ERROR_TYPES.AUTH: return <Lock className="text-red-500" />;
            case ERROR_TYPES.NETWORK: return <WifiOff className="text-orange-500" />;
            case ERROR_TYPES.PERMISSION: return <Shield className="text-yellow-500" />;
            default: return <AlertCircle className="text-red-500" />;
        }
    };
    
    const getErrorAction = () => {
        switch (error.type) {
            case ERROR_TYPES.AUTH:
                return (
                    <button 
                        onClick={() => document.querySelector('[aria-label="Open Settings"]').click()}
                        className="mt-2 bg-blue-500 text-white px-4 py-2 rounded"
                    >
                        Update Credentials
                    </button>
                );
            case ERROR_TYPES.NETWORK:
                return (
                    <button 
                        onClick={onRetry}
                        className="mt-2 bg-green-500 text-white px-4 py-2 rounded"
                    >
                        Retry
                    </button>
                );
            default:
                return null;
        }
    };
    
    return (
        <div className="bg-red-50 p-4 rounded-lg">
            <div className="flex items-center gap-3">
                {getErrorIcon()}
                <div className="flex-1">
                    <h3 className="font-semibold">Error</h3>
                    <p className="text-sm">{error.message}</p>
                </div>
            </div>
            {getErrorAction()}
        </div>
    );
};
