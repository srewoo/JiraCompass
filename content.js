// content.js
// Injects floating toggle bar and floating panel UI into Jira pages

console.log("Jira Compass content script loaded.");

// State management
let isPanelOpen = false;
let isMinimized = false;
let toggleButton = null;

// Create draggable floating toggle bar
function createToggleBar() {
  toggleButton = document.createElement('div');
  toggleButton.id = 'jira-compass-toggle';

  // Main clickable content
  const content = document.createElement('div');
  content.className = 'jira-compass-toggle-content';
  content.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 2L2 7L12 12L22 7L12 2Z"/>
      <path d="M2 17L12 22L22 17"/>
      <path d="M2 12L12 17L22 12"/>
    </svg>
    <span>Jira Compass</span>
  `;

  // Close button (dismiss the toggle bar entirely)
  const closeBtn = document.createElement('button');
  closeBtn.className = 'jira-compass-toggle-close';
  closeBtn.title = 'Dismiss';
  closeBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (toggleButton) {
      toggleButton.remove();
      toggleButton = null;
    }
  });

  toggleButton.appendChild(content);
  toggleButton.appendChild(closeBtn);
  document.body.appendChild(toggleButton);

  // --- Drag functionality ---
  let isDragging = false;
  let currentX = 0;
  let currentY = 0;
  let initialX = 0;
  let initialY = 0;
  let xOffset = 0;
  let yOffset = 0;
  let startX = 0;
  let startY = 0;

  function setTranslate(xPos, yPos, el) {
    el.style.transform = `translate3d(${xPos}px, ${yPos}px, 0)`;
  }

  toggleButton.addEventListener('mousedown', (e) => {
    if (e.target.closest('.jira-compass-toggle-close')) return;
    startX = e.clientX;
    startY = e.clientY;
    initialX = e.clientX - xOffset;
    initialY = e.clientY - yOffset;
    isDragging = true;
    document.addEventListener('mousemove', onDrag);
    document.addEventListener('mouseup', onDragEnd);
  });

  function onDrag(e) {
    if (!isDragging) return;
    e.preventDefault();
    currentX = e.clientX - initialX;
    currentY = e.clientY - initialY;
    xOffset = currentX;
    yOffset = currentY;
    setTranslate(currentX, currentY, toggleButton);
  }

  function onDragEnd() {
    initialX = currentX;
    initialY = currentY;
    isDragging = false;
    document.removeEventListener('mousemove', onDrag);
    document.removeEventListener('mouseup', onDragEnd);
  }

  // Click to toggle panel (only if not dragged)
  toggleButton.addEventListener('click', (e) => {
    if (e.target.closest('.jira-compass-toggle-close')) return;
    const diffX = Math.abs(e.clientX - startX);
    const diffY = Math.abs(e.clientY - startY);
    if (diffX < 5 && diffY < 5) {
      togglePanel();
    }
  });

  return toggleButton;
}

// Create floating panel container
function createFloatingPanel() {
  const container = document.createElement('div');
  container.id = 'jira-compass-panel';

  // Panel header
  const header = document.createElement('div');
  header.className = 'jira-compass-header';
  header.innerHTML = `
    <div class="jira-compass-header-content">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2L2 7L12 12L22 7L12 2Z"/>
        <path d="M2 17L12 22L22 17"/>
        <path d="M2 12L12 17L22 12"/>
      </svg>
      <span>Jira Compass</span>
    </div>
    <div class="jira-compass-header-actions">
      <button id="jira-compass-minimize" title="Minimize" aria-label="Minimize">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="M5 12H19"/>
        </svg>
      </button>
      <button id="jira-compass-maximize" title="Maximize" aria-label="Maximize">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 3H5C3.89543 3 3 3.89543 3 5V8M21 8V5C21 3.89543 20.1046 3 19 3H16M16 21H19C20.1046 21 21 20.1046 21 19V16M3 16V19C3 20.1046 3.89543 21 5 21H8"/>
        </svg>
      </button>
      <button id="jira-compass-close" title="Close" aria-label="Close">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 6L6 18M6 6L18 18"/>
        </svg>
      </button>
    </div>
  `;

  // Panel content (iframe)
  const iframe = document.createElement('iframe');
  iframe.id = 'jira-compass-iframe';
  iframe.src = chrome.runtime.getURL('sidepanel.html');

  container.appendChild(header);
  container.appendChild(iframe);
  document.body.appendChild(container);

  // Add event listeners
  document.getElementById('jira-compass-minimize').addEventListener('click', minimizePanel);
  document.getElementById('jira-compass-maximize').addEventListener('click', maximizePanel);
  document.getElementById('jira-compass-close').addEventListener('click', closePanel);

  return container;
}

// Toggle panel open/close
function togglePanel() {
  const panel = document.getElementById('jira-compass-panel');

  if (!panel) {
    createFloatingPanel();
    isPanelOpen = true;
    if (toggleButton) toggleButton.style.display = 'none';
  } else {
    if (isPanelOpen) {
      closePanel();
    } else {
      openPanel();
    }
  }
}

// Open panel
function openPanel() {
  const panel = document.getElementById('jira-compass-panel');

  if (panel) {
    panel.style.display = 'flex';
    if (toggleButton) toggleButton.style.display = 'none';
    isPanelOpen = true;
  } else {
    createFloatingPanel();
    isPanelOpen = true;
    if (toggleButton) toggleButton.style.display = 'none';
  }
}

// Close panel
function closePanel() {
  const panel = document.getElementById('jira-compass-panel');

  if (panel) {
    panel.style.display = 'none';
    if (toggleButton) toggleButton.style.display = 'flex';
    isPanelOpen = false;
    isMinimized = false;
  }
}

// Minimize panel
function minimizePanel() {
  const panel = document.getElementById('jira-compass-panel');
  const iframe = document.getElementById('jira-compass-iframe');

  if (panel && !isMinimized) {
    panel.classList.add('jira-compass-panel-minimized');
    iframe.style.display = 'none';
    isMinimized = true;
  } else if (panel && isMinimized) {
    panel.classList.remove('jira-compass-panel-minimized');
    iframe.style.display = 'block';
    isMinimized = false;
  }
}

// Maximize panel
function maximizePanel() {
  const panel = document.getElementById('jira-compass-panel');

  if (panel) {
    panel.classList.toggle('jira-compass-panel-maximized');
  }
}

// Inject styles
function injectStyles() {
  const style = document.createElement('style');
  style.textContent = `
    /* ===== Floating Toggle Bar ===== */
    #jira-compass-toggle {
      position: fixed;
      top: 80px;
      right: 20px;
      z-index: 2147483646;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 12px;
      color: white;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
      font-weight: 600;
      cursor: move;
      box-shadow: 0 8px 24px rgba(102, 126, 234, 0.4);
      display: flex;
      align-items: center;
      user-select: none;
      transition: box-shadow 0.3s, transform 0.1s;
    }

    #jira-compass-toggle:hover {
      box-shadow: 0 12px 32px rgba(102, 126, 234, 0.5);
    }

    #jira-compass-toggle:active {
      cursor: grabbing;
    }

    .jira-compass-toggle-content {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 16px;
      cursor: pointer;
      font-size: 14px;
    }

    .jira-compass-toggle-close {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      margin-right: 10px;
      background: rgba(0, 0, 0, 0.2);
      border: none;
      border-radius: 50%;
      color: rgba(255, 255, 255, 0.8);
      cursor: pointer;
      transition: all 0.2s;
      width: 22px;
      height: 22px;
    }

    .jira-compass-toggle-close:hover {
      background: rgba(239, 68, 68, 0.8);
      color: white;
    }

    /* ===== Floating Panel ===== */
    #jira-compass-panel {
      position: fixed;
      top: 20px;
      right: 20px;
      width: 440px;
      max-height: calc(100vh - 40px);
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 16px;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.05);
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
      color: #f1f5f9;
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      animation: jira-compass-slideIn 0.3s ease-out;
      overflow: hidden;
      transition: width 0.3s ease, height 0.3s ease, max-height 0.3s ease;
    }

    #jira-compass-panel.jira-compass-panel-minimized {
      max-height: 56px;
    }

    #jira-compass-panel.jira-compass-panel-maximized {
      width: 860px;
      height: calc(100vh - 40px);
      max-height: calc(100vh - 40px);
    }

    @keyframes jira-compass-slideIn {
      from {
        transform: translateX(40px);
        opacity: 0;
      }
      to {
        transform: translateX(0);
        opacity: 1;
      }
    }

    /* Panel Header */
    .jira-compass-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      background: rgba(255, 255, 255, 0.03);
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 16px 16px 0 0;
    }

    .jira-compass-header-content {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 15px;
      font-weight: 600;
      color: #f1f5f9;
    }

    .jira-compass-header-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .jira-compass-header-actions button {
      padding: 6px;
      background: transparent;
      border: none;
      color: rgba(241, 245, 249, 0.7);
      cursor: pointer;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      transition: all 0.2s;
    }

    .jira-compass-header-actions button:hover {
      background: rgba(255, 255, 255, 0.1);
      color: #f1f5f9;
    }

    #jira-compass-close:hover {
      background: rgba(239, 68, 68, 0.2);
      color: #ef4444;
    }

    /* Iframe */
    #jira-compass-iframe {
      flex: 1;
      border: none;
      width: 100%;
      height: calc(100vh - 100px);
      background: #0f172a;
      border-radius: 0 0 16px 16px;
    }

    /* Responsive */
    @media (max-width: 768px) {
      #jira-compass-panel {
        width: calc(100vw - 20px);
        right: 10px;
        top: 10px;
        max-height: calc(100vh - 20px);
      }

      #jira-compass-toggle {
        top: auto;
        bottom: 16px;
        right: 16px;
      }
    }

    /* Scrollbar inside iframe won't apply here, but let's style the panel overflow */
    #jira-compass-panel::-webkit-scrollbar {
      width: 6px;
    }

    #jira-compass-panel::-webkit-scrollbar-track {
      background: rgba(255, 255, 255, 0.05);
    }

    #jira-compass-panel::-webkit-scrollbar-thumb {
      background: rgba(102, 126, 234, 0.3);
      border-radius: 3px;
    }

    #jira-compass-panel::-webkit-scrollbar-thumb:hover {
      background: rgba(102, 126, 234, 0.5);
    }
  `;
  document.head.appendChild(style);
}

// Initialize
function init() {
  injectStyles();
  createToggleBar();
  console.log('Jira Compass floating UI initialized');
}

// Wait for DOM to be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// Listen for messages from popup or background script
chrome.runtime.onMessage.addListener(
  function(request, sender, sendResponse) {
    if (request.action === "getTicketData") {
      const summary = document.querySelector('h1[data-test-id="issue.views.issue-base.foundation.summary.heading"]')?.innerText;
      const description = document.querySelector('.ak-renderer-document')?.innerText;

      if (summary) {
        sendResponse({ summary: summary, description: description });
      } else {
        sendResponse({ error: "Could not find ticket data on this page." });
      }
    } else if (request.action === "openPanel") {
      openPanel();
      sendResponse({ success: true });
    } else if (request.action === "closePanel") {
      closePanel();
      sendResponse({ success: true });
    } else if (request.action === "togglePanel") {
      togglePanel();
      sendResponse({ success: true });
    }
    return true;
  }
);
