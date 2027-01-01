# Monthly Budget (V0.1 BETA)

A static, offline-capable monthly budgeting web app designed for Firefox on Android and GitHub Pages.

## What it does
- Tracks **monthly bills**, **yearly sinking bills** (split into a monthly slice), and **day-to-day spending** (mostly food).
- Lets you enter **actual net pay from your payslip** per month inside **Monthly summary** (falling back to your 4-week baseline if blank).
- Highlights paydays (last working day of the month; 23 December in December, adjusted off weekends), bill dates, and logged spend on the calendar.
- Keeps data in `localStorage` under `budget_v01_`, with JSON backup and restore in Settings.

## Upload to GitHub Pages
1. Extract the zip.
2. Upload all files to your repository root (or docs folder) and enable GitHub Pages.
3. Open in Firefox on Android. If you see an update banner, tap **Reload**.
