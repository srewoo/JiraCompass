// background.js

// Service worker for the Chrome extension.
// Manages background tasks, API calls, and state.
// Routes LLM API calls to avoid CORS restrictions in extension pages.

import { migrateSecrets } from './src/settingsStore';

const GIT_HEADERS = ['x-ratelimit-remaining', 'ratelimit-remaining', 'retry-after'];

/**
 * Git API proxy. Only forwards to origins the user granted at runtime (Settings → Git),
 * so a message can't turn the worker into an open proxy for arbitrary hosts.
 */
async function proxyGitCall({ url, method, headers, body }) {
  try {
    const origin = `${new URL(url).origin}/*`;
    if (new URL(url).protocol !== 'https:') return { error: 'Git calls must use https.' };
    const granted = await chrome.permissions.contains({ origins: [origin] });
    if (!granted) return { error: `No access to ${origin.replace('/*', '')}. Click "Test git connection" in Settings → Git and allow it.` };
    const res = await fetch(url, { method: method || 'GET', headers, body });
    return {
      status: res.status, ok: res.ok, body: await res.text(),
      headers: Object.fromEntries(GIT_HEADERS.map(h => [h, res.headers.get(h)]).filter(([, v]) => v != null)),
    };
  } catch (e) {
    return { error: `${e.name}: ${e.message}` };
  }
}

// Runs on install and on every update: moves tokens/keys out of synced storage.
chrome.runtime.onInstalled.addListener(() => {
    migrateSecrets().catch((e) => console.warn('Jira Compass: secret migration failed:', e.message));
  });

  // Handle extension icon click to toggle floating panel
  chrome.action.onClicked.addListener((tab) => {
    if (tab.url && tab.url.includes('atlassian.net')) {
      chrome.tabs.sendMessage(tab.id, { action: 'togglePanel' }, (response) => {
        if (chrome.runtime.lastError) {
          console.log('Content script not found, injecting...');
          chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content.js']
          }, () => {
            if (chrome.runtime.lastError) {
              console.error('Failed to inject content script:', chrome.runtime.lastError);
            } else {
              setTimeout(() => {
                chrome.tabs.sendMessage(tab.id, { action: 'togglePanel' });
              }, 300);
            }
          });
        }
      });
    } else {
      chrome.windows.create({
        url: chrome.runtime.getURL('sidepanel.html'),
        type: 'popup',
        width: 460,
        height: 700
      });
    }
  });

  // Generic LLM API proxy — routes all provider calls through the service worker
  // to avoid CORS restrictions in extension pages (especially Claude/Anthropic)
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'proxyGitCall' && sender.id === chrome.runtime.id) {
      proxyGitCall(request).then(sendResponse);
      return true; // async response
    }
    if (request.action === "proxyLLMCall") {
      const { url, method, headers, body } = request;

      fetch(url, {
        method: method || 'POST',
        headers: headers || { 'Content-Type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      })
      .then(async (response) => {
        const text = await response.text();
        sendResponse({
          success: response.ok,
          status: response.status,
          data: text
        });
      })
      .catch(error => {
        sendResponse({ success: false, error: error.message });
      });

      return true; // async response
    }
  });
