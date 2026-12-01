/* RAAHA admin — phone and installed-app behaviour (the Owner App).
   Bottom navigation (Home · Leads · Events · Reports · More), keyboard and safe-area handling,
   a full-screen booking on phones, foldaway filters, sign-out protection and the app install.
   Desktop keeps the sidebar exactly as before: the bottom bar only shows on narrow screens
   or when RAAHA is opened from the Home Screen. */
(function () {
  'use strict';
  var A = window.RAAHA_ADMIN, $ = A.$, db = A.db;
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  var narrow = window.matchMedia ? matchMedia('(max-width: 900px)') : { matches: false };
  if (standalone) document.documentElement.classList.add('is-app');
  A.isPhoneApp = function () { return standalone || narrow.matches; };

  // ---------- bottom navigation ----------
  var NAV = { home: 'home', bookings: 'leads', calendar: 'events', reports: 'reports' };
  function mark(tab) {
    var key = NAV[tab] || 'more';
    document.querySelectorAll('#bottom-nav [data-nav]').forEach(function (b) {
      var on = b.getAttribute('data-nav') === key;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  var show = A.showTab;
  A.showTab = function (name, opts) {
    closeMore();
    show(name, opts);
    var cur = document.querySelector('.side-nav .is-active');
    mark(cur ? cur.getAttribute('data-tab') : name);
    if (A.isPhoneApp()) window.scrollTo(0, 0);
  };
  function go(tab) {
    if (location.hash !== '#/' + tab) { try { history.pushState(null, '', '#/' + tab); } catch (e) {} }
    A.showTab(tab, { fromHash: true });
  }
  document.querySelectorAll('#bottom-nav [data-go]').forEach(function (b) {
    b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
  });

  // ---------- More ----------
  var sheet = $('more-sheet');
  function closeMore() { if (sheet && sheet.open) sheet.close(); }
  $('nav-more').addEventListener('click', function () { if (sheet.open) closeMore(); else sheet.showModal(); });
  sheet.addEventListener('click', function (e) { if (e.target === sheet) closeMore(); }); // tap outside
  sheet.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-go')); }); });
  $('more-close').addEventListener('click', closeMore);
  $('more-signout').addEventListener('click', function () { $('sign-out').click(); });

  // ---------- keyboard: hide the bottom bar while typing so it never covers a field ----------
  function isField(t) { return t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) && !/^(checkbox|radio|button|submit|file)$/.test(t.type || ''); }
  document.addEventListener('focusin', function (e) { if (isField(e.target)) document.body.classList.add('kb-open'); });
  document.addEventListener('focusout', function () {
    setTimeout(function () { if (!isField(document.activeElement)) document.body.classList.remove('kb-open'); }, 120);
  });

  // ---------- Leads: a booking opens full-screen on phones ----------
  var detail = $('detail');
  new MutationObserver(function () {
    var open = !detail.hidden;
    document.body.classList.toggle('lead-open', open);
    if (open && A.isPhoneApp()) window.scrollTo(0, 0);
  }).observe(detail, { attributes: true, attributeFilter: ['hidden'] });

  // filters fold away on phones: search and status stay, the rest sit behind “Filters”
  var tb = document.querySelector('#tab-bookings .toolbar');
  if (tb) {
    Array.prototype.forEach.call(tb.children, function (c) {
      if (c.classList.contains('grow') || c.querySelector('#f-status')) return;
      c.classList.add('m-extra');
    });
    var fb = document.createElement('button'); fb.type = 'button'; fb.className = 'm-filters'; fb.textContent = 'Filters';
    fb.setAttribute('aria-expanded', 'false');
    fb.addEventListener('click', function () {
      var on = tb.classList.toggle('show-extra'); fb.setAttribute('aria-expanded', on ? 'true' : 'false');
      fb.textContent = on ? 'Fewer filters' : 'Filters';
    });
    tb.appendChild(fb);
  }

  // ---------- sign-out: nothing previously viewed stays on screen ----------
  db.auth.onAuthStateChange(function (event) {
    if (event === 'SIGNED_OUT') {
      try { sessionStorage.removeItem('raaha-admin-tab'); } catch (e) {}
      location.replace('/admin/');
    }
  });
  // a page restored from the back/forward cache is reloaded, so it re-checks the sign-in
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });

  // ---------- install ----------
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).catch(function () {}); });
  }
  // iPhone Safari has no install button: show a one-line hint on Home until it is dismissed
  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var hint = $('install-hint'), dismissed = false;
  try { dismissed = localStorage.getItem('raaha-install-hint') === 'off'; } catch (e) {}
  if (hint && ios && !standalone && !dismissed) hint.hidden = false;
  var hx = $('install-hint-close');
  if (hx) hx.addEventListener('click', function () { hint.hidden = true; try { localStorage.setItem('raaha-install-hint', 'off'); } catch (e) {} });
})();
