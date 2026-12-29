# Jira Compass

A Chrome extension (Manifest V3) that adds an AI panel to Jira Cloud. It drafts bug reports, writes sprint and release summaries, analyses production defects, turns plain English into JQL, and finds root causes across a set of tickets.

It talks to Jira with the user's own email and API token, and to the AI provider the user picks (Gemini, OpenAI, Claude, or a local Ollama) with the user's own key. There is no backend and no telemetry. User-facing documentation is in `help.html`.

## Setup

Requires Node 18 or later.

```sh
npm install
npm run build        # production build into dist/
npm run dev          # rebuild on change
```

Load the extension: open `chrome://extensions`, turn on Developer mode, click **Load unpacked**, and pick the `dist/` folder. After each rebuild, click the reload icon on the extension card.

To use it, open any `*.atlassian.net` page, click the extension icon, then open Settings and enter the Jira URL, email, API token, and an AI provider key. For Ollama, start it with `OLLAMA_ORIGINS=chrome-extension://* ollama serve`.

## Test

```sh
npm test             # lint, then every test/*.test.mjs with node --test
npm run lint         # only the undefined-identifier check
```

`npm run lint` runs `scripts/check-undefined.js`. It fails on any identifier that is not declared, imported, or a browser global. Webpack does not catch a missing import, so run it after moving code between files. Add new source folders to the `lint` script in `package.json`.

Tests use the built-in Node test runner with no framework. Network calls are faked at the boundary: `globalThis.fetch` for Jira, and `chrome.runtime.sendMessage` for AI providers. Test files must import source modules with an explicit `.js` extension.

## Release

```sh
npm run package      # build, then zip dist/ into build/jira-compass-chrome-extension-v<version>.zip
```

Bump `version` in both `package.json` and `manifest.json` first.

## Architecture

```
content.js            Injects the floating button and an iframe panel on atlassian.net pages.
background.js         Service worker. Toggles the panel, and proxies every AI request (avoids CORS).
index.js / sidepanel.js   React entry points for the popup window and the in-page panel. Both render App.js.
App.js                Page layout. State lives in src/hooks/.

src/
  jiraApi.js          All Jira and Confluence REST calls; maps HTTP errors to typed JiraError.
  llmService.js       One callLLM() for all providers, model catalog and prices, session cost tracker.
  costHistory.js      Monthly cost rollup persisted in chrome.storage.local, kept 12 months.
  settingsStore.js    Settings in chrome.storage.sync; tokens and API keys only in chrome.storage.local.
  analysis/           Pure logic for the main panel: JQL generation and repair, batched ticket RCA, insights.
  reports/            Bug, sprint/release and defect reports: service.js orchestrates Jira -> metrics -> AI -> Markdown.
  hooks/              App state: settings, ticket and epic analysis, results table, saved queries, costs.
  components/         React UI. ui.js and Tabs.js are the shared controls; visual/ is the results
                      overview and breakdowns; settings/ is one file per Settings tab.
```

The visual rules (tokens, components, what to avoid) are in [DESIGN.md](DESIGN.md), and `test/design.test.mjs` enforces the measurable ones.

### Rules the code relies on

- **Numbers come from code, not the model.** Report metrics are computed in `src/reports/metrics.js`. The AI writes narrative only. Ticket keys it cites are filtered against the real issue set, and the release gate is a rule the AI can explain but not change.
- **AI output is JSON, then coerced.** Prompts ask for a JSON shape, `parseJsonResponse` tolerates fences and stray prose, and a `coerce*` function drops anything malformed or unknown. Follow this pattern for any new AI feature.
- **Ticket RCA is batched.** `src/analysis/ticketAnalysis.js` sends up to 10 tickets per AI call, with 3 to 5 calls in flight, and caps a run at 300 tickets. A failed call marks only its own tickets as failed.
- **Secrets never sync.** Anything listed in `SECRET_KEYS` is stored on this device only and is left out of settings export.
- **All AI requests go through the service worker.** Extension pages call `chrome.runtime.sendMessage({ action: 'proxyLLMCall' })`. New providers need a host permission in `manifest.json`.
- **Never scrape Jira's DOM.** Read the issue key from the tab URL and fetch the issue through the API.

### Adding an AI provider

1. Add its models and prices to `LLM_MODELS` in `src/llmService.js`.
2. Add a `call<Provider>` function and a case in `callLLM`.
3. Add its list-models request to `listModels`, and its host to `host_permissions` in `manifest.json`.
4. Add a payload test in `test/llmService.test.mjs`.
