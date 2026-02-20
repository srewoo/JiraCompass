// background.js

// Service worker for the Chrome extension.
// Manages background tasks, API calls, and state.
// Routes LLM API calls to avoid CORS restrictions in extension pages.

chrome.runtime.onInstalled.addListener(() => {
    console.log("Jira Compass Extension installed.");
    chrome.storage.sync.get(['apiKey'], (result) => {
      const updates = {};
      if (!('apiKey' in result)) {
        updates.apiKey = "";
      }
      if (Object.keys(updates).length > 0) {
        chrome.storage.sync.set(updates, () => {
          if (chrome.runtime.lastError) {
            console.warn('Failed to set default storage values:', chrome.runtime.lastError.message);
          }
        });
      }
    });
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
