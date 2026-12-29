import React from 'react';
import { storageRateLimiter } from '../utils';
import { Alert, Button, ConfirmButton } from './ui';

/** Shown when chrome.storage.sync rejects a write for exceeding its per-minute or per-hour quota. */
export const StorageQuotaAlert = ({ message, onDismiss }) => {
    const { recentOps, hourlyOps, limits } = storageRateLimiter.getQuotaStatus();
    return (
        <Alert tone="danger" title="Your last change was not saved" actions={(
            <>
                <Button onClick={onDismiss}>Dismiss</Button>
                <ConfirmButton confirmLabel="Reset save counter" onConfirm={() => { storageRateLimiter.resetQuota(); onDismiss(); }}>Counter is wrong</ConfirmButton>
            </>
        )}>
            <p>{message}</p>
            <p className="tabular-nums">Saves used: {recentOps} of {limits.perMinute} this minute, {hourlyOps} of {limits.perHour} this hour.</p>
        </Alert>
    );
};
