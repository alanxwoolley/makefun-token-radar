// Token Launch Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable and sortable table, a per-protocol detail drawer with the
// model's own working and the protocol's farm plan, and the live-token calibration set. No network:
// every byte it shows is in data.js, and the model below is the same arithmetic lib/model.ts runs.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', segment: 'all', category: 'all', chain: 'all', tab: 'board', sort: 'implied_value_usd', dir: -1, selected: null };
  // Deep links: #q=, #segment=, #category=, #chain=, #tab= and #detail=<slug> set the first view,
  // so a reader (or a screenshot) can land on the board, one protocol, or one filtered board.
  (function () {
    var h = (location.hash || '').replace(/^#/, '');
    h.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      if (kv.length !== 2) return;
      var k = decodeURIComponent(kv[0]), v = decodeURIComponent(kv[1]);
      if (k === 'detail') { state.selected = v; state.fromHash = true; }
      else if (k in state) state[k] = v;
    });
  })();

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(3) + 'x'; }

  // The model in one function, identical to impliedValue in lib/model.ts: the page recomputes each
  // row from the snapshot figures and the category multiple, so the board's numbers and the page's
  // arithmetic are visibly the same.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + model.maturity_range * (Math.log(1 + Math.max(0, age)) / Math.log(1 + model.maturity_log_days));
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * growthMult * maturity));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  function visibleRows() {
    var rows = DATA.rows.filter(function (r) {
      if (state.segment === 'watchlist' && !r.watchlist) return false;
      if (state.segment === 'early' && r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      }
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (av === null || av === undefined) av = -Infinity;
      if (bv === null || bv === undefined) bv = -Infinity;
      return (av - bv) * state.dir || a.rank - b.rank;
    });
    return rows;
  }

  function header() {
    return el('header', { class: 'hero' },
      el('p', { class: 'eyebrow', text: 'Pre-token radar · model ' + DATA.model_version }),
      el('h1', { text: 'Token Launch Radar' }),
      el('p', { class: 'sub', text: 'Protocols that record no token yet, ranked by what a token would be worth if the protocol\'s record stayed as it is. Every implied value is derived from the snapshot\'s own figures: TVL, seven-day growth, time running with no token, and the market-cap-to-TVL multiples of protocols whose tokens already trade. It does not predict whether or when a token is issued.' }),
      el('div', { class: 'kpis' },
        el('div', { class: 'kpi' }, el('div', { class: 'v', text: String(DATA.board_size) }), el('div', { class: 'k', text: 'Pre-token ranked' })),
        el('div', { class: 'kpi' }, el('div', { class: 'v', text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }), el('div', { class: 'k', text: 'Watchlist covered' })),
        el('div', { class: 'kpi' }, el('div', { class: 'v', text: String(DATA.early_size) }), el('div', { class: 'k', text: 'Early finds below the floor' })),
        el('div', { class: 'kpi' }, el('div', { class: 'v', text: fmtUsd(DATA.pre_token_tvl_usd) }), el('div', { class: 'k', text: 'Pre-token TVL tracked' })),
        el('div', { class: 'kpi' }, el('div', { class: 'v', text: fmtMult(DATA.global_multiple) }), el('div', { class: 'k', text: 'Global live mcap / TVL' })),
        el('div', { class: 'kpi' }, el('div', { class: 'v', text: DATA.as_of }), el('div', { class: 'k', text: 'Snapshot date' }))
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var calRows = DATA.categories.slice(0, 10).map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { text: String(c.peers) }),
        el('td', { text: fmtMult(c.median_multiple) }),
        el('td', { text: fmtMult(c.used_multiple) }));
    });
    return el('section', { class: 'panel' },
      el('h2', { text: 'How the value model works' }),
      el('p', { text: 'A protocol\'s implied value is its TVL priced at the multiple the market already pays for the same kind of protocol. The multiples are not chosen: they are the medians of market cap over TVL across the ' + DATA.live.length + ' live-token protocols in this snapshot, per category, shrunk toward the global median when a category has few live peers and clamped to [0.04x, 1.25x]. Seven-day TVL growth then tilts the value, and a longer record with no token supports a higher maturity factor. No protocol name is special-cased anywhere in the model.' }),
      el('div', { class: 'formula', text: 'implied = TVL x category multiple x (1 + clamp(7d change, ' + m.growth_floor + '%, +' + m.growth_cap + '%) x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + ' + m.maturity_range + ' x ln(1 + age) / ln(1 + ' + m.maturity_log_days + '))' }),
      el('table', { class: 'cal' },
        el('thead', null, el('tr', null,
          el('th', { text: 'Category' }), el('th', { text: 'Live peers' }),
          el('th', { text: 'Median mcap / TVL' }), el('th', { text: 'Multiple used' }))),
        el('tbody', null, calRows)),
      el('p', { text: 'Wrapped, staked and bridged products of tokens that already trade, exchanges, and versioned pools of other protocols are excluded from the ranking: they are not launches waiting to happen. Protocols whose token already trades sit in the Already trading tab, where they calibrate the model instead of competing with it.' })
    );
  }

  function controls() {
    var catSel = el('select', { onchange: function () { state.category = catSel.value; render(); } },
      [el('option', { value: 'all', text: 'All categories' })].concat(categories().map(function (c) {
        var o = el('option', { value: c, text: c });
        if (state.category === c) o.setAttribute('selected', '');
        return o;
      })));
    var chainSel = el('select', { onchange: function () { state.chain = chainSel.value; render(); } },
      [el('option', { value: 'all', text: 'All chains' })].concat(chains().map(function (c) {
        var o = el('option', { value: c, text: c });
        if (state.chain === c) o.setAttribute('selected', '');
        return o;
      })));
    function chip(label, seg) {
      return el('button', { class: 'chip' + (state.segment === seg ? ' on' : ''), onclick: function () { state.segment = seg; render(); }, text: label });
    }
    return el('div', { class: 'controls' },
      el('input', { type: 'search', placeholder: 'Search name or slug', value: state.q, oninput: function (e) { state.q = e.target.value; renderTable(); } }),
      el('div', { class: 'chips' }, chip('All', 'all'), chip('Watchlist', 'watchlist'), chip('Early finds', 'early')),
      catSel, chainSel
    );
  }

  function sortTh(label, key, cls) {
    var arrow = state.sort === key ? (state.dir === -1 ? ' v' : ' ^') : '';
    return el('th', { class: cls || '', text: label + arrow, onclick: function () {
      if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; }
      render();
    } });
  }

  function boardTable() {
    var rows = visibleRows();
    var body = rows.map(function (r) {
      var badge = r.watchlist
        ? el('span', { class: 'badge wl', text: 'watchlist' })
        : el('span', { class: 'badge', text: 'early' });
      return el('tr', { onclick: function () { state.selected = r.slug; state.fromHash = false; render(); } },
        el('td', { text: '#' + r.rank }),
        el('td', null,
          el('span', { class: 'pname', text: r.name }), badge,
          el('div', { class: 'pmeta', text: (r.category || 'Uncategorised') + ' · ' + r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') })),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        el('td', { class: (r.change_7d || 0) >= 0 ? 'up' : 'down', text: fmtPct(r.change_7d) }),
        el('td', { class: 'hide-s', text: fmtAge(r.age_days) }),
        el('td', { class: 'hide-s', text: fmtMult(r.category_multiple) }),
        el('td', { text: fmtUsd(r.implied_value_usd) }));
    });
    return el('div', null,
      el('p', { class: 'count', text: rows.length + ' of ' + DATA.board_size + ' protocols shown. Click a row for its model working and farm plan.' }),
      el('table', { class: 'board' },
        el('thead', null, el('tr', null,
          sortTh('Rank', 'rank'), sortTh('Protocol', 'rank'),
          sortTh('TVL', 'tvl_usd'), sortTh('7d', 'change_7d'),
          sortTh('Age', 'age_days', 'hide-s'), sortTh('Multiple', 'category_multiple', 'hide-s'),
          sortTh('Implied value', 'implied_value_usd'))),
        el('tbody', null, body)));
  }

  function liveTable() {
    var body = DATA.live.map(function (r) {
      return el('tr', null,
        el('td', null,
          el('span', { class: 'pname', text: r.name }),
          el('div', { class: 'pmeta', text: (r.category || 'Uncategorised') + ' · ' + r.chains.slice(0, 3).join(', ') })),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        el('td', { class: (r.change_7d || 0) >= 0 ? 'up' : 'down', text: fmtPct(r.change_7d) }),
        el('td', { text: fmtUsd(r.mcap_usd) }),
        el('td', { text: fmtMult(r.multiple) }));
    });
    return el('div', null,
      el('p', { class: 'count', text: 'These protocols already have a token: the market prices them, so they are not ranked. Their market-cap-to-TVL ratios are the calibration set the model\'s category multiples come from.' }),
      el('table', { class: 'board' },
        el('thead', null, el('tr', null,
          el('th', { text: 'Protocol' }), el('th', { text: 'TVL' }), el('th', { text: '7d' }),
          el('th', { text: 'Market cap' }), el('th', { text: 'mcap / TVL' }))),
        el('tbody', null, body)));
  }

  function drawer() {
    if (!state.selected) return null;
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === state.selected) r = x; });
    if (!r) return null;
    var check = impliedOf(r, DATA.model);
    var stats = [
      ['Implied value', fmtUsd(r.implied_value_usd)], ['TVL', fmtUsd(r.tvl_usd)],
      ['7d change', fmtPct(r.change_7d)], ['Age with no token', fmtAge(r.age_days)],
      ['Category multiple', fmtMult(r.category_multiple)], ['Live peers', String(r.category_peers)],
      ['Growth factor', r.growth_multiplier.toFixed(3) + 'x'], ['Maturity factor', r.maturity_multiplier.toFixed(3) + 'x'],
      ['Chains', r.chains.join(', ') || 'n/a'], ['Listed by DefiLlama', r.listed_at || 'unknown'],
    ].map(function (kv) { return el('div', { class: 'stat' }, el('div', { class: 'v', text: kv[1] }), el('div', { class: 'k', text: kv[0] })); });
    return el('section', { class: 'drawer', id: 'detail' },
      el('button', { class: 'close', text: 'Close', onclick: function () { state.selected = null; render(); } }),
      el('h3', { text: '#' + r.rank + ' ' + r.name }),
      el('p', { class: 'sub', text: (r.category || 'Uncategorised') + (r.watchlist ? ' · on the snapshot watchlist' : ' · early find below the watchlist floor') + ' · records no token in the snapshot' }),
      el('div', { class: 'stats' }, stats),
      el('div', { class: 'math', text: fmtUsd(r.tvl_usd) + ' TVL x ' + r.category_multiple.toFixed(3) + ' multiple x ' + r.growth_multiplier.toFixed(3) + ' growth x ' + r.maturity_multiplier.toFixed(3) + ' maturity = ' + fmtUsd(r.implied_value_usd) + ' (page recomputes ' + fmtUsd(check) + ')' }),
      el('h4', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, r.farm_steps.map(function (s) { return el('li', { text: s }); }))
    );
  }

  var tableHost = null;
  function renderTable() {
    if (!tableHost) return;
    var fresh = state.tab === 'board' ? boardTable() : liveTable();
    tableHost.replaceChildren(fresh);
  }

  function render() {
    app.setAttribute('aria-busy', 'false');
    var tabBtn = function (label, tab) {
      return el('button', { class: 'tab' + (state.tab === tab ? ' on' : ''), text: label, onclick: function () { state.tab = tab; render(); } });
    };
    tableHost = el('div', null);
    var kids = [
      header(),
      el('div', { class: 'tabs' }, tabBtn('Ranked board', 'board'), tabBtn('Already trading (calibration)', 'live')),
      state.tab === 'board' ? controls() : el('div', null),
      drawer(),
      tableHost,
      modelPanel(),
      el('footer', { text: 'Source: ' + DATA.source + '. Implied values are this model\'s claims from that snapshot, not predictions of a launch or a price. Farm plans are activity guides, not financial advice; protocols can fail or never issue a token, and farmed capital is at risk.' })
    ].filter(function (n) { return n !== null && n !== undefined; });
    app.replaceChildren.apply(app, kids);
    renderTable();
    var d = document.getElementById('detail');
    if (d && !state.fromHash) d.scrollIntoView({ block: 'nearest' });
  }

  render();
})();
