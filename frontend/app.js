(() => {
  const STORAGE_KEY = 'librams_offline_v1';
  const FINE_PER_DAY = 10;

  let appState = null;
  let currentTab = 'dashboard';
  let currentLoanFilter = 'all';
  let currentUserId = 1; // Defaults to Librarian
  let usingBackend = true;

  // --- Utilities ---
  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, type = 'success') {
    const box = $('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function isoOffset(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function diffDays(aIso, bIso) {
    const a = new Date(aIso + 'T00:00:00');
    const b = new Date(bIso + 'T00:00:00');
    return Math.round((a - b) / (1000 * 60 * 60 * 24));
  }

  // --- Offline Fallback Engine (Zero-Crash Viva Guarantee) ---
  function getSeedOffline() {
    return {
      books: [
        { id: 1, isbn: '978-0132350884', title: 'Clean Code', author: 'Robert C. Martin', category: 'Computer Science', rack_location: 'Rack CS-01', total_copies: 5, available_copies: 4, published_year: 2008 },
        { id: 2, isbn: '978-0262033848', title: 'Introduction to Algorithms', author: 'Thomas H. Cormen', category: 'Computer Science', rack_location: 'Rack CS-02', total_copies: 4, available_copies: 2, published_year: 2022 },
        { id: 3, isbn: '978-0201633610', title: 'Design Patterns', author: 'Erich Gamma et al.', category: 'Computer Science', rack_location: 'Rack CS-03', total_copies: 3, available_copies: 3, published_year: 1994 },
        { id: 4, isbn: '978-1492040347', title: 'Designing Data-Intensive Applications', author: 'Martin Kleppmann', category: 'Computer Science', rack_location: 'Rack CS-04', total_copies: 4, available_copies: 3, published_year: 2017 },
        { id: 5, isbn: '978-0387985091', title: 'Linear Algebra Done Right', author: 'Sheldon Axler', category: 'Mathematics', rack_location: 'Rack MA-01', total_copies: 3, available_copies: 3, published_year: 2015 },
        { id: 6, isbn: '978-0062316097', title: 'Sapiens: A Brief History', author: 'Yuval Noah Harari', category: 'History', rack_location: 'Rack HS-01', total_copies: 4, available_copies: 4, published_year: 2015 },
      ],
      members: [
        { id: 1, member_code: 'LIB-ADM-01', name: 'Lakshya Shukla', email: 'lakshya.admin@campus.edu', role: 'librarian', department: 'Central Library', max_books: 10, status: 'active' },
        { id: 2, member_code: 'LIB-STU-101', name: 'Aarav Sharma', email: 'aarav.sharma@campus.edu', role: 'student', department: 'BCA 5th Sem', max_books: 3, status: 'active' },
        { id: 3, member_code: 'LIB-STU-102', name: 'Priya Verma', email: 'priya.verma@campus.edu', role: 'student', department: 'BCA 5th Sem', max_books: 3, status: 'active' },
        { id: 4, member_code: 'LIB-FAC-201', name: 'Dr. Nihal Kumar', email: 'nihal.kumar@campus.edu', role: 'faculty', department: 'School of IT', max_books: 5, status: 'active' },
      ],
      loans: [
        { id: 1, book_id: 1, member_id: 2, issue_date: isoOffset(-4), due_date: isoOffset(10), return_date: null, fine_amount: 0, fine_paid: false, status: 'issued', issued_by: 'Lakshya Shukla' },
        { id: 2, book_id: 2, member_id: 2, issue_date: isoOffset(-19), due_date: isoOffset(-5), return_date: null, fine_amount: 0, fine_paid: false, status: 'issued', issued_by: 'Lakshya Shukla' },
        { id: 3, book_id: 4, member_id: 3, issue_date: isoOffset(-17), due_date: isoOffset(-3), return_date: null, fine_amount: 0, fine_paid: false, status: 'issued', issued_by: 'Lakshya Shukla' },
        { id: 4, book_id: 2, member_id: 4, issue_date: isoOffset(-2), due_date: isoOffset(28), return_date: null, fine_amount: 0, fine_paid: false, status: 'issued', issued_by: 'Lakshya Shukla' },
      ],
    };
  }

  function loadOfflineRaw() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved);
    const seed = getSeedOffline();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }

  function saveOfflineRaw(raw) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
  }

  function buildStateFromRaw(raw) {
    const today = isoOffset(0);
    const bookMap = Object.fromEntries(raw.books.map((b) => [b.id, b]));
    const memberMap = Object.fromEntries(raw.members.map((m) => [m.id, m]));

    const loans = raw.loans
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((l) => {
        const b = bookMap[l.book_id] || {};
        const m = memberMap[l.member_id] || {};
        const overdueDays = l.status === 'issued' ? Math.max(0, diffDays(today, l.due_date)) : Math.max(0, diffDays(l.return_date || today, l.due_date));
        const fine = l.status === 'issued' ? overdueDays * FINE_PER_DAY : l.fine_amount;
        return {
          ...l,
          book_title: b.title || 'Unknown Book',
          book_isbn: b.isbn || '',
          book_category: b.category || '',
          member_name: m.name || 'Unknown Member',
          member_code: m.member_code || '',
          member_role: m.role || 'student',
          fine_amount: fine,
          is_overdue: l.status === 'issued' && overdueDays > 0,
          overdue_days: overdueDays,
        };
      });

    const members = raw.members.map((m) => {
      const active_borrowed = loans.filter((l) => l.member_id === m.id && l.status === 'issued').length;
      const pending_fine = loans.filter((l) => l.member_id === m.id && l.status === 'issued').reduce((s, l) => s + l.fine_amount, 0);
      const paid_fine = loans.filter((l) => l.member_id === m.id && l.status === 'returned' && l.fine_paid).reduce((s, l) => s + l.fine_amount, 0);
      return { ...m, active_borrowed, pending_fine, paid_fine };
    });

    const catMap = {};
    for (const b of raw.books) {
      if (!catMap[b.category]) catMap[b.category] = { category: b.category, total: 0, available: 0, issued: 0 };
      catMap[b.category].total += b.total_copies;
      catMap[b.category].available += b.available_copies;
      catMap[b.category].issued += b.total_copies - b.available_copies;
    }

    return {
      kpis: {
        total_titles: raw.books.length,
        total_copies: raw.books.reduce((s, b) => s + b.total_copies, 0),
        available_copies: raw.books.reduce((s, b) => s + b.available_copies, 0),
        issued_count: loans.filter((l) => l.status === 'issued').length,
        overdue_count: loans.filter((l) => l.is_overdue).length,
        pending_fines: loans.filter((l) => l.status === 'issued').reduce((s, l) => s + l.fine_amount, 0),
        collected_fines: loans.filter((l) => l.status === 'returned' && l.fine_paid).reduce((s, l) => s + l.fine_amount, 0),
        active_members: members.filter((m) => m.status === 'active').length,
        fine_rate_per_day: FINE_PER_DAY,
      },
      categories: Object.values(catMap),
      books: raw.books.slice().sort((a, b) => b.id - a.id),
      members,
      loans,
    };
  }

  // --- API Layer with Automatic Offline Fallback ---
  async function apiRequest(url, options = {}) {
    try {
      const res = await fetch(url, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      usingBackend = true;
      updateModeBadge();
      return data;
    } catch (err) {
      if (err.message && usingBackend && !err.message.includes('Failed to fetch') && !err.message.includes('NetworkError')) {
        throw err; // Real validation error from server
      }
      usingBackend = false;
      updateModeBadge();
      return null; // Caller triggers offline handler
    }
  }

  function updateModeBadge() {
    const dot = document.querySelector('#modeBadge .pulse-dot');
    const txt = $('modeText');
    if (usingBackend) {
      txt.textContent = 'SQLite API Live';
      dot.style.background = '#10B981';
    } else {
      txt.textContent = 'Offline Mock Mode';
      dot.style.background = '#F59E0B';
    }
  }

  async function loadState() {
    const data = await apiRequest('/api/state');
    if (data) {
      appState = data;
    } else {
      appState = buildStateFromRaw(loadOfflineRaw());
    }
    if (!appState.members.some((m) => m.id === currentUserId)) {
      currentUserId = appState.members[0]?.id || 1;
    }
    renderAll();
  }

  // --- Current Active User (Viva Switcher) ---
  function getCurrentUser() {
    return appState.members.find((m) => m.id === currentUserId) || appState.members[0];
  }

  function isLibrarian() {
    return getCurrentUser()?.role === 'librarian';
  }

  // --- Rendering ---
  function renderAll() {
    renderNavbarUser();
    renderDashboard();
    renderCatalog();
    renderCirculation();
    renderMembers();
  }

  function renderNavbarUser() {
    const user = getCurrentUser();
    if (!user) return;
    const initials = user.name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();
    $('currentAvatar').textContent = initials;
    $('currentUserName').textContent = user.name.split(' ')[0];
    $('currentUserRole').textContent = user.role.charAt(0).toUpperCase() + user.role.slice(1);

    const roleList = $('roleList');
    roleList.innerHTML = appState.members
      .map(
        (m) => `
      <button class="role-option ${m.id === user.id ? 'active' : ''}" data-switch-user="${m.id}">
        <div>
          <div style="font-weight:700">${esc(m.name)}</div>
          <div class="muted" style="font-size:0.7rem">${esc(m.member_code)} · ${esc(m.department)}</div>
        </div>
        <span class="badge ${m.role === 'librarian' ? 'badge-emerald' : m.role === 'faculty' ? 'badge-purple' : 'badge-indigo'}">${esc(m.role)}</span>
      </button>
    `
      )
      .join('');
  }

  function renderDashboard() {
    const user = getCurrentUser();
    const { kpis, categories, loans } = appState;

    $('welcomeHeading').textContent = `Welcome back, ${user.name.split(' ')[0]}`;
    $('welcomeRoleBadge').textContent =
      user.role === 'librarian' ? 'Head Librarian' : user.role === 'faculty' ? 'Faculty Member' : 'Student Portal';

    $('quickAddBookBtn').classList.toggle('hidden', !isLibrarian());
    $('catalogAddBookBtn').classList.toggle('hidden', !isLibrarian());
    $('openAddMemberBtn').classList.toggle('hidden', !isLibrarian());

    // KPI Cards
    $('kpiGrid').innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">Catalog Inventory</span>
        <span class="kpi-value">${kpis.available_copies} <span style="font-size:1rem;color:var(--muted)">/ ${kpis.total_copies}</span></span>
        <span class="kpi-sub">${kpis.total_titles} unique titles in library</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Books Issued</span>
        <span class="kpi-value" style="color:#A5B4FC">${kpis.issued_count}</span>
        <span class="kpi-sub">Active loans across campus</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Overdue &amp; Fines</span>
        <span class="kpi-value" style="color:${kpis.overdue_count > 0 ? '#FDA4AF' : '#6EE7B7'}">₹${kpis.pending_fines}</span>
        <span class="kpi-sub">${kpis.overdue_count} overdue · ₹${kpis.collected_fines} collected</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Active Members</span>
        <span class="kpi-value" style="color:#6EE7B7">${kpis.active_members}</span>
        <span class="kpi-sub">Students, faculty &amp; staff</span>
      </div>
    `;

    // Category Chart
    $('categoryChart').innerHTML = categories
      .map((c) => {
        const availPct = c.total ? Math.round((c.available / c.total) * 100) : 0;
        const issuedPct = 100 - availPct;
        return `
        <div class="chart-row">
          <div class="chart-row-head">
            <span>${esc(c.category)}</span>
            <span class="muted">${c.available} avail · ${c.issued} issued (${c.total} total)</span>
          </div>
          <div class="bar-track">
            <div class="bar-avail" style="width:${availPct}%"></div>
            <div class="bar-issued" style="width:${issuedPct}%"></div>
          </div>
        </div>
      `;
      })
      .join('');

    // Overdue Alerts
    const overdueLoans = loans.filter((l) => l.is_overdue);
    if (overdueLoans.length === 0) {
      $('overdueList').innerHTML = `<div class="muted" style="padding:18px;text-align:center">No overdue books right now. Library circulation is clean!</div>`;
    } else {
      $('overdueList').innerHTML = overdueLoans
        .slice(0, 4)
        .map(
          (l) => `
        <div class="alert-item">
          <div>
            <div class="alert-title">${esc(l.book_title)}</div>
            <div class="alert-meta">${esc(l.member_name)} · ${l.overdue_days}d overdue · Fine: ₹${l.fine_amount}</div>
          </div>
          <button class="btn btn-emerald btn-sm" data-return-loan="${l.id}">Return &amp; Pay</button>
        </div>
      `
        )
        .join('');
    }

    // Recent Circulation Table
    const visibleLoans = isLibrarian() ? loans.slice(0, 6) : loans.filter((l) => l.member_id === user.id).slice(0, 6);
    $('recentLoansBody').innerHTML = visibleLoans.length
      ? visibleLoans.map((l) => renderLoanRow(l, false)).join('')
      : `<tr><td colspan="7" class="muted" style="text-align:center;padding:20px">No circulation records for this member yet.</td></tr>`;
  }

  function renderLoanRow(l, includeSim) {
    const statusBadge =
      l.status === 'returned'
        ? `<span class="badge badge-emerald">Returned</span>`
        : l.is_overdue
        ? `<span class="badge badge-rose">Overdue (${l.overdue_days}d)</span>`
        : `<span class="badge badge-indigo">Issued</span>`;

    const fineText = l.fine_amount > 0 ? `<strong style="color:${l.fine_paid ? '#6EE7B7' : '#FDA4AF'}">₹${l.fine_amount}</strong>` : `<span class="muted">₹0</span>`;

    const actions =
      l.status === 'issued'
        ? `
        <div style="display:flex;gap:6px;justify-content:flex-end">
          ${includeSim ? `<button class="btn btn-secondary btn-sm" title="Simulate +5 overdue days" data-sim-loan="${l.id}">+5d</button>` : ''}
          <button class="btn btn-emerald btn-sm" data-return-loan="${l.id}">Return</button>
        </div>
      `
        : `<span class="muted" style="font-size:0.75rem">${esc(l.return_date || '')}</span>`;

    return `
      <tr>
        <td>
          <div style="font-weight:700">${esc(l.book_title)}</div>
          <div class="muted" style="font-size:0.72rem">${esc(l.book_isbn)}</div>
        </td>
        <td>
          <div>${esc(l.member_name)}</div>
          <div class="muted" style="font-size:0.72rem">${esc(l.member_code)}</div>
        </td>
        <td>${esc(l.issue_date)}</td>
        <td>${esc(l.due_date)}</td>
        <td>${statusBadge}</td>
        <td>${fineText}</td>
        <td class="text-right">${actions}</td>
      </tr>
    `;
  }

  function renderCatalog() {
    const categories = [...new Set(appState.books.map((b) => b.category))];
    const catSelect = $('categoryFilter');
    const prevCat = catSelect.value;
    catSelect.innerHTML = `<option value="all">All Categories</option>` + categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (categories.includes(prevCat)) catSelect.value = prevCat;

    const query = $('bookSearchInput').value.trim().toLowerCase();
    const catVal = catSelect.value;
    const stockVal = $('stockFilter').value;

    const filtered = appState.books.filter((b) => {
      const matchQuery =
        !query ||
        b.title.toLowerCase().includes(query) ||
        b.author.toLowerCase().includes(query) ||
        b.isbn.toLowerCase().includes(query) ||
        b.rack_location.toLowerCase().includes(query);
      const matchCat = catVal === 'all' || b.category === catVal;
      const matchStock =
        stockVal === 'all' || (stockVal === 'available' && b.available_copies > 0) || (stockVal === 'out' && b.available_copies === 0);
      return matchQuery && matchCat && matchStock;
    });

    if (!filtered.length) {
      $('booksGrid').innerHTML = `<div class="card muted" style="grid-column:1/-1;text-align:center">No books match your filters.</div>`;
      return;
    }

    $('booksGrid').innerHTML = filtered
      .map((b) => {
        const pct = Math.round((b.available_copies / b.total_copies) * 100);
        const stockBadge =
          b.available_copies > 0
            ? `<span class="badge badge-emerald">${b.available_copies}/${b.total_copies} Available</span>`
            : `<span class="badge badge-rose">Out of Stock</span>`;

        return `
        <div class="book-card">
          <div>
            <div class="book-top">
              <span class="badge badge-indigo">${esc(b.category)}</span>
              ${stockBadge}
            </div>
            <div class="book-title">${esc(b.title)}</div>
            <div class="book-author">by ${esc(b.author)} · ${b.published_year}</div>
          </div>

          <div>
            <div class="book-meta">
              <span>${esc(b.isbn)}</span>
              <span>${esc(b.rack_location)}</span>
            </div>
            <div class="stock-bar">
              <div class="stock-fill" style="width:${pct}%;background:${b.available_copies > 0 ? 'var(--emerald)' : 'var(--rose)'}"></div>
            </div>
          </div>

          <div class="book-actions">
            <button class="btn btn-indigo btn-sm" style="flex:1" ${b.available_copies === 0 ? 'disabled' : ''} data-quick-issue="${b.id}">
              Issue Book
            </button>
            ${
              isLibrarian()
                ? `<button class="btn btn-secondary btn-sm" data-edit-book="${b.id}">Edit</button>
                   <button class="btn btn-danger btn-sm" data-delete-book="${b.id}">Del</button>`
                : ''
            }
          </div>
        </div>
      `;
      })
      .join('');
  }

  function renderCirculation() {
    const user = getCurrentUser();
    const memberSelect = $('issueMemberSelect');
    const prevMember = memberSelect.value;

    const selectableMembers = isLibrarian() ? appState.members : [user];
    memberSelect.innerHTML = selectableMembers
      .map((m) => `<option value="${m.id}">${esc(m.name)} (${esc(m.member_code)}) — ${m.active_borrowed}/${m.max_books}</option>`)
      .join('');
    if (prevMember && selectableMembers.some((m) => String(m.id) === prevMember)) {
      memberSelect.value = prevMember;
    }

    updateMemberQuotaHint();

    const bookSelect = $('issueBookSelect');
    const availBooks = appState.books.filter((b) => b.available_copies > 0);
    bookSelect.innerHTML = availBooks.length
      ? availBooks.map((b) => `<option value="${b.id}">${esc(b.title)} (${b.available_copies} avail)</option>`).join('')
      : `<option value="">No books available in stock</option>`;

    // Loans Table
    const filtered = appState.loans.filter((l) => {
      if (!isLibrarian() && l.member_id !== user.id) return false;
      if (currentLoanFilter === 'issued') return l.status === 'issued';
      if (currentLoanFilter === 'overdue') return l.is_overdue;
      if (currentLoanFilter === 'returned') return l.status === 'returned';
      return true;
    });

    $('loansTableBody').innerHTML = filtered.length
      ? filtered
          .map((l) => {
            const statusBadge =
              l.status === 'returned'
                ? `<span class="badge badge-emerald">Returned</span>`
                : l.is_overdue
                ? `<span class="badge badge-rose">Overdue (${l.overdue_days}d)</span>`
                : `<span class="badge badge-indigo">Issued</span>`;
            const fineHtml = l.fine_amount > 0 ? `<strong style="color:${l.fine_paid ? '#6EE7B7' : '#FDA4AF'}">₹${l.fine_amount}</strong>` : `<span class="muted">₹0</span>`;
            const actionHtml =
              l.status === 'issued'
                ? `<div style="display:flex;gap:6px;justify-content:flex-end">
                     <button class="btn btn-secondary btn-sm" title="Simulate +5 overdue days for Viva demo" data-sim-loan="${l.id}">+5d</button>
                     <button class="btn btn-emerald btn-sm" data-return-loan="${l.id}">Return</button>
                   </div>`
                : `<span class="muted" style="font-size:0.75rem">Settled ${esc(l.return_date || '')}</span>`;
            return `
              <tr>
                <td>
                  <div style="font-weight:700">${esc(l.book_title)}</div>
                  <div class="muted" style="font-size:0.72rem">${esc(l.book_category)}</div>
                </td>
                <td>
                  <div>${esc(l.member_name)}</div>
                  <div class="muted" style="font-size:0.72rem">${esc(l.member_code)}</div>
                </td>
                <td>
                  <div style="font-size:0.76rem">Out: ${esc(l.issue_date)}</div>
                  <div class="muted" style="font-size:0.74rem">Due: ${esc(l.due_date)}</div>
                </td>
                <td>${statusBadge}</td>
                <td>${fineHtml}</td>
                <td class="text-right">${actionHtml}</td>
              </tr>
            `;
          })
          .join('')
      : `<tr><td colspan="6" class="muted" style="text-align:center;padding:22px">No matching circulation records.</td></tr>`;
  }

  function updateMemberQuotaHint() {
    const id = Number($('issueMemberSelect').value);
    const m = appState.members.find((x) => x.id === id);
    if (!m) {
      $('memberQuotaHint').textContent = '';
      return;
    }
    const rem = m.max_books - m.active_borrowed;
    $('memberQuotaHint').textContent =
      rem > 0
        ? `${m.name} can borrow ${rem} more book(s) (${m.active_borrowed}/${m.max_books} active).`
        : `${m.name} has reached the maximum borrow limit (${m.max_books}). Return a book first.`;
    $('memberQuotaHint').style.color = rem > 0 ? '#94A3B8' : '#FDA4AF';
  }

  function renderMembers() {
    $('membersGrid').innerHTML = appState.members
      .map(
        (m) => `
      <div class="member-card">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span style="font-weight:800;font-size:1.02rem">${esc(m.name)}</span>
            <span class="badge ${m.role === 'librarian' ? 'badge-emerald' : m.role === 'faculty' ? 'badge-purple' : 'badge-indigo'}">${esc(m.role)}</span>
          </div>
          <div class="muted" style="margin-top:3px">${esc(m.member_code)} · ${esc(m.department)}</div>
          <div class="muted" style="font-size:0.75rem">${esc(m.email)}</div>
        </div>
        <div style="text-align:right">
          <div style="font-weight:700;font-size:0.9rem">${m.active_borrowed} / ${m.max_books} Books</div>
          <div style="font-size:0.76rem;color:${m.pending_fine > 0 ? '#FDA4AF' : '#6EE7B7'}">
            Pending Fine: ₹${m.pending_fine}
          </div>
          <div class="muted" style="font-size:0.72rem">Paid: ₹${m.paid_fine}</div>
        </div>
      </div>
    `
      )
      .join('');
  }

  // --- Navigation & Modals ---
  function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.nav-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  function openAddBookModal() {
    $('bookModalTitle').textContent = 'Add New Book';
    $('bookIdInput').value = '';
    $('bookForm').reset();
    $('bookYearInput').value = 2024;
    $('bookCopiesInput').value = 3;
    $('bookIsbnInput').disabled = false;
    openModal('bookModal');
  }

  function openEditBookModal(bookId) {
    const b = appState.books.find((x) => x.id === bookId);
    if (!b) return;
    $('bookModalTitle').textContent = 'Edit Book Details';
    $('bookIdInput').value = b.id;
    $('bookIsbnInput').value = b.isbn;
    $('bookIsbnInput').disabled = true;
    $('bookYearInput').value = b.published_year;
    $('bookTitleInput').value = b.title;
    $('bookAuthorInput').value = b.author;
    $('bookCategoryInput').value = b.category;
    $('bookRackInput').value = b.rack_location;
    $('bookCopiesInput').value = b.total_copies;
    openModal('bookModal');
  }

  // --- Mutations (Backend + Offline Mirror) ---
  async function saveBook(e) {
    e.preventDefault();
    const id = $('bookIdInput').value;
    const payload = {
      isbn: $('bookIsbnInput').value.trim(),
      title: $('bookTitleInput').value.trim(),
      author: $('bookAuthorInput').value.trim(),
      category: $('bookCategoryInput').value,
      rack_location: $('bookRackInput').value.trim(),
      total_copies: Number($('bookCopiesInput').value),
      published_year: Number($('bookYearInput').value),
    };

    try {
      const res = id
        ? await apiRequest(`/api/books/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiRequest('/api/books', { method: 'POST', body: JSON.stringify(payload) });

      if (res) {
        appState = res.state;
        showToast(res.message);
      } else {
        const raw = loadOfflineRaw();
        if (id) {
          const b = raw.books.find((x) => x.id === Number(id));
          const issued = b.total_copies - b.available_copies;
          if (payload.total_copies < issued) throw new Error(`Cannot reduce copies below issued (${issued}).`);
          Object.assign(b, payload, { available_copies: payload.total_copies - issued });
          showToast('Book updated.');
        } else {
          if (raw.books.some((x) => x.isbn === payload.isbn)) throw new Error('ISBN already exists.');
          const nextId = Math.max(0, ...raw.books.map((x) => x.id)) + 1;
          raw.books.push({ id: nextId, ...payload, available_copies: payload.total_copies });
          showToast('Book added to catalog.');
        }
        saveOfflineRaw(raw);
        appState = buildStateFromRaw(raw);
      }
      closeModal('bookModal');
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function deleteBook(bookId) {
    try {
      const res = await apiRequest(`/api/books/${bookId}`, { method: 'DELETE' });
      if (res) {
        appState = res.state;
        showToast(res.message);
      } else {
        const raw = loadOfflineRaw();
        if (raw.loans.some((l) => l.book_id === bookId && l.status === 'issued')) {
          throw new Error('Cannot delete book while copies are currently issued.');
        }
        raw.books = raw.books.filter((b) => b.id !== bookId);
        saveOfflineRaw(raw);
        appState = buildStateFromRaw(raw);
        showToast('Book removed from catalog.');
      }
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function saveMember(e) {
    e.preventDefault();
    const payload = {
      name: $('memberNameInput').value.trim(),
      email: $('memberEmailInput').value.trim(),
      role: $('memberRoleInput').value,
      department: $('memberDeptInput').value.trim(),
    };
    try {
      const res = await apiRequest('/api/members', { method: 'POST', body: JSON.stringify(payload) });
      if (res) {
        appState = res.state;
        showToast(res.message);
      } else {
        const raw = loadOfflineRaw();
        if (raw.members.some((m) => m.email.toLowerCase() === payload.email.toLowerCase())) {
          throw new Error('Email already registered.');
        }
        const nextId = Math.max(0, ...raw.members.map((m) => m.id)) + 1;
        const max_books = payload.role === 'faculty' ? 5 : payload.role === 'librarian' ? 10 : 3;
        const prefix = payload.role === 'faculty' ? 'LIB-FAC' : payload.role === 'librarian' ? 'LIB-ADM' : 'LIB-STU';
        raw.members.push({ id: nextId, member_code: `${prefix}-${100 + nextId}`, ...payload, max_books, status: 'active' });
        saveOfflineRaw(raw);
        appState = buildStateFromRaw(raw);
        showToast('Member registered.');
      }
      $('memberForm').reset();
      closeModal('memberModal');
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function issueBook(e) {
    e.preventDefault();
    const payload = {
      member_id: Number($('issueMemberSelect').value),
      book_id: Number($('issueBookSelect').value),
      days: Number($('issueDaysSelect').value),
      issued_by: getCurrentUser().name,
    };
    if (!payload.book_id) return showToast('Select an available book first.', 'error');

    try {
      const res = await apiRequest('/api/loans/issue', { method: 'POST', body: JSON.stringify(payload) });
      if (res) {
        appState = res.state;
        showToast(res.message);
      } else {
        const raw = loadOfflineRaw();
        const book = raw.books.find((b) => b.id === payload.book_id);
        const member = raw.members.find((m) => m.id === payload.member_id);
        if (!book || book.available_copies <= 0) throw new Error('No copies available.');
        const active = raw.loans.filter((l) => l.member_id === member.id && l.status === 'issued');
        if (active.length >= member.max_books) throw new Error(`${member.name} reached borrow limit (${member.max_books}).`);
        if (active.some((l) => l.book_id === book.id)) throw new Error(`${member.name} already holds this book.`);

        const nextId = Math.max(0, ...raw.loans.map((l) => l.id)) + 1;
        raw.loans.push({
          id: nextId,
          book_id: book.id,
          member_id: member.id,
          issue_date: isoOffset(0),
          due_date: isoOffset(payload.days),
          return_date: null,
          fine_amount: 0,
          fine_paid: false,
          status: 'issued',
          issued_by: payload.issued_by,
        });
        book.available_copies -= 1;
        saveOfflineRaw(raw);
        appState = buildStateFromRaw(raw);
        showToast(`Issued "${book.title}" to ${member.name}.`);
      }
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function returnLoan(loanId) {
    try {
      const res = await apiRequest(`/api/loans/${loanId}/return`, { method: 'POST' });
      if (res) {
        appState = res.state;
        showToast(res.message);
      } else {
        const raw = loadOfflineRaw();
        const loan = raw.loans.find((l) => l.id === loanId);
        if (!loan || loan.status === 'returned') throw new Error('Loan already returned.');
        const today = isoOffset(0);
        const overdue = Math.max(0, diffDays(today, loan.due_date));
        loan.status = 'returned';
        loan.return_date = today;
        loan.fine_amount = overdue * FINE_PER_DAY;
        loan.fine_paid = true;
        const book = raw.books.find((b) => b.id === loan.book_id);
        if (book) book.available_copies = Math.min(book.total_copies, book.available_copies + 1);
        saveOfflineRaw(raw);
        appState = buildStateFromRaw(raw);
        showToast(`Book returned. Fine settled: ₹${loan.fine_amount}.`);
      }
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function simulateOverdue(loanId) {
    try {
      const res = await apiRequest(`/api/loans/${loanId}/simulate-overdue`, { method: 'POST' });
      if (res) {
        appState = res.state;
        showToast(res.message);
      } else {
        const raw = loadOfflineRaw();
        const loan = raw.loans.find((l) => l.id === loanId);
        if (!loan || loan.status !== 'issued') return;
        const d = new Date(loan.due_date + 'T00:00:00');
        d.setDate(d.getDate() - 5);
        loan.due_date = d.toISOString().slice(0, 10);
        saveOfflineRaw(raw);
        appState = buildStateFromRaw(raw);
        showToast('Simulated +5 days elapsed.');
      }
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function resetDemo() {
    const res = await apiRequest('/api/reset', { method: 'POST' });
    if (res) {
      appState = res.state;
    } else {
      localStorage.removeItem(STORAGE_KEY);
      appState = buildStateFromRaw(loadOfflineRaw());
    }
    showToast('Demo library database reset.');
    renderAll();
  }

  // --- Event Listeners ---
  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-tab]');
    if (navBtn) {
      switchTab(navBtn.dataset.tab);
      return;
    }
    const jumpBtn = e.target.closest('[data-jump]');
    if (jumpBtn) {
      switchTab(jumpBtn.dataset.jump);
      return;
    }
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) {
      closeModal(closeBtn.dataset.close);
      return;
    }
    const switchUserBtn = e.target.closest('[data-switch-user]');
    if (switchUserBtn) {
      currentUserId = Number(switchUserBtn.dataset.switchUser);
      $('roleMenu').classList.add('hidden');
      showToast(`Switched active user to ${getCurrentUser().name}`);
      renderAll();
      return;
    }
    const retBtn = e.target.closest('[data-return-loan]');
    if (retBtn) {
      returnLoan(Number(retBtn.dataset.returnLoan));
      return;
    }
    const simBtn = e.target.closest('[data-sim-loan]');
    if (simBtn) {
      simulateOverdue(Number(simBtn.dataset.simLoan));
      return;
    }
    const quickIssue = e.target.closest('[data-quick-issue]');
    if (quickIssue) {
      switchTab('circulation');
      $('issueBookSelect').value = quickIssue.dataset.quickIssue;
      return;
    }
    const editBook = e.target.closest('[data-edit-book]');
    if (editBook) {
      openEditBookModal(Number(editBook.dataset.editBook));
      return;
    }
    const delBook = e.target.closest('[data-delete-book]');
    if (delBook) {
      deleteBook(Number(delBook.dataset.deleteBook));
      return;
    }
    const loanFilter = e.target.closest('[data-loan-filter]');
    if (loanFilter) {
      currentLoanFilter = loanFilter.dataset.loanFilter;
      document.querySelectorAll('[data-loan-filter]').forEach((b) => b.classList.toggle('active', b === loanFilter));
      renderCirculation();
      return;
    }

    if (!e.target.closest('.role-switcher')) {
      $('roleMenu').classList.add('hidden');
    }
  });

  $('roleDropdownBtn').addEventListener('click', () => $('roleMenu').classList.toggle('hidden'));
  $('refreshBtn').addEventListener('click', loadState);
  $('quickIssueBtn').addEventListener('click', () => switchTab('circulation'));
  $('quickAddBookBtn').addEventListener('click', openAddBookModal);
  $('catalogAddBookBtn').addEventListener('click', openAddBookModal);
  $('openAddMemberBtn').addEventListener('click', () => openModal('memberModal'));
  $('resetDemoBtn').addEventListener('click', resetDemo);

  $('bookForm').addEventListener('submit', saveBook);
  $('memberForm').addEventListener('submit', saveMember);
  $('issueForm').addEventListener('submit', issueBook);
  $('issueMemberSelect').addEventListener('change', updateMemberQuotaHint);

  $('bookSearchInput').addEventListener('input', renderCatalog);
  $('categoryFilter').addEventListener('change', renderCatalog);
  $('stockFilter').addEventListener('change', renderCatalog);

  const initialHash = window.location.hash.replace('#', '');
  if (['dashboard', 'catalog', 'circulation', 'members', 'info'].includes(initialHash)) {
    switchTab(initialHash);
  }

  loadState();
})();
