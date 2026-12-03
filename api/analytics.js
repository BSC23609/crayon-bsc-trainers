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

const CACHE = {};
function payload(company) {
  if (CACHE[company]) return CACHE[company];
  const a = DATA[company];
  const out = Object.assign({}, a, { examples: build(company, "") });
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
