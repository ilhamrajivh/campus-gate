'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'campusgate-')), 'test.db');
const { server, db, meritOf, parseMoney, parseDate, parseScore } = require('../src/server');

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log('ok -', name); }
  else { failed++; console.log('FAIL -', name, extra); }
}
async function main() {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, opts = {}, cookie = '') => {
    const res = await fetch(base + p, { ...opts, headers: { 'Content-Type': 'application/json', cookie, ...(opts.headers || {}) } });
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body, cookie: res.headers.get('set-cookie') || '' };
  };

  // unit parsers
  check('parseMoney Rp dotted', parseMoney('Rp12.500.000') === 12500000);
  check('parseMoney plain', parseMoney('4750000') === 4750000);
  check('parseDate DD/MM/YYYY', parseDate('28/12/2026') === '2026-12-28');
  check('parseDate ISO', parseDate('2026-12-20') === '2026-12-20');
  check('parseScore comma decimal', parseScore('3,72', 4) === 3.72);
  check('parseScore out of range rejected', parseScore('9.99', 4) === null);
  check('merit weighting 40/60', meritOf(4, 100) === 100 && meritOf(2, 50) === 50);

  // auth
  check('dashboard requires login', (await call('/api/dashboard')).status === 401);
  check('bad login rejected', (await call('/api/login', { method: 'POST', body: JSON.stringify({ email: 'admin@demo.example', password: 'wrong' }) })).status === 401);
  const login = await call('/api/login', { method: 'POST', body: JSON.stringify({ email: 'admin@demo.example', password: 'admin123' }) });
  check('admin login', login.status === 200 && login.body.role === 'admin');
  const cookie = login.cookie.split(';')[0];
  const opLogin = await call('/api/login', { method: 'POST', body: JSON.stringify({ email: 'operator@demo.example', password: 'operator123' }) });
  const opCookie = opLogin.cookie.split(';')[0];
  check('operator cannot reset', (await call('/api/reset', { method: 'POST' }, opCookie)).status === 403);

  // seed reconciliation, cross-checked API vs raw SQL
  const d = (await call('/api/dashboard', {}, cookie)).body;
  const raw = q => db.prepare(q).get();
  check('9,600 applications', d.totals.applications === 9600 && raw('SELECT COUNT(*) c FROM applications').c === 9600);
  const statusSum = d.byStatus.reduce((a, r) => a + r.n, 0);
  check('status counts sum to total', statusSum === 9600, String(statusSum));
  const expected = { enrolled: 1920, offered: 720, waitlisted: 960, under_review: 1440, pending_docs: 960, submitted: 720, rejected: 1920, withdrawn: 960 };
  check('exact status plan', Object.entries(expected).every(([s, n]) => (d.byStatus.find(r => r.status === s) || {}).n === n));
  check('2,400 seats, 480 remaining', d.seats === 2400 && d.enrolled === 1920 && d.seatsRemaining === 480);
  check('no program over-enrolled', d.byProgram.every(p => p.enrolled <= p.seats));
  check('program applications sum to total', d.byProgram.reduce((a, p) => a + p.applications, 0) === 9600);
  check('monthly intake sums to total', d.monthly.reduce((a, m) => a + m.n, 0) === 9600);
  check('38,400 documents (4 per application)', d.docs.reduce((a, r) => a + r.n, 0) === 38400);
  check('acceptance 27.5%, yield 72.7%', d.acceptanceRate === 27.5 && d.yieldRate === 72.7, `${d.acceptanceRate}/${d.yieldRate}`);
  const money = raw('SELECT SUM(fee_paid) f, SUM(deposit_paid) dep, SUM(scholarship) s FROM applications');
  check('money totals match SQL', d.totals.fees === money.f && d.totals.deposits === money.dep && d.totals.scholarships === money.s);
  check('scholarship never exceeds tuition', raw(`SELECT COUNT(*) c FROM applications a JOIN programs p ON p.id=a.program_id WHERE a.scholarship > p.tuition`).c === 0);
  check('merit stored equals formula', raw('SELECT COUNT(*) c FROM applications WHERE ABS(merit - ROUND((gpa/4*40 + entrance_score/100*60)*100)/100) > 0.011').c === 0);
  check('applicant names are varied', raw('SELECT COUNT(DISTINCT applicant) c FROM applications').c > 4000);
  check('emails unique per program', raw('SELECT COUNT(*) c FROM (SELECT email, program_id, COUNT(*) n FROM applications GROUP BY email, program_id HAVING n > 1)').c === 0);

  // list, search, pagination
  const list = (await call('/api/applications?page=1&size=15', {}, cookie)).body;
  check('list paginates', list.rows.length === 15 && list.total === 9600 && list.pages === 640);
  const filtered = (await call('/api/applications?status=enrolled&program=CS', {}, cookie)).body;
  check('filter enrolled CS = 300', filtered.total === 300);
  const searched = (await call('/api/applications?q=' + encodeURIComponent(list.rows[0].code), {}, cookie)).body;
  check('search by code finds one', searched.total === 1);

  // transitions and guards
  const underReview = raw(`SELECT a.id FROM applications a WHERE a.status='under_review'
    AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.application_id=a.id AND d.status IN ('missing','rejected')) LIMIT 1`);
  check('stage skip rejected 409', (await call(`/api/applications/${underReview.id}/transition`, { method: 'POST', body: JSON.stringify({ to: 'enrolled' }) }, cookie)).status === 409);
  const offered = await call(`/api/applications/${underReview.id}/transition`, { method: 'POST', body: JSON.stringify({ to: 'offered' }) }, cookie);
  check('under_review -> offered allowed', offered.status === 200);
  const pending = raw(`SELECT id FROM applications WHERE status='pending_docs' LIMIT 1`);
  await call(`/api/applications/${pending.id}/transition`, { method: 'POST', body: JSON.stringify({ to: 'under_review' }) }, cookie);
  const blocked = await call(`/api/applications/${pending.id}/transition`, { method: 'POST', body: JSON.stringify({ to: 'offered' }) }, cookie);
  check('offer blocked by missing documents', blocked.status === 409 && /documents/.test(blocked.body.error));
  const detail = (await call(`/api/applications/${pending.id}`, {}, cookie)).body;
  check('detail carries 4 documents + transitions', detail.documents.length === 4 && Array.isArray(detail.transitions));

  // manual entry + duplicate guard
  const created = await call('/api/applications', { method: 'POST', body: JSON.stringify({ applicant: 'Test Applicant', email: 'test.applicant@example.com', program: 'CS', campus: 'Jakarta Main', gpa: 3.5, entrance_score: 85 }) }, cookie);
  check('manual entry created', created.status === 201);
  const dup = await call('/api/applications', { method: 'POST', body: JSON.stringify({ applicant: 'Test Applicant', email: 'test.applicant@example.com', program: 'CS', gpa: 3.5, entrance_score: 85 }) }, cookie);
  check('duplicate email+program refused', dup.status === 409);
  check('invalid GPA refused', (await call('/api/applications', { method: 'POST', body: JSON.stringify({ applicant: 'X', email: 'x@example.com', program: 'CS', gpa: 9, entrance_score: 85 }) }, cookie)).status === 400);

  // messy import: received = inserted + failed + duplicates, idempotent re-import
  const sample = fs.readFileSync(path.join(__dirname, '..', 'samples', 'messy-application-import.csv'));
  const imp1 = await call('/api/import?name=messy-application-import.csv', { method: 'POST', body: sample, headers: { 'Content-Type': 'text/csv' } }, cookie);
  check('import report reconciles 6 = 3 + 2 + 1', imp1.body.received === 6 && imp1.body.inserted === 3 && imp1.body.failed === 2 && imp1.body.duplicates === 1, JSON.stringify(imp1.body));
  const imp2 = await call('/api/import?name=messy-application-import.csv', { method: 'POST', body: sample, headers: { 'Content-Type': 'text/csv' } }, cookie);
  check('re-import idempotent 6 = 0 + 2 + 4', imp2.body.inserted === 0 && imp2.body.failed === 2 && imp2.body.duplicates === 4, JSON.stringify(imp2.body));

  // documents queue ordering: missing first
  const docs = (await call('/api/documents', {}, cookie)).body;
  check('document queue starts with missing', docs.rows[0].status === 'missing');

  // merit list sorted descending
  const merit = (await call('/api/merit?program=CS', {}, cookie)).body;
  check('merit list sorted desc', merit.rows.every((r, i) => i === 0 || merit.rows[i - 1].merit >= r.merit));

  // export, formula safety
  const csv = await call('/api/export?format=csv', {}, cookie);
  check('CSV export has header + all rows', csv.status === 200 && csv.body.split('\n').length >= 9601);
  check('CSV has no raw formula-leading cell', !/(^|,)[=+@]/.test(csv.body.split('\n').slice(1).join('\n')));
  const xlsxRes = await fetch(base + '/api/export?format=xlsx', { headers: { cookie } });
  const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
  check('XLSX export is a zip', xlsxRes.status === 200 && xlsxBuf.slice(0, 2).toString() === 'PK');

  // audit + reset restores exact seed
  const auditRows = (await call('/api/audit', {}, cookie)).body.rows;
  check('audit log records actions', auditRows.some(r => r.action === 'import') && auditRows.some(r => r.action === 'transition'));
  check('admin reset works', (await call('/api/reset', { method: 'POST' }, cookie)).status === 200);
  const after = (await call('/api/dashboard', {}, cookie)).body;
  check('reset restores 9,600 / 1,920 enrolled', after.totals.applications === 9600 && after.enrolled === 1920);

  console.log(`\n${passed} passed, ${failed} failed`);
  server.close();
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
