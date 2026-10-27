import React from 'react';
import { storageRateLimiter } from '../utils';

const QuotaBar = ({ label, used, limit, warnAt }) => {
    const hot = used >= warnAt;
    return (
        <div>
            <div className="text-gray-500 mb-1">{label}:</div>
            <div className="flex items-center gap-2">
                <span className={`font-mono ${hot ? 'text-red-600 font-bold' : 'text-gray-700'}`}>{used}/{limit}</span>
                <div className="flex-1 bg-gray-200 rounded-full h-2">
                    <div className={`h-2 rounded-full ${hot ? 'bg-red-500' : 'bg-blue-500'}`} style={{ width: `${(used / limit) * 100}%` }} />
                </div>
            </div>
        </div>
    );
};

// Shown when chrome.storage.sync rejects a write for exceeding its per-minute or per-hour quota.
export const StorageQuotaAlert = ({ message, onDismiss, onClearCosts }) => {
    const { recentOps, hourlyOps } = storageRateLimiter.getQuotaStatus();
    const btn = 'px-3 py-1 text-sm rounded font-medium';
    return (
        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg">
            <div className="flex items-center gap-2 mb-2">
                <div className="w-5 h-5 text-red-600">🚫</div>
                <h3 className="font-semibold text-red-800">Storage Quota Exceeded</h3>
            </div>
            <p className="text-red-700 text-sm mb-3">{message}</p>

            <div className="mb-3 p-3 bg-white rounded border text-xs">
                <div className="grid grid-cols-2 gap-4">
                    <QuotaBar label="Recent (1 minute)" used={recentOps} limit={50} warnAt={40} />
                    <QuotaBar label="Hourly" used={hourlyOps} limit={800} warnAt={600} />
                </div>
            </div>

            <div className="flex gap-2 flex-wrap">
                <button onClick={onDismiss} className={`${btn} bg-gray-100 hover:bg-gray-200 text-gray-700`}>Dismiss</button>
                <button
                    onClick={() => {
                        storageRateLimiter.resetQuota();
                        onDismiss();
                        console.log('Storage quota manually reset - this should only be used if the counter is incorrect');
                    }}
                    className={`${btn} bg-orange-100 hover:bg-orange-200 text-orange-700`}
                    title="Emergency reset - use only if you're sure the quota counter is wrong"
                >
                    Reset Counter
                </button>
                <button onClick={() => { onDismiss(); onClearCosts(); }} className={`${btn} bg-blue-100 hover:bg-blue-200 text-blue-700`}>
                    Clear Cost History
                </button>
            </div>
        </div>
    );
};
