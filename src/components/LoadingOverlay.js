import React from 'react';
import { Loader } from 'lucide-react';

// Cost Analysis Component
// LoadingOverlay component - extracted for global access
export const LoadingOverlay = ({ message, progress, progressDetails }) => (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" style={{ margin: 0 }}>
        <div className="bg-white p-6 rounded-lg shadow-xl w-full max-w-md mx-auto my-auto min-h-[200px] flex flex-col justify-center">
            {progress < 100 ? (
                <Loader className="animate-spin mx-auto mb-4" size={48} />
            ) : (
                <div className="w-12 h-12 mx-auto mb-4 bg-green-100 rounded-full flex items-center justify-center">
                    <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                </div>
            )}
            <p className="text-center mb-3">{progressDetails?.message || message}</p>
            {progress > 0 && (
                <div className="w-full bg-gray-200 rounded-full h-2">
                    <div 
                        className={`h-2 rounded-full transition-all duration-300 ${progress >= 100 ? 'bg-green-500' : 'bg-blue-600'}`}
                        style={{ width: `${Math.min(progress, 100)}%` }}
                    />
                </div>
            )}
            {progress >= 100 && (
                <p className="text-center text-green-600 text-sm mt-2 font-medium">
                    ✅ Analysis completed successfully!
                </p>
            )}
        </div>
    </div>
);
