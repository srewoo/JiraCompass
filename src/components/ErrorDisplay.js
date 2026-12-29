import React from 'react';
import { ERROR_TYPES } from '../jiraApi';
import { Alert, Button } from './ui';

const TITLES = {
    [ERROR_TYPES.AUTH]: 'Sign-in failed',
    [ERROR_TYPES.NETWORK]: 'Connection problem',
    [ERROR_TYPES.PERMISSION]: 'No permission',
};

/** Shows a JiraError or a plain message, with the action that fixes it. */
export const ErrorDisplay = ({ error, onRetry, onOpenSettings }) => {
    if (!error) return null;
    const message = typeof error === 'string' ? error : error.message;
    const needsSettings = error.type === ERROR_TYPES.AUTH || /settings|credentials|API key/i.test(message);
    return (
        <Alert tone="danger" title={TITLES[error.type]} actions={(
            <>
                {needsSettings && <Button onClick={onOpenSettings}>Open settings</Button>}
                {!needsSettings && onRetry && <Button onClick={onRetry}>Try again</Button>}
            </>
        )}>
            <p>{message}</p>
        </Alert>
    );
};
