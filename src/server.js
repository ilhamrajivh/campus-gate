'use strict';
// Campus Gate — Student Admissions Intake & Enrollment Console (local demo, fictional data)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { writeXlsx, readXlsx } = require('./xlsx');

const PORT = process.env.PORT || 4187;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'campusgate.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,name TEXT,role TEXT,pass TEXT);
CREATE TABLE IF NOT EXISTS programs(id INTEGER PRIMARY KEY,code TEXT UNIQUE,name TEXT,faculty TEXT,seats INTEGER,tuition INTEGER,cutoff REAL);
CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY,code TEXT UNIQUE,applicant TEXT,email TEXT,program_id INTEGER,campus TEXT,channel TEXT,submitted_date TEXT,decision_date TEXT,gpa REAL,entrance_score REAL,merit REAL,scholarship INTEGER DEFAULT 0,fee_paid INTEGER DEFAULT 0,deposit_paid INTEGER DEFAULT 0,status TEXT,reviewer TEXT,flag TEXT DEFAULT '',deleted_at TEXT);
CREATE TABLE IF NOT EXISTS documents(id INTEGER PRIMARY KEY,application_id INTEGER,name TEXT,status TEXT,received_date TEXT,note TEXT);
CREATE TABLE IF NOT EXISTS audit_logs(id INTEGER PRIMARY KEY,user_email TEXT,action TEXT,detail TEXT,created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_app_status ON applications(status,program_id);
CREATE INDEX IF NOT EXISTS idx_app_submitted ON applications(submitted_date);
CREATE INDEX IF NOT EXISTS idx_doc_status ON documents(status);`);

const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const now = () => new Date().toISOString();
const TODAY = '2027-01-01';
const audit = (email, action, detail) => db.prepare('INSERT INTO audit_logs(user_email,action,detail,created_at) VALUES(?,?,?,?)').run(email || '-', action, detail, now());
function parseDate(raw) {
  const s = String(raw ?? '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000).toISOString().slice(0, 10);
  return null;
}
function parseMoney(raw) {
  if (typeof raw === 'number') return Math.round(raw);
  let s = String(raw ?? '').trim().replace(/rp\.?/i, '').replace(/\s/g, '');
  if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const n = Number(s); return Number.isFinite(n) ? Math.round(n) : null;
}
function parseScore(raw, max) {
  if (typeof raw === 'number') return raw >= 0 && raw <= max ? Math.round(raw * 100) / 100 : null;
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null;
}
const addDays = (date, days) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const meritOf = (gpa, score) => Math.round((gpa / 4 * 40 + score / 100 * 60) * 100) / 100;

// ---------- deterministic seed ----------
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// seats total 2,400; applications total 9,600; enrolled total 1,920 (never above seats per program)
const PROGRAMS = [
  { code: 'CS', name: 'Computer Science', faculty: 'Engineering & Computing', seats: 360, apps: 1800, enrolled: 300, tuition: 18500000, cutoff: 78 },
  { code: 'BA', name: 'Business Administration', faculty: 'Business & Law', seats: 400, apps: 1600, enrolled: 340, tuition: 16250000, cutoff: 72 },
  { code: 'NS', name: 'Nursing', faculty: 'Health Sciences', seats: 280, apps: 1400, enrolled: 240, tuition: 14750000, cutoff: 74 },
  { code: 'DS', name: 'Data Science', faculty: 'Engineering & Computing', seats: 240, apps: 1200, enrolled: 200, tuition: 19750000, cutoff: 82 },
  { code: 'PS', name: 'Psychology', faculty: 'Social Sciences', seats: 320, apps: 1200, enrolled: 260, tuition: 13500000, cutoff: 70 },
  { code: 'AR', name: 'Architecture', faculty: 'Design & Built Environment', seats: 200, apps: 800, enrolled: 160, tuition: 21250000, cutoff: 76 },
  { code: 'ED', name: 'Education', faculty: 'Social Sciences', seats: 360, apps: 1000, enrolled: 300, tuition: 9750000, cutoff: 66 },
  { code: 'LW', name: 'Law', faculty: 'Business & Law', seats: 240, apps: 600, enrolled: 120, tuition: 17500000, cutoff: 80 },
];
const CAMPUSES = ['Jakarta Main', 'Depok Garden', 'Surabaya East', 'Bandung Hill', 'Online Hybrid'];
const CHANNELS = ['Online portal', 'School visit', 'Education fair', 'Partner school', 'Referral', 'Walk-in desk'];
const FIRST = ['Adi','Aditya','Agung','Ahmad','Aisyah','Akbar','Alina','Amalia','Andi','Angela','Angga','Ani','Anton','Arief','Arum','Ayu','Bagas','Bayu','Bella','Bima','Bram','Cahya','Chandra','Citra','Clara','Dani','Daniel','Dara','David','Dewi','Dian','Dimas','Dina','Dita','Dodi','Eka','Eko','Elina','Endah','Eric','Eva','Fajar','Farhan','Fauzi','Firman','Fitri','Gabriel','Galih','Gilang','Gita','Grace','Hadi','Hafiz','Hana','Hendra','Heni','Heru','Ian','Ibrahim','Ida','Ihsan','Imam','Indah','Indra','Intan','Jaka','Kadek','Kartika','Krisna','Laras','Made','Maya','Nadia','Oscar','Putri','Rian','Sari','Utami','Vina','Wahyu','Yoga','Zahra','Raka','Rani','Rudi','Rina','Sinta','Tania','Umar','Vera','Wulan','Yusuf','Zaki','Lukman','Mira','Nanda','Pandu','Ratna','Satria','Tegar','Lestari','Mahesa','Nabila','Rizky','Salma','Taufik','Alya','Bimo','Kirana','Langit','Nareswari','Pradana','Sekar','Tirta','Wening','Yudha'];
const LAST = ['Saputra','Wijaya','Pratama','Nugraha','Hidayat','Kusuma','Santoso','Purnama','Firmansyah','Laksmana','Nugroho','Permana','Ramadhan','Setiawan','Utama','Wibowo','Ananda','Budiman','Darmadi','Effendi','Gunawan','Hartono','Irawan','Handoko','Kurniawan','Pramudya','Salim','Halim','Suryana','Wardana','Pangestu','Maulana','Hakim','Mulyadi','Rizki','Aritonang','Ginting','Harahap','Hasibuan','Manurung','Marpaung','Nainggolan','Nasution','Panggabean','Pardede','Pasaribu','Purba','Samosir','Saragih','Sibarani','Sihombing','Silaban','Silalahi','Simanjuntak','Simbolon','Sinaga','Batubara','Caniago','Jambak','Koto','Piliang','Adiwijaya','Kusnadi','Syahputra','Anggraini','Prameswari','Nugraheni','Maharani','Puspita','Rahmawati','Salsabila','Tanjung','Utomo','Wahyuni','Yulianti','Zahro','Fauziah','Hasanah','Islami','Jannah','Kartini','Lubis','Mardiana','Nurlaila','Oktavia','Pertiwi'];
// exact global counts, total 9,600 (enrolled assigned per program above)
const REST_PLAN = [['offered', 720], ['waitlisted', 960], ['under_review', 1440], ['pending_docs', 960], ['submitted', 720], ['rejected', 1920], ['withdrawn', 960]];
const DOC_NAMES = ['Identity card', 'High school transcript', 'Diploma or graduation letter', 'Family card'];
const APPLICATION_FEE = 350000, DEPOSIT = 5000000;

function seed() {
  db.exec('DELETE FROM documents;DELETE FROM applications;DELETE FROM programs;DELETE FROM audit_logs;DELETE FROM users;');
  const insU = db.prepare('INSERT INTO users(email,name,role,pass) VALUES(?,?,?,?)');
  insU.run('admin@demo.example', 'Admin Demo', 'admin', hash('admin123'));
  insU.run('operator@demo.example', 'Operator Demo', 'operator', hash('operator123'));
  const rnd = mulberry32(20270101);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const person = i => `${FIRST[(i * 37 + 11) % FIRST.length]} ${LAST[(i * 53 + 7) % LAST.length]}`;
  const reviewers = Array.from({ length: 28 }, (_, i) => person(i * 17 + 900));
  const restPattern = [];
  for (const [s, n] of REST_PLAN) for (let i = 0; i < n; i++) restPattern.push(s);
  for (let i = restPattern.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [restPattern[i], restPattern[j]] = [restPattern[j], restPattern[i]]; }
  let restIdx = 0, seq = 0;
  db.exec('BEGIN');
  try {
    const insP = db.prepare('INSERT INTO programs(code,name,faculty,seats,tuition,cutoff) VALUES(?,?,?,?,?,?)');
    const insA = db.prepare(`INSERT INTO applications(code,applicant,email,program_id,campus,channel,submitted_date,decision_date,gpa,entrance_score,merit,scholarship,fee_paid,deposit_paid,status,reviewer,flag)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const insD = db.prepare('INSERT INTO documents(application_id,name,status,received_date,note) VALUES(?,?,?,?,?)');
    for (const prog of PROGRAMS) {
      const pid = Number(insP.run(prog.code, prog.name, prog.faculty, prog.seats, prog.tuition, prog.cutoff).lastInsertRowid);
      for (let k = 0; k < prog.apps; k++) {
        seq++;
        const status = k < prog.enrolled ? 'enrolled' : restPattern[restIdx++];
        const month = 1 + Math.floor(Math.pow(rnd(), 0.85) * 12);
        const submitted = `2026-${String(Math.min(month, 12)).padStart(2, '0')}-${String(ri(1, 28)).padStart(2, '0')}`;
        // merit bands by outcome so the merit list reads honestly
        const band = { enrolled: [80, 99], offered: [76, 96], waitlisted: [70, 90], under_review: [55, 95], pending_docs: [50, 92], submitted: [45, 94], rejected: [32, 72], withdrawn: [60, 94] }[status];
        const merit = Math.round((band[0] + rnd() * (band[1] - band[0])) * 100) / 100;
        const score = Math.max(0, Math.min(100, Math.round((merit + (rnd() * 10 - 5)) * 100) / 100));
        const gpa = Math.max(0, Math.min(4, Math.round(((merit - score * 0.6) / 10 + (rnd() * 0.3 - 0.15)) * 100) / 100));
        const decided = ['enrolled', 'offered', 'waitlisted', 'rejected', 'withdrawn'].includes(status);
        const decision = decided ? addDays(submitted, ri(7, 40)) : null;
        const scholarship = (status === 'enrolled' || status === 'offered') && merit >= 92 ? Math.round(prog.tuition * pick([0.25, 0.5, 0.75, 1])) : 0;
        const feePaid = status === 'submitted' && rnd() < 0.3 ? 0 : APPLICATION_FEE;
        const depositPaid = status === 'enrolled' ? DEPOSIT : status === 'offered' && rnd() < 0.35 ? DEPOSIT : 0;
        const flag = rnd() < 0.014 ? pick(['Transcript name mismatch', 'Duplicate application', 'Score re-check requested', 'Document scan unclear']) : '';
        const name = person(seq);
        const info = insA.run(`APP-2026-${String(seq).padStart(5, '0')}`, name,
          `${name.toLowerCase().replace(/[^a-z ]/g, '').replace(/ /g, '.')}${seq}@example.com`,
          pid, pick(CAMPUSES), pick(CHANNELS), submitted,
          decision && decision <= TODAY ? decision : (decided ? TODAY : null),
          gpa, score, meritOf(gpa, score), scholarship, feePaid, depositPaid, status,
          reviewers[seq % 28], flag);
        const appId = Number(info.lastInsertRowid);
        DOC_NAMES.forEach((docName, di) => {
          let ds = 'verified';
          if (status === 'pending_docs' && di >= 2) ds = di === 2 ? 'pending' : 'missing';
          else if (status === 'submitted' && di >= 2) ds = 'pending';
          else if (status === 'under_review' && di === 3 && rnd() < 0.45) ds = 'pending';
          else if (status === 'rejected' && di === 3 && rnd() < 0.3) ds = 'rejected';
          insD.run(appId, docName, ds, ds === 'missing' ? null : addDays(submitted, ri(0, 6)),
            ds === 'verified' ? 'Checked against application record' : ds === 'missing' ? 'Requested from applicant' : ds === 'rejected' ? 'Illegible scan, re-upload requested' : 'Awaiting verification');
        });
      }
    }
    audit('admin@demo.example', 'seed', 'Demo workspace seeded with 9,600 applications across 8 programs and 2,400 seats');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
if (!db.prepare('SELECT COUNT(*) c FROM applications').get().c) seed();

// ---------- http helpers ----------
const sessions = new Map();
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};
const readBody = req => new Promise(r => { const c = []; req.on('data', x => c.push(x)); req.on('end', () => r(Buffer.concat(c))); });
const parseCookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(s => s.trim().split('=').map(decodeURIComponent)).filter(x => x[0]));
function currentUser(req) { const t = parseCookies(req).cg_session; return t ? sessions.get(t) : null; }
function requireUser(req, res, role) {
  const u = currentUser(req);
  if (!u) { send(res, 401, { error: 'Please sign in' }); return null; }
  if (role && u.role !== role) { send(res, 403, { error: 'Admin role required' }); return null; }
  return u;
}
const csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

function dashboard() {
  const one = q => db.prepare(q).get();
  const totals = one(`SELECT COUNT(*) applications, COALESCE(SUM(fee_paid),0) fees, COALESCE(SUM(deposit_paid),0) deposits,
    COALESCE(SUM(scholarship),0) scholarships, SUM(flag<>'') flagged, AVG(merit) avg_merit
    FROM applications WHERE deleted_at IS NULL`);
  const byStatus = db.prepare(`SELECT status, COUNT(*) n, AVG(merit) avg_merit FROM applications WHERE deleted_at IS NULL GROUP BY status`).all();
  const byProgram = db.prepare(`SELECT p.code,p.name,p.faculty,p.seats,p.tuition,p.cutoff,COUNT(a.id) applications,
    SUM(a.status='enrolled') enrolled, SUM(a.status='offered') offered, SUM(a.status='waitlisted') waitlisted,
    AVG(a.merit) avg_merit FROM programs p LEFT JOIN applications a ON a.program_id=p.id AND a.deleted_at IS NULL
    GROUP BY p.id ORDER BY applications DESC`).all();
  const monthly = db.prepare(`SELECT substr(submitted_date,1,7) month, COUNT(*) n FROM applications WHERE deleted_at IS NULL GROUP BY month ORDER BY month`).all();
  const docs = db.prepare(`SELECT status, COUNT(*) n FROM documents GROUP BY status`).all();
  const count = s => (byStatus.find(r => r.status === s) || { n: 0 }).n;
  const seats = byProgram.reduce((a, r) => a + r.seats, 0);
  const enrolled = count('enrolled'), offered = count('offered');
  const decided = enrolled + offered + count('waitlisted') + count('rejected') + count('withdrawn');
  return { totals, byStatus, byProgram, monthly, docs, seats, enrolled, offered,
    seatsRemaining: seats - enrolled,
    acceptanceRate: totals.applications ? Math.round((enrolled + offered) / totals.applications * 1000) / 10 : 0,
    yieldRate: enrolled + offered ? Math.round(enrolled / (enrolled + offered) * 1000) / 10 : 0,
    decided,
    recent: db.prepare(`SELECT a.code,a.applicant,a.status,a.merit,a.submitted_date,p.name program FROM applications a
      JOIN programs p ON p.id=a.program_id WHERE a.deleted_at IS NULL ORDER BY a.submitted_date DESC,((a.id*7919)%104729) LIMIT 8`).all() };
}

const TRANSITIONS = {
  submitted: ['pending_docs', 'under_review', 'rejected'],
  pending_docs: ['under_review', 'rejected'],
  under_review: ['offered', 'waitlisted', 'pending_docs', 'rejected'],
  waitlisted: ['offered', 'withdrawn', 'rejected'],
  offered: ['enrolled', 'withdrawn'],
  enrolled: [], rejected: [], withdrawn: [],
};
const ALIASES = {
  applicant: ['applicant', 'name', 'full name', 'nama', 'nama lengkap', 'calon mahasiswa'],
  email: ['email', 'e-mail', 'surel'],
  program: ['program', 'programme', 'major', 'jurusan', 'program studi', 'prodi'],
  campus: ['campus', 'kampus'],
  submitted_date: ['submitted', 'submitted date', 'date', 'tanggal', 'tanggal daftar', 'tgl daftar'],
  gpa: ['gpa', 'ipk', 'nilai rapor', 'rapor'],
  entrance_score: ['entrance score', 'score', 'test score', 'skor', 'nilai tes', 'skor tes'],
  scholarship: ['scholarship', 'beasiswa'],
};
function mapRow(row) {
  const out = {};
  const keys = Object.keys(row);
  for (const [field, names] of Object.entries(ALIASES)) {
    const key = keys.find(k => names.includes(String(k).trim().toLowerCase()));
    if (key !== undefined) out[field] = row[key];
  }
  return out;
}
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === ';') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter(r => r.some(c => String(c).trim() !== ''));
  if (!clean.length) return [];
  const head = clean[0].map(h => String(h).trim());
  return clean.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (p === '/api/login' && req.method === 'POST') {
      const { email, password } = JSON.parse((await readBody(req)).toString() || '{}');
      const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').toLowerCase());
      if (!u || u.pass !== hash(String(password || ''))) return send(res, 401, { error: 'Invalid email or password' });
      const token = crypto.randomBytes(24).toString('hex');
      sessions.set(token, { email: u.email, name: u.name, role: u.role });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': `cg_session=${token}; HttpOnly; Path=/; SameSite=Lax` });
      return res.end(JSON.stringify({ email: u.email, name: u.name, role: u.role }));
    }
    if (p === '/api/logout' && req.method === 'POST') {
      const t = parseCookies(req).cg_session; if (t) sessions.delete(t);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/me') { const u = currentUser(req); return u ? send(res, 200, u) : send(res, 401, { error: 'Please sign in' }); }
    if (p.startsWith('/api/')) {
      const u = requireUser(req, res); if (!u) return;
      if (p === '/api/dashboard') return send(res, 200, dashboard());
      if (p === '/api/programs') return send(res, 200, { rows: dashboard().byProgram });
      if (p === '/api/applications' && req.method === 'GET') {
        const q = `%${url.searchParams.get('q') || ''}%`;
        const status = url.searchParams.get('status') || '';
        const program = url.searchParams.get('program') || '';
        const page = Math.max(1, +url.searchParams.get('page') || 1);
        const size = Math.min(50, Math.max(5, +url.searchParams.get('size') || 15));
        const where = `a.deleted_at IS NULL AND (a.applicant LIKE ? OR a.code LIKE ? OR a.email LIKE ?)
          AND (?='' OR a.status=?) AND (?='' OR p.code=?)`;
        const total = db.prepare(`SELECT COUNT(*) c FROM applications a JOIN programs p ON p.id=a.program_id WHERE ${where}`)
          .get(q, q, q, status, status, program, program).c;
        const rows = db.prepare(`SELECT a.*,p.name program,p.code program_code FROM applications a JOIN programs p ON p.id=a.program_id
          WHERE ${where} ORDER BY a.submitted_date DESC,((a.id*7919)%104729) LIMIT ? OFFSET ?`)
          .all(q, q, q, status, status, program, program, size, (page - 1) * size);
        return send(res, 200, { rows, total, page, size, pages: Math.max(1, Math.ceil(total / size)) });
      }
      const detailMatch = p.match(/^\/api\/applications\/(\d+)$/);
      if (detailMatch && req.method === 'GET') {
        const row = db.prepare(`SELECT a.*,p.name program,p.code program_code,p.seats,p.tuition FROM applications a
          JOIN programs p ON p.id=a.program_id WHERE a.id=? AND a.deleted_at IS NULL`).get(+detailMatch[1]);
        if (!row) return send(res, 404, { error: 'Application not found' });
        row.documents = db.prepare('SELECT * FROM documents WHERE application_id=? ORDER BY id').all(row.id);
        row.transitions = TRANSITIONS[row.status] || [];
        return send(res, 200, row);
      }
      const transMatch = p.match(/^\/api\/applications\/(\d+)\/transition$/);
      if (transMatch && req.method === 'POST') {
        const { to } = JSON.parse((await readBody(req)).toString() || '{}');
        const row = db.prepare('SELECT * FROM applications WHERE id=? AND deleted_at IS NULL').get(+transMatch[1]);
        if (!row) return send(res, 404, { error: 'Application not found' });
        if (!(TRANSITIONS[row.status] || []).includes(to))
          return send(res, 409, { error: `Cannot move from ${row.status} to ${to}` });
        if (to === 'offered') {
          const bad = db.prepare(`SELECT COUNT(*) c FROM documents WHERE application_id=? AND status IN ('missing','rejected')`).get(row.id).c;
          if (bad) return send(res, 409, { error: 'Offer blocked: missing or rejected documents must be resolved first' });
        }
        if (to === 'enrolled') {
          const prog = db.prepare('SELECT seats FROM programs WHERE id=?').get(row.program_id);
          const filled = db.prepare(`SELECT COUNT(*) c FROM applications WHERE program_id=? AND status='enrolled' AND deleted_at IS NULL`).get(row.program_id).c;
          if (filled >= prog.seats) return send(res, 409, { error: 'Enrollment blocked: this program has no seats remaining' });
        }
        db.prepare('UPDATE applications SET status=?,decision_date=? WHERE id=?')
          .run(to, ['offered', 'waitlisted', 'rejected', 'withdrawn', 'enrolled'].includes(to) ? TODAY : row.decision_date, row.id);
        audit(u.email, 'transition', `${row.code}: ${row.status} -> ${to}`);
        return send(res, 200, { ok: true, status: to });
      }
      if (p === '/api/applications' && req.method === 'POST') {
        const b = JSON.parse((await readBody(req)).toString() || '{}');
        const applicant = String(b.applicant || '').trim();
        const email = String(b.email || '').trim().toLowerCase();
        const prog = db.prepare('SELECT * FROM programs WHERE code=?').get(String(b.program || ''));
        const gpa = parseScore(b.gpa, 4), score = parseScore(b.entrance_score, 100);
        if (!applicant || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !prog || gpa === null || score === null)
          return send(res, 400, { error: 'Applicant, valid email, program, GPA 0-4 and score 0-100 are required' });
        if (db.prepare('SELECT id FROM applications WHERE email=? AND program_id=? AND deleted_at IS NULL').get(email, prog.id))
          return send(res, 409, { error: 'Duplicate: this email already applied to the program' });
        const seq = db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM applications').get().n;
        const info = db.prepare(`INSERT INTO applications(code,applicant,email,program_id,campus,channel,submitted_date,gpa,entrance_score,merit,fee_paid,status,reviewer)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(`APP-2026-${String(seq).padStart(5, '0')}`, applicant, email, prog.id,
          CAMPUSES.includes(b.campus) ? b.campus : CAMPUSES[0], 'Manual entry', TODAY, gpa, score, meritOf(gpa, score), APPLICATION_FEE, 'submitted', u.name);
        const appId = Number(info.lastInsertRowid);
        const insD = db.prepare('INSERT INTO documents(application_id,name,status,received_date,note) VALUES(?,?,?,?,?)');
        DOC_NAMES.forEach((n, i) => insD.run(appId, n, i < 2 ? 'pending' : 'missing', i < 2 ? TODAY : null, i < 2 ? 'Awaiting verification' : 'Requested from applicant'));
        audit(u.email, 'create', `Manual application ${applicant} -> ${prog.name}`);
        return send(res, 201, { ok: true, id: appId });
      }
      if (p === '/api/documents') {
        const status = url.searchParams.get('status') || '';
        const rows = db.prepare(`SELECT d.*,a.code,a.applicant,a.status app_status,p.name program FROM documents d
          JOIN applications a ON a.id=d.application_id JOIN programs p ON p.id=a.program_id
          WHERE (?='' OR d.status=?) ORDER BY CASE d.status WHEN 'missing' THEN 0 WHEN 'rejected' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, d.id DESC LIMIT 60`)
          .all(status, status);
        return send(res, 200, { rows, counts: db.prepare('SELECT status,COUNT(*) n FROM documents GROUP BY status').all() });
      }
      if (p === '/api/merit') {
        const program = url.searchParams.get('program') || 'CS';
        const rows = db.prepare(`SELECT a.code,a.applicant,a.gpa,a.entrance_score,a.merit,a.status,a.scholarship,p.name program,p.cutoff
          FROM applications a JOIN programs p ON p.id=a.program_id
          WHERE p.code=? AND a.deleted_at IS NULL AND a.status IN ('enrolled','offered','waitlisted','under_review')
          ORDER BY a.merit DESC,a.id ASC LIMIT 40`).all(program);
        return send(res, 200, { rows, program });
      }
      if (p === '/api/import' && req.method === 'POST') {
        const body = await readBody(req);
        const name = String(url.searchParams.get('name') || '');
        let rawRows;
        try {
          if (/\.xlsx$/i.test(name)) {
            const grid = readXlsx(body).filter(r => r.some(c => String(c).trim() !== ''));
            const head = (grid[0] || []).map(h => String(h).trim());
            rawRows = grid.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
          } else rawRows = parseCsv(body.toString('utf8'));
        } catch (e) { return send(res, 400, { error: 'Could not read that file: ' + e.message }); }
        let inserted = 0, failed = 0, duplicates = 0; const errors = [];
        const insA = db.prepare(`INSERT INTO applications(code,applicant,email,program_id,campus,channel,submitted_date,gpa,entrance_score,merit,scholarship,fee_paid,status,reviewer)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        const insD = db.prepare('INSERT INTO documents(application_id,name,status,received_date,note) VALUES(?,?,?,?,?)');
        db.exec('BEGIN');
        try {
          rawRows.forEach((raw, idx) => {
            const r = mapRow(raw);
            const applicant = String(r.applicant || '').trim();
            const email = String(r.email || '').trim().toLowerCase();
            const progKey = String(r.program || '').trim().toLowerCase();
            const prog = db.prepare('SELECT * FROM programs WHERE lower(code)=? OR lower(name)=?').get(progKey, progKey);
            const gpa = parseScore(r.gpa, 4), score = parseScore(r.entrance_score, 100);
            const date = parseDate(r.submitted_date) || TODAY;
            if (!applicant || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !prog || gpa === null || score === null) {
              failed++; if (errors.length < 8) errors.push(`Row ${idx + 2}: missing or invalid applicant, email, program, GPA or score`); return;
            }
            if (db.prepare('SELECT id FROM applications WHERE email=? AND program_id=? AND deleted_at IS NULL').get(email, prog.id)) { duplicates++; return; }
            const seq = db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM applications').get().n;
            const info = insA.run(`APP-2026-${String(seq).padStart(5, '0')}`, applicant, email, prog.id,
              CAMPUSES.includes(r.campus) ? r.campus : CAMPUSES[0], 'Spreadsheet import', date, gpa, score,
              meritOf(gpa, score), parseMoney(r.scholarship) || 0, APPLICATION_FEE, 'submitted', u.name);
            const appId = Number(info.lastInsertRowid);
            DOC_NAMES.forEach((n, i) => insD.run(appId, n, i < 2 ? 'pending' : 'missing', i < 2 ? date : null, i < 2 ? 'Awaiting verification' : 'Requested from applicant'));
            inserted++;
          });
          db.exec('COMMIT');
        } catch (e) { db.exec('ROLLBACK'); throw e; }
        audit(u.email, 'import', `${name || 'file'}: ${inserted} inserted, ${failed} failed, ${duplicates} duplicates`);
        return send(res, 200, { received: rawRows.length, inserted, failed, duplicates, errors });
      }
      if (p === '/api/export') {
        const rows = db.prepare(`SELECT a.code,a.applicant,a.email,p.name program,a.campus,a.submitted_date,a.gpa,a.entrance_score,a.merit,a.scholarship,a.fee_paid,a.deposit_paid,a.status,a.reviewer
          FROM applications a JOIN programs p ON p.id=a.program_id WHERE a.deleted_at IS NULL ORDER BY a.id`).all();
        const head = ['Code', 'Applicant', 'Email', 'Program', 'Campus', 'Submitted', 'GPA', 'Entrance score', 'Merit', 'Scholarship (IDR)', 'Fee paid (IDR)', 'Deposit paid (IDR)', 'Status', 'Reviewer'];
        const data = rows.map(r => [r.code, r.applicant, r.email, r.program, r.campus, r.submitted_date, r.gpa, r.entrance_score, r.merit, r.scholarship, r.fee_paid, r.deposit_paid, r.status, r.reviewer]);
        if (url.searchParams.get('format') === 'xlsx') {
          const buf = writeXlsx([head, ...data], 'Applications');
          res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="campus-gate-applications.xlsx"' });
          return res.end(buf);
        }
        const csv = [head, ...data].map(r => r.map(csvCell).join(',')).join('\n');
        res.writeHead(200, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="campus-gate-applications.csv"' });
        return res.end(csv);
      }
      if (p === '/api/audit') return send(res, 200, { rows: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 40').all() });
      if (p === '/api/reset' && req.method === 'POST') {
        if (u.role !== 'admin') return send(res, 403, { error: 'Admin role required' });
        seed(); audit(u.email, 'reset', 'Demo workspace reset to seed data');
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    }
    // static
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (!/^[a-zA-Z0-9._-]+$/.test(file)) return send(res, 404, 'Not found', 'text/plain');
    const fp = path.join(__dirname, '..', 'public', file);
    if (!fs.existsSync(fp)) return send(res, 404, 'Not found', 'text/plain');
    const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'text/javascript';
    return send(res, 200, fs.readFileSync(fp, 'utf8'), type);
  } catch (e) {
    return send(res, 500, { error: e.message });
  }
}
const server = http.createServer(handle);
if (require.main === module) server.listen(PORT, () => console.log(`Campus Gate running at http://localhost:${PORT}`));
module.exports = { server, db, dashboard, meritOf, parseMoney, parseDate, parseScore, TRANSITIONS };
