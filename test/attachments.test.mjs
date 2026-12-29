import test from 'node:test';
import assert from 'node:assert/strict';
import { attachmentProblem } from '../src/attachments.js';

const file = (name, type = '', size = 10) => ({ name, type, size });

test('accepts every kind of file the picker offers, including .log with no reported type', () => {
    [file('a.png', 'image/png'), file('a.mp4', 'video/mp4'), file('a.pdf', 'application/pdf'), file('a.txt', 'text/plain'),
        file('console.log'), file('LOG.LOG', 'application/octet-stream'), file('a.json')]
        .forEach(f => assert.equal(attachmentProblem(f), '', f.name));
});

test('rejects other files and anything over 10 MB, naming the file', () => {
    assert.match(attachmentProblem(file('bad.exe')), /^bad\.exe is not/);
    assert.match(attachmentProblem(file('log.exe', 'application/x-msdownload')), /is not/);
    assert.match(attachmentProblem(file('big.log', '', 11 * 1024 * 1024)), /^big\.log is over 10 MB/);
});
