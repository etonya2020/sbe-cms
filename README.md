# Small Business Enterprise and Chama Management System (SBE-CMS)

One system for a chama, a small business, a landlord and a household: **Chama** (members, contributions, loans, fines, meetings with attendance and minutes), **Rental**, **Projects** (farm, poultry, trading, any project, with budget planner and layouts), **casual-worker day sheets**, **expenses, petty cash, procurement, assets, income**, **integrated Accounts**, and money ploughed from one project into another or into the household.
Runs on **Cloudflare Workers + D1** and deploys from **GitHub** to your own domain (for example `business.ettylinks-tech.co.ke`). Version: see `package.json` and `CHANGELOG.md`.

Developed by: ettylinks.dev@gmail.com | Contact: +254786317916 / +254726960303

## What is in the box

```
source/        the app, split into numbered files (00-head.html has the styles and page frame; 10-50 are the logic)
scripts/       build.mjs joins source/ into public/index.html
public/        what the browser gets: index.html (built), shim.js (talks to the API), favicon.svg
public/platform/  the owner control panel (add and manage client organisations)
src/worker.js  the API: sign-in, access rules per role, database, backups
migrations/    D1 database tables
test/          server tests (npm test) and a local preview server
.github/       GitHub Actions: test on every push, deploy on main
```

Work on `source/`, then `npm run build`. Never edit `public/index.html` by hand; it is rebuilt each time.

## Try it on your own computer first (no Cloudflare, no internet)

Two ways, both work offline (PDF and Excel export need internet once, to fetch their libraries; CSV always works):

**A. One file, nothing to install.** Open `dist/sbe-standalone.html` in Chrome or Edge (double-click it). Create the developer password, then restore your STAS backup under Security. Everything is stored in that browser on that computer. It is for trying the screens and reports; sign-in is checked inside the page, GPS may be blocked on a file, and storage is limited to about 5 MB.

**B. Local server (closest to the real thing).** Install Node.js 22.13 or newer from nodejs.org, then double-click `start.bat` (Windows) or `start.command` (Mac) or run `sh start.sh` (Linux). Open http://localhost:8787 in Chrome or Edge. This runs the same server code as Cloudflare with the database in `local-data/attendance.sqlite`, so role rules, the server clock check and GPS (on localhost) behave as they will online. The setup key is `local-key` unless you set `SETUP_KEY` first. Delete the `local-data` folder to start again.

## Deploy (about 15 minutes)

You need a free Cloudflare account, a GitHub account and Node 22 (nodejs.org).

### 1. Put the code on GitHub
```
git init            # skip if you unzipped the version that already has .git
git add . && git commit -m "Small Business Enterprise and Chama Management System 1.0.0"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/sbe-cms.git
git push -u origin main
```
Create the empty repository on github.com first. Keep it **private**: it will hold your organisation's setup.

### 2. Create the Cloudflare database
```
npm install
npx wrangler login
npx wrangler d1 create sbe-cms-db
```
Copy the `database_id` it prints into `wrangler.toml` (replace `REPLACE_WITH_YOUR_D1_DATABASE_ID`), commit and push.

### 3. First deploy and the setup key
```
npm run deploy
npx wrangler secret put SETUP_KEY
```
Type a long private phrase when asked. It is needed once, to create the platform password. The deploy prints your address, `https://sbe-cms.YOUR-SUBDOMAIN.workers.dev`. Add your own domain under Workers & Pages > your Worker > Settings > Domains.

### 4. Automatic deploys from GitHub
In the GitHub repository open Settings > Secrets and variables > Actions and add:

- `CLOUDFLARE_API_TOKEN`: create at dash.cloudflare.com > My Profile > API Tokens, using the "Edit Cloudflare Workers" template, then add the permission Account > D1 > Edit.
- `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page.

From now on every push to `main` runs the tests, applies database changes and deploys. Pull requests only run the tests.
(Alternative: in Cloudflare choose Workers & Pages > Create > Import a repository, build command `npm run build`, deploy command `npx wrangler deploy`.)

### 5. Platform password and your first client
1. Open `https://YOUR-ADDRESS/platform/`. Enter the `SETUP_KEY` and choose a platform password (10+ characters). Only you have this.
2. **Add organisation**: name, short name, optional employee limit and paid-until date, brand colours, and optionally a developer password (otherwise one is made). The **developer password** appears once. Send the client their address (`/c/<short-name>/`), the username `developer` and that password.
3. If a client loses the developer password, open **Developer password** on their row and set a new one. This is the only place it is changed; the client's own system cannot reset it.

### 6. First sign-in (per client)
1. Open the client's address and sign in as `developer` with the password from the owner panel.
2. Go to **Security > Restore from file** and upload your STAS backup (or a backup from this system).
3. Go to **Clock stations** and register the entrance tablet (see below), then **System setup**: organisation name, working hours, expected start time and grace period, leave allowances, statutory rates, and your work sites for GPS.
4. Staff open the address, choose **Staff and administrator sign-in**, then **First time here?**, enter their username and staff number, and pick a password.

## Face recognition
1. **Clock stations > settings:** tick **Face recognition with the station camera** and Save. Keep **Take a small photo with every clock** on: a printed photo can fool a camera, so use face clocking at a supervised entrance.
2. **Enrol:** under **Clock methods by employee**, press **Enrol face** beside a person (they must be there and agree; tick the consent box). Use the camera or **Use photo files** (a clear front-facing photo, good light). Staff can also enrol themselves under **My clock methods** on their phone.
3. **Clock:** at the station choose Clock in / Break / Clock out, then **Face**, and look at the camera. After a miss three times the screen suggests PIN or badge.
- Only numbers describing the face are stored (128 per sample), never the picture, and they stay on the server: they are not in backups and are not readable by the app.
- The face tool (about 1.5 MB) and models (about 7 MB) load from jsDelivr the first time a device uses them, then stay cached. To avoid the internet at the gate, put the model files from `@vladmandic/face-api@1.7.12/model/` in `public/models/face/` and push.
- Biometric data is sensitive personal data under the Kenya Data Protection Act 2019 and similar laws. Get written consent, say how it is used, keep a way to withdraw it, and take any registration or impact-assessment steps your law requires. This is not legal advice.
- Accuracy varies with light, camera and people; try Normal first, then Strict if look-alikes are accepted or Relaxed if people are turned away.

## Logo, colours and payslip sizes
- **Logo and colours:** sign in as the client's `developer` (or an administrator), open **System setup**, section **Look and logo**. Choose logo file, pick a theme or colours, **Save setup**. Anything above about 360 px is shrunk; PNG with a transparent background works best.
- **Payslips:** Payroll, then **Payslip** on a person. Switch between **A4 page** and **Receipt (80 mm)**, then Print or Download PDF. The buttons **All payslips A4 (PDF)** and **All payslips receipt (PDF)** make a file for the whole list. For a receipt printer, choose it in the browser's print window; the page size is already set to 80 mm.

## Staff welfare
Open **Welfare** in the menu. An administrator opens *Rules and setup*, chooses the treasurer, the contribution amount (optionally per relationship), the relationships allowed, days to pay and the waiting period, and switches the scheme on.

- **Joining:** staff use *My welfare*; adding a beneficiary enrols them. The treasurer or HR can also enrol anyone under *Members*.
- **A bereavement:** the treasurer or HR chooses *Record a bereavement*, picks the member and the relative, and every other active member is charged. The treasurer records payments, then the payout to the bereaved member.
- **Salary deduction:** members can opt in, or the treasurer schedules it per contribution or for everyone unpaid. It appears on the payslip and is marked paid when that payroll is finalised.
- **Friends:** on an occasion, *Receive from a friend* records a gift from someone who is not a member. It counts towards what the treasurer holds and pays out, and has its own report.
- **Control:** deactivate, remove (with a reason) or reinstate members; beneficiaries can be added, edited and removed; defaulters are flagged.
- **Reports:** under Reports (eleven welfare reports). Members see only their own rows, rules and occasions.
- The treasurer needs no HR rights, but only HR and administrators can change the rules. Contributions are recorded, not collected online: no payment gateway is included.

## Individual rights
Packages decide which functions a client has; roles decide the default access; **special rights** give one person more. An administrator ticks them on the employee form (Employees > Edit > Special rights): employees and departments, everyone's attendance, all leave, payroll, reports, audit log, welfare officer. A right opens a function only if it is in the client's package. Rights take effect at the next page load. Only administrators can grant them; the employees right cannot change roles, rights or passwords.

## Packages and billing
Open `/platform/`, then **Packages and prices**. Tick the functions each package includes, set the price (per organisation or per employee, monthly or yearly) and write your payment instructions (for example the Paybill number); they print on invoices. Assign a package when adding or editing an organisation. To customise one client, tick *Choose this organisation's functions by hand*; price and period can also be overridden for that client only.

- Closed functions are refused by the server and hidden in the app. If the clock station is off, staff land on the sign-in page.
- Approvals need Leave, and Face needs the Clock station; ticking one adds the other.
- Reports are hidden when off, but the underlying attendance data stays readable because the dashboard uses it.
- **Record payment** adds the paid periods to the paid-until date; after that date the organisation is paused. **Invoice** opens a printable page.
- There is no online payment gateway; you collect payment and record it.
- Existing organisations without a package keep every function. No database change is needed to update.

## Running several clients
- **One code, one deploy.** Push to `main`; GitHub Actions tests, applies database changes and deploys. Every client has the new version at once. Data is never touched by a deploy.
- **Addresses.** Default `/c/<short-name>/`. For a client's own address (for example `attendance.client.co.ke`): add that domain to the Worker in Cloudflare (Settings > Domains & Routes; the domain must be on Cloudflare), then enter it under Edit for that organisation. Both addresses work.
- **Control.** Pause (for example unpaid), set a paid-until date (access stops after it), cap the number of employees, set a new developer password if a client loses theirs, download a client's backup before any big change.
- **Separation.** Clients cannot see each other. Their staff numbers, usernames and PINs may repeat. Backups from the owner panel leave out passwords for clock secrets; the owner panel itself needs the platform password.
- **Limits are shared.** The free plan's 100,000 requests a day and CPU limits cover all clients together. With more than a few small clients use Workers Paid (about US$5 a month for everyone).
- **Upgrading from 1.x.** The migration moves existing data into the organisation `main`: open `/c/main/`. Its developer password stays. To change it, use Developer password in the owner panel.

## Clock station (the first screen)

The address opens on a clock station: four big buttons (Clock in, Break out, Break in, Clock out). Staff tap one, identify themselves, see a short confirmation, and the screen clears for the next person. A link in the corner leads to staff and administrator sign-in, and the sign-in page links back.

**Set up a station** (a tablet or computer at each entrance): sign in as an administrator, open **Clock stations**, choose **Register this device as a clock station**, then **Open the clock station**. Put the browser in full screen (F11, or "Add to Home screen" on a tablet). A device that has not been registered cannot clock anyone.

**Ways to identify**
- **PIN:** six digits, created by HR (Clock stations > Create PIN, shown once) or by the employee (Clock portal > My clock methods). Wrong guesses lock the station for a few minutes.
- **Badge:** each employee has a QR code (Clock stations > Badge, or print a whole department). A USB barcode/QR scanner works like a keyboard and needs no setup. A camera works where the browser supports QR detection (Chrome and Edge on Android, ChromeOS and macOS); other browsers fetch a small decoder from a CDN. Lost badge: **Replace badge** makes the old one stop working at once.
- **Fingerprint or face:** done with passkeys, the same fingerprint and face unlock people already use on their phone. The employee adds their phone (or a fingerprint security key) once under My clock methods. At the station they choose Fingerprint or face and approve on their phone; it also lets them sign in to their own portal without a password. Note: the built-in fingerprint reader of a shared tablet cannot tell staff apart (it only knows that someone enrolled on that tablet is present), so use phones or personal security keys for this.
- **Fingerprint or face machines:** wall terminals that identify people themselves can be registered as a *trusted terminal*. A small bridge program sends each punch to `POST /api/kiosk/punch` with the header `x-station: <token>` and body `{"action":"in","method":"code","cred":"SSR-041"}`. Actions are `in`, `out`, `bstart`, `bend`. Every machine brand speaks its own protocol, so the bridge is written per brand.

**Not included:** recognising faces from a plain camera. That needs a face model downloaded to each station and careful tuning against look-alikes and photos of faces, so it was left out rather than shipped half-trusted. The optional photo with each clock gives HR a picture to check if a punch is questioned.

**Settings** (Clock stations page): which methods are on, photo at each clock, seconds the confirmation stays, and the time zone offset (Kenya is 180 minutes).

## GPS
The address is HTTPS, so phones can share their location. Staff are asked once. Add work sites in System setup (one per line: `Main gate | latitude | longitude | radius in metres`). Every punch is marked On site, Off site or No fix. Tick "Require a location fix" only after you have tested on real phones.

## What the server enforces
- Sign-in is checked on the server; passwords are salted PBKDF2 hashes and never sent back to browsers. Eight wrong tries lock that username for 10 minutes.
- Employees can only read and write their own attendance and leave. Supervisors see everyone's attendance and leave and can decide leave. HR and administrators manage people, departments, pay and backups. Only the developer opens System setup and holds the developer password.
- A staff clock-in, break or clock-out is refused if its time is more than 5 minutes away from the server's clock, so phone clocks cannot be used to back-date punches. HR can still enter or correct records manually (they are written to the audit log).
- Deactivating an employee ends their access at once.
- Clock stations hold no staff data. PINs and badges are verified on the server and stored only as keyed hashes; they are left out of backups, so after restoring into a new deployment PINs are set again and badges reprinted.
- If the free Workers plan reports CPU limit errors at sign-in (password hashing is deliberate work), switch to Workers Paid.
- Backups (Security > Download backup) contain password hashes: keep the file private.

## Costs and limits
The free Workers plan allows 100,000 requests a day. Each open page checks for changes every 6 seconds while visible (pages that are hidden or signed out stop). That suits about 10 people with the app open at once. For more, raise `POLL_MS` in `public/shim.js` or move to Workers Paid (about US$5 a month). D1's free tier is far above what a staff of a few hundred needs.

## Developing further
- `npm run dev` runs the real stack locally with Wrangler (open http://localhost:8787/platform/ then `/c/<name>/`; some browsers refuse sign-in cookies on plain http, Chrome and Edge are fine).
- `npm test` runs the server tests (needs Node 22.13+). `node test/dev-server.mjs` starts a throwaway in-memory preview on http://localhost:8787.
- Data is stored as documents in one table (`docs`), grouped by collection: `settings, departments, staff, auth, payroll, runs, leaves, attendance, audit`. Access rules per collection live in `checkWrite` and `mayRead` in `src/worker.js`. A new collection needs to be added to `COLS` and given rules.
- Database changes: add `migrations/0003_something.sql`; deployment applies it.
- Releases: bump `version` in `package.json`, add a line to `CHANGELOG.md`, push to `main`.
- Ideas for next versions: installable phone app (PWA), email/SMS notices for leave decisions, push updates instead of polling (Durable Objects), photo capture at clock-in, per-department work sites.

## Known limits
- PDF and Excel exports load their libraries from a public CDN, so they need internet access.
- Payslip PDFs and Excel files were checked with test stand-ins for those libraries; open one real file of each after your first deploy.
- Statutory rates (PAYE bands, NSSF, SHIF, housing levy) are editable in System setup and must be checked against current KRA, NSSF and SHA notices.
- Receipt payslips were checked on screen and with a stand-in for the PDF library (page width 80 mm, logo placed). Print one on your real receipt printer and one A4 PDF after the first deploy, and adjust margins if your printer needs it.
- Face recognition: the server, enrolment and station screens were tested with a stand-in for the face library. The real library, its models, accuracy and camera behaviour on your devices are untested; trial with a few staff first. There is no liveness check, so a photo held to the camera may be accepted.
- Multi-client mode (version 2) passed the local tests (143 server checks and a browser run: owner panel, two clients, pause, unknown address). Custom client addresses and the `/c/*` route rule on real Cloudflare are untested until your first deploy.
- Wrangler itself could not be run where this package was built, so the first `npm run deploy` is the first real Cloudflare run. The Worker code was tested against a local SQLite stand-in for D1.

## Numbers, duplicates and passwords
- **Automatic numbers.** Staff numbers (SSR-001, SSR-002 ...) and department codes (DEP-001 ...) are issued by the server when a record is added. Change the prefixes, and number older records, under Security > Numbering. The staff number appears in payroll, payslips, welfare and reports.
- **No duplicates.** Usernames, staff numbers, departments, and the same employee name in one department are refused. No two accounts may share a password. Because of that rule, a person who picks a password already in use is told so; this is what was asked for, and it does tell that person that someone else uses that password.
- **Forgot or change password.** On the sign-in page, enter your username. Forgot password goes to HR as a request (Security shows it); HR gives a temporary password. Change password needs the current password.
- **Developer password.** Set and reset at the platform control panel only.
- **Bulk welfare enrolment.** Welfare > Members > Enrol members: tick all or some staff. They can then add their beneficiaries themselves.

## Email for password reset (platform)
The platform sign-in page has **Forgot password?**. It emails a one-time link, valid for 30 minutes, to the developer's own address. It uses Cloudflare Email Routing, which is free:
1. Cloudflare dashboard > your domain (for example ettylinks-tech.co.ke) > **Email** > **Email Routing** > Enable. Cloudflare adds its mail records for you.
2. On the same page, **Destination addresses** > add the developer's email and click the link Cloudflare sends there. Only verified addresses can receive.
3. In GitHub open `wrangler.toml` and add these lines (they are in the file as comments; do not overwrite your real `database_id`):
```
[[send_email]]
name = "SEND_EMAIL"

[vars]
OWNER_EMAIL = "ettylinks.dev@gmail.com"
MAIL_FROM = "noreply@ettylinks-tech.co.ke"
```
Commit. The next deploy switches it on. Until then the page says email is not switched on and offers the setup key, which still resets the platform password.

For everyone else, a forgotten password goes to **HR or the System Administrator**: the person enters their username under Forgot password, and Security shows the request so a temporary password can be given.

## Department numbers
Departments are numbered automatically: Accounts becomes DEP-001, then the next in alphabetical order, and every new department continues from the last number. Prefixes are under Security > Numbering.

## Security patrol and incidents (2.9.0)

Turn on the *Security patrol and incidents* function for the organisation (Packages tab). Then under **Patrol and incidents → Team and rules** choose the departments and people on patrol, under **Patrol points** add each point and print its QR label, and guards start duty from their phone and punch at every point. Reports are on the Reports page (names start with *Patrol:*).

## School academics (2.11.0)

Turn on the *School academics* function for the organisation (Packages tab). Under **Academics → Setup** tick the teaching departments (and name any academic heads), then add **Subjects**, **Classes and students** and the weekly **Timetable**. Teachers then report each lesson, take roll call, record syllabus coverage and enter marks from their own **Academics** page. Reports are on the Reports page (names start with *School:*).

### Results, report cards and the portal (2.12.0)

In **Academics → Setup** hide departments that never teach, list the clubs/games/awards, enter the principal's name and the terms. Give each class a **stream code** under **Classes and students**. Teachers set assessments (tick *Release* to show the marks to parents), enter marks, and the head opens **Results and report cards** to print them and **Release** the term. Parents open `https://<your-address>/portal/?c=<slug>` (shown in Setup) and type the admission number and stream code. A teacher's TSC number is recorded on the employee form by ticking *This person is a teacher*.

## Bulk SMS — 2.16.0

Switch on the Bulk SMS package, give the right "Messaging (SMS)" to the people who may send, and have the system administrator open **SMS, Setup**.

- **Africa's Talking:** create an account at africastalking.com, load credit, paste the username and API key (and a registered sender name if you have one). Use the username `sandbox` with Sandbox ticked to test free.
- **Your own GSM line (Android phone + SIM):** install an SMS gateway app such as SMS Gateway for Android (sms-gate.app) on a phone with airtime, keep it charged and online, then paste the gateway address, username and password it shows. Cloud system: use the app's cloud mode (`https://api.sms-gate.app/3rdparty/v1/messages`). Office server working offline: use the phone's local mode (`http://<phone-ip>:8080/messages`, same Wi-Fi). Set it up on each system you send from; settings are not synced because they hold passwords.
- A direct USB GSM modem on the office server is not included: it would need extra software on the Windows computer. The phone gateway does the same job without it.

Sending is capped each day (default 1000 SMS, set in Setup). Messages cannot be recalled. Costs are charged by the SMS service or your phone network, not by this system.

## Discipline, sick bay, exams and promotion — 2.15.0

Switch on the packages Discipline and guidance and Sick bay and health, and give the rights "Discipline and guidance" and "School nurse (sick bay)" to the right staff. Both pages are private: class teachers and the parent portal never see them. Exam papers are set in Academics, Exams; the promotion list is in Reports (School: year-end promotion list).

## School fees — 2.14.0

Give the bursar the right "Bursar (school fees)" and switch on the School fees package. Set the school terms in Academics first. In Fees: add the Fee structure for each term and level, receive payments (receipt prints at once), watch Balances and arrears, and print reminders. Recorded entries cannot be changed; void with a reason instead. At year end press "Carry balances" to bring each balance into the new year.

## Organisation server (local copy with two-way sync) — 2.13.0

Use this when the internet is unreliable, or you want your own full copy of the data in the office.

**One-time setup on the office computer (Windows)**
1. Install Node.js 22.13 or newer from nodejs.org (the normal installer). Copy this project folder onto the computer.
2. In the cloud system, open **Security → Local server → Create sync key** and copy the key (it is shown once).
3. Double-click **`start-server.bat`**. Windows may ask to allow network access: allow it for private networks. A page opens at `http://localhost:8787/local/`.
4. On that page enter the cloud address (for example `https://attendance.ettylinks-tech.co.ke`), the organisation's short name and the sync key, then **Save and sync**. The first sync copies everything down.
5. Staff on the office network open `http://<server computer's address>:8787/` (for example `http://192.168.1.20:8787/`) and sign in with their usual username and password. Leave the window running; set Windows not to sleep.

**How sync behaves**
- Every minute the server pulls the cloud's changes, then sends its own. With no internet it just keeps working and catches up on its own when the connection returns. The status page shows the last successful sync.
- A record changed in both places while apart keeps the **later** change; the other copy is saved (cloud: Security page; local: database table `localconf`). Use one place at a time for the same record if you can.
- Station devices, face data and photos are not copied. Clock stations should be registered on the system they use.
- Use **one** local server per organisation.

**Backups**: a full backup file is written daily into `local-data\backups` (last 30 kept). Restore with `node local/restore.mjs local-data\backups\<file>`, then the sync sends it to the cloud. If the cloud is ever lost, open the status page and press **Send everything here to the cloud**.

**Limits to know**: browsers only allow GPS and the camera on `https://` pages or `localhost`, so on the office network address (plain `http://`) phone GPS clocking, QR scanning and fingerprint sign-in will not work; PIN, code and typed entry still do. Use the cloud address for those while the internet is up. The server computer must be kept on, backed up (copy `local-data` to a second drive or USB regularly), and have a correct clock.
