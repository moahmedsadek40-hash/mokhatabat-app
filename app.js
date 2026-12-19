/* =========================================================
   نظام إدارة المخاطبات — الإدارة العامة لمأمونية مياه الشرب والصرف الصحي
   إدارة توكيد الاستدامة
   ========================================================= */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://nkzovbwigkwmcvgzhvje.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_RGvazRnnuzAatlUNGA0vTw_SRAcl0uD';
  var TOKEN_KEY = 'mokh_session_token_v1';

  var DEFAULT_TYPES = ['مياه', 'صرف صحي', 'حمأة'];
  var DEFAULT_RECIPIENTS = ['وزارة الصحة', 'الجهاز التنظيمي', 'القابضة', 'شركات تابعة'];
  var DEFAULT_GOVS = ['القاهرة', 'الجيزة', 'الإسكندرية', 'القليوبية', 'الشرقية', 'الغربية', 'المنوفية',
    'البحيرة', 'كفر الشيخ', 'الدقهلية', 'دمياط', 'بورسعيد', 'الإسماعيلية', 'السويس', 'شمال سيناء',
    'جنوب سيناء', 'بني سويف', 'الفيوم', 'المنيا', 'أسيوط', 'سوهاج', 'قنا', 'الأقصر', 'أسوان',
    'البحر الأحمر', 'الوادي الجديد', 'مطروح'];

  var state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    passwordEnabled: true,
    letters: [],
    filters: { from: '', to: '', recipient: '', system_type: '', governorate: '', issue_no: '', system_name: '', plan_code: '' },
    exactGov: false,
    sort: { key: 'date', dir: 'desc' },
    page: 1,
    pageSize: 5,
    selected: {},
    loading: false,
    pollTimer: null
  };

  /* ---------------- helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined && html !== null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtDate(d) {
    if (!d) return '—';
    var p = String(d).slice(0, 10).split('-');
    if (p.length !== 3) return d;
    return p[2] + '/' + p[1] + '/' + p[0];
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function normKey(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  }
  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
    return out;
  }
  function toast(msg, kind) {
    var t = el('div', 'toast ' + (kind || ''), esc(msg));
    $('toastRoot').appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }
  function typeBadge(t) {
    var cls = t === 'صرف صحي' ? 'sewage' : (t === 'حمأة' ? 'sludge' : 'water');
    return '<span class="type-badge ' + cls + '">' + esc(t) + '</span>';
  }
  function icon(name) {
    var p = {
      eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
      copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
      edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
      trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>'
    }[name] || '';
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  }

  /* ---------------- api ---------------- */
  function rpc(fn, body, timeoutMs) {
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 12000);
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + fn, {
      signal: ctrl ? ctrl.signal : undefined,
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (!r.ok) {
          var err = new Error((data && data.message) || ('HTTP ' + r.status));
          err.code = data && data.code;
          err.status = r.status;
          throw err;
        }
        return data;
      });
    }).catch(function (e) {
      if (e && (e.name === 'AbortError' || /abort/i.test(e.message || ''))) {
        var te = new Error('timeout');
        te.timeout = true;
        throw te;
      }
      throw e;
    }).then(function (v) {
      clearTimeout(timer);
      return v;
    }, function (e) {
      clearTimeout(timer);
      throw e;
    });
  }
  function isAuthError(e) {
    return e && (e.code === '28000' || e.status === 401 || e.status === 403 ||
      /unauthorized/i.test(e.message || ''));
  }

  /* ---------------- boot ---------------- */
  function boot() {
    bindUI();
    showLogin();
    setLoginStatus('بيحمّل…');
    $('connError').classList.add('hidden');
    rpc('app_status', {}, 9000).then(function (st) {
      state.passwordEnabled = !!(st && st.password_enabled);
      setLoginStatus('');
      if (state.passwordEnabled && !state.token) {
        showLogin();
      } else {
        enterApp();
      }
    }).catch(function (e) {
      setLoginStatus('');
      setLoginError('');
      $('connError').classList.remove('hidden');
    });
  }

  function showLogin() {
    $('app').classList.add('hidden');
    $('loginScreen').classList.remove('hidden');
    setTimeout(function () { var p = $('passwordInput'); if (p) p.focus(); }, 60);
  }
  function setLoginStatus(msg) {
    var box = $('loginStatus');
    if (!box) return;
    if (!msg) { box.classList.add('hidden'); box.textContent = ''; return; }
    box.textContent = msg;
    box.classList.remove('hidden');
  }
  function setLoginError(msg) {
    var box = $('loginError');
    if (!msg) { box.classList.add('hidden'); box.textContent = ''; return; }
    box.textContent = msg;
    box.classList.remove('hidden');
  }
  function enterApp() {
    $('loginScreen').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('btnLogout').classList.toggle('hidden', !state.passwordEnabled);
    loadLetters(true);
    startPolling();
  }

  function doLogin(password) {
    var btn = $('loginBtn');
    btn.disabled = true; btn.textContent = 'جارٍ التحقق...';
    setLoginError('');
    $('connError').classList.add('hidden');
    rpc('app_login', { p_password: password }, 12000).then(function (res) {
      if (res && res.ok) {
        if (res.token) {
          state.token = res.token;
          localStorage.setItem(TOKEN_KEY, res.token);
        }
        state.passwordEnabled = !!res.password_enabled;
        enterApp();
      } else {
        setLoginError('كلمة المرور غير صحيحة. حاول مرة أخرى.');
      }
    }).catch(function (e) {
      if (e && e.timeout) {
        $('connError').classList.remove('hidden');
        setLoginError('الاتصال بطيء أو مقطوع. اضغط «إعادة المحاولة».');
      } else {
        setLoginError('تعذر التحقق الآن. تحقق من الاتصال وحاول مرة أخرى.');
      }
    }).then(function () {
      btn.disabled = false; btn.textContent = 'دخول';
    });
  }

  /* ---------------- data ---------------- */
  function loadLetters(silent) {
    if (!silent) state.loading = true;
    return rpc('letters_list', { p_token: state.token }).then(function (rows) {
      state.letters = Array.isArray(rows) ? rows : [];
      state.selected = {};
      renderAll();
      state.loading = false;
    }).catch(function (e) {
      state.loading = false;
      if (isAuthError(e)) {
        state.token = '';
        localStorage.removeItem(TOKEN_KEY);
        showLogin();
        setLoginError('انتهت الجلسة. من فضلك أدخل كلمة المرور مرة أخرى.');
      } else {
        showDataError(e);
      }
    });
  }

  function showDataError(e) {
    var bar = $('dataErrorBar');
    if (!bar) {
      bar = el('div', 'data-error-bar');
      bar.id = 'dataErrorBar';
      bar.innerHTML = '<span>تعذر تحميل البيانات من قاعدة البيانات. تأكد من الإنترنت ثم أعد المحاولة.</span>' +
        '<button type="button" class="btn light" id="dataRetry" style="color:#7a5a11;border-color:#f2dfae;background:#fff">إعادة المحاولة</button>';
      var main = document.querySelector('main');
      if (main) main.insertBefore(bar, main.firstChild);
      bar.querySelector('#dataRetry').addEventListener('click', function () {
        bar.remove();
        loadLetters();
      });
    }
  }
  function startPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(function () {
      if (document.hidden) return;
      if (document.querySelector('.modal-backdrop')) return;
      loadLetters(true);
    }, 30000);
  }

  /* ---------------- options ---------------- */
  function allTypes() { return uniq(DEFAULT_TYPES.concat(state.letters.map(function (l) { return l.system_type; }))); }
  function allRecipients() { return uniq(DEFAULT_RECIPIENTS.concat(state.letters.map(function (l) { return l.recipient; }))); }
  function allGovs() { return uniq(DEFAULT_GOVS.concat(state.letters.map(function (l) { return normKey(l.governorate); }))); }

  function fillSelect(sel, values, keepFirst) {
    var current = sel.value;
    var first = keepFirst ? sel.querySelector('option') : null;
    sel.innerHTML = '';
    if (first) sel.appendChild(first);
    values.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v; o.textContent = v;
      sel.appendChild(o);
    });
    if (current) sel.value = current;
  }

  function refreshOptions() {
    fillSelect($('system_type'), allTypes(), true);
    fillSelect($('recipient'), allRecipients(), true);
    var dl = $('governoratesList');
    dl.innerHTML = '';
    allGovs().forEach(function (g) {
      var o = document.createElement('option'); o.value = g; dl.appendChild(o);
    });
    fillSelect($('f_recipient'), allRecipients(), true);
    fillSelect($('f_system_type'), allTypes(), true);
  }

  /* ---------------- filtering / sorting ---------------- */
  function filtered() {
    var f = state.filters;
    var q = function (v) { return String(v == null ? '' : v).toLowerCase().trim(); };
    return state.letters.filter(function (l) {
      if (f.from && String(l.date).slice(0, 10) < f.from) return false;
      if (f.to && String(l.date).slice(0, 10) > f.to) return false;
      if (f.recipient && l.recipient !== f.recipient) return false;
      if (f.system_type && l.system_type !== f.system_type) return false;
      if (f.governorate) {
        var gv = q(l.governorate), gf = q(f.governorate);
        if (state.exactGov ? gv !== gf : gv.indexOf(gf) === -1) return false;
      }
      if (f.issue_no && q(l.issue_no).indexOf(q(f.issue_no)) === -1) return false;
      if (f.system_name && q(l.system_name).indexOf(q(f.system_name)) === -1) return false;
      if (f.plan_code) {
        var term = q(f.plan_code);
        if (q(l.plan_code).indexOf(term) === -1 && q(l.letter_no).indexOf(term) === -1) return false;
      }
      return true;
    });
  }

  function sorted(rows) {
    var k = state.sort.key, dir = state.sort.dir === 'asc' ? 1 : -1;
    return rows.slice().sort(function (a, b) {
      var va = a[k], vb = b[k];
      if (k === 'date') {
        va = String(va || ''); vb = String(vb || '');
        if (va === vb) return 0;
        return va < vb ? -dir : dir;
      }
      va = String(va == null ? '' : va).toLowerCase();
      vb = String(vb == null ? '' : vb).toLowerCase();
      if (va === vb) return 0;
      return va < vb ? -dir : dir;
    });
  }


  /* ---------------- dashboard interactions ---------------- */
  function syncFilterInputs() {
    ['f_from','f_to','f_recipient','f_system_type','f_governorate','f_issue_no','f_system_name','f_plan_code'].forEach(function (id) {
      var node = $(id);
      if (node) node.value = state.filters[id.slice(2)] || '';
    });
  }

  function activeChips() {
    var f = state.filters, out = [];
    if (f.governorate) out.push({ k: 'governorate', t: 'المحافظة: ' + f.governorate });
    if (f.system_type) out.push({ k: 'system_type', t: 'نوع الخطة: ' + f.system_type });
    if (f.recipient) out.push({ k: 'recipient', t: 'الجهة: ' + f.recipient });
    if (f.from || f.to) out.push({ k: 'range', t: (f.from ? 'من ' + fmtDate(f.from) : '') + (f.to ? ' إلى ' + fmtDate(f.to) : '') });
    if (f.issue_no) out.push({ k: 'issue_no', t: 'رقم الإصدار: ' + f.issue_no });
    if (f.system_name) out.push({ k: 'system_name', t: 'الاسم: ' + f.system_name });
    if (f.plan_code) out.push({ k: 'plan_code', t: 'الكود/الرقم: ' + f.plan_code });
    return out;
  }

  function renderChips() {
    var box = $('activeFilters');
    if (!box) return;
    var chips = activeChips();
    if (!chips.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.classList.remove('hidden');
    box.innerHTML = '<span class="lbl">الفلتر النشط:</span>' +
      chips.map(function (c) {
        return '<span class="chip-filter">' + esc(c.t) + '<button type="button" data-clear="' + c.k + '" title="إزالة الفلتر">×</button></span>';
      }).join('') +
      (chips.length > 1 ? '<button type="button" class="chip-clear" data-clear="all">مسح كل الفلاتر</button>' : '');
  }

  function clearFilterKey(k) {
    if (k === 'governorate' || k === 'all') state.exactGov = false;
    if (k === 'range') { state.filters.from = ''; state.filters.to = ''; }
    else if (k === 'all') { state.filters = { from: '', to: '', recipient: '', system_type: '', governorate: '', issue_no: '', system_name: '', plan_code: '' }; }
    else { state.filters[k] = ''; }
    syncFilterInputs();
    state.page = 1;
    renderTable();
    renderChips();
  }

  function monthBounds(key) {
    var y = parseInt(key.slice(0, 4), 10), m = parseInt(key.slice(5, 7), 10);
    var last = new Date(y, m, 0).getDate();
    return { from: key + '-01', to: key + '-' + String(last).padStart(2, '0') };
  }

  function applyDashFilter(patch) {
    state.filters = { from: '', to: '', recipient: '', system_type: '', governorate: '', issue_no: '', system_name: '', plan_code: '' };
    state.exactGov = !!patch.governorate;
    Object.keys(patch).forEach(function (k) { state.filters[k] = patch[k]; });
    syncFilterInputs();
    state.page = 1;
    renderTable();
    renderChips();
    var panel = $('tablePanel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function toggleKpiList(kind) {
    var box = $('kpiList');
    if (!box) return;
    if (box.getAttribute('data-kind') === kind && !box.classList.contains('hidden')) {
      box.classList.add('hidden'); box.innerHTML = ''; box.removeAttribute('data-kind'); return;
    }
    var counts = {};
    state.letters.forEach(function (l) {
      var key = kind === 'govs' ? normKey(l.governorate) : normKey(l.recipient);
      counts[key] = (counts[key] || 0) + 1;
    });
    var items = Object.keys(counts).map(function (k) { return { k: k, v: counts[k] }; })
      .sort(function (a, b) { return b.v - a.v; });
    box.setAttribute('data-kind', kind);
    box.innerHTML = '<h4>' + (kind === 'govs' ? 'كل المحافظات (' + items.length + ')' : 'كل جهات الاستلام (' + items.length + ')') + '</h4>' +
      '<div class="items">' + items.map(function (it) {
        return '<button type="button" class="item" data-' + (kind === 'govs' ? 'gov' : 'recipient') + '="' + esc(it.k) + '">' +
          esc(it.k) + ' <b>' + it.v + '</b></button>';
      }).join('') + '</div>';
    box.classList.remove('hidden');
  }

  function bindDashboard() {
    var panel = $('dashboardPanel');
    if (!panel) return;
    panel.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-gov],[data-recipient],[data-type],[data-month],[data-kpi]') : null;
      if (!t) return;
      if (t.hasAttribute('data-gov')) return applyDashFilter({ governorate: t.getAttribute('data-gov') });
      if (t.hasAttribute('data-recipient')) return applyDashFilter({ recipient: t.getAttribute('data-recipient') });
      if (t.hasAttribute('data-type')) return applyDashFilter({ system_type: t.getAttribute('data-type') });
      if (t.hasAttribute('data-month')) {
        var b = monthBounds(t.getAttribute('data-month'));
        return applyDashFilter({ from: b.from, to: b.to });
      }
      var kpi = t.getAttribute('data-kpi');
      if (kpi === 'all') return applyDashFilter({});
      if (kpi === 'month') {
        var now = new Date();
        var key = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
        var mb = monthBounds(key);
        return applyDashFilter({ from: mb.from, to: mb.to });
      }
      if (kpi === 'week') {
        var d = new Date(Date.now() - 6 * 86400000);
        var from = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        return applyDashFilter({ from: from, to: todayISO() });
      }
      if (kpi === 'govs') return toggleKpiList('govs');
      if (kpi === 'recs') return toggleKpiList('recs');
    });
    var box = $('kpiList');
    if (box) box.addEventListener('click', function (e) {
      var it = e.target.closest ? e.target.closest('[data-gov],[data-recipient]') : null;
      if (!it) return;
      if (it.hasAttribute('data-gov')) applyDashFilter({ governorate: it.getAttribute('data-gov') });
      else applyDashFilter({ recipient: it.getAttribute('data-recipient') });
    });
    var chips = $('activeFilters');
    if (chips) chips.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-clear]') : null;
      if (!b) return;
      clearFilterKey(b.getAttribute('data-clear'));
    });
  }

  /* ---------------- rendering ---------------- */
  function renderAll() {
    refreshOptions();
    renderDashboard();
    renderTable();
    renderChips();
    $('recordsCount').textContent = state.letters.length;
  }

  function renderDashboard() {
    var rows = state.letters;
    var total = rows.length;
    var now = new Date();
    var ym = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    var weekAgo = new Date(now.getTime() - 6 * 86400000);
    var weekISO = weekAgo.getFullYear() + '-' + String(weekAgo.getMonth() + 1).padStart(2, '0') + '-' + String(weekAgo.getDate()).padStart(2, '0');

    var byType = {}; var byGov = {}; var byRec = {}; var byMonth = {};
    rows.forEach(function (l) {
      byType[l.system_type] = (byType[l.system_type] || 0) + 1;
      var gk = normKey(l.governorate); byGov[gk] = (byGov[gk] || 0) + 1;
      byRec[l.recipient] = (byRec[l.recipient] || 0) + 1;
      var m = String(l.date || '').slice(0, 7);
      if (m) byMonth[m] = (byMonth[m] || 0) + 1;
    });

    var monthCount = rows.filter(function (l) { return String(l.date || '').slice(0, 7) === ym; }).length;
    var weekCount = rows.filter(function (l) { return String(l.date || '').slice(0, 10) >= weekISO; }).length;

    $('kpiTotal').textContent = total;
    $('kpiTotalFoot').textContent = total ? ('من ' + fmtDate(rows.reduce(function (a, b) { return (String(a.date) < String(b.date)) ? a : b; }).date) + ' إلى ' + fmtDate(rows.reduce(function (a, b) { return (String(a.date) > String(b.date)) ? a : b; }).date)) : 'لا توجد سجلات';
    $('kpiMonth').textContent = monthCount;
    $('kpiMonthFoot').textContent = now.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
    $('kpiWeek').textContent = weekCount;
    $('kpiWeekFoot').textContent = 'من ' + fmtDate(weekISO) + ' حتى اليوم';
    $('kpiGovs').textContent = Object.keys(byGov).length;
    var topGov = Object.keys(byGov).sort(function (a, b) { return byGov[b] - byGov[a]; })[0];
    $('kpiGovsFoot').textContent = topGov ? ('الأكثر: ' + topGov + ' (' + byGov[topGov] + ')') : '—';
    $('kpiRecipients').textContent = Object.keys(byRec).length;
    var topRec = Object.keys(byRec).sort(function (a, b) { return byRec[b] - byRec[a]; })[0];
    $('kpiRecipientsFoot').textContent = topRec ? ('الأكثر: ' + topRec + ' (' + byRec[topRec] + ')') : '—';

    $('dashUpdated').textContent = 'آخر تحديث: ' + new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });

    // governorate bars (top 10)
    var govs = Object.keys(byGov).map(function (k) { return { k: k, v: byGov[k] }; })
      .sort(function (a, b) { return b.v - a.v; }).slice(0, 10);
    var maxGov = govs.length ? govs[0].v : 1;
    $('chartGovs').innerHTML = govs.length ? govs.map(function (g) {
      return '<div class="hbar" data-gov="' + esc(g.k) + '" title="' + esc(g.k) + ': ' + g.v + ' خطاب"><span class="lbl">' + esc(g.k) + '</span>' +
        '<span class="track"><span class="fill" style="width:' + Math.max(4, Math.round(g.v / maxGov * 100)) + '%"></span></span>' +
        '<span class="val">' + g.v + '</span></div>';
    }).join('') : '<div class="muted small">لا توجد بيانات</div>';

    // recipients
    var recs = Object.keys(byRec).map(function (k) { return { k: k, v: byRec[k] }; })
      .sort(function (a, b) { return b.v - a.v; }).slice(0, 5);
    var maxRec = recs.length ? recs[0].v : 1;
    $('chartRecipients').innerHTML = recs.length ? recs.map(function (g) {
      return '<div class="hbar" data-recipient="' + esc(g.k) + '" title="' + esc(g.k) + ': ' + g.v + ' خطاب"><span class="lbl">' + esc(g.k) + '</span>' +
        '<span class="track"><span class="fill" style="width:' + Math.max(4, Math.round(g.v / maxRec * 100)) + '%"></span></span>' +
        '<span class="val">' + g.v + '</span></div>';
    }).join('') : '<div class="muted small">لا توجد بيانات</div>';

    // donut by type
    var typeColors = { 'مياه': '#0b7fb0', 'صرف صحي': '#0d9c78', 'حمأة': '#9c6b30' };
    var palette = ['#0b7fb0', '#0d9c78', '#c8a24a', '#8b5cf6', '#e06666', '#0f766e'];
    var types = Object.keys(byType).map(function (k) { return { k: k, v: byType[k] }; })
      .sort(function (a, b) { return b.v - a.v; });
    var r = 52, c = 2 * Math.PI * r, offset = 0;
    var svg = '<svg class="donut" viewBox="0 0 132 132"><g transform="rotate(-90 66 66)">';
    if (total === 0) {
      svg += '<circle cx="66" cy="66" r="' + r + '" stroke="#e6eef4"></circle>';
    } else {
      types.forEach(function (t, i) {
        var frac = t.v / total;
        var len = frac * c;
        var col = typeColors[t.k] || palette[i % palette.length];
        svg += '<circle class="seg" data-type="' + esc(t.k) + '" cx="66" cy="66" r="' + r + '" stroke="' + col + '" stroke-dasharray="' + len + ' ' + (c - len) + '" stroke-dashoffset="' + (-offset) + '"><title>' + esc(t.k) + ': ' + t.v + ' خطاب</title></circle>';
        offset += len;
      });
    }
    svg += '</g><text x="66" y="62" text-anchor="middle" font-size="22">' + total + '</text>' +
      '<text x="66" y="80" text-anchor="middle" font-size="9" fill="#6b8093">إجمالي الخطابات</text></svg>';
    var legend = types.map(function (t, i) {
      var col = typeColors[t.k] || palette[i % palette.length];
      var pct = total ? (t.v / total * 100).toFixed(1) : '0.0';
      return '<div class="row" data-type="' + esc(t.k) + '" title="' + esc(t.k) + ': ' + t.v + ' خطاب (' + pct + '%)"><span class="sw" style="background:' + col + '"></span>' +
        '<span class="nm">' + esc(t.k) + '</span><span class="pc">' + t.v + ' · ' + pct + '%</span></div>';
    }).join('');
    $('chartTypes').innerHTML = svg + '<div class="donut-legend">' + (legend || '<div class="muted small">لا توجد بيانات</div>') + '</div>';

    // monthly bars (last 12 months)
    var months = [];
    for (var i = 11; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      var key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      months.push({ key: key, label: d.toLocaleDateString('ar-EG', { month: 'short' }), v: byMonth[key] || 0 });
    }
    var maxM = Math.max.apply(null, months.map(function (m) { return m.v; }).concat([1]));
    $('chartMonths').innerHTML = months.map(function (m) {
      var h = m.v ? Math.max(6, Math.round(m.v / maxM * 100)) : 0;
      return '<div class="vbar" data-month="' + m.key + '" title="' + m.label + ' ' + m.key.slice(0, 4) + ': ' + m.v + ' خطاب"><div class="bar-wrap"><div class="bar' + (m.v ? '' : ' zero') + '" style="height:' + h + '%"></div></div>' +
        '<div class="bv">' + (m.v || '') + '</div><div class="bl">' + m.lbl + '</div></div>';
    }).join('');

    // latest letters
    var latest = sorted(state.letters).slice(0, 6);
    $('latestLetters').innerHTML = latest.length ? latest.map(function (l) {
      var cls = l.system_type === 'مياه' ? 'water' : (l.system_type === 'صرف صحي' ? 'sewage' : 'sludge');
      return '<div class="latest-item" data-open="' + l.id + '">' +
        '<div class="li-top"><span class="li-no">' + esc(l.letter_no) + '</span><span class="li-date">' + fmtDate(l.date) + '</span></div>' +
        '<div class="li-name" title="' + esc(l.system_name) + '">' + esc(l.system_name) + '</div>' +
        '<div class="li-meta"><span class="tag ' + cls + '">' + esc(l.system_type) + '</span><span class="tag">' + esc(l.governorate) + '</span></div>' +
        '</div>';
    }).join('') : '<div class="muted small">لا توجد سجلات بعد</div>';
  }

  function renderTable() {
    var rows = sorted(filtered());
    var total = rows.length;
    var pageSize = state.pageSize;
    var pages = Math.max(1, Math.ceil(total / pageSize));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * pageSize;
    var pageRows = rows.slice(start, start + pageSize);

    $('filteredCount').textContent = total + ' سجل';
    $('pageInfo').textContent = total
      ? ('عرض ' + (start + 1) + ' – ' + Math.min(start + pageSize, total) + ' من إجمالي ' + total + ' سجل')
      : 'لا توجد سجلات';

    var body = $('tableBody');
    body.innerHTML = '';
    if (!pageRows.length) {
      $('emptyState').classList.remove('hidden');
    } else {
      $('emptyState').classList.add('hidden');
      pageRows.forEach(function (l, i) {
        var tr = document.createElement('tr');
        var tcls = l.system_type === 'صرف صحي' ? 't-sewage' : (l.system_type === 'حمأة' ? 't-sludge' : 't-water');
        tr.className = tcls;
        var checked = state.selected[l.id] ? ' checked' : '';
        tr.innerHTML =
          '<td class="col-check"><input type="checkbox" data-sel="' + l.id + '"' + checked + '></td>' +
          '<td class="col-num">' + (start + i + 1) + '</td>' +
          '<td class="code">' + esc(l.letter_no) + '</td>' +
          '<td>' + esc(l.system_name) + '</td>' +
          '<td class="code">' + esc(l.plan_code) + '</td>' +
          '<td class="code">' + esc(l.issue_no) + '</td>' +
          '<td>' + typeBadge(l.system_type) + '</td>' +
          '<td>' + esc(l.governorate) + '</td>' +
          '<td>' + esc(l.recipient) + '</td>' +
          '<td>' + fmtDate(l.date) + '</td>' +
          '<td class="col-actions"><div class="row-actions">' +
            '<button class="icon-btn" data-act="view" data-id="' + l.id + '" title="معاينة التفاصيل">' + icon('eye') + '</button>' +
            '<button class="icon-btn" data-act="copy" data-id="' + l.id + '" title="نسخ ملخص الخطاب">' + icon('copy') + '</button>' +
            '<button class="icon-btn" data-act="edit" data-id="' + l.id + '" title="تعديل الخطاب">' + icon('edit') + '</button>' +
            '<button class="icon-btn del" data-act="del" data-id="' + l.id + '" title="مسح وحذف الخطاب">' + icon('trash') + '</button>' +
          '</div></td>';
        body.appendChild(tr);
      });
    }

    // header sort indicators
    Array.prototype.forEach.call(document.querySelectorAll('.letters-table th.sortable'), function (th) {
      var k = th.getAttribute('data-sort');
      th.classList.toggle('active', k === state.sort.key);
      var ind = th.querySelector('.sort-ind');
      if (ind) ind.textContent = (k === state.sort.key) ? (state.sort.dir === 'asc' ? '↑' : '↓') : '⇅';
    });

    // select all
    var allSel = pageRows.length > 0 && pageRows.every(function (l) { return state.selected[l.id]; });
    $('selectAll').checked = allSel;
    var selCount = Object.keys(state.selected).length;
    $('selCount').textContent = selCount;
    $('btnBulkDelete').classList.toggle('hidden', selCount === 0);

    // pager
    var pager = $('pager');
    pager.innerHTML = '';
    var addBtn = function (label, page, disabled, active) {
      var b = document.createElement('button');
      b.textContent = label;
      if (active) b.className = 'active';
      if (disabled) b.disabled = true;
      b.addEventListener('click', function () { state.page = page; renderTable(); });
      pager.appendChild(b);
    };
    addBtn('«', 1, state.page === 1, false);
    addBtn('‹', Math.max(1, state.page - 1), state.page === 1, false);
    var windowPages = [];
    for (var p = 1; p <= pages; p++) {
      if (p === 1 || p === pages || Math.abs(p - state.page) <= 1) windowPages.push(p);
    }
    var prev = 0;
    windowPages.forEach(function (p) {
      if (prev && p - prev > 1) {
        var dots = document.createElement('span');
        dots.textContent = '…'; dots.className = 'muted small';
        pager.appendChild(dots);
      }
      addBtn(String(p), p, false, p === state.page);
      prev = p;
    });
    addBtn('›', Math.min(pages, state.page + 1), state.page === pages, false);
    addBtn('»', pages, state.page === pages, false);
  }

  /* ---------------- modal helpers ---------------- */
  function closeModal() {
    var m = document.querySelector('.modal-backdrop');
    if (m) m.remove();
  }
  function openModal(title, bodyHTML, footHTML, opts) {
    closeModal();
    var back = el('div', 'modal-backdrop');
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="close-x" data-close="1">✕</button></div>' +
      '<div class="modal-body">' + bodyHTML + '</div>' +
      (footHTML ? '<div class="modal-foot">' + footHTML + '</div>' : '') +
      '</div>';
    document.body.appendChild(back);
    back.addEventListener('click', function (e) {
      if (e.target === back || e.target.getAttribute('data-close')) closeModal();
    });
    if (opts && opts.onReady) opts.onReady(back);
    return back;
  }
  function confirmModal(title, messageHTML, okLabel, onOk, danger) {
    var back = openModal(title,
      '<div class="warn-box">' + messageHTML + '</div>',
      '<button class="btn light" data-close="1" style="color:#41586c;border-color:#dde6ee;background:#fff">إلغاء</button>' +
      '<button class="btn ' + (danger ? 'danger-soft' : 'primary') + '" id="confirmOk">' + esc(okLabel) + '</button>');
    back.querySelector('#confirmOk').addEventListener('click', function () { closeModal(); onOk(); });
  }

  /* ---------------- letter actions ---------------- */
  function getLetter(id) {
    return state.letters.filter(function (l) { return l.id === id; })[0];
  }
  function summaryText(l) {
    return [
      'رقم الخطاب: ' + (l.letter_no || ''),
      'اسم النظام / الخطة: ' + (l.system_name || ''),
      'كود الخطة: ' + (l.plan_code || ''),
      'رقم الإصدار: ' + (l.issue_no || ''),
      'نوع النظام: ' + (l.system_type || ''),
      'المحافظة: ' + (l.governorate || ''),
      'الجهة المرسل إليها: ' + (l.recipient || ''),
      'تاريخ الإرسال: ' + (l.date || ''),
      'ملاحظات: ' + (l.notes || '')
    ].join('\n');
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); resolve(); } catch (e) { reject(e); }
      ta.remove();
    });
  }
  function viewLetter(id) {
    var l = getLetter(id); if (!l) return;
    var rows = [
      ['رقم الخطاب', l.letter_no, true], ['اسم النظام / الخطة', l.system_name],
      ['كود الخطة', l.plan_code, true], ['رقم الإصدار', l.issue_no, true],
      ['نوع النظام', l.system_type], ['المحافظة', l.governorate],
      ['الجهة المرسل إليها', l.recipient], ['تاريخ الإرسال', fmtDate(l.date)]
    ];
    var html = '<div class="detail-grid">' + rows.map(function (r) {
      return '<div class="detail-item"><div class="dk">' + esc(r[0]) + '</div><div class="dv"' + (r[2] ? ' dir="ltr" style="text-align:right"' : '') + '>' + esc(r[1]) + '</div></div>';
    }).join('') +
      '<div class="detail-item full"><div class="dk">ملاحظات</div><div class="dv">' + (l.notes ? esc(l.notes) : '<span class="muted">لا توجد ملاحظات</span>') + '</div></div></div>';
    var back = openModal('تفاصيل الخطاب',
      html,
      '<button class="btn light" data-close="1" style="color:#41586c;border-color:#dde6ee;background:#fff">إغلاق</button>' +
      '<button class="btn soft" id="mCopy">نسخ ملخص الخطاب</button>' +
      '<button class="btn primary" id="mEdit">تعديل الخطاب</button>');
    back.querySelector('#mCopy').addEventListener('click', function () {
      copyText(summaryText(l)).then(function () { toast('تم نسخ ملخص الخطاب', 'ok'); })
        .catch(function () { toast('تعذر النسخ', 'err'); });
    });
    back.querySelector('#mEdit').addEventListener('click', function () { closeModal(); editLetter(id); });
  }
  function editLetter(id) {
    var l = getLetter(id); if (!l) return;
    $('letterId').value = l.id;
    $('system_name').value = l.system_name || '';
    setSelectOrOther('system_type', 'system_type_other', l.system_type);
    setSelectOrOther('recipient', 'recipient_other', l.recipient);
    $('letter_no').value = l.letter_no || '';
    $('plan_code').value = l.plan_code || '';
    $('issue_no').value = l.issue_no || '';
    $('governorate').value = l.governorate || '';
    $('date').value = String(l.date || '').slice(0, 10);
    $('notes').value = l.notes || '';
    $('formTitle').textContent = 'تعديل بيانات الخطاب';
    $('saveBtnText').textContent = 'تحديث بيانات الخطاب';
    $('formBody').classList.remove('hidden');
    $('formPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function setSelectOrOther(selId, otherId, value) {
    var sel = $(selId), other = $(otherId);
    var found = Array.prototype.some.call(sel.options, function (o) { return o.value === value; });
    if (found) {
      sel.value = value; other.classList.add('hidden'); other.value = '';
    } else if (value) {
      sel.value = ''; other.classList.remove('hidden'); other.value = value;
    } else {
      sel.value = ''; other.classList.add('hidden'); other.value = '';
    }
  }
  function resetForm() {
    $('letterId').value = '';
    $('letterForm').reset();
    $('date').value = todayISO();
    $('system_type_other').classList.add('hidden');
    $('recipient_other').classList.add('hidden');
    $('formTitle').textContent = 'إضافة خطاب جديد';
    $('saveBtnText').textContent = 'حفظ بيانات الخطاب';
  }
  function formValue(selId, otherId) {
    var other = $(otherId);
    if (!other.classList.contains('hidden') && other.value.trim()) return other.value.trim();
    return $(selId).value.trim();
  }
  function saveLetter(e) {
    e.preventDefault();
    var id = $('letterId').value || null;
    var data = {
      system_name: $('system_name').value.trim(),
      system_type: formValue('system_type', 'system_type_other'),
      recipient: formValue('recipient', 'recipient_other'),
      letter_no: $('letter_no').value.trim(),
      plan_code: $('plan_code').value.trim(),
      issue_no: $('issue_no').value.trim(),
      governorate: $('governorate').value.trim(),
      date: $('date').value,
      notes: $('notes').value.trim()
    };
    if (!data.system_type) { toast('اختر نوع النظام أو اكتب نوعاً آخر', 'err'); return; }
    if (!data.recipient) { toast('اختر الجهة أو اكتب جهة أخرى', 'err'); return; }
    var btn = $('saveBtn'); btn.disabled = true;
    rpc('letters_save', { p_token: state.token, p_id: id, p_data: data }).then(function () {
      toast(id ? 'تم تحديث بيانات الخطاب بنجاح' : 'تم حفظ الخطاب بنجاح', 'ok');
      resetForm();
      return loadLetters(true);
    }).catch(function (err) {
      if (isAuthError(err)) { state.token = ''; localStorage.removeItem(TOKEN_KEY); showLogin(); }
      else toast('تعذر حفظ البيانات، حاول مرة أخرى', 'err');
    }).then(function () { btn.disabled = false; });
  }
  function deleteLetter(id) {
    var l = getLetter(id);
    confirmModal('تأكيد الحذف', 'هل تريد حذف الخطاب رقم <b>' + esc(l ? l.letter_no : '') + '</b>؟ لا يمكن التراجع عن هذه الخطوة.', 'نعم، احذف',
      function () {
        rpc('letters_delete', { p_token: state.token, p_ids: [id] }).then(function () {
          toast('تم حذف الخطاب', 'ok');
          return loadLetters(true);
        }).catch(function (e) { toast('تعذر الحذف: ' + e.message, 'err'); });
      }, true);
  }
  function bulkDelete() {
    var ids = Object.keys(state.selected);
    if (!ids.length) return;
    confirmModal('حذف السجلات المحددة', 'سيتم حذف <b>' + ids.length + '</b> سجل محدد. هل أنت متأكد؟', 'نعم، احذف',
      function () {
        rpc('letters_delete', { p_token: state.token, p_ids: ids }).then(function (r) {
          toast('تم حذف السجلات المحددة', 'ok');
          return loadLetters(true);
        }).catch(function (e) { toast('تعذر الحذف: ' + e.message, 'err'); });
      }, true);
  }
  function clearAll() {
    confirmModal('مسح كل البيانات', 'سيتم مسح <b>جميع السجلات</b> لكل المستخدمين نهائياً. هل أنت متأكد؟',
      'نعم، امسح الكل', function () {
        rpc('letters_clear', { p_token: state.token }).then(function () {
          toast('تم مسح جميع البيانات', 'ok');
          return loadLetters(true);
        }).catch(function (e) { toast('تعذر المسح: ' + e.message, 'err'); });
      }, true);
  }

  /* ---------------- export / import ---------------- */
  function download(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
  }
  function exportJSON() {
    var rows = sorted(filtered());
    download('mokhatabat-backup-' + todayISO() + '.json', JSON.stringify(rows, null, 2), 'application/json;charset=utf-8');
    toast('تم تصدير نسخة JSON', 'ok');
  }
  function exportCSV() {
    var rows = sorted(filtered());
    var head = ['رقم الخطاب', 'اسم الخطة / النظام', 'كود الخطة', 'رقم الإصدار', 'نوع الخطة', 'المحافظة', 'الجهة المرسل إليها', 'تاريخ الإرسال', 'ملاحظات'];
    var lines = [head.map(csvCell).join(',')];
    rows.forEach(function (l) {
      lines.push([l.letter_no, l.system_name, l.plan_code, l.issue_no, l.system_type, l.governorate, l.recipient, String(l.date || '').slice(0, 10), l.notes].map(csvCell).join(','));
    });
    download('mokhatabat-' + todayISO() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    toast('تم تصدير ملف Excel / CSV', 'ok');
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function importJSON(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try { data = JSON.parse(reader.result); } catch (e) { toast('ملف غير صالح', 'err'); return; }
      var items = Array.isArray(data) ? data : (data && Array.isArray(data.letters) ? data.letters : null);
      if (!items) { toast('ملف غير صالح', 'err'); return; }
      var valid = items.filter(function (x) { return x && (x.letter_no || x.system_name); });
      if (!valid.length) { toast('ملف غير صالح', 'err'); return; }
      confirmModal('استيراد نسخة احتياطية', 'سيتم استيراد <b>' + valid.length + '</b> سجل من الملف. السجلات التي لها نفس المعرف سيتم تحديثها.',
        'ابدأ الاستيراد', function () {
          rpc('letters_import', { p_token: state.token, p_items: valid }).then(function (r) {
            toast('تم استيراد ' + ((r && r.imported) || valid.length) + ' سجل', 'ok');
            return loadLetters(true);
          }).catch(function (e) { toast('تعذر الاستيراد: ' + e.message, 'err'); });
        });
    };
    reader.readAsText(file);
  }

  /* ---------------- report ---------------- */
  function reportHeadFirst(rows, byType, byGov, today) {
    return '<div class="rp-header">' +
        '<div class="rp-head-top">' +
          '<div class="rp-org">الإدارة العامة لمأمونية مياه الشرب والصرف الصحي</div>' +
          '<div class="rp-dept">إدارة توكيد الاستدامة</div>' +
          '<div class="rp-title-row">' +
            '<div class="rp-title">تقرير سجل المخاطبات</div>' +
            '<div class="rp-meta">إجمالي السجلات: <b>' + rows.length + '</b><br>تاريخ التقرير: ' + today + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="rp-summary">' +
          '<div class="rp-sum-item n"><div class="rp-sum-lbl">إجمالي الخطابات</div><div class="rp-sum-val">' + rows.length + '</div></div>' +
          '<div class="rp-sum-item w"><div class="rp-sum-lbl">خطط المياه</div><div class="rp-sum-val">' + (byType['مياه'] || 0) + '</div></div>' +
          '<div class="rp-sum-item s"><div class="rp-sum-lbl">الصرف الصحي</div><div class="rp-sum-val">' + (byType['صرف صحي'] || 0) + '</div></div>' +
          '<div class="rp-sum-item b"><div class="rp-sum-lbl">خطط الحمأة</div><div class="rp-sum-val">' + (byType['حمأة'] || 0) + '</div></div>' +
          '<div class="rp-sum-item n"><div class="rp-sum-lbl">المحافظات</div><div class="rp-sum-val">' + Object.keys(byGov).length + '</div></div>' +
        '</div>' +
      '</div>';
  }
  function reportHeadCont() {
    return '<div class="rp-cont">' +
        '<div class="rp-cont-org">الإدارة العامة لمأمونية مياه الشرب والصرف الصحي — إدارة توكيد الاستدامة</div>' +
        '<div class="rp-cont-sub">تقرير سجل المخاطبات (تكملة)</div>' +
      '</div>';
  }
  var RP_THEAD = '<div class="rp-table-wrap"><table class="rp-table"><thead><tr>' +
    '<th style="width:8mm">#</th>' +
    '<th style="width:26mm">رقم الخطاب</th>' +
    '<th>اسم الخطة / النظام</th>' +
    '<th style="width:36mm">كود الخطة</th>' +
    '<th style="width:18mm">الإصدار</th>' +
    '<th style="width:20mm">النوع</th>' +
    '<th style="width:38mm">الجهة المرسل إليها</th>' +
    '<th style="width:24mm">تاريخ الإرسال</th>' +
    '</tr></thead><tbody>';

  function measureReport(sample) {
    var root = $('printRoot');
    root.style.display = 'block';
    root.style.position = 'absolute';
    root.style.top = '-20000px';
    root.style.left = '0';
    var L = sample || { letter_no: 'ERWA-305', system_name: 'x', plan_code: 'WSP0125260115028', issue_no: '01', system_type: 'صرف صحي', recipient: 'الجهاز التنظيمي', date: '2026-11-03' };
    var probeRow = '<tr><td class="c">1</td><td class="c">' + esc(L.letter_no) + '</td><td>' + esc(L.system_name) + '</td>' +
      '<td class="c">' + esc(L.plan_code) + '</td><td class="c">' + esc(L.issue_no) + '</td>' +
      '<td>' + typeBadge(L.system_type) + '</td><td>' + esc(L.recipient) + '</td><td class="c">' + fmtDate(L.date) + '</td></tr>';
    var probe = el('div', 'report-page');
    probe.innerHTML = reportHeadFirst([], {}, {}, '') +
      RP_THEAD +
      '<tr class="rp-section"><td colspan="8">القاهرة<span class="sec-count">24 خطاب</span></td></tr>' +
      probeRow +
      '</tbody></table></div>' +
      '<div class="rp-foot"><span>x</span><span class="pg">x</span></div>';
    root.appendChild(probe);
    var probeCont = el('div', 'report-page');
    probeCont.innerHTML = reportHeadCont() + RP_THEAD + '</tbody></table></div><div class="rp-foot"><span>x</span><span class="pg">x</span></div>';
    root.appendChild(probeCont);

    var m = {
      page: probe.getBoundingClientRect().height,
      header: probe.querySelector('.rp-header').getBoundingClientRect().height,
      cont: probeCont.querySelector('.rp-cont').getBoundingClientRect().height,
      thead: probe.querySelector('thead').getBoundingClientRect().height,
      section: probe.querySelector('.rp-section').getBoundingClientRect().height,
      row: probe.querySelector('tbody tr:last-child').getBoundingClientRect().height,
      foot: probe.querySelector('.rp-foot').getBoundingClientRect().height,
      wrapFirst: probe.querySelector('.rp-table-wrap').getBoundingClientRect().height,
      wrapCont: probeCont.querySelector('.rp-table-wrap').getBoundingClientRect().height
    };
    probe.remove(); probeCont.remove();
    root.style.position = '';
    root.style.top = '';
    root.style.display = '';
    return m;
  }

  function buildReport() {
    var rows = sorted(filtered());
    var root = $('printRoot');
    root.innerHTML = '';
    if (!rows.length) { toast('لا توجد سجلات لطباعتها', 'err'); return null; }

    var byType = {}; var byGov = {};
    rows.forEach(function (l) {
      byType[l.system_type] = (byType[l.system_type] || 0) + 1;
      var gk = normKey(l.governorate); byGov[gk] = (byGov[gk] || 0) + 1;
    });

    var sections = Object.keys(byGov).map(function (g) {
      return { gov: g, rows: rows.filter(function (l) { return normKey(l.governorate) === g; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }) };
    }).sort(function (a, b) { return b.rows.length - a.rows.length; });

    var blocks = [];
    sections.forEach(function (s) {
      blocks.push({ type: 'section', gov: s.gov, count: s.rows.length });
      s.rows.forEach(function (l) { blocks.push({ type: 'row', letter: l }); });
    });

    var longest = rows.slice().sort(function (a, b) { return String(b.system_name || '').length - String(a.system_name || '').length; })[0];
    var m = measureReport(longest);
    var SAFETY = 24;
    var availFirst = m.wrapFirst - m.thead - SAFETY;
    var availCont = m.wrapCont - m.thead - SAFETY;

    var pages = [], cur = [], used = 0, idx = 0;
    blocks.forEach(function (b) {
      var cost = b.type === 'section' ? m.section : m.row;
      var avail = idx === 0 ? availFirst : availCont;
      if (used + cost > avail && cur.length) { pages.push(cur); cur = []; used = 0; idx++; avail = availCont; }
      cur.push(b); used += cost;
    });
    if (cur.length) pages.push(cur);

    var totalPages = pages.length;
    var today = new Date().toLocaleDateString('ar-EG', { day: '2-digit', month: 'long', year: 'numeric' });

    pages.forEach(function (pageBlocks, pi) {
      var page = el('div', 'report-page');
      var html = (pi === 0) ? reportHeadFirst(rows, byType, byGov, today) : reportHeadCont();
      html += RP_THEAD;
      var counter = 0;
      pageBlocks.forEach(function (b) {
        if (b.type === 'section') {
          html += '<tr class="rp-section"><td colspan="8">' + esc(b.gov) + '<span class="sec-count">' + b.count + ' خطاب</span></td></tr>';
        } else {
          counter++;
          var l = b.letter;
          html += '<tr>' +
            '<td class="c">' + counter + '</td>' +
            '<td class="c">' + esc(l.letter_no) + '</td>' +
            '<td>' + esc(l.system_name) + '</td>' +
            '<td class="c">' + esc(l.plan_code) + '</td>' +
            '<td class="c">' + esc(l.issue_no) + '</td>' +
            '<td>' + typeBadge(l.system_type) + '</td>' +
            '<td>' + esc(l.recipient) + '</td>' +
            '<td class="c">' + fmtDate(l.date) + '</td>' +
            '</tr>';
        }
      });
      html += '</tbody></table></div>';
      html += '<div class="rp-foot"><span>نظام إدارة المخاطبات — تم استخراج هذا التقرير إلكترونياً</span>' +
        '<span class="pg">صفحة ' + (pi + 1) + ' من ' + totalPages + '</span></div>';
      page.innerHTML = html;
      root.appendChild(page);
    });

    return totalPages;
  }

  function printReport() {
    var pages = buildReport();
    if (!pages) return;
    toast('جارٍ تجهيز التقرير للطباعة (' + pages + ' صفحة)', 'ok');
    setTimeout(function () { window.print(); }, 350);
  }

  /* ---------------- settings ---------------- */
  function openSettings() {
    var html =
      '<div class="switch-row">' +
        '<div><div style="font-weight:800;color:#0b3550">كلمة مرور النظام</div>' +
        '<div class="muted small">عند التفعيل لا يمكن فتح النظام أو قراءة أي بيانات إلا بكلمة المرور.</div></div>' +
        '<div style="display:flex;align-items:center;gap:10px">' +
          '<span class="status-pill ' + (state.passwordEnabled ? 'on' : 'off') + '" id="pwStatus">' + (state.passwordEnabled ? 'مفعّلة' : 'مقفولة') + '</span>' +
          '<label class="switch"><input type="checkbox" id="pwToggle"' + (state.passwordEnabled ? ' checked' : '') + '><span class="slider"></span></label>' +
        '</div>' +
      '</div>' +
      '<div id="pwChangeBox" class="' + (state.passwordEnabled ? '' : 'hidden') + '" style="padding-top:14px">' +
        '<div style="font-weight:800;color:#0b3550;margin-bottom:8px">تغيير كلمة المرور</div>' +
        '<div class="form-grid" style="grid-template-columns:1fr 1fr">' +
          '<div class="field"><label>كلمة المرور الجديدة</label><input type="password" id="newPw" placeholder="٦ أحرف على الأقل" autocomplete="new-password"></div>' +
          '<div class="field"><label>تأكيد كلمة المرور</label><input type="password" id="newPw2" placeholder="أعد كتابتها" autocomplete="new-password"></div>' +
        '</div>' +
        '<button class="btn primary" id="btnSavePw" style="margin-top:12px">حفظ كلمة المرور الجديدة</button>' +
      '</div>' +
      '<div class="warn-box" style="margin-top:16px">' +
        '<strong>تنبيه:</strong> بيانات النظام حساسة (مخاطبات رسمية). إيقاف كلمة المرور يجعل الرابط مفتوحاً لأي شخص يحصل عليه ويستطيع قراءة كل السجلات وتعديلها. لا توقفها إلا لو كنت متأكداً.' +
      '</div>' +
      '<div class="muted small" style="margin-top:12px">نسخة احتياطية: استخدم زر «تصدير JSON» بصفة دورية واحفظ الملف عندك، لأن النسخ الاحتياطي غير تلقائي.</div>';

    var back = openModal('إعدادات النظام', html,
      '<button class="btn light" data-close="1" style="color:#41586c;border-color:#dde6ee;background:#fff">إغلاق</button>');

    back.querySelector('#pwToggle').addEventListener('change', function (e) {
      var on = e.target.checked;
      e.target.checked = !on; // revert until confirmed
      if (on) {
        openEnablePassword(back);
      } else {
        confirmModal('إيقاف كلمة المرور',
          'لو أوقفت كلمة المرور، <b>الرابط هيبقى مفتوح لأي حد معاه اللينك</b> ويشوف كل المخاطبات ويقدر يعدّل ويمسح. متأكد؟',
          'نعم، أوقف كلمة المرور', function () {
            rpc('settings_set_enabled', { p_token: state.token, p_enabled: false }).then(function () {
              state.passwordEnabled = false;
              state.token = '';
              localStorage.removeItem(TOKEN_KEY);
              toast('تم إيقاف كلمة المرور. النظام الآن مفتوح بالرابط.', 'ok');
              closeModal();
              loadLetters(true);
              $('btnLogout').classList.add('hidden');
            }).catch(function (err) { toast('تعذر تغيير الإعداد: ' + err.message, 'err'); });
          }, true);
      }
    });

    var savePw = back.querySelector('#btnSavePw');
    if (savePw) savePw.addEventListener('click', function () {
      var a = back.querySelector('#newPw').value;
      var b = back.querySelector('#newPw2').value;
      if (a.length < 6) { toast('كلمة المرور قصيرة (٦ أحرف على الأقل)', 'err'); return; }
      if (a !== b) { toast('كلمتا المرور غير متطابقتين', 'err'); return; }
      rpc('settings_change_password', { p_token: state.token, p_new_password: a }).then(function () {
        toast('تم تغيير كلمة المرور', 'ok');
        back.querySelector('#newPw').value = '';
        back.querySelector('#newPw2').value = '';
      }).catch(function (err) { toast('تعذر تغيير كلمة المرور: ' + err.message, 'err'); });
    });
  }

  function openEnablePassword() {
    var back = openModal('تفعيل كلمة المرور',
      '<p class="small muted" style="margin-top:0">اكتب كلمة المرور التي ستُطلب عند فتح النظام.</p>' +
      '<div class="form-grid" style="grid-template-columns:1fr 1fr">' +
        '<div class="field"><label>كلمة المرور</label><input type="password" id="enPw" placeholder="٦ أحرف على الأقل" autocomplete="new-password"></div>' +
        '<div class="field"><label>تأكيد كلمة المرور</label><input type="password" id="enPw2" placeholder="أعد كتابتها" autocomplete="new-password"></div>' +
      '</div>',
      '<button class="btn light" data-close="1" style="color:#41586c;border-color:#dde6ee;background:#fff">إلغاء</button>' +
      '<button class="btn primary" id="enOk">تفعيل</button>');
    back.querySelector('#enOk').addEventListener('click', function () {
      var a = back.querySelector('#enPw').value;
      var b = back.querySelector('#enPw2').value;
      if (a.length < 6) { toast('كلمة المرور قصيرة (٦ أحرف على الأقل)', 'err'); return; }
      if (a !== b) { toast('كلمتا المرور غير متطابقتين', 'err'); return; }
      rpc('settings_set_enabled', { p_token: state.token, p_enabled: true, p_password: a }).then(function () {
        state.passwordEnabled = true;
        toast('تم تفعيل كلمة المرور', 'ok');
        closeModal();
        openSettings();
      }).catch(function (err) { toast('تعذر التفعيل: ' + err.message, 'err'); });
    });
  }

  /* ---------------- ui bindings ---------------- */
  function bindUI() {
    bindDashboard();
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = $('passwordInput').value;
      if (!v) return;
      doLogin(v);
    });
    var retry = $('retryBoot');
    if (retry) retry.addEventListener('click', function () {
      $('connError').classList.add('hidden');
      setLoginStatus('بيحمّل…');
      boot();
    });
    $('togglePw').addEventListener('click', function () {
      var p = $('passwordInput');
      p.type = p.type === 'password' ? 'text' : 'password';
    });

    $('btnRefresh').addEventListener('click', function () { loadLetters(); toast('تم تحديث العرض', 'ok'); });
    $('btnSettings').addEventListener('click', openSettings);
    $('btnLogout').addEventListener('click', function () {
      rpc('app_logout', { p_token: state.token }).catch(function () {});
      state.token = '';
      localStorage.removeItem(TOKEN_KEY);
      state.letters = [];
      showLogin();
      setLoginError('');
      if (state.pollTimer) clearInterval(state.pollTimer);
    });

    $('letterForm').addEventListener('submit', saveLetter);
    $('btnResetForm').addEventListener('click', function () { resetForm(); toast('تم تفريغ المدخلات'); });
    $('btnToday').addEventListener('click', function () { $('date').value = todayISO(); });
    $('btnOtherType').addEventListener('click', function () {
      var o = $('system_type_other');
      o.classList.toggle('hidden');
      if (!o.classList.contains('hidden')) o.focus();
    });
    $('btnOtherRecipient').addEventListener('click', function () {
      var o = $('recipient_other');
      o.classList.toggle('hidden');
      if (!o.classList.contains('hidden')) o.focus();
    });

    ['f_from', 'f_to', 'f_recipient', 'f_system_type', 'f_governorate', 'f_issue_no', 'f_system_name', 'f_plan_code'].forEach(function (id) {
      var node = $(id);
      var evt = (node.tagName === 'SELECT') ? 'change' : 'input';
      node.addEventListener(evt, function () {
        var key = id.slice(2);
        if (key === 'governorate') state.exactGov = false;
        state.filters[key] = node.value;
        state.page = 1;
        renderTable();
        renderChips();
      });
    });

    document.querySelectorAll('[data-quick]').forEach(function (b) {
      b.addEventListener('click', function () {
        var q = b.getAttribute('data-quick');
        var now = new Date();
        var from = '';
        if (q === 'today') from = todayISO();
        else if (q === '7') {
          var d = new Date(now.getTime() - 6 * 86400000);
          from = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        } else if (q === 'month') from = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-01';
        else if (q === 'year') from = now.getFullYear() + '-01-01';
        $('f_from').value = from;
        $('f_to').value = todayISO();
        state.filters.from = from;
        state.filters.to = todayISO();
        state.page = 1;
        renderTable();
        renderChips();
      });
    });

    $('btnClearFilters').addEventListener('click', function () {
      state.filters = { from: '', to: '', recipient: '', system_type: '', governorate: '', issue_no: '', system_name: '', plan_code: '' };
      ['f_from', 'f_to', 'f_recipient', 'f_system_type', 'f_governorate', 'f_issue_no', 'f_system_name', 'f_plan_code'].forEach(function (id) { $(id).value = ''; });
      state.page = 1;
      renderTable();
      renderChips();
    });

    $('btnPrint').addEventListener('click', printReport);
    $('btnExportJson').addEventListener('click', exportJSON);
    $('btnExportCsv').addEventListener('click', exportCSV);
    $('importFile').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) importJSON(f);
      e.target.value = '';
    });
    $('btnClearAll').addEventListener('click', clearAll);
    $('btnBulkDelete').addEventListener('click', bulkDelete);

    $('selectAll').addEventListener('change', function (e) {
      var rows = sorted(filtered()).slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
      rows.forEach(function (l) {
        if (e.target.checked) state.selected[l.id] = true; else delete state.selected[l.id];
      });
      renderTable();
    });

    document.querySelectorAll('.letters-table th.sortable').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (state.sort.key === k) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
        else { state.sort.key = k; state.sort.dir = 'asc'; }
        renderTable();
      });
    });

    $('tableBody').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-act]') : null;
      if (btn) {
        var act = btn.getAttribute('data-act');
        var id = btn.getAttribute('data-id');
        if (act === 'view') viewLetter(id);
        else if (act === 'edit') editLetter(id);
        else if (act === 'del') deleteLetter(id);
        else if (act === 'copy') {
          var l = getLetter(id);
          copyText(summaryText(l)).then(function () { toast('تم نسخ ملخص الخطاب', 'ok'); })
            .catch(function () { toast('تعذر النسخ', 'err'); });
        }
        return;
      }
      var chk = e.target.closest ? e.target.closest('[data-sel]') : null;
      if (chk) {
        var lid = chk.getAttribute('data-sel');
        if (chk.checked) state.selected[lid] = true; else delete state.selected[lid];
        var selCount = Object.keys(state.selected).length;
        $('selCount').textContent = selCount;
        $('btnBulkDelete').classList.toggle('hidden', selCount === 0);
      }
    });

    $('latestLetters').addEventListener('click', function (e) {
      var item = e.target.closest ? e.target.closest('[data-open]') : null;
      if (item) viewLetter(item.getAttribute('data-open'));
    });

    $('pageSize').addEventListener('change', function (e) {
      state.pageSize = parseInt(e.target.value, 10) || 25;
      state.page = 1;
      renderTable();
    });

    document.querySelectorAll('[data-toggle]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = $(b.getAttribute('data-toggle'));
        t.classList.toggle('hidden');
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
    });
  }

  window.__mokh = { buildReport: buildReport, state: state, filtered: filtered, sorted: sorted };

  document.addEventListener('DOMContentLoaded', boot);
})();
