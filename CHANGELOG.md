# Changelog

Versions follow `MAJOR.MINOR.PATCH`. Bump `version` in `package.json` for every release and add a line here.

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
