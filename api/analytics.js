// Serves the Customer Insights dataset for the dashboard.
// The weekly job (build_analytics.py) overwrites ../data/analytics_<company>.json.
// Adds `examples`: one real call summary for every field on the page, picked
// from ../data/calls_<company>.json (refreshed by the same job).
const A = require("../lib/auth");

const DATA = {
  bsc: require("../data/analytics_bsc.json"),
  crayon: require("../data/analytics_crayon.json"),
};
const CALLS = {
  bsc: require("../data/calls_bsc.json"),
  crayon: require("../data/calls_crayon.json"),
};
// One compact row per call (every call type) for date-range filtering. Written by build_analytics.py.
// {full:false} = placeholder made from the chat digest (latest 2,000 sales calls) until the server writes the real file.
const FACTS = {
  bsc: require("../data/facts_bsc.json"),
  crayon: require("../data/facts_crayon.json"),
};

// ---- same maths as aggregate() / call_mix() in build_analytics.py, so any date range can be recalculated
const TOP_N = 12;
const rnd = (x) => { const f = Math.floor(x); return Math.abs(x - f - 0.5) < 1e-9 ? (f % 2 ? f + 1 : f) : Math.round(x); };   // Python round()
const CALL_TYPES = ["sales", "no_response", "spam", "wrong_number", "internal", "personal", "unclassified"];
const JUNK = ["no_response", "spam", "wrong_number"];
function counter() { const m = new Map(); m.add = (k, n = 1) => m.set(k, (m.get(k) || 0) + n); return m; }
function most(m, n) { return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n || m.size); }
function weekOf(iso) { const d = new Date(iso + "T00:00:00Z"); const wd = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - wd); return d.toISOString().slice(0, 10); }
function callMix(rows) {
  const c = counter(); for (const r of rows) c.add(r.t || "sales");
  const total = rows.length, junk = JUNK.reduce((a, k) => a + (c.get(k) || 0), 0), types = {};
  for (const k of CALL_TYPES) if (c.get(k)) types[k] = c.get(k);
  return { total_recorded: total, types, junk, junk_pct: total ? rnd(100 * junk / total) : 0 };
}
// Customer only checking our rate -> not the rep's missed follow-up (same rule as build_analytics.py)
function isPriceCheck(r) {
  return (r.miss || []).includes("no_follow_up_fixed") && ["callback", "unclear", "not_interested"].includes(r.out)
    && (r.beh || []).some((b) => b === "price_shopper" || b === "comparing_quotes") ? 1 : 0;
}
function aggregate(all) {
  const recs = all.filter((r) => !r.t), v2 = recs.filter((r) => r.v >= 2), total = recs.length;
  const sent = counter(), intent = counter(), outc = counter(), urg = counter();
  const prod = counter(), obj = counter(), comp = counter(), seg = counter(), reg = counter();
  const segWin = counter(), objWin = counter(), byweek = new Map();
  let pb = 0;
  for (const r of recs) {
    const won = r.out === "order" || r.out === "interested" ? 1 : 0;
    sent.add(r.sen || "neutral"); intent.add(r.int || "other"); outc.add(r.out || "unclear"); urg.add(r.urg || "unknown");
    for (const p of r.p || []) prod.add(p);
    for (const o of r.ob || []) { obj.add(o); objWin.add(o, won); }
    for (const c of r.c || []) comp.add(c);
    const st = r.seg || "unknown"; seg.add(st); segWin.add(st, won);
    if (r.reg) reg.add(r.reg);
    if (r.pb) pb++;
    if (r.d) {
      const wk = weekOf(r.d); if (!byweek.has(wk)) byweek.set(wk, counter());
      const w = byweek.get(wk); w.add(r.sen || "neutral"); w.add("total");
      if (r.out === "order") w.add("orders"); if (won) w.add("won");
    }
  }
  const sat = counter(), prc = counter(), beh = counter(), need = counter(), miss = counter(), satN = counter(), satW = counter();
  let priceCheck = 0;
  for (const r of v2) {
    const won = r.out === "order" || r.out === "interested" ? 1 : 0;
    sat.add(r.sat || "unknown"); prc.add(r.pr || "not_discussed");
    const pc = isPriceCheck(r);
    priceCheck += pc;
    for (const b of r.beh || []) beh.add(b); for (const n of r.need || []) need.add(n);
    for (const m of r.miss || []) if (!(pc && m === "no_follow_up_fixed")) miss.add(m);
    satN.add(r.sat || "unknown"); satW.add(r.sat || "unknown", won);
  }
  const top = (m) => most(m, TOP_N).map(([name, count]) => ({ name, count }));
  const all_ = (m) => most(m).map(([name, count]) => ({ name, count }));
  const pick = (m, keys) => { const o = {}; for (const k of keys) if (m.get(k)) o[k] = m.get(k); return o; };
  const rate = (tot, win) => most(tot).filter(([, n]) => n >= 5).map(([name, n]) => ({ name, calls: n, win_pct: rnd(100 * (win.get(name) || 0) / n) }));
  return {
    schema: 2, total_calls: total, v2_calls: v2.length,
    sentiment: { positive: sent.get("positive") || 0, neutral: sent.get("neutral") || 0, negative: sent.get("negative") || 0 },
    sentiment_by_week: [...byweek.keys()].sort().map((wk) => { const c = byweek.get(wk);
      return { week: wk, positive: c.get("positive") || 0, neutral: c.get("neutral") || 0, negative: c.get("negative") || 0,
               total: c.get("total") || 0, orders: c.get("orders") || 0, won: c.get("won") || 0 }; }),
    intent: pick(intent, ["price_enquiry", "product_info", "order", "delivery_status", "complaint", "follow_up", "other"]),
    outcomes: pick(outc, ["interested", "callback", "order", "not_interested", "unclear"]),
    urgency: pick(urg, ["high", "medium", "low", "unknown"]),
    top_products: top(prod), top_objections: top(obj), competitors: top(comp), segments: all_(seg), regions: top(reg),
    price_blocker_pct: total ? rnd(100 * pb / total) : 0,
    order_pct: total ? rnd(100 * (outc.get("order") || 0) / total) : 0,
    call_satisfaction: pick(sat, ["satisfied", "neutral", "dissatisfied", "unknown"]),
    price_reaction: pick(prc, ["accepted", "negotiating", "too_high", "not_discussed"]),
    behaviour: all_(beh), needs: all_(need), rep_missed: all_(miss), price_check: priceCheck,
    win_by_segment: rate(seg, segWin), win_by_objection: rate(obj, objWin),
    win_by_satisfaction: most(satN).filter(([, n]) => n >= 5).map(([name, n]) => ({ name, calls: n, win_pct: rnd(100 * (satW.get(name) || 0) / n) })),
  };
}
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));

const INTENT = [                                   // intent is not in the per-call digest; match on the summary
  ["complaint", /complain|damage|defect|wrong (size|material)|short(age)? supply|rust/i],
  ["delivery_status", /deliver|dispatch|vehicle|lorry|truck|eta|reach(ed)?/i],
  ["follow_up", /follow.?up|following up|reminded|called back/i],
  ["price_enquiry", /price|rate|quot|cost|per (kg|mt|ton)/i],
  ["product_info", /availab|size|thickness|spec|grade|stock/i],
];
const good = (s) => s && s.length >= 40 && s.length <= 220;

function build(company, rep, agg, from, to) {
  const a = agg || DATA[company];
  const calls = (CALLS[company] || []).filter((c) => (!from || c.d >= from) && (!to || c.d <= to));
  const cand = {};                                // up to 6 candidates per field, well-sized summaries first
  const put = (k, c) => { const l = cand[k] || (cand[k] = []); if (l.length < 6 && !l.includes(c.s)) l.push(c.s); };
  const comps = (a.competitors || []).map((x) => x.name);
  const regs = (a.regions || []).map((x) => x.name);
  for (const c of calls) {                        // newest first in the digest
    if (!c.s || (rep && c.rep !== rep)) continue;
    put("out:" + c.out, c); put("sen:" + c.sen, c); put("sat:" + c.sat, c);
    put("pr:" + c.pr, c); put("seg:" + (c.seg || "unknown"), c);
    if (c.out === "order" || c.out === "interested") put("out:won", c);
    for (const k of ["p", "ob", "need", "beh", "miss"]) for (const v of c[k] || []) if (v !== "none") put(k + ":" + v, c);
    if ((c.ob || []).includes("price_high")) put("blocker", c);
    if (c.reg) { const r = regs.find((n) => n.toLowerCase() === c.reg.toLowerCase()); put("reg:" + (r || c.reg), c); }
    for (const n of comps) if (new RegExp("\\b" + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(c.s)) put("comp:" + n, c);
    if (c.out === "order") put("int:order", c);
    const it = INTENT.find((x) => x[1].test(c.s)); put("int:" + (it ? it[0] : "other"), c);
  }
  // Give each field its own call where possible, so one call doesn't repeat all over the page.
  const ex = {}, used = new Set();
  for (const k of Object.keys(cand).sort((x, y) => cand[x].length - cand[y].length)) {
    const l = cand[k].slice().sort((x, y) => good(y) - good(x));
    ex[k] = l.find((t) => !used.has(t)) || l[0];
    used.add(ex[k]);
  }
  return ex;
}

// "Loyalty beyond price" written for a commodity trading business: the price is set by the market every day, so loyalty
// comes from rate transparency, price booking, assured stock, processing, documents, volume rebates, credit and delivery.
// Counts are read live from the call data, so the "Why" lines stay current after every daily run (this replaces the
// generic ideas the daily job writes).
function commodityLoyalty(a, company) {
  const n = (list, k) => { const x = (Array.isArray(list) ? list : []).find(i => i.name === k); return x ? x.count : 0; };
  const nd = k => n(a.needs, k), bh = k => n(a.behaviour, k), ob = k => n(a.top_objections, k);
  const it = (a.intent || {}).price_enquiry || 0;
  const crayon = company === "crayon";
  const prod = crayon ? "colour-coated / GI sheets, coils and screws" : "TMT, plates, structurals and coils";
  return [
    { title: "Daily rate card on WhatsApp",
      how: `Send repeat and bulk buyers one rate card for ${prod} at a fixed time every morning, with today's ready stock. Rates move daily, so the buyer who already has our rate calls us first instead of collecting quotes.`,
      why: `${it} calls were price enquiries, ${nd("regular_updates")} customers asked to be kept updated and ${bh("price_shopper")} were shopping on price; a dependable daily rate makes us the reference price.` },
    { title: "Price booking (rate lock) against advance",
      how: "Let regular buyers book a quantity at today's rate with an advance and lift it within an agreed period (e.g. 7–15 days). It protects them from a market rise without us cutting the price.",
      why: `Price was "too high" in ${ob("price_high")} calls and ${bh("comparing_quotes")} customers were comparing quotes; in a rising market a booked rate is worth more to them than a small discount.` },
    { title: "Assured stock for regular buyers",
      how: `Agree a monthly quantity with each regular buyer and keep it reserved from incoming lots${crayon ? " (popular colours and thicknesses)" : " (their regular sizes and grades)"}; tell them a day ahead if a size is short and offer the nearest alternative.`,
      why: `Stock availability was a top need (${nd("stock_availability")}) and a lost-sale reason in ${ob("stock_availability")} calls; ${nd("consistent_supply")} customers asked for consistent supply.` },
    { title: crayon ? "Cut-to-length and accessories ready with the order" : "Processing at a fixed, published rate",
      how: crayon ? "Roll-form and cut sheets to the customer's lengths with matching screws, ridges and flashing in one dispatch, so the order is ready to fix on site." : "Offer cutting / cut-to-size / CTL at a fixed per-MT rate shown on every quotation, done in-house in a committed time, so the steel arrives ready to use.",
      why: `${nd("cutting_processing")} customers needed cutting or processing and ${nd("technical_advice")} wanted technical advice; on a commodity, ready-to-use material is what a trader alone cannot give.` },
    { title: crayon ? "Brand warranty and invoice papers with every order" : "Test certificate with every invoice",
      how: crayon ? "Send the brand warranty / test certificate and the invoice on WhatsApp the day the material is dispatched, without the customer having to ask." : "Send the Material Test Certificate (heat number, grade) with every invoice on WhatsApp and mail automatically, so quality is never a question for regular buyers.",
      why: `Quality doubts came up in ${ob("quality_doubt")} calls and ${nd(crayon ? "quality_assurance" : "test_certificate")} customers asked for ${crayon ? "quality assurance" : "test certificates"}.` },
    { title: "Monthly volume rebate (per MT lifted)",
      how: "Give regular buyers a small rebate credited on lifting slabs every month or quarter, instead of negotiating the rate down call by call. They earn by staying, not by bargaining.",
      why: `${bh("bulk_buyer")} bulk and ${bh("repeat_buyer")} repeat buyers, but only ${bh("loyal_to_us")} said they stay loyal to us; a slab rebate rewards continued buying.` },
    { title: "Credit line for consistent payers",
      how: "Fix a credit limit and days for customers with a clean payment record and keep it steady; review it every quarter against their payments.",
      why: `${bh("needs_credit")} customers needed credit and credit terms blocked ${ob("credit_terms")} calls; dependable credit keeps a good customer from moving for a small price difference.` },
    { title: "Committed dispatch time",
      how: "Promise a dispatch time on every order (e.g. same day before 2 pm, next morning after) with the vehicle number on WhatsApp, and keep to it.",
      why: `${nd("fast_delivery")} customers needed fast delivery and delivery time lost ${ob("delivery_time")} calls; when the price is the same everywhere, the faster reliable supplier wins.` }
  ];
}

function factsInfo(company) {
  const f = FACTS[company] || {}, rows = f.rows || [];
  return { full: !!f.full, first: rows.length ? rows[0].d : "", last: rows.length ? rows[rows.length - 1].d : "" };
}

const CACHE = {};
function payload(company) {
  if (CACHE[company]) return CACHE[company];
  const a = DATA[company], fi = factsInfo(company);
  const out = Object.assign({}, a, { examples: build(company, "") });
  if (!out.call_mix && fi.full) out.call_mix = callMix(FACTS[company].rows);
  if (a.recommendations) out.recommendations = Object.assign({}, a.recommendations, { loyalty: commodityLoyalty(a, company) });
  if (a.reps) {
    out.reps = {};
    for (const r of Object.keys(a.reps)) out.reps[r] = Object.assign({}, a.reps[r], { examples: build(company, r) });
    out.rep_list = a.rep_list || Object.keys(a.reps);
  }
  out.range = { from: "", to: "", data_from: fi.first, data_to: fi.last, partial: !fi.full };
  return (CACHE[company] = out);
}

// Same dashboard for a date range, recalculated from the per-call facts. The action plan stays the full-history one.
function rangePayload(company, from, to) {
  const a = DATA[company], fi = factsInfo(company);
  const rows = ((FACTS[company] || {}).rows || []).filter((r) => r.d && (!from || r.d >= from) && (!to || r.d <= to));
  const agg = aggregate(rows);
  const out = Object.assign(agg, {
    company, generated_at: a.generated_at, new_this_run: a.new_this_run,
    recommendations: a.recommendations ? Object.assign({}, a.recommendations, { loyalty: commodityLoyalty(agg, company) }) : null,
    recommendations_at: a.recommendations_at, plan_full_history: true,
    examples: build(company, "", agg, from, to),
  });
  if (fi.full) out.call_mix = callMix(rows);
  if (a.reps) {
    out.reps = {}; out.rep_counts = {}; out.rep_list = a.rep_list || Object.keys(a.reps);
    for (const r of Object.keys(a.reps)) {
      const rr = rows.filter((x) => x.r === r), ra = aggregate(rr);
      Object.assign(ra, { generated_at: a.generated_at, recommendations: a.reps[r].recommendations,
        recommendations_at: a.reps[r].recommendations_at, plan_full_history: true, examples: build(company, r, ra, from, to) });
      if (fi.full) ra.call_mix = callMix(rr);
      out.reps[r] = ra; out.rep_counts[r] = ra.total_calls;
    }
    out.rep_counts.unsorted = agg.total_calls - Object.keys(a.reps).reduce((s, r) => s + out.rep_counts[r], 0);
  }
  out.range = { from, to, data_from: fi.first, data_to: fi.last, partial: !fi.full };
  return out;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const user = await A.requireUser(req, res, { insights: true });   // login + Customer Insights access
  if (!user) return;
  let company = String((req.query && req.query.company) || "crayon").toLowerCase();
  if (!DATA[company]) company = "crayon";
  const q = req.query || {};
  let from = isDay(q.from) ? q.from : "", to = isDay(q.to) ? q.to : "";
  if (from && to && from > to) [from, to] = [to, from];
  res.status(200).json(from || to ? rangePayload(company, from, to) : payload(company));
};
