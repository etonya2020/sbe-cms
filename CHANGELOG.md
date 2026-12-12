# Changelog

Versions follow `MAJOR.MINOR.PATCH`. Bump `version` in `package.json` for every release and add a line here.

## 1.6.1 — Install with the organisation's own icon; the developer mark turns like a globe

- The developer icon files (32, 180, 512) were missing from this project's public/platform folder; they are back, so install, the tab icon and the fallback icon work.
- The page is now sent with the organisation's own icon, home-screen icon and install link already in place (when a logo has been saved in Setup), so "Install" and "Add to home screen" use their logo. Without a logo the developer icon is used.
- The developer mark before the system name keeps its picture and now turns round like the earth instead of orbiting.
- Install description no longer says "school".

## 1.6.0 — Table banking, M-Pesa payouts, banks, reminders

- Table banking groups inside the chama/SACCO: leaders per group, meetings with attendance and automatic fines, shares, social fund, loans with flat monthly interest and rollover, merry-go-round kitty, cash count at the close, void with reason, share-out with profit by shares less what is owed. New right: Table banking leader. Not posted to Accounts.
- M-Pesa: payouts (B2C) with a per-payment and a daily limit, one attempt per payout, lost answers kept as "unknown" and never re-sent; paybill/till link registration; balance query; RSA credential built in (no certificate tool needed).
- Banks: notification address for KCB (Buni IPN fields) and any bank with similar fields, kept raw; optional automatic credit marked unverified; CSV statement import verifies, posts or queues, never credits twice; optional address allow-list.
- SMS reminders for overdue loans (reviewed before sending, one a day per member) and receipt SMS; warning when no backup in 7 days; backups are now logged.
- Not tested against live Safaricom, KCB or Co-operative Bank. Co-operative Bank has no public notification format; its messages are read by field-name guessing and the statement import is the safe route.

## 1.5.0 — SACCO: shares, front and back office, dividends, backup and fresh start

- Share capital: price, minimum and most shares; bought only through receipts; share register, equity by member, certificate, refund and transfer through requests approved by a different person; shares count towards the loan limit if chosen.
- Front office: one-form member registration with KYC and next of kin, automatic first-payment split (fee, minimum shares, savings), member view, sequential receipt numbers, member numbers from 0001.
- Back office: SACCO manager right, approval of large withdrawals, dividends and interest on deposits on time-weighted averages with withholding tax (prepare, approve, post once), tax-paid-over record, closing a period (administrator-only reopen, logged), provisioning, daily summary, KYC register.
- Accounts: share capital (3050) and tax payable (2530) post automatically; no suspense.
- Data tools: full business or complete backup, restore by merge or replace in small parts, clear trial data by module (keeps setup, staff and chart), numbering restarts from 0001, all logged.
- Not built: posting of loan-loss provisions to Accounts; pushing backups to online storage by itself (the file is downloaded and kept by the owner).

## 1.4.1 — Cafe lock cannot be stopped by customers

- Replaced the lock script with `tools/install-station.ps1`: one-time install per computer; the helper runs as SYSTEM from a protected folder, key stored encrypted for the machine, disconnects the session (programs kept) when no session is open or the connection is lost. Not tested on real Windows here.

## 1.4.0 — Closing the limits: Accounts posting, M-Pesa checks, cafe lock

- Chama savings, loans, interest, fines, wallets and tills now post to Accounts automatically as balanced journals, with corrections instead of edits and a visible suspense account.
- M-Pesa agency: paste messages and import a statement to find missing, extra or differing transactions; the last message can be required to close a shift, and one message closes only one shift.
- Cyber cafe: each computer can be linked with its own key (stored only as a hash). A lock-screen page (/station/) shows locked or the running time and charge, and `tools/lock-helper.ps1` locks Windows when no session is open or the connection is lost. Not tested on a real Windows computer here.
- Not built: live M-Pesa balance from Safaricom (needs Daraja credentials).

## 1.3.0 — M-Pesa agency, cyber cafe, import from file

- M-Pesa agency: float and cash-drawer balances, deposits, withdrawals, airtime, bill payments, float bought and returned, banking, own commission tariff (estimates), commission received as income, shift open and blind close with variance posted as overage or shortage, daily and shift reports.
- Cyber cafe: rate card (per minute or hour, minimum, round-up), computers, timed sessions with a running charge, printing and other item sales, prepaid vouchers, reversals, daily report; income posts to the project and Accounts.
- Import from a file (CSV, tab-separated, JSON or pasted rows) for tenants, chama members, workers, household members and owners/directors/beneficiaries: columns matched by heading, preview, row-by-row checking with reasons for refused rows.
- Owner shares and fees outside 0 to 100 are now refused instead of being treated as 0.

## 1.2.0 — Chama banking, owners register, side businesses

- Chama: member wallet accounts; loans can be paid into the wallet or out to a different M-Pesa, paybill or bank account; deposits, withdrawals and member-to-member transfers; wallet paid out at exit.
- Chama: standing orders (weekly or monthly) from wallet or savings to another member's wallet or to M-Pesa, paybill or bank accounts, run on demand, logged, with failures recorded; outward orders join the payout file. No live bank or M-Pesa transfer.
- Chama: tellers (new right "Chama teller"), till sessions with float, cash in and out with receipts, count at close with variance, reports for wallets, standing orders and tills.
- Owners, directors, shareholders, partners, investors, landlords and beneficiaries register (shares capped at 100% per scope); private income put in as capital or owner loan with source, drawings and dividends, per-person statements and reports; rental owners' share-of-rent report with management fee.
- Rentals: per-tenant view lists every invoice and receipt for printing and opens agreements.
- Projects: M-Pesa agency, cyber cafe, grocery, hotel, transport and salon kinds; many more income and household expense categories.
- Supermarket and Hospitality modules offered in this edition, with Grocery/M-Pesa and Hotel plans.

## 1.1.1 — Friendlier home address

- Opening the bare address now explains that the system is running and links to the owner panel; browser tab title no longer says "attendance".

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
