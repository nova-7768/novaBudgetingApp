# Code Overview — V0.2 BETA

- `index.html`: Three-tab shell (`Home`, `Planned`, `Settings`), floating bottom dock, dialogs (`payslipDlg`, `dayDlg`, `pickDlg`, `confirmDlg`), and in-app report view.
- `theme.css`: Option D (Berry & Peach) variables (`--accent`, `--accent-2`, traffic-light pills, calendar day states).
- `style.css`: Frosted glass layout, progress bars, swipeable calendar, expandable totals, animations.
- `helpers.js`: `localStorage` wrapper (`budget_v02_`), UK date helpers, payday calculator (23 Dec rule), tax year helper, copy helper, HTML escaper.
- `app.js`: Safe-to-spend & left-to-save calculations, 4/5-week payslip handling, savings goals, 72-hour impulse pause, calendar gestures, tax-year totals, backup/restore, 3-second confirmation, `sw.js` registration.
- `sw.js`: Cache-first offline service worker (`budget-v0.2`).
