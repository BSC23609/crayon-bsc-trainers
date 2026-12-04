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

const INTENT = [                                   // intent is not in the per-call digest; match on the summary
  ["complaint", /complain|damage|defect|wrong (size|material)|short(age)? supply|rust/i],
  ["delivery_status", /deliver|dispatch|vehicle|lorry|truck|eta|reach(ed)?/i],
  ["follow_up", /follow.?up|following up|reminded|called back/i],
  ["price_enquiry", /price|rate|quot|cost|per (kg|mt|ton)/i],
  ["product_info", /availab|size|thickness|spec|grade|stock/i],
];
const good = (s) => s && s.length >= 40 && s.length <= 220;

function build(company, rep) {
  const a = DATA[company], calls = CALLS[company] || [];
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

const CACHE = {};
function payload(company) {
  if (CACHE[company]) return CACHE[company];
  const a = DATA[company];
  const out = Object.assign({}, a, { examples: build(company, "") });
  if (a.recommendations) out.recommendations = Object.assign({}, a.recommendations, { loyalty: commodityLoyalty(a, company) });
  if (a.reps) {
    out.reps = {};
    for (const r of Object.keys(a.reps)) out.reps[r] = Object.assign({}, a.reps[r], { examples: build(company, r) });
  }
  return (CACHE[company] = out);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const user = await A.requireUser(req, res, { insights: true });   // login + Customer Insights access
  if (!user) return;
  let company = String((req.query && req.query.company) || "crayon").toLowerCase();
  if (!DATA[company]) company = "crayon";
  res.status(200).json(payload(company));
};
