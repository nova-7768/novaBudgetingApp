# Code Overview — V0.1 BETA

- `index.html`: App shell, main card, Settings view, in-app report view, dialogs, and bottom dock.
- `theme.css`: Option D (Berry & Peach) variables (`--accent`, `--accent-2`, day states).
- `style.css`: Layout, frosted glass cards, swipe container, expandable rows, and print styles.
- `helpers.js`: `localStorage` wrapper (`budget_v01_`), UK date helpers, payday calculator, tax year helper, copy helper.
- `app.js`: State, calendar rendering, swipe/hold gestures, payslip net entry, tax-year totals, backup/restore, 3-second confirmation, and `sw.js` registration.
- `sw.js`: Cache-first offline service worker (`budget-v0.1`).
