# Jira Compass design contract

Read this before changing any interface. `test/design.test.mjs` enforces the parts marked (tested).

## Direction

A working tool that sits beside Jira. Quiet navy-tinted neutrals, one blue taken from the compass icon, and type and spacing doing the work that boxes and colour usually do. Light and dark follow the system setting, and both are designed.

Each view answers one question first:

- **Tickets:** how many of these are still open? Then why, then the tickets, then breakdowns.
- **Reports:** what do you want to write? One form, one result.

## Tokens

The values live in `src/index.css` and `tailwind.config.js` replaces Tailwind's theme with them, so `bg-blue-500` or `p-7` generates nothing. `content.js` and `help.html` cannot load that file and repeat the same hex values (tested).

| Token | Use |
|---|---|
| `page`, `surface`, `sunken`, `raised` | Background, panels and inputs, wells and hover, tooltips |
| `ink`, `muted` | Text, secondary text |
| `line`, `control` | Hairlines, input and button outlines (3:1) |
| `accent` | The primary button, the selected tab, progress. `accent-ink` for links |
| `danger`, `warn`, `ok` (+ `-soft`) | Status only, always beside an icon or a word |
| `bar`, `--viz-created`, `--viz-resolved` | Chart marks |

- **Contrast:** text 4.5:1, control outlines and chart marks 3:1, in both themes (tested).
- **Type:** 12, 14, 17, 20, 24, 29px (`text-xs` to `text-2xl`). System sans, plus system mono for ticket keys, JQL and logs. Weights 400 and 600.
- **Spacing:** 0, 4, 8, 12, 16, 20, 24, 32, 40, 44, 48, 64, 96px. 4–8px inside a group, 48px or more between sections.
- **Radius:** 4 (badges, inner), 8 (controls), 12 (panels). Inner radius = outer radius − padding.
- **Shadow:** only on things that float: the settings drawer, the Jira panel and its button.
- **Targets:** 32px high at least, 40px for inputs and primary buttons, 44px on touch.
- **Line length:** `max-w-prose` (65ch) on text and forms.
- **Motion:** 150ms for colour, 200ms for the drawer, off with `prefers-reduced-motion`.

## Components

One of each, in `src/components/ui.js` and `Tabs.js`. Extend these before writing a new one.

- `Button`: `primary` once per view, `secondary` for the rest, `ghost` in toolbars. `ConfirmButton` for anything that deletes or overwrites.
- `Field`: label above, hint or error below, wired to the control for screen readers. Errors belong here, not in a banner, when one field caused them.
- `Segmented` for one of a few, checkboxes for on/off, `Tabs` for places.
- `Alert` for a message with a cause and a next step. `EmptyState` says what will appear and offers a way to fill it.
- `BarList` for ranked amounts: name, number, then the bar. `.data-table` for tables, numbers right-aligned.

Every data view needs loading (a skeleton shaped like the result), empty, error, partial and success states.

## Not here

- Gradients, glass, glow, or a shadow on something that does not float.
- Raw hex, pixel or stock Tailwind colours in components (tested).
- Emoji as icons (tested). Icons are lucide at 16px (12px inside small text); an icon-only button needs a label.
- Coloured side stripes, pills above headings, dots that mark nothing.
- Rows of equal cards. Put the number that matters first and list the rest.
- Meaning carried by colour alone, and counts without their total.
- Numbers the AI wrote. Metrics are computed in code, and guesses are labelled as guesses.
