# Changelog

Versions follow `MAJOR.MINOR.PATCH`. Bump `version` in `package.json` for every release and add a line here.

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
