/* Maya — "Never Miss a Customer" demo chat engine (restaurant edition).
   100% client-side. No network calls, no tracking. Works from file:// .
   After-hours leads + review feedback persist in the browser only
   (localStorage key "nmc_restaurant_leads").
   Test hooks: ?fast=1 skips delays; window.__maya exposes state + send(). */
(function () {
  'use strict';

  var qs = new URLSearchParams(location.search);
  var FAST = qs.get('fast') === '1';
  var LEAD_KEY = 'nmc_restaurant_leads';

  /* ---------- business profile (personalizable via ?biz= etc.) ---------- */
  var BIZ = {
    name:    qs.get('biz')     || 'Casa Verde',
    tagline: qs.get('tagline') || 'Modern Mexican Kitchen',
    city:    qs.get('city')    || 'Austin, TX',
    address: qs.get('addr') || qs.get('address') || '2410 S Congress Ave, Austin, TX 78704',
    phone:   qs.get('phone')   || '(512) 555-0147',
    host: 'Maya'
  };
  // short ref prefix from the name's initials, e.g. "Casa Verde" -> "CV", "Rose & Rye" -> "RR"
  BIZ.refPrefix = (BIZ.name.split(/\s+/).map(function (w) { return w.charAt(0); }).filter(function (c) { return /[A-Za-z]/.test(c); }).join('').slice(0, 2).toUpperCase()) || 'CV';

  /* apply personalization to the page */
  function personalize() {
    document.querySelectorAll('[data-biz="name"]').forEach(function (el) { el.textContent = BIZ.name; });
    document.querySelectorAll('[data-biz="tagline"]').forEach(function (el) { el.textContent = BIZ.tagline; });
    document.querySelectorAll('[data-biz="city"]').forEach(function (el) { el.textContent = BIZ.city; });
    document.querySelectorAll('[data-biz="address"]').forEach(function (el) { el.textContent = BIZ.address; });
    document.querySelectorAll('[data-biz="phone"]').forEach(function (el) { el.textContent = BIZ.phone; });
    /* tap-to-call binding (fleet standard, 2026-10-15): every tel: CTA follows ?phone=,
       digits-only in the href so an injected param can't smuggle markup/JS. */
    document.querySelectorAll('#call-cta, a[data-biz="phone"]').forEach(function (el) {
      el.setAttribute('href', 'tel:' + String(BIZ.phone).replace(/[^+\d]/g, ''));
    });
    document.querySelectorAll('[data-biz="host"]').forEach(function (el) { el.textContent = BIZ.host; });
    document.querySelectorAll('[data-biz="host-initial"]').forEach(function (el) { el.textContent = BIZ.host.charAt(0); });
    document.title = BIZ.name + ' — ' + BIZ.tagline + ' | ' + BIZ.city;
  }
  /* ---------- deep personalization: ?services= ?hours= ----------
     services: pipe-separated REAL service names -> rendered into the services grid (max 8).
     hours: pipe-separated "Day(s): time" pairs -> rendered into the hours table (max 6).
     Graceful fallback: the page keeps its built-in fictional content when a param is absent. */
  function dpEsc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function deepPersonalize() {
    var svc = qs.get('services');
    if (svc) {
      var items = svc.split('|').map(function (s) { return s.trim(); }).filter(function (s) { return s; }).slice(0, 8);
      var grid = document.querySelector('#services .menu-grid, #menu .menu-grid, #rooms .menu-grid, #practice .menu-grid, #services .cards');
      if (grid && items.length) {
        var isCards = grid.classList.contains('cards');
        grid.innerHTML = items.map(function (name) {
          var n = dpEsc(name);
          if (isCards) {
            return '<div class="card"><div class="ico">&#10003;</div><h3>' + n + '</h3>' +
              '<p>Offered at ' + dpEsc(BIZ.name) + ' &mdash; chat below for details &amp; pricing.</p></div>';
          }
          return '<div class="menu-card"><div class="cat">Service</div><h3>' + n + '</h3>' +
            '<p>Offered at ' + dpEsc(BIZ.name) + ' &mdash; ask ' + dpEsc(BIZ.host) + ' below for details &amp; pricing.</p></div>';
        }).join('');
      }
    }
    var hrs = qs.get('hours');
    if (hrs) {
      var rows = hrs.split('|').map(function (s) { return s.trim(); }).filter(function (s) { return s; }).slice(0, 6);
      var table = document.querySelector('table.hours') || document.querySelector('#visit table');
      if (table && rows.length) {
        var chatCell = null;
        Array.prototype.forEach.call(table.rows, function (r) {
          if (/chat/i.test(r.textContent) && r.cells[1]) chatCell = r.cells[1].innerHTML;
        });
        var html = rows.map(function (r) {
          var i = r.indexOf(':');
          var day = (i > 0 ? r.slice(0, i) : r).trim();
          var time = (i > 0 ? r.slice(i + 1) : '').trim();
          return '<tr><td>' + dpEsc(day) + '</td><td>' + dpEsc(time) + '</td></tr>';
        }).join('');
        if (chatCell) html += '<tr><td>Chat with ' + dpEsc(BIZ.host) + '</td><td>' + chatCell + '</td></tr>';
        table.innerHTML = html;
      }
    }
  }

  /* ---------- leads (localStorage only) ---------- */
  var leads = [];
  try { leads = JSON.parse(localStorage.getItem(LEAD_KEY) || '[]'); } catch (e) { leads = []; }
  function saveLead(l) {
    l.at = new Date().toISOString(); l.biz = BIZ.name;
    leads.push(l);
    try { localStorage.setItem(LEAD_KEY, JSON.stringify(leads)); } catch (e) {}
    renderInbox(); /* keep the prospect-visible inbox panel live */
  }

  /* ---------- captured-leads inbox preview (prospect-visible panel) ----------
     The after-hours card promises "Saved to your dashboard" — this panel makes
     that claim visible on the page. Reads localStorage only, everything escaped. */
  var inboxEls = null;
  function inboxDom() {
    if (!inboxEls) {
      var panel = document.getElementById('inbox-panel');
      var list = document.getElementById('inbox-list');
      var toggle = document.getElementById('inbox-toggle');
      var count = document.getElementById('inbox-count');
      if (!panel || !list || !toggle) return null;
      inboxEls = { panel: panel, list: list, toggle: toggle, count: count };
    }
    return inboxEls;
  }
  function fmtLeadTime(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return iso || '';
      return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) { return iso || ''; }
  }
  function renderInbox() {
    var dom = inboxDom();
    if (!dom) return;
    if (dom.count) dom.count.textContent = String(leads.length);
    if (!leads.length) {
      dom.list.innerHTML = '<div class="inbox-empty"><b>No leads yet.</b><br>' +
        'Try the &#127769; 11:42 PM after-hours flow in the chat &mdash; the captured lead will appear right here.</div>';
      return;
    }
    dom.list.innerHTML = leads.slice().reverse().map(function (l) {
      var when = l.at
        ? '<time datetime="' + escapeHtml(l.at) + '">' + escapeHtml(fmtLeadTime(l.at)) + '</time>'
        : '&mdash;';
      var detail = (l.details && l.details !== '\u2014' && l.details !== '-')
        ? '<div class="lead-detail">&ldquo;' + escapeHtml(l.details) + '&rdquo;</div>'
        : '';
      return '<div class="lead-row">' +
        '<span class="lead-name">' + escapeHtml(l.name || '\u2014') + '</span>' +
        '<span class="lead-tag">' + escapeHtml(l.topic || 'Lead') + '</span>' +
        '<span class="lead-phone">' + escapeHtml(l.phone || '\u2014') + '</span>' +
        '<span class="lead-src">' + escapeHtml(l.source || '') + '</span>' +
        '<div class="lead-when">Captured ' + when + '</div>' +
        detail +
        '</div>';
    }).join('');
  }

  /* ---------- dom ---------- */
  var panel, msgs, chipsBox, input, bubble, unread, closeBtn;
  var opened = false, autoOpened = false, greeted = false;

  /* conversation state */
  var S = {
    mode: 'idle',          // idle | booking | afterhours | review | quiz
    step: 0,
    booking: {},
    ah: {},
    quiz: {},
    eventquiz: {},
    prepquiz: {},
    takeoutquiz: {},
    brunchquiz: {},
    dessertquiz: {},
    lunchquiz: {},
    happyhourquiz: {},
    kidsquiz: {},
    cateringquiz: {},
    patioquiz: {},
    spicequiz: {},
    flavorquiz: {},
    lastTopic: null
  };

  function $(id) { return document.getElementById(id); }

  function delay(ms) {
    return new Promise(function (res) { setTimeout(res, FAST ? 0 : ms); });
  }

  function scrollDown() { msgs.scrollTop = msgs.scrollHeight; }

  function el(tag, cls, html) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (html !== undefined) d.innerHTML = html;
    return d;
  }

  /* ---------- rendering ---------- */
  function addUser(text) {
    var row = el('div', 'mrow user');
    row.appendChild(el('div', 'bubble', escapeHtml(text)));
    msgs.appendChild(row); scrollDown();
  }

  function addBot(html, opts) {
    var row = el('div', 'mrow bot');
    row.appendChild(el('div', 'mavatar', BIZ.host.charAt(0)));
    var b = el('div', 'bubble', html);
    row.appendChild(b);
    msgs.appendChild(row);
    if (opts && opts.notice) b.classList.add('notice');
    scrollDown();
    return b;
  }

  function addNotice(html) {
    var row = el('div', 'mrow bot');
    row.appendChild(el('div', 'notice', html));
    row.style.maxWidth = '100%';
    msgs.appendChild(row); scrollDown();
  }

  function addDashCard(rows) {
    var row = el('div', 'mrow bot');
    var card = el('div', 'dashcard');
    card.appendChild(el('div', 'dl-head', '&#128203; Saved to your dashboard'));
    rows.forEach(function (r) {
      card.appendChild(el('div', 'dl-row', '<span>' + r[0] + ':</span> <b>' + escapeHtml(r[1]) + '</b>'));
    });
    row.appendChild(card);
    row.style.maxWidth = '100%';
    msgs.appendChild(row); scrollDown();
  }

  function showTyping() {
    var row = el('div', 'mrow bot', '');
    row.id = 'maya-typing-row';
    row.appendChild(el('div', 'mavatar', BIZ.host.charAt(0)));
    var b = el('div', 'bubble typing', '<i></i><i></i><i></i>');
    row.appendChild(b);
    msgs.appendChild(row); scrollDown();
  }
  function hideTyping() {
    var t = $('maya-typing-row');
    if (t) t.remove();
  }

  function setChips(list) {
    chipsBox.innerHTML = '';
    (list || []).forEach(function (c) {
      var btn = el('button', 'chip', c.label);
      btn.type = 'button';
      btn.addEventListener('click', function () { userSays(c.value || c.label, c.silent); });
      chipsBox.appendChild(btn);
    });
    scrollDown();
  }

  function showStars() {
    chipsBox.innerHTML = '';
    var wrap = el('div', 'stars-row');
    for (var i = 1; i <= 5; i++) {
      (function (n) {
        var s = el('button', 'star-btn', '&#11088;');
        s.type = 'button';
        s.setAttribute('aria-label', n + ' star' + (n > 1 ? 's' : ''));
        s.addEventListener('click', function () { pickStars(n); });
        wrap.appendChild(s);
      })(i);
    }
    chipsBox.appendChild(wrap);
    scrollDown();
  }

  /* ---------- tap-to-call helper (fleet standard, 2026-10-16) ----------
     href is digits-and-plus-only (XSS-safe even from a hostile ?phone= param);
     the visible text reuses the normal phone escaping. */
  function callLinkHtml() {
    var href = 'tel:' + String(BIZ.phone).replace(/[^+\d]/g, '');
    return '<a class="call-link" href="' + escapeHtml(href) + '">&#128222; Call ' + escapeHtml(BIZ.phone) + '</a>';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- bot speech ---------- */
  function say(html, chips, opts) {
    showTyping();
    var wait = Math.min(700 + html.length * 6, 1900);
    return delay(wait).then(function () {
      hideTyping();
      addBot(html);
      setChips(chips);
    });
  }

  function sayMany(items) {
    // items: [{html, chips, notice, dash}]
    var p = Promise.resolve();
    items.forEach(function (it) {
      p = p.then(function () {
        showTyping();
        var wait = Math.min(600 + (it.html || '').length * 5, 1700);
        return delay(wait).then(function () {
          hideTyping();
          if (it.dash) { addDashCard(it.dash); }
          else if (it.notice) { addNotice(it.html); }
          else { addBot(it.html); }
          setChips(it.chips);
        });
      });
    });
    return p;
  }

  /* ---------- helpers ---------- */
  function makeRef() {
    var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var r = '';
    for (var i = 0; i < 5; i++) r += chars.charAt(Math.floor(Math.random() * chars.length));
    return BIZ.refPrefix + '-' + r;
  }

  var WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
  function parseParty(t) {
    var m = t.match(/\d{1,2}/);
    if (m) return parseInt(m[0], 10);
    var low = t.toLowerCase();
    for (var w in WORDNUM) if (low.indexOf(w) !== -1) return WORDNUM[w];
    return null;
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* word-start keyword match (proven standard, 2026-10-03): "anywhere" must not
     trip the "where" location keyword, "recall" must not trip the human-call
     branch. Prefix keywords like 'reserv'/'schedul' still match 'reservation'/
     'schedule'; phrases keep word-start match. */
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function has(t) {
    var words = Array.prototype.slice.call(arguments, 1);
    return words.some(function (w) { return new RegExp('(^|[^a-z])' + escRe(w)).test(t); });
  }

  function digitsOf(s) { return String(s).replace(/\D/g, ''); }

  /* ---------- intent answers ---------- */
  function hoursHtml() {
    return '<b>We\'re open:</b><br>Mon&ndash;Thu &middot; 11 AM &ndash; 10 PM<br>' +
      'Fri&ndash;Sat &middot; 11 AM &ndash; 11 PM<br>Sun &middot; 10 AM &ndash; 9 PM <i>(brunch 10&ndash;2)</i><br><br>' +
      'Kitchen closes 30 min before we do. Want me to grab you a table?';
  }

  function menuHtml() {
    return 'Taco Tuesday energy, every day. &#127790;<br><br>' +
      '<b>Guest favorites:</b><br>&middot; Baja Fish Tacos &mdash; $14<br>' +
      '&middot; Al Pastor Tacos &mdash; $12<br>&middot; Verde Enchiladas &mdash; $16<br>' +
      '&middot; Chipotle Chicken Bowl &mdash; $15<br>&middot; Queso Fundido &mdash; $11<br><br>' +
      'Plenty of <b>vegan</b> and <b>gluten-free</b> options too. Anything catching your eye?';
  }

  function defaultChips() {
    return [
      { label: '&#128203; See the menu' },
      { label: '&#128197; Book a table' },
      { label: '&#127769; After-hours demo' },
      { label: '&#11088; Rate your visit' },
      { label: '&#129518; 60-sec dinner finder', value: 'quiz' },
      { label: '&#127881; 60-sec private-dining quiz', value: 'event quiz' },
      { label: '&#128203; 60-sec dining-prep quiz', value: 'prep quiz' },
      { label: '&#129361; 60-sec takeout quiz', value: 'takeout quiz' },
      { label: '&#129367; 60-sec brunch quiz', value: 'brunch quiz' },
      { label: '&#127856; 60-sec dessert quiz', value: 'dessert quiz' },
      { label: '&#129386; 60-sec lunch quiz', value: 'lunch quiz' },
      { label: '&#127865; 60-sec happy-hour quiz', value: 'happy hour quiz' },
      { label: '&#129490; 60-sec kids quiz', value: 'kids quiz' },
      { label: '&#129368; 60-sec catering quiz', value: 'catering quiz' },
      { label: '&#9728;&#65039; 60-sec patio quiz', value: 'patio quiz' },
      { label: '&#127798;&#65039; 60-sec spice quiz', value: 'spice quiz' },
      { label: '&#127869;&#65039; 60-sec flavor quiz', value: 'flavor quiz' }
    ];
  }

  function greet() {
    greeted = true;
    return say(
      'Hi there! I\'m <b>' + escapeHtml(BIZ.host) + '</b>, ' + escapeHtml(BIZ.name) + '\'s host. &#127790;<br><br>' +
      'Ask me about the <b>menu</b> or <b>hours</b> &mdash; or I can <b>book you a table</b> right now. What sounds good?',
      defaultChips()
    );
  }

  /* ---------- flows ---------- */
  function startBooking() {
    S.mode = 'booking'; S.step = 0; S.booking = {};
    return say('Wonderful &mdash; let\'s get you a table. <b>How many guests?</b>',
      [{ label: '2' }, { label: '4' }, { label: '6' }, { label: '8+' }]);
  }

  function bookingStep(text) {
    var t = text.toLowerCase().trim();
    if (S.step === 0) {
      var n = parseParty(t);
      if (!n || n < 1 || n > 30) {
        return say('How many guests should I set the table for? <i>(a number works great)</i>',
          [{ label: '2' }, { label: '4' }, { label: '6' }]);
      }
      S.booking.party = (t.indexOf('8+') !== -1 || n >= 8) ? '8+' : String(n);
      S.step = 1;
      return say('<b>Table for ' + escapeHtml(S.booking.party) + '</b> &mdash; lovely. <b>Which day?</b>',
        [{ label: 'Tonight' }, { label: 'Tomorrow' }, { label: 'Friday' }, { label: 'Saturday' }]);
    }
    if (S.step === 1) {
      var day = 'Friday';
      if (has(t, 'tonight', 'today')) day = 'Tonight';
      else if (has(t, 'tomorrow')) day = 'Tomorrow';
      else {
        var dm = t.match(/monday|tuesday|wednesday|thursday|friday|saturday|sunday/);
        if (dm) day = cap(dm[0]);
      }
      S.booking.day = day; S.step = 2;
      return say('<b>' + escapeHtml(day) + '</b> it is. <b>What time works best?</b>',
        [{ label: '6:00 PM' }, { label: '6:30 PM' }, { label: '7:00 PM' }, { label: '7:30 PM' }, { label: '8:00 PM' }]);
    }
    if (S.step === 2) {
      var tm = t.match(/\d{1,2}(:\d{2})?\s*(am|pm)?/);
      if (!tm) {
        return say('What <b>time</b> should I hold the table for? <i>(e.g. 7:00 PM)</i>',
          [{ label: '6:30 PM' }, { label: '7:00 PM' }, { label: '7:30 PM' }]);
      }
      var time = text.trim();
      if (!/am|pm/i.test(time)) time += ' PM';
      S.booking.time = time; S.step = 3;
      return say('Perfect &mdash; <b>' + escapeHtml(S.booking.time) + '</b>. <b>What name</b> should I put the reservation under?');
    }
    if (S.step === 3) {
      var name = text.trim();
      if (name.length < 2 || name.length > 40) {
        return say('And the <b>name</b> for the reservation?');
      }
      S.booking.name = name; S.step = 4;
      return say('Almost done, ' + escapeHtml(cap(name.split(' ')[0])) +
        '! Want a <b>text confirmation</b>? Drop your number &mdash; or skip it.',
        [{ label: 'Skip', value: 'skip' }]);
    }
    if (S.step === 4) {
      var ref = makeRef();
      S.booking.ref = ref;
      var line = '<b>&#9989; You\'re booked!</b><br><br>Table for <b>' + escapeHtml(S.booking.party) + '</b> &middot; ' +
        escapeHtml(S.booking.day) + ' at <b>' + escapeHtml(S.booking.time) + '</b><br>Under: <b>' + escapeHtml(S.booking.name) + '</b><br>' +
        'Reference: <span class="ref">' + ref + '</span><br><br>';
      if (t !== 'skip' && /\d/.test(t)) line += 'Confirmation text on its way. ';
      line += 'Show this reference at the door &mdash; we\'ll have your table ready. Anything else I can help with?<br><br>Prefer to talk it through? ' + callLinkHtml();
      S.mode = 'idle'; S.step = 0;
      return say(line, [{ label: '&#128203; See the menu' }, { label: '&#128336; Hours & location' }]);
    }
  }

  function startAfterHours() {
    S.mode = 'afterhours'; S.step = 0; S.ah = {};
    return sayMany([
      {
        notice: true,
        html: '&#127769; <b>It\'s 11:42 PM</b> &mdash; we\'re closed right now, but I\'m ' + escapeHtml(BIZ.host) +
          ', ' + escapeHtml(BIZ.name) + '\'s host, and I\'m still here. <b>No customer waits till morning.</b>'
      },
      { html: 'Leave your <b>name</b> and I\'ll make sure the morning team confirms your table by <b>11 AM</b>.' }
    ]);
  }

  function afterHoursStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      if (t.length < 2 || t.length > 40 || /\d/.test(t)) {
        return say('What <b>name</b> should I save this under?');
      }
      S.ah.name = t; S.step = 1;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to reach you in the morning?');
    }
    if (S.step === 1) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.ah.phone = t; S.step = 2;
      return say('Got it. And <b>what should we set up</b> for you? <i>(e.g. "table for 2 Friday")</i>',
        [{ label: 'Just a table for 2', value: 'Table for 2' }, { label: 'Skip', value: 'skip' }]);
    }
    if (S.step === 2) {
      S.ah.request = (t === 'skip') ? 'General inquiry' : t;
      saveLead({ name: S.ah.name, phone: S.ah.phone, wants: S.ah.request, topic: 'After-hours inquiry', details: S.ah.request, source: 'after-hours 11:42 PM' });
      S.mode = 'idle'; S.step = 0;
      return sayMany([
        { html: '<b>&#9989; Saved!</b> We\'ll confirm by <b>11 AM</b> &mdash; no need to call back or wonder if anyone saw your message.' },
        {
          dash: [
            ['New lead', S.ah.name],
            ['Phone', S.ah.phone],
            ['Wants', S.ah.request],
            ['Captured', '11:42 PM (after hours)']
          ]
        },
        {
          html: 'That\'s the whole point &mdash; <b>every late-night visitor becomes a morning reservation</b>, not a missed customer. Anything else tonight?',
          chips: defaultChips()
        }
      ]);
    }
  }

  function startReview() {
    S.mode = 'review'; S.step = 0;
    return say('We\'d love to hear it &mdash; <b>how was your meal?</b> Tap the stars:').then(function () {
      showStars();
    });
  }

  function pickStars(n) {
    chipsBox.innerHTML = '';
    addUser('\u2B50'.repeat(n));
    if (n === 5) {
      S.mode = 'idle';
      say('That made our day! &#128525;<br><br>Would you <b>share that on Google</b>? It genuinely keeps a local spot like us thriving.',
        [{ label: 'Not now', value: 'not now' }]).then(function () {
          var row = document.querySelector('#maya-msgs .mrow.bot:last-child .bubble');
          if (row) {
            var a = document.createElement('a');
            a.className = 'gbtn'; a.href = 'https://www.google.com/maps'; a.target = '_blank'; a.rel = 'noopener';
            a.textContent = '\u2B50 Leave a Google review';
            row.appendChild(document.createElement('br'));
            row.appendChild(a); scrollDown();
          }
        });
    } else {
      S.mode = 'review'; S.step = 1;
      say('Thank you for being honest &mdash; that\'s how we get better. <b>What could we do better</b> next time?');
    }
  }

  function reviewStep(text) {
    S.mode = 'idle'; S.step = 0;
    saveLead({ name: '(review feedback)', phone: '\u2014', topic: 'Private feedback', details: text.trim(), source: 'review routing' });
    return say('<b>Noted &mdash; truly.</b> Our manager will personally follow up on this.<br><br>' +
      'We\'d love a second chance to earn those last stars. Can I book you a table for another try?',
      [{ label: '&#128197; Book a table' }, { label: 'No thanks', value: 'no thanks' }]);
  }

  function reviewStep(text) {
    S.mode = 'idle'; S.step = 0;
    saveLead({ name: '(review feedback)', phone: '—', topic: 'Private feedback', details: text.trim(), source: 'review routing' });
    return say('<b>Noted &mdash; truly.</b> Our manager will personally follow up on this.<br><br>' +
      'We\'d love a second chance to earn those last stars. Can I book you a table for another try?',
      [{ label: '&#128197; Book a table' }, { label: 'No thanks', value: 'no thanks' }]);
  }

  /* ---------- 60-sec dinner finder quiz (lead-capture pilot, fleet pattern 2026-10-21) ----------
     HONESTY (hard rule): Maya NEVER invents dish names, prices, availability, or
     reviews — the quiz promises the perfect table + a chef's-specials recommendation,
     never fabricated specifics. */
  var QUIZ_OCCASIONS = ['Date night', 'Family dinner', 'Business meal', 'Celebration', 'Just hungry'];
  var QUIZ_PARTIES = ['Just 2', '3\u20134', '5\u20138', '9+ (big group)'];
  var QUIZ_DIETARY = ['None', 'Vegetarian', 'Vegan', 'Gluten-free', 'Allergies'];

  function canonChoice(t, options) {
    var tl = t.toLowerCase();
    for (var i = 0; i < options.length; i++) {
      if (tl === options[i].toLowerCase()) return options[i];
    }
    return t.trim().slice(0, 60); /* free text accepted, length-capped */
  }

  function startQuiz() {
    S.mode = 'quiz'; S.step = 0; S.quiz = {};
    return say('<b>&#129518; The 60-second dinner finder!</b><br><br>' +
      'Tell me how you like to dine and I&rsquo;ll build your <b>dinner profile</b> &mdash; then I&rsquo;ll get you the perfect table, plus a recommendation from tonight&rsquo;s chef&rsquo;s specials. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s the occasion?</b>',
      QUIZ_OCCASIONS.map(function (o) { return { label: o }; }));
  }

  function quizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.quiz.occasion = canonChoice(t, QUIZ_OCCASIONS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.quiz.occasion) + '</b>. &#129518;<br><br><b>Which night</b> are you thinking? <i>(e.g. Friday)</i>');
    }
    if (S.step === 1) {
      S.quiz.date = canonChoice(t, []); S.step = 2;
      return say('<b>' + escapeHtml(S.quiz.date) + '</b> &mdash; noted. &#129518;<br><br><b>How many</b> are coming?',
        QUIZ_PARTIES.map(function (p) { return { label: p }; }));
    }
    if (S.step === 2) {
      S.quiz.party = canonChoice(t, QUIZ_PARTIES); S.step = 3;
      return say('<b>' + escapeHtml(S.quiz.party) + '</b> &mdash; perfect. &#129518;<br><br>Any <b>dietary needs</b> I should tell the kitchen about?',
        QUIZ_DIETARY.map(function (d) { return { label: d }; }));
    }
    if (S.step === 3) {
      S.quiz.dietary = canonChoice(t, QUIZ_DIETARY); S.step = 4;
      return say('Noted &mdash; <b>' + escapeHtml(S.quiz.dietary) + '</b>. &#129518;<br><br><b>What&rsquo;s your name</b> for the dinner profile?');
    }
    if (S.step === 4) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the dinner profile?');
      }
      S.quiz.name = t; S.step = 5;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your table confirmation to?');
    }
    if (S.step === 5) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.quiz.phone = t;
      return finishQuiz();
    }
  }

  function finishQuiz() {
    var q = S.quiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Dinner-finder quiz — qualified lead',
      details: 'Occasion ' + q.occasion + ' · Date ' + q.date + ' · Party ' + q.party + ' · Dietary ' + q.dietary,
      source: 'dinner quiz'
    });
    S.mode = 'idle'; S.step = 0; S.quiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129518;<br><br>Here&rsquo;s your dinner profile:' },
      {
        dash: [
          ['Occasion', q.occasion],
          ['Date', q.date],
          ['Party', q.party],
          ['Dietary', q.dietary]
        ]
      },
      {
        html: '<b>Maya</b> will get you the perfect table &mdash; plus a recommendation from tonight&rsquo;s chef&rsquo;s specials, sent straight to your phone. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes a reservation</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec private-dining & events quiz (fleet second-quiz port, 2026-10-26) ----------
     The dinner-finder quiz covers a table for tonight; this covers the other half
     of the niche — private dining and group events. HONESTY (hard rule): Maya NEVER
     invents private-room capacity, minimum spends, set-menu prices, or availability —
     the quiz promises an events-team callback + a private-dining quote ONLY. */
  var EVENT_TYPES = ['Birthday', 'Anniversary', 'Business dinner', 'Family celebration'];
  var EVENT_GUESTS = ['Under 10', '10\u201320', '20\u201340', '40+'];

  function startEventQuiz() {
    S.mode = 'eventquiz'; S.step = 0; S.eventquiz = {};
    return say('<b>&#127881; The 60-second private-dining quiz!</b><br><br>' +
      'Planning something special? Tell me about your event and I&rsquo;ll build your <b>event profile</b> &mdash; then our events team will call you back with a private-dining quote for your date. No spam, no guesswork.<br><br>' +
      '<b>First: what kind of event are you planning?</b>',
      EVENT_TYPES.map(function (o) { return { label: o }; }));
  }

  function eventQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.eventquiz.event = canonChoice(t, EVENT_TYPES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.eventquiz.event) + '</b>. &#127881;<br><br><b>How many guests are you expecting?</b>',
        EVENT_GUESTS.map(function (g) { return { label: g }; }));
    }
    if (S.step === 1) {
      S.eventquiz.guests = canonChoice(t, EVENT_GUESTS); S.step = 2;
      return say('<b>' + escapeHtml(S.eventquiz.guests) + '</b> guests &mdash; noted. &#127881;<br><br><b>What date are you looking at?</b> <i>(e.g. November 14)</i>');
    }
    if (S.step === 2) {
      S.eventquiz.dates = canonChoice(t, []); S.step = 3;
      return say('<b>' + escapeHtml(S.eventquiz.dates) + '</b> &mdash; noted. &#127881;<br><br><b>What&rsquo;s your name</b> for the event profile?');
    }
    if (S.step === 3) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the event profile?');
      }
      S.eventquiz.name = t; S.step = 4;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for our events team to reach you?');
    }
    if (S.step === 4) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.eventquiz.phone = t;
      return finishEventQuiz();
    }
  }

  function finishEventQuiz() {
    var q = S.eventquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Private-dining quiz \u2014 qualified lead',
      details: 'Event ' + q.event + ' \u00b7 Guests ' + q.guests + ' \u00b7 Date ' + q.dates,
      source: 'private-dining quiz'
    });
    S.mode = 'idle'; S.step = 0; S.eventquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#127881;<br><br>Here&rsquo;s your event profile:' },
      {
        dash: [
          ['Event', q.event],
          ['Guests', q.guests],
          ['Date', q.dates]
        ]
      },
      {
        html: 'Our <b>events team</b> will call you back with a private-dining quote for your event. ' +
          'That&rsquo;s the whole point &mdash; <b>every group inquiry becomes a booked celebration</b>, not a party lost to the place down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }


  /* ---------- 60-sec brunch quiz (fleet fifth-quiz port, 2026-11-11, hotel loyalty /
     real-estate investment pattern) ----------
     The dinner finder covers a table tonight, the event quiz covers group
     celebrations, the prep quiz covers the visit itself, the takeout quiz covers
     takeout and delivery; this covers the other half of the niche — Sunday brunch.
     HONESTY (hard rule): Maya NEVER invents prices, wait times, dish names,
     availability, or slots held — the quiz promises a personalized brunch plan
     built around the visitor's crew and style, and the team confirms the table
     on the call.
     ROUTER AUDIT 2026-11-11: the chip value 'brunch quiz' contains 'quiz', so
     the dinner-finder trigger's word-start 'quiz' match would hijack it (real-estate
     'buy'/'buyer' bug class, 2026-10-20) — hence the brunch trigger sits FIRST,
     before the takeout-quiz trigger. 'brunch' appears only in the hours HTML
     ("brunch 10–2"), NOT as any router keyword, so no earlier branch matches
     'brunch quiz'. Bare 'brunch' alone must NOT start it — it falls through to
     the graceful fallback. */
  var BRUNCH_CREWS = ['Solo', 'With friends', 'Family', 'Date'];
  var BRUNCH_STYLES = ['Hearty & classic', 'Light & fresh', 'Sweet tooth', 'Spicy & bold'];

  function startBrunchQuiz() {
    S.mode = 'brunchquiz'; S.step = 0; S.brunchquiz = {};
    return say('<b>&#129367; The 60-second brunch quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>brunch profile</b> &mdash; then we&rsquo;ll put together a <b>personalized brunch plan</b> built around your crew and style, and the team confirms the table on the call. No spam, no guesswork.<br><br>' +
      '<b>First: who&rsquo;s coming for brunch?</b>',
      BRUNCH_CREWS.map(function (c) { return { label: c }; }));
  }

  function brunchQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.brunchquiz.crew = canonChoice(t, BRUNCH_CREWS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.brunchquiz.crew) + '</b>. &#129367;<br><br><b>What kind of brunch</b> are you in the mood for?',
        BRUNCH_STYLES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.brunchquiz.style = canonChoice(t, BRUNCH_STYLES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.brunchquiz.style) + '</b> it is. &#129367;<br><br><b>What&rsquo;s your name</b> for the brunch profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the brunch profile?');
      }
      S.brunchquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your table?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.brunchquiz.phone = t;
      return finishBrunchQuiz();
    }
  }

  function finishBrunchQuiz() {
    var q = S.brunchquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Brunch quiz \u2014 qualified lead',
      details: 'Crew ' + q.crew + ' \u00b7 Style ' + q.style,
      source: 'brunch quiz'
    });
    S.mode = 'idle'; S.step = 0; S.brunchquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129367;<br><br>Here&rsquo;s your brunch profile:' },
      {
        dash: [
          ['Crew', q.crew],
          ['Style', q.style]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized brunch plan</b> built around your crew and style and send it to your number &mdash; and the team confirms the table on the call, so your brunch is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your crew, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every brunch becomes a booked table</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }


  /* ---------- 60-sec dessert quiz (fleet sixth-quiz port, 2026-11-16, hotel weekend /
     real-estate downsizing pattern) ----------
     The dinner finder covers a table tonight, the event quiz covers group
     celebrations, the prep quiz covers the visit itself, the takeout quiz covers
     takeout and delivery, the brunch quiz covers Sunday brunch; this covers the
     other half of the niche — dessert, the sweet ending every meal deserves.
     HONESTY (hard rule): Maya NEVER invents prices, dish names, or promises
     about what is on offer — the quiz promises a personalized dessert plan
     built around the visitor's sweet tooth and occasion, and the team confirms
     the details on the call.
     ROUTER AUDIT 2026-11-16: the chip value 'dessert quiz' contains 'quiz', so
     the dinner-finder trigger's word-start 'quiz' match would hijack it (real-estate
     'buy'/'buyer' bug class, 2026-10-20) — hence the dessert trigger sits FIRST,
     before the brunch-quiz trigger. 'dessert' appears in no earlier router branch,
     so no earlier branch matches 'dessert quiz'.
     Bare 'dessert' alone must NOT start it — it falls through to the graceful
     fallback. */
  var DESSERT_SWEETS = ['Chocolate lover', 'Fruity & fresh', 'Something light', 'Surprise me'];
  var DESSERT_WHENS = ['After dinner tonight', 'Weekend treat', 'Celebration', 'Just because'];

  function startDessertQuiz() {
    S.mode = 'dessertquiz'; S.step = 0; S.dessertquiz = {};
    return say('<b>&#127856; The 60-second dessert quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>dessert profile</b> &mdash; then we&rsquo;ll put together a <b>personalized dessert plan</b> built around your sweet tooth and occasion, and the team confirms the details on the call. No spam, no guesswork.<br><br>' +
      '<b>First: what kind of dessert</b> are you in the mood for?',
      DESSERT_SWEETS.map(function (c) { return { label: c }; }));
  }

  function dessertQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.dessertquiz.sweet = canonChoice(t, DESSERT_SWEETS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.dessertquiz.sweet) + '</b>. &#127856;<br><br><b>When&rsquo;s the treat for?</b>',
        DESSERT_WHENS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.dessertquiz.when = canonChoice(t, DESSERT_WHENS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.dessertquiz.when) + '</b> it is. &#127856;<br><br><b>What&rsquo;s your name</b> for the dessert profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the dessert profile?');
      }
      S.dessertquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your dessert plan?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.dessertquiz.phone = t;
      return finishDessertQuiz();
    }
  }

  function finishDessertQuiz() {
    var q = S.dessertquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Dessert quiz \u2014 qualified lead',
      details: 'Sweet ' + q.sweet + ' \u00b7 When ' + q.when,
      source: 'dessert quiz'
    });
    S.mode = 'idle'; S.step = 0; S.dessertquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#127856;<br><br>Here&rsquo;s your dessert profile:' },
      {
        dash: [
          ['Sweet', q.sweet],
          ['When', q.when]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized dessert plan</b> built around your sweet tooth and occasion and send it to your number &mdash; and the team confirms the details on the call, so your sweet ending is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your answers, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every sweet ending becomes a booked table</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec lunch quiz (fleet seventh-quiz port, 2026-11-21, hotel weekend /
     real-estate downsizing pattern) ----------
     The dinner finder covers a table tonight, the event quiz covers group
     celebrations, the prep quiz covers the visit itself, the takeout quiz covers
     takeout and delivery, the brunch quiz covers Sunday brunch, the dessert quiz
     covers the sweet ending; this covers the other half of the niche — lunch,
     the midday meal every regular plans around.
     HONESTY (hard rule): Maya NEVER invents prices, dish names, wait times, or
     promises about availability or slots held — the quiz promises a personalized
     lunch plan built around the visitor's style and timing, and the team confirms
     the table on the call.
     ROUTER AUDIT 2026-11-21: the chip value 'lunch quiz' contains 'quiz', so
     the dinner-finder trigger's word-start 'quiz' match would hijack it (real-estate
     'buy'/'buyer' bug class, 2026-10-20) — hence the lunch trigger sits FIRST,
     before the dessert-quiz trigger. 'lunch' appears in no earlier router branch,
     so no earlier branch matches 'lunch quiz'.
     Bare 'lunch' alone must NOT start it — it falls through to the graceful
     fallback. */
  var LUNCH_STYLES = ['Quick & easy', 'Leisurely & relaxed', 'Working lunch', 'Family lunch'];
  var LUNCH_WHENS = ['Today', 'This week', 'This weekend', 'Just planning ahead'];

  function startLunchQuiz() {
    S.mode = 'lunchquiz'; S.step = 0; S.lunchquiz = {};
    return say('<b>&#129386; The 60-second lunch quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>lunch profile</b> &mdash; then we&rsquo;ll put together a <b>personalized lunch plan</b> built around your style and timing, and the team confirms the table on the call. No spam, no guesswork.<br><br>' +
      '<b>First: what kind of lunch</b> are you after?',
      LUNCH_STYLES.map(function (c) { return { label: c }; }));
  }

  function lunchQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.lunchquiz.style = canonChoice(t, LUNCH_STYLES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.lunchquiz.style) + '</b>. &#129386;<br><br><b>When&rsquo;s lunch for?</b>',
        LUNCH_WHENS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.lunchquiz.when = canonChoice(t, LUNCH_WHENS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.lunchquiz.when) + '</b> it is. &#129386;<br><br><b>What&rsquo;s your name</b> for the lunch profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the lunch profile?');
      }
      S.lunchquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your lunch plan?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.lunchquiz.phone = t;
      return finishLunchQuiz();
    }
  }

  function finishLunchQuiz() {
    var q = S.lunchquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Lunch quiz \u2014 qualified lead',
      details: 'Style ' + q.style + ' \u00b7 When ' + q.when,
      source: 'lunch quiz'
    });
    S.mode = 'idle'; S.step = 0; S.lunchquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129386;<br><br>Here&rsquo;s your lunch profile:' },
      {
        dash: [
          ['Style', q.style],
          ['When', q.when]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized lunch plan</b> built around your style and timing and send it to your number &mdash; and the team confirms the table on the call, so your lunch is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your answers, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every lunch becomes a booked table</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec happy-hour quiz (fleet eighth-quiz port, 2026-12-04, hotel pet-friendly /
     real-estate foreclosure pattern) ----------
     The dinner finder covers a table tonight, the event quiz covers group
     celebrations, the prep quiz covers the visit itself, the takeout quiz covers
     takeout and delivery, the brunch quiz covers Sunday brunch, the dessert quiz
     covers the sweet ending, the lunch quiz covers the midday meal; this covers
     the other half of the niche — happy hour, the after-work unwind every
     regular plans around.
     HONESTY (hard rule): Maya NEVER invents prices, drink names, discounts, or
     promises about availability or slots held — the quiz promises a personalized
     happy-hour plan built around the visitor's vibe and timing, and the team confirms
     the details on the call.
     ROUTER AUDIT 2026-12-04: the chip value 'happy hour quiz' contains 'quiz', so
     the dinner-finder trigger's word-start 'quiz' match would hijack it (real-estate
     'buy'/'buyer' bug class, 2026-10-20) — hence the happy-hour trigger sits FIRST,
     before the lunch-quiz trigger. 'happy' matches no earlier router branch;
     'hour' appears only in the later hours-info branch, so bare 'happy hour' reaches
     the hours answer, not the quiz. Bare 'happy hour' alone must NOT start it — it
     falls through to the hours answer. Bare 'quiz' still starts the dinner finder. */
  var HAPPYHOUR_VIBES = ['Craft cocktails', 'Wine & cheese', 'Small plates & snacks', 'Just the deals'];
  var HAPPYHOUR_WHENS = ['Weekday after work', 'Friday evening', 'Weekend afternoon', 'Just exploring'];

  function startHappyHourQuiz() {
    S.mode = 'happyhourquiz'; S.step = 0; S.happyhourquiz = {};
    return say('<b>&#127865; The 60-second happy-hour quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>happy-hour profile</b> &mdash; then we&rsquo;ll put together a <b>personalized happy-hour plan</b> built around your vibe and timing, and the team confirms the details on the call. No spam, no guesswork.<br><br>' +
      '<b>First: what kind of happy hour</b> are you after?',
      HAPPYHOUR_VIBES.map(function (c) { return { label: c }; }));
  }

  function happyHourQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.happyhourquiz.vibe = canonChoice(t, HAPPYHOUR_VIBES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.happyhourquiz.vibe) + '</b>. &#127865;<br><br><b>When&rsquo;s happy hour for?</b>',
        HAPPYHOUR_WHENS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.happyhourquiz.when = canonChoice(t, HAPPYHOUR_WHENS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.happyhourquiz.when) + '</b> it is. &#127865;<br><br><b>What&rsquo;s your name</b> for the happy-hour profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the happy-hour profile?');
      }
      S.happyhourquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your happy-hour plan?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.happyhourquiz.phone = t;
      return finishHappyHourQuiz();
    }
  }

  function finishHappyHourQuiz() {
    var q = S.happyhourquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Happy-hour quiz — qualified lead',
      details: 'Vibe ' + q.vibe + ' · When ' + q.when,
      source: 'happy hour quiz'
    });
    S.mode = 'idle'; S.step = 0; S.happyhourquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#127865;<br><br>Here&rsquo;s your happy-hour profile:' },
      {
        dash: [
          ['Vibe', q.vibe],
          ['When', q.when]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized happy-hour plan</b> built around your vibe and timing and send it to your number &mdash; and the team confirms the details on the call, so your happy hour is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your answers, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every happy hour becomes a booked table</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }


  /* ---------- 60-sec flavor quiz (fleet thirteenth-quiz port, 2026-12-29) ----------
     The dinner finder covers a table tonight, the event quiz covers in-house
     group celebrations, the prep quiz covers the visit itself, the takeout quiz
     covers takeout and delivery, the brunch quiz covers Sunday brunch, the
     dessert quiz covers the sweet ending, the lunch quiz covers the midday meal,
     the happy-hour quiz covers the after-work unwind, the kids quiz covers family
     dining, the catering quiz covers feeding a crowd beyond our four walls, the
     patio quiz covers the outdoor table, the spice quiz covers heat tolerance;
     this covers flavor direction — the taste profile a guest leans toward first,
     the preference a kitchen plans around before the first bite, and it invents
     no service: it only records a preference the team confirms on the call.
     HONESTY (hard rule): Maya NEVER invents prices, dish or drink names,
     discounts, or promises about availability or slots held — the quiz promises
     a personalized flavor plan built around the visitor's taste preference and
     timing, and the team confirms the details on the call.
     ROUTER AUDIT 2026-12-29: candidates audited first were 'flavor quiz',
     'ambience quiz'/'ambiance quiz', 'sharing quiz', 'texture quiz' — 'flavor
     quiz' is cleanest: pre-port 'flavor' appeared ZERO times in widget.js and
     once in index.html, only as the hero headline 'Real flavor.' (brand-fit,
     not a router keyword, not a Q1/Q2 chip of any existing quiz, not a booking
     reason); all 8 new chip labels grep-clean (zero hits in widget.js and
     index.html, exact-string and Q1 component words smoky/savory/bright/tangy/
     rich/mellow/herby/earthy/midweek all zero); no earlier router branch
     matches 'flavor quiz' (booking needs 'book'/'reserv'/'table for'/'seat',
     after-hours and review keywords likewise absent — none is a word-start in
     'flavor quiz'). Rejections: 'ambience'/'ambiance' (zero hits both
     spellings, but spelling-split trigger and blurs into patio vibes and the
     prep quiz 'Best table' priority; Q1 chips would imply room features the
     page never claims), 'sharing' (zero hits, but 'share' appears in the
     review-routing copy and a sharing quiz implies shared-plate service the
     page never claims, blurring into happy-hour 'Small plates & snacks' and
     catering), 'texture' (zero hits, but a weak, clinical lead topic whose Q1
     chips blur into menu description words like the index 'Crispy cod').
     Prior rejections stand (see spice audit): tasting, seasonal, pairing,
     wine, cocktail, gift-card, anniversary, birthday, date-night, vegan,
     wedding, holiday, corporate, rooftop, breakfast, chef, counter, booth,
     window, bar-seating, starter, appetizer, salsa, walk-in, waitlist,
     loyalty, pet, parking, romantic, allergy, gluten. The chip value 'flavor
     quiz' contains 'quiz', so the dinner-finder trigger's word-start 'quiz'
     match would hijack it (real-estate 'buy'/'buyer' bug class, 2026-10-20) —
     hence the flavor trigger sits FIRST, before the spice trigger. Bare
     'flavor' alone must NOT start it — it falls through to the graceful
     fallback. */
  var FLAVOR_STYLES = ['Smoky & savory', 'Bright & tangy', 'Rich & mellow', 'Herby & earthy'];
  var FLAVOR_WHENS = ['This coming Friday', 'A slow Sunday', 'Midweek pick-me-up', 'Next get-together'];

  function startFlavorQuiz() {
    S.mode = 'flavorquiz'; S.step = 0; S.flavorquiz = {};
    return say('<b>&#127869;&#65039; The 60-second flavor quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>flavor profile</b> &mdash; then we&rsquo;ll put together a <b>personalized flavor plan</b> built around your taste preference and timing, and the team confirms the details on the call. No spam, no guesswork.<br><br>' +
      '<b>First: which flavor direction pulls you in?</b>',
      FLAVOR_STYLES.map(function (c) { return { label: c }; }));
  }

  function flavorQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.flavorquiz.style = canonChoice(t, FLAVOR_STYLES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.flavorquiz.style) + '</b>. &#127869;&#65039;<br><br><b>When would you most enjoy it?</b>',
        FLAVOR_WHENS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.flavorquiz.when = canonChoice(t, FLAVOR_WHENS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.flavorquiz.when) + '</b> it is. &#127869;&#65039;<br><br><b>What&rsquo;s your name</b> for the flavor profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the flavor profile?');
      }
      S.flavorquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your flavor plan?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.flavorquiz.phone = t;
      return finishFlavorQuiz();
    }
  }

  function finishFlavorQuiz() {
    var q = S.flavorquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Flavor quiz — qualified lead',
      details: 'Flavor ' + q.style + ' · When ' + q.when,
      source: 'flavor quiz'
    });
    S.mode = 'idle'; S.step = 0; S.flavorquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#127869;&#65039;<br><br>Here&rsquo;s your flavor profile:' },
      {
        dash: [
          ['Flavor', q.style],
          ['When', q.when]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized flavor plan</b> built around your taste preference and timing and send it to your number &mdash; and the team confirms the details on the call, so your visit is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your answers, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every flavor preference becomes a booked table</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec spice quiz (fleet twelfth-quiz port, 2026-12-24) ----------
     The dinner finder covers a table tonight, the event quiz covers in-house
     group celebrations, the prep quiz covers the visit itself, the takeout quiz
     covers takeout and delivery, the brunch quiz covers Sunday brunch, the
     dessert quiz covers the sweet ending, the lunch quiz covers the midday meal,
     the happy-hour quiz covers the after-work unwind, the kids quiz covers family
     dining, the catering quiz covers feeding a crowd beyond our four walls, the
     patio quiz covers the outdoor table; this covers heat tolerance — how much
     spice a guest actually wants, the preference a Mexican kitchen plans around
     before the first bite, and it invents no service: it only records a
     preference the team confirms on the call.
     HONESTY (hard rule): Maya NEVER invents prices, dish or drink names,
     discounts, or promises about availability or slots held — the quiz promises
     a personalized spice plan built around the visitor's heat preference and
     timing, and the team confirms the details on the call.
     ROUTER AUDIT 2026-12-24: candidates re-audited were 'spice quiz',
     'tasting quiz', 'seasonal quiz', 'pairing quiz', 'gift-card quiz',
     'anniversary quiz', 'wedding quiz', 'rooftop quiz', 'corporate quiz',
     'holiday quiz', 'wine quiz', 'breakfast quiz', 'date-night quiz',
     'birthday quiz', 'vegan quiz', 'cocktail quiz', plus fresh 'chef quiz',
     'counter quiz', 'bar-seating quiz', 'starter quiz', 'appetizer quiz',
     'salsa quiz', 'booth quiz', 'window quiz', 'walk-in quiz', 'waitlist quiz',
     'loyalty quiz', 'pet quiz', 'parking quiz', 'romantic quiz',
     'allergy quiz', 'gluten quiz' — 'spice quiz' is cleanest: pre-port 'spice'
     and 'heat' appeared ZERO times in widget.js and index.html (grep-verified;
     'spicy' appears once, only as the brunch style chip 'Spicy & bold', which
     is a brunch style, not a heat-tolerance profile, and none of this quiz's
     Q1/Q2 chips repeats any existing quiz chip); no earlier router branch
     matches 'spice quiz' (booking needs 'book'/'reserv'/'table for'/'seat',
     after-hours and review keywords likewise absent — none is a word-start in
     'spice quiz'); it is not a Q1/Q2 chip of any existing quiz and not a
     booking reason. Prior rejections stand: 'tasting'/'seasonal' imply a
     tasting menu / seasonal specials the page never claims, 'pairing'/'wine'/
     'cocktail' blur into the happy-hour quiz ('Wine & cheese' / 'Craft
     cocktails' chips), 'gift-card' implies a gift-card product and invites
     invented denominations, 'anniversary' IS the event Q1 chip, 'birthday' IS
     the event Q1 chip, 'date-night' IS the dinner-finder Q1 chip 'Date night',
     'vegan' IS the dinner-finder dietary chip (plus the vegan info branch),
     'wedding'/'holiday' blur into the event quiz, 'corporate' into 'Business
     dinner'/'Business meal' chips, 'rooftop' invents a feature the page never
     claims, 'breakfast' fails brand-fit (opens 11 AM, brunch covers mornings).
     Fresh rejections: 'chef' blurs into the dinner finder's chef's-specials
     recommendation, 'counter'/'booth'/'window'/'bar-seating' invent seating
     the page never claims ('bar-seating' would also hit booking via 'seat'),
     'starter'/'appetizer' imply a course category the menu never claims and
     blur into happy-hour 'Small plates & snacks', 'salsa' invites invented
     dish names, 'walk-in' blurs into booking, 'waitlist'/'loyalty' invent a
     system/programme never claimed, 'pet' invents a pet policy, 'parking'
     blurs into the location branch and the prep visit plan, 'romantic' blurs
     into 'Date night', 'allergy'/'gluten' blur into the dinner-finder dietary
     chips 'Allergies'/'Gluten-free' (plus the gluten info branch). The chip
     value 'spice quiz' contains 'quiz', so the dinner-finder trigger's
     word-start 'quiz' match would hijack it (real-estate 'buy'/'buyer' bug
     class, 2026-10-20) — hence the spice trigger sits FIRST, before the patio
     trigger. Bare 'spice' alone must NOT start it — it falls through to the
     graceful fallback. */
  var SPICE_LEVELS = ['Mild & gentle', 'Medium warmth', 'Properly hot', 'Bring the heat'];
  var SPICE_WHENS = ['This evening', 'Saturday night', 'Sometime next week', 'No date yet'];

  function startSpiceQuiz() {
    S.mode = 'spicequiz'; S.step = 0; S.spicequiz = {};
    return say('<b>&#127798;&#65039; The 60-second spice quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>spice profile</b> &mdash; then we&rsquo;ll put together a <b>personalized spice plan</b> built around your heat preference and timing, and the team confirms the details on the call. No spam, no guesswork.<br><br>' +
      '<b>First: how much heat do you actually enjoy?</b>',
      SPICE_LEVELS.map(function (c) { return { label: c }; }));
  }

  function spiceQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.spicequiz.level = canonChoice(t, SPICE_LEVELS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.spicequiz.level) + '</b>. &#127798;&#65039;<br><br><b>When are you thinking of coming by?</b>',
        SPICE_WHENS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.spicequiz.when = canonChoice(t, SPICE_WHENS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.spicequiz.when) + '</b> it is. &#127798;&#65039;<br><br><b>What&rsquo;s your name</b> for the spice profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the spice profile?');
      }
      S.spicequiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your spice plan?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.spicequiz.phone = t;
      return finishSpiceQuiz();
    }
  }

  function finishSpiceQuiz() {
    var q = S.spicequiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Spice quiz — qualified lead',
      details: 'Spice ' + q.level + ' · When ' + q.when,
      source: 'spice quiz'
    });
    S.mode = 'idle'; S.step = 0; S.spicequiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#127798;&#65039;<br><br>Here&rsquo;s your spice profile:' },
      {
        dash: [
          ['Spice', q.level],
          ['When', q.when]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized spice plan</b> built around your heat preference and timing and send it to your number &mdash; and the team confirms the details on the call, so your visit is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your answers, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every spice preference becomes a booked table</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec patio quiz (fleet eleventh-quiz port, 2026-12-19) ----------
     The dinner finder covers a table tonight, the event quiz covers in-house
     group celebrations, the prep quiz covers the visit itself, the takeout quiz
     covers takeout and delivery, the brunch quiz covers Sunday brunch, the
     dessert quiz covers the sweet ending, the lunch quiz covers the midday meal,
     the happy-hour quiz covers the after-work unwind, the kids quiz covers family
     dining, the catering quiz covers feeding a crowd beyond our four walls; this
     covers the outdoor table — the patio preference guests plan around, and the
     page already claims patio seating.
     HONESTY (hard rule): Maya NEVER invents prices, dish or drink names, weather
     promises, or promises about availability or slots held — the quiz promises a
     personalized patio plan built around the visitor's patio preference and
     timing, and the team confirms the details on the call.
     ROUTER AUDIT 2026-12-19: candidates were 'patio quiz', 'tasting quiz',
     'seasonal quiz', 'pairing quiz', 'gift-card quiz', 'anniversary quiz',
     'wedding quiz', 'rooftop quiz', 'corporate quiz', 'holiday quiz' — 'patio
     quiz' is cleanest now that catering took the tenth slot: pre-port 'patio'
     appeared only in router-audit comments in widget.js and the index.html
     "Patio seating" line (grep-verified); no earlier router branch matches
     'patio quiz' (booking needs 'book'/'reserv'/'table for'/'seat' — none is a
     word-start in 'patio quiz'; note 'patio seating' DOES reach booking via
     'seat', which is correct behaviour, not a hijack); it is not a Q1 chip of
     any existing quiz and not a booking reason. 'tasting quiz'/'seasonal quiz'
     imply a tasting menu / seasonal specials the page never claims, 'pairing
     quiz' blurs into the happy-hour quiz, 'gift-card quiz' implies a gift-card
     product and invites invented denominations, 'anniversary quiz' IS the event
     Q1 chip 'Anniversary', 'wedding'/'holiday' blur into the event quiz,
     'corporate' into 'Business dinner'/'Business meal' chips, 'rooftop'
     invents a feature the page never claims. The chip value 'patio quiz'
     contains 'quiz', so the dinner-finder trigger's word-start 'quiz' match
     would hijack it (real-estate 'buy'/'buyer' bug class, 2026-10-20) — hence
     the patio trigger sits FIRST, before the catering trigger. Bare 'patio'
     alone must NOT start it — it falls through to the graceful fallback. */
  var PATIO_VIBES = ['Sunny spot', 'Shaded table', 'Breezy corner', 'Quiet corner'];
  var PATIO_WHENS = ['Tonight', 'This weekend', 'Next week', 'Just planning ahead'];

  function startPatioQuiz() {
    S.mode = 'patioquiz'; S.step = 0; S.patioquiz = {};
    return say('<b>&#9728;&#65039; The 60-second patio quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>patio profile</b> &mdash; then we&rsquo;ll put together a <b>personalized patio plan</b> built around your patio preference and timing, and the team confirms the details on the call. No spam, no guesswork.<br><br>' +
      '<b>First: what kind of patio spot sounds best?</b>',
      PATIO_VIBES.map(function (c) { return { label: c }; }));
  }

  function patioQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.patioquiz.vibe = canonChoice(t, PATIO_VIBES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.patioquiz.vibe) + '</b>. &#9728;&#65039;<br><br><b>When are you thinking of coming by?</b>',
        PATIO_WHENS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.patioquiz.when = canonChoice(t, PATIO_WHENS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.patioquiz.when) + '</b> it is. &#9728;&#65039;<br><br><b>What&rsquo;s your name</b> for the patio profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the patio profile?');
      }
      S.patioquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your patio plan?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.patioquiz.phone = t;
      return finishPatioQuiz();
    }
  }

  function finishPatioQuiz() {
    var q = S.patioquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Patio quiz — qualified lead',
      details: 'Patio ' + q.vibe + ' · When ' + q.when,
      source: 'patio quiz'
    });
    S.mode = 'idle'; S.step = 0; S.patioquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#9728;&#65039;<br><br>Here&rsquo;s your patio profile:' },
      {
        dash: [
          ['Patio', q.vibe],
          ['When', q.when]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized patio plan</b> built around your patio preference and timing and send it to your number &mdash; and the team confirms the details on the call, so your outdoor table is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your answers, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every patio preference becomes a booked table</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec catering quiz (fleet tenth-quiz port, 2026-12-14) ----------
     The dinner finder covers a table tonight, the event quiz covers in-house
     group celebrations, the prep quiz covers the visit itself, the takeout quiz
     covers takeout and delivery, the brunch quiz covers Sunday brunch, the
     dessert quiz covers the sweet ending, the lunch quiz covers the midday meal,
     the happy-hour quiz covers the after-work unwind, the kids quiz covers family
     dining; this covers the other half of the niche — feeding a crowd beyond our
     four walls, the catering order planners arrange ahead.
     HONESTY (hard rule): Maya NEVER invents prices, dish or drink names, discounts,
     minimums, delivery promises, or promises about availability or slots held —
     the quiz promises a personalized catering plan built around the gathering and
     headcount, and the team confirms the details on the call.
     ROUTER AUDIT 2026-12-14: candidates were 'catering quiz', 'patio quiz',
     'gift-card quiz', 'anniversary quiz', 'date-night quiz', 'wedding quiz',
     'rooftop quiz', 'corporate quiz', 'holiday quiz' — 'catering quiz' is cleanest:
     'catering'/'cater' appear NOWHERE in widget.js/index.html (grep-verified, zero
     hits); no earlier router branch matches it (booking/after-hours/review share
     nothing with it — 'rate' needs a word-start, and 'catering' has none); it is
     not a Q1 chip of any existing quiz and not a booking reason; highest lead
     intent of the set (a crowd order, distinct from the in-house event quiz).
     'patio quiz' is router-clean ('patio' only in the index.html "Patio seating"
     line) but lower intent — a seating preference overlaps the booking flow.
     'gift-card quiz' is grep-clean but implies a gift-card product and invites
     invented denominations/prices. 'anniversary quiz' IS the event Q1 chip
     'Anniversary'; 'date-night quiz' IS the dinner-finder Q1 chip 'Date night'
     (already rejected 2026-12-09); 'wedding quiz'/'holiday quiz' blur into the
     private-dining event quiz; 'corporate quiz' blurs into the 'Business dinner'/
     'Business meal' chips; 'rooftop quiz' invents a feature the page never claims
     (the page claims patio seating, not a rooftop). The chip value
     'catering quiz' contains 'quiz', so the dinner-finder trigger's word-start
     'quiz' match would hijack it (real-estate 'buy'/'buyer' bug class,
     2026-10-20) — hence the catering trigger sits FIRST, before the kids trigger.
     Bare 'catering' alone must NOT start it — it falls through to the graceful
     fallback. */
  var CATERING_GATHERINGS = ['Office gathering', 'Family gathering', 'Party at home', 'Community event'];
  var CATERING_HEADCOUNTS = ['Under 20 people', '20–50 people', '50–100 people', '100+ people'];

  function startCateringQuiz() {
    S.mode = 'cateringquiz'; S.step = 0; S.cateringquiz = {};
    return say('<b>&#129368; The 60-second catering quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>catering profile</b> &mdash; then we&rsquo;ll put together a <b>personalized catering plan</b> built around your gathering and headcount, and the team confirms the details on the call. No spam, no guesswork.<br><br>' +
      '<b>First: what kind of gathering is it?</b>',
      CATERING_GATHERINGS.map(function (c) { return { label: c }; }));
  }

  function cateringQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.cateringquiz.gathering = canonChoice(t, CATERING_GATHERINGS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.cateringquiz.gathering) + '</b>. &#129368;<br><br><b>How many people are you feeding?</b>',
        CATERING_HEADCOUNTS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.cateringquiz.headcount = canonChoice(t, CATERING_HEADCOUNTS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.cateringquiz.headcount) + '</b> it is. &#129368;<br><br><b>What&rsquo;s your name</b> for the catering profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the catering profile?');
      }
      S.cateringquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your catering plan?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.cateringquiz.phone = t;
      return finishCateringQuiz();
    }
  }

  function finishCateringQuiz() {
    var q = S.cateringquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Catering quiz — qualified lead',
      details: 'Gathering ' + q.gathering + ' · Headcount ' + q.headcount,
      source: 'catering quiz'
    });
    S.mode = 'idle'; S.step = 0; S.cateringquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129368;<br><br>Here&rsquo;s your catering profile:' },
      {
        dash: [
          ['Gathering', q.gathering],
          ['Headcount', q.headcount]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized catering plan</b> built around your gathering and headcount and send it to your number &mdash; and the team confirms the details on the call, so your crowd is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your answers, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every gathering becomes a booked catering order</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec kids quiz (fleet ninth-quiz port, 2026-12-09, hotel honeymoon /
     real-estate commercial pattern) ----------
     The dinner finder covers a table tonight, the event quiz covers group
     celebrations, the prep quiz covers the visit itself, the takeout quiz covers
     takeout and delivery, the brunch quiz covers Sunday brunch, the dessert quiz
     covers the sweet ending, the lunch quiz covers the midday meal, the happy-hour
     quiz covers the after-work unwind; this covers the other half of the niche —
     family dining with kids, the table decision parents plan around.
     HONESTY (hard rule): Maya NEVER invents prices, dish names, kids-menu items,
     or promises about availability or slots held — the quiz promises a personalized
     kids plan built around the kids' ages and timing, and the team confirms
     the details on the call.
     ROUTER AUDIT 2026-12-09: candidates were 'kids quiz', 'wine quiz', 'breakfast
     quiz', 'date-night quiz', 'birthday quiz', 'vegan quiz', 'cocktail quiz' —
     'kids quiz' is cleanest: 'kids' appears NOWHERE else in widget.js/index.html
     (grep-verified, zero hits); no earlier router branch matches it; it is not a
     Q1 chip of any existing quiz and not a booking reason. 'wine quiz' blurs into
     the happy-hour Q1 chip 'Wine & cheese'; 'cocktail quiz' blurs into the
     happy-hour Q1 chip 'Craft cocktails'; 'date-night quiz' IS the dinner-finder
     Q1 chip 'Date night'; 'birthday quiz' IS the event Q1 chip 'Birthday';
     'vegan quiz' blurs into the dinner-finder dietary chip 'Vegan' (plus the vegan
     info branch); 'breakfast quiz' is router-clean but brand-fit fails — Casa Verde
     opens 11 AM with no breakfast service, and brunch already covers the morning
     meal. The chip value 'kids quiz' contains 'quiz', so the dinner-finder
     trigger's word-start 'quiz' match would hijack it (real-estate 'buy'/'buyer'
     bug class, 2026-10-20) — hence the kids trigger sits FIRST, before the
     happy-hour trigger. Bare 'kids' alone must NOT start it — it falls through
     to the graceful fallback. */
  var KIDS_AGES = ['Toddlers (under 5)', 'Little kids (5–8)', 'Tweens (9–12)', 'Teens (13+)'];
  var KIDS_WHENS = ['Tonight', 'This weekend', 'Next week', 'Just planning ahead'];

  function startKidsQuiz() {
    S.mode = 'kidsquiz'; S.step = 0; S.kidsquiz = {};
    return say('<b>&#129490; The 60-second kids quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>kids profile</b> &mdash; then we&rsquo;ll put together a <b>personalized kids plan</b> built around your kids&rsquo; ages and timing, and the team confirms the details on the call. No spam, no guesswork.<br><br>' +
      '<b>First: how old are your kids?</b>',
      KIDS_AGES.map(function (c) { return { label: c }; }));
  }

  function kidsQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.kidsquiz.kids = canonChoice(t, KIDS_AGES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.kidsquiz.kids) + '</b>. &#129490;<br><br><b>When are you thinking of coming?</b>',
        KIDS_WHENS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.kidsquiz.when = canonChoice(t, KIDS_WHENS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.kidsquiz.when) + '</b> it is. &#129490;<br><br><b>What&rsquo;s your name</b> for the kids profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the kids profile?');
      }
      S.kidsquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the team to confirm your kids plan?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.kidsquiz.phone = t;
      return finishKidsQuiz();
    }
  }

  function finishKidsQuiz() {
    var q = S.kidsquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Kids quiz — qualified lead',
      details: 'Kids ' + q.kids + ' · When ' + q.when,
      source: 'kids quiz'
    });
    S.mode = 'idle'; S.step = 0; S.kidsquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129490;<br><br>Here&rsquo;s your kids profile:' },
      {
        dash: [
          ['Kids', q.kids],
          ['When', q.when]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized kids plan</b> built around your kids and timing and send it to your number &mdash; and the team confirms the details on the call, so your family meal is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your answers, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every family meal becomes a booked table</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec takeout quiz (fleet fourth-quiz port, 2026-11-06, hotel spa /
     real-estate relocation pattern) ----------
     The dinner finder covers a table tonight, the event quiz covers group
     celebrations, the prep quiz covers the visit itself; this covers the other
     half of the niche — takeout and delivery. HONESTY (hard rule): Maya NEVER
     invents prices, wait times, dish names beyond the menu's generic categories,
     or availability — the quiz promises a personalized takeout plan built around
     the visitor's craving, and the kitchen confirms the ready time on the call.
     ROUTER AUDIT 2026-11-06: the chip value 'takeout quiz' contains 'quiz', so
     the dinner-finder trigger's word-start 'quiz' match would hijack it (real-estate
     'buy'/'buyer' bug class, 2026-10-20) — hence the takeout trigger sits FIRST,
     before the prep-quiz trigger. Bare 'takeout' alone must NOT start it — it
     falls through to the existing takeout/delivery info answer. */
  var TAKEOUT_ORDERS = ['Pickup', 'Delivery', 'Curbside'];
  var TAKEOUT_CRAVINGS = ['Tacos', 'Burritos', 'Enchiladas', 'Something light'];
  var TAKEOUT_WHENS = ['Today', 'Tonight', 'This weekend'];

  function startTakeoutQuiz() {
    S.mode = 'takeoutquiz'; S.step = 0; S.takeoutquiz = {};
    return say('<b>&#129361; The 60-second takeout quiz!</b><br><br>' +
      'Three quick questions and I&rsquo;ll build your <b>takeout profile</b> &mdash; then we&rsquo;ll put together a <b>personalized takeout plan</b> built around what you&rsquo;re craving, and the kitchen confirms the ready time on the call. No spam, no guesswork.<br><br>' +
      '<b>First: how would you like your order?</b>',
      TAKEOUT_ORDERS.map(function (c) { return { label: c }; }));
  }

  function takeoutQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.takeoutquiz.order = canonChoice(t, TAKEOUT_ORDERS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.takeoutquiz.order) + '</b>. &#129361;<br><br><b>What are you craving?</b>',
        TAKEOUT_CRAVINGS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.takeoutquiz.craving = canonChoice(t, TAKEOUT_CRAVINGS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.takeoutquiz.craving) + '</b> it is. &#129361;<br><br><b>When do you want it?</b>',
        TAKEOUT_WHENS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 2) {
      S.takeoutquiz.when = canonChoice(t, TAKEOUT_WHENS); S.step = 3;
      return say('<b>' + escapeHtml(S.takeoutquiz.when) + '</b> &mdash; noted. &#129361;<br><br><b>What&rsquo;s your name</b> for the takeout profile?');
    }
    if (S.step === 3) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the takeout profile?');
      }
      S.takeoutquiz.name = t; S.step = 4;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the kitchen to confirm your ready time?');
    }
    if (S.step === 4) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.takeoutquiz.phone = t;
      return finishTakeoutQuiz();
    }
  }

  function finishTakeoutQuiz() {
    var q = S.takeoutquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Takeout quiz \u2014 qualified lead',
      details: 'Order ' + q.order + ' \u00b7 Craving ' + q.craving + ' \u00b7 When ' + q.when,
      source: 'takeout quiz'
    });
    S.mode = 'idle'; S.step = 0; S.takeoutquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129361;<br><br>Here&rsquo;s your takeout profile:' },
      {
        dash: [
          ['Order', q.order],
          ['Craving', q.craving],
          ['When', q.when]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized takeout plan</b> built around your craving and send it to your number &mdash; and the kitchen confirms the ready time on the call, so your order is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your order, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every craving becomes a pickup</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec dining-prep quiz (fleet consult-prep port, 2026-10-31, gym/salon pattern) ----------
     The dinner finder covers a table for tonight and the event quiz covers group
     celebrations; this covers the visit itself — a first-timer or regular tells Maya
     what matters most, and the visit plan follows. HONESTY (hard rule): Maya NEVER
     invents table availability, wait times, prices, or dishes — the quiz promises a
     personalized visit plan built around the visitor's priority + what to have ready
     before coming in, nothing more.
     ROUTER AUDIT 2026-10-31: the chip value 'prep quiz' contains 'quiz', so the
     dinner-finder trigger's word-start 'quiz' match would hijack it (real-estate
     'buy'/'buyer' bug class, 2026-10-20) — hence the prep trigger sits BEFORE both
     the event-quiz and dinner-finder triggers. Bare 'prep' alone triggers nothing. */
  var PREP_PRIORS = ['First visit', 'Been before', 'Regular here'];
  var PREP_PRIORITIES = ['Best table', 'Dietary needs covered', 'Special occasion', 'Quick & easy'];

  function startPrepQuiz() {
    S.mode = 'prepquiz'; S.step = 0; S.prepquiz = {};
    return say('<b>&#128203; The 60-second dining-prep quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>dining-prep profile</b> &mdash; then we&rsquo;ll put together a <b>personalized visit plan</b> built around what matters most to you, plus what to have ready before you come in. No spam, no guesswork.<br><br>' +
      '<b>First: have you dined with us before?</b>',
      PREP_PRIORS.map(function (c) { return { label: c }; }));
  }

  function prepQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.prepquiz.prior = canonChoice(t, PREP_PRIORS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.prepquiz.prior) + '</b>. &#128203;<br><br><b>What matters most</b> for your visit?',
        PREP_PRIORITIES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.prepquiz.priority = canonChoice(t, PREP_PRIORITIES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.prepquiz.priority) + '</b> it is. &#128203;<br><br><b>What&rsquo;s your name</b> for the dining-prep profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the dining-prep profile?');
      }
      S.prepquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your visit plan to?');
    }
    if (S.step === 3) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn&rsquo;t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.prepquiz.phone = t;
      return finishPrepQuiz();
    }
  }

  function finishPrepQuiz() {
    var q = S.prepquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Dining-prep quiz \u2014 qualified lead',
      details: 'Prior ' + q.prior + ' \u00b7 Priority ' + q.priority,
      source: 'dining-prep quiz'
    });
    S.mode = 'idle'; S.step = 0; S.prepquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128203;<br><br>Here&rsquo;s your dining-prep profile:' },
      {
        dash: [
          ['Prior', q.prior],
          ['Priority', q.priority]
        ]
      },
      {
        html: 'We&rsquo;ll put together your <b>personalized visit plan</b> built around your priority and send it to your number &mdash; plus what to have ready before you come in (your party size, any dietary notes, and the occasion), so your visit is all set from the first hello. ' +
          'No invented promises here &mdash; your plan is built around your visit, and the team confirms the details with you. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes a reservation</b>, not a missed customer. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- main router ---------- */
  function route(text) {
    var t = text.toLowerCase().trim();

    if (S.mode === 'booking') return bookingStep(text);
    if (S.mode === 'afterhours') return afterHoursStep(text);
    if (S.mode === 'quiz') return quizStep(text);
    if (S.mode === 'eventquiz') return eventQuizStep(text);
    if (S.mode === 'prepquiz') return prepQuizStep(text);
    if (S.mode === 'takeoutquiz') return takeoutQuizStep(text);
    if (S.mode === 'brunchquiz') return brunchQuizStep(text);
    if (S.mode === 'dessertquiz') return dessertQuizStep(text);
    if (S.mode === 'lunchquiz') return lunchQuizStep(text);
    if (S.mode === 'happyhourquiz') return happyHourQuizStep(text);
    if (S.mode === 'kidsquiz') return kidsQuizStep(text);
    if (S.mode === 'cateringquiz') return cateringQuizStep(text);
    if (S.mode === 'patioquiz') return patioQuizStep(text);
    if (S.mode === 'spicequiz') return spiceQuizStep(text);
    if (S.mode === 'flavorquiz') return flavorQuizStep(text);
    if (S.mode === 'review' && S.step === 1) return reviewStep(text);

    if (has(t, 'book', 'reserv', 'table for', 'seat')) return startBooking();
    if (has(t, 'after hour', 'after-hour', 'closed', 'late night', 'midnight', '11:42')) return startAfterHours();
    if (has(t, 'review', 'rate', 'stars', 'feedback')) return startReview();
    /* 60-sec flavor quiz FIRST, before the spice trigger: 'flavor quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). Pre-port 'flavor' appeared ZERO times in widget.js and
       once in index.html (hero 'Real flavor.'), so no earlier branch matches it.
       Bare 'flavor' alone must NOT start it — it falls through to the graceful
       fallback below. */
    if (has(t, 'flavor quiz', 'flavor-quiz')) return startFlavorQuiz();
    /* 60-sec spice quiz FIRST, before the patio trigger: 'spice quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). Pre-port 'spice'/'heat' appeared ZERO times in
       widget.js/index.html (grep-verified), so no earlier branch matches it.
       Bare 'spice' alone must NOT start it — it falls through to the graceful
       fallback below. */
    if (has(t, 'spice quiz', 'spice-quiz')) return startSpiceQuiz();
    /* 60-sec patio quiz FIRST, before the catering trigger: 'patio quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). Pre-port 'patio' appeared only in router-audit comments
       and the index.html "Patio seating" line, so no earlier branch matches it.
       Bare 'patio' alone must NOT start it — it falls through to the graceful
       fallback below. ('patio seating' reaches booking via 'seat' — correct.) */
    if (has(t, 'patio quiz', 'patio-quiz')) return startPatioQuiz();
    /* 60-sec catering quiz FIRST, before the kids trigger: 'catering quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). 'catering'/'cater' appear NOWHERE else in
       widget.js/index.html (grep-verified, zero hits), so no earlier branch matches
       it. Bare 'catering' alone must NOT start it — it falls through to the
       graceful fallback below. */
    if (has(t, 'catering quiz', 'catering-quiz')) return startCateringQuiz();
    /* 60-sec kids quiz FIRST, before the happy-hour trigger: 'kids quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). 'kids' appears NOWHERE else in widget.js/index.html
       (grep-verified, zero hits), so no earlier branch matches it. Bare 'kids'
       alone must NOT start it — it falls through to the graceful fallback below. */
    if (has(t, 'kids quiz', 'kids-quiz')) return startKidsQuiz();
    /* 60-sec happy-hour quiz FIRST, before the lunch trigger: 'happy hour quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). 'happy' matches no earlier router branch; 'hour' appears only
       in the later hours-info branch, so bare 'happy hour' reaches the hours answer,
       not the quiz. Bare 'happy hour' alone must NOT start it — it falls through
       to the hours answer below. */
    if (has(t, 'happy hour quiz', 'happy-hour quiz')) return startHappyHourQuiz();
    /* 60-sec lunch quiz FIRST, before the dessert trigger: 'lunch quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). 'lunch' appears nowhere as a router keyword, so no earlier
       branch matches it. Bare 'lunch' alone must NOT start it — it falls through
       to the graceful fallback below. */
    if (has(t, 'lunch quiz', 'lunch-quiz')) return startLunchQuiz();
    /* 60-sec dessert quiz FIRST, before the brunch trigger: 'dessert quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). 'dessert' appears nowhere as a router keyword, so no earlier
       branch matches it. Bare 'dessert' alone must NOT start it — it falls through
       to the graceful fallback below. */
    if (has(t, 'dessert quiz', 'dessert-quiz')) return startDessertQuiz();
    /* 60-sec brunch quiz FIRST, before the takeout trigger: 'brunch quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). 'brunch' appears only in the hours HTML, NOT as any router
       keyword, so no earlier branch matches it. Bare 'brunch' alone must NOT start
       it — it falls through to the graceful fallback below. */
    if (has(t, 'brunch quiz', 'brunch-quiz')) return startBrunchQuiz();
    /* 60-sec takeout quiz FIRST, before the prep trigger: 'takeout quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). Bare 'takeout' alone must NOT start it — it falls through
       to the takeout/delivery info answer below. */
    if (has(t, 'takeout quiz', 'takeout-quiz', 'take out quiz')) return startTakeoutQuiz();
    /* 60-sec dining-prep quiz BEFORE both other quizzes: 'prep quiz' contains
       'quiz', so the dinner-finder trigger below would hijack it (the 2026-10-20
       'buy' bug class). Bare 'prep' alone must NOT start it. */
    if (has(t, 'prep quiz', 'dining prep quiz', 'dining-prep quiz', 'consult prep quiz', 'consultation prep quiz')) return startPrepQuiz();
    /* 60-sec private-dining quiz BEFORE the dinner finder: 'event quiz' contains
       the word 'quiz', so the dinner trigger below would hijack it (the 2026-10-20
       'buy' bug class; hotel event-quiz port, 2026-10-26). Bare 'event' / 'private
       dining' alone must NOT start it — a group Q&A stays a Q&A. */
    if (has(t, 'event quiz', 'group quiz', 'private dining quiz', 'private-dining quiz')) return startEventQuiz();
    /* 60-sec dinner finder quiz: word-start keywords only ("quiz"/"dinner finder"
       must never hijack booking; chip value is 'quiz', never 'buyer quiz' etc. —
       the word-start 'buy' prefix bug class caught on real-estate, 2026-10-20) */
    if (has(t, 'quiz', 'dinner finder', 'find my dinner', 'dinner match', 'match quiz')) return startQuiz();
    /* location branch runs before service branches (house standard) */
    if (has(t, 'where', 'address', 'location', 'direction', 'park', 'find you')) {
      return say('Find us at <b>' + escapeHtml(BIZ.address) + '</b> &mdash; free parking out back. &#128205;<br><br>' + callLinkHtml() + ' &mdash; we&rsquo;re happy to help anytime.',
        [{ label: '&#128197; Book a table' }]);
    }
    if (has(t, 'hour', 'open', 'close', 'when do you', 'what time')) return say(hoursHtml(), [{ label: '&#128197; Book a table' }]);
    if (has(t, 'menu', 'taco', 'food', 'dish', 'hungry', 'enchilada', 'queso', 'burrito', 'margarita') || /\beat\b/.test(t)) return say(menuHtml(), [{ label: '&#128197; Book a table' }]);
    if (has(t, 'price', 'cost', 'how much', 'expensive', 'cheap', '$$')) return say('Easy on the wallet &mdash; most plates run <b>$11&ndash;$18</b>, tacos from <b>$12</b>. Dinner for two with margaritas usually lands around <b>$55&ndash;$70</b>. &#127790;', [{ label: '&#128203; See the menu' }]);
    if (has(t, 'deliver', 'takeout', 'take out', 'to go', 'uber eat', 'doordash')) return say('Yes &mdash; <b>takeout and delivery</b>, ready in about 20 minutes. Order right here and I\'ll have the kitchen fire it up. What are you craving?', [{ label: '&#128203; See the menu' }]);
    if (has(t, 'vegan')) return say('Yes! Our <b>jackfruit carnitas tacos</b> ($13) and <b>roasted veggie bowl</b> ($14) are fully vegan &mdash; and most dishes can be made vegan on request. &#129382;', [{ label: '&#128197; Book a table' }]);
    if (has(t, 'vegetarian')) return say('Plenty! <b>Queso fundido</b> ($11), <b>verde enchiladas</b> ($16, ask veggie-style), and our <b>street corn</b> ($7) are all vegetarian. &#127803;', [{ label: '&#128197; Book a table' }]);
    if (has(t, 'gluten')) return say('Most of our menu is <b>gluten-free</b> &mdash; everything on corn tortillas, plus all bowls and salads. Just mention it and the kitchen takes care of the rest.', [{ label: '&#128197; Book a table' }]);
    if (has(t, 'human', 'person', 'real person', 'call you', 'phone number', 'speak to')) return say('Of course &mdash; ' + callLinkHtml() + ' during open hours and a real human picks up. But honestly? I can handle <b>bookings, menus, and hours</b> right here, even at 2 AM. &#128521;', defaultChips());
    if (has(t, 'thank', 'thanks', 'thx', 'great', 'awesome', 'perfect')) return say('Anytime! That\'s what I\'m here for. &#127790;', defaultChips());
    if (has(t, 'bye', 'goodbye', 'see you', 'later')) { S.mode = 'idle'; return say('See you soon at ' + escapeHtml(BIZ.name) + '! Bring an appetite. &#127790;'); }
    if (/\b(hi+|hello|hey+|hola|yo)\b/.test(t) || has(t, 'good morning', 'good evening')) return say('Hey hey! &#128075; What can I do for you &mdash; <b>menu</b>, <b>hours</b>, or shall I <b>book a table</b>?', defaultChips());
    if (has(t, 'no thanks', 'not now', 'nope', "i'm good", 'im good')) { S.mode = 'idle'; return say('No worries at all! I\'m here whenever you need me. &#127790;', defaultChips()); }

    /* graceful fallback — never dead-ends */
    S.lastTopic = text;
    return say('Great question &mdash; let me have the team confirm that for you. &#128172;<br><br>Meanwhile, can I help with a <b>reservation</b>, the <b>menu</b>, or our <b>hours</b>?',
      [{ label: '&#128197; Book a table' }, { label: '&#128203; See the menu' }, { label: '&#128336; Hours & location' }]);
  }

  function userSays(text, silent) {
    if (!text || !text.trim()) return Promise.resolve();
    text = text.trim();
    setChips([]);
    if (!silent) addUser(text);
    return route(text);
  }

  /* ---------- open / close ---------- */
  function openPanel(silent) {
    opened = true;
    panel.classList.add('open');
    bubble.classList.add('hidden');
    unread.classList.add('hidden');
    if (!greeted && !silent) greet();
  }
  function closePanel() {
    opened = false;
    panel.classList.remove('open');
    bubble.classList.remove('hidden');
  }

  function init() {
    panel = $('maya-panel'); msgs = $('maya-msgs'); chipsBox = $('maya-chips');
    input = $('maya-input'); bubble = $('maya-bubble'); unread = $('maya-unread'); closeBtn = $('maya-close');
    personalize();
    deepPersonalize();

    /* bubble click greets normally; hero CTA passes silent=true to skip straight to booking */
    bubble.addEventListener('click', function () { openPanel(); });
    closeBtn.addEventListener('click', closePanel);
    $('maya-send').addEventListener('click', function () { userSays(input.value); input.value = ''; input.focus(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { userSays(input.value); input.value = ''; }
    });

    /* hero CTA opens widget straight into booking */
    document.querySelectorAll('[data-action="book"]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault();
        openPanel(true); /* silent: goes straight to booking, no greeting */
        setTimeout(function () { if (S.mode === 'idle') startBooking(); }, FAST ? 50 : 600);
      });
    });

    /* captured-leads inbox toggle (prospect-visible "Saved to your dashboard") */
    var idom = inboxDom();
    if (idom) {
      renderInbox();
      idom.toggle.addEventListener('click', function () {
        var isHidden = idom.panel.hasAttribute('hidden');
        if (isHidden) { idom.panel.removeAttribute('hidden'); renderInbox(); }
        else { idom.panel.setAttribute('hidden', ''); }
        idom.toggle.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
      });
    }

    /* proactive nudge — once, ~8s in */
    setTimeout(function () {
      if (!opened && !autoOpened) {
        autoOpened = true;
        unread.classList.remove('hidden');
        bubble.classList.add('hidden');
        panel.classList.add('open');
        opened = true;
        if (!greeted) greet();
      }
    }, FAST ? 600 : 8000);

    /* test hooks */
    window.__maya = {
      BIZ: BIZ, S: S,
      send: function (t) { openPanel(); return userSays(t); },
      open: openPanel, close: closePanel,
      pickStars: pickStars,
      saveLead: saveLead,
      renderInbox: renderInbox,
      getLeads: function () { return leads; },
      clearLeads: function () { leads = []; try { localStorage.removeItem(LEAD_KEY); } catch (e) {} renderInbox(); }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
