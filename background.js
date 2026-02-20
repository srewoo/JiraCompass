// background.js

// Service worker for the Chrome extension.
// Manages background tasks, API calls, and state.

chrome.runtime.onInstalled.addListener(() => {
    console.log("Jira Analysis Extension installed.");
    // Set default values in storage with rate limiting
    // Check if values already exist to avoid unnecessary writes
    chrome.storage.sync.get(['apiKey', 'theme'], (result) => {
      const updates = {};
      
      if (!('apiKey' in result)) {
        updates.apiKey = "";
      }
      if (!('theme' in result)) {
        updates.theme = "dark";
      }
      
      // Only write if there are actual updates needed
      if (Object.keys(updates).length > 0) {
        chrome.storage.sync.set(updates, () => {
          if (chrome.runtime.lastError) {
            console.warn('Failed to set default storage values:', chrome.runtime.lastError.message);
          } else {
            console.log('Default storage values set:', updates);
          }
        });
      }
    });
  });

  // Handle extension icon click to toggle floating panel
  chrome.action.onClicked.addListener((tab) => {
    if (tab.url && tab.url.includes('atlassian.net')) {
      // On Jira pages: toggle the floating panel via content script
      chrome.tabs.sendMessage(tab.id, { action: 'togglePanel' }, (response) => {
        if (chrome.runtime.lastError) {
          // Content script not loaded yet — inject it, then toggle
          console.log('Content script not found, injecting...');
          chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content.js']
          }, () => {
            if (chrome.runtime.lastError) {
              console.error('Failed to inject content script:', chrome.runtime.lastError);
            } else {
              // Give it a moment to initialize, then toggle
              setTimeout(() => {
                chrome.tabs.sendMessage(tab.id, { action: 'togglePanel' });
              }, 300);
            }
          });
        } else {
          console.log('Panel toggled via content script');
        }
      });
    } else {
      // On non-Jira pages: open the panel in a popup window
      chrome.windows.create({
        url: chrome.runtime.getURL('sidepanel.html'),
        type: 'popup',
        width: 460,
        height: 700
      });
    }
  });
  
  // Listener for messages from other parts of the extension
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "callGeminiAPI") {
      // Forward the call to the Gemini API
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${request.apiKey}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request.payload),
      })
      .then(response => response.json())
      .then(data => sendResponse({ success: true, data }))
      .catch(error => sendResponse({ success: false, error: error.message }));
      
      return true; // Indicates that the response is sent asynchronously
    }
  });
  