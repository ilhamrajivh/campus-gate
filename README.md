# Campus Gate — Student Admissions Intake & Enrollment Console

A registrar console for university admissions data entry: application intake,
document verification, merit lists, seat quota tracking and enrollment yield,
with every headline number reconciled against the underlying register.

> Demo workspace with fictional data. No real applicants, no real institution.

## Screenshots

| Dashboard | Applications |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Applications](docs/screenshots/applications.png) |

| Programs & Seats | Document Queue |
| --- | --- |
| ![Programs](docs/screenshots/programs.png) | ![Documents](docs/screenshots/documents.png) |

| Merit List | Import & Export |
| --- | --- |
| ![Merit](docs/screenshots/merit.png) | ![Import](docs/screenshots/import.png) |

| Login | Mobile |
| --- | --- |
| ![Login](docs/screenshots/login.png) | ![Mobile](docs/screenshots/mobile.png) |

## What it does

- **Dashboard** — 9,600 applications, 1,920 of 2,400 seats filled (480 remaining),
  27.5% acceptance rate, 72.7% enrollment yield, Rp14.15B in application fees and
  deposits, Rp8.39B in scholarships, an eight-stage pipeline, intake by program
  and month, and document verification totals.
- **Applications** — server-side search, status and program filters, pagination,
  and a detail view with the document checklist. Stage moves are guarded on the
  server: no skipping stages, no offer while documents are missing or rejected,
  no enrollment once a program's seats are full.
- **Programs & Seats** — eight programs with quota, fill rate, offered and
  waitlisted counts, merit cutoff and tuition per semester.
- **Document Queue** — 38,400 documents (four per application) worked in
  registrar order: missing first, then rejected, then pending.
- **Merit List** — per-program ranking by merit score, GPA weighted 40% and
  entrance score 60%.
- **Import** — messy CSV/XLSX intake with English and Indonesian headers
  (`nama lengkap`, `jurusan`, `tanggal daftar`, `ipk`, `skor tes`, `beasiswa`),
  mixed date formats, comma decimals and `Rp12.500.000` money. The report always
  reconciles: received = inserted + failed + duplicates, and re-importing the
  same file inserts nothing twice. Try `samples/messy-application-import.csv`
  (6 received = 3 inserted + 2 failed + 1 duplicate).
- **Export** — full register as CSV or XLSX, with formula-leading cells
  neutralized.
- **Roles & audit** — admin and operator demo accounts, every transition,
  import and reset written to the audit log, one-click demo reset (admin only).

## Seed data, reconciled

9,600 applications = 720 submitted + 960 pending docs + 1,440 under review +
960 waitlisted + 720 offered + 1,920 enrolled + 1,920 rejected + 960 withdrawn.
2,400 seats = 1,920 enrolled + 480 remaining, and no program is enrolled past
its quota. 38,400 documents = 33,819 verified + 3,041 pending + 960 missing +
580 rejected. Scholarships never exceed program tuition, and every stored merit
score equals its GPA/score formula. The test suite checks each of these
cross-footings against raw SQL, not just the API.

## Run it

Requires Node.js >= 22.5. No dependencies, no `npm install`.

```bash
node src/server.js
# Campus Gate running at http://localhost:4187
```

Demo accounts: `admin@demo.example` / `admin123` and
`operator@demo.example` / `operator123`.

## Test

```bash
node test/test.js
# 45 passed, 0 failed
```

## Stack

Node.js built-ins only (`node:http`, `node:sqlite`), a small hand-rolled XLSX
reader/writer, and vanilla HTML/CSS/JS. Data lives in `data/campusgate.db`
(created and seeded on first run).

## License

MIT
