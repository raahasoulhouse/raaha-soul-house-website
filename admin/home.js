/* RAAHA admin — Owner Home: the business at a glance, phone-first.
   Reads only records already in the Admin (inquiries, quotes, unavailable dates, and the email log
   when the email update is live). Nothing is estimated: when a figure cannot be worked out from
   recorded data, the card says so instead of guessing.
   Money is kept in three separate figures that are never added together:
     Booked value      — quote amount on bookings confirmed in the month (by confirmation date)
     Payments recorded — deposits and balances marked received by hand, by the date received
     Outstanding       — deposits and balances recorded as due but not yet received */
(function () {
  'use strict';
  var A = window.RAAHA_ADMIN, $ = A.$, el = A.el, db = A.db, O = A.ops;
  var H = A.home = { email: { ready: false, bad: [], replied: {} } };
  var CLOSED = ['declined', 'lost'];
  var BOOKED_LIKE = ['confirmed', 'completed'];

  // ---------- small helpers ----------
  function num(v) { return v == null || v === '' ? null : Number(v); }
  function label(s) { return (A.STATUS_LABEL && A.STATUS_LABEL[s]) || s; }
  function localDay(ts) { var d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function ym(dayIso) { return dayIso ? dayIso.slice(0, 7) : ''; }
  function plusDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return localDay(d); }
  function monthKey(offset) { var d = new Date(); d = new Date(d.getFullYear(), d.getMonth() + offset, 15); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function monthName(k) { return new Date(k + '-15T12:00:00').toLocaleDateString('en-US', { month: 'long' }); }
  function inq(id) { return A.bookings.rows.filter(function (r) { return r.id === id; })[0] || null; }

  // ---------- email log (only exists after the email update; otherwise “not tracked yet”) ----------
  H.loadEmail = function () {
    return db.from('email_log').select('id,inquiry_id,quote_id,kind,status,created_at,to_email').order('created_at', { ascending: false }).limit(500)
      .then(function (res) {
        if (res.error) { H.email = { ready: false, bad: [], replied: {} }; return; }
        var latest = {}, replied = {};
        (res.data || []).forEach(function (e) {
          if (e.inquiry_id && e.kind !== 'ack') replied[e.inquiry_id] = true;
          var k = e.kind + ':' + (e.quote_id || e.inquiry_id || e.id);
          if (!latest[k]) latest[k] = e; // newest attempt per message wins (a later successful retry clears the problem)
        });
        var bad = Object.keys(latest).map(function (k) { return latest[k]; })
          .filter(function (e) { return ['failed', 'bounced', 'complained'].indexOf(e.status) !== -1; });
        H.email = { ready: true, bad: bad, replied: replied };
      }, function () { H.email = { ready: false, bad: [], replied: {} }; });
  };

  // ---------- payments, per booking (recorded by hand; nothing charged online) ----------
  function money(r) {
    var dep = num(r.deposit_amount), bal = num(r.balance_amount), out = [];
    var closed = CLOSED.indexOf(r.status) !== -1;
    if (dep > 0 && r.deposit_received_on) out.push({ kind: 'deposit', state: 'received', amount: dep, date: r.deposit_received_on, ref: r.payment_reference });
    if (bal > 0 && r.balance_received_on) out.push({ kind: 'balance', state: 'received', amount: bal, date: r.balance_received_on, ref: r.balance_reference });
    if (!closed && dep > 0 && !r.deposit_received_on) out.push({ kind: 'deposit', state: 'due', amount: dep, due: r.deposit_due_on || null });
    if (!closed && bal > 0 && !r.balance_received_on) out.push({ kind: 'balance', state: 'due', amount: bal, due: r.balance_due_on || null });
    return out;
  }
  // Booked bookings whose remaining balance was never recorded: listed, never summed into Outstanding
  function balanceMissing(r) {
    if (BOOKED_LIKE.indexOf(r.status) === -1 && r.status !== 'deposit_verified') return false;
    if (r.balance_amount != null || r.balance_received_on) return false;
    var q = num(r.quote_amount), dep = num(r.deposit_amount) || 0;
    return q != null && q - dep > 0.005;
  }

  // ---------- rendering pieces ----------
  function section(title, n, note, cls) {
    var s = el('section', null, 'home-card' + (cls ? ' ' + cls : ''));
    var h = el('h2'); if (n != null) h.appendChild(el('span', String(n), 'home-n')); h.appendChild(document.createTextNode((n != null ? ' ' : '') + title)); s.appendChild(h);
    if (note) s.appendChild(el('p', note, 'muted small'));
    return s;
  }
  function list(s, items, empty, render, max) {
    var ul = el('ul', null, 'home-list'); max = max || 5;
    if (!items.length) ul.appendChild(el('li', empty, 'muted home-empty'));
    items.slice(0, max).forEach(function (it) { ul.appendChild(render(it)); });
    s.appendChild(ul);
    if (items.length > max) {
      var more = el('button', 'Show all ' + items.length, 'link home-more'); more.type = 'button';
      more.addEventListener('click', function () { ul.textContent = ''; items.forEach(function (it) { ul.appendChild(render(it)); }); more.remove(); });
      s.appendChild(more);
    }
  }
  function row(title, sub, onClick, warn, right) {
    var li = el('li'), b = el('button', null, 'home-item' + (warn ? ' warn' : '')); b.type = 'button';
    var t = el('span', null, 'home-item-main'); t.appendChild(el('strong', title)); if (sub) t.appendChild(el('span', sub, 'muted small')); b.appendChild(t);
    if (right) b.appendChild(el('span', right, 'home-item-right'));
    b.appendChild(el('span', '›', 'home-chev'));
    b.addEventListener('click', onClick); li.appendChild(b); return li;
  }
  function bookingRow(r, sub, warn, right) { return row(r.name + (r.is_test ? ' (test)' : ''), sub, function () { A.openBooking(r.id); }, warn, right); }
  function tile(value, text, sub, onClick, cls) {
    var b = el(onClick ? 'button' : 'div', null, 'home-tile' + (cls ? ' ' + cls : '')); if (onClick) { b.type = 'button'; b.addEventListener('click', onClick); }
    b.appendChild(el('span', value, 'home-tile-v')); b.appendChild(el('span', text, 'home-tile-l')); if (sub) b.appendChild(el('span', sub, 'home-tile-s'));
    return b;
  }
  function delta(a, b, isMoney) {
    if (a === b) return 'same as last month';
    var d = a - b; return (d > 0 ? '▲ ' : '▼ ') + (isMoney ? A.money(Math.abs(d)) : Math.abs(d)) + ' vs last month';
  }

  // ---------- the screen ----------
  H.render = function () {
    var box = $('home-body'); if (!box) return;
    box.textContent = '';
    var tests = $('h-tests').checked, t = A.today(), in7 = plusDays(7);
    var rows = A.bookings.rows.filter(function (r) { return tests || !r.is_test; });
    var quotes = O.ready ? O.quotes.filter(function (q) { var r = inq(q.inquiry_id); return r && (tests || !r.is_test); }) : [];
    var conflicts = O.conflicts(rows);
    $('h-date').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

    // ----- 1. Needs attention (exceptions) -----
    var att = [];
    rows.forEach(function (r) {
      if (r.follow_up_on && r.follow_up_on < t && (A.ACTIVE || ['new', 'contacted', 'quoted', 'confirmed']).indexOf(r.status) !== -1)
        att.push({ r: r, text: 'Follow-up overdue since ' + A.fmtDate(r.follow_up_on) });
      if (O.ready) money(r).forEach(function (m) { if (m.state === 'due' && m.due && m.due < t) att.push({ r: r, text: (m.kind === 'deposit' ? 'Deposit' : 'Balance') + ' overdue — ' + A.money(m.amount) + ' was due ' + A.fmtDate(m.due) }); });
      if (conflicts[r.id] && r.event_date >= t) att.push({ r: r, text: conflicts[r.id][0] + ' (' + A.fmtDate(r.event_date) + ')' });
    });
    quotes.forEach(function (q) { if (O.pastValid(q)) att.push({ q: q, r: inq(q.inquiry_id), text: O.quoteNo(q) + ' is past its valid date (' + A.fmtDate(q.valid_until) + ')' }); });
    H.email.bad.forEach(function (e) { var r = inq(e.inquiry_id); if (r && (tests || !r.is_test)) att.push({ r: r, text: 'Email not delivered (' + e.kind + ', ' + e.status + ') to ' + e.to_email }); });
    var sa = section('Needs attention', att.length, null, att.length ? 'home-alert' : 'home-calm');
    list(sa, att, 'Nothing overdue, no conflicts' + (H.email.ready ? ', no failed emails.' : '.'), function (a) {
      return a.q ? row(a.r ? a.r.name : 'Quote', a.text, function () { A.quoteEditor.open(a.q.id); }, true) : bookingRow(a.r, a.text, true);
    }, 6);
    if (!H.email.ready) sa.appendChild(el('p', 'Failed emails are not tracked yet — they appear here once the email update is live.', 'muted small'));
    box.appendChild(sa);

    // ----- 2. This month vs last month -----
    var thisM = monthKey(0), lastM = monthKey(-1);
    function monthStats(k) {
      var s = { inquiries: 0, bookings: 0, value: 0, noQuote: 0 };
      rows.forEach(function (r) {
        if (ym(localDay(r.created_at)) === k) s.inquiries++;
        if (BOOKED_LIKE.indexOf(r.status) !== -1 && r.confirmed_at && ym(localDay(r.confirmed_at)) === k) {
          s.bookings++; if (r.quote_amount == null) s.noQuote++; else s.value += Number(r.quote_amount);
        }
      });
      return s;
    }
    var a = monthStats(thisM), b = monthStats(lastM);
    var sm = section(monthName(thisM) + ' so far', null, 'Compared with all of ' + monthName(lastM) + '. Bookings and booked value count by the date a booking was confirmed.');
    var grid = el('div', null, 'home-tiles');
    grid.appendChild(tile(String(a.inquiries), 'Inquiries', delta(a.inquiries, b.inquiries), function () { A.showTab('reports'); }));
    grid.appendChild(tile(String(a.bookings), 'Bookings confirmed', delta(a.bookings, b.bookings), function () { A.showTab('reports'); }));
    grid.appendChild(tile(A.money(a.value), 'Booked value', delta(a.value, b.value, true) + (a.noQuote ? ' · ' + a.noQuote + ' booking(s) without a quote amount' : ''), function () { A.showTab('reports'); }, 'wide'));
    sm.appendChild(grid);
    box.appendChild(sm);

    // ----- 3. Money (recorded by hand) -----
    if (O.ready) {
      var received = [], due = [], missing = [];
      rows.forEach(function (r) {
        money(r).forEach(function (m) { m.r = r; (m.state === 'received' ? received : due).push(m); });
        if (balanceMissing(r)) missing.push(r);
      });
      var recvMonth = received.filter(function (m) { return ym(m.date) === thisM; });
      var recvSum = recvMonth.reduce(function (s, m) { return s + m.amount; }, 0);
      var dueSum = due.reduce(function (s, m) { return s + m.amount; }, 0);
      var due7 = due.filter(function (m) { return m.due && m.due <= in7; });
      var due7Sum = due7.reduce(function (s, m) { return s + m.amount; }, 0);
      var sp = section('Money', null, 'From payments recorded by hand on each booking. Nothing is charged online. Booked value, payments and outstanding amounts are separate figures — never add them together. Refunds are not recorded in the Admin.');
      var g2 = el('div', null, 'home-tiles');
      g2.appendChild(tile(A.money(recvSum), 'Payments recorded in ' + monthName(thisM), recvMonth.length + ' payment(s) by date received'));
      g2.appendChild(tile(A.money(dueSum), 'Outstanding', due.length + ' deposit/balance(s) not yet received', null, dueSum ? 'due' : ''));
      g2.appendChild(tile(A.money(due7Sum), 'Due in the next 7 days or overdue', due7.length + ' payment(s)', null, 'wide' + (due7.length ? ' due' : '')));
      sp.appendChild(g2);
      due.sort(function (x, y) { return (x.due || '9999') < (y.due || '9999') ? -1 : 1; });
      sp.appendChild(el('h3', 'Outstanding balances and upcoming payments', 'home-sub'));
      list(sp, due, 'No deposits or balances waiting.', function (m) {
        var over = m.due && m.due < t;
        return bookingRow(m.r, (m.kind === 'deposit' ? 'Deposit' : 'Balance') + (m.due ? (over ? ' overdue since ' : ' due ') + A.fmtDate(m.due) : ' · no due date set'), over, A.money(m.amount));
      });
      var recent = received.filter(function (m) { return m.kind === 'deposit' && m.date >= plusDays(-30); }).sort(function (x, y) { return x.date < y.date ? 1 : -1; });
      sp.appendChild(el('h3', 'Deposits received (last 30 days)', 'home-sub'));
      list(sp, recent, 'No deposits recorded in the last 30 days.', function (m) {
        return bookingRow(m.r, 'Received ' + A.fmtDate(m.date) + (m.ref ? ' · ref ' + m.ref : ''), false, A.money(m.amount));
      });
      if (missing.length) {
        sp.appendChild(el('h3', 'Remaining balance not recorded', 'home-sub'));
        sp.appendChild(el('p', 'These bookings have a quote larger than the deposit but no balance entered, so they are not in Outstanding. Open each one and record the balance.', 'muted small'));
        list(sp, missing, '', function (r) { return bookingRow(r, label(r.status) + ' · quote ' + A.money(r.quote_amount) + (r.deposit_amount ? ' · deposit ' + A.money(r.deposit_amount) : ''), true); });
      }
      box.appendChild(sp);
    }

    // ----- 4. Leads -----
    var fresh = rows.filter(function (r) { return r.status === 'new'; }).sort(function (x, y) { return x.created_at < y.created_at ? 1 : -1; });
    var unanswered = H.email.ready ? fresh.filter(function (r) { return !H.email.replied[r.id]; }) : fresh;
    var sl = section('New inquiries', fresh.length, H.email.ready
      ? unanswered.length + ' with no reply sent from the Admin.'
      : '“Inquiry received” and not yet marked Contacted. Replies sent from Gmail are not visible here.');
    list(sl, fresh, 'No new inquiries.', function (r) {
      var age = Math.floor((Date.now() - new Date(r.created_at).getTime()) / 864e5);
      return bookingRow(r, (age === 0 ? 'Today' : age + ' day' + (age === 1 ? '' : 's') + ' ago') + (r.event_date ? ' · event ' + A.fmtDate(r.event_date) : '') + (r.guest_count ? ' · ' + r.guest_count + ' guests' : ''), age >= 2 && (!H.email.ready || !H.email.replied[r.id]));
    });
    box.appendChild(sl);

    var fu = rows.filter(function (r) { return r.follow_up_on && r.follow_up_on <= t && CLOSED.concat(['completed']).indexOf(r.status) === -1; })
      .sort(function (x, y) { return x.follow_up_on < y.follow_up_on ? -1 : 1; });
    var sf = section('Follow-ups due', fu.length, fu.filter(function (r) { return r.follow_up_on < t; }).length + ' overdue · ' + fu.filter(function (r) { return r.follow_up_on === t; }).length + ' today');
    list(sf, fu, 'No follow-ups due.', function (r) { return bookingRow(r, (r.follow_up_on < t ? 'Overdue since ' + A.fmtDate(r.follow_up_on) : 'Due today') + ' · ' + label(r.status), r.follow_up_on < t); });
    box.appendChild(sf);

    // ----- 5. Quotes -----
    if (O.ready) {
      var drafts = quotes.filter(function (q) { return q.status === 'draft'; });
      var hasQuote = {}; O.quotes.forEach(function (q) { hasQuote[q.inquiry_id] = true; });
      var needQuote = rows.filter(function (r) { return r.status === 'contacted' && !hasQuote[r.id]; });
      var prep = drafts.map(function (q) { return { q: q }; }).concat(needQuote.map(function (r) { return { r: r }; }));
      var sq = section('Quotes to prepare', prep.length, 'Draft quotes, and contacted inquiries with no quote yet.');
      list(sq, prep, 'Nothing waiting to be quoted.', function (x) {
        if (x.r) return row(x.r.name + (x.r.is_test ? ' (test)' : ''), 'Contacted · no quote yet — tap to create one', function () { A.quoteEditor.create(x.r.id); });
        var r = inq(x.q.inquiry_id) || {};
        return row(r.name + (r.is_test ? ' (test)' : ''), O.quoteNo(x.q) + ' · draft', function () { A.quoteEditor.open(x.q.id); }, false, A.money(x.q.total));
      });
      box.appendChild(sq);

      var sent = quotes.filter(function (q) { return q.status === 'sent'; }).sort(function (x, y) { return (x.sent_on || '') < (y.sent_on || '') ? -1 : 1; });
      var ss = section('Waiting on the customer', sent.length, 'Quotes sent and not yet answered.');
      list(ss, sent, 'No quotes waiting on a reply.', function (q) {
        var r = inq(q.inquiry_id) || {};
        return row(r.name + (r.is_test ? ' (test)' : ''), O.quoteNo(q) + ' · sent ' + A.fmtDate(q.sent_on) + (q.valid_until ? ' · valid to ' + A.fmtDate(q.valid_until) : ''), function () { A.quoteEditor.open(q.id); }, O.pastValid(q), A.money(q.total));
      });
      box.appendChild(ss);
    }

    // ----- 6. Events -----
    var week = rows.filter(function (r) { return r.event_date && r.event_date >= t && r.event_date <= in7 && O.calStatus(r) && r.status !== 'completed'; })
      .sort(function (x, y) { return x.event_date < y.event_date ? -1 : x.event_date > y.event_date ? 1 : String(x.event_start_time || '').localeCompare(String(y.event_start_time || '')); });
    var sw = section('Next 7 days', week.length, 'Every booking or inquiry with an event date this week. Only “Confirmed” is booked.');
    list(sw, week, 'Nothing scheduled in the next 7 days.', function (r) {
      return bookingRow(r, A.fmtDate(r.event_date) + (O.timeRange(r) ? ' · ' + O.timeRange(r) : '') + ' · ' + O.CAL_LABEL[O.calStatus(r)] + (O.place(r) ? ' · ' + O.place(r) : ''), !!conflicts[r.id]);
    }, 8);
    box.appendChild(sw);

    var conf = rows.filter(function (r) { return r.status === 'confirmed' && r.event_date && r.event_date >= t; })
      .sort(function (x, y) { return x.event_date < y.event_date ? -1 : 1; });
    var sc = section('Upcoming confirmed events', conf.length);
    list(sc, conf, 'No upcoming confirmed events.', function (r) {
      return bookingRow(r, A.fmtDate(r.event_date) + (O.timeRange(r) ? ' · ' + O.timeRange(r) : '') + (r.guest_count ? ' · ' + r.guest_count + ' guests' : '') + (O.ready ? ' · ' + O.payment(r).label : ''), !!conflicts[r.id]);
    });
    box.appendChild(sc);

    var noDate = rows.filter(function (r) { return r.status === 'confirmed' && !r.event_date; });
    if (noDate.length) {
      var sn = section('Confirmed without an event date', noDate.length, 'These cannot appear on the calendar until a date is entered.');
      list(sn, noDate, '', function (r) { return bookingRow(r, 'Booking confirmed · add the event date', true); });
      box.appendChild(sn);
    }
  };

  H.refresh = function () {
    $('h-refresh').disabled = true;
    return Promise.all([O.refresh(), H.loadEmail()]).then(function () { H.render(); }, function (e) { A.toast('Could not refresh: ' + (e.message || e), true); })
      .then(function () { $('h-refresh').disabled = false; });
  };

  // quick actions
  function quick(id, fn) { var b = $(id); if (b) b.addEventListener('click', fn); }
  quick('qa-quote', function () { A.showTab('quotes'); setTimeout(function () { var s = $('q-for'); if (s) s.focus(); }, 50); });
  quick('qa-leads', function () { A.showTab('bookings'); });
  quick('qa-calendar', function () { A.showTab('calendar'); });
  quick('qa-block', function () { A.showTab('calendar'); setTimeout(function () { var f = $('blk-from'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } }, 80); });

  $('h-tests').addEventListener('change', H.render);
  $('h-refresh').addEventListener('click', H.refresh);
  O.onChange(function () { if (!$('tab-home').hidden) H.render(); });
  A.modules.push({ tab: 'home', start: H.loadEmail, onShow: H.render });
})();
