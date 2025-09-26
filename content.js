// content.js

// This script runs on Jira pages.
// For now, it's a placeholder. In a full implementation, this script
// would be responsible for scraping ticket data from the DOM if the Jira API
// is not used or for interacting with the page directly.

console.log("Jira Analysis Extension content script loaded.");

// Example: Listen for messages from the popup or background script
chrome.runtime.onMessage.addListener(
  function(request, sender, sendResponse) {
    if (request.action === "getTicketData") {
      // Example of scraping data. This is highly dependent on Jira's HTML structure.
      const summary = document.querySelector('h1[data-test-id="issue.views.issue-base.foundation.summary.heading"]')?.innerText;
      const description = document.querySelector('.ak-renderer-document')?.innerText;

      if (summary) {
        sendResponse({ summary: summary, description: description });
      } else {
        sendResponse({ error: "Could not find ticket data on this page." });
      }
    }
    return true; // Indicates that the response is sent asynchronously
  }
);
