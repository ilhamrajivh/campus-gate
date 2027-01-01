'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n || 0).toLocaleString('en-US');
const rp = n => 'Rp' + fmt(n);
const rpShort = n => {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1e9) return 'Rp' + (v / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (Math.abs(v) >= 1e6) return 'Rp' + (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  return rp(v);
};
const STATUS_LABEL = { submitted: 'Submitted', pending_docs: 'Pending docs', under_review: 'Under review', waitlisted: 'Waitlisted', offered: 'Offered', enrolled: 'Enrolled', rejected: 'Rejected', withdrawn: 'Withdrawn' };
const DOC_LABEL = { verified: 'Verified', pending: 'Pending', missing: 'Missing', rejected: 'Rejected' };
const pill = s => `<span class="pill ${esc(s)}">${esc(STATUS_LABEL[s] || DOC_LABEL[s] || s)}</span>`;
let me = null, view = 'dashboard', appPage = 1;

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  setTimeout(() => t.classList.add('hidden'), 3600);
}
const TITLES = {
  dashboard: ['Dashboard', 'Intake year 2026 · fictional demo workspace'],
  applications: ['Applications', 'Search, filter and move applicants through the gate'],
  programs: ['Programs & Seats', 'Quota, fill rate and tuition per program'],
  documents: ['Document Queue', 'Missing and rejected documents first'],
  merit: ['Merit List', 'Ranked by GPA and entrance score'],
  import: ['Import & Export', 'Messy spreadsheets in, clean registers out'],
  audit: ['Audit Log', 'Who changed what, and when'],
};

async function render() {
  $('#viewTitle').textContent = TITLES[view][0];
  $('#viewSub').textContent = TITLES[view][1];
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  const el = $('#view'); el.innerHTML = '<p class="hint">Loading…</p>';
  try {
    if (view === 'dashboard') await viewDashboard(el);
    else if (view === 'applications') await viewApplications(el);
    else if (view === 'programs') await viewPrograms(el);
    else if (view === 'documents') await viewDocuments(el);
    else if (view === 'merit') await viewMerit(el);
    else if (view === 'import') viewImport(el);
    else if (view === 'audit') await viewAudit(el);
  } catch (e) { el.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

async function viewDashboard(el) {
  const d = await api('/api/dashboard');
  const order = ['submitted', 'pending_docs', 'under_review', 'waitlisted', 'offered', 'enrolled', 'rejected', 'withdrawn'];
  const byStatus = Object.fromEntries(d.byStatus.map(r => [r.status, r.n]));
  const maxMonth = Math.max(...d.monthly.map(m => m.n), 1);
  const docCounts = Object.fromEntries(d.docs.map(r => [r.status, r.n]));
  el.innerHTML = `
  <div class="grid kpis">
    <div class="card kpi"><div class="label">Applications</div><div class="value">${fmt(d.totals.applications)}</div><div class="sub">${fmt(d.totals.flagged)} flagged for re-check</div></div>
    <div class="card kpi"><div class="label">Seats filled</div><div class="value">${fmt(d.enrolled)} / ${fmt(d.seats)}</div><div class="sub">${fmt(d.seatsRemaining)} seats remaining</div></div>
    <div class="card kpi"><div class="label">Acceptance · Yield</div><div class="value">${d.acceptanceRate}% · ${d.yieldRate}%</div><div class="sub">offered or enrolled · enrolled of accepted</div></div>
    <div class="card kpi"><div class="label">Fees + deposits</div><div class="value">${rpShort(d.totals.fees + d.totals.deposits)}</div><div class="sub">${rpShort(d.totals.scholarships)} scholarships awarded</div></div>
  </div>
  <div class="grid" style="margin-top:1rem"><div class="card"><h3>Admissions pipeline</h3>
    <div class="pipeline">${order.map(s => `<div class="stage"><b>${fmt(byStatus[s] || 0)}</b><span>${STATUS_LABEL[s]}</span></div>`).join('')}</div>
  </div></div>
  <div class="grid cols-2" style="margin-top:1rem">
    <div class="card"><h3>Applications by program</h3>
      ${d.byProgram.map(p => `<div class="bar-row"><span>${esc(p.name)}</span><div class="bar"><i style="width:${Math.round(p.applications / d.byProgram[0].applications * 100)}%"></i></div><b>${fmt(p.applications)}</b></div>`).join('')}
      <h3 style="margin-top:1.2rem">Intake by month</h3>
      ${d.monthly.map(m => `<div class="bar-row"><span>${esc(m.month)}</span><div class="bar"><i style="width:${Math.round(m.n / maxMonth * 100)}%"></i></div><b>${fmt(m.n)}</b></div>`).join('')}
    </div>
    <div class="card"><h3>Document verification</h3>
      ${['verified', 'pending', 'missing', 'rejected'].map(s => `<div class="bar-row"><span>${pill(s)}</span><div class="bar"><i style="width:${Math.round((docCounts[s] || 0) / Math.max(1, d.docs.reduce((a, r) => a + r.n, 0)) * 100)}%"></i></div><b>${fmt(docCounts[s] || 0)}</b></div>`).join('')}
      <h3 style="margin-top:1.2rem">Most recent applications</h3>
      <div class="table-wrap"><table><tr><th>Applicant</th><th>Program</th><th>Merit</th><th>Status</th></tr>
      ${d.recent.map(r => `<tr><td>${esc(r.applicant)}<br><span class="hint">${esc(r.code)}</span></td><td>${esc(r.program)}</td><td>${Number(r.merit).toFixed(1)}</td><td>${pill(r.status)}</td></tr>`).join('')}
      </table></div>
    </div>
  </div>`;
}

async function viewApplications(el) {
  const q = el.dataset.q || '', status = el.dataset.status || '', program = el.dataset.program || '';
  const d = await api(`/api/applications?q=${encodeURIComponent(q)}&status=${status}&program=${program}&page=${appPage}&size=15`);
  const programs = ['CS', 'BA', 'NS', 'DS', 'PS', 'AR', 'ED', 'LW'];
  el.innerHTML = `
  <div class="toolbar">
    <input id="fQ" placeholder="Search name, code or email…" value="${esc(q)}">
    <select id="fStatus"><option value="">All statuses</option>${Object.entries(STATUS_LABEL).map(([v, l]) => `<option value="${v}" ${v === status ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <select id="fProgram"><option value="">All programs</option>${programs.map(c => `<option ${c === program ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <button class="btn gold" id="fGo">Search</button>
  </div>
  <div class="card"><div class="table-wrap"><table>
    <tr><th>Applicant</th><th>Program</th><th>Campus</th><th>Submitted</th><th>GPA</th><th>Score</th><th>Merit</th><th>Status</th></tr>
    ${d.rows.map(r => `<tr class="clickable" data-id="${r.id}"><td><b>${esc(r.applicant)}</b><br><span class="hint">${esc(r.code)}</span>${r.flag ? `<br><span class="flag">⚠ ${esc(r.flag)}</span>` : ''}</td>
      <td>${esc(r.program)}</td><td>${esc(r.campus)}</td><td>${esc(r.submitted_date)}</td><td>${Number(r.gpa).toFixed(2)}</td>
      <td>${Number(r.entrance_score).toFixed(1)}</td><td><b>${Number(r.merit).toFixed(1)}</b></td><td>${pill(r.status)}</td></tr>`).join('')}
  </table></div>
  <div class="pager"><span>${fmt(d.total)} applications · page ${d.page} of ${fmt(d.pages)}</span>
    <button class="btn" id="prevPage" ${d.page <= 1 ? 'disabled' : ''}>← Prev</button>
    <button class="btn" id="nextPage" ${d.page >= d.pages ? 'disabled' : ''}>Next →</button></div></div>`;
  const apply = () => { el.dataset.q = $('#fQ').value; el.dataset.status = $('#fStatus').value; el.dataset.program = $('#fProgram').value; appPage = 1; render(); };
  $('#fGo').onclick = apply;
  $('#fQ').onkeydown = e => { if (e.key === 'Enter') apply(); };
  $('#prevPage').onclick = () => { appPage--; render(); };
  $('#nextPage').onclick = () => { appPage++; render(); };
  el.querySelectorAll('tr.clickable').forEach(tr => tr.onclick = () => openApplication(+tr.dataset.id));
}

async function openApplication(id) {
  const r = await api('/api/applications/' + id);
  $('#modalCard').innerHTML = `
    <h2>${esc(r.applicant)}</h2>
    <p class="hint">${esc(r.code)} · ${esc(r.email)} · reviewer ${esc(r.reviewer)}</p>
    <div class="kv">
      <div><b>Program</b>${esc(r.program)} (${esc(r.program_code)})</div>
      <div><b>Status</b>${pill(r.status)}</div>
      <div><b>Campus / channel</b>${esc(r.campus)} · ${esc(r.channel)}</div>
      <div><b>Submitted / decision</b>${esc(r.submitted_date)}${r.decision_date ? ' → ' + esc(r.decision_date) : ''}</div>
      <div><b>GPA · entrance · merit</b>${Number(r.gpa).toFixed(2)} · ${Number(r.entrance_score).toFixed(1)} · <b>${Number(r.merit).toFixed(1)}</b></div>
      <div><b>Scholarship</b>${r.scholarship ? rp(r.scholarship) : '—'}</div>
      <div><b>Fee paid</b>${rp(r.fee_paid)}</div>
      <div><b>Deposit paid</b>${rp(r.deposit_paid)}</div>
    </div>
    ${r.flag ? `<p class="flag">⚠ ${esc(r.flag)}</p>` : ''}
    <h3 style="color:var(--burgundy);margin:.8rem 0 .4rem">Documents</h3>
    <div class="table-wrap"><table><tr><th>Document</th><th>Status</th><th>Received</th><th>Note</th></tr>
    ${r.documents.map(doc => `<tr><td>${esc(doc.name)}</td><td>${pill(doc.status)}</td><td>${esc(doc.received_date || '—')}</td><td>${esc(doc.note)}</td></tr>`).join('')}
    </table></div>
    <div class="actions">
      ${r.transitions.map(to => `<button class="btn ${to === 'enrolled' || to === 'offered' ? 'primary' : ''}" data-to="${to}">Move to ${STATUS_LABEL[to]}</button>`).join('')}
      <button class="btn" id="closeModal">Close</button>
    </div>`;
  $('#modal').classList.remove('hidden');
  $('#closeModal').onclick = closeModal;
  document.querySelectorAll('[data-to]').forEach(b => b.onclick = async () => {
    try {
      await api(`/api/applications/${id}/transition`, { method: 'POST', body: JSON.stringify({ to: b.dataset.to }) });
      toast(`${r.code} moved to ${STATUS_LABEL[b.dataset.to]}`);
      closeModal(); render();
    } catch (e) { toast(e.message, true); }
  });
}
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

async function viewPrograms(el) {
  const d = await api('/api/programs');
  el.innerHTML = `<div class="grid cols-3">${d.rows.map(p => {
    const fill = Math.round(p.enrolled / p.seats * 100);
    return `<div class="card program-card"><h3>${esc(p.name)}</h3><div class="faculty">${esc(p.faculty)} · merit cutoff ${p.cutoff}</div>
      <div class="seat-track"><i style="width:${fill}%"></i></div>
      <div class="nums"><span>Enrolled <b>${fmt(p.enrolled)}</b></span><span>Seats <b>${fmt(p.seats)}</b></span><span>Fill <b>${fill}%</b></span></div>
      <div class="nums"><span>Applications <b>${fmt(p.applications)}</b></span><span>Offered <b>${fmt(p.offered)}</b></span><span>Waitlisted <b>${fmt(p.waitlisted)}</b></span></div>
      <div class="nums"><span>Tuition / semester</span><b>${rp(p.tuition)}</b></div></div>`;
  }).join('')}</div>`;
}

async function viewDocuments(el) {
  const status = el.dataset.docStatus || '';
  const d = await api('/api/documents?status=' + status);
  el.innerHTML = `
  <div class="toolbar"><select id="docStatus"><option value="">All document statuses</option>
    ${['missing', 'rejected', 'pending', 'verified'].map(s => `<option value="${s}" ${s === status ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}
  </select><span class="hint">${d.counts.map(c => `${c.status}: ${fmt(c.n)}`).join(' · ')}</span></div>
  <div class="card"><div class="table-wrap"><table>
    <tr><th>Document</th><th>Applicant</th><th>Program</th><th>Application</th><th>Doc status</th><th>Note</th></tr>
    ${d.rows.map(r => `<tr><td>${esc(r.name)}</td><td><b>${esc(r.applicant)}</b><br><span class="hint">${esc(r.code)}</span></td>
      <td>${esc(r.program)}</td><td>${pill(r.app_status)}</td><td>${pill(r.status)}</td><td>${esc(r.note)}</td></tr>`).join('')}
  </table></div><p class="hint" style="margin-top:.7rem">Queue is ordered missing first, then rejected, then pending — the order a registrar works it.</p></div>`;
  $('#docStatus').onchange = e => { el.dataset.docStatus = e.target.value; render(); };
}

async function viewMerit(el) {
  const program = el.dataset.meritProgram || 'CS';
  const d = await api('/api/merit?program=' + program);
  el.innerHTML = `
  <div class="toolbar"><select id="meritProgram">${['CS', 'BA', 'NS', 'DS', 'PS', 'AR', 'ED', 'LW'].map(c => `<option ${c === program ? 'selected' : ''}>${c}</option>`).join('')}</select>
  <span class="hint">Merit = GPA (40%) + entrance score (60%). Cutoff shown per program.</span></div>
  <div class="card"><div class="table-wrap"><table>
    <tr><th>Rank</th><th>Applicant</th><th>GPA</th><th>Entrance</th><th>Merit</th><th>Scholarship</th><th>Status</th></tr>
    ${d.rows.map((r, i) => `<tr><td><b>${i + 1}</b></td><td>${esc(r.applicant)}<br><span class="hint">${esc(r.code)}</span></td>
      <td>${Number(r.gpa).toFixed(2)}</td><td>${Number(r.entrance_score).toFixed(1)}</td><td><b>${Number(r.merit).toFixed(1)}</b></td>
      <td>${r.scholarship ? rp(r.scholarship) : '—'}</td><td>${pill(r.status)}</td></tr>`).join('')}
  </table></div></div>`;
  $('#meritProgram').onchange = e => { el.dataset.meritProgram = e.target.value; render(); };
}

function viewImport(el) {
  el.innerHTML = `
  <div class="grid cols-2">
    <div class="card"><h3>Import applications</h3>
      <p class="hint" style="margin-bottom:1rem">CSV or XLSX. English and Indonesian headers are both accepted
      (nama, jurusan, tanggal daftar, ipk, skor tes, beasiswa). Dates may be ISO, DD/MM/YYYY or Excel serials;
      money may look like Rp12.500.000. Re-importing the same file is safe: known email + program pairs count as duplicates.</p>
      <div class="drop"><input type="file" id="importFile" accept=".csv,.xlsx">
      <p class="hint" style="margin-top:.6rem">Sample: samples/messy-application-import.csv</p></div>
      <div id="importReport" style="margin-top:1rem"></div>
    </div>
    <div class="card"><h3>Export register</h3>
      <p class="hint" style="margin-bottom:1rem">Full application register with program, merit, scholarship, fees and status.
      Formula-leading cells are neutralized in CSV; XLSX cells are written as text.</p>
      <div class="actions" style="margin-top:0">
        <a class="btn primary" href="/api/export?format=csv">Download CSV</a>
        <a class="btn gold" href="/api/export?format=xlsx">Download XLSX</a>
      </div>
      <h3 style="margin-top:1.6rem">Manual entry</h3>
      <p class="hint">Use “+ New application” for counter intake. Duplicate email + program pairs are refused.</p>
    </div>
  </div>`;
  $('#importFile').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    const buf = await file.arrayBuffer();
    try {
      const res = await fetch('/api/import?name=' + encodeURIComponent(file.name), { method: 'POST', body: buf });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error || 'Import failed');
      $('#importReport').innerHTML = `<div class="report"><b>${esc(file.name)}</b><br>
        Received ${fmt(r.received)} = inserted <b>${fmt(r.inserted)}</b> + failed <b>${fmt(r.failed)}</b> + duplicates <b>${fmt(r.duplicates)}</b>
        ${r.errors.length ? '<br>' + r.errors.map(esc).join('<br>') : ''}</div>`;
      toast('Import finished');
    } catch (err) { toast(err.message, true); }
  };
}

async function viewAudit(el) {
  const d = await api('/api/audit');
  el.innerHTML = `<div class="card"><div class="table-wrap"><table>
    <tr><th>When</th><th>User</th><th>Action</th><th>Detail</th></tr>
    ${d.rows.map(r => `<tr><td>${esc(String(r.created_at).slice(0, 19).replace('T', ' '))}</td><td>${esc(r.user_email)}</td>
      <td><b>${esc(r.action)}</b></td><td>${esc(r.detail)}</td></tr>`).join('')}
  </table></div></div>`;
}

function openNew() {
  $('#modalCard').innerHTML = `
    <h2>New application</h2><p class="hint">Counter intake. The application starts as Submitted with documents pending.</p>
    <form id="newForm" style="margin-top:1rem">
      <label>Applicant name<input name="applicant" required placeholder="Full name"></label>
      <label>Email<input name="email" type="email" required placeholder="applicant@example.com"></label>
      <label>Program<select name="program">
        <option value="CS">Computer Science</option><option value="BA">Business Administration</option>
        <option value="NS">Nursing</option><option value="DS">Data Science</option>
        <option value="PS">Psychology</option><option value="AR">Architecture</option>
        <option value="ED">Education</option><option value="LW">Law</option></select></label>
      <label>Campus<select name="campus"><option>Jakarta Main</option><option>Depok Garden</option>
        <option>Surabaya East</option><option>Bandung Hill</option><option>Online Hybrid</option></select></label>
      <label>GPA (0–4)<input name="gpa" type="number" step="0.01" min="0" max="4" required placeholder="3.50"></label>
      <label>Entrance score (0–100)<input name="entrance_score" type="number" step="0.1" min="0" max="100" required placeholder="82"></label>
      <div class="actions"><button class="btn primary" type="submit">Save application</button>
      <button class="btn" type="button" id="closeModal">Cancel</button></div>
    </form>`;
  $('#modal').classList.remove('hidden');
  $('#closeModal').onclick = closeModal;
  $('#newForm').onsubmit = async e => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api('/api/applications', { method: 'POST', body: JSON.stringify(b) });
      toast('Application saved'); closeModal();
      view = 'applications'; appPage = 1; render();
    } catch (err) { toast(err.message, true); }
  };
}

async function boot() {
  try { me = await api('/api/me'); } catch { me = null; }
  if (!me) { $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); return; }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#userBox').innerHTML = `<b>${esc(me.name)}</b><br><span style="opacity:.75">${esc(me.email)} · ${esc(me.role)}</span>`;
  $('#resetBtn').style.display = me.role === 'admin' ? '' : 'none';
  render();
}
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  try {
    me = await api('/api/login', { method: 'POST', body: JSON.stringify({ email: $('#loginEmail').value, password: $('#loginPass').value }) });
    boot();
  } catch (err) { $('#loginError').textContent = err.message; }
};
$('#logoutBtn').onclick = async () => { await api('/api/logout', { method: 'POST' }); me = null; boot(); };
$('#resetBtn').onclick = async () => {
  if (!confirm('Reset the demo workspace to seed data?')) return;
  try { await api('/api/reset', { method: 'POST' }); toast('Demo data reset'); render(); }
  catch (e) { toast(e.message, true); }
};
$('#newBtn').onclick = openNew;
document.querySelectorAll('#nav button').forEach(b => b.onclick = () => { view = b.dataset.view; render(); });
boot();
