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
  