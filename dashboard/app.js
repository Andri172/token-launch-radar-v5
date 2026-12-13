'use strict';
/* Token Radar v5 dashboard. Data: window.RADAR (data.js from main.ts;
   money = $ thousands, row layout in main.ts). Implied = Huber
   size-curve value-if-launched x family-footprint logistic odds. Value
   specs kept only if they pass two held-out tests (CV + walk-forward);
   family terms only because ablating them worsens out-of-fold AUC/Brier.
   Uncertainty: 200 bootstrap refits, Fisher SEs, 10-90% whiskers. */
const D = window.RADAR;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmtK = (k) => k >= 1000000 ? '$' + (k / 1000000).toFixed(2) + 'B'
  : k >= 1000 ? '$' + (k / 1000).toFixed(k >= 10000 ? 1 : 2).replace(/\.?0+$/, '') + 'M'
  : '$' + Math.round(k) + 'k';
const fmtUsd = (x) => (x < 0 ? '-$' : '$') + (Math.abs(x) < 10 && x % 1 ? Math.abs(x).toFixed(2) : Math.abs(Math.round(x)).toLocaleString('en-US'));
const fmtAge = (d) => d === null ? 'no date' : d >= 365 ? (d / 365.25).toFixed(1) + 'y' : d + 'd';
const VERDICT = { F: 'FARM', W: 'WATCH', S: 'SKIP' };
const cat = (r) => D.cats[r[3]];
const chainsOf = (r) => r[4].split(',').map((i) => D.chainNames[Number(i)]);
const ownOf = (r) => r[5] >= 0 ? D.chainNames[r[5]] : '';
const cheapOf = (r) => D.chainNames[r[18]];

/* Header strips: integrity + held-out evidence. */
$('#snap').innerHTML =
  'snapshot <b>' + D.asOf + '</b> · DefiLlama sealed · floor $50M<br>' +
  'board <b>' + D.ranked + ' rows</b> · browser-refitted · no network';
$('#integrity').innerHTML =
  '<div class="cell"><div class="lab">Integrity strip · accounted</div>' +
  '<div class="big teal">' + D.total + ' <span class="u">= ' + D.ranked + ' + ' + D.already + ' + ' + D.setAside + '</span></div>' +
  '<div class="sub">each protocol exactly once</div></div>' +
  '<div class="cell"><div class="lab">Ranked pre-token</div>' +
  '<div class="big">' + D.ranked + '</div><div class="sub">no token recorded · ' +
  D.ownChainRows + ' own-chain tagged</div></div>' +
  '<div class="cell"><div class="lab">Already-token · separated</div>' +
  '<div class="big blue">' + D.already + '</div><div class="sub">' +
  esc(D.tokenExamples.slice(0, 3).join(' · ')) + ' …</div></div>' +
  '<div class="cell"><div class="lab">Set aside · with reasons</div>' +
  '<div class="big violet">' + D.setAside + ' <span class="u">= ' + D.asideCopy + ' copy + ' + D.asideVersioned + ' versioned</span></div>' +
  '<div class="sub">' + esc(D.setAsideExamples.slice(0, 2).join(' · ')) + '</div></div>' +
  '<div class="cell"><div class="lab">Watchlist covered</div>' +
  '<div class="big green">' + D.watchCovered + '/' + D.watchTotal + '</div>' +
  '<div class="sub">all inside the ' + D.ranked + ' ranked</div></div>';
$('#evidence').innerHTML =
  '<div class="cell formula"><div class="lab">Model formula</div>' +
  '<div class="big">implied = Huber size-curve value <span class="dim">×</span> family-footprint odds</div>' +
  '<div class="sub">value on ' + D.trainN + ' live-token peers (cap ≥ $5M; ' + D.deadN +
  ' dead excluded) · odds on all ' + D.total + ' · peers ' + D.peers + ' (' + D.peerToken + ' with token)</div></div>' +
  '<div class="cell"><div class="lab">Odds held-out · 5-fold</div>' +
  '<div class="big">AUC ' + D.auc.toFixed(3) + ' <span class="u">Brier ' + D.brier.toFixed(3) + '</span></div>' +
  '<div class="sub">peers-only AUC ' + D.peerAuc.toFixed(3) + ' / Brier ' + D.peerBrier.toFixed(3) +
  ' · no-family ablation ' + D.aucNoFam.toFixed(3) + ' / ' + D.brierNoFam.toFixed(3) + ' · base ' + D.baseBrier.toFixed(3) + '</div></div>' +
  '<div class="cell"><div class="lab">Value held-out twice</div>' +
  '<div class="big">WF ×' + D.wfX.toFixed(2) + ' <span class="u">CV ×' + D.cvX.toFixed(2) + ' median</span></div>' +
  '<div class="sub">walk-forward + 5-fold CV · naive ratio CV ×' + D.naiveX.toFixed(2) +
  ' · 10–90% band covers ' + D.coverage + '% held-out</div></div>' +
  '<div class="cell"><div class="lab">Uncertainty on the cover</div>' +
  '<div class="big">200 <span class="u">bootstrap refits</span></div>' +
  '<div class="sub">rank ranges + coefficient errors · Fisher odds SEs · whiskers ×' +
  D.bandMult[0].toFixed(2) + '–×' + D.bandMult[1].toFixed(1) + '</div></div>' +
  '<div class="cell"><div class="lab">Costed farm verdicts</div>' +
  '<div class="big"><span class="green">' + D.verdicts.FARM + ' FARM</span> <span class="u">/ ' +
  D.verdicts.WATCH + ' WATCH / ' + D.verdicts.SKIP + ' SKIP</span></div>' +
  '<div class="sub">net $/hour vs $12/h hurdle + 4.3% T-bill carry · pro-rata shares</div></div>';

/* Board: sortable, filterable, hash-addressable. */
const COLS = [
  ['# · range', 0, 1], ['Protocol · category · chains', 1, 1], ['TVL', 6],
  ['7d', 7], ['Age', 8], ['Token odds', 9],
  ['Implied · whiskers 10–90%', 10], ['If launched', 11],
  ['Verdict · net/h', 17], ['Plan · cap · cost · time', 20],
];
const state = { q: '', chain: '', cat: '', verdict: '', wl: false, sort: 0, dir: 1 };
function whisker(r) {
  const lo = Math.log10(Math.max(r[12], 1)), hi = Math.log10(Math.max(r[13], 1)),
    mid = Math.log10(Math.max(r[10], 1)), d0 = 2, d1 = 5.6, W = 128;
  const x = (v) => Math.max(2, Math.min(W - 2, (v - d0) / (d1 - d0) * W));
  return '<svg class="whisker" width="' + W + '" height="11" aria-hidden="true">' +
    '<line x1="' + x(lo) + '" y1="5.5" x2="' + x(hi) + '" y2="5.5" stroke="#2dd4bf" stroke-width="2" opacity=".45"/>' +
    '<line x1="' + x(lo) + '" y1="1.5" x2="' + x(lo) + '" y2="9.5" stroke="#2dd4bf" stroke-width="1.6"/>' +
    '<line x1="' + x(hi) + '" y1="1.5" x2="' + x(hi) + '" y2="9.5" stroke="#2dd4bf" stroke-width="1.6"/>' +
    '<circle cx="' + x(mid) + '" cy="5.5" r="3.2" fill="#2dd4bf"/></svg>';
}
function rowHtml(r) {
  const chains = chainsOf(r);
  const chainText = chains.length <= 3 ? chains.join(' · ')
    : chains.slice(0, 3).join(' · ') + ' +' + (chains.length - 3);
  const chg = r[7] === null ? '<span class="dim">n/a</span>'
    : '<span class="' + (r[7] >= 0 ? 'up' : 'down') + '">' + (r[7] >= 0 ? '+' : '') + r[7].toFixed(1) + '%</span>';
  return '<tr data-slug="' + esc(r[2]) + '">' +
    '<td class="l"><span class="rank">' + r[0] + '</span>' +
    '<span class="range">range ' + r[14] + '–' + r[15] + '</span></td>' +
    '<td class="l"><span class="name">' + esc(r[1]) + '</span>' +
    (r[5] >= 0 ? ' <span class="chip own">own-chain · ' + esc(ownOf(r)) + '</span>' : '') +
    (r[25] ? ' <span class="chip wl">watchlist</span>' : '') +
    '<div class="meta">' + esc(cat(r)) + ' · ' + esc(chainText) + '</div></td>' +
    '<td>' + fmtK(r[6]) + '</td><td>' + chg + '</td><td>' + fmtAge(r[8]) + '</td>' +
    '<td><span class="oddsbar"><i style="width:' + r[9] + '%"></i></span>' + r[9] + '%</td>' +
    '<td><span class="impl">' + fmtK(r[10]) + '</span> <span class="band">' +
    fmtK(r[12]) + '–' + fmtK(r[13]) + '</span>' + whisker(r) + '</td>' +
    '<td>' + fmtK(r[11]) + '</td>' +
    '<td><span class="verdict ' + r[16] + '">' + VERDICT[r[16]] + '</span>' +
    '<div class="net">net ' + fmtUsd(r[17]) + '/h vs $12 hurdle</div></td>' +
    '<td>' + esc(cheapOf(r)) + ' · ' + fmtUsd(r[19]) + ' cap<div class="net">cost ' +
    fmtUsd(r[20]) + ' · ' + r[21] + ' min · ' + r[23] + ' tx</div></td></tr>';
}
function boardView() {
  let rows = D.rows.filter((r) =>
    (!state.q || (r[1] + ' ' + r[2] + ' ' + cat(r)).toLowerCase().includes(state.q)) &&
    (!state.chain || chainsOf(r).includes(state.chain)) &&
    (!state.cat || cat(r) === state.cat) &&
    (!state.verdict || r[16] === state.verdict) &&
    (!state.wl || r[25] === 1));
  const k = state.sort;
  rows = [...rows].sort((a, b) => {
    const va = a[k], vb = b[k];
    const cmp = typeof va === 'string' ? va.localeCompare(vb)
      : (va === null ? -Infinity : va) - (vb === null ? -Infinity : vb);
    return state.dir * cmp || a[0] - b[0];
  });
  const chains = [...new Set(D.rows.flatMap(chainsOf))].sort();
  const cats = [...new Set(D.rows.map(cat))].sort();
  const opts = (vals, cur, all) => '<option value="">' + all + '</option>' + vals.map((v) =>
    '<option' + (v === cur ? ' selected' : '') + ' value="' + esc(v) + '">' + esc(v) + '</option>').join('');
  const sortName = COLS.find((c) => c[1] === state.sort)[0];
  const applied = [state.chain && 'chain=' + state.chain, state.cat && 'category=' + state.cat,
    state.verdict && 'verdict=' + VERDICT[state.verdict], state.wl && 'watchlist only',
    state.q && 'search “' + state.q + '”'].filter(Boolean).join(' · ');
  $('#view').innerHTML =
    '<div class="controls"><label>Search <input type="search" id="f-q" value="' + esc(state.q) +
    '" placeholder="search protocols"></label>' +
    '<label>Chain <select id="f-chain">' + opts(chains, state.chain, 'all chains') + '</select></label>' +
    '<label>Category <select id="f-cat">' + opts(cats, state.cat, 'all categories') + '</select></label>' +
    '<label>Verdict <select id="f-verdict"><option value="">all verdicts</option>' +
    ['F', 'W', 'S'].map((v) => '<option value="' + v + '"' +
      (state.verdict === v ? ' selected' : '') + '>' + VERDICT[v] + '</option>').join('') + '</select></label>' +
    '<label><input type="checkbox" id="f-wl"' + (state.wl ? ' checked' : '') + '> watchlist only</label>' +
    '<span class="count">showing <b>' + rows.length + '</b> of ' + D.ranked +
    (applied ? ' · <b>' + esc(applied) + '</b>' : '') +
    ' · sort ' + esc(sortName) + ' ' + (state.dir === 1 ? '↑' : '↓') +
    ' · click row = detail</span></div>' +
    '<table class="board"><colgroup>' +
    [6,20.5,7,5,6,9,14.5,7.5,11.5,13].map((w) => '<col style="width:' + w + '%">').join('') +
    '</colgroup><thead><tr>' + COLS.map((c) =>
      '<th class="' + (c[2] ? 'l' : '') + '" data-sort="' + c[1] + '">' + c[0] +
      (state.sort === c[1] ? ' <span class="arrow">' + (state.dir === 1 ? '▲' : '▼') + '</span>' : '') +
      '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(rowHtml).join('') + '</tbody></table>';
  const setHash = () => {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.chain) p.set('chain', state.chain);
    if (state.cat) p.set('cat', state.cat);
    if (state.verdict) p.set('verdict', state.verdict);
    if (state.wl) p.set('wl', '1');
    if (state.sort) p.set('sort', state.sort);
    if (state.dir !== (state.sort === 0 ? 1 : -1)) p.set('dir', state.dir);
    history.replaceState(null, '', p.toString() ? '#' + p : location.pathname);
  };
  $('#f-q').addEventListener('input', (e) => { state.q = e.target.value.toLowerCase(); setHash(); boardView();
    const el = $('#f-q'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); });
  $('#f-chain').addEventListener('change', (e) => { state.chain = e.target.value; setHash(); boardView(); });
  $('#f-cat').addEventListener('change', (e) => { state.cat = e.target.value; setHash(); boardView(); });
  $('#f-verdict').addEventListener('change', (e) => { state.verdict = e.target.value; setHash(); boardView(); });
  $('#f-wl').addEventListener('change', (e) => { state.wl = e.target.checked; setHash(); boardView(); });
  document.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const key = Number(th.dataset.sort);
    if (state.sort === key) state.dir *= -1;
    else { state.sort = key; state.dir = key === 0 || key === 1 ? 1 : -1; }
    setHash(); boardView();
  }));
  document.querySelectorAll('tr[data-slug]').forEach((tr) =>
    tr.addEventListener('click', () => { location.hash = 'detail=' + tr.dataset.slug; }));
}

/* Detail: decomposition, scatter, coef errors, costed farm plan. */
const ACTIONS = [
  [/dex|liquidity/i, 'Provide liquidity in a blue-chip pair (stable/stable or ETH/stable); avoid long-tail pairs.'],
  [/lend|cdp|stable/i, 'Supply stablecoins (or ETH in the deep market), keep it supplied; borrow small and repay inside the week.'],
  [/deriv|basis|perpetual/i, 'Fund a margin account, trade small hedged size: volume history, not directional profit.'],
  [/rwa|treasur/i, 'Allocate only after confirming redemption terms and issuer of record; hold a full distribution cycle.'],
  [/restak|staking/i, 'Stake/restake via operators with a public record; duration is the signal.'],
  [/chain|bridge/i, 'Bridge in, use flagship apps — one DEX position, one lending supply; breadth is rewarded.'],
  [/yield|vault|curator|allocator|farm/i, 'Deposit in the flagship vault (longest track record), compound weekly, read the strategy monthly.'],
  [/predict|market/i, 'Trade small genuine positions on liquid markets; volume history, not one big bet.'],
];
function scatter(r) {
  const W = 520, H = 238, pad = 38;
  const xs = D.cohort.map((c) => c[0] / 100), ys = D.cohort.map((c) => c[1] / 100);
  const x0 = Math.min(...xs, Math.log10(r[6] * 1000)) - 0.2, x1 = Math.max(...xs) + 0.2;
  const y0 = Math.min(...ys) - 0.2, y1 = Math.max(...ys, Math.log10(r[11] * 1000)) + 0.2;
  const X = (v) => pad + (v - x0) / (x1 - x0) * (W - pad - 10);
  const Y = (v) => H - pad - (v - y0) / (y1 - y0) * (H - pad - 12);
  // Size curve (TVL term only): ln mcap = coef0 + coef1*(ln TVL - 18).
  const curveY = (logTvl) => (D.coef[0] + D.coef[1] * (logTvl * Math.LN10 - 18)) / Math.LN10;
  const pts = D.cohort.map((c) =>
    '<circle cx="' + X(c[0] / 100).toFixed(1) + '" cy="' + Y(c[1] / 100).toFixed(1) +
    '" r="3" fill="#6cb2f5" opacity=".55"/>').join('');
  const px = X(Math.log10(r[6] * 1000)), py = Y(Math.log10(r[11] * 1000));
  return '<svg width="' + W + '" height="' + H + '" role="img" aria-label="Peer scatter">' +
    '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - 10) + '" y2="' + (H - pad) + '" stroke="#1e2a3d"/>' +
    '<line x1="' + pad + '" y1="12" x2="' + pad + '" y2="' + (H - pad) + '" stroke="#1e2a3d"/>' +
    '<line x1="' + X(x0) + '" y1="' + Y(curveY(x0)) + '" x2="' + X(x1) + '" y2="' + Y(curveY(x1)) +
    '" stroke="#2dd4bf" stroke-width="1.6" stroke-dasharray="5 4"/>' + pts +
    '<circle cx="' + px + '" cy="' + py + '" r="6" fill="none" stroke="#f5b544" stroke-width="2.4"/>' +
    '<text x="' + Math.min(px + 9, W - 150) + '" y="' + (py - 8) + '" fill="#f5b544" font-size="10.5">' +
    esc(r[1]) + ' if launched</text>' +
    '<text x="' + (W / 2 - 60) + '" y="' + (H - 8) + '">log10 TVL →</text>' +
    '<text x="4" y="20">log10 mcap</text>' +
    '<text x="' + (W - 252) + '" y="20">dashed = size curve · dots = ' + D.trainN + ' live-token peers</text></svg>';
}
function detailView(slug) {
  const r = D.rows.find((x) => x[2] === slug) || D.rows[0];
  const chains = chainsOf(r);
  const action = (ACTIONS.find(([re]) => re.test(cat(r))) || [null,
    'Deposit into the core product in its deepest market; use it genuinely weekly.'])[1];
  const weeklyTx = Math.max(1, Math.round((r[23] - 4) / r[31]));
  const gasTotal = r[23] * r[24], carry = r[19] * 0.043 * r[31] / 52,
    sharePct = 100 * r[19] / (0.02 * r[6] * 1000);
  const stepRows = [
    ['Set up on ' + cheapOf(r) + ' (cheapest of ' + chains.length + ' chains): fund, approve, first deposit.', 3, 3 * r[24], 60],
    [action + ' Capital tier ' + fmtUsd(r[19]) + ' for ' + fmtK(r[6]) + ' TVL.', 0, 0, 0],
    ['Stay active ' + r[31] + ' weeks: ' + weeklyTx + ' genuine tx/week, position left in place.', r[23] - 4, (r[23] - 4) * r[24], r[21] - 80],
    ['Hygiene: re-check TVL/liquidity monthly; exit first if TVL halves.', 0, 0, 0],
    ['Review at week ' + r[31] + ': renew only if TVL and odds still support the verdict.', 1, r[24], 20],
  ];
  const peers = D.rows.filter((x) => x[3] === r[3] && x[2] !== r[2]).slice(0, 7);
  const bar = (label, kVal, maxK, color) =>
    '<div class="bar-row"><span>' + label + '</span><div class="bar-track">' +
    '<div class="bar-fill" style="width:' + Math.max(2, Math.sqrt(kVal / maxK) * 100) +
    '%;background:' + color + '"></div></div><b>' + fmtK(kVal) + '</b></div>';
  const kv = (a, b) => '<div class="kv"><span>' + a + '</span><b>' + b + '</b></div>';
  $('#view').innerHTML =
    '<a class="back" href="#">← board of ' + D.ranked + '</a>' +
    '<div class="detail-head"><div><h2>#' + r[0] + ' ' + esc(r[1]) +
    (r[5] >= 0 ? ' <span class="chip own">own-chain · ' + esc(ownOf(r)) + '</span>' : '') +
    (r[25] ? ' <span class="chip wl">watchlist</span>' : '') + '</h2>' +
    '<div class="sub">' + esc(cat(r)) + ' · ' + esc(chains.join(' · ')) + ' · TVL ' + fmtK(r[6]) +
    ' · 7d ' + (r[7] === null ? 'n/a' : (r[7] >= 0 ? '+' : '') + r[7].toFixed(1) + '%') +
    ' · age without token ' + fmtAge(r[8]) + ' · bootstrap rank range ' + r[14] + '–' + r[15] +
    ' (10–90%, 200 refits)</div></div>' +
    '<div class="claim"><div class="v">' + fmtK(r[10]) + '</div>' +
    '<div class="s">implied value · whiskers ' + fmtK(r[12]) + ' – ' + fmtK(r[13]) + '</div></div></div>' +
    '<div class="grid"><div>' +
    '<div class="card"><h3>Value decomposition</h3>' +
    bar('Size curve (TVL term)', r[29], r[11], '#134e4a') +
    bar('× age/chains adjust ' + r[30].toFixed(2), r[11], r[11], '#2dd4bf') +
    bar('× token odds ' + r[9] + '%', r[10], r[11], '#f5b544') +
    kv('Value if launched (conditional)', fmtK(r[11])) +
    kv('Peer token odds', r[9] + '% · category token rate ' + r[28] + '%') +
    kv('Family footprint', r[26] + ' brand siblings, ' + r[27] + ' record a token') +
    kv('Sensitivity: odds ±10pp', fmtK(r[11] * Math.max(r[9] - 10, 1) / 100) + ' – ' +
      fmtK(r[11] * Math.min(r[9] + 10, 97) / 100)) +
    '<p class="note">Cross-sectional peer odds (AUC ' + D.auc.toFixed(3) +
    '), not a launch-date prediction. Whiskers: 10–90% residual band (×' +
    D.bandMult[0].toFixed(2) + '–×' + D.bandMult[1].toFixed(1) + '), covering ' + D.coverage +
    '% of held-out peers.</p></div>' +
    '<div class="card"><h3>Peer scatter — live-token training cohort</h3>' +
    scatter(r) + '</div>' +
    '<div class="card"><h3>Category peers on the board (' + esc(cat(r)) + ')</h3>' +
    '<table class="mini"><tr><th class="l"># protocol</th><th>TVL</th><th>odds</th><th>implied</th><th>verdict</th></tr>' +
    peers.map((p) => '<tr><td class="l">#' + p[0] + ' ' + esc(p[1]) + '</td><td>' + fmtK(p[6]) +
      '</td><td>' + p[9] + '%</td><td>' + fmtK(p[10]) + '</td><td class="verdict ' + p[16] + '">' +
      VERDICT[p[16]] + '</td></tr>').join('') + '</table></div>' +
    '</div><div>' +
    '<div class="card"><h3>Coefficient errors — bootstrap (200) + Fisher</h3>' +
    '<table class="mini"><tr><th class="l">value term (Huber)</th><th>coef</th><th>± SE</th></tr>' +
    D.coefLabels.map((lab, i) => '<tr><td class="l">' + esc(lab) + '</td><td>' +
      D.coef[i].toFixed(3) + '</td><td>' + D.coefSe[i].toFixed(3) + '</td></tr>').join('') +
    '</table><table class="mini" style="margin-top:8px"><tr><th class="l">odds term (logistic)</th><th>weight</th><th>± Fisher SE</th></tr>' +
    D.oddsWeights.map((w) => '<tr><td class="l">' + esc(w[0]) + '</td><td>' +
      w[1].toFixed(2) + '</td><td>' + w[2].toFixed(2) + '</td></tr>').join('') + '</table>' +
    '<p class="note">Family terms are the strongest odds evidence; ablating them drops ' +
    'held-out AUC ' + D.auc.toFixed(3) + ' → ' + D.aucNoFam.toFixed(3) + ' and worsens Brier ' +
    D.brier.toFixed(3) + ' → ' + D.brierNoFam.toFixed(3) + '.</p></div>' +
    '<div class="card"><h3>Costed farm plan — ' + r[31] + ' weeks on ' + esc(cheapOf(r)) + '</h3>' +
    '<table class="mini"><tr><th class="l">step</th><th>tx</th><th>gas</th><th>minutes</th></tr>' +
    stepRows.map((s, i) => '<tr><td class="l">' + (i + 1) + '. ' + esc(s[0]) + '</td><td>' +
      (s[1] || '—') + '</td><td>' + (s[2] ? fmtUsd(s[2]) : '—') + '</td><td>' +
      (s[3] || '—') + '</td></tr>').join('') +
    '<tr><td class="l"><b>total</b></td><td><b>' + r[23] + '</b></td><td><b>' + fmtUsd(gasTotal) +
    '</b></td><td><b>' + r[21] + '</b></td></tr></table>' +
    '<p class="note">Gas/tx on ' + esc(cheapOf(r)) + ': ' + fmtUsd(r[24]) +
    '. Full step text ships in board.json.</p></div>' +
    '<div class="card"><h3>Pro-rata farm economics</h3>' +
    kv('Farmer pool (5% of implied)', fmtK(r[10] * 0.05)) +
    kv('Participating capital (2% of TVL)', fmtK(r[6] * 0.02)) +
    kv('Your share at ' + fmtUsd(r[19]) + ' capital', sharePct.toFixed(3) + '% of pool') +
    kv('Expected share', fmtUsd(r[22])) +
    kv('Costs: gas ' + fmtUsd(gasTotal) + ' + T-bill carry ' + fmtUsd(carry) +
      ' + time ' + fmtUsd(r[21] / 60 * 12), fmtUsd(r[20]) + ' all-in') +
    kv('Net per hour vs $12/h hurdle', fmtUsd(r[17]) + '/h') +
    kv('Verdict', '<span class="verdict ' + r[16] + '">' + VERDICT[r[16]] + '</span>' +
      ' (FARM ≥3× cost, WATCH ≥1×)') +
    '</div>' +
    '<div class="card"><h3>Held-out twice — value specs (median fold-error)</h3>' +
    '<table class="mini"><tr><th class="l">spec</th><th>5-fold CV</th><th>walk-fwd</th><th>band cover</th></tr>' +
    D.variants.map((v, i) => '<tr class="' + (i === D.usedIdx ? 'used' : '') + '"><td class="l">' +
      esc(v[0]) + (i === D.usedIdx ? ' · used' : '') + '</td><td>×' + v[1].toFixed(2) + '</td><td>×' +
      v[2].toFixed(2) + '</td><td>' + v[3] + '%</td></tr>').join('') + '</table>' +
    '<p class="note">Kept spec = lowest geometric mean of both tests. Naive ' +
    'mcap/TVL ratio: CV ×' + D.naiveX.toFixed(2) + '. Refitting on all peers incl. ' +
    D.deadN + ' dead caps: CV ×' + D.allPeerX.toFixed(2) + ' (sensitivity). ' +
    'Odds calibration (predicted → observed): ' +
    D.calibration.map((c) => Math.round(c[0] * 100) + '%→' + Math.round(c[1] * 100) + '% (n=' + c[2] + ')').join(' · ') +
    '.</p></div>' +
    '</div></div>';
  window.scrollTo(0, 0);
}

/* Routing: #detail=<slug>, else board filters as hash params. */
function route() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.has('detail')) { detailView(p.get('detail')); return; }
  state.q = (p.get('q') || '').toLowerCase();
  state.chain = p.get('chain') || '';
  state.cat = p.get('cat') || '';
  state.verdict = p.get('verdict') || '';
  state.wl = p.get('wl') === '1';
  state.sort = p.has('sort') ? Number(p.get('sort')) : 0;
  state.dir = p.has('dir') ? Number(p.get('dir')) : (state.sort === 0 || state.sort === 1 ? 1 : -1);
  boardView();
}
window.addEventListener('hashchange', route);
route();
