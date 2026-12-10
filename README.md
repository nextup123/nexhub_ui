# Nextup company dashboard

The screens of the Nextup company hub: home, projects (robots on site, problems and solutions, site visits),
production (robots and their build stages), bug reports,
website enquiries, attendance, leave, calendar, people and your account. It runs on your own computer
and talks to the hub API (`nextup-hub-api`) on Render. Nothing here needs to be online.

React 18 + Vite 5. Needs Node 18 or newer.

## Run it

```bash
npm install
cp .env.example .env.local      # then put your Render address in it
npm run dev
```

`.env.local`:

```
VITE_HUB_URL=https://<your-service>.onrender.com
```

It opens on http://localhost:5174. Sign in with your hub account. The first time, with no accounts yet,
it shows **Set up the hub**: paste `SETUP_KEY` from Render → Environment to create the founder account.

`.env` works too. The file is read when `npm run dev` starts, so stop it (Ctrl+C) and start it again
after changing the address.

The server address is also shown under the **Sign in** button. Click it to change it (for example to
`http://localhost:4060` for a test hub); the last address that worked is remembered on this computer
until `VITE_HUB_URL` is changed.

**Render's free plan** puts the hub to sleep after about 15 minutes without use. The first visit then
takes up to a minute; the sign-in screen says it can't reach the hub and keeps trying until it wakes.

## Android app

The same screens as a phone app you can hand out as an APK, with the hub address built in and hidden.
See **ANDROID.md**.

## Without the Vite dev server

```bash
npm run build      # makes dist/
npm run preview    # serves dist/ on http://localhost:5174
```

`dist/` is plain files, so it can also be opened from any static file server on your network.
`VITE_HUB_URL` is read when building, so build again after changing it (or change the address on the
sign-in screen).

## Try it with sample data, no Render needed

In the `nextup-hub-api` folder: `SEED=1 node test/serve-fake.js` (an in-memory hub on port 4060 with a
sample company). Here: set `VITE_HUB_URL=http://localhost:4060` and `npm run dev`. Everyone's password
is `nextup-demo`:

| Sign in as | Role |
|---|---|
| `dhirendra@nextup.demo` | Founder |
| `meena@nextup.demo` | HR |
| `anil@nextup.demo`, `neha@nextup.demo`, `rohit@nextup.demo` | Lead (Production, Software, Sales) |
| `ravi@nextup.demo`, `imran@nextup.demo`, `pooja@nextup.demo`, `arjun@nextup.demo` | Employee |

## Clients and projects

- **Clients**: every company, with its projects, the robots on them (and the software each runs), the
  conveyors, SPMs and other equipment, and the people to talk to. Each client page has its own search.
- **Projects** in the menu lists every project grouped by client (or **All cards**), with its robots,
  equipment, open problems and last site visit. A new project picks its client, or types a new one.
- A project page shows its **robots** (with software version; update it with the ↻ button, or add a robot
  that was already on site before the hub) and its **equipment** (conveyor, SPM, gripper, vision…).
- When logging a problem, give the **error codes** (E131, AL-21), the part, the robot or equipment and the
  software version. Codes typed in the text are offered as chips. A **Seen before** box shows solved
  problems like it from every project, with their solution, while you type.
- Search finds error codes in any spelling: `e-131` finds `E131` and `E 131`.
- The big search box looks through every project at once: problems, causes, solutions, site-visit reports,
  notes, customers and robot serials. Solved problems come first, with their solution shown.
- A project page has **Overview** (robots, open problems, latest visits, details, team, history),
  **Problems**, **Site visits** and **Notes**, each with its own search.
- **Log a site visit**: the date, who went, what was done, and each problem found that day with how it
  was solved. **Log a problem** for anything found between visits; **Write the solution** when it is fixed.
- Leads and founders create projects, change the team and put robots from the build list on a project.

## Assets: a tag on every part (1.11)

Needs `nextup-hub-api` 1.11.0. Each project has an **Assets** tab: add the project's components (a panel,
the robot arm, the computer), then press **+ Part** on a component to take parts from the store (the stock
from the inventory app). Each part gets its own tag (`NX-000123-K`), or one tag for a lot of nuts or bolts.
Components can hold components (robot arm › joint J1 › motor, bolts). From the tab: **Bill of materials**
(Excel) and **Labels** (A4 sheet of QR labels to print and stick on).

**Assets** in the menu finds anything by its tag: type it, in any spelling, or scan a printed label and
press Enter. An asset's page shows where it is (project › panel › …), what is inside it and everything
that happened to it, and lets you edit, move (an assembly takes its parts along), return to the store
(the number goes back into the stock) or mark it faulty. Founders, leads and employees can do this;
deleting a tag made by mistake is for founders.

## Live updates and alerts

Pages update by themselves when anyone changes something (the dot next to the logo is green while connected).
New website enquiries and bug reports pop up for the roles that may see them; **Settings → Alerts** turns on
desktop notifications and, for founders, shows the Telegram set-up (chat id finder and a test).

## Super user

A secret account above Founder, set up on the hub's side with `SUPERUSER_EMAIL` and `SUPERUSER_PASSWORD`
(see the `nextup-hub-api` README). Sign in with it here like any account; it does not appear in **People**.

It also gets **Bulk import**: pick what you are adding (people, clients, projects, robots, equipment, past
problems), download the CSV template, fill it in Excel or Google Sheets, save as CSV, upload it (or paste
the rows), press **Check every row**, then **Import**. Rows with a problem can be downloaded to fix and
import again. New people's temporary passwords are shown once and can be downloaded as CSV.

## What each role sees

The menu only shows what your role allows; the hub checks the same rules on every request
(`src/permissions.js` in `nextup-hub-api`). **Settings → What your role can do** lists them for
whoever is signed in.

## Files

- `src/api.js`: talks to the hub (sign-in token, server address)
- `src/native.js`, `android/`, `ANDROID.md`: the Android app
- `src/App.jsx`: menu and pages; `src/Login.jsx`: sign-in, setup, change password
- `src/pages/`: one file per page (`Projects.jsx` for projects, problems, site visits and search,
  `Clients.jsx`, `Import.jsx` for the bulk import, `Reimbursements.jsx` for expense claims)
- `src/hrPolicy.jsx`: HR's policy panel (leave rules, comp off, work week, holidays, reimbursement settings)
- `src/records.jsx`: error codes, "seen before", equipment kinds, robot software forms
- `src/ui.jsx`: icons, avatars, dates (always in the company's time zone)
- `src/styles.css`, `src/app.css`: same fonts and logo blue as the website, softer contrast, light and dark

### Assets page (1.12)
The Assets page opens on the **Store**: every inventory item, from every group, with how many are in the store and how many are out in projects.
Tick the items you need and press **Assign to project**. Pick the project (and optionally a component, or a new one), set how many of each, and assign.
A project's Assets tab has the same **Assign from store** button. **Find a tag** opens any tag, typed or scanned.

## Print on the phone (1.19.2, app 1.7.2)

- In the app, **Print form (PDF)** on a claim opens Android's own print screen (any printer, or Save as PDF) instead of handing the file to whichever PDF viewer the phone has. Some viewers showed blank pages with a spinner. A copy still goes to Downloads. In a browser it downloads as before.

## Fix (1.19.1, app 1.7.1)

- Print form (PDF) and the bill downloads on claims failed with "Cannot convert undefined or null to object". Downloads now work when no filters are passed.

## Security (1.19, needs hub API 1.18; app 1.7.0)

- Built pages and the Android app carry a Content-Security-Policy: only the app's own scripts run (the theme
  snippet in index.html is allowed by its hash, computed at build time in vite.config.js), no plugins, no frames.
  `npm run dev` has none (the dev server needs inline scripts).
- Ticket photos load through the signed-in client (`client.image`, `PhotoImg` in tickets.jsx): the hub no longer
  serves them to a bare link. "Open full size" became "Save full size".
- Settings → Security: "Sign out on all other devices" for everyone; the security log (sign-ins, wrong
  passwords, lock-outs, changes to people) with an "Only warnings" filter for founders, HR and the super user.
- App: notifications are private on the lock screen (a locked phone shows "Nextup hub: New update").

## Departments on tickets, HR policy, reimbursements (1.18, needs hub API 1.17; app 1.6.0)

- **Tickets**: in **People** on a ticket, each team member gets a department (Software, Electrical, Mechanical…).
  Tasks are grouped by department; members see only their department's tasks (plus general ones and their own)
  and move only their own tasks, or take an open one of their department. The person in charge sees a crown
  ("You are in charge"), changes the status, builds tasks and the team, and presses **Ask for status** (a whole
  department, or everyone with an open task) or **Ask … for an update** on one task. Updates can be posted for one
  department only. Members press **Ask for approval** when their part is done.
- **Leave › HR policy** (HR, founders): leave types and their rules, comp off, work week and office hours,
  holidays, bike rate and expense categories. Everyone else sees **Leave policy** (read-only). Leave cards show
  each type's rule; half days ask for morning or afternoon. A **Comp off** card lists credits; HR adds or
  removes one there.
- **Reimbursements** (menu, People group): **New claim** opens the expense form (as on paper: employee details,
  expenses, bike trips at the company rate, advance, documents, declaration, bill photos). It saves as you type;
  **Send to HR** when done. HR has **To decide** and **All claims** with totals (approved, reimbursed, still due),
  approves (maybe less, with a reason) or rejects with a reason, and records payments. Approved claims have
  **Print form (PDF)**: the filled-in form to sign. Leads see their team's claims under **My team**.

## Lead powers and HR (1.14, needs hub API 1.13)

- **People › edit an employee › Give lead powers.** For someone who leads a team but stays an Employee: they get
  everything a lead can do (create projects, clients, production, assets, their team's attendance and leave)
  until you press **Take back lead powers**. They show a green **+ Lead powers** tag next to their role.
  Only founders, HR and the super user see this button.
- **HR now has every power a founder has** (projects, clients, production, enquiries, bugs, deletes, adding founders).

## Tickets, task lists, bug assignment, adding to the store (1.16, needs hub API 1.15)

- **Events are now Tickets** (menu and phone tabs). **New ticket** on the Tickets page raises one about a robot,
  project, equipment, tagged asset, store item, client, or nothing in particular. Robots on **Production** have
  **Raise a ticket** and a "Tickets on this robot" card; assets and project robots/equipment have ticket buttons too.
- Tabs: **For you** (notifications, bugs included), **My tickets**, **Needs someone** (founders, HR, leads),
  **Raised by me**, **All open**, **Done**, with search and an "About" filter.
- On a ticket, a manager presses **Assign** to choose the person in charge and the team under them. The task list
  shows progress; each task has a status (pending, in progress, on hold, waiting approval, done, not done), a note
  and its own history.
- **Bug reports › Assign to someone** picks who fixes it and helpers, with a note. The bug's history shows every
  hand-over, status change and comment. **Given to me** filters your bugs; the menu badge counts them.
- **Assets › Add to store** and **Import CSV**: the inventory app's add-item form (group, name, quantity, unit,
  more details, "Add, then another") and its CSV import with a dry run. Click an item to stock in/out, edit,
  see its history or delete it.

## Project events, interns, deleting people (1.15, needs hub API 1.14)

- **Events** (new in the menu, and an **Events** tab on every project). Raise an event (commissioning, problem,
  repair, service, installation, inspection, training, or your own type), name the person in charge, assign people,
  and post updates with photos. **Tag someone** notifies a person or a whole department. Photos are made small on
  the phone or computer before they are sent. **Events › For you** lists what was sent to you; opening an event
  marks it read. The event page shows only status, who is on it, the box to post, and the timeline; the rest is
  under **Details**.
- Whoever raised an event and the person in charge can assign people (leads, founders and HR always can).
- **Founders** see "Always present" instead of check-in; leave works as before.
- **People › edit › Delete** deletes a person for good after you type their full name (founders, HR, super user).
  **Deleted people** at the bottom of People lists them. Switching an account off is still the undoable option.
- New role **Intern** in the role list.


## Office Wi-Fi and location check-in (1.20, needs hub API 1.19, app 1.8.0)

- The Today card checks whether this device is on the office Wi-Fi. On it, Office check-in works as before.
  Off it, the card switches to Customer site and the phone shares its location with the check-in.
- HR: Attendance → **Office Wi-Fi and places**. Stand in the office on its Wi-Fi (mobile data off), press
  "Add this as office Wi-Fi", Save. Add the office and customer sites as places ("Add where I am now", or paste
  "18.5204, 73.8567" from Google Maps).
- The board and month grid show how each day was checked in (Office Wi-Fi / GPS · at Kumar Pharma), with a map link
  and a red "Check" when a location was far from every place or not accurate.
- Location needs a secure page: it works in the Android app, on https, and on http://localhost, but not when the
  dashboard is opened as http://192.168.x.x from another computer (office check-in by Wi-Fi still works there).
