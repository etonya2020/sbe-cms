# Changelog

Versions follow `MAJOR.MINOR.PATCH`. Bump `version` in `package.json` for every release and add a line here.

## 1.1.0 — Chama: saving schedules, dividends, beneficiary payouts and transfers

- Daily, weekly or monthly saving for the group or for each member; dues for a month are the amount times the saving days in it (counted from the join date).
- Dividends: choose period, amount and weights for average savings, contributions paid, meetings attended, time as a member and equal share; minimum months and "leave out members in arrears"; draft, post once, added to savings or put on the payout list; report "Chama: dividends paid".
- Exits: kind (resigned, deceased, removed), and payout to beneficiaries by their percentages; new "Transfer membership" moves all savings to another member; report "Chama: member exits and transfers".
- Chama meetings screen no longer needs a page reload after Calculate/Save dialogs.

## 1.0.0 — First release of the Small Business Enterprise and Chama Management System

- Separate product built from the Attendance and Resource MIS engine 2.38.0: its own name, database (`sbe-cms-db`), Worker (`sbe-cms`) and plans.
- `EDITION = "sbe"` (wrangler.toml) limits the package list to: clock and attendance, leave, payroll, stores, procurement, assets, accounts, projects and household, rental, chama, SMS, reports and audit.
- Plans: Chama / Savings group; Small business and projects; Landlord / rental; Farm and household; Complete.

Developed by: ettylinks.dev@gmail.com | Contact: +254786317916 / +254726960303
