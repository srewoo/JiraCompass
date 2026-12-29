// content.js
// Injects floating toggle bar and floating panel UI into Jira pages

console.log("Jira Compass content script loaded.");

// State management
let isPanelOpen = false;
let isMinimized = false;
let toggleButton = null;

const COMPASS_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>';
const CLOSE_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6L18 18"/></svg>';

// Create draggable floating toggle bar
function createToggleBar() {
  toggleButton = document.createElement('div');
  toggleButton.id = 'jira-compass-toggle';

  const content = document.createElement('button');
  content.type = 'button';
  content.className = 'jira-compass-toggle-content';
  content.innerHTML = `${COMPASS_ICON}<span>Jira Compass</span>`;

  // Removes the button until the page reloads; the toolbar icon still opens the panel.
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'jira-compass-toggle-close';
  closeBtn.title = 'Hide until the page reloads';
  closeBtn.setAttribute('aria-label', 'Hide the Jira Compass button until the page reloads');
  closeBtn.innerHTML = CLOSE_ICON;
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
    const isKeyboard = e.detail === 0; // Enter or Space, so there is no drag distance to check
    const diffX = Math.abs(e.clientX - startX);
    const diffY = Math.abs(e.clientY - startY);
    if (isKeyboard || (diffX < 5 && diffY < 5)) {
      togglePanel();
    }
  });

  return toggleButton;
}

// Create floating panel container
function createFloatingPanel() {
  const container = document.createElement('div');
  container.id = 'jira-compass-panel';
  container.setAttribute('role', 'region');
  container.setAttribute('aria-label', 'Jira Compass');

  // Panel header
  const header = document.createElement('div');
  header.className = 'jira-compass-header';
  header.innerHTML = `
    <div class="jira-compass-header-content">${COMPASS_ICON}<span>Jira Compass</span></div>
    <div class="jira-compass-header-actions">
      <button type="button" id="jira-compass-minimize" title="Minimize" aria-label="Minimize">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12H19"/></svg>
      </button>
      <button type="button" id="jira-compass-maximize" title="Widen" aria-label="Widen">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5C3.9 3 3 3.9 3 5V8M21 8V5C21 3.9 20.1 3 19 3H16M16 21H19C20.1 21 21 20.1 21 19V16M3 16V19C3 20.1 3.9 21 5 21H8"/></svg>
      </button>
      <button type="button" id="jira-compass-close" title="Close" aria-label="Close">${CLOSE_ICON}</button>
    </div>
  `;

  // Panel content (iframe)
  const iframe = document.createElement('iframe');
  iframe.id = 'jira-compass-iframe';
  iframe.title = 'Jira Compass';
  iframe.addEventListener('load', () => iframe.focus());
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
    document.getElementById('jira-compass-iframe').focus();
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
    setMinimized(false);
    panel.style.display = 'none';
    isPanelOpen = false;
    if (toggleButton) {
      toggleButton.style.display = 'flex';
      toggleButton.querySelector('.jira-compass-toggle-content').focus();
    }
  }
}

function setLabel(id, label) {
  const button = document.getElementById(id);
  button.title = label;
  button.setAttribute('aria-label', label);
}

function setMinimized(minimized) {
  document.getElementById('jira-compass-panel').classList.toggle('jira-compass-panel-minimized', minimized);
  document.getElementById('jira-compass-iframe').style.display = minimized ? 'none' : 'block';
  setLabel('jira-compass-minimize', minimized ? 'Restore' : 'Minimize');
  isMinimized = minimized;
}

// Minimize panel, or restore it
function minimizePanel() {
  setMinimized(!isMinimized);
}

// Widen panel, or narrow it again
function maximizePanel() {
  const wide = document.getElementById('jira-compass-panel').classList.toggle('jira-compass-panel-maximized');
  setLabel('jira-compass-maximize', wide ? 'Narrow' : 'Widen');
}

// Inject styles
function injectStyles() {
  const style = document.createElement('style');
  // Same tokens as src/index.css (see DESIGN.md). They sit on our two elements, not :root, to stay out of Jira's page.
  style.textContent = `
    #jira-compass-toggle, #jira-compass-panel {
      --jc-surface: #ffffff; --jc-sunken: #eaeff5; --jc-ink: #14202e; --jc-muted: #4a5a6d; --jc-control: #75859a;
      --jc-accent: #0057d9; --jc-accent-hover: #0048b5; --jc-accent-on: #ffffff; --jc-focus: #0050c8;
      --jc-line: rgba(20, 32, 46, 0.1); --jc-shadow: 0 8px 24px rgba(20, 32, 46, 0.18);
      box-sizing: border-box;
      font: 600 14px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      #jira-compass-toggle, #jira-compass-panel {
        --jc-surface: #161e27; --jc-sunken: #222e3a; --jc-ink: #e6ebf1; --jc-muted: #a3b1c1; --jc-control: #708296;
        --jc-accent: #6aa5ff; --jc-accent-hover: #8dbaff; --jc-accent-on: #08182d; --jc-focus: #8dbaff;
        --jc-line: rgba(230, 235, 241, 0.1); --jc-shadow: 0 8px 24px rgba(4, 8, 13, 0.6);
      }
    }

    #jira-compass-toggle {
      position: fixed;
      top: 80px;
      right: 20px;
      z-index: 2147483646;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px;
      border-radius: 8px;
      background: var(--jc-accent);
      color: var(--jc-accent-on);
      box-shadow: var(--jc-shadow);
      cursor: grab;
      user-select: none;
    }
    #jira-compass-toggle:active { cursor: grabbing; }

    #jira-compass-toggle button, .jira-compass-header-actions button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-width: 32px;
      height: 32px;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
      transition: background-color 150ms ease-out, color 150ms ease-out;
    }
    #jira-compass-toggle .jira-compass-toggle-content { padding: 0 8px; }
    #jira-compass-toggle button:hover { background: var(--jc-accent-hover); }
    #jira-compass-toggle button:focus-visible { outline: 2px solid var(--jc-accent-on); outline-offset: -2px; }

    #jira-compass-panel {
      position: fixed;
      top: 20px;
      right: 20px;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      width: min(440px, calc(100vw - 40px));
      height: calc(100vh - 40px);
      overflow: hidden;
      border: 1px solid var(--jc-line);
      border-radius: 12px;
      background: var(--jc-surface);
      color: var(--jc-ink);
      box-shadow: var(--jc-shadow);
      animation: jira-compass-slideIn 200ms ease-out;
      transition: width 200ms ease-out;
    }
    #jira-compass-panel.jira-compass-panel-maximized { width: min(860px, calc(100vw - 40px)); }
    #jira-compass-panel.jira-compass-panel-minimized { height: auto; }
    @keyframes jira-compass-slideIn { from { transform: translateX(32px); opacity: 0; } }

    .jira-compass-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 8px 8px 16px;
    }
    .jira-compass-header-content { display: flex; align-items: center; gap: 8px; }
    .jira-compass-header-actions { display: flex; gap: 4px; color: var(--jc-muted); }
    .jira-compass-header-actions button:hover { background: var(--jc-sunken); color: var(--jc-ink); }
    .jira-compass-header-actions button:focus-visible { outline: 2px solid var(--jc-focus); outline-offset: -2px; }

    #jira-compass-iframe {
      flex: 1;
      min-height: 0;
      width: 100%;
      border: 0;
      border-top: 1px solid var(--jc-line);
      background: var(--jc-surface);
    }

    @media (max-width: 768px) {
      #jira-compass-panel, #jira-compass-panel.jira-compass-panel-maximized { top: 8px; right: 8px; width: calc(100vw - 16px); height: calc(100vh - 16px); }
      #jira-compass-panel.jira-compass-panel-minimized { height: auto; }
      #jira-compass-toggle { top: auto; bottom: 16px; right: 16px; }
      #jira-compass-maximize { display: none !important; }
    }
    @media (pointer: coarse) {
      #jira-compass-toggle button, .jira-compass-header-actions button { min-width: 44px; height: 44px; }
    }
    @media (prefers-reduced-motion: reduce) {
      #jira-compass-panel { animation: none; transition: none; }
      #jira-compass-toggle button, .jira-compass-header-actions button { transition: none; }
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

// Listen for messages from the background script.
// The panel reads the current issue key from the tab URL (see reportUi.js) and fetches it via the API,
// so nothing here scrapes Jira's DOM, which changes with every Atlassian redesign.
chrome.runtime.onMessage.addListener(
  function(request, sender, sendResponse) {
    if (request.action === "openPanel") {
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
