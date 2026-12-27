/* EU GRC Workbench by Iakovos Ellinas (https://iakovosellinas.github.io)
 * © 2026 Iakovos Ellinas. SPDX-License-Identifier: AGPL-3.0-only
 * Keep this attribution in copies and modified versions (AGPL-3.0 s.7(b)). See NOTICE.md. */
/* EU GRC Workbench - application logic. No dependencies, no network calls. */
(function () {
  "use strict";

  var D = window.GRC_DATA;
  var KEY = "eugrc.v1";            // v1.0 single-project key, migrated on first run
  var META_KEY = "eugrc.meta.v1";
  var TEXT_KEY = "eugrc.texts.v1";
  var SRC = window.GRC_SOURCES || { lastRun: null, items: [] };
  var AUTO = { handle: null, state: "off", last: "", name: "", t: null }, CAPTURE = false, OWN = "";

  /* ---------- Helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function uid() { return Math.random().toString(36).slice(2, 10); }
  /* Dates are local calendar days (YYYY-MM-DD), not UTC. */
  function ymd(x) { var p2 = function (n) { return (n < 10 ? "0" : "") + n; }; return x.getFullYear() + "-" + p2(x.getMonth() + 1) + "-" + p2(x.getDate()); }
  function today() { return ymd(new Date()); }
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, 2200);
  }
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function pKey(id) { return "eugrc.p." + id; }
  /* Change history (1.22): the status of each ISO control and your assessment of each requirement, compared at every save. */
  function histState(st) {
    var m = {};
    Object.keys(st.controls || {}).forEach(function (id) { var c = st.controls[id]; m[id] = c.applicable === false ? "na" : c.status || "none"; });
    Object.keys(st.reqs || {}).forEach(function (id) { if (st.reqs[id].status) m[id] = st.reqs[id].status; });
    return m;
  }
  function trackHistory(st) {
    if (!st.hist || typeof st.hist !== "object") st.hist = {};
    var now = histState(st), old = st.histBase || {}, t = new Date(), p2 = function (n) { return (n < 10 ? "0" : "") + n; };
    var d = ymd(t) + " " + p2(t.getHours()) + ":" + p2(t.getMinutes());
    Object.keys(Object.assign({}, old, now)).forEach(function (id) {
      var a = old[id] || "", b = now[id] || "";
      if (a === b || (!a && b === "none") || (a === "none" && !b)) return;
      var hl = st.hist[id] = st.hist[id] || [], last = hl[hl.length - 1];
      if (last && last.d === d && last.t === a) { last.t = b; if (last.f === b) hl.pop(); }   // several changes in the same minute count as one
      else hl.push({ d: d, f: a, t: b });
      if (hl.length > 50) hl.splice(0, hl.length - 50);
    });
    st.histBase = now;
  }
  function save() {
    try { trackHistory(S); } catch (e) { /* history is a convenience; never block saving */ }
    try { localStorage.setItem(pKey(META.active), JSON.stringify(S)); }
    catch (e) { toast("Could not save in this browser. Export a backup from Reports."); }
    if (typeof autoWrite === "function") autoWrite();
  }
  function saveMeta() { try { localStorage.setItem(META_KEY, JSON.stringify(META)); } catch (e) { /* storage unavailable */ } if (typeof autoWrite === "function") autoWrite(); }
  function saveTexts() {
    try { localStorage.setItem(TEXT_KEY, JSON.stringify(TX)); } catch (e) { toast("Could not store the texts in this browser."); }
  }

  /* ---------- State ---------- */
  /* Voluntary frameworks start switched off, in new projects and in projects saved before they were added. */
  var OPTIN = { soc2: true, csf: true };
  /* 1.31/1.32: internal audits (ISO 27001, ISO 42001). Defined here because normalize() runs before the audit view code. */
  var AU_RES = ["c", "ofi", "minor", "major", "na"];
  var AU_FTYPE = ["major", "minor", "ofi"];
  var AU_FST = ["Open", "Action planned", "Awaiting verification", "Closed"];
  var AU_META = [["title", 200], ["objectives", 2000], ["scope", 2000], ["criteria", 2000], ["method", 2000], ["lead", 120], ["team", 400], ["auditees", 400], ["cls", 40], ["summary", 4000]];
  var AU_FTXT = [["stmt", 4000], ["evid", 4000], ["corr", 2000], ["cause", 2000], ["action", 2000], ["owner", 120], ["verBy", 120], ["verNote", 2000]];
  var AU_DATE = /^\d{4}-\d{2}-\d{2}$/;
  function normAudit(a, std) {
    a = a && typeof a === "object" && !Array.isArray(a) ? a : {};
    var is27 = std === "iso27001";
    var chk = Object.create(null), items = Object.create(null), seen = Object.create(null);
    var s = function (v, n) { return typeof v === "string" ? v.slice(0, n) : ""; };
    var dt = function (v) { return typeof v === "string" && AU_DATE.test(v) ? v : ""; };
    (((is27 ? D.audit27 : D.audit42) || {}).checks || []).forEach(function (c) { chk[c.id] = 1; });
    ((is27 ? D.iso27001 : (D.requirements || {}).iso42001) || []).forEach(function (c) { items[c.id] = 1; });
    var m = a.meta && typeof a.meta === "object" && !Array.isArray(a.meta) ? a.meta : {}, meta = {};
    AU_META.forEach(function (k) { meta[k[0]] = s(m[k[0]], k[1]); });
    meta.from = dt(m.from); meta.to = dt(m.to); meta.indep = m.indep === true;
    var ai = a.ans && typeof a.ans === "object" && !Array.isArray(a.ans) ? a.ans : {}, ans = {};
    Object.keys(ai).forEach(function (k) {
      var v = ai[k]; if (!chk[k] || !v || typeof v !== "object") return;
      var o = { r: AU_RES.indexOf(v.r) >= 0 ? v.r : "", ev: s(v.ev, 4000) };
      if (o.r || o.ev) ans[k] = o;
    });
    var seq = Number(a.seq) > 0 && Number(a.seq) < 10000 ? Math.floor(Number(a.seq)) : 0;
    var findings = (Array.isArray(a.findings) ? a.findings : []).filter(function (f) {
      if (!f || typeof f !== "object" || typeof f.id !== "string" || !/^[a-z0-9]{1,16}$/i.test(f.id) || seen[f.id]) return false;
      seen[f.id] = 1; return true;
    }).slice(0, 1000).map(function (f) {
      var o = { id: f.id };
      AU_FTXT.forEach(function (k) { o[k[0]] = s(f[k[0]], k[1]); });
      o.type = AU_FTYPE.indexOf(f.type) >= 0 ? f.type : "minor";
      o.status = AU_FST.indexOf(f.status) >= 0 ? f.status : "Open";
      o.eff = f.eff === "yes" || f.eff === "no" ? f.eff : "";
      o.chk = typeof f.chk === "string" && chk[f.chk] ? f.chk : "";
      o.items = (Array.isArray(f.items) ? f.items : []).filter(function (x, i, l) { return typeof x === "string" && items[x] && l.indexOf(x) === i; }).slice(0, 20);
      ["raised", "due", "verDate", "closed"].forEach(function (k) { o[k] = dt(f[k]); });
      o.act = typeof f.act === "string" && /^[a-z0-9]{1,16}$/i.test(f.act) ? f.act : "";
      o.ref = typeof f.ref === "string" && /^F-\d{1,4}$/.test(f.ref) ? f.ref : "";
      var n = o.ref ? Number(o.ref.slice(2)) : 0; if (n > seq) seq = n;
      return o;
    });
    var refs = Object.create(null);
    findings.forEach(function (f) { if (f.ref && refs[f.ref]) f.ref = ""; if (f.ref) refs[f.ref] = 1; });
    findings.forEach(function (f) { if (!f.ref && seq < 9999) { seq++; f.ref = "F-" + ("00" + seq).slice(-3); } });
    return { meta: meta, ans: ans, findings: findings, seq: seq };
  }
  function allOn() { var e = {}; D.frameworks.forEach(function (f) { e[f.id] = !OPTIN[f.id]; }); return e; }
  function blank() {
    return { org: "", scope: "", enabled: allOn(), settings: { reviewMonths: 12 }, controls: {}, reqs: {}, risks: [], assets: [], evidence: [], actions: [], aiSystems: [], suppliers: [], incidents: [], audits: { iso27001: normAudit(null, "iso27001"), iso42001: normAudit(null, "iso42001") }, kpis: {}, hist: {}, histBase: {}, savedAt: null };
  }
  function normalize(st) {
    st = st && typeof st === "object" ? st : blank();
    ["controls", "reqs", "kpis"].forEach(function (k) { if (!st[k] || typeof st[k] !== "object" || Array.isArray(st[k])) st[k] = {}; });
    ["risks", "assets", "evidence", "actions", "aiSystems", "suppliers", "incidents"].forEach(function (k) { if (!Array.isArray(st[k])) st[k] = []; st[k] = st[k].filter(function (x) { return x && typeof x === "object"; }); });
    /* 1.28: what changed since the last reviewed data version */
    if (st.seen && (typeof st.seen !== "object" || typeof st.seen.ver !== "string" || !st.seen.sig || typeof st.seen.sig !== "object" || !st.seen.cov || typeof st.seen.cov !== "object")) delete st.seen;
    /* 1.27: suppliers, incidents, document fields */
    var strs = function (x, ks) { ks.forEach(function (k) { x[k] = x[k] == null ? "" : String(x[k]); }); };
    st.suppliers = st.suppliers.filter(function (x) { return x.id; });
    st.suppliers.forEach(function (x) { x.id = String(x.id); strs(x, ["service", "critical", "tier", "functions", "data", "location", "sub", "cStart", "cEnd", "exit", "owner", "assessed", "notes"]); if (["Low", "Medium", "High"].indexOf(x.tier) < 0) x.tier = ""; if (["yes", "no", "unsure"].indexOf(x.ai) < 0) x.ai = ""; if (["yes", "no"].indexOf(x.critical) < 0) x.critical = ""; });
    st.suppliers.forEach(function (x) { x.name = String(x.name || "Supplier"); ["ict", "processor", "other", "dpa"].forEach(function (k) { x[k] = x[k] === true; }); if ([1, 3, 6, 12, 24, 36].indexOf(Number(x.cad)) < 0) x.cad = 12; else x.cad = Number(x.cad); });
    st.incidents = st.incidents.filter(function (x) { return x.id; });
    st.incidents.forEach(function (x) {
      x.id = String(x.id); strs(x, ["owner", "impact", "cause", "lessons", "notes"]); if (["Open", "Contained", "Closed"].indexOf(x.status) < 0) x.status = "Open";
      x.title = String(x.title || "Incident");
      var r = x.regs && typeof x.regs === "object" ? x.regs : {}; x.regs = {}; ["nis2", "dora", "gdpr"].forEach(function (k) { if (r[k] === true) x.regs[k] = true; });
      var sn = x.sent && typeof x.sent === "object" ? x.sent : {}; x.sent = {}; Object.keys(sn).forEach(function (k) { if (/^(nis2ew|nis2n|nis2f|dorai|doram|doraf|gdprsa|gdprds)$/.test(k) && typeof sn[k] === "string") x.sent[k] = sn[k].slice(0, 16); });
      ["aware", "classified"].forEach(function (k) { x[k] = typeof x[k] === "string" ? x[k].slice(0, 16) : ""; });
    });
    st.aiSystems = st.aiSystems.filter(function (x) { return x && typeof x === "object" && x.id; });
    /* framework profiles: only known keys and fields, string values */
    var pin = st.profile && typeof st.profile === "object" ? st.profile : {}; st.profile = {};
    Object.keys(D.profiles || {}).forEach(function (k) {
      var src = pin[k] && typeof pin[k] === "object" ? pin[k] : {}, out = {};
      D.profiles[k].fields.forEach(function (f) { var v = src[f.id]; if (typeof v === "string" && f.options.some(function (o) { return o[0] === v; })) out[f.id] = v; });
      st.profile[k] = out;
    });
    st.aiSystems.forEach(function (x) {
      ["roles", "prohib", "transp"].forEach(function (k) { if (!Array.isArray(x[k])) x[k] = []; });
      if (!x.impact || typeof x.impact !== "object") x.impact = {};
      x.name = String(x.name || "AI system");
      if (["informs", "recommends", "acts"].indexOf(x.autonomy) < 0) x.autonomy = "";
    });
    if (!st.settings || typeof st.settings !== "object") st.settings = {};
    if (!(Number(st.settings.reviewMonths) > 0)) st.settings.reviewMonths = 12;
    Object.keys(st.controls).forEach(function (k) { var c = st.controls[k]; if (c && typeof c === "object" && c.evChk != null) { if (Array.isArray(c.evChk)) c.evChk = c.evChk.filter(function (x) { return typeof x === "string"; }).slice(0, 20); else delete c.evChk; } });
    st.evidence.forEach(function (e) { if (!Array.isArray(e.docs)) delete e.docs; else { e.docs = e.docs.filter(function (x) { return typeof x === "string"; }); /* 1.37: the single ISO 42001 clause 9 line became three */ if (e.docs.indexOf("iso42001:eval") >= 0) e.docs = e.docs.filter(function (x) { return x !== "iso42001:eval"; }).concat(["iso42001:monitor", "iso42001:audit", "iso42001:mr"].filter(function (x) { return e.docs.indexOf(x) < 0; })); } ["version", "approvedBy", "approved"].forEach(function (k) { if (e[k] != null && typeof e[k] !== "string") e[k] = String(e[k]); }); if (e.kind != null && ["Policy", "Procedure", "Plan", "Standard", "Record", "Report", "Contract", "Other"].indexOf(e.kind) < 0) delete e.kind; });
    st.evidence.forEach(function (e) { if (!Array.isArray(e.items)) e.items = []; if (e.cad != null && [1, 3, 6, 12, 24, 36].indexOf(Number(e.cad)) < 0) delete e.cad; else if (e.cad != null) e.cad = Number(e.cad); });
    if (!st.enabled || typeof st.enabled !== "object") st.enabled = allOn();
    D.frameworks.forEach(function (f) { if (typeof st.enabled[f.id] !== "boolean") st.enabled[f.id] = !OPTIN[f.id]; });
    if (st.enabled.iso27001 === false && st.enabled.iso42001 === false) st.enabled.iso27001 = true;
    if (st.cat !== "sec" && st.cat !== "ai") st.cat = "sec";
    st.org = String(st.org || ""); st.scope = String(st.scope || "");
    /* 1.32: one audit per standard; the 1.31 ISO 42001 audit moves into audits.iso42001. */
    var aus = st.audits && typeof st.audits === "object" && !Array.isArray(st.audits) ? st.audits : {};
    st.audits = { iso27001: normAudit(aus.iso27001, "iso27001"), iso42001: normAudit(aus.iso42001 || st.audit, "iso42001") };
    delete st.audit;
    st.auStd = st.auStd === "iso42001" ? "iso42001" : "iso27001";
    st.mode = st.mode === "audit" ? "audit" : "";
    if (!st.quest || typeof st.quest !== "object" || Array.isArray(st.quest)) st.quest = {};
    /* 1.19: one question per control. Answers to the old grouped ISO questions move to each control's own question. */
    var LQ = D.legacyQ || {}, W = { impl: "yes", prog: "partly", none: "no", na: "na" };
    Object.keys(LQ).forEach(function (oid) {
      var o = st.quest[oid]; if (!o) return;
      LQ[oid].forEach(function (c) {
        var nid = (oid.indexOf("ai-q-") === 0 ? "i42-" : "i27-") + c;
        if (st.quest[nid] && st.quest[nid].a) return;
        var n = {}; ["doc", "owner", "when", "gap", "note", "date", "reused"].forEach(function (k) { if (o[k]) n[k] = o[k]; });
        if (o.pre && o.pre[c]) n.pre = {}, n.pre[c] = o.pre[c];
        if (o.a) n.a = o.a === "partly" ? (W[(o.per || {})[c] || (o.pre || {})[c] || "prog"] || "partly") : o.a;
        /* The old "what is missing" text fits only an item that is still Partial or No. */
        if (o.a === "partly" && n.a !== "partly" && n.a !== "no") delete n.gap;
        if (n.a === "partly") n.gap = n.gap || "Carried over from the earlier grouped question: say what is missing for this control.";
        if (n.a === "na" && !n.gap) n.gap = "Carried over from the earlier grouped question: confirm why this control does not apply.";
        if (Object.keys(n).length) st.quest[nid] = n;
      });
      delete st.quest[oid];
    });
    /* 1.20: framework questions that covered several articles now have one question per article.
       Each old question is carried over once per project (st.migFw), so a question that still exists is never copied again. */
    var LF = D.legacyFwQ || {}, FWIDS = {}, FWQ = {};
    if (!st.migFw || typeof st.migFw !== "object" || Array.isArray(st.migFw)) st.migFw = {};
    Object.keys(D.fwQuestions || {}).forEach(function (k) { D.fwQuestions[k].forEach(function (q) { FWIDS[q.id] = 1; FWQ[q.id] = q; }); });
    Object.keys(LF).forEach(function (oid) {
      if (st.migFw[oid]) return; st.migFw[oid] = 1;
      var o = st.quest[oid]; if (!o) return;
      Object.keys(LF[oid]).forEach(function (c) {
        var nid = LF[oid][c];
        if (st.quest[nid] && st.quest[nid].a) return;
        var n = {}; ["doc", "owner", "when", "gap", "note", "date", "reused"].forEach(function (k) { if (o[k]) n[k] = o[k]; });
        if (o.pre && o.pre[c]) { n.pre = {}; n.pre[c] = o.pre[c]; }
        if (o.a) n.a = o.a === "partly" ? (W[(o.per || {})[c] || (o.pre || {})[c] || "prog"] || "partly") : o.a;
        if (o.a === "partly" && n.a !== "partly" && n.a !== "no") delete n.gap;
        if (n.a === "partly") n.gap = n.gap || "Carried over from the earlier combined question: say what is missing for this article.";
        if (n.a === "na" && !n.gap) n.gap = "Carried over from the earlier combined question: confirm why this article does not apply.";
        if (Object.keys(n).length) st.quest[nid] = Object.assign(n, st.quest[nid] || {});
      });
      if (!FWIDS[oid]) { delete st.quest[oid]; return; }
      /* The question stays for its other articles: recompute a Partial answer from the statuses set for those articles. */
      var left = FWQ[oid].items;
      if (o.a === "partly" && o.per) {
        var vs = left.map(function (c) { return o.per[c] || (o.pre || {})[c] || "prog"; });
        var all = function (v) { return vs.every(function (x) { return x === v; }); };
        var na2 = all("impl") ? "yes" : all("none") ? "no" : all("na") ? "na" : "partly";
        if (na2 !== "partly") { o.a = na2; if (na2 !== "no") delete o.gap; if (na2 === "na") o.gap = "Carried over from the earlier combined question: confirm why this article does not apply."; }
      }
      Object.keys(LF[oid]).forEach(function (c) { if (o.per) delete o.per[c]; if (o.pre) delete o.pre[c]; });
      if (left.length < 2) { delete o.per; }
    });
    if (!Array.isArray(st.snapshots)) st.snapshots = [];
    if (!st.hist || typeof st.hist !== "object" || Array.isArray(st.hist)) st.hist = {};
    if (!st.histBase || typeof st.histBase !== "object") st.histBase = histState(st);   // start of the history: today's statuses
    if (!st.reported || typeof st.reported !== "object" || Array.isArray(st.reported)) st.reported = {};
    /* 1.23: maturity, sign-off, assessment rounds, residual risk, audit-ready answers */
    ["maturity", "signoff", "rounds", "roundDue", "miles"].forEach(function (k) { if (!st[k] || typeof st[k] !== "object" || Array.isArray(st[k])) st[k] = {}; });
    /* 1.26: milestones per framework, { fw: { key: { d: "YYYY-MM-DD", done: true } } } */
    Object.keys(st.miles).forEach(function (fw) {
      var m = st.miles[fw];
      if (!FW[fw] || !m || typeof m !== "object" || Array.isArray(m)) { delete st.miles[fw]; return; }
      var keys = milesOf(fw).map(function (x) { return x[0]; });
      Object.keys(m).forEach(function (k) {
        var x = m[k]; if (keys.indexOf(k) < 0 || !x || typeof x !== "object") { delete m[k]; return; }
        var o = {}; if (/^\d{4}-\d{2}-\d{2}$/.test(String(x.d || ""))) o.d = String(x.d); if (x.done === true) o.done = true;
        if (Object.keys(o).length) m[k] = o; else delete m[k];
      });
      if (!Object.keys(m).length) delete st.miles[fw];
    });
    Object.keys(st.maturity).forEach(function (fw) {
      var m = st.maturity[fw]; if (!m || typeof m !== "object" || Array.isArray(m)) { delete st.maturity[fw]; return; }
      Object.keys(m).forEach(function (g) { var x = m[g]; if (!x || typeof x !== "object") { delete m[g]; return; } ["c", "t"].forEach(function (k) { if (!(typeof x[k] === "number" && x[k] >= 0 && x[k] <= 5 && x[k] === Math.round(x[k]))) delete x[k]; }); if (!Object.keys(x).length) delete m[g]; });
    });
    Object.keys(st.signoff).forEach(function (fw) { var o = st.signoff[fw]; if (!o || typeof o !== "object") { delete st.signoff[fw]; return; } ["prep", "prepDate", "rev", "revDate", "status"].forEach(function (k) { if (o[k] != null) o[k] = String(o[k]).slice(0, 120); }); if (o.status && ["Draft", "Reviewed", "Final"].indexOf(o.status) < 0) o.status = "Draft"; if (o.snap && (typeof o.snap !== "object" || !o.snap.cov || typeof o.snap.cov !== "object" || typeof o.snap.h !== "string")) delete o.snap; });
    /* Until 1.22 one "Prepared by" served every report: carry it over once to each framework. */
    if (!st.signMig) { var pp = String(st.settings.preparer || "").slice(0, 120); if (pp) D.frameworks.forEach(function (f) { if (!st.signoff[f.id]) st.signoff[f.id] = { prep: pp, status: "Draft" }; }); st.signMig = 1; }
    Object.keys(st.rounds).forEach(function (fw) { if (!Array.isArray(st.rounds[fw])) delete st.rounds[fw]; else st.rounds[fw] = st.rounds[fw].filter(function (r) { return r && typeof r === "object" && r.id && r.cov && typeof r.cov === "object" && r.sum && typeof r.sum === "object"; }).map(function (r) {
      if (!r.quest || typeof r.quest !== "object") r.quest = {}; r.date = String(r.date || "").slice(0, 10); r.label = String(r.label || "").slice(0, 80); r.score = Number(r.score) || 0; r.id = String(r.id);
      ["covered", "partial", "gap", "na", "total"].forEach(function (k) { r.sum[k] = Number(r.sum[k]) || 0; });
      Object.keys(r.cov).forEach(function (id) { if (["covered", "partial", "gap", "na"].indexOf(r.cov[id]) < 0) delete r.cov[id]; });
      return r; }); });
    Object.keys(st.roundDue).forEach(function (fw) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(st.roundDue[fw]))) delete st.roundDue[fw]; });
    st.risks.forEach(function (r) { ["rlik", "rimp"].forEach(function (k) { if (r[k] == null || r[k] === "") { delete r[k]; return; } var v = Number(r[k]); if (v >= 1 && v <= 5 && v === Math.round(v)) r[k] = v; else delete r[k]; }); });
    st.settings.strict = st.settings.strict === true;
    st.settings.supFocus = st.settings.supFocus !== false;
    try { qRulesAll(st); } catch (e) { /* rules are a convenience */ }
    return st;
  }
  var META = load(META_KEY, null);
  if (!META || !Array.isArray(META.projects) || !META.projects.length) {
    var legacy = load(KEY, null), pid = uid();
    META = { projects: [{ id: pid, name: legacy && legacy.org ? legacy.org : "My organisation" }], active: pid, seen: legacy ? "1.0.0" : null };
    if (legacy) { try { localStorage.setItem(pKey(pid), JSON.stringify(legacy)); } catch (e) { /* ignore */ } }
    saveMeta();
  }
  if (!META.projects.some(function (p) { return p.id === META.active; })) META.active = META.projects[0].id;
  var S = normalize(load(pKey(META.active), null));
  var TX = load(TEXT_KEY, {}) || {};
  function on(fw) { return S.enabled ? S.enabled[fw] !== false : fw === "iso27001"; }
  /* Categories: Security (anchor ISO 27001) and AI governance (anchor ISO 42001). */
  var CAT = {}; D.categories.forEach(function (c) { CAT[c.id] = c; });
  function catOn(c) { return !!CAT[c] && on(CAT[c].hub); }
  function catList() { return D.categories.filter(function (c) { return catOn(c.id); }); }
  function curCat() { if (S.cat && catOn(S.cat)) return S.cat; var l = catList(); return l.length ? l[0].id : "sec"; }
  function inCat(fw, c) { return CAT[c].hub === fw || CAT[c].frameworks.indexOf(fw) >= 0; }
  function vis(fw) { return on(fw) && D.categories.some(function (c) { return catOn(c.id) && inCat(fw, c.id); }); }
  function catFws(c, withHub) {
    return (withHub ? [CAT[c].hub] : []).concat(CAT[c].frameworks).filter(function (f) { return f !== CAT[c].hub || withHub; })
      .filter(function (f) { return FW[f] && on(f) && catOn(c); }).map(function (f) { return FW[f]; });
  }
  function primaryCat(fw) { var l = catList().filter(function (c) { return inCat(fw, c.id); }); return l.length ? l[0].id : "sec"; }
  function onList() { return D.frameworks.filter(function (f) { return vis(f.id); }); }
  function byCat() {
    return catList().map(function (c) { return { cat: c, fws: catFws(c.id, true).filter(function (f) { return primaryCat(f.id) === c.id; }) }; })
      .filter(function (g) { return g.fws.length; });
  }
  function projName() { var p = META.projects.filter(function (x) { return x.id === META.active; })[0]; return p ? p.name : ""; }
  function switchProject(id) {
    closePanel(); META.active = id; saveMeta(); S = normalize(load(pKey(id), null)); autoSnapshot(); render(current); renderProjects();
  }
  function addProject(name, state) {
    var id = uid(); META.projects.push({ id: id, name: name });
    try { localStorage.setItem(pKey(id), JSON.stringify(state)); } catch (e) { META.projects.pop(); toast("Could not save in this browser"); return; }
    saveMeta(); switchProject(id); toast("Project created");
  }
  function renderProjects() {
    var sel = $("#projSel"); if (!sel) return;
    sel.innerHTML = '<optgroup label="Open project">' + META.projects.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === META.active ? " selected" : "") + '>' + esc(p.name) + '</option>'; }).join("") + '</optgroup>' +
      '<optgroup label="Projects"><option value="__new">+ New project...</option><option value="__manage">Manage projects...</option></optgroup>';
  }

  /* ---------- Indexes ---------- */
  var FW = {}; D.frameworks.forEach(function (f) { FW[f.id] = f; });
  var ISO = {}; D.iso27001.forEach(function (c) { ISO[c.id] = c; });
  var REQ = {};         // req id -> {fw, item}
  Object.keys(D.requirements).forEach(function (fw) {
    D.requirements[fw].forEach(function (r) { REQ[r.id] = { fw: fw, item: r }; });
  });
  /* Supervisory focus (1.24.0): requirement id -> findings published by supervisors (indicative, never changes scores). */
  var SF = {}, SFD = D.supFocus || { sources: {}, findings: [] };
  SFD.findings.forEach(function (f) {
    if (!SFD.sources[f.src]) { console.warn("Unknown supervisory source:", f.src); return; }
    f.items.forEach(function (rid) { if (!REQ[rid]) { console.warn("Unknown requirement in supFocus:", rid); return; } (SF[rid] = SF[rid] || []).push(f); });
  });
  /* Newest publication first. */
  Object.keys(SF).forEach(function (rid) { SF[rid].sort(function (a, b) { return SFD.sources[b.src].date < SFD.sources[a.src].date ? -1 : SFD.sources[b.src].date > SFD.sources[a.src].date ? 1 : 0; }); });
  function sfOn() { return !S || !S.settings || S.settings.supFocus !== false; }
  function sfOf(rid) { return sfOn() && SF[rid] ? SF[rid] : []; }
  function sfAny(ids) { return sfOn() && ids.some(function (x) { return !!SF[x]; }); }
  function sfDate(d) { var m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], p = String(d).split("-"); return p.length === 3 ? Number(p[2]) + " " + m[Number(p[1]) - 1] + " " + p[0] : d; }
  function sfSrc(f) { var s = SFD.sources[f.src]; return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener" title="' + esc(s.title) + '">' + esc(s.auth) + ', ' + esc(sfDate(s.date)) + '</a>'; }
  /* Each finding: what the authority reported, its source and date, and what to check. */
  function sfLines(list) {
    return '<ul class="sflist">' + list.map(function (f) {
      return '<li><span class="sffind">' + esc(f.finding) + '</span> <span class="small muted">(' + sfSrc(f) + ')</span><span class="sfcheck"><strong>What to check:</strong> ' + esc(f.check) + '</span></li>';
    }).join("") + '</ul>';
  }
  function sfTag(n) { return '<span class="sftag" title="Supervisors have publicly reported frequent weaknesses here (indicative)">Supervisory focus' + (n > 1 ? " · " + n : "") + '</span>'; }
  /* Collapsible badge for questions and panels: the findings with their source, opened on demand. */
  function sfBox(list, open) {
    if (!list.length) return "";
    var auths = [];
    list.forEach(function (f) { var a = SFD.sources[f.src].auth.replace(/ \(.*\)$/, ""); if (auths.indexOf(a) < 0) auths.push(a); });
    return '<details class="sfbox"' + (open ? " open" : "") + '><summary>' + sfTag(list.length) + ' <span class="small muted sfwho">' + esc(auths.join(", ")) + '</span></summary>' + sfLines(list) +
      '<p class="small muted sfnote">Reported by the authority on the date shown; linked here by our judgement (indicative). It does not change any score or answer.</p></details>';
  }
  function sfMethod() { return "Supervisory focus marks requirements where supervisors and authorities have publicly reported frequent weaknesses (official publications, research as of " + sfDate(SFD.asOf) + "). The link to each requirement is our judgement and is indicative; it orders the key findings but does not change any score or status."; }
  function sfUniq(ids) { var seen = {}, out = []; ids.forEach(function (rid) { sfOf(rid).forEach(function (f) { if (!seen[f.id]) { seen[f.id] = 1; out.push(f); } }); }); return out.sort(function (a, b) { var x = SFD.sources[a.src].date, y = SFD.sources[b.src].date; return x < y ? 1 : x > y ? -1 : 0; }); }
  var REV = {};         // req id -> [iso ids]
  Object.keys(D.map).forEach(function (isoId) {
    D.map[isoId].forEach(function (rid) {
      if (!REQ[rid]) { console.warn("Unknown requirement in map:", rid); return; }
      (REV[rid] = REV[rid] || []).push(isoId);
    });
  });
  /* ISO 42001 item -> EU AI Act articles and NIST AI RMF subcategories (data.js map42). */
  var AIFW = { aiact: true, nistrmf: true };
  var REV42 = {};       // AI framework req id -> [ISO 42001 ids]
  Object.keys(D.map42 || {}).forEach(function (id42) {
    if (!REQ[id42]) { console.warn("Unknown ISO 42001 item in map42:", id42); return; }
    D.map42[id42].forEach(function (rid) {
      if (!REQ[rid]) { console.warn("Unknown requirement in map42:", rid); return; }
      (REV42[rid] = REV42[rid] || []).push(id42);
    });
  });
  /* Direct links between frameworks of the same category (data.js xlinks): XL[id] -> [{to, full, why}]. */
  var XL = {};
  (D.xlinks || []).forEach(function (x) {
    if (!REQ[x[0]] || !REQ[x[1]]) { console.warn("Unknown requirement in xlinks:", x[0], x[1]); return; }
    (XL[x[0]] = XL[x[0]] || []).push({ to: x[1], full: x[2] === "full", why: x[4] });
    (XL[x[1]] = XL[x[1]] || []).push({ to: x[0], full: x[3] === "full", why: x[4] });
  });
  /* Items that support a requirement: ISO 42001 items for AI frameworks, ISO 27001 controls otherwise.
     supIds follows the categories that are switched on; supRaw ignores them (data links only). */
  function supRaw(rid) { var R = REQ[rid]; if (!R || R.fw === "iso42001") return []; return AIFW[R.fw] ? (REV42[rid] || []) : (REV[rid] || []); }
  function supIds(rid) { var R = REQ[rid]; if (!R) return []; return catOn(AIFW[R.fw] ? "ai" : "sec") ? supRaw(rid) : []; }
  function hubOf(rid) { var R = REQ[rid]; return R && AIFW[R.fw] ? "ISO 42001" : "ISO 27001"; }
  function supSt(id) { return ISO[id] ? ctlStatus(id) : { covered: "impl", partial: "prog", gap: "none", na: "na" }[reqCoverage(id).v]; }
  function supLbl(id) { return ISO[id] ? label(ISO[id]) : REQ[id] ? REQ[id].item.ref : id; }
  function supName(id) { return ISO[id] ? ISO[id].name : REQ[id] ? REQ[id].item.name : id; }
  function supChip(id) { return ISO[id] ? '<button class="chip" data-ctl="' + esc(id) + '">' + esc(label(ISO[id])) + '</button>' : '<button class="chip fw-iso42001" data-req="' + esc(id) + '">' + esc(supLbl(id)) + '</button>'; }
  function label(c) { return c.label || c.id; }
  function reqLabel(rid) { var r = REQ[rid]; return r ? (r.item.ref || r.item.id) : rid; }

  var STATUS = [
    { v: "none", t: "Not started" },
    { v: "prog", t: "In progress" },
    { v: "impl", t: "Implemented" },
    { v: "na", t: "Not applicable" }
  ];
  function statusText(v) { for (var i = 0; i < STATUS.length; i++) if (STATUS[i].v === v) return STATUS[i].t; return "Not started"; }
  function ctl(id) {
    if (!S.controls[id]) S.controls[id] = { status: "none", applicable: true, justification: "", owner: "", evidence: "", reviewed: "", notes: "" };
    return S.controls[id];
  }
  function ctlStatus(id) { var c = S.controls[id]; return c ? (c.applicable === false ? "na" : c.status || "none") : "none"; }
  /* Typical evidence as a tick list (1.25): the examples of each control split into items. Kept whole where a comma is part of one item. */
  var EVWHOLE = { "6.2c": 1, "A.5.31": 1, "A.5.37": 1 }, EVSPLIT = { "A.7.5": ["Fire, flood and environmental protection", "Checks"] };
  function evParts(id) {
    var c = ISO[id]; if (!c || !c.ev) return [];
    if (EVSPLIT[id]) return EVSPLIT[id].slice();
    var s = String(c.ev).replace(/\.\s*$/, "");
    if (EVWHOLE[id]) return [s];
    var out = [], cur = "", depth = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === "(") depth++; else if (ch === ")") depth = Math.max(0, depth - 1);
      if ((ch === ";" || ch === ",") && !depth) { out.push(cur); cur = ""; } else cur += ch;
    }
    out.push(cur);
    return out.map(function (x) { x = x.trim(); return x.charAt(0).toUpperCase() + x.slice(1); }).filter(Boolean);
  }
  function evTicked(id) { var p = evParts(id), k = (S.controls[id] || {}).evChk || []; return p.filter(function (x) { return k.indexOf(x) >= 0; }).length; }

  /* Requirement coverage: manual override wins, else derived from mapped ISO items. */
  /* Framework profile (e.g. DORA: entity type, microenterprise, simplified framework, TLPT). An item's "when"
     lists [field, allowed values]; an unanswered field never excludes anything. */
  function profOf(fw) { var P = D.profiles || {}; for (var k in P) if (P[k].fws.indexOf(fw) >= 0) return { key: k, def: P[k] }; return null; }
  function profVals(key) { S.profile = S.profile || {}; return S.profile[key] || {}; }
  function profApplies(rid) {
    var R = REQ[rid], pr = R && profOf(R.fw); if (!pr) return null;
    var v = profVals(pr.key), why = [], unknown = false;
    if (pr.def.fields.some(function (f) { return v[f.id] === "out"; })) return { known: true, on: false, why: pr.def.outWhy || "your entity is not in scope (Art. 2)" };
    (R.item.when || []).forEach(function (w) {
      var f = w[0], cur = v[f];
      if (!cur) { unknown = true; return; }
      if (w[1].indexOf(cur) < 0) { var rs = (D.profileReasons || {})[f] || {}; why.push(rs[cur] || rs._ || f); }
    });
    return { known: !unknown || why.length > 0, on: !why.length, why: why.join("; "), key: pr.key };
  }
  function profNotes(it, pr) {
    var v = profVals(pr.key), out = [];
    if (it.micro && v.micro === "yes") out.push("Microenterprise: " + it.micro);
    if (it.snote && v.simplified === "yes") out.push("Simplified framework (Art. 16): " + it.snote);
    (it.pnotes || []).forEach(function (n) { if (n[1].indexOf(v[n[0]]) >= 0) out.push(n[2]); });
    return out;
  }
  /* A field counts as answered when it has a value, when the entity is out of scope, or when it is not needed (needIf). */
  function profAnswered(key) {
    var pr = (D.profiles || {})[key], v = profVals(key); if (!pr) return 0;
    var out = pr.fields.some(function (f) { return v[f.id] === "out"; });
    return pr.fields.filter(function (f) { return v[f.id] || out || (f.needIf && v[f.needIf[0]] && f.needIf[1].indexOf(v[f.needIf[0]]) < 0); }).length;
  }
  function reqCoverage(rid) {
    var o = S.reqs[rid];
    if (o && o.status) return { v: o.status, manual: true };
    var pa = profApplies(rid); if (pa && !pa.on) return { v: "na", prof: true, why: pa.why };
    if (REQ[rid] && REQ[rid].fw === "aiact") { var ap = aiApplies(rid); if (ap.known && !ap.on) return { v: "na", reg: true }; }
    return reqCalc(rid);
  }
  /* Coverage calculated from the linked ISO 27001 controls (or ISO 42001 items for AI frameworks), ignoring a direct assessment. */
  function reqCalc(rid) {
    if (REQ[rid] && AIFW[REQ[rid].fw]) return calc42(rid);
    /* ISO 42001 is its own management system: ISO 27001 never sets its status. */
    if (REQ[rid] && REQ[rid].fw === "iso42001") return { v: "gap", none: true };
    if (!catOn("sec")) return { v: "gap", none: true, off: true };
    var ids = REV[rid] || [];
    if (!ids.length) return { v: "gap", none: true };
    var st = ids.map(ctlStatus).filter(function (s) { return s !== "na"; });
    if (!st.length) return { v: "na" };
    var impl = st.filter(function (s) { return s === "impl"; }).length;
    var started = st.filter(function (s) { return s === "impl" || s === "prog"; }).length;
    if (impl === st.length) return REQ[rid] && REQ[rid].item.beyond ? { v: "partial", capped: true } : { v: "covered" };
    if (started > 0) return { v: "partial" };
    return { v: "gap" };
  }
  /* AI Act and NIST AI RMF: calculated from the ISO 42001 items linked to them. A requirement that asks
     for more than ISO 42001 ("beyond") is never shown as covered by the calculation alone. */
  function calc42(rid) {
    if (!catOn("ai")) return { v: "gap", none: true, off: true };
    var ids = REV42[rid] || [];
    if (!ids.length) return { v: "gap", none: true };
    var st = ids.map(function (i) { return reqCoverage(i).v; }).filter(function (v) { return v !== "na"; });
    if (!st.length) return { v: "na" };
    var cov = st.filter(function (v) { return v === "covered"; }).length;
    var started = st.filter(function (v) { return v === "covered" || v === "partial"; }).length;
    if (cov === st.length) return REQ[rid].item.beyond ? { v: "partial", capped: true } : { v: "covered" };
    return { v: started ? "partial" : "gap" };
  }
  var COVTXT = { covered: "Covered", partial: "Partial", gap: "Gap", na: "Not applicable" };

  /* ---------- AI systems: indicative AI Act classification and applicability ---------- */
  var AIX = D.aiAct || { prohibited: [], annex3: [], derog: [], transp: [], fria: [] };
  var ROLES = [["provider", "Provider", "We develop it, or have it developed, and place it on the market or put it into service under our own name"],
    ["deployer", "Deployer", "We use it under our authority (not for purely personal use)"],
    ["importer", "Importer", "We place on the EU market a system from a provider outside the EU"],
    ["distributor", "Distributor", "We make it available in the supply chain, other than as provider or importer"],
    ["authrep", "Authorised representative", "We act in the EU for a provider established outside the EU"]];
  function sysActive(s) { return s.status !== "Retired"; }
  function sysFlags(s) {
    var r = {}; (s.roles || []).forEach(function (x) { r[x] = true; });
    var gp = s.kind === "gpai", a1 = s.a1 || "", a3 = s.a3 || "", tr = s.transp || [];
    var a3y = !!a3 && a3 !== "unsure", unsure = !gp && (a1 === "unsure" || a3 === "unsure");
    var dg = !!s.derog && !!r.provider;               // the Art. 6(3) exception is the provider's decision (Art. 6(3)-(4))
    var a3hr = a3y && (!!s.profiling || !dg), a3nh = a3y && !s.profiling && dg;
    var a3hrC = a3hr || (!gp && a3 === "unsure");      // conservative: unsure counts as high-risk for what applies
    var high = !gp && (a1 === "yes" || a3hr || unsure);
    return { r: r, gp: gp, sr: gp && !!s.sr, a1: !gp && a1 === "yes", a3: a3, a3y: a3y, a3hr: !gp && a3hr, a3hrC: a3hrC, a3nh: !gp && a3nh, high: high, unsure: unsure,
      a3x2: !gp && a3hrC && a3 !== "2", prohib: !gp && (s.prohib || []).length > 0,
      tprov: !gp && !!r.provider && tr.some(function (t) { return t === "chat" || t === "gen"; }),
      tdep: !gp && !!r.deployer && tr.some(function (t) { return t === "emo" || t === "deepfake" || t === "text"; }),
      fria: !gp && !!r.deployer && a3hrC && a3 !== "2" && (!!s.pub || a3 === "5b" || a3 === "5c"),
      pubdep: !gp && !!r.deployer && s.pub === "authority" };
  }
  var CONDS = {
    any: function () { return true; }, high: function (f) { return f.high; }, a3hr: function (f) { return f.a3hrC; }, a3nh: function (f) { return f.a3nh; },
    a3x2: function (f) { return f.a3x2; }, tprov: function (f) { return f.tprov; }, tdep: function (f) { return f.tdep; },
    fria: function (f) { return f.fria; }, sr: function (f) { return f.sr; }
  };
  function ruleHit(rule, f) {
    var p = rule.split(":"), role = p[0], cond = CONDS[p[1]] || CONDS.any;
    if (role === "reg") return true;                  // any entry in the register (e.g. Art. 5 binds every operator)
    if (role === "gpai") return f.gp && cond(f);
    if (f.gp) return false;
    if (role === "pubdep") return f.pubdep && cond(f);
    if (role === "any") return Object.keys(f.r).length > 0 && cond(f);
    return !!f.r[role] && cond(f);
  }
  /* Which AI Act articles apply, from the active systems in the register. known = the register says something. */
  function aiAppMap() {
    var act = S.aiSystems.filter(function (s) { return sysActive(s) && (s.kind === "gpai" || (s.roles || []).length); });
    var out = { known: act.length > 0, by: {} };
    if (!out.known) return out;
    act.forEach(function (s) {
      var f = sysFlags(s);
      D.requirements.aiact.forEach(function (it) {
        if ((it.who || []).some(function (rule) { return ruleHit(rule, f); })) (out.by[it.id] = out.by[it.id] || []).push(s);
      });
    });
    return out;
  }
  function aiApplies(rid) { var m = aiAppMap(); return { known: m.known, on: !!m.by[rid], by: m.by[rid] || [] }; }
  function sysArticles(s) {
    var f = sysFlags(s);
    return D.requirements.aiact.filter(function (it) { return (it.who || []).some(function (rule) { return ruleHit(rule, f); }); });
  }
  /* Indicative class of a system or model, with the key date (Art. 113, Art. 111). */
  function sysClass(s) {
    var f = sysFlags(s);
    if (f.gp) return { k: f.sr ? "gpaisr" : "gpai", t: f.sr ? "General-purpose AI model with systemic risk" : "General-purpose AI model", lv: f.sr ? "high" : "medium", date: "2 Aug 2025 (models already on the market: 2 Aug 2027)" };
    if (f.prohib) {
      var late = (s.prohib || []).every(function (p) { return p === "ba" || p === "bb"; });
      return { k: "prohibited", t: "Prohibited practice", lv: "critical", date: late ? "Banned from 2 Dec 2026" : "Banned since 2 Feb 2025" };
    }
    if (f.a1 && f.a3hr) return { k: "high1", t: "High-risk (Annex I product and Annex III use)", lv: "high", date: "2 Dec 2027 (Annex III) / 2 Aug 2028 (Annex I)" };
    if (f.a1) return { k: "high1", t: "High-risk (Annex I product)", lv: "high", date: "2 Aug 2028" };
    if (f.a3hr) return { k: "high3", t: "High-risk (Annex III use)", lv: "high", date: "2 Dec 2027" };
    if (f.unsure) return { k: "unsure", t: "To be confirmed", lv: "medium", date: "Confirm the classification" };
    if (f.a3nh) return { k: "a3nh", t: "Annex III, not high-risk (Art. 6(3))", lv: "medium", date: "Art. 6 from 2 Dec 2027; check the registration timing (Art. 49)" };
    if ((s.transp || []).length) return { k: "transp", t: "Transparency obligations", lv: "low", date: "2 Aug 2026" };
    return { k: "minimal", t: "Minimal risk", lv: "low", date: "AI literacy since 2 Feb 2025" };
  }
  function sysImpactNeed(s) { var f = sysFlags(s); return f.fria ? "fria" : f.high || f.a3nh ? "iso" : ""; }
  /* 1.33: what an AI system can do, and an indicative audit priority built from the register (our own scoring, not taken from a standard). */
  var AUTON = [["", "Not answered"], ["informs", "Gives information only"], ["recommends", "Recommends; a person decides"], ["acts", "Acts on its own (for example writes to systems, sends, approves or rejects)"]];
  function sysAutonText(s) { var a = AUTON.filter(function (x) { return x[0] === (s.autonomy || ""); })[0]; return s.autonomy && a ? a[1] : ""; }
  function sysPrio(s) {
    var k = sysClass(s).k, why = [], p = 0, need = sysImpactNeed(s), ia = s.impact || {};
    var add = function (n, txt) { p += n; why.push(txt); };
    if (k === "prohibited") add(4, "possible prohibited practice");
    else if (k === "high1" || k === "high3") add(3, "high-risk classification");
    else if (k === "gpaisr") add(3, "general-purpose AI model with systemic risk");
    else if (k === "unsure") add(2, "classification not confirmed");
    else if (k === "a3nh" || k === "gpai" || k === "transp") add(1, k === "transp" ? "transparency obligations" : k === "gpai" ? "general-purpose AI model" : "Annex III use relying on Art. 6(3)");
    if (s.autonomy === "acts") add(2, "acts on its own");
    else if (s.autonomy === "recommends") add(1, "recommends decisions");
    else if (!s.autonomy) add(1, "what it can do is not recorded");
    if (s.personal === "yes") add(1, "processes personal data");
    if (s.vendor) add(1, "from an external supplier");
    if (need && !ia.date) add(1, "impact assessment not done");
    else if (ia.date && ia.next && ia.next < today()) add(1, "impact assessment review overdue");
    if (!s.owner) add(1, "no owner");
    if (S.risks.some(function (r) { return r.system === s.id && r.status !== "Closed" && /^(high|critical)$/.test(riskLevel(riskScore(r))); })) add(1, "open high AI risk");
    var lv = p >= 6 ? "high" : p >= 3 ? "medium" : "low";
    return { p: p, lv: lv, t: lv.charAt(0).toUpperCase() + lv.slice(1), why: why };
  }
  function sysPrioPill(s) {
    if (!sysActive(s)) return '<span class="small muted">Retired</span>';
    var q = sysPrio(s); return '<span class="pill lvl-' + q.lv + '" title="' + esc(q.why.join("; ") || "No priority factors") + '">' + q.t + '</span>';
  }
  /* Suppliers and AI systems are linked by name: the supplier name and the "Supplier or provider" of the AI system. */
  function aiKey(v) { return String(v || "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim(); }
  function supAiSys(sp) {
    var n = aiKey(sp.name); if (n.length < 3) return [];
    return S.aiSystems.filter(function (a) { var v = aiKey(a.vendor); return v.length >= 3 && (v.indexOf(n) >= 0 || n.indexOf(v) >= 0); });
  }
  function supAiMissing() { return S.suppliers.filter(function (sp) { return sp.ai === "yes" && !supAiSys(sp).length; }); }

  /* Items of a framework as shown in a category: in AI governance, GDPR shows the AI-relevant articles. */
  function itemsIn(fw, cat) { var it = D.requirements[fw]; return fw === "gdpr" && cat === "ai" ? it.filter(function (x) { return x.ai; }) : it; }
  function sumOf(items) {
    var s2 = { covered: 0, partial: 0, gap: 0, na: 0, total: items.length };
    items.forEach(function (it) { s2[reqCoverage(it.id).v]++; });
    return s2;
  }
  function fwSummaryIn(fw, cat) { return fw === "gdpr" && cat === "ai" ? sumOf(itemsIn(fw, cat)) : fwSummary(fw); }
  function fwSummary(fw) {
    var items = fw === "iso27001" ? D.iso27001 : D.requirements[fw];
    var out = { covered: 0, partial: 0, gap: 0, na: 0, total: items.length };
    items.forEach(function (it) {
      var v;
      if (fw === "iso27001") {
        var s = ctlStatus(it.id);
        v = s === "impl" ? "covered" : s === "prog" ? "partial" : s === "na" ? "na" : "gap";
      } else v = reqCoverage(it.id).v;
      out[v]++;
    });
    return out;
  }

  function riskScore(r) { return (Number(r.likelihood) || 0) * (Number(r.impact) || 0); }
  function riskLevel(score) {
    if (score >= 20) return "critical";
    if (score >= 10) return "high";
    if (score >= 5) return "medium";
    return "low";
  }

  /* ---------- Dates, evidence and review helpers ---------- */
  function addMonths(d, m) {
    if (!d) return "";
    var x = new Date(d + "T00:00:00Z"); if (isNaN(x)) return "";
    var day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + Number(m || 12));
    var last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();   // 31 January + 1 month = 28 or 29 February
    x.setUTCDate(Math.min(day, last)); return x.toISOString().slice(0, 10);
  }
  function inDays(n) { var x = new Date(); x.setDate(x.getDate() + n); return ymd(x); }
  function dueState(d) { if (!d) return ""; if (d < today()) return "overdue"; return d <= inDays(30) ? "soon" : ""; }
  function duePill(d) {
    var st = dueState(d); if (!d) return '<span class="muted small">-</span>';
    return '<span class="pill ' + (st === "overdue" ? "s-none" : st === "soon" ? "s-prog" : "s-na") + '">' + esc(d) + (st === "overdue" ? " overdue" : st === "soon" ? " soon" : "") + '</span>';
  }
  var CADS = [1, 3, 6, 12, 24, 36];
  function evCad(e) { return CADS.indexOf(Number(e.cad)) >= 0 ? Number(e.cad) : S.settings.reviewMonths; }
  function cadText(m) { return m === 1 ? "every month" : m === 12 ? "every year" : m === 24 ? "every 2 years" : m === 36 ? "every 3 years" : "every " + m + " months"; }
  function evNext(e) { return e.nextReview || addMonths(e.reviewed || e.approved, evCad(e)); }
  function ctlNext(id) { var c = S.controls[id]; return c && c.reviewed && c.applicable !== false ? addMonths(c.reviewed, S.settings.reviewMonths) : ""; }
  function itemName(id) {
    if (ISO[id]) return "ISO 27001 " + label(ISO[id]) + " " + ISO[id].name;
    if (REQ[id]) return FW[REQ[id].fw].short + " " + (REQ[id].item.ref || id) + " " + REQ[id].item.name;
    return id;
  }
  function itemChip(id) {
    if (ISO[id]) return '<button class="chip" data-ctl="' + esc(id) + '">' + esc(label(ISO[id])) + '</button>';
    if (REQ[id]) return '<button class="chip fw-' + REQ[id].fw + '" data-req="' + esc(id) + '">' + esc(FW[REQ[id].fw].short + " " + (REQ[id].item.ref || id)) + '</button>';
    if (/^risk:/.test(id)) { var r = S.risks.filter(function (x) { return "risk:" + x.id === id; })[0]; return r ? '<button class="chip" data-risk="' + esc(r.id) + '">Risk: ' + esc(r.title.slice(0, 30)) + '</button>' : ""; }
    return '<span class="chip">' + esc(id) + '</span>';
  }
  /* Evidence linked directly to an item, or shared through the mapping (ISO control <-> requirement). */
  function evShared(id) {
    var ids = [id];
    if (ISO[id]) ids = ids.concat(D.map[id] || []);
    else if (REQ[id]) {
      // the ISO items behind the requirement, and every other requirement those items support
      supRaw(id).forEach(function (c) { ids.push(c); ids = ids.concat(D.map[c] || [], D.map42 && D.map42[c] || []); });
      if (D.map42 && D.map42[id]) ids = ids.concat(D.map42[id]);   // an ISO 42001 item shares with what it supports
    }
    return S.evidence.filter(function (e) { return e.items.some(function (x) { return ids.indexOf(x) >= 0; }); });
  }
  /* Resolve user-typed ids ("A.5.19", "5.1", "DORA-28", "Art. 28" is not accepted) to known ids. */
  var LABELMAP = {};
  D.iso27001.forEach(function (c) { LABELMAP[c.id.toLowerCase()] = c.id; if (c.type !== "clause") LABELMAP[c.id.slice(2).toLowerCase()] = c.id; else LABELMAP[label(c).toLowerCase()] = LABELMAP[label(c).toLowerCase()] || c.id; });
  function resolveId(t) {
    t = String(t || "").trim(); if (!t) return null;
    if (REQ[t]) return t;
    var k = t.toLowerCase().replace(/^annex\s*a\s*/, "a.").replace(/^a\s+/, "a.");
    if (ISO[t]) return t;
    if (LABELMAP[k]) return LABELMAP[k];
    for (var id in REQ) if (id.toLowerCase() === k) return id;
    return null;
  }
  function histText(v, ctl) { return !v ? (ctl ? "Not started" : "Not assessed") : COVTXT[v] || statusText(v); }
  function historyBlock(id) {
    var hl = (S.hist || {})[id] || [];
    if (!hl.length) return '<p class="maphead">History</p><p class="small muted">No change recorded yet. Every change of status is kept here with its date.</p>';
    return '<p class="maphead">History (' + hl.length + ')</p><ul class="maplist small">' + hl.slice().reverse().map(function (x) {
      return '<li><span class="muted">' + esc(x.d) + '</span> ' + esc(histText(x.f, !!ISO[id])) + ' &rarr; <strong>' + esc(histText(x.t, !!ISO[id])) + '</strong></li>';
    }).join("") + '</ul>';
  }
  function evidenceBlock(id) {
    var list = evShared(id);
    var h = '<p class="maphead">Evidence (' + list.length + ')</p>';
    if (!list.length) h += '<p class="small muted">No evidence linked yet. Evidence added here is shared with every linked control and requirement in all frameworks.</p>';
    else h += '<ul class="maplist">' + list.map(function (e) {
      var direct = e.items.indexOf(id) >= 0;
      return '<li><button class="linkish" data-ev="' + esc(e.id) + '">' + esc(e.title) + '</button>' + (e.location ? ' <span class="small muted">' + esc(e.location) + '</span>' : "") +
        ' ' + duePill(evNext(e)) + (direct ? "" : ' <span class="small muted">shared via ' + e.items.filter(function (x) { return x !== id; }).slice(0, 3).map(function (x) { return esc(ISO[x] ? label(ISO[x]) : REQ[x] ? FW[REQ[x].fw].short + " " + REQ[x].item.ref : x); }).join(", ") + '</span>') + '</li>';
    }).join("") + '</ul>';
    var others = S.evidence.filter(function (e) { return e.items.indexOf(id) < 0; });
    h += '<div class="toolbar">' + (others.length ? '<select id="evPick" aria-label="Attach existing evidence"><option value="">Attach existing evidence...</option>' + others.map(function (e) { return '<option value="' + esc(e.id) + '">' + esc(e.title) + '</option>'; }).join("") + '</select>' : "") +
      '<button class="btn ghost small" id="evNew">New evidence</button><button class="btn ghost small" id="acNew">Add action</button></div>';
    return h;
  }
  function bindEvidence(body, id, reopen) {
    var pick = $("#evPick", body);
    if (pick) pick.addEventListener("change", function () {
      var e = S.evidence.filter(function (x) { return x.id === pick.value; })[0]; if (!e) return;
      e.items.push(id); save(); toast("Evidence attached"); reopen();
    });
    $("#evNew", body).addEventListener("click", function () { openEvidence(null, [id], reopen); });
    $("#acNew", body).addEventListener("click", function () { openAction(null, { link: id, title: "Close gap: " + itemName(id).replace(/^ISO 27001 /, "") }); });
  }

  /* ---------- Navigation ---------- */
  var current = "dashboard";
  function go(view) {
    current = view;
    $all(".tabs button").forEach(function (b) {
      var navv = view === "report" || view === "assessment" ? "reports" : view;
      if (b.dataset.view === navv) { b.setAttribute("aria-current", "page"); var mc = $("#menuCur"); if (mc) mc.textContent = b.textContent; } else b.removeAttribute("aria-current");
    });
    $all(".view").forEach(function (v) { v.hidden = v.id !== "view-" + view; });
    closePanel();
    render(view);
    try { history.replaceState(null, "", "#" + view); } catch (e) { /* ignore */ }
    $("#main").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function render(view) {
    /* 1.32: Internal audit is its own area next to the categories. Its views switch it on; other views (except the shared ones) switch it off. */
    var wasMode = S.mode;
    if (AU_VIEWS[view]) S.mode = "audit"; else if (!AU_KEEP[view]) S.mode = "";
    if (S.mode !== wasMode) save();
    var am = S.mode === "audit";
    $all(".tabs button").forEach(function (b) { var v = b.dataset.view; b.hidden = am ? !(AU_VIEWS[v] || AU_KEEP[v]) : (!!AU_VIEWS[v] || (v === "aisystems" && curCat() !== "ai")); });
    $all(".tabs .tg").forEach(function (g) { g.hidden = !$all("button", g).some(function (b) { return !b.hidden; }); });
    if (view === "aisystems" && curCat() !== "ai") { go("dashboard"); return; }
    ({ aisystems: renderAiSystems, audithome: renderAuditHome, audit: renderAudit, auditfind: renderAuditFind, auditreport: renderAuditReport, dashboard: renderDashboard, controls: renderControls, frameworks: renderFrameworks, evidence: renderEvidence, actions: renderActions,
       risks: renderRisks, assets: renderAssets, suppliers: renderSuppliers, incidents: renderIncidents, due: renderDue, reports: renderReports, data: function () { renderReports("data"); }, report: renderReport, assessment: renderAssessment, questionnaire: renderQuestionnaire, guide: renderGuide, about: renderAbout }[view] || renderDashboard)();
    $("#orgLabel").textContent = am ? "Internal audit: " + auStdList().map(function (s) { return AUDS[s].short; }).join(" · ") : CAT[curCat()].short + ": " + catFws(curCat(), true).map(function (f) { return f.short; }).join(" · ");
    renderCatSwitch();
    renderBackupBanner();
  }
  function setWidths(root) {
    $all("[data-w]", root).forEach(function (el) { el.style.width = el.getAttribute("data-w") + "%"; });
    $all("[data-l]", root).forEach(function (el) { el.style.left = el.getAttribute("data-l") + "%"; });
    $all("[data-h]", root).forEach(function (el) { el.style.height = el.getAttribute("data-h") + "%"; });
  }

  /* ---------- Dashboard ---------- */
  function covBar(sum) {
    var t = sum.total - sum.na || 1;
    var ok = Math.round(sum.covered / t * 100), part = Math.round(sum.partial / t * 100);
    var gap = Math.max(0, 100 - ok - part);
    return '<div class="bar" role="img" aria-label="' + ok + '% covered, ' + part + '% partial, ' + gap + '% gap">' +
      '<span class="b-ok" data-w="' + ok + '"></span><span class="b-part" data-w="' + part + '"></span><span class="b-gap" data-w="' + gap + '"></span></div>';
  }
  function renderDashboard() {
    var el = $("#view-dashboard"), cat = curCat(), isAi = cat === "ai";
    var iso = fwSummary("iso27001");
    var annex = D.iso27001.filter(function (c) { return c.type !== "clause"; });
    var applicable = annex.filter(function (c) { return ctlStatus(c.id) !== "na"; }).length;
    var impl = annex.filter(function (c) { return ctlStatus(c.id) === "impl"; }).length;
    var openRisks = S.risks.filter(function (r) { return r.status !== "Closed"; });
    var highRisks = openRisks.filter(function (r) { var l = riskLevel(riskScore(r)); return l === "high" || l === "critical"; }).length;
    var empty = !hasData();

    var h = '<div class="view-head"><div><h1>' + (S.org ? esc(S.org) : "Dashboard") + '</h1>' +
      '<p>' + (S.scope ? esc(S.scope) : (isAi ? "Status of ISO 42001 and coverage of the AI governance frameworks, based on what you record under Controls." : "Implementation status of ISO 27001 and coverage of each framework, based on what you record under Controls.")) + '</p>' +
      '<p class="small"><span class="catchip">' + esc(CAT[cat].name) + '</span></p></div>' +
      '<div class="toolbar">' + pathContinue() + '<button class="btn ghost" id="openWiz"' + (pathContinue().indexOf('data-next="wizard"') >= 0 ? " hidden" : "") + '>Setup wizard</button><button class="btn ghost" id="editOrg">Organisation and scope</button></div></div>';
    h += pathCard();
    if ((S.certGoal || {})[cat]) h += certCard(cat);
    if (empty && isAi) {
      h += '<div class="card fwnote"><strong>Start here.</strong> 1. List your AI systems in the <a href="#" data-goto="aisystems">AI systems register</a>: you get an indicative AI Act classification and the articles that apply to you. ' +
        '2. Set the status of each ISO 42001 control under <a href="#" data-goto="controls">Controls</a>, or answer the <a href="#" data-goto="questionnaire">questionnaire</a> (' + D.aiQuestions.length + ' questions); the EU AI Act and NIST AI RMF views build on it. ' +
        'ISO 42001 is assessed on its own, independent of ISO 27001. New here? See the <a href="#" data-goto="guide">Guide</a>. Or <button class="btn ghost small" id="loadDemo">load the demo company</button>.</div>';
    } else if (empty) {
      h += '<div class="card fwnote"><strong>Start here.</strong> Set each ISO 27001 control status under <a href="#" data-goto="controls">Controls</a>; every framework view updates from it. ' +
        'New here? See the <a href="#" data-goto="guide">Guide</a>. Prefer plain-language questions? Use the <a href="#" data-goto="questionnaire">questionnaire</a> (' + D.questions.length + ' questions). Not sure which frameworks apply? Run the <button class="btn small" id="wizStart">setup wizard</button>. Already have a Statement of Applicability? Import it under <a href="#" data-goto="data">Data</a>. ' +
        'Or <button class="btn ghost small" id="loadDemo">load the demo company</button> to see a filled-in example.</div>';
    }
    if (isAi) {
      var a42 = D.requirements.iso42001.filter(function (r) { return r.id.indexOf("42-") !== 0; });
      applicable = a42.filter(function (r) { return reqCoverage(r.id).v !== "na"; }).length;
      impl = a42.filter(function (r) { return reqCoverage(r.id).v === "covered"; }).length;
    }
    h += '<div class="grid g4">' +
      stat(Math.round(impl / (applicable || 1) * 100) + "%", (isAi ? "ISO 42001 Annex A controls implemented (" : "Annex A controls implemented (") + impl + " of " + applicable + " applicable)") +
      stat(highRisks + " / " + openRisks.length, "Open risks that are high or critical") +
      stat(S.actions.filter(actionLate).length + " / " + S.actions.filter(function (a) { return a.status !== "Done"; }).length, "Overdue / open actions") +
      (isAi ? stat(S.aiSystems.filter(sysActive).length + " / " + S.aiSystems.filter(function (s) { return sysActive(s) && /^high|unsure|prohibited/.test(sysClass(s).k); }).length, "AI systems / high-risk, prohibited or to be confirmed")
        : stat(reviewList().filter(function (x) { return dueState(x.next) === "overdue"; }).length, "Evidence and control reviews overdue")) +
      '</div>';

    if (!empty) h += changedCard();
    if (!empty) h += attnCard(cat);
    if (!empty) h += '<div class="grid g2">' + nextCard() + progressCard() + '</div>';
    if (!empty) h += '<div class="grid g2">' + winsCard(cat) + milesCard(cat) + '</div>';
    h += '<div class="grid g2" style-free>' + overviewCard(cat);

    // Top gaps (assessed only; the rest are counted as not assessed)
    var gaps = [], unG = 0;
    Object.keys(D.requirements).forEach(function (fw) {
      if (!vis(fw) || !inCat(fw, curCat())) return;
      itemsIn(fw, curCat()).forEach(function (r) {
        if (reqCoverage(r.id).v === "gap") { if (assessed(fw, r.id)) gaps.push({ fw: fw, r: r }); else unG++; }
      });
    });
    h += '<div class="card"><h2>Open gaps (' + gaps.length + ')</h2>' + (unG ? '<p class="small muted">Assessed gaps only. ' + unG + ' more requirement' + (unG === 1 ? " is" : "s are") + ' not assessed yet: see the Compliance overview.</p>' : "");
    if (!gaps.length) h += '<p class="muted">No gaps. Check the evidence before you believe it.</p>';
    else {
      h += '<ul class="maplist">';
      gaps.slice(0, 10).forEach(function (g) {
        h += '<li><span class="chip fw-' + g.fw + '">' + esc(FW[g.fw].short) + '</span> <span class="ref">' + esc(g.r.ref) + '</span>' + esc(g.r.name) + '</li>';
      });
      h += '</ul>' + (gaps.length > 10 ? '<p class="small muted">And ' + (gaps.length - 10) + ' more under Frameworks.</p>' : "");
    }
    h += '</div></div>';

    // KPIs (security) or ISO 42001 areas (AI) + heat map
    if (isAi) {
      h += '<div class="grid g2"><div class="card"><h2>ISO 42001 by area</h2><div class="cov">';
      assessData("iso42001").groups.forEach(function (g) { h += '<span class="name">' + esc(g.name) + '</span>' + covBar(g) + '<span class="pct">' + fwScore(g) + '%</span>'; });
      h += '</div></div>';
    } else h += '<div class="grid g2"><div class="card"><h2>KPIs</h2><div class="tablewrap"><table><thead><tr><th>KPI</th><th>Target</th><th>Actual</th><th class="hide-sm">As of</th></tr></thead><tbody>';
    if (!isAi) D.kpis.forEach(function (k) {
      var v = S.kpis[k.id] || {};
      var val = v.value === "" || v.value == null ? "" : Number(v.value);
      var good = val === "" ? null : (k.unit === "count" ? val <= k.target : val >= k.target);
      h += '<tr><td>' + esc(k.name) + '<div class="chips">' + k.controls.map(function (c) { return '<button class="chip" data-ctl="' + esc(c) + '">' + esc(label(ISO[c])) + '</button>'; }).join("") + '</div></td>' +
        '<td>' + k.target + (k.unit === "%" ? "%" : "") + '</td>' +
        '<td><input type="number" class="kpi" data-kpi="' + k.id + '" value="' + esc(val) + '" aria-label="Actual value for ' + esc(k.name) + '" style-free> ' +
        (good === null ? "" : '<span class="pill ' + (good ? "s-impl" : "s-none") + '">' + (good ? "On target" : "Off target") + '</span>') + '</td>' +
        '<td class="hide-sm small muted">' + esc(v.date || "") + '</td></tr>';
    });
    if (!isAi) h += '</tbody></table></div></div>';
    h += '<div class="card"><h2>Open risks by likelihood and impact (inherent)</h2>' + heatMap() + '<p class="small muted">Count of open risks in each cell. Score = likelihood × impact (1-25).</p></div></div>';
    var due = reviewList().filter(function (x) { return dueState(x.next); });
    var lateActs = S.actions.filter(function (a) { return a.status !== "Done" && dueState(a.due); }).sort(function (a, b) { return a.due < b.due ? -1 : 1; });
    h += '<div class="grid g2"><div class="card"><h2>Due for review (' + due.length + ')</h2><p class="small"><a href="#" data-goto="due">See everything due across all frameworks</a>, and add it to your calendar.</p>' + (due.length ? '<ul class="maplist">' + due.slice(0, 10).map(function (x) {
      return '<li>' + duePill(x.next) + ' <span class="small muted">' + esc(x.kind) + '</span> ' + (x.ref.indexOf("ev:") === 0 ? '<button class="linkish" data-ev="' + esc(x.ref.slice(3)) + '">' + esc(x.name) + '</button>' : '<button class="linkish" data-ctl="' + esc(x.ref.slice(4)) + '">' + esc(x.name) + '</button>') + '</li>';
    }).join("") + '</ul>' : '<p class="small muted">Nothing overdue or due in the next 30 days. Review dates come from the evidence register and from each control\'s last review (every ' + S.settings.reviewMonths + ' months).</p>') + '</div>' +
      '<div class="card"><h2>Actions due soon or overdue (' + lateActs.length + ')</h2>' + (lateActs.length ? '<ul class="maplist">' + lateActs.slice(0, 10).map(function (a) {
        return '<li>' + duePill(a.due) + ' <button class="linkish" data-act="' + esc(a.id) + '">' + esc(a.title) + '</button>' + (a.owner ? ' <span class="small muted">' + esc(a.owner) + '</span>' : "") + '</li>';
      }).join("") + '</ul>' : '<p class="small muted">No action is overdue or due in the next 30 days.</p>') + '</div></div>';

    el.innerHTML = h.replace(/ style-free/g, "");
    setWidths(el);
    $all("input.kpi", el).forEach(function (inp) {
      inp.addEventListener("change", function () {
        S.kpis[inp.dataset.kpi] = { value: inp.value, date: today() }; save(); renderDashboard();
      });
    });
    var d = $("#loadDemo", el); if (d) d.addEventListener("click", loadDemo);
    var w = $("#wizStart", el); if (w) w.addEventListener("click", openWizard);
    $("#openWiz", el).addEventListener("click", openWizard);
    var sg = $("#snGo", el); if (sg) sg.addEventListener("click", function () { takeSnapshot($("#snLbl", el).value.trim(), false); toast("Snapshot saved"); renderDashboard(); });
    $("#editOrg", el).addEventListener("click", editOrg);
    var wa = $("#winsAll", el); if (wa) wa.addEventListener("click", function () { openWins(cat); });
    $all("[data-attn]", el).forEach(function (b) { b.addEventListener("click", function () { goAttn(b.dataset.attn, cat); }); });
    var cgl = $("#certGoal", el); if (cgl) cgl.addEventListener("change", function () { S.certGoal = S.certGoal || {}; S.certGoal[cat] = this.checked; save(); renderDashboard(); var p = $(".pathcard", el); if (p) p.open = true; });
  }
  function stat(n, l) { return '<div class="card stat"><div class="num">' + esc(n) + '</div><div class="lbl">' + esc(l) + '</div></div>'; }
  function heatMap() {
    var grid = {};
    S.risks.forEach(function (r) {
      if (r.status === "Closed") return;
      var k = r.likelihood + "-" + r.impact; grid[k] = (grid[k] || 0) + 1;
    });
    var h = '<div class="heat" role="table" aria-label="Risk heat map"><span class="ax"></span>';
    for (var i = 1; i <= 5; i++) h += '<span class="ax" role="columnheader">I' + i + '</span>';
    for (var l = 5; l >= 1; l--) {
      h += '<span class="ax" role="rowheader">L' + l + '</span>';
      for (var im = 1; im <= 5; im++) {
        var n = grid[l + "-" + im] || 0;
        h += '<span class="cell lvl-' + riskLevel(l * im) + '" role="cell" aria-label="Likelihood ' + l + ', impact ' + im + ': ' + n + ' risks">' + (n || "") + '</span>';
      }
    }
    return h + '</div>';
  }
  function editOrg() {
    openPanel("Organisation and scope",
      '<div class="field"><label for="fOrg">Organisation name</label><input type="text" id="fOrg" value="' + esc(S.org) + '"></div>' +
      '<div class="field"><label for="fScope">Scope statement</label><textarea id="fScope">' + esc(S.scope) + '</textarea></div>' +
      '<p class="small">Categories and frameworks: ' + esc(catList().map(function (c) { return c.short + " (" + catFws(c.id, true).map(function (f) { return f.short; }).join(", ") + ")"; }).join("; ")) + '. <button class="linkish" id="oStd">Change with Choose standards</button></p>' +
      '<div class="field"><label for="fRm">Review cycle for evidence and controls (months)</label><input type="number" id="fRm" min="1" max="60" value="' + esc(S.settings.reviewMonths) + '"></div>' +
      '<label class="check small"><input type="checkbox" id="fSf"' + (S.settings.supFocus !== false ? " checked" : "") + '> Show supervisory focus: mark requirements and questions where supervisors have publicly reported frequent weaknesses (indicative; ' + SFD.findings.length + ' dated findings, research as of ' + esc(sfDate(SFD.asOf)) + '). Scores and answers never change.</label>' +
      '<button class="btn" id="saveOrg">Save</button>', function (body) {
        $("#oStd", body).addEventListener("click", function () { closePanel(); chooseStandards(); });
        $("#saveOrg", body).addEventListener("click", function () {
          S.org = $("#fOrg", body).value.trim(); S.scope = $("#fScope", body).value.trim();
          var rm = Number($("#fRm", body).value); if (rm > 0 && rm <= 60) S.settings.reviewMonths = Math.round(rm);
          S.settings.supFocus = $("#fSf", body).checked;
          if (!S.settings.supFocus && ff.cov === "sf") ff.cov = "";
          var p = META.projects.filter(function (x) { return x.id === META.active; })[0];
          if (p && S.org) { p.name = S.org; saveMeta(); renderProjects(); }
          save(); closePanel(); render(current); toast("Saved");
        });
      });
  }


  /* ---------- Categories: switch and standards picker ---------- */
  function renderCatSwitch() {
    var w = $("#catSw"); if (!w) return;
    var c = curCat();
    w.innerHTML = '<span class="catsw-l">Category</span>' + D.categories.map(function (x) {
      if (!catOn(x.id)) return '<button class="catbtn off" data-catadd="' + x.id + '" title="Add ' + esc(x.name) + ' to this project">+ ' + esc(x.short) + '</button>';
      return '<button class="catbtn" data-cat="' + x.id + '" aria-pressed="' + (x.id === c && S.mode !== "audit") + '" title="' + esc(x.name) + '">' + esc(x.short) + '</button>';
    }).join("") + '<button class="catbtn audbtn" data-auditmode="1" aria-pressed="' + (S.mode === "audit") + '" title="Internal audits of ISO 27001 and ISO 42001">Internal audit</button>' + '<button class="catbtn pick" id="catPick" title="Choose the categories, standards and frameworks of this project">Choose standards</button>';
  }
  function addCat(c) {
    S.enabled[CAT[c].hub] = true; S.cat = c; save(); renderCatSwitch(); render(current);
    toast(CAT[c].name + " added. Use Choose standards to pick its frameworks.");
  }
  function chooseStandards() {
    openPanel("Choose standards", '<p class="small">Pick the categories this project covers and the frameworks inside each. Switching a category off hides it; its data is kept.</p>' +
      '<div class="fwpick">' + pickerHtml(S.enabled) + '</div>' +
      '<div class="toolbar"><button class="btn" id="csSave">Save</button><button class="btn ghost" id="csWiz">Not sure? Setup wizard</button></div>', function (body) {
      bindPicker(body);
      $("#csWiz", body).addEventListener("click", function () { closePanel(); openWizard(); });
      $("#csSave", body).addEventListener("click", function () {
        var e = readPicker(body); Object.keys(e).forEach(function (k) { S.enabled[k] = e[k]; });
        if (!catOn(S.cat)) S.cat = curCat();
        S.chosen = true; save(); closePanel(); render(current); toast("Standards saved");
      });
    });
  }
  function setCat(c) {
    if (!catOn(c)) return;
    S.cat = c;
    if (S.mode === "audit" || AU_VIEWS[current]) { S.mode = ""; save(); go("dashboard"); toast(CAT[c].name); return; }
    save();
    renderCatSwitch(); render(current);
    toast(CAT[c].name);
  }
  /* Picker HTML shared by "Choose standards" and the setup wizard. rec/reason are optional (wizard). */
  function pickerHtml(en, rec, reason) {
    return D.categories.map(function (c) {
      var hub = FW[c.hub], conOn = en[c.hub] !== false;
      var dev = function (id) { return rec ? ' <span class="small wdev" data-dev="' + id + '"></span>' : ""; };
      var why = function (id) { return reason && reason[id] ? ' <span class="small muted">' + esc(reason[id]) + '</span>' : ""; };
      return '<div class="catbox' + (conOn ? "" : " catoff") + '" data-box="' + c.id + '">' +
        '<label class="check cathead"><input type="checkbox" class="catcb" value="' + c.id + '" data-hub="' + c.hub + '"' + (conOn ? " checked" : "") + '> <strong>' + esc(c.name) + '</strong>' + dev(c.hub) + '</label>' +
        '<p class="small muted">' + esc(c.desc) + '</p>' +
        '<div class="catfws"><label class="check"><input type="checkbox" checked disabled> <strong>' + esc(hub.short) + '</strong> <span class="small muted">anchor of this category' + (reason && reason[c.hub] ? ": " + esc(reason[c.hub]) : "") + '</span></label>' +
        c.frameworks.map(function (id) {
          var f = FW[id];
          return '<label class="check"><input type="checkbox" class="fwcb" value="' + id + '"' + (en[id] !== false ? " checked" : "") + '> <strong>' + esc(f.short) + '</strong>' +
            (id === "gdpr" ? ' <span class="small muted">(one record in both categories: ticking or unticking applies to both)</span>' : "") + why(id) + dev(id) + '</label>' +
            '<div class="small muted fwprev">' + esc(fwPreview(id)) + '</div>';
        }).join("") + '</div></div>';
    }).join("");
  }
  /* What a framework would look like if switched on now (1.25): how many requirements are linked to the anchor
     standard and how the status already recorded there would carry over. Indicative; profiles and direct assessments not included. */
  function fwPreview(fw) {
    var items = D.requirements[fw] || [], ai = !!AIFW[fw], linked = 0, cov = 0, part = 0;
    var st = ai ? function (x) { var v = reqCoverage(x).v; return v === "covered" ? "impl" : v === "partial" ? "prog" : v === "na" ? "na" : "none"; } : ctlStatus;
    items.forEach(function (it) {
      var sup = supRaw(it.id); if (!sup.length) return; linked++;
      var s2 = sup.map(st).filter(function (x) { return x !== "na"; }); if (!s2.length) return;
      var impl = s2.filter(function (x) { return x === "impl"; }).length;
      if (impl === s2.length && !it.beyond) cov++; else if (s2.some(function (x) { return x === "impl" || x === "prog"; })) part++;
    });
    var hub = ai ? "ISO 42001" : "ISO 27001", own = items.length - linked;
    return items.length + " requirements, " + linked + " linked to " + hub + (own ? ", " + own + " to assess on their own" : "") + "." +
      (cov + part ? " From what you have recorded in " + hub + ": " + cov + " would start as covered and " + part + " as partial (indicative)." : "");
  }
  function bindPicker(body, onChange) {
    $all(".catcb", body).forEach(function (cb) {
      cb.addEventListener("change", function () {
        if (!cb.checked && !$all(".catcb", body).some(function (x) { return x.checked; })) { cb.checked = true; toast("Keep at least one category"); return; }
        cb.closest(".catbox").classList.toggle("catoff", !cb.checked);
        if (onChange) onChange(cb, cb.dataset.hub);
      });
    });
    $all(".fwcb", body).forEach(function (cb) {
      cb.addEventListener("change", function () {
        $all('.fwcb[value="' + cb.value + '"]', body).forEach(function (o) { o.checked = cb.checked; });
        if (onChange) onChange(cb, cb.value);
      });
    });
  }
  function readPicker(body) {
    var e = {};
    $all(".catcb", body).forEach(function (cb) { e[cb.dataset.hub] = cb.checked; });
    $all(".fwcb", body).forEach(function (cb) { e[cb.value] = cb.checked; });
    return e;
  }

  /* ---------- AI governance: ISO 42001 as the anchor list ---------- */
  var acf = { q: "", group: "", status: "", fws: [], x: "" };
  function setReq(id, key, val) {
    var o = S.reqs[id] || {};
    if (val === "" || val == null) delete o[key]; else o[key] = val;
    if (Object.keys(o).some(function (k) { return o[k] !== "" && o[k] != null; })) S.reqs[id] = o; else delete S.reqs[id];
  }
  function renderControlsAI() {
    acf.fws = (acf.fws || []).filter(function (f) { return vis(f) && AIFW[f]; });
    var el = $("#view-controls"), items = D.requirements.iso42001, groups = [];
    items.forEach(function (c) { if (groups.indexOf(c.group) < 0) groups.push(c.group); });
    var h = '<div class="view-head"><div><h1>ISO/IEC 42001:2023 controls</h1>' +
      '<p>The anchor list for AI governance. Set status and owner here; click a row for all details. ' + (catOn("sec") ? "ISO 42001 is assessed on its own: an AI management system needs its own policy, risk assessment, impact assessment, audit and review, independent of ISO 27001." : "The Security category is off, so every item is assessed directly here.") + '</p></div>' +
      '<div class="toolbar"><button class="btn ghost" id="aiActs">Create actions for open gaps</button><button class="btn ghost" id="aiSoa">ISO 42001 SoA (CSV)</button><button class="btn" id="aiAssess">Gap assessment report</button></div></div>' +
      '<div class="toolbar">' +
      '<input type="search" id="aQ" placeholder="Search number, name or owner" value="' + esc(acf.q) + '" aria-label="Search ISO 42001 controls">' +
      '<select id="aG" aria-label="Filter by group"><option value="">All groups</option>' + groups.map(function (g) { return '<option' + (acf.group === g ? " selected" : "") + '>' + esc(g) + '</option>'; }).join("") + '</select>' +
      '<select id="aS" aria-label="Filter by status"><option value="">Any status</option>' + ["covered", "partial", "gap", "na"].map(function (v) { return '<option value="' + v + '"' + (acf.status === v ? " selected" : "") + '>' + covWord("iso42001", v) + '</option>'; }).join("") + '</select>' +
      '<select id="aF" aria-label="Add a framework filter"><option value="">' + (acf.fws.length ? "And also supports..." : "Supports framework...") + '</option>' + onList().filter(function (f) { return AIFW[f.id] && acf.fws.indexOf(f.id) < 0; }).map(function (f) { return '<option value="' + f.id + '">' + esc(f.short) + '</option>'; }).join("") + '</select>' +
      '<select id="aX" aria-label="More filters"><option value="">No extra filter</option>' + ["noowner", "unset", "noev"].concat(acf.x === "direct" ? ["direct"] : []).map(function (k) { return '<option value="' + k + '"' + (acf.x === k ? " selected" : "") + '>' + (k === "noev" ? "Implemented, no evidence" : XTXT[k]) + '</option>'; }).join("") + '</select>' +
      ownerSelect("aO") + '</div><div class="fchips" id="aChips"></div>' + ownDatalist() +
      '<div class="tablewrap"><table><thead><tr><th>Control</th><th>Name</th><th>Status</th><th class="hide-sm">Owner</th></tr></thead><tbody id="aBody"></tbody></table></div>';
    el.innerHTML = h;
    ["aQ", "aG", "aS", "aX"].forEach(function (id) {
      $("#" + id, el).addEventListener(id === "aQ" ? "input" : "change", function () {
        acf.q = $("#aQ", el).value; acf.group = $("#aG", el).value; acf.status = $("#aS", el).value; acf.x = $("#aX", el).value; fillControlsAI();
      });
    });
    bindOwner(el, "aO", fillControlsAI);
    $("#aF", el).addEventListener("change", function () { if (this.value && acf.fws.indexOf(this.value) < 0) acf.fws.push(this.value); renderControlsAI(); var f = $("#aF"); if (f) f.focus(); });
    bindChips($("#aChips", el), function (k) {
      if (k === "*") { acf = { q: "", group: "", status: "", fws: [], x: "" }; OWN = ""; }
      else if (k.indexOf("fw:") === 0) acf.fws = acf.fws.filter(function (f) { return f !== k.slice(3); });
      else if (k === "own") OWN = ""; else acf[k] = "";
      renderControlsAI();
    });
    $("#aiSoa", el).addEventListener("click", exportSoA42);
    $("#aiActs", el).addEventListener("click", function () { actionsForGaps("iso42001"); });
    $("#aiAssess", el).addEventListener("click", function () { openAssessment("iso42001"); });
    $("#aBody", el).addEventListener("change", function (e) {
      var t = e.target, id = t.dataset.rid; if (!id || !REQ[id]) return;
      if (t.classList.contains("inl-st")) {
        setReq(id, "status", t.value); save();
        var cv = reqCoverage(id); t.className = "inl inl-st s-" + cv.v;
        toast(REQ[id].item.ref + ": " + (t.value ? covWord("iso42001", t.value) : "calculated (" + covWord("iso42001", cv.v) + ")"));
      } else if (t.classList.contains("inl-ow")) {
        setReq(id, "owner", t.value.trim().slice(0, 120)); save(); toast(REQ[id].item.ref + " owner saved");
        var os = $("#aO", el); if (os) { var w = document.createElement("div"); w.innerHTML = ownerSelect("aO"); os.innerHTML = w.firstChild.innerHTML; os.value = OWN; }
        var dl = $("#ownList", el); if (dl) { var w2 = document.createElement("div"); w2.innerHTML = ownDatalist(); dl.innerHTML = w2.firstChild.innerHTML; }
      }
    });
    fillControlsAI();
  }
  function fillControlsAI() {
    var body = $("#aBody"); if (!body) return;
    var q = acf.q.trim().toLowerCase(), h = "", last = "", n = 0;
    D.requirements.iso42001.forEach(function (it) {
      var o = S.reqs[it.id] || {}, cv = reqCoverage(it.id), sup = REV[it.id] || [], secOn = catOn("sec");
      if (acf.group && it.group !== acf.group) return;
      if (acf.status && cv.v !== acf.status) return;
      if (acf.x === "noowner" && (cv.v === "na" || o.owner)) return;
      if (acf.x === "direct" && !(!cv.manual && secOn && sup.length)) return;
      if (acf.x === "unset" && cv.manual) return;
      if (acf.x === "noev" && (cv.v !== "covered" || evShared(it.id).length)) return;
      if (acf.fws.length && !acf.fws.every(function (f) { return vis(f) && ((D.map42 || {})[it.id] || []).some(function (r) { return REQ[r] && REQ[r].fw === f; }); })) return;
      if (!ownerMatch(o.owner)) return;
      if (q && ((it.ref || "") + " " + it.name + " " + (it.desc || "") + " " + (o.owner || "")).toLowerCase().indexOf(q) < 0) return;
      n++;
      if (it.group !== last) { h += '<tr class="grouprow"><td colspan="5">' + esc(it.group) + '</td></tr>'; last = it.group; }
      if (!catOn("sec")) sup = [];
      var autoTxt = "Not assessed";
      h += '<tr class="click" tabindex="0" data-req="' + esc(it.id) + '"><td class="id">' + esc(it.ref || it.id) + '</td><td>' + esc(it.name) + (it.desc ? '<div class="small muted">' + esc(it.desc) + '</div>' : "") + (o.gap && cv.v !== "covered" && cv.v !== "na" ? '<div class="gapline">Missing: ' + esc(gapShort(o.gap)) + '</div>' : "") + '</td>' +
        '<td><select class="inl inl-st s-' + cv.v + '" data-rid="' + esc(it.id) + '" aria-label="Status of ' + esc(it.ref) + '">' +
        '<option value=""' + (cv.manual ? "" : " selected") + '>' + esc(autoTxt) + '</option>' +
        ["covered", "partial", "gap", "na"].map(function (v) { return '<option value="' + v + '"' + (cv.manual && o.status === v ? " selected" : "") + '>' + covWord("iso42001", v) + '</option>'; }).join("") + '</select>' +
        '</td>' +
        '<td class="hide-sm"><input class="inl inl-ow" data-rid="' + esc(it.id) + '" list="ownList" value="' + esc(o.owner || "") + '" placeholder="Owner" aria-label="Owner of ' + esc(it.ref) + '"></td>' +
        '</tr>';
    });
    body.innerHTML = h || '<tr><td colspan="5" class="muted">No controls match the filters.</td></tr>';
    var ch = [], G = acf.status ? covWord("iso42001", acf.status) : "";
    if (acf.q.trim()) ch.push({ t: 'Search: "' + acf.q.trim() + '"', k: "q" });
    if (acf.group) ch.push({ t: acf.group, k: "group" });
    if (acf.status) ch.push({ t: G, k: "status" });
    acf.fws.forEach(function (f) { if (FW[f]) ch.push({ t: "Supports " + FW[f].short, k: "fw:" + f }); });
    if (acf.x) ch.push({ t: acf.x === "noev" ? "Implemented, no evidence" : XTXT[acf.x] || acf.x, k: "x" });
    if (OWN) ch.push({ t: OWN === "__none" ? "No owner" : "Owner: " + OWN, k: "own" });
    var cc = $("#aChips"); if (cc) { cc.innerHTML = fchips(ch) + (ch.length ? '<span class="small muted fcount">' + n + ' shown</span>' : ""); cc.hidden = !ch.length; }
  }

  /* ---------- Controls ---------- */
  var cf = { q: "", group: "", status: "", fws: [], x: "" }, SEL = {};
  /* Active filters as removable chips (1.26). list: [{ t: label, k: key }] */
  function fchips(list) {
    if (!list.length) return "";
    return '<span class="small muted">Filters:</span>' + list.map(function (f) { return '<button class="fchip" data-fclr="' + esc(f.k) + '" title="Remove this filter">' + esc(f.t) + ' <span aria-hidden="true">&times;</span><span class="sr">remove</span></button>'; }).join("") +
      (list.length > 1 ? '<button class="linkish small" data-fclr="*">Clear all</button>' : "");
  }
  function bindChips(box, clear) { box.addEventListener("click", function (e) { var b = e.target.closest("[data-fclr]"); if (b) { e.stopPropagation(); clear(b.dataset.fclr); } }); }
  var XTXT = { hcrit: "Health: critical", hrisk: "Health: at risk or critical", noowner: "Applicable, no owner", noev: "Implemented, no evidence", nomap: "Not linked to any framework switched on", unset: "Not assessed yet", direct: "Needs a direct assessment" };
  function bulkBar() {
    var n = Object.keys(SEL).length, b = $("#bulk"); if (!b) return;
    b.hidden = !n; $("#bulkN").textContent = n + " selected";
  }
  function renderControls() {
    if (curCat() === "ai") { renderControlsAI(); return; }
    cf.fws = (cf.fws || []).filter(function (f) { return vis(f) && !AIFW[f]; });
    var el = $("#view-controls");
    var groups = [];
    D.iso27001.forEach(function (c) { if (groups.indexOf(c.group) < 0) groups.push(c.group); });
    var h = '<div class="view-head"><div><h1>ISO/IEC 27001:2022 controls</h1>' +
      '<p>The anchor list for information security. Record status, owner and evidence once; DORA, NIS2, GDPR and CBC coverage is calculated from it. ISO 42001 is assessed separately. Click the number or name for details and mappings.</p></div><div class="toolbar"><button class="btn ghost" id="cActs">Create actions for controls not started</button></div></div>' +
      '<div class="toolbar">' +
      '<input type="search" id="cQ" placeholder="Search number, name or owner" value="' + esc(cf.q) + '" aria-label="Search controls">' +
      '<select id="cG" aria-label="Filter by group"><option value="">All groups</option>' + groups.map(function (g) { return '<option' + (cf.group === g ? " selected" : "") + '>' + esc(g) + '</option>'; }).join("") + '</select>' +
      '<select id="cS" aria-label="Filter by status"><option value="">Any status</option>' + STATUS.map(function (s) { return '<option value="' + s.v + '"' + (cf.status === s.v ? " selected" : "") + '>' + s.t + '</option>'; }).join("") + '</select>' +
      '<select id="cF" aria-label="Add a framework filter"><option value="">' + (cf.fws.length ? "And also supports..." : "Supports framework...") + '</option>' + onList().filter(function (f) { return f.id !== "iso27001" && f.id !== "iso42001" && !AIFW[f.id] && cf.fws.indexOf(f.id) < 0; }).map(function (f) { return '<option value="' + f.id + '">' + esc(f.short) + '</option>'; }).join("") + '</select>' +
      '<select id="cX" aria-label="More filters"><option value="">No extra filter</option>' + ["hcrit", "hrisk", "noowner", "noev", "nomap"].map(function (k) { return '<option value="' + k + '"' + (cf.x === k ? " selected" : "") + '>' + XTXT[k] + '</option>'; }).join("") + '</select>' +
      ownerSelect("cO") + '<button class="btn ghost" data-goto="questionnaire">Questionnaire</button>' +
      '</div><div class="fchips" id="cChips"></div>' + ownDatalist() + '<div class="bulkbar" id="bulk" hidden><strong id="bulkN"></strong>' +
      '<select id="bSt" aria-label="Set status"><option value="">Status: keep</option>' + STATUS.filter(function (s2) { return s2.v !== "na"; }).map(function (s2) { return '<option value="' + s2.v + '">' + s2.t + '</option>'; }).join("") + '</select>' +
      '<select id="bAp" aria-label="Set applicability"><option value="">Applicable: keep</option><option value="yes">Applicable</option><option value="no">Not applicable</option></select>' +
      '<input type="text" id="bOw" placeholder="Owner: keep" aria-label="Set owner">' +
      '<input type="text" id="bJu" placeholder="Justification: keep" aria-label="Set justification">' +
      '<button class="btn small" id="bGo">Apply</button><button class="btn ghost small" id="bClr">Clear selection</button></div>' +
      '<div class="tablewrap"><table><thead><tr><th class="cb"><input type="checkbox" id="cAll" aria-label="Select all shown controls"></th><th>No.</th><th>Name</th><th>Status</th><th class="hide-sm">Owner</th><th class="hide-sm">Maps to</th></tr></thead><tbody id="cBody"></tbody></table></div>';
    el.innerHTML = h;
    $("#cActs", el).addEventListener("click", function () { actionsForGaps("iso27001"); });
    $("#cAll", el).addEventListener("change", function () {
      var on2 = this.checked;
      $all("#cBody input.rowcb").forEach(function (cb) { cb.checked = on2; if (on2) SEL[cb.value] = 1; else delete SEL[cb.value]; });
      bulkBar();
    });
    $("#cBody", el).addEventListener("change", function (e) {
      if (!e.target.classList.contains("rowcb")) return;
      if (e.target.checked) SEL[e.target.value] = 1; else delete SEL[e.target.value];
      bulkBar();
    });
    $("#bClr", el).addEventListener("click", function () { SEL = {}; fillControls(); bulkBar(); });
    $("#bGo", el).addEventListener("click", function () {
      var ids = Object.keys(SEL), st = $("#bSt", el).value, ap = $("#bAp", el).value, ow = $("#bOw", el).value.trim(), ju = $("#bJu", el).value.trim();
      if (!st && !ap && !ow && !ju) { toast("Choose something to change"); return; }
      ids.forEach(function (id) { var c = ctl(id); if (st) c.status = st; if (ap) c.applicable = ap === "yes"; if (ow) c.owner = ow; if (ju) c.justification = ju; });
      save(); SEL = {}; toast(ids.length + " controls updated"); renderControls();
    });
    ["cQ", "cG", "cS", "cX"].forEach(function (id) {
      $("#" + id, el).addEventListener(id === "cQ" ? "input" : "change", function () {
        cf.q = $("#cQ", el).value; cf.group = $("#cG", el).value; cf.status = $("#cS", el).value; cf.x = $("#cX", el).value; fillControls();
      });
    });
    $("#cF", el).addEventListener("change", function () { if (this.value && cf.fws.indexOf(this.value) < 0) cf.fws.push(this.value); renderControls(); var f = $("#cF"); if (f) f.focus(); });
    bindChips($("#cChips", el), function (k) {
      if (k === "*") { cf = { q: "", group: "", status: "", fws: [], x: "" }; OWN = ""; }
      else if (k.indexOf("fw:") === 0) cf.fws = cf.fws.filter(function (f) { return f !== k.slice(3); });
      else if (k === "own") OWN = ""; else cf[k] = "";
      renderControls();
    });
    bindOwner(el, "cO", fillControls);
    $("#cBody", el).addEventListener("change", function (e) {
      var t = e.target, id = t.dataset.id; if (!id || !ISO[id]) return;
      var c = ctl(id);
      if (t.classList.contains("inl-st")) {
        if (t.value === "na") c.applicable = false; else { c.applicable = true; c.status = t.value; }
        t.className = "inl inl-st s-" + t.value; save(); toast(label(ISO[id]) + ": " + statusText(t.value));
        if (t.value === "na" && !String(c.justification || "").trim()) { openControl(id); var pj = $("#pJust"); if (pj) { pj.focus(); toast("Not applicable: write the justification for the Statement of Applicability"); } }
      } else if (t.classList.contains("inl-ow")) {
        c.owner = t.value.trim().slice(0, 120); save(); toast(label(ISO[id]) + " owner saved");
        var os = $("#cO", el); if (os) { var w = document.createElement("div"); w.innerHTML = ownerSelect("cO"); os.innerHTML = w.firstChild.innerHTML; os.value = OWN; }
        var dl = $("#ownList", el); if (dl) { var w2 = document.createElement("div"); w2.innerHTML = ownDatalist(); dl.innerHTML = w2.firstChild.innerHTML; }
      }
    });
    fillControls();
  }
  function fillControls() {
    var q = cf.q.trim().toLowerCase(), rows = "", lastGroup = "", n = 0;
    D.iso27001.forEach(function (c) {
      var st = ctlStatus(c.id), rec = S.controls[c.id] || {};
      var maps = D.map[c.id] || [];
      if (cf.group && c.group !== cf.group) return;
      if (cf.status && st !== cf.status) return;
      if (cf.fws.length && !cf.fws.every(function (f) { return vis(f) && maps.some(function (r) { return REQ[r] && REQ[r].fw === f; }); })) return;
      if (cf.x === "nomap" && maps.some(function (r) { return REQ[r] && vis(REQ[r].fw); })) return;
      if (cf.x === "noowner" && (st === "na" || rec.owner)) return;
      if (cf.x === "noev" && (st !== "impl" || hasEv(c.id))) return;
      var hl = ctlHealth(c.id);
      if (cf.x === "hcrit" && !(hl && hl.k === "crit")) return;
      if (cf.x === "hrisk" && !(hl && hl.k !== "ok")) return;
      if (!ownerMatch(rec.owner)) return;
      if (q && (label(c) + " " + c.name + " " + (c.desc || "") + " " + (rec.owner || "")).toLowerCase().indexOf(q) < 0) return;
      if (c.group !== lastGroup) { rows += '<tr class="grouprow"><td colspan="6">' + esc(c.group) + '</td></tr>'; lastGroup = c.group; }
      var fws = {}; maps.forEach(function (r) { if (REQ[r] && vis(REQ[r].fw)) fws[REQ[r].fw] = 1; });
      rows += '<tr class="click" tabindex="0" data-ctl="' + esc(c.id) + '"><td class="cb"><input type="checkbox" class="rowcb" value="' + esc(c.id) + '"' + (SEL[c.id] ? " checked" : "") + ' aria-label="Select ' + esc(label(c)) + '"></td><td class="id">' + esc(label(c)) + '</td><td>' + esc(c.name) + (hl ? ' ' + healthPill(hl) : "") + (c.desc ? '<div class="small muted">' + esc(c.desc) + '</div>' : "") + ((S.controls[c.id] || {}).gap && ["impl", "na"].indexOf(ctlStatus(c.id)) < 0 ? '<div class="gapline">Missing: ' + esc(gapShort(S.controls[c.id].gap)) + '</div>' : "") + evCount(c.id, st) + '</td>' +
        '<td><select class="inl inl-st s-' + st + '" data-id="' + esc(c.id) + '" aria-label="Status of ' + esc(label(c)) + '">' + STATUS.map(function (s2) { return '<option value="' + s2.v + '"' + (st === s2.v ? " selected" : "") + '>' + s2.t + '</option>'; }).join("") + '</select></td>' +
        '<td class="hide-sm"><input class="inl inl-ow" data-id="' + esc(c.id) + '" list="ownList" value="' + esc(rec.owner || "") + '" placeholder="Owner" aria-label="Owner of ' + esc(label(c)) + '"></td>' +
        '<td class="hide-sm"><div class="chips">' + Object.keys(fws).map(function (f) { return '<span class="chip fw-' + f + '">' + esc(FW[f].short) + '</span>'; }).join("") + '</div></td></tr>';
      n++;
    });
    $("#cBody").innerHTML = rows || '<tr><td colspan="6" class="empty">No controls match the filters.</td></tr>';
    var ch = [];
    if (cf.q.trim()) ch.push({ t: 'Search: "' + cf.q.trim() + '"', k: "q" });
    if (cf.group) ch.push({ t: cf.group, k: "group" });
    if (cf.status) ch.push({ t: statusText(cf.status), k: "status" });
    cf.fws.forEach(function (f) { if (FW[f]) ch.push({ t: "Supports " + FW[f].short, k: "fw:" + f }); });
    if (cf.x) ch.push({ t: XTXT[cf.x] || cf.x, k: "x" });
    if (OWN) ch.push({ t: OWN === "__none" ? "No owner" : "Owner: " + OWN, k: "own" });
    var cc = $("#cChips"); if (cc) { cc.innerHTML = fchips(ch) + (ch.length ? '<span class="small muted fcount">' + n + ' shown</span>' : ""); cc.hidden = !ch.length; }
    bulkBar();
  }

  function evCount(id, st) {
    var n = evTicked(id), t = evParts(id).length;
    if (!t || st === "na" || (!n && st !== "impl")) return "";
    return '<div class="evcnt' + (n === t ? " full" : "") + '">Typical evidence seen: ' + n + ' of ' + t + '</div>';
  }
  function openControl(id) {
    var c = ISO[id]; if (!c) return;
    var r = ctl(id);
    var maps = D.map[id] || [];
    var byFw = {};
    maps.forEach(function (rid) { if (REQ[rid] && vis(REQ[rid].fw)) (byFw[REQ[rid].fw] = byFw[REQ[rid].fw] || []).push(REQ[rid].item); });
    var h = '<p class="small muted">' + esc(c.group) + '</p>' + '<p class="small rsrc">Official source: ' + srcA(srcOf("iso27001", c), "ISO/IEC 27001 on iso.org") + ' <span class="muted">(ISO publishes no page per control; the text is in the purchased standard)</span></p>' + (c.desc ? '<p class="desc">' + esc(c.desc) + '</p>' : "") + (c.note ? '<div class="fwnote">' + esc(c.note) + '</div>' : "") +
      '<div class="row2"><div class="field"><label for="pStatus">Status</label><select id="pStatus">' + STATUS.filter(function (s) { return s.v !== "na"; }).map(function (s) { return '<option value="' + s.v + '"' + (r.status === s.v ? " selected" : "") + '>' + s.t + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="pApp">Applicable</label><select id="pApp"><option value="yes"' + (r.applicable !== false ? " selected" : "") + '>Yes</option><option value="no"' + (r.applicable === false ? " selected" : "") + '>No (excluded)</option></select></div></div>' +
      '<div class="field"><label for="pJust">Justification (for the Statement of Applicability)</label><textarea id="pJust" placeholder="Why it is included or excluded">' + esc(r.justification) + '</textarea></div>' +
      '<div class="row2"><div class="field"><label for="pOwner">Owner</label><input type="text" id="pOwner" value="' + esc(r.owner) + '"></div>' +
      '<div class="field"><label for="pRev">Last reviewed</label><input type="date" id="pRev" value="' + esc(r.reviewed) + '">' +
      (ctlNext(id) ? '<div class="small muted">Next review: ' + duePill(ctlNext(id)) + '</div>' : "") + '</div></div>' + healthBlock(id) +
      (evParts(id).length ? '<fieldset class="evchk"><legend>Typical evidence <span class="small muted">tick what you have seen (' + evTicked(id) + ' of ' + evParts(id).length + ')</span></legend>' + evParts(id).map(function (x, i) {
        return '<label class="check small"><input type="checkbox" class="evck" value="' + esc(x) + '"' + ((r.evChk || []).indexOf(x) >= 0 ? " checked" : "") + '> ' + esc(x) + '</label>';
      }).join("") + '</fieldset>' : "") +
      '<div class="field"><label for="pEv">Evidence notes</label><textarea id="pEv" placeholder="Where the evidence is and what it is">' + esc(r.evidence) + '</textarea></div>' +
      '<div class="field"><label for="pGap">Gap / finding <span class="small muted">(for the assessment report; leave empty to generate it)</span></label><textarea id="pGap" placeholder="What is missing or not working">' + esc(r.gap || "") + '</textarea></div>' +
      '<div class="field"><label for="pRec">Recommendation</label><textarea id="pRec" placeholder="What should be done">' + esc(r.rec || "") + '</textarea></div>' +
      '<div class="field"><label for="pNotes">Notes</label><textarea id="pNotes">' + esc(r.notes) + '</textarea></div>' +
      '<button class="btn" id="pSave">Save</button>';
    h += evidenceBlock(id) + historyBlock(id);
    if (TX[id]) h += '<p class="maphead">Your licensed text</p><div class="licensed">' + esc(TX[id]) + '</div>';
    h += '<p class="maphead">Mapped requirements</p>';
    if (!maps.length) h += '<p class="small muted">No direct mapping in v1.</p>';
    D.frameworks.forEach(function (f) {
      if (!byFw[f.id]) return;
      h += '<h3 class="small">' + esc(f.short) + '</h3><ul class="maplist">' + byFw[f.id].map(function (it) {
        var cv = reqCoverage(it.id);
        return '<li><button class="linkish ref" data-req="' + esc(it.id) + '">' + esc(it.ref || it.id) + '</button>' + esc(it.name) + ' <span class="pill s-' + cv.v + '">' + COVTXT[cv.v] + '</span>' + (it.hint ? '<div class="small muted">' + esc(it.hint) + '</div>' : "") + '</li>';
      }).join("") + '</ul>';
    });
    openPanel(label(c) + " " + c.name, h, function (body) {
      bindEvidence(body, id, function () { openControl(id); });
      $all(".evck", body).forEach(function (cb) {
        cb.addEventListener("change", function () {
          r.evChk = $all(".evck", body).filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
          if (!r.evChk.length) delete r.evChk;
          save();
          var lg = $(".evchk legend .muted", body); if (lg) lg.textContent = "tick what you have seen (" + evTicked(id) + " of " + evParts(id).length + ")";
          if ($("#cBody")) fillControls();
        });
      });
      $("#pSave", body).addEventListener("click", function () {
        r.status = $("#pStatus", body).value;
        r.applicable = $("#pApp", body).value === "yes";
        r.justification = $("#pJust", body).value.trim();
        r.owner = $("#pOwner", body).value.trim();
        r.reviewed = $("#pRev", body).value;
        r.evidence = $("#pEv", body).value.trim();
        r.notes = $("#pNotes", body).value.trim();
        r.gap = $("#pGap", body).value.trim(); r.rec = $("#pRec", body).value.trim();
        save(); toast("Saved " + label(c)); closePanel(); render(current);
      });
    });
  }

  /* ---------- Frameworks ---------- */
  var activeFw = "dora", ff = { cov: "" };
  function profCard(pfr, fwKey) {
    var infoFw = fwKey || activeFw;
    var d = pfr.def, v = profVals(pfr.key), n = profAnswered(pfr.key), open = n < d.fields.length;
    return '<details class="card profcard"' + (open ? " open" : "") + '><summary><strong>' + esc(d.title) + '</strong> <span class="small muted">' + n + ' of ' + d.fields.length + ' answered' + (open ? " (unanswered questions exclude nothing)" : "") + '</span></summary>' +
      '<p class="small">' + esc(d.intro) + ' Not sure? Leave a question unanswered: nothing is excluded until you answer. <a href="#" data-gloss="profile">What is a profile?</a></p><div class="profgrid">' + d.fields.map(function (fl) {
        /* Plain question first; the legal label and the full detail stay one click away. */
        return '<div class="field pfield"><label><span>' + esc(fl.ask || fl.label) + (fl.ask ? ' <span class="small muted">(' + esc(fl.label) + ')</span>' : "") + '</span><select data-prof="' + esc(pfr.key) + '" data-pf="' + esc(fl.id) + '"><option value="">Not answered</option>' +
          fl.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (v[fl.id] === o[0] ? " selected" : "") + '>' + esc(o[1]) + '</option>'; }).join("") + '</select></label>' +
          (fl.hint ? '<span class="small">' + esc(fl.hint) + (fl.gloss ? ' <a href="#" data-gloss="' + esc(fl.gloss) + '">What is this?</a>' : "") + '</span><details class="small muted"><summary>Legal detail</summary>' + esc(fl.help) + '</details>' : '<span class="small muted">' + esc(fl.help) + '</span>') + '</div>';
      }).join("") + '</div>' + ((D.infoOnly || {})[infoFw] ? '<p class="small muted">' + esc(D.infoOnly[infoFw]) + '</p>' : "") + '</details>';
  }
  /* Territorial notes with official sources (D.whereApplies). The RTS follows DORA and the Implementing Regulation follows NIS2. */
  function whereCard(fw) {
    var W = D.whereApplies, L = W && W.sets[{ rts: "dora", nis2ir: "nis2" }[fw] || fw];
    if (!L) return "";
    return '<details class="card profcard wherecard"><summary><strong>Where it applies</strong> <span class="small muted">' + (L === W.sets.nis2 ? "Cyprus, EEA and fines" : "EU and EEA") + '</span></summary><dl>' +
      L.map(function (x) {
        return '<dt>' + esc(x.t) + '</dt><dd class="small">' + esc(x.d) + '<span class="wheresrc">Source: ' + x.src.map(function (s) { return '<a href="' + esc(s[1]) + '" target="_blank" rel="noopener">' + esc(s[0]) + '</a>'; }).join(" · ") + '</span></dd>';
      }).join("") + '</dl><p class="small muted">Checked on ' + esc(W.asOf) + '. These notes are reviewed by hand, not by the weekly source check. In our own words, not legal advice: the official text prevails.</p></details>';
  }
  function renderFrameworks() {
    var el = $("#view-frameworks"), cat = curCat();
    var list = catFws(cat, false);
    if (!list.length) {
      el.innerHTML = '<div class="view-head"><div><h1>Framework view: ' + esc(CAT[cat].short) + '</h1><p>' + (cat === "ai" ? "This project has ISO 42001 only in AI governance. Turn on the EU AI Act, the NIST AI RMF or GDPR with Choose standards." : "This project uses ISO 27001 only. Turn on DORA, NIS2, GDPR or CBC with Choose standards.") + '</p></div></div>' +
        '<button class="btn" id="fwEnable">Choose standards</button>';
      $("#fwEnable", el).addEventListener("click", chooseStandards);
      return;
    }
    if (!list.some(function (x) { return x.id === activeFw; })) activeFw = list[0].id;
    var aiView = cat === "ai" && activeFw === "gdpr", isAiFw = !!AIFW[activeFw], hub = isAiFw ? "ISO 42001" : "ISO 27001";
    var f = FW[activeFw], app = activeFw === "aiact" ? aiAppMap() : null, pfr = profOf(activeFw);
    var items = D.requirements[activeFw];
    var sum = aiView && !ff.all ? sumOf(itemsIn("gdpr", "ai")) : fwSummary(activeFw);
    var h = '<div class="view-head"><div><h1>Framework view: ' + esc(CAT[cat].short) + '</h1><p>' + (isAiFw ? "Each requirement with the ISO 42001 items that support it. Coverage is calculated from their status unless you assess the requirement directly." + " Items that ask for more than ISO 42001 (legal specifics in the AI Act) stay Partial until you assess them directly."
      : catOn("sec") ? "Each requirement with the ISO 27001 items that support it. Coverage is calculated from control status unless you assess the requirement directly." : "The Security category is off: assess each requirement directly (click a row).") + '</p></div></div>' +
      '<div class="fwtabs" role="group" aria-label="Choose framework">' + list.map(function (x) { return '<button data-fw="' + x.id + '" aria-pressed="' + (x.id === activeFw) + '">' + esc(x.short) + '</button>'; }).join("") + '</div>' +
      '<div class="fwnote"><strong>' + esc(f.name) + '.</strong> ' + esc(f.note) + ' <a href="' + esc(f.source) + '" target="_blank" rel="noopener">Source</a>' +
      (activeFw === "gdpr" && catOn("sec") && catOn("ai") ? '<br><span class="small">One record in both categories: what you change here also changes under ' + (cat === "ai" ? "Security" : "AI governance") + '.</span>' : "") + '</div>' +
      (aiView ? '<label class="check small"><input type="checkbox" id="fAll"' + (ff.all ? " checked" : "") + '> Show all GDPR articles (the AI-relevant ones are shown by default)</label>' : "") +
      (app ? (app.known ? '<div class="fwnote small">Applicability comes from your <a href="#" data-goto="aisystems">AI systems register</a>: ' + Object.keys(app.by).length + ' of ' + items.length + ' articles apply to at least one active system; the others count as not applicable. This is indicative; set an article yourself to override it.</div>'
        : '<div class="fwnote small"><strong>Which articles apply to you?</strong> That depends on your role and the risk class of each AI system. Add your systems to the <a href="#" data-goto="aisystems">AI systems register</a> and this view keeps only the articles that apply. Until then all articles are shown.</div>') : "") +
      (pfr ? profCard(pfr) : (D.infoOnly || {})[activeFw] ? '<details class="card profcard"><summary><strong>' + (activeFw === "csf" || activeFw === "soc2" ? "Not listed as items" : activeFw === "cbc" ? "Paragraphs not assessed" : "Articles not assessed") + '</strong></summary><p class="small muted">' + esc(D.infoOnly[activeFw]) + '</p></details>' : "") +
      whereCard(activeFw) + milesLine(activeFw) +
      '<div class="card fwscore"><strong>Score ' + fwScore(sum) + '%</strong> <span class="small muted">partial counts as half; not applicable left out</span>' + covBar5(fwBreak(activeFw, cat), f.short) + '</div>' +
      '<div class="grid g4">' + stat(sum.covered, "Covered") + stat(sum.partial, "Partial") + stat(sum.gap, "Gap" + (unOf(activeFw, cat) ? ", " + unOf(activeFw, cat) + " of them not assessed" : "")) + stat(sum.na, "Not applicable") + '</div>' +
      '<div class="toolbar" style-free><select id="fCov" aria-label="Filter by coverage"><option value="">All requirements</option>' +
      ["covered", "partial", "gap", "na"].map(function (v) { return '<option value="' + v + '"' + (ff.cov === v ? " selected" : "") + '>' + COVTXT[v] + '</option>'; }).join("") + '<option value="direct"' + (ff.cov === "direct" ? " selected" : "") + '>Needs a direct assessment</option>' +
      (sfAny(items.map(function (x) { return x.id; })) ? '<option value="sf"' + (ff.cov === "sf" ? " selected" : "") + '>Supervisory focus only (' + items.filter(function (x) { return sfOf(x.id).length; }).length + ')</option>' : "") + '</select>' + ownerSelect("fO") +
      '<button class="btn ghost" id="fExport">Export this gap report (CSV)</button><button class="btn ghost" id="fActs">Create actions for open gaps</button><button class="btn ghost" id="fNa">Mark several as not applicable</button><button class="btn ghost" id="fEvi">Evidence index (CSV)</button><button class="btn" id="fAssess">Gap assessment report</button></div>' +
      (ff.cov || OWN ? '<div class="fchips" id="fChips">' + fchips([].concat(ff.cov ? [{ t: ff.cov === "direct" ? "Needs a direct assessment" : ff.cov === "sf" ? "Supervisory focus only" : COVTXT[ff.cov], k: "cov" }] : [], OWN ? [{ t: OWN === "__none" ? "No owner" : "Owner: " + OWN, k: "own" }] : [])) + '</div>' : "") +
      '<div class="tablewrap"><table><thead><tr><th>Ref.</th><th>Requirement</th><th>Coverage</th><th class="hide-sm">Owner</th><th class="hide-sm">Supported by ' + hub + '</th></tr></thead><tbody>';
    var last = "";
    items.forEach(function (it) {
      var cov = reqCoverage(it.id);
      if (ff.cov === "direct") { if (!((it.beyond || !supRaw(it.id).length) && !cov.manual && cov.v !== "na")) return; }
      else if (ff.cov === "sf") { if (!sfOf(it.id).length) return; }
      else if (ff.cov && cov.v !== ff.cov) return;
      if (OWN && !reqOwnerMatch(it.id)) return;
      if (aiView && !ff.all && !it.ai) return;
      if (it.group !== last) { h += '<tr class="grouprow"><td colspan="5">' + esc(it.group) + '</td></tr>'; last = it.group; }
      var sup = supIds(it.id);
      var sfl = sfOf(it.id);
      h += '<tr class="click" tabindex="0" data-req="' + esc(it.id) + '"><td class="id">' + esc(it.ref || it.id) + '</td><td>' + esc(it.name) + (sfl.length ? ' ' + sfTag(sfl.length) : "") +
        ((it.desc || it.hint) ? '<div class="small muted">' + esc(it.desc || it.hint) + '</div>' : "") + (it.from ? '<div class="small muted">Applies from: ' + esc(it.from) + '</div>' : "") +
        (pfr && cov.v !== "na" ? profNotes(it, pfr).map(function (t) { return '<div class="small fwnote">' + esc(t) + '</div>'; }).join("") : "") +
        ((S.reqs[it.id] || {}).gap && cov.v !== "covered" && cov.v !== "na" ? '<div class="gapline">Missing: ' + esc(gapShort((S.reqs[it.id] || {}).gap)) + '</div>' : "") + '</td>' +
        '<td><span class="pill s-' + cov.v + '">' + COVTXT[cov.v] + '</span>' + (cov.manual ? ' <span class="small muted">assessed</span>' : "") + (cov.reg ? ' <span class="small muted">per register</span>' : "") + (cov.prof ? ' <span class="small muted" title="' + esc(cov.why) + '">per profile</span>' : "") + (cov.none && !cov.off ? ' <span class="small muted">no ' + hub + ' link</span>' : "") +
        (app && app.known && app.by[it.id] && !cov.manual ? '<div class="small muted">Applies: ' + esc(app.by[it.id].map(function (s) { return s.name; }).slice(0, 3).join(", ") + (app.by[it.id].length > 3 ? " +" + (app.by[it.id].length - 3) : "")) + '</div>' : "") +
        (it.beyond && !cov.manual && cov.v !== "na" ? '<div class="beyond" title="' + esc(it.beyond) + '">' + (activeFw === "nistrmf" ? "+ more than ISO 42001" : activeFw === "soc2" || activeFw === "csf" ? "+ more than ISO 27001" : "+ regulatory specifics") + '</div>' : "") + '</td>' +
        '<td class="hide-sm small">' + esc((S.reqs[it.id] || {}).owner || "") + '</td>' +
        '<td class="hide-sm"><div class="chips">' + sup.map(supChip).join("") + '</div></td></tr>';
    });
    h += '</tbody></table></div>';
    el.innerHTML = h.replace(/ style-free/g, ""); setWidths(el);
    $all(".fwtabs button", el).forEach(function (b) { b.addEventListener("click", function () { activeFw = b.dataset.fw; ff.cov = ""; renderFrameworks(); }); });
    $("#fCov", el).addEventListener("change", function () { ff.cov = this.value; renderFrameworks(); });
    var fch = $("#fChips", el); if (fch) bindChips(fch, function (k) { if (k === "*" || k === "cov") ff.cov = ""; if (k === "*" || k === "own") OWN = ""; renderFrameworks(); });
    var fa = $("#fAll", el); if (fa) fa.addEventListener("change", function () { ff.all = this.checked; renderFrameworks(); });
    $all("select[data-prof]", el).forEach(function (sel) {
      sel.addEventListener("change", function () {
        var k = this.getAttribute("data-prof"); S.profile = S.profile || {}; S.profile[k] = S.profile[k] || {};
        if (this.value) S.profile[k][this.getAttribute("data-pf")] = this.value; else delete S.profile[k][this.getAttribute("data-pf")];
        var pf = this.getAttribute("data-pf");
        save(); renderFrameworks(); var p = $(".profcard", el); if (p) p.open = true;
        var s2 = $('select[data-pf="' + pf + '"]', el); if (s2) s2.focus({ preventScroll: true });
      });
    });
    bindOwner(el, "fO", renderFrameworks);
    $("#fExport", el).addEventListener("click", function () { exportGap(activeFw); });
    $("#fActs", el).addEventListener("click", function () { actionsForGaps(activeFw, aiView && !ff.all ? itemsIn("gdpr", "ai") : null); });
    $("#fAssess", el).addEventListener("click", function () { openAssessment(activeFw); });
    $("#fNa", el).addEventListener("click", function () { bulkNa(activeFw); });
    $("#fEvi", el).addEventListener("click", function () { exportEvIndex(activeFw); });
  }
  function openReq(rid) {
    var R = REQ[rid]; if (!R) return;
    var it = R.item, o = S.reqs[rid] || {}, cov = reqCoverage(rid), sup = supIds(rid), hub = hubOf(rid);
    var is42 = R.fw === "iso42001";
    var ap = R.fw === "aiact" ? aiApplies(rid) : null;
    var h = '<p class="small muted">' + esc(FW[R.fw].name) + (R.fw === "soc2" ? " · criterion number from the AICPA Trust Services Criteria; title and summary in our own words, not the AICPA text" : "") + (R.fw === "csf" ? " · official subcategory text from the NIST Cybersecurity Framework 2.0 Core (NIST CSWP 29); short title and question in our own words" : "") + (R.fw === "nistrmf" ? " · official subcategory text from the NIST AI RMF Core (NIST AI 100-1); the source link opens the Playbook guidance for it" : "") + '</p>' +
      '<p class="small rsrc">Official source: ' + srcA(srcOf(R.fw, it)) + '</p>' + ((it.desc || it.hint) ? '<p class="desc">' + esc(it.desc || it.hint) + '</p>' : "") + sfBox(sfOf(rid), false) +
      (it.from ? '<p class="small"><strong>Applies from:</strong> ' + esc(it.from) + '</p>' : "") +
      (ap ? '<div class="fwnote small">' + (!ap.known ? "Add your AI systems to the register to see whether this article applies to you." :
        ap.on ? "Applies, according to your AI systems register (indicative), to: " + esc(ap.by.map(function (s) { return s.name; }).join(", ")) + "." :
        "Does not apply to any active system in your AI systems register (indicative), so it counts as not applicable. Set your own assessment if you disagree.") + '</div>' : "") +
      (profOf(R.fw) ? profNotes(it, profOf(R.fw)).map(function (t) { return '<div class="fwnote small">' + esc(t) + '</div>'; }).join("") : "") +
      '<p>Coverage now: <span class="pill s-' + cov.v + '">' + COVTXT[cov.v] + '</span>' + (cov.manual ? ' <span class="small muted">(your assessment)</span>' : cov.reg ? ' <span class="small muted">(from the AI systems register)</span>' : cov.prof ? ' <span class="small muted">(per profile: ' + esc(cov.why) + ')</span>' : sup.length ? ' <span class="small muted">(calculated from ' + hub + ')</span>' : "") + (cov.capped ? ' <span class="small muted">every linked ' + hub + ' item is implemented; confirm the part beyond ' + hub + ' to mark it covered</span>' : "") + '</p>' +
      (it.beyond ? '<div class="fwnote"><strong>Beyond ' + hub + ':</strong> ' + esc(it.beyond) + ' ' + hub + ' gives evidence but does not cover this. Assess it directly.</div>' : "") +
      '<div class="row2"><div class="field"><label for="rSt">Your assessment</label><select id="rSt"><option value="">' + (sup.length || (ap && ap.known) ? "Use the calculation" : "Not assessed") + '</option>' +
      ["covered", "partial", "gap", "na"].map(function (v) { return '<option value="' + v + '"' + (o.status === v ? " selected" : "") + '>' + (is42 && v === "covered" ? "Implemented" : is42 && v === "partial" ? "In progress" : is42 && v === "gap" ? "Not started" : COVTXT[v]) + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="rOwner">Owner</label><input type="text" id="rOwner" value="' + esc(o.owner || "") + '"></div></div>' +
      '<div class="row2"><div class="field"><label for="rRev">Last reviewed</label><input type="date" id="rRev" value="' + esc(o.reviewed || "") + '"></div>' +
      '<div class="field"><label for="rDue">Target date</label><input type="date" id="rDue" value="' + esc(o.due || "") + '"></div></div>' +
      (is42 ? '<div class="field"><label for="rJust">Justification (for the ISO 42001 Statement of Applicability)</label><textarea id="rJust">' + esc(o.justification || "") + '</textarea></div>' : "") +
      '<div class="field"><label for="rGap">Gap / finding <span class="small muted">(for the assessment report; leave empty to generate it)</span></label><textarea id="rGap" placeholder="What is missing or not working">' + esc(o.gap || "") + '</textarea></div>' +
      '<div class="field"><label for="rRec">Recommendation</label><textarea id="rRec" placeholder="What should be done">' + esc(o.rec || "") + '</textarea></div>' +
      '<div class="field"><label for="rNote">Notes</label><textarea id="rNote">' + esc(o.note || "") + '</textarea></div>' +
      '<button class="btn" id="rSave">Save</button>';
    h += evidenceBlock(rid) + historyBlock(rid);
    if (TX[rid]) h += '<p class="maphead">Your text</p><div class="licensed">' + esc(TX[rid]) + '</div>';
    if (R.fw !== "iso42001") h += '<p class="maphead">Supported by ' + hub + '</p>';
    if (R.fw === "iso42001") { /* independent: nothing supports it */ }
    else if (!sup.length) h += '<p class="small muted">' + (supRaw(rid).length ? "The " + (hub === "ISO 42001" ? "AI governance" : "Security") + " category is off, so " + hub + " is not used. Assess it directly." : "No " + hub + " item maps to this requirement. Assess it directly.") + '</p>';
    else h += '<ul class="maplist">' + sup.map(function (s2) {
      var st = supSt(s2);
      return '<li>' + supChip(s2) + ' ' + esc(supName(s2)) + ' <span class="pill s-' + st + '">' + statusText(st) + '</span></li>';
    }).join("") + '</ul>';
    var xls = (XL[rid] || []).filter(function (x) { return vis(REQ[x.to].fw) && catFws(curCat()).some(function (f) { return f.id === REQ[x.to].fw; }); });
    if (xls.length) h += '<p class="maphead">Linked in other frameworks</p><p class="small muted">Same subject in another law or standard (indicative). Questionnaire answers are offered through these links; where the link is partial, a Yes or a No counts only as Partial. Evidence stays with its own item: open the linked one to reuse it.</p><ul class="maplist">' + xls.map(function (x) {
      var cv = reqCoverage(x.to).v;
      var nev = S.evidence.filter(function (e) { return e.items.indexOf(x.to) >= 0; }).length;
      var lex = /^(dora|rts)$/.test(R.fw) && /^(nis2|nis2ir)$/.test(REQ[x.to].fw) || /^(nis2|nis2ir)$/.test(R.fw) && /^(dora|rts)$/.test(REQ[x.to].fw);
      return '<li>' + itemChip(x.to) + ' ' + esc(REQ[x.to].item.name) + ' <span class="pill s-' + cv + '">' + COVTXT[cv] + '</span><br><span class="small muted">' + esc(x.why) + (x.full ? " · meeting this one meets the other" : " · covers part") +
        (nev ? " · " + nev + " evidence item" + (nev === 1 ? "" : "s") + " there; check whether it fits here too" : "") + (lex ? " · for financial entities DORA applies instead of NIS2 Art. 21 and 23 (NIS2 Art. 4)" : "") + '</span></li>';
    }).join("") + '</ul>';
    if (D.map42 && D.map42[rid] && catOn("ai")) {
      var down = D.map42[rid].filter(function (x) { return REQ[x] && vis(REQ[x].fw); });
      if (down.length) h += '<p class="maphead">This ISO 42001 item supports</p><div class="chips">' + down.map(function (x) { return '<button class="chip fw-' + REQ[x].fw + '" data-req="' + esc(x) + '">' + esc(FW[REQ[x].fw].short + " " + REQ[x].item.ref) + '</button>'; }).join("") + '</div>';
    }
    openPanel((it.ref || it.id) + " " + it.name, h, function (body) {
      bindEvidence(body, rid, function () { openReq(rid); });
      $("#rSave", body).addEventListener("click", function () {
        var n = {
          status: $("#rSt", body).value, note: $("#rNote", body).value.trim(), owner: $("#rOwner", body).value.trim(),
          reviewed: $("#rRev", body).value, due: $("#rDue", body).value,
          justification: $("#rJust", body) ? $("#rJust", body).value.trim() : (o.justification || ""),
          gap: $("#rGap", body).value.trim(), rec: $("#rRec", body).value.trim()
        };
        var empty = !n.status && !n.note && !n.owner && !n.reviewed && !n.due && !n.justification && !n.gap && !n.rec;
        if (empty) delete S.reqs[rid]; else S.reqs[rid] = n;
        save(); toast("Saved");
        if ((n.status === "covered" || n.status === "partial") && sup.length && ISO[sup[0]]) suggestIso(rid, n.status);
        else { closePanel(); render(current); }
      });
    });
  }

  /* After a direct assessment: offer to update the supporting ISO controls (never automatic). */
  function suggestIso(rid, how) {
    var target = how === "covered" ? "impl" : "prog";
    var cands = (REQ[rid] && REQ[rid].fw === "iso42001" ? [] : REV[rid] || []).filter(function (c) { var st = ctlStatus(c); return st !== "na" && st !== "impl" && st !== target; });
    if (!cands.length) { closePanel(); render(current); return; }
    var R = REQ[rid];
    var h = '<p>You marked <strong>' + esc(FW[R.fw].short + " " + (R.item.ref || rid)) + '</strong> as ' + esc(COVTXT[how].toLowerCase()) + '. ' +
      'Do you want to update the ISO 27001 controls behind it? Their status flows to every other framework they support.</p>' +
      '<p class="small muted">Tick only the controls that are really in place. One requirement can rely on several controls, so nothing changes unless you confirm.</p>' +
      '<ul class="maplist">' + cands.map(function (c) {
        var others = (D.map[c] || []).filter(function (x) { return x !== rid && REQ[x] && vis(REQ[x].fw); }).length;
        return '<li><label class="check"><input type="checkbox" value="' + esc(c) + '"> <strong>' + esc(label(ISO[c])) + '</strong> ' + esc(ISO[c].name) +
          ' <span class="pill s-' + ctlStatus(c) + '">' + statusText(ctlStatus(c)) + '</span> <span class="small muted">also supports ' + others + ' other requirement' + (others === 1 ? "" : "s") + '</span></label></li>';
      }).join("") + '</ul><div class="toolbar"><button class="btn" id="sgApply">Mark selected as ' + statusText(target) + '</button><button class="btn ghost" id="sgSkip">Skip</button></div>';
    openPanel("Update ISO 27001 controls?", h, function (body) {
      $("#sgApply", body).addEventListener("click", function () {
        var picked = $all("input:checked", body).map(function (x) { return x.value; });
        picked.forEach(function (c) { ctl(c).status = target; });
        save(); closePanel(); render(current); toast(picked.length + " control" + (picked.length === 1 ? "" : "s") + " updated");
      });
      $("#sgSkip", body).addEventListener("click", function () { closePanel(); render(current); });
    });
  }

  /* ---------- AI systems register (AI governance) ---------- */
  function sysRoleText(s) { return s.kind === "gpai" ? "Provider of the model" : (s.roles || []).map(function (r) { var m = ROLES.filter(function (x) { return x[0] === r; })[0]; return m ? m[1] : ""; }).filter(Boolean).join(", ") || "Role not set"; }
  function sysIaText(s) {
    var need = sysImpactNeed(s), ia = s.impact || {};
    if (ia.date) return { t: "Done " + ia.date + (ia.next && ia.next < today() ? ", review overdue" : ""), cls: ia.next && ia.next < today() ? "s-partial" : "s-covered" };
    if (need === "fria") return { t: "FRIA needed (Art. 27)", cls: "s-gap" };
    if (need) return { t: "Needed", cls: "s-gap" };
    return { t: "Optional", cls: "s-na" };
  }
  function renderAiSystems() {
    var el = $("#view-aisystems"), list = S.aiSystems, act = list.filter(sysActive), app = aiAppMap();
    var hi = act.filter(function (s) { var k = sysClass(s).k; return k === "high1" || k === "high3" || k === "unsure"; }).length;
    var pro = act.filter(function (s) { return sysClass(s).k === "prohibited"; }).length;
    var h = '<div class="view-head"><div><h1>AI systems register</h1><p>One entry per AI system you build, use, import or distribute, and per general-purpose AI model you provide. ' +
      'Each entry gets an indicative EU AI Act classification and the articles and dates that apply, from your answers. It is a structured first view, not legal advice: confirm it with your legal or compliance function.</p></div>' +
      '<div class="toolbar"><button class="btn" id="sysAdd">Add AI system</button><button class="btn ghost" id="sysCsv">Export register (CSV)</button></div></div>' +
      '<div class="grid g4">' + stat(act.length, "Active AI systems and models") + stat(hi, "High-risk or to be confirmed") + stat(pro, "Possible prohibited practice") +
      stat(app.known ? Object.keys(app.by).length + " of " + D.requirements.aiact.length : "-", "EU AI Act articles that apply") + '</div>' +
      (vis("aiact") && app.known ? '<p class="small"><button class="linkish" id="sysToAct">Open the EU AI Act view</button> to assess the articles that apply.</p>' : "") +
      (S.aiSystems.length > 1 ? '<div class="fwtabs" role="group" aria-label="Order">' + [["", "Register order"], ["prio", "Audit priority first"]].map(function (x) { return '<button data-syss="' + x[0] + '" aria-pressed="' + (sysf.sort === x[0]) + '">' + x[1] + '</button>'; }).join("") + '</div>' : "") +
      '<div class="tablewrap"><table><thead><tr><th>AI system</th><th class="hide-sm">Our role</th><th>Classification (indicative)</th><th class="hide-sm">Key date</th><th>Impact assessment</th><th class="hide-sm">AI risks</th><th class="hide-sm">Audit priority (indicative)</th><th class="hide-sm">Status</th></tr></thead><tbody>';
    if (sysf.sort === "prio") list = list.slice().sort(function (a, b) { return (sysActive(b) - sysActive(a)) || (sysPrio(b).p - sysPrio(a).p); });
    if (!list.length) h += '<tr><td colspan="8" class="empty">No AI systems yet. Start with the ones that make or support decisions about people, or that people interact with.</td></tr>';
    list.forEach(function (s) {
      var c = sysClass(s), ia = sysIaText(s), nr = S.risks.filter(function (r) { return r.system === s.id && r.status !== "Closed"; }).length;
      h += '<tr class="click" tabindex="0" data-sys="' + esc(s.id) + '"><td>' + esc(s.name) + (s.purpose ? '<div class="small muted">' + esc(s.purpose.slice(0, 140)) + '</div>' : "") + '</td>' +
        '<td class="hide-sm small">' + esc(sysRoleText(s)) + '</td><td><span class="pill lvl-' + c.lv + '">' + esc(c.t) + '</span></td><td class="hide-sm small">' + esc(c.date) + '</td>' +
        '<td><span class="pill ' + ia.cls + '">' + esc(ia.t) + '</span></td><td class="hide-sm">' + nr + '</td><td class="hide-sm">' + sysPrioPill(s) + '</td><td class="hide-sm small">' + esc(s.status || "In use") + '</td></tr>';
    });
    h += '</tbody></table></div>';
    var miss = supAiMissing();
    if (miss.length) h += '<div class="fwnote small">' + miss.length + ' supplier' + (miss.length === 1 ? " is" : "s are") + ' marked as using AI but no AI system from ' + (miss.length === 1 ? "it" : "them") + ' is in this register: ' + miss.map(function (x) { return esc(x.name); }).join(", ") + '. Add each AI system you use from them, with the supplier name under <em>Supplier or provider</em>.</div>';
    h += '<details class="card"><summary><strong>Is the register complete?</strong> <span class="small muted">Where AI systems are usually missed</span></summary><ul class="small">' +
      '<li>Purchases and contracts: software bought since the last review, and renewals of existing tools.</li>' +
      '<li>Suppliers: providers often add AI features to products you already use, announced only in release notes or updated terms. Mark them under Suppliers (<em>Includes AI features</em>).</li>' +
      '<li>Admin consoles of your cloud and office software: AI assistants and add-ons switched on for users.</li>' +
      '<li>Expense claims and card payments for AI subscriptions bought by staff.</li>' +
      '<li>Models built in-house by data, risk or analytics teams, including spreadsheets and scripts that score people or transactions.</li>' +
      '<li>Ask each department head to confirm the list, and record the date of the check in the notes.</li></ul></details>' +
      '<p class="small muted">Audit priority is indicative, our own scoring from the register: classification, what the system can do on its own, personal data, external supplier, missing owner or impact assessment, and open high AI risks. Hover or open a system for the reasons. Use it to choose which systems to sample first in an internal audit.</p>' +
      '<p class="small muted">Classification follows Art. 5 (prohibited practices), Art. 6 with Annex I and Annex III (high-risk), Art. 50 (transparency) and Chapter V (general-purpose AI models) of the consolidated text of 27 July 2026. Retired systems are kept but do not count.</p>';
    el.innerHTML = h;
    $("#sysAdd", el).addEventListener("click", function () { openSystem(null); });
    $("#sysCsv", el).addEventListener("click", exportAiSystems);
    var ta = $("#sysToAct", el); if (ta) ta.addEventListener("click", function () { activeFw = "aiact"; ff.cov = ""; go("frameworks"); });
    $all("[data-syss]", el).forEach(function (b) { b.addEventListener("click", function () { sysf.sort = b.dataset.syss; renderAiSystems(); }); });
  }
  var sysf = { sort: "" };
  function exportAiSystems() {
    var rows = [["AI system", "Purpose", "Type", "Our role", "Status", "Owner", "Supplier", "Classification (indicative)", "Key date", "AI Act articles that apply (indicative)", "Impact assessment", "Done on", "Next review", "Personal data", "What it can do", "Audit priority (indicative)", "Notes"]];
    S.aiSystems.forEach(function (s) {
      var c = sysClass(s), ia = s.impact || {};
      rows.push([s.name, s.purpose || "", s.kind === "gpai" ? "General-purpose AI model" : "AI system", sysRoleText(s), s.status || "In use", s.owner || "", s.vendor || "", c.t, c.date,
        sysArticles(s).map(function (it) { return it.ref; }).join(", "), sysIaText(s).t, ia.date || "", ia.next || "", { yes: "Yes", no: "No" }[s.personal] || "", sysAutonText(s), sysActive(s) ? sysPrio(s).t + " (" + sysPrio(s).why.join("; ") + ")" : "Retired", s.notes || ""]);
    });
    download("ai-systems-register-" + stamp() + ".csv", csv(rows));
  }
  function sysResultHtml(s) {
    var c = sysClass(s), f = sysFlags(s), arts = sysArticles(s), need = sysImpactNeed(s);
    var h = '<p><span class="pill lvl-' + c.lv + '">' + esc(c.t) + '</span> <span class="small">' + esc(c.date) + '</span></p>';
    if (!f.gp && !(s.roles || []).length) h += '<p class="small fwnote">Tick at least one role above: which articles apply depends on it.</p>';
    if (c.k === "prohibited") h += '<p class="small fwnote">Prohibited practices may not be placed on the market, put into service or used. Stop and get legal advice; some bans have narrow exceptions.</p>';
    if (f.unsure) h += '<p class="small muted">Until you confirm the classification, the articles below assume high-risk, the safer assumption.</p>';
    if (f.a3nh) h += '<p class="small muted">You rely on an exception in Art. 6(3). As provider, document the assessment before placing the system on the market (Art. 6(4)) and register it (Art. 49(2)). A system that profiles people is always high-risk.</p>';
    if (need === "fria") h += '<p class="small fwnote">A fundamental rights impact assessment (Art. 27) is needed before first use. Fill in the impact assessment below.</p>';
    if (f.high && !f.unsure) h += '<p class="small muted">High-risk systems already on the market or in service before the high-risk date are covered only after a significant change in their design; those used by public authorities must comply by 2 Aug 2030 (Art. 111(2)).</p>';
    h += '<p class="maphead">AI Act articles that apply (' + arts.length + ')</p>' + (arts.length ? '<div class="chips">' + arts.map(function (it) { return '<span class="chip fw-aiact" title="' + esc(it.name) + '">' + esc(it.ref) + '</span>'; }).join("") + '</div>' : '<p class="small muted">None from your answers.</p>');
    return h + '<p class="small muted">Indicative, based on your answers. Not legal advice.</p>';
  }
  function sysPrioHtml(s) {
    if (!sysActive(s)) return '<p class="small muted">Audit priority: retired systems are not ranked.</p>';
    var q = sysPrio(s);
    return '<p><strong>Audit priority (indicative):</strong> <span class="pill lvl-' + q.lv + '">' + q.t + '</span></p>' + (q.why.length ? '<p class="small">Because: ' + esc(q.why.join("; ")) + '.</p>' : '<p class="small muted">No priority factors from the register.</p>') +
      '<p class="small muted">Our own scoring from this entry, to help choose which systems to audit first. It is not a risk assessment.</p>';
  }
  function readSys(body, s) {
    var n = JSON.parse(JSON.stringify(s)), v = function (id) { var x = $("#" + id, body); return x ? x.value : ""; };
    n.name = v("yN").trim(); n.kind = v("yK") === "gpai" ? "gpai" : "system"; n.purpose = v("yP").trim(); n.owner = v("yO").trim(); n.status = v("yS");
    n.vendor = v("yV").trim(); n.personal = v("yPd"); n.autonomy = v("yAu"); n.pub = v("yPub"); n.notes = v("yNo").trim();
    n.roles = $all(".yRole:checked", body).map(function (x) { return x.value; });
    n.prohib = $all(".yPro:checked", body).map(function (x) { return x.value; });
    n.transp = $all(".yTr:checked", body).map(function (x) { return x.value; });
    n.a1 = v("yA1"); n.a3 = v("yA3"); n.derog = v("yDer"); n.profiling = !!($("#yProf", body) || {}).checked; n.sr = !!($("#ySr", body) || {}).checked;
    n.impact = { date: v("yIdate"), next: v("yInext"), res: v("yIres").trim() };
    ["a", "b", "c", "d", "e", "f"].forEach(function (k) { n.impact[k] = v("yI" + k).trim(); });
    return n;
  }
  function openSystem(id, startNew) {
    var s = id ? S.aiSystems.filter(function (x) { return x.id === id; })[0] : null;
    if (id && !s) return;
    var isNew = !s;
    s = s || { id: uid(), name: "", purpose: "", owner: "", status: "In use", kind: "system", roles: [], vendor: "", personal: "", autonomy: "", pub: "", prohib: [], a1: "", a3: "", derog: "", profiling: false, transp: [], sr: false, notes: "", impact: {} };
    var ia = s.impact || {}, sel = function (idv, list, val) { return '<select id="' + idv + '">' + list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(val || "") === o[0] ? " selected" : "") + '>' + esc(o[1]) + '</option>'; }).join("") + '</select>'; };
    var chk = function (cls, val, on, txt, hint) { return '<label class="check"><input type="checkbox" class="' + cls + '" value="' + esc(val) + '"' + (on ? " checked" : "") + '> ' + txt + (hint ? ' <span class="small muted">' + esc(hint) + '</span>' : "") + '</label>'; };
    var risks = S.risks.filter(function (r) { return r.system === s.id; });
    var h = '<div class="field"><label for="yN">Name</label><input type="text" id="yN" value="' + esc(s.name) + '" placeholder="e.g. CV screening tool, customer chatbot"></div>' +
      '<div class="row2"><div class="field"><label for="yK">Type</label>' + sel("yK", [["system", "AI system"], ["gpai", "General-purpose AI model that we provide"]], s.kind) + '</div>' +
      '<div class="field"><label for="yS">Status</label>' + sel("yS", [["In use", "In use"], ["Planned", "Planned"], ["Retired", "Retired"]], s.status) + '</div></div>' +
      '<div class="field"><label for="yP">Purpose and how it is used</label><textarea id="yP" placeholder="What it does, who uses it, on whom, which decisions it supports">' + esc(s.purpose) + '</textarea></div>' +
      '<div class="row2"><div class="field"><label for="yO">Owner</label><input type="text" id="yO" value="' + esc(s.owner) + '"></div>' +
      '<div class="field"><label for="yV">Supplier or provider (if bought)</label><input type="text" id="yV" value="' + esc(s.vendor) + '"></div></div>' +
      '<div class="field"><label for="yPd">Processes personal data</label>' + sel("yPd", [["", "Not answered"], ["yes", "Yes (link it to your GDPR records and DPIA)"], ["no", "No"]], s.personal) + '</div>' +
      '<div class="field"><label for="yAu">What it can do</label>' + sel("yAu", AUTON, s.autonomy) + '<p class="small muted">A system that can act on its own (for example an agent with write access to a ledger, or one that approves or rejects) needs stronger oversight and comes first in an audit.</p></div>' +
      '<div class="sysai"' + (s.kind === "gpai" ? " hidden" : "") + '><p class="maphead">Our role for this system</p>' + ROLES.map(function (r) { return chk("yRole", r[0], (s.roles || []).indexOf(r[0]) >= 0, '<strong>' + r[1] + '</strong>', r[2]); }).join("") +
      '<div class="field"><label for="yPub">Public sector</label>' + sel("yPub", [["", "Not a public body"], ["authority", "Public authority (or acting on its behalf)"], ["service", "Body governed by public law, or private entity providing public services"]], s.pub) + '</div>' +
      '<p class="maphead">Classification helper (indicative)</p>' +
      '<p class="small"><strong>1. Prohibited practices (Art. 5).</strong> Does the system do any of these?</p>' + AIX.prohibited.map(function (p) { return chk("yPro", p[0], (s.prohib || []).indexOf(p[0]) >= 0, esc(p[1])); }).join("") +
      '<div class="field"><label for="yA1"><strong>2. Annex I products.</strong> Is it a safety component of a product, or itself a product, under the EU product laws in Annex I (for example machinery, toys, lifts, radio equipment, medical devices) that needs a third-party conformity assessment?</label>' + sel("yA1", [["", "No"], ["yes", "Yes"], ["unsure", "Not sure"]], s.a1) + '</div>' +
      '<div class="field"><label for="yA3"><strong>3. Annex III use cases.</strong> Is it intended for one of these uses?</label>' + sel("yA3", [["", "No, none of these"]].concat(AIX.annex3).concat([["unsure", "Not sure"]]), s.a3) + '</div>' +
      '<div class="a3more"' + (s.a3 && s.a3 !== "unsure" ? "" : " hidden") + '><label class="check"><input type="checkbox" id="yProf"' + (s.profiling ? " checked" : "") + '> It profiles natural persons <span class="small muted">(then it is always high-risk)</span></label>' +
      '<div class="field"><label for="yDer">Exception in Art. 6(3): no significant risk of harm and one of these applies. Only the provider decides and documents it; if you are not the provider, it does not change what applies to you here.</label>' + sel("yDer", [["", "No exception: treat as high-risk"]].concat(AIX.derog), s.derog) + '</div></div>' +
      '<p class="small"><strong>4. Transparency (Art. 50).</strong></p>' + AIX.transp.map(function (t) { return chk("yTr", t[0], (s.transp || []).indexOf(t[0]) >= 0, esc(t[2]), "(" + t[1] + ")"); }).join("") + '</div>' +
      '<div class="sysgp"' + (s.kind === "gpai" ? "" : " hidden") + '><label class="check"><input type="checkbox" id="ySr"' + (s.sr ? " checked" : "") + '> The model has systemic risk <span class="small muted">(Art. 51, e.g. designated by the Commission or above the compute threshold)</span></label></div>' +
      '<div class="card" id="yRes">' + sysResultHtml(s) + '</div>' +
      '<div class="card" id="yPrio">' + sysPrioHtml(s) + '</div>' +
      '<p class="maphead" id="yIaHead"></p><p class="small muted" id="yIaNote"></p>' +
      '<div class="row2"><div class="field"><label for="yIdate">Assessment done on</label><input type="date" id="yIdate" value="' + esc(ia.date || "") + '"></div>' +
      '<div class="field"><label for="yInext">Next review</label><input type="date" id="yInext" value="' + esc(ia.next || "") + '"></div></div>' +
      ["a", "b", "c", "d", "e", "f"].map(function (k, i) { return '<div class="field"><label for="yI' + k + '" class="yIl" data-i="' + i + '"></label><textarea id="yI' + k + '" rows="2">' + esc(ia[k] || "") + '</textarea></div>'; }).join("") +
      '<div class="field"><label for="yIres">Result and decision</label><textarea id="yIres" rows="2" placeholder="Accepted, accepted with measures, not to be used">' + esc(ia.res || "") + '</textarea></div>' +
      '<p class="maphead">AI risks (' + risks.length + ')</p>' + (risks.length ? '<ul class="maplist">' + risks.map(function (r) { return '<li><button class="linkish yRiskOpen" data-rk="' + esc(r.id) + '">' + esc(r.title) + '</button> <span class="pill lvl-' + riskLevel(riskScore(r)) + '">' + riskScore(r) + '</span> <span class="small muted">' + esc(r.status || "Open") + '</span></li>'; }).join("") + '</ul>' : '<p class="small muted">No risks linked yet.</p>') +
      '<div class="toolbar"><button class="btn ghost small" id="yRisk">Save and add an AI risk</button></div>' +
      '<div class="field"><label for="yNo">Notes</label><textarea id="yNo">' + esc(s.notes || "") + '</textarea></div>' +
      '<div class="toolbar"><button class="btn" id="ySave">Save</button>' + (!isNew ? '<button class="btn danger" id="yDel">Delete</button>' : "") + '</div>';
    openPanel(isNew ? "New AI system" : s.name, '<div id="ySys">' + h + '</div>', function (body) {
      function refresh() {
        if (!$("#ySys", body)) return;
        var n = readSys(body, s), gp = n.kind === "gpai", fria = sysImpactNeed(n) === "fria";
        $(".sysai", body).hidden = gp; $(".sysgp", body).hidden = !gp;
        $(".a3more", body).hidden = !(n.a3 && n.a3 !== "unsure");
        $("#yRes", body).innerHTML = sysResultHtml(n);
        $("#yPrio", body).innerHTML = sysPrioHtml(n);
        $("#yIaHead", body).textContent = fria ? "Fundamental rights impact assessment (AI Act Art. 27) and AI system impact assessment (ISO 42001)" : "AI system impact assessment (ISO 42001 6.1.4 and A.5)";
        $("#yIaNote", body).textContent = fria ? "Covers the points of Art. 27(1). After it, notify the market surveillance authority of the results. Parts of your DPIA can be reused." : "Assess the effects on individuals, groups and society. " + (sysImpactNeed(n) ? "Recommended for this system." : "Optional for this system, but good practice.");
        $all(".yIl", body).forEach(function (l) { var t = AIX.fria[Number(l.dataset.i)] || ""; l.textContent = fria ? t : t.replace(/^Art\. 27\(1\)\([a-f]\) /, ""); });
      }
      refresh();
      $("#ySys", body).addEventListener("change", refresh);
      function store(then) {
        var n = readSys(body, s); if (!n.name) { toast("Give the AI system a name"); return false; }
        if (!isNew && S.aiSystems.indexOf(s) < 0) { toast("This AI system is no longer in the open project; nothing was saved"); closePanel(); return false; }
        if (isNew) { S.aiSystems.push(n); isNew = false; } else S.aiSystems[S.aiSystems.indexOf(s)] = n;
        s = n;
        save(); toast("AI system saved"); if (then) then(n); else { closePanel(); render(current); }
        return true;
      }
      $("#ySave", body).addEventListener("click", function () { store(); });
      $("#yRisk", body).addEventListener("click", function () { store(function (n) { render(current); openRisk(null, { system: n.id, title: "", threat: "" }); }); });
      $all(".yRiskOpen", body).forEach(function (b) { b.addEventListener("click", function () { var rid = b.dataset.rk; store(function () { render(current); openRisk(rid); }); }); });
      var del = $("#yDel", body);
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete this AI system from the register? Risks linked to it are kept without the link. This cannot be undone.")) return;
        S.aiSystems = S.aiSystems.filter(function (x) { return x.id !== s.id; });
        S.risks.forEach(function (r) { if (r.system === s.id) r.system = ""; });
        save(); closePanel(); render(current); toast("AI system deleted");
      });
    });
  }

  /* ---------- Risks ---------- */
  function renderRisks() {
    var el = $("#view-risks");
    var rows = S.risks.slice().sort(function (a, b) { return riskScore(b) - riskScore(a); });
    var h = '<div class="view-head"><div><h1>Risk register</h1><p>Likelihood and impact on a 1-5 scale. Link each risk to the controls that treat it' + (catOn("ai") ? ", and AI risks to the AI system they concern" : "") + '.</p></div>' +
      '<div class="toolbar"><button class="btn" id="addRisk">Add risk</button></div></div>' +
      (S.risks.length ? (function () { var op = S.risks.filter(function (r) { return r.status !== "Closed"; }), hi = heatMapOf("inh"), hr = heatMapOf("res");
        return '<div class="grid g3 riskgrid"><div class="card"><h2>Open risks: inherent and residual</h2>' + riskLevelsTable(op) + '<p class="small muted">Inherent: before treatment. Residual: after the treating controls. Scores are likelihood × impact (1-25).</p></div>' +
          '<div class="card"><h2>Inherent</h2>' + hi.html + '</div><div class="card"><h2>Residual</h2>' + (hr.n ? hr.html : '<p class="small muted">Set the residual likelihood and impact of a risk to see it here.</p>') + '</div></div>'; })() : "") +
      '<div class="tablewrap"><table><thead><tr><th>Risk</th><th>Inherent to residual</th><th class="hide-sm">Asset or AI system</th><th class="hide-sm">Treatment</th><th class="hide-sm">Owner</th><th>Status</th></tr></thead><tbody>';
    if (!rows.length) h += '<tr><td colspan="6" class="empty">No risks yet.</td></tr>';
    rows.forEach(function (r) {
      var sc = riskScore(r), lv = riskLevel(sc), a = S.assets.filter(function (x) { return x.id === r.asset; })[0], sy = r.system ? S.aiSystems.filter(function (x) { return x.id === r.system; })[0] : null;
      h += '<tr class="click" tabindex="0" data-risk="' + esc(r.id) + '"><td>' + esc(r.title) + (r.src ? ' <span class="auto">suggested</span>' : "") + '<div class="small muted">' + esc(String(r.threat || "").slice(0, 200)) + '</div></td>' +
        '<td>' + riskPair(r) + riskTargetLine(r) + '</td><td class="hide-sm">' + esc([a ? a.name : "", sy ? "AI system: " + sy.name : ""].filter(Boolean).join("; ")) + '</td>' +
        '<td class="hide-sm">' + esc(r.treatment || "") + '</td><td class="hide-sm">' + esc(r.owner || "") + '</td><td>' + esc(r.status || "Open") + riskAccLine(r) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    el.innerHTML = h;
    $("#addRisk", el).addEventListener("click", function () { openRisk(null); });
  }
  function opts(list, sel) { return list.map(function (v) { return '<option' + (String(v) === String(sel) ? " selected" : "") + '>' + esc(v) + '</option>'; }).join(""); }
  function openRisk(id, pre) {
    pre = pre || {};
    var sug = !id && pre.suggest;
    var r = id ? S.risks.filter(function (x) { return x.id === id; })[0] : { id: uid(), title: pre.title || "", threat: pre.threat || "", asset: "", system: pre.system || "", likelihood: sug ? "" : 3, impact: sug ? "" : 3, treatment: "Mitigate", controls: pre.controls || "", owner: pre.owner || "", due: "", status: "Open" };
    if (!r) return;
    var lvOpts = function (v, none) { return (none ? '<option value="">' + none + '</option>' : "") + [1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (String(n) === String(v) ? " selected" : "") + '>' + n + '</option>'; }).join(""); };
    var h = (sug ? '<p class="fwnote small"><strong>Suggested from a questionnaire answer.</strong> Indicative: check the wording, then set likelihood and impact yourself. Nothing is saved until you press Save.</p>' : "") +
      (r.src && id ? '<p class="small muted">Suggested from a questionnaire answer (indicative).</p>' : "") +
      '<div class="field"><label for="kT">Risk title</label><input type="text" id="kT" value="' + esc(r.title) + '"></div>' +
      '<div class="field"><label for="kTh">Threat and vulnerability</label><textarea id="kTh">' + esc(r.threat) + '</textarea></div>' +
      '<div class="field"><label for="kA">Asset</label><select id="kA"><option value="">None</option>' + S.assets.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === r.asset ? " selected" : "") + '>' + esc(a.name) + '</option>'; }).join("") + '</select></div>' +
      (S.aiSystems.length ? '<div class="field"><label for="kSy">AI system</label><select id="kSy"><option value="">None</option>' + S.aiSystems.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === r.system ? " selected" : "") + '>' + esc(a.name) + '</option>'; }).join("") + '</select></div>' : "") +
      '<p class="small"><strong>Inherent risk</strong>: before the treating controls.</p>' +
      '<div class="row2"><div class="field"><label for="kL">Inherent likelihood (1-5)</label><select id="kL">' + lvOpts(r.likelihood, sug ? "Choose" : "") + '</select></div>' +
      '<div class="field"><label for="kI">Inherent impact (1-5)</label><select id="kI">' + lvOpts(r.impact, sug ? "Choose" : "") + '</select></div></div>' +
      '<p class="small"><strong>Residual risk</strong>: after the treating controls work as planned. Leave it unset until you can judge it.</p>' +
      '<div class="row2"><div class="field"><label for="kRL">Residual likelihood</label><select id="kRL">' + lvOpts(r.rlik, "Not set") + '</select></div>' +
      '<div class="field"><label for="kRI">Residual impact</label><select id="kRI">' + lvOpts(r.rimp, "Not set") + '</select></div></div>' +
      '<p class="small"><strong>Target risk</strong>: the level you aim for, within your risk appetite. Optional.</p>' +
      '<div class="row2"><div class="field"><label for="kTL">Target likelihood</label><select id="kTL">' + lvOpts(r.tlik, "Not set") + '</select></div>' +
      '<div class="field"><label for="kTI">Target impact</label><select id="kTI">' + lvOpts(r.timp, "Not set") + '</select></div></div>' +
      '<div class="row2"><div class="field"><label for="kTr">Treatment</label><select id="kTr">' + opts(["Mitigate", "Accept", "Transfer", "Avoid"], r.treatment) + '</select></div>' +
      '<div class="field"><label for="kS">Status</label><select id="kS">' + opts(["Open", "In treatment", "Closed"], r.status) + '</select></div></div>' +
      '<div class="field"><label for="kC">Treating controls (ISO 27001 or ISO 42001 numbers, comma separated)</label><input type="text" id="kC" value="' + esc(r.controls) + '" placeholder="A.5.15, A.8.5"></div>' +
      '<div class="row2"><div class="field"><label for="kO">Owner</label><input type="text" id="kO" value="' + esc(r.owner) + '"></div>' +
      '<div class="field"><label for="kD">Treatment due</label><input type="date" id="kD" value="' + esc(r.due) + '"></div></div>' +
      '<details class="field riskacc"' + (r.accBy || r.treatment === "Accept" ? " open" : "") + '><summary>Risk acceptance' + (r.accBy ? ': signed' : '') + '</summary>' +
      '<p class="small muted">Record who accepted the remaining risk, as ISO 27001 6.1.3 f) asks of risk owners. Needed when the treatment is Accept or the residual risk stays above target.</p>' +
      '<div class="row2"><div class="field"><label for="kAB">Accepted by</label><input type="text" id="kAB" value="' + esc(r.accBy || "") + '" placeholder="Name and role of the risk owner"></div>' +
      '<div class="field"><label for="kAO">Accepted on</label><input type="date" id="kAO" value="' + esc(r.accOn || "") + '"></div></div>' +
      '<div class="row2"><div class="field"><label for="kAR">Revisit acceptance on</label><input type="date" id="kAR" value="' + esc(r.accReview || "") + '"></div>' +
      '<div class="field"><label for="kAN">Conditions or reason</label><input type="text" id="kAN" value="' + esc(r.accNote || "") + '"></div></div></details>' +
      '<div class="toolbar"><button class="btn" id="kSave">Save</button>' + (id ? '<button class="btn danger" id="kDel">Delete</button>' : "") + '</div>';
    openPanel(id ? "Edit risk" : "New risk", h, function (body) {
      $("#kSave", body).addEventListener("click", function () {
        var t = $("#kT", body).value.trim(); if (!t) { toast("Give the risk a title"); return; }
        r.title = t; r.threat = $("#kTh", body).value.trim(); r.asset = $("#kA", body).value; if ($("#kSy", body)) r.system = $("#kSy", body).value;
        if (!$("#kL", body).value || !$("#kI", body).value) { toast("Set the inherent likelihood and impact"); ($("#kL", body).value ? $("#kI", body) : $("#kL", body)).focus(); return; }
        var rl = $("#kRL", body).value, ri = $("#kRI", body).value;
        if (!!rl !== !!ri) { toast("Set both residual likelihood and impact, or neither"); (rl ? $("#kRI", body) : $("#kRL", body)).focus(); return; }
        if (rl && Number(rl) * Number(ri) > Number($("#kL", body).value) * Number($("#kI", body).value) && !confirm("The residual risk is higher than the inherent risk. Keep it?")) return;
        r.likelihood = Number($("#kL", body).value); r.impact = Number($("#kI", body).value);
        if (rl) { r.rlik = Number(rl); r.rimp = Number(ri); } else { delete r.rlik; delete r.rimp; }
        var tl = $("#kTL", body).value, ti = $("#kTI", body).value;
        if (!!tl !== !!ti) { toast("Set both target likelihood and impact, or neither"); (tl ? $("#kTI", body) : $("#kTL", body)).focus(); return; }
        if (tl) { r.tlik = Number(tl); r.timp = Number(ti); } else { delete r.tlik; delete r.timp; }
        var ab = $("#kAB", body).value.trim().slice(0, 120), ao = $("#kAO", body).value;
        if (ab && !ao) { toast("Set the date of the acceptance"); $("#kAO", body).focus(); return; }
        r.accBy = ab; r.accOn = ab ? ao : ""; r.accReview = ab ? $("#kAR", body).value : ""; r.accNote = $("#kAN", body).value.trim().slice(0, 300);
        ["accBy", "accOn", "accReview", "accNote"].forEach(function (k) { if (!r[k]) delete r[k]; });
        if (sug && pre.src) { r.src = pre.src; r.created = today(); }
        r.treatment = $("#kTr", body).value; r.status = $("#kS", body).value;
        r.controls = $("#kC", body).value.trim(); r.owner = $("#kO", body).value.trim(); r.due = $("#kD", body).value;
        if (!id) S.risks.push(r);
        save(); closePanel(); render(current); toast("Risk saved");
      });
      var del = $("#kDel", body);
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete this risk? This cannot be undone.")) return;
        S.risks = S.risks.filter(function (x) { return x.id !== id; }); save(); closePanel(); render(current); toast("Risk deleted");
      });
    });
  }

  /* ---------- Assets ---------- */
  var CIA = ["1 Low", "2 Medium", "3 High"];
  function renderAssets() {
    var el = $("#view-assets");
    var h = '<div class="view-head"><div><h1>Information and ICT assets</h1><p>Inventory with confidentiality, integrity and availability ratings (1-3). Criticality is the highest of the three. Supports ISO 27001 A.5.9, DORA Art. 8 and NIS2 asset management.</p></div>' +
      '<div class="toolbar"><button class="btn" id="addAsset">Add asset</button></div></div>' +
      '<div class="tablewrap"><table><thead><tr><th>Asset</th><th class="hide-sm">Type</th><th class="hide-sm">Owner</th><th>C</th><th>I</th><th>A</th><th>Criticality</th><th class="hide-sm">Supports critical function</th></tr></thead><tbody>';
    if (!S.assets.length) h += '<tr><td colspan="8" class="empty">No assets yet.</td></tr>';
    S.assets.forEach(function (a) {
      var crit = Math.max(a.c || 1, a.i || 1, a.a || 1);
      h += '<tr class="click" tabindex="0" data-asset="' + esc(a.id) + '"><td>' + esc(a.name) + '</td><td class="hide-sm">' + esc(a.type || "") + '</td><td class="hide-sm">' + esc(a.owner || "") + '</td>' +
        '<td>' + (a.c || 1) + '</td><td>' + (a.i || 1) + '</td><td>' + (a.a || 1) + '</td>' +
        '<td><span class="pill ' + (crit === 3 ? "lvl-high" : crit === 2 ? "lvl-medium" : "lvl-low") + '">' + ["", "Low", "Medium", "High"][crit] + '</span></td>' +
        '<td class="hide-sm">' + (a.critical ? "Yes" : "No") + '</td></tr>';
    });
    h += '</tbody></table></div>';
    el.innerHTML = h;
    $("#addAsset", el).addEventListener("click", function () { openAsset(null); });
  }
  function openAsset(id) {
    var a = id ? S.assets.filter(function (x) { return x.id === id; })[0] : { id: uid(), name: "", type: "Application", owner: "", c: 2, i: 2, a: 2, critical: false, notes: "" };
    function sel(idv, v) { return '<select id="' + idv + '">' + CIA.map(function (t, i) { return '<option value="' + (i + 1) + '"' + (Number(v) === i + 1 ? " selected" : "") + '>' + t + '</option>'; }).join("") + '</select>'; }
    var h = '<div class="field"><label for="aN">Name</label><input type="text" id="aN" value="' + esc(a.name) + '"></div>' +
      '<div class="row2"><div class="field"><label for="aT">Type</label><select id="aT">' + opts(["Application", "Data set", "Infrastructure", "Cloud service", "Endpoint", "Network", "Supplier service", "Facility", "People / role"], a.type) + '</select></div>' +
      '<div class="field"><label for="aO">Owner</label><input type="text" id="aO" value="' + esc(a.owner) + '"></div></div>' +
      '<div class="row2"><div class="field"><label for="aC">Confidentiality</label>' + sel("aC", a.c) + '</div><div class="field"><label for="aI">Integrity</label>' + sel("aI", a.i) + '</div></div>' +
      '<div class="row2"><div class="field"><label for="aA">Availability</label>' + sel("aA", a.a) + '</div>' +
      '<div class="field"><label for="aCr">Supports a critical or important function (DORA)</label><select id="aCr"><option value="no">No</option><option value="yes"' + (a.critical ? " selected" : "") + '>Yes</option></select></div></div>' +
      '<div class="field"><label for="aNo">Notes</label><textarea id="aNo">' + esc(a.notes) + '</textarea></div>' +
      '<div class="toolbar"><button class="btn" id="aSave">Save</button>' + (id ? '<button class="btn danger" id="aDel">Delete</button>' : "") + '</div>';
    openPanel(id ? "Edit asset" : "New asset", h, function (body) {
      $("#aSave", body).addEventListener("click", function () {
        var n = $("#aN", body).value.trim(); if (!n) { toast("Give the asset a name"); return; }
        a.name = n; a.type = $("#aT", body).value; a.owner = $("#aO", body).value.trim();
        a.c = Number($("#aC", body).value); a.i = Number($("#aI", body).value); a.a = Number($("#aA", body).value);
        a.critical = $("#aCr", body).value === "yes"; a.notes = $("#aNo", body).value.trim();
        if (!id) S.assets.push(a);
        save(); closePanel(); render(current); toast("Asset saved");
      });
      var del = $("#aDel", body);
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete this asset? Risks linked to it keep their other details.")) return;
        S.assets = S.assets.filter(function (x) { return x.id !== id; });
        S.risks.forEach(function (r) { if (r.asset === id) r.asset = ""; });
        save(); closePanel(); render(current); toast("Asset deleted");
      });
    });
  }

  /* ---------- Reports and data ---------- */
  var NOTICE = "Notice: ISO/IEC control numbers and short titles are used for identification only; no text of the standards is included. Summaries are the author's own words. EU acts: EUR-Lex. EU GRC Workbench by Iakovos Ellinas (iakovosellinas.github.io); mapping data CC BY-NC-SA 4.0, commercial use needs permission. Not legal advice or an audit opinion.";
  function csv(rows) {
    if (CAPTURE) csv.rows = rows;
    rows = rows.concat([[], [NOTICE]]);
    return "﻿" + rows.map(function (r) {
      return r.map(function (v) {
        var s = String(v == null ? "" : v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;             // block formula injection in Excel
        return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\r\n");
  }
  function download(name, text, type) {
    if (CAPTURE) return;
    var blob = new Blob([text], { type: type || "text/csv;charset=utf-8" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function stamp() { return today(); }
  function exportSoA() {
    var rows = [["Control", "Name", "Applicable", "Justification", "Implementation status", "Owner", "Evidence", "Last reviewed"]];
    D.iso27001.forEach(function (c) {
      if (c.type === "clause") return;
      var r = S.controls[c.id] || {};
      var evs = evShared(c.id).map(function (e) { return e.title; });
      rows.push([c.id, c.name, r.applicable === false ? "No" : "Yes", r.justification || "", statusText(ctlStatus(c.id)), r.owner || "", [r.evidence || ""].concat(evs).filter(Boolean).join("; "), r.reviewed || ""]);
    });
    download("statement-of-applicability-" + stamp() + ".csv", csv(rows));
  }
  function exportSoA42() {
    var rows = [["Control", "Name", "Applicable", "Justification", "Implementation status", "Owner", "Evidence", "Last reviewed"]];
    D.requirements.iso42001.forEach(function (it) {
      if (it.type === "clause") return;
      var o = S.reqs[it.id] || {}, cov = reqCoverage(it.id);
      var st = { covered: "Implemented", partial: "In progress", gap: "Not started", na: "Not applicable" }[cov.v];
      rows.push([it.ref, it.name, cov.v === "na" ? "No" : "Yes", o.justification || "", st, o.owner || "", evShared(it.id).map(function (e) { return e.title; }).join("; "), o.reviewed || ""]);
    });
    download("iso42001-statement-of-applicability-" + stamp() + ".csv", csv(rows));
  }
  function exportEvidence() {
    var rows = [["Evidence", "Type", "Version", "Location", "Owner", "Last reviewed", "Review cycle", "Next review", "Status", "Covers expected documents", "Supports"]];
    var ED = {}; expDocs().forEach(function (d) { ED[d.key] = FW[d.fw].short + ": " + d.name; });
    S.evidence.forEach(function (e) { var st = docStatus(e); rows.push([e.title, e.kind || "", e.version || "", e.location, e.owner, e.reviewed || e.approved || "", cadText(evCad(e)), evNext(e), st ? st.t : "", (e.docs || []).map(function (k) { return ED[k] || ""; }).filter(Boolean).join("; "), e.items.map(function (x) { return ISO[x] ? label(ISO[x]) : REQ[x] ? FW[REQ[x].fw].short + " " + REQ[x].item.ref : x; }).join("; ")]); });
    download("evidence-register-" + stamp() + ".csv", csv(rows));
  }
  function exportActions() {
    var rows = [["Action", "For", "Owner", "Due", "Status", "Created", "Closed", "Notes"]];
    S.actions.forEach(function (a) { rows.push([a.title, a.link ? itemName(a.link) : "", a.owner, a.due, a.status, a.created || "", a.closed || "", a.notes]); });
    download("actions-" + stamp() + ".csv", csv(rows));
  }
  function exportGap(fw) {
    var hubN = AIFW[fw] ? "ISO 42001" : fw === "iso42001" ? "anchor (not used for ISO 42001)" : "ISO 27001";
    var rows = [["Framework", "Reference", "Requirement", "Coverage", "Assessed directly", "Supporting " + hubN + " items", "Their status", "Gap / finding", "Recommendation", "Note", "Beyond " + hubN]];
    D.requirements[fw].forEach(function (it) {
      var cov = reqCoverage(it.id), sup = supIds(it.id), o = S.reqs[it.id] || {};
      rows.push([FW[fw].short, it.ref || it.id, it.name, COVTXT[cov.v], cov.manual ? "Yes" : cov.reg ? "No (not applicable per AI systems register)" : cov.prof ? "No (not applicable per profile: " + cov.why + ")" : "No",
        sup.map(supLbl).join("; "), sup.map(function (s) { return supLbl(s) + " " + statusText(supSt(s)); }).join("; "), gapText(fw, it).t, recText(fw, it).t, o.note || "", it.beyond || ""]);
    });
    download("gap-report-" + fw + "-" + stamp() + ".csv", csv(rows));
  }
  function exportRisks() {
    var rows = [["Risk", "Threat", "Asset", "AI system", "Inherent likelihood", "Inherent impact", "Inherent score", "Inherent level", "Residual likelihood", "Residual impact", "Residual score", "Residual level", "Target score", "Target level", "Treatment", "Treating controls", "Owner", "Due", "Status", "Accepted by", "Accepted on", "Revisit acceptance", "Acceptance conditions", "Source"]];
    S.risks.forEach(function (r) {
      var a = S.assets.filter(function (x) { return x.id === r.asset; })[0], sc = riskScore(r), sy = r.system ? S.aiSystems.filter(function (x) { return x.id === r.system; })[0] : null;
      var rs = riskRes(r);
      rows.push([r.title, r.threat, a ? a.name : "", sy ? sy.name : "", r.likelihood, r.impact, sc, riskLevel(sc), r.rlik || "", r.rimp || "", rs == null ? "" : rs, rs == null ? "" : riskLevel(rs), riskTgt(r) == null ? "" : riskTgt(r), riskTgt(r) == null ? "" : riskLevel(riskTgt(r)), r.treatment, r.controls, r.owner, r.due, r.status, r.accBy || "", r.accOn || "", r.accReview || "", r.accNote || "", r.src ? "Suggested from questionnaire (indicative)" : ""]);
    });
    download("risk-register-" + stamp() + ".csv", csv(rows));
  }
  function exportMapping() {
    var rows = [["Anchor standard", "Anchor item", "Anchor name", "Framework", "Reference", "Requirement"]];
    D.iso27001.forEach(function (c) {
      (D.map[c.id] || []).forEach(function (rid) {
        var R = REQ[rid]; if (!R || !vis(R.fw)) return;
        rows.push(["ISO 27001", label(c), c.name, FW[R.fw].short, R.item.ref || R.item.id, R.item.name]);
      });
    });
    if (vis("iso42001")) D.requirements.iso42001.forEach(function (c) {
      ((D.map42 || {})[c.id] || []).forEach(function (rid) {
        var R = REQ[rid]; if (!R || !vis(R.fw)) return;
        rows.push(["ISO 42001", c.ref, c.name, FW[R.fw].short, R.item.ref || R.item.id, R.item.name]);
      });
    });
    download("mapping-" + D.version + ".csv", csv(rows));
  }
  function renderReports(mode) {
    /* One builder, two pages: Reports (exports) and Data (import, backup, projects). The other page is emptied so ids stay unique. */
    var isData = mode === "data" || (typeof mode !== "string" && current === "data"), el = $(isData ? "#view-data" : "#view-reports");
    $(isData ? "#view-reports" : "#view-data").innerHTML = "";
    var h = '<div class="view-head"><div><h1>' + (isData ? "Data, backup and projects" : "Reports") + '</h1><p>' + (isData ? "Everything you enter lives only in this browser, so keep a backup. Import statuses, manage projects or start over here." : "Exports open in Excel; reports print to PDF or save as Word. Backup and import are under <a href=\"#\" data-goto=\"data\">Data</a>.") + '</p></div></div>' +
      '<div class="grid g2' + (isData ? " only-data" : " only-reports") + '">' +
      '<div class="card rep-card"><h2>Reports</h2><p class="small muted">CSV files with a UTF-8 marker so Greek and accented text opens correctly in Excel.</p><div class="toolbar">' +
      '<button class="btn" id="xXlsx">Excel workbook (.xlsx), all in one</button><button class="btn" id="xBoard">Board report (print / PDF)</button><button class="btn" data-goto="audithome">Internal audit reports</button>' +
      '<button class="btn ghost" id="xRisk">Risk register</button><button class="btn ghost" id="xEv">Evidence register</button><button class="btn ghost" id="xAct">Actions</button><button class="btn ghost" id="xMap">Full mapping table</button></div>' +
      catList().map(function (c) {
        var fws = catFws(c.id, true);
        return '<h3 class="rephead">' + esc(c.name) + '</h3><div class="toolbar">' + (c.id === "sec" ? '<button class="btn ghost" id="xSoA">ISO 27001 Statement of Applicability</button>' : '<button class="btn ghost" id="xSoA42">ISO 42001 Statement of Applicability</button><button class="btn ghost" id="xAiSys">AI systems register</button>') + '</div>' +
          '<p class="small">Gap assessment report (print / PDF, Word):</p><div class="toolbar">' + fws.map(function (f) { return '<button class="btn small" data-assess="' + f.id + '">' + esc(f.short) + '</button>'; }).join("") + '</div>' +
          '<p class="small">Gap report (CSV):</p><div class="toolbar">' + fws.filter(function (f) { return f.id !== "iso27001"; }).map(function (f) { return '<button class="btn ghost small" data-gap="' + f.id + '">' + esc(f.short) + '</button>'; }).join("") + '</div>';
      }).join("") + '</div>' +
      '<div class="card data-card"><h2>Import ISO 27001 statuses from Excel</h2>' + (catOn("sec") ? "" : '<p class="small fwnote">The Security category is off in this project. Imported ISO 27001 statuses are kept and used when you turn it on.</p>') + '<p class="small">For ISO 27001 only. Bring in an existing Statement of Applicability or gap analysis saved as CSV. The first column should hold the ISO 27001 control number (e.g. A.5.1 or 5.1); columns named Status, Applicable, Justification, Owner, Evidence and Last reviewed are picked up when present. The SoA export from this tool can be imported back.</p>' +
      '<div class="toolbar"><label class="btn ghost" for="iCsv">Choose CSV file</label><input type="file" id="iCsv" accept=".csv,text/csv" hidden></div></div>' +
      '<div class="card data-card"><h2>Import ISO 42001 statuses from Excel</h2>' + (catOn("ai") ? "" : '<p class="small fwnote">The AI governance category is off in this project. Imported ISO 42001 statuses are kept and used when you turn it on.</p>') + '<p class="small">For ISO 42001 only. Bring in an existing ISO 42001 Statement of Applicability or gap analysis saved as CSV. The first column should hold the clause or Annex A control number (e.g. 6.1.2, Cl. 9 or A.6.2.4); columns named Name, Status, Applicable, Justification, Owner, Evidence and Last reviewed are picked up when present. The ISO 42001 SoA export from this tool can be imported back. You see a preview before anything changes.</p>' +
      '<div class="toolbar"><label class="btn ghost" for="iCsv42">Choose CSV file</label><input type="file" id="iCsv42" accept=".csv,text/csv" hidden></div></div>' +
      '<div class="card data-card"><h2>Backup and restore</h2><p class="small">Your data lives only in this browser. The full backup holds every project: statuses, findings, questionnaires, evidence, actions, risks, assets, AI systems, KPIs and progress snapshots. It does not include loaded standard texts.</p><div class="toolbar">' +
      '<button class="btn" id="xFull">Download full backup (all projects)</button><button class="btn ghost" id="xBackup">This project only</button><label class="btn ghost" for="iBackup">Restore from backup</label><input type="file" id="iBackup" accept="application/json,.json" hidden></div>' +
      '<p class="small muted">' + (META.lastBackup ? "Last backup: " + esc(META.lastBackup.slice(0, 10)) + ". " : "No backup yet. ") + (S.savedAt ? "Last restore or demo load: " + esc(S.savedAt) : "") + '</p>' +
      '<h3>Auto-save to a file</h3><p class="small" id="autoStatus">' + esc(autoStatusText()) + '</p>' +
      (autoSupported() ? '<div class="toolbar">' + (AUTO.state === "off" ? '<button class="btn ghost" id="xAutoOn">Turn on auto-save</button>' : "") + (AUTO.state === "paused" ? '<button class="btn" id="xAutoRes">Resume auto-save</button>' : "") + (AUTO.state !== "off" ? '<button class="btn ghost" id="xAutoOff">Turn off</button>' : "") + '</div>' +
        '<p class="small muted">Choose a file, for example in a folder synced to OneDrive or similar. Every change is then written to it. After the browser restarts it asks once for permission again.</p>' : "") + '</div>' +
      '<div class="card data-card"><h2>Your licensed standard texts (optional)</h2><p class="small">If you hold a licence for ISO 27001 or ISO 42001, you can load the control texts from your own JSON file to see them next to each control. ' +
      'They stay in this browser only and are never part of exports or the public tool. Format: <code>{"A.5.1": "text", "A.5.2": "text"}</code>. Keys can also be requirement ids such as <code>DORA-9</code>.</p>' +
      '<div class="toolbar"><label class="btn ghost" for="iTexts">Load texts file</label><input type="file" id="iTexts" accept="application/json,.json" hidden>' +
      '<button class="btn danger" id="xTexts">Remove loaded texts</button></div><p class="small muted">' + Object.keys(TX).length + ' texts loaded.</p></div>' +
      '<div class="card data-card" id="projCard"><h2>Projects</h2><p class="small">Keep separate workspaces, for example one per organisation or per certification scope. Each has its own frameworks, controls, risks and assets. Switch with the selector at the top.</p>' +
      '<ul class="maplist">' + META.projects.map(function (p) {
        var pe = (p.id === META.active ? S : load(pKey(p.id), null) || {}).enabled || {};
        var pc = D.categories.filter(function (c) { return pe[c.hub] !== false; }).map(function (c) { return c.short; }).join(" · ");
        return '<li><strong>' + esc(p.name) + '</strong> <span class="small muted">' + esc(pc) + '</span>' + (p.id === META.active ? ' <span class="pill s-impl">open</span>' : ' <button class="btn ghost small" data-popen="' + esc(p.id) + '">Open</button>') +
          ' <button class="btn ghost small" data-pren="' + esc(p.id) + '">Rename</button>' + (META.projects.length > 1 ? ' <button class="btn danger small" data-pdel="' + esc(p.id) + '">Delete</button>' : "") + '</li>';
      }).join("") + '</ul><div class="toolbar"><input type="text" id="pNew" placeholder="New project name" aria-label="New project name"><button class="btn" id="pAdd">Add project</button><button class="btn ghost" id="pDup">Duplicate current</button></div></div>' +
      '<div class="card data-card"><h2>Start over</h2><p class="small">Load a fictional demo company to explore the tool, or clear everything.</p><div class="toolbar">' +
      '<button class="btn ghost" id="xDemo">Load demo company</button><button class="btn danger" id="xReset">Clear all my data</button></div></div>' +
      '</div>';
    el.innerHTML = h;
    var s27 = $("#xSoA", el); if (s27) s27.addEventListener("click", exportSoA);
    $("#xBoard", el).addEventListener("click", function () { go("report"); });
    $all("[data-assess]", el).forEach(function (b) { b.addEventListener("click", function () { openAssessment(b.dataset.assess); }); });
    var s42 = $("#xSoA42", el); if (s42) s42.addEventListener("click", exportSoA42);
    var xas = $("#xAiSys", el); if (xas) xas.addEventListener("click", exportAiSystems);
    $("#xEv", el).addEventListener("click", exportEvidence);
    $("#xAct", el).addEventListener("click", exportActions);
    $("#iCsv", el).addEventListener("change", function () {
      var f = this.files && this.files[0], inp = this; if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast("File is too large"); inp.value = ""; return; }
      var rd = new FileReader(); rd.onload = function () { importCsv(String(rd.result)); inp.value = ""; }; rd.readAsText(f);
    });
    $("#iCsv42", el).addEventListener("change", function () {
      var f = this.files && this.files[0], inp = this; if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast("File is too large"); inp.value = ""; return; }
      var rd = new FileReader(); rd.onload = function () { importCsv42(String(rd.result)); inp.value = ""; }; rd.readAsText(f);
    });
    $("#xRisk", el).addEventListener("click", exportRisks);
    $("#xMap", el).addEventListener("click", exportMapping);
    $all("[data-gap]", el).forEach(function (b) { b.addEventListener("click", function () { exportGap(b.dataset.gap); }); });
    $("#xBackup", el).addEventListener("click", function () {
      download("eu-grc-workbench-backup-" + stamp() + ".json", JSON.stringify({ app: "eu-grc-workbench", dataVersion: D.version, exported: new Date().toISOString(), state: S }, null, 2), "application/json");
      if (META.projects.length === 1) { markBackup(); renderBackupBanner(); }
    });
    $("#xFull", el).addEventListener("click", function () { downloadFull(); renderReports(); });
    var xa;
    if ((xa = $("#xAutoOn", el))) xa.addEventListener("click", function () { autoEnable(); setTimeout(renderReports, 1500); });
    if ((xa = $("#xAutoRes", el))) xa.addEventListener("click", function () { autoResume(); setTimeout(renderReports, 1500); });
    if ((xa = $("#xAutoOff", el))) xa.addEventListener("click", autoStop);
    $("#xXlsx", el).addEventListener("click", exportWorkbook);
    $("#iBackup", el).addEventListener("change", function () { readJson(this, restore); });
    $("#iTexts", el).addEventListener("change", function () {
      readJson(this, function (obj) {
        var n = 0;
        Object.keys(obj).forEach(function (k) { if (typeof obj[k] === "string" && (ISO[k] || REQ[k])) { TX[k] = obj[k].slice(0, 20000); n++; } });
        saveTexts(); renderReports(); toast(n + " texts loaded");
      });
    });
    $("#xTexts", el).addEventListener("click", function () {
      if (!confirm("Remove all loaded standard texts from this browser?")) return;
      TX = {}; saveTexts(); renderReports(); toast("Texts removed");
    });
    $("#xDemo", el).addEventListener("click", loadDemo);
    $("#pAdd", el).addEventListener("click", function () {
      var n = $("#pNew", el).value.trim(); if (!n) { toast("Give the project a name"); return; }
      var st = blank(); st.org = n; addProject(n, st); openWizard();
    });
    $("#pDup", el).addEventListener("click", function () {
      var copy = JSON.parse(JSON.stringify(S)); var n = projName() + " (copy)"; copy.org = n; addProject(n, copy);
    });
    $all("[data-popen]", el).forEach(function (b) { b.addEventListener("click", function () { switchProject(b.dataset.popen); }); });
    $all("[data-pren]", el).forEach(function (b) { b.addEventListener("click", function () {
      var p = META.projects.filter(function (x) { return x.id === b.dataset.pren; })[0];
      var n = prompt("Project name", p.name); if (!n || !n.trim()) return;
      p.name = n.trim().slice(0, 120); saveMeta(); renderProjects(); renderReports();
    }); });
    $all("[data-pdel]", el).forEach(function (b) { b.addEventListener("click", function () {
      var id = b.dataset.pdel, p = META.projects.filter(function (x) { return x.id === id; })[0];
      if (!confirm("Delete the project \u201c" + p.name + "\u201d and all its data in this browser? This cannot be undone.")) return;
      META.projects = META.projects.filter(function (x) { return x.id !== id; });
      try { localStorage.removeItem(pKey(id)); } catch (e) { /* ignore */ }
      if (META.active === id) META.active = META.projects[0].id;
      saveMeta(); switchProject(META.active); toast("Project deleted");
    }); });
    $("#xReset", el).addEventListener("click", function () {
      if (!confirm("Clear all statuses, notes, risks, assets and KPIs in this project? Download a backup first if you need it.")) return;
      var keep = S.enabled; S = blank(); S.enabled = keep; save(); render(current); toast("Cleared");
    });
  }
  function readJson(input, cb) {
    var f = input.files && input.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast("File is too large"); input.value = ""; return; }
    var rd = new FileReader();
    rd.onload = function () {
      try { cb(JSON.parse(rd.result)); } catch (e) { toast("That file is not valid JSON"); }
      input.value = "";
    };
    rd.readAsText(f);
  }
  function restore(obj) {
    if (obj && obj.kind === "all-projects") { restoreAll(obj); return; }
    var st = obj && obj.state ? obj.state : obj;
    if (!st || typeof st !== "object" || !st.controls) { toast("Not a workbench backup"); return; }
    if (!confirm("Replace the data of the open project with this backup?")) return;
    S = cleanState(st); save(); autoSnapshot(); render(current); toast("Backup restored");
  }
  function restoreAll(obj) {
    var list = obj.meta && Array.isArray(obj.meta.projects) ? obj.meta.projects.filter(function (p) { return p && p.id && obj.projects && obj.projects[p.id] && obj.projects[p.id].controls; }) : [];
    if (!list.length) { toast("Not a workbench backup"); return; }
    if (!confirm("Restore " + list.length + " project" + (list.length === 1 ? "" : "s") + " from this backup? Projects with the same name in this browser are replaced; other projects are kept.")) return;
    list.forEach(function (p) {
      var name = String(p.name || "Project").slice(0, 120), mine = META.projects.filter(function (x) { return x.id === p.id || x.name === name; })[0];
      var id = mine ? mine.id : uid();
      if (!mine) META.projects.push({ id: id, name: name });
      try { localStorage.setItem(pKey(id), JSON.stringify(cleanState(obj.projects[p.id]))); } catch (e) { toast("Could not save in this browser"); }
      if (p.id === obj.meta.active) META.active = id;
    });
    saveMeta(); markBackup(); S = normalize(load(pKey(META.active), null)); renderProjects(); render(current); toast(list.length + " projects restored");
  }
  function cleanState(st) {
    var n = blank();
    n.org = String(st.org || ""); n.scope = String(st.scope || "");
    n.controls = st.controls && typeof st.controls === "object" ? st.controls : {};
    n.reqs = st.reqs && typeof st.reqs === "object" ? st.reqs : {};
    n.kpis = st.kpis && typeof st.kpis === "object" ? st.kpis : {};
    n.risks = Array.isArray(st.risks) ? st.risks : [];
    n.assets = Array.isArray(st.assets) ? st.assets : [];
    n.enabled = st.enabled && typeof st.enabled === "object" ? st.enabled : allOn();
    n.evidence = Array.isArray(st.evidence) ? st.evidence : [];
    n.actions = Array.isArray(st.actions) ? st.actions : [];
    n.aiSystems = Array.isArray(st.aiSystems) ? st.aiSystems : [];
    n.suppliers = Array.isArray(st.suppliers) ? st.suppliers : [];
    n.incidents = Array.isArray(st.incidents) ? st.incidents : [];
    n.profile = st.profile && typeof st.profile === "object" ? st.profile : {};
    n.settings = st.settings && typeof st.settings === "object" ? st.settings : { reviewMonths: 12 };
    n.quest = st.quest && typeof st.quest === "object" ? st.quest : {};
    n.snapshots = Array.isArray(st.snapshots) ? st.snapshots : [];
    n.hist = st.hist && typeof st.hist === "object" && !Array.isArray(st.hist) ? st.hist : {};
    n.histBase = st.histBase && typeof st.histBase === "object" ? st.histBase : histState(n);
    if (st.migFw && typeof st.migFw === "object") n.migFw = st.migFw;
    n.wizardDone = !!st.wizardDone; n.chosen = !!st.chosen;
    n.certGoal = st.certGoal && typeof st.certGoal === "object" ? st.certGoal : {};
    n.reported = st.reported && typeof st.reported === "object" ? st.reported : {};
    ["maturity", "signoff", "rounds", "roundDue", "miles", "seen"].forEach(function (k) { if (st[k] && typeof st[k] === "object") n[k] = st[k]; });
    if (st.signMig) n.signMig = 1;
    n.cat = st.cat;
    n.savedAt = new Date().toISOString().slice(0, 16).replace("T", " ");
    return normalize(n);
  }

  /* ---------- Demo data (fictional company) ---------- */
  function loadDemo() {
    if (hasData()) {
      if (!confirm("Load the demo company into a new project? This project stays as it is.")) return;
      addProject("Demo company (fictional)", blank());
    } else { var cp = META.projects.filter(function (x) { return x.id === META.active; })[0]; if (cp && cp.name === "My organisation") { cp.name = "Demo company (fictional)"; saveMeta(); renderProjects(); } }
    var n = blank();
    n.org = "Demo: Aegean Bank Ltd (fictional)";
    n.profile = { dora: { etype: "a" }, nis2: { ncat: "ess", ndora: "yes" }, gdpr: { grole: "ctrl", geu: "yes" }, cbc: { cscope: "ci" } };
    n.snapshots = [
      { date: "2026-06-30", label: "Baseline (demo)", auto: false, scores: { iso27001: 41, dora: 37, rts: 44, nis2: 52, nis2ir: 35, gdpr: 58, cbc: 49, iso42001: 18 } },
      { date: "2026-09-30", label: "After first workshop (demo)", auto: false, scores: { iso27001: 52, dora: 49, rts: 55, nis2: 63, nis2ir: 46, gdpr: 70, cbc: 62, iso42001: 30 } }
    ];
    n.scope = "Payment platform, customer data and supporting ICT in Nicosia and AWS eu-central-1";
    var impl = ["4.1", "4.2", "4.3", "4.4", "5.1c", "5.2c", "5.3c", "6.1.2", "6.1.3", "7.1c", "7.2c", "7.3c", "7.5c", "8.1c", "8.2c", "9.2c",
      "A.5.1", "A.5.2", "A.5.3", "A.5.4", "A.5.5", "A.5.9", "A.5.10", "A.5.12", "A.5.15", "A.5.16", "A.5.17", "A.5.18", "A.5.24", "A.5.25", "A.5.26",
      "A.5.31", "A.5.34", "A.5.37", "A.6.1", "A.6.2", "A.6.3", "A.6.4", "A.6.6", "A.6.8", "A.7.1", "A.7.2", "A.7.7", "A.8.1", "A.8.2", "A.8.5", "A.8.7",
      "A.8.9", "A.8.13", "A.8.15", "A.8.20", "A.8.24", "A.8.32"];
    var prog = ["6.2c", "7.4c", "8.3c", "9.1c", "9.3c", "A.5.7", "A.5.8", "A.5.14", "A.5.19", "A.5.20", "A.5.21", "A.5.22", "A.5.23", "A.5.27", "A.5.29",
      "A.5.30", "A.5.35", "A.5.36", "A.6.5", "A.6.7", "A.8.8", "A.8.12", "A.8.14", "A.8.16", "A.8.22", "A.8.25", "A.8.26", "A.8.28", "A.8.29"];
    var na = { "A.7.12": "Cabling managed by the co-location provider under contract; covered by A.5.20.", "A.8.30": "No outsourced software development in scope." };
    impl.forEach(function (id) { n.controls[id] = { status: "impl", applicable: true, justification: "Required by risk assessment and DORA.", owner: "CISO", evidence: "Policy set v2.1; 2026 internal audit report", reviewed: "2026-10-15", notes: "" }; });
    prog.forEach(function (id) { n.controls[id] = { status: "prog", applicable: true, justification: "Required by risk assessment.", owner: "Head of IT", evidence: "", reviewed: "", notes: "Target Q1 2027" }; });
    Object.keys(na).forEach(function (id) { n.controls[id] = { status: "none", applicable: false, justification: na[id], owner: "", evidence: "", reviewed: "2026-10-15", notes: "" }; });
    n.controls["A.8.6"] = { status: "impl", applicable: true, justification: "", owner: "Head of IT", evidence: "Capacity dashboard", reviewed: "2026-09-30", notes: "" };
    var a1 = uid(), a2 = uid(), a3 = uid(), a4 = uid();
    n.assets = [
      { id: a1, name: "Core payments platform", type: "Application", owner: "Head of Payments", c: 3, i: 3, a: 3, critical: true, notes: "" },
      { id: a2, name: "Customer database (PII)", type: "Data set", owner: "DPO", c: 3, i: 3, a: 2, critical: true, notes: "" },
      { id: a3, name: "AWS hosting (eu-central-1)", type: "Cloud service", owner: "Head of IT", c: 3, i: 3, a: 3, critical: true, notes: "ICT third-party provider" },
      { id: a4, name: "Staff laptops", type: "Endpoint", owner: "IT Operations", c: 2, i: 2, a: 1, critical: false, notes: "" }
    ];
    n.risks = [
      { id: uid(), title: "Ransomware encrypts payment platform", threat: "Phishing leads to malware; flat network allows spread", asset: a1, likelihood: 3, impact: 5, treatment: "Mitigate", controls: "A.8.7, A.8.13, A.8.22, A.6.3", owner: "CISO", due: "2027-03-31", status: "In treatment" },
      { id: uid(), tlik: 1, timp: 4, rlik: 2, rimp: 4, title: "Cloud provider outage beyond RTO", threat: "Single-region deployment; concentration on one provider", asset: a3, likelihood: 2, impact: 5, treatment: "Mitigate", controls: "A.5.30, A.8.14, A.5.23", owner: "Head of IT", due: "2027-06-30", status: "Open" },
      { id: uid(), title: "Unauthorised access to customer PII", threat: "Excessive access rights not reviewed", asset: a2, likelihood: 3, impact: 4, treatment: "Mitigate", controls: "A.5.18, A.8.2, A.8.3", owner: "DPO", due: "2027-01-31", status: "In treatment" },
      { id: uid(), title: "Major incident not reported on time", threat: "Classification criteria unclear to on-call staff", asset: "", likelihood: 2, impact: 4, treatment: "Mitigate", controls: "A.5.25, A.5.26", owner: "CISO", due: "2026-12-31", status: "Open" },
      { id: uid(), tlik: 2, timp: 2, rlik: 2, rimp: 2, accBy: "Head of IT (risk owner)", accOn: "2026-10-20", accReview: "2027-04-20", accNote: "Accepted until disk encryption covers all laptops (demo)", title: "Lost laptop with local data", threat: "Unencrypted local copies", asset: a4, likelihood: 3, impact: 2, treatment: "Accept", controls: "A.8.1, A.8.24", owner: "IT Operations", due: "2026-12-15", status: "Open" }
    ];
    n.kpis = { K1: { value: 88, date: "2026-11-01" }, K2: { value: 97, date: "2026-11-01" }, K3: { value: 100, date: "2026-10-01" }, K4: { value: 75, date: "2026-10-01" }, K5: { value: 60, date: "2026-11-01" }, K6: { value: 100, date: "2026-11-01" }, K7: { value: 1, date: "2026-11-01" }, K8: { value: 92, date: "2026-11-01" } };
    n.reqs["DORA-26"] = { status: "na", note: "Not identified for TLPT by the competent authority (demo)." };
    n.reqs["DORA-28"] = { status: "partial", owner: "Head of Procurement", note: "Register of information being completed for 60 providers (demo).", due: "2027-03-31",
      gap: "Register of information covers 38 of 60 ICT providers; contractual arrangements for critical providers not yet checked against Art. 30 (demo).",
      rec: "Complete the register for the remaining 22 providers, run an Art. 30 contract gap review for critical providers and agree an exit strategy for the cloud provider (demo)." };
    n.evidence = [
      { id: uid(), title: "Information Security Policy", kind: "Policy", version: "2.1", approvedBy: "Board of directors", approved: "2026-02-10", location: "SharePoint > ISMS > Policies", owner: "CISO", reviewed: "2026-02-10", nextReview: "", items: ["A.5.1", "5.2c"], docs: ["iso27001:policy"], notes: "" },
      { id: uid(), title: "ICT Third-Party Risk Policy", approvedBy: "Board of directors", approved: "2025-11-20", location: "SharePoint > ISMS > Policies", owner: "Head of Procurement", reviewed: "2025-11-20", nextReview: "", items: ["A.5.19", "A.5.20", "DORA-28"], kind: "Policy", version: "1.3", docs: ["dora:tppol", "nis2:supply"], notes: "" },
      { id: uid(), title: "Register of information (DORA)", location: "GRC drive > DORA > ROI.xlsx", owner: "Head of Procurement", reviewed: "2026-10-01", nextReview: "2026-12-31", items: ["DORA-28"], kind: "Record", docs: ["dora:roi"], notes: "" },
      { id: uid(), title: "Quarterly access review Q3 2026", location: "Ticket ITSM-4471", owner: "IT Operations", reviewed: "2026-10-05", nextReview: "2027-01-05", items: ["A.5.18", "A.8.2"], notes: "" },
      { id: uid(), title: "Backup restore test report", location: "GRC drive > Evidence > BCM", owner: "Head of IT", reviewed: "2026-06-14", nextReview: "2026-12-14", items: ["A.8.13", "A.5.30"], notes: "" }
    ];
    n.actions = [
      { id: uid(), title: "Complete DORA register of information for all ICT providers", link: "DORA-28", owner: "Head of Procurement", due: "2027-03-31", status: "In progress", notes: "", created: "2026-10-01" },
      { id: uid(), title: "Add DORA Art. 30 clauses to cloud contract addendum", link: "A.5.20", owner: "Legal", due: "2026-11-15", status: "Open", notes: "", created: "2026-09-01" },
      { id: uid(), title: "Test failover to second AWS region", link: "A.5.30", owner: "Head of IT", due: "2027-06-30", status: "Open", notes: "", created: "2026-10-15" },
      { id: uid(), title: "Approve information security policy update", link: "A.5.1", owner: "CISO", due: "2026-03-01", status: "Done", notes: "", created: "2026-01-15", closed: "2026-02-10" }
    ];
    n.suppliers = [
      { id: uid(), name: "Cloud hosting provider (demo)", ai: "no", service: "IaaS hosting of the payments platform", ict: true, processor: true, critical: "yes", tier: "High", functions: "Payment processing; customer onboarding", data: "personal", location: "EU (Frankfurt)", cStart: "2024-01-01", cEnd: "2027-12-31", exit: "partly", sub: "Data centre operator", dpa: true, assessed: "2026-03-01", cad: 12, owner: "Head of IT", notes: "Exit plan being tested with the failover action (demo)." },
      { id: uid(), name: "Card processor (demo)", ai: "unsure", service: "Card authorisation and settlement", ict: true, processor: true, critical: "yes", tier: "High", functions: "Payment processing", data: "personal", location: "EU", cStart: "2023-06-01", cEnd: "2026-12-31", exit: "yes", dpa: true, assessed: "2025-11-15", cad: 12, owner: "Head of Payments", notes: "" },
      { id: uid(), name: "Payroll bureau (demo)", service: "Payroll processing", ict: false, processor: true, critical: "no", tier: "Low", functions: "", data: "personal", location: "Cyprus", cStart: "2022-01-01", cEnd: "", exit: "", dpa: false, assessed: "", cad: 24, owner: "HR", notes: "" },
      { id: uid(), name: "ScoreCo (fictional)", service: "Credit scoring model as a service", ict: true, processor: true, critical: "no", tier: "Medium", functions: "Instalment credit decisions", data: "personal", location: "EU", cStart: "2025-05-01", cEnd: "2027-04-30", exit: "no", sub: "", dpa: true, assessed: "2026-05-01", cad: 12, owner: "Head of Credit", ai: "yes", notes: "" },
      { id: uid(), name: "CRM platform (demo)", service: "Customer relationship management", ict: true, processor: true, critical: "no", tier: "Medium", functions: "Customer service", data: "personal", location: "EU", cStart: "2024-03-01", cEnd: "2027-02-28", exit: "", sub: "", dpa: true, assessed: "2026-02-01", cad: 12, owner: "Head of Customer Service", ai: "yes", notes: "The provider added an AI assistant through its release notes (demo)." }
    ];
    n.incidents = [
      { id: uid(), title: "Card authorisation outage, 3 hours (demo)", aware: "2026-11-28T09:10", classified: "2026-11-28T11:00", regs: { dora: true }, sent: { dorai: "2026-11-28T14:30", doram: "2026-12-01T10:00" }, status: "Contained", owner: "CISO", impact: "Card payments failed for about 18% of customers for three hours.", cause: "Expired certificate at the card processor.", lessons: "", notes: "" }
    ];
    ["42-4", "42-5", "A.2.2", "A.3.2", "A.4.6"].forEach(function (id) { n.reqs[id] = { status: "covered", owner: "Head of Data" }; });
    ["42-6.1.2", "42-6.1.4", "A.5.2a", "A.6.2.6", "A.7.4a", "A.10.3", "A.8.2a"].forEach(function (id) { n.reqs[id] = { status: "partial", owner: "Head of Data" }; });
    var s1 = uid(), s2 = uid(), s3 = uid();
    n.aiSystems = [
      { id: s1, name: "Instalment credit scoring (demo)", autonomy: "recommends", purpose: "Scores applicants for pay-later instalments; a credit officer reviews declined cases.", owner: "Head of Credit", status: "In use", kind: "system", roles: ["deployer"], vendor: "ScoreCo (fictional)", personal: "yes", pub: "", prohib: [], a1: "", a3: "5b", derog: "", profiling: true, transp: [], sr: false, notes: "", impact: { c: "Retail applicants for instalment credit.", d: "Unfair refusal of credit; bias against groups with thin credit files." } },
      { id: s2, name: "Customer support chatbot (demo)", autonomy: "informs", purpose: "Answers customer questions on the website; hands over to staff on request.", owner: "Head of Customer Service", status: "In use", kind: "system", roles: ["provider", "deployer"], vendor: "", personal: "yes", pub: "", prohib: [], a1: "", a3: "", derog: "", profiling: false, transp: ["chat", "gen"], sr: false, notes: "", impact: { date: "2026-10-20", next: "2027-10-20", res: "Accepted with measures: clear AI notice and human hand-over." } },
      { id: s3, name: "Transaction fraud detection (demo)", autonomy: "recommends", purpose: "Flags suspicious card transactions for analyst review.", owner: "Head of Risk", status: "In use", kind: "system", roles: ["deployer"], vendor: "", personal: "yes", pub: "", prohib: [], a1: "", a3: "", derog: "", profiling: false, transp: [], sr: false, notes: "Fraud detection is excluded from Annex III point 5(b).", impact: {} }
    ];
    n.risks.push({ id: uid(), title: "Credit scoring disadvantages thin-file applicants", threat: "Training data under-represents young and newly arrived customers", asset: "", system: s1, likelihood: 3, impact: 4, treatment: "Mitigate", controls: "A.7.4a, A.5.4a", owner: "Head of Credit", due: "2027-03-31", status: "Open" });
    n.savedAt = "demo data"; n.cat = curCat();
    S = normalize(n);
    /* Demo: typical evidence ticked as seen on most implemented controls, so control health varies (fictional). */
    impl.forEach(function (id, k) { if (k % 4 !== 3 && S.controls[id]) S.controls[id].evChk = evParts(id); });
    /* Demo snapshots follow from today's demo scores, so the trend is plausible (fictional). */
    var sc1 = {}, sc2 = {}; D.frameworks.forEach(function (f) { var v = scoreNow(f.id); sc1[f.id] = Math.round(v * 0.55); sc2[f.id] = Math.round(v * 0.8); });
    S.snapshots = [{ date: "2026-06-30", label: "Baseline (demo)", auto: false, scores: sc1 }, { date: "2026-09-30", label: "After first workshop (demo)", auto: false, scores: sc2 }];
    save(); render(current); toast("Demo company loaded");
  }

  /* ---------- About ---------- */
  function renderAbout() {
    var el = $("#view-about");
    var counts = D.frameworks.map(function (f) {
      var n = f.id === "iso27001" ? D.iso27001.length : D.requirements[f.id].length;
      var links = f.id === "iso27001" ? Object.keys(D.map).reduce(function (s, k) { return s + D.map[k].length; }, 0) : Object.keys(AIFW[f.id] ? REV42 : REV).filter(function (r) { return REQ[r].fw === f.id; }).length;
      return '<tr><td>' + esc(f.name) + '</td><td>' + n + '</td><td>' + (f.id === "iso27001" ? links + " links in total" : f.id === "iso42001" ? Object.keys(D.map42 || {}).length + " linked to the EU AI Act and NIST AI RMF" : links + " mapped") + '</td><td><a href="' + esc(f.source) + '" target="_blank" rel="noopener">Source</a></td></tr>';
    }).join("");
    el.innerHTML = '<div class="prose"><h1>About this workbench</h1>' +
      '<p>A free, practical GRC tool for organisations in the EU, in two categories. Information security &amp; resilience is built around ISO/IEC 27001:2022 and mapped to DORA, NIS2, the GDPR, the Central Bank of Cyprus governance directive and, optionally, SOC 2 and the NIST Cybersecurity Framework 2.0. ' +
      'AI governance is built around ISO/IEC 42001:2023 and linked to the EU AI Act, the NIST AI RMF and the AI-relevant GDPR articles, with a register of your AI systems. ' +
      'You record each control once; the coverage of every other framework follows.</p>' +
      '<h2>How it works</h2><ul>' +
      '<li><strong>One anchor per category.</strong> ISO 27001 clauses 4-10 and the 93 Annex A controls for security; ISO 42001 clauses and Annex A controls for AI governance. Each links to the requirements it supports in the other frameworks.</li>' +
      '<li><strong>AI systems register.</strong> Gives each AI system an indicative EU AI Act classification (prohibited, high-risk, transparency, minimal, general-purpose AI model) and shows which articles apply and from when. It is a structured first view, not legal advice.</li>' +
      '<li><strong>Calculated coverage.</strong> A requirement is covered when all linked, applicable ISO items are implemented, partial when some are started, a gap when none are. Requirements with no anchor equivalent (for example the DORA register of information) need a direct assessment.</li>' +
      '<li><strong>Your data stays here.</strong> No server, no account, no tracking. Data is stored in this browser; use Data to back it up or move it.</li>' +
      '<li><strong>Shared evidence and actions.</strong> Evidence recorded once appears on every linked control and requirement; actions carry owners and due dates; reviews come due on a set cycle.</li>' +
      '<li><strong>Exports.</strong> Statements of Applicability (ISO 27001 and ISO 42001), gap reports, evidence register, actions, risk register, the full mapping table and a one-page board report.</li></ul>' +
      '<p>New here? Read the <a href="#" data-goto="guide">Guide</a>.</p>' +
      '<h2>Content and licensing</h2><ul>' +
      '<li>ISO/IEC standards are copyrighted. This tool shows only clause and control numbers with their short titles for identification, never the control text or guidance. The one-line summaries are our own plain-language descriptions. You can load texts from your own licensed copy; they stay in your browser.</li>' +
      '<li>EU legal acts are referenced with article numbers and official headings from EUR-Lex. Short explanatory notes are our own words.</li>' +
      '<li>The CBC entries summarise, in our own words, every paragraph with an obligation of the Directive on the Internal Governance of Credit Institutions (CBC unofficial consolidation of 2021 to (No. 2) 2026, Greek only). They are not an official translation.</li>' +
      '<li>ISO 42001 entries are listed for verification against your copy of the standard.</li>' +
      '<li>The EU AI Act entries use the consolidated text of 27 July 2026 (including Regulation (EU) 2026/1744); dates are taken from Art. 113 and Art. 111.</li>' +
      '<li>The NIST AI RMF subcategory text is quoted from NIST AI 100-1, a work of the U.S. Government. The short titles and the links to ISO 42001 are our own judgement; we compared them with the crosswalk published on the NIST AI Resource Center but did not copy it.</li>' +
      '<li>SOC 2 entries use the criterion numbers and category names of the AICPA 2017 Trust Services Criteria (revised points of focus 2022). The short titles, summaries, questions and links to ISO 27001 and the GDPR are our own words and judgement (indicative); no AICPA criterion text or points of focus are reproduced. SOC 2 is a voluntary attestation report, not a certification.</li>' +
      '<li>The NIST CSF 2.0 subcategory text is quoted from NIST CSWP 29, a work of the U.S. Government, as published in the NIST OSCAL catalog of CSF 2.0. The short titles, questions, evidence lists and links to ISO 27001 are our own words and judgement (indicative), not the NIST Informative References. The CSF is voluntary and not an EU legal obligation.</li></ul>' +
      '<h2>Method and limits</h2><p>Mappings are made at article level by professional judgement. A link means that implementing the ISO item contributes evidence for the requirement, not that it satisfies it in full. ' +
      'DORA and the CBC directive contain obligations with no ISO equivalent (for example regulatory reporting timelines, register of information, notification before material outsourcing); treat them as such. ' +
      'The same holds for the AI Act: ISO 42001 supports it but does not give conformity, so AI Act articles with legal specifics are never shown as covered by the calculation alone. This tool is not legal advice or an audit opinion.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Framework</th><th>Items</th><th>Links</th><th>Source</th></tr></thead><tbody>' + counts + '</tbody></table></div>' +
      '<h2>Keeping up to date</h2><p>Every Monday a script checks EUR-Lex and iso.org for new amendments, corrigenda, consolidated versions or editions of each source, the Central Bank of Cyprus announcements for new directives and circulars, and NIST for changes to the AI RMF Core and news of its revision. ' +
      'When something changes, an issue is opened on GitHub for review and the mappings are updated by hand: a new amendment has to be read before a mapping can be trusted. Reference data updates reach you the next time you open the page; your own data is not touched.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Source</th><th>Status</th><th class="hide-sm">Last change seen</th><th class="hide-sm">Detail</th></tr></thead><tbody>' +
      (SRC.items || []).map(function (s) {
        var cls = { unchanged: "s-impl", baseline: "s-impl", changed: "s-prog", unreachable: "s-none", manual: "s-na", pending: "s-na" }[s.status] || "s-na";
        return '<tr><td><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a></td><td><span class="pill ' + cls + '">' + esc(s.status) + '</span></td>' +
          '<td class="hide-sm small">' + esc(s.lastChanged || "-") + '</td><td class="hide-sm small muted">' + esc(s.detail || "") + '</td></tr>';
      }).join("") + '</tbody></table></div><p class="small muted">Last check: ' + esc(SRC.lastRun || "not yet run") + '. Changelog: ' +
      D.changelog.map(function (c) { return esc(c.version) + " (" + esc(c.date) + ")"; }).join(", ") + '.</p>' +
      '<h2>Credits</h2><p>Built by <a href="https://iakovosellinas.github.io" target="_blank" rel="noopener">Iakovos Ellinas</a>. Written from scratch; ideas were drawn from open-source GRC projects including CtrlMap (cross-framework views), Cycorgi (risk and asset registers) and Gapps (control tracking). Data version ' + esc(D.version) + ', updated ' + esc(D.updated) + '.</p>' +
      '<p class="small muted">© 2026 Iakovos Ellinas. Code: GNU AGPL-3.0, keeping the author attribution. Mapping data, summaries and descriptions: CC BY-NC-SA 4.0; commercial use, including paid services to third parties, needs written permission. Details in <a href="https://github.com/iakovosellinas/eu-grc-workbench/blob/main/NOTICE.md" target="_blank" rel="noopener">NOTICE.md</a>. Suggestions and corrections are welcome through the contact form on the website.</p></div>';
  }


  /* ---------- Evidence register ---------- */
  var evf = { q: "", due: "" };
  function renderEvidence() {
    var el = $("#view-evidence");
    var h = '<div class="view-head"><div><h1>Evidence register</h1><p>Documents, records and links, each recorded once and shared with every control and requirement it supports, in all frameworks. Next review follows the review cycle of each record (default every ' + S.settings.reviewMonths + ' months after the last review).</p></div>' +
      '<div class="toolbar"><button class="btn" id="evAdd">Add evidence</button></div></div>' +
      '<div class="toolbar"><input type="search" id="evQ" placeholder="Search title, location or owner" value="' + esc(evf.q) + '" aria-label="Search evidence">' +
      '<select id="evDue" aria-label="Filter by review"><option value="">Any review date</option><option value="overdue"' + (evf.due === "overdue" ? " selected" : "") + '>Review overdue</option><option value="soon"' + (evf.due === "soon" ? " selected" : "") + '>Review in the next 30 days</option><option value="docs"' + (evf.due === "docs" ? " selected" : "") + '>Policies, procedures and plans</option><option value="unapproved"' + (evf.due === "unapproved" ? " selected" : "") + '>Not approved yet</option></select></div>' +
      '<div class="tablewrap"><table><thead><tr><th>Evidence</th><th class="hide-sm">Owner</th><th>Next review</th><th class="hide-sm">Supports</th></tr></thead><tbody>';
    var q = evf.q.toLowerCase(), rows = 0;
    S.evidence.slice().sort(function (a, b) { return (evNext(a) || "9") < (evNext(b) || "9") ? -1 : 1; }).forEach(function (e) {
      if (q && (e.title + " " + (e.location || "") + " " + (e.owner || "")).toLowerCase().indexOf(q) < 0) return;
      if (evf.due === "docs") { if (!isDoc(e)) return; }
      else if (evf.due === "unapproved") { if (!isDoc(e) || e.approved) return; }
      else if (evf.due && dueState(evNext(e)) !== evf.due) return;
      rows++;
      var dst = docStatus(e);
      h += '<tr class="click" tabindex="0" data-ev="' + esc(e.id) + '"><td>' + esc(e.title) + (e.kind || e.version ? ' <span class="small muted">' + esc([e.kind, e.version ? "v" + e.version.replace(/^v/i, "") : ""].filter(Boolean).join(" ")) + '</span>' : "") + (dst ? ' <span class="pill ' + dst.c + '">' + dst.t + '</span>' : "") + (e.location ? '<div class="small muted">' + esc(e.location) + '</div>' : "") + '</td>' +
        '<td class="hide-sm">' + esc(e.owner || "") + '</td><td>' + duePill(evNext(e)) + (e.reviewed || e.cad ? '<div class="small muted">' + cadText(evCad(e)) + '</div>' : "") + '</td>' +
        '<td class="hide-sm"><div class="chips">' + e.items.slice(0, 8).map(itemChip).join("") + (e.items.length > 8 ? '<span class="chip">+' + (e.items.length - 8) + '</span>' : "") + '</div></td></tr>';
    });
    if (!rows) h += '<tr><td colspan="4" class="empty">' + (S.evidence.length ? "No evidence matches the filters." : "No evidence yet. Add it here or from any control or requirement.") + '</td></tr>';
    h += '</tbody></table></div>' + expDocsCard();
    el.innerHTML = h;
    $("#evAdd", el).addEventListener("click", function () { openEvidence(null, []); });
    $("#evQ", el).addEventListener("input", function () { evf.q = this.value; renderEvidence(); $("#evQ").focus(); $("#evQ").setSelectionRange(evf.q.length, evf.q.length); });
    $("#evDue", el).addEventListener("change", function () { evf.due = this.value; renderEvidence(); });
  }
  function idOptions() {
    return D.iso27001.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(label(c) + " " + c.name) + '</option>'; }).join("") +
      Object.keys(REQ).filter(function (r) { return vis(REQ[r].fw); }).map(function (r) { return '<option value="' + esc(r) + '">' + esc(FW[REQ[r].fw].short + " " + (REQ[r].item.ref || r) + " " + REQ[r].item.name) + '</option>'; }).join("");
  }
  function openEvidence(id, preset, back, pre) {
    pre = pre || {};
    var e = id ? S.evidence.filter(function (x) { return x.id === id; })[0] : { id: uid(), title: pre.title || "", kind: pre.kind || "", location: "", owner: "", reviewed: "", nextReview: "", items: (preset || []).slice(), docs: (pre.docs || []).slice(), notes: "" };
    if (!e) return;
    var h = '<div class="field"><label for="eT">Title</label><input type="text" id="eT" value="' + esc(e.title) + '" placeholder="e.g. Supplier Security Policy v2"></div>' +
      '<div class="row2"><div class="field"><label for="eK">Type</label><select id="eK"><option value="">Not set</option>' + DOCKINDS.map(function (k) { return '<option' + (e.kind === k ? " selected" : "") + '>' + k + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="eV">Version</label><input type="text" id="eV" value="' + esc(e.version || "") + '" placeholder="e.g. 2.1"></div></div>' +
      '<div class="row2"><div class="field"><label for="eAb">Approved by</label><input type="text" id="eAb" value="' + esc(e.approvedBy || "") + '" placeholder="e.g. Board of directors"></div>' +
      '<div class="field"><label for="eAp">Approved on</label><input type="date" id="eAp" value="' + esc(e.approved || "") + '"></div></div>' +
      '<div class="field"><label for="eL">Location or link</label><input type="text" id="eL" value="' + esc(e.location) + '" placeholder="e.g. SharePoint > ISMS > Policies"></div>' +
      '<div class="row2"><div class="field"><label for="eO">Owner</label><input type="text" id="eO" value="' + esc(e.owner) + '"></div>' +
      '<div class="field"><label for="eR">Last reviewed</label><input type="date" id="eR" value="' + esc(e.reviewed) + '"></div></div>' +
      '<div class="row2"><div class="field"><label for="eC">Review cycle</label><select id="eC"><option value="">Project default (' + cadText(S.settings.reviewMonths) + ')</option>' + CADS.map(function (m) { return '<option value="' + m + '"' + (Number(e.cad) === m ? " selected" : "") + '>' + cadText(m).charAt(0).toUpperCase() + cadText(m).slice(1) + '</option>'; }).join("") + '</select>' +
      '<div class="small muted">For example quarterly access reviews or a yearly policy review.</div></div>' +
      '<div class="field"><label for="eN">Next review (leave empty to follow the cycle)</label><input type="date" id="eN" value="' + esc(e.nextReview) + '"></div></div>' +
      '<div class="field"><label for="eI">Supports (ISO 27001 numbers or requirement ids, comma separated)</label><input type="text" id="eI" list="idlist" value="' + esc(e.items.join(", ")) + '" placeholder="A.5.19, DORA-28, CBC-37"><datalist id="idlist">' + idOptions() + '</datalist>' +
      '<div class="small muted">Linking it to one ISO control is enough to show it on every requirement that control supports.</div></div>' +
      (expDocs().length ? '<details class="field"' + ((e.docs || []).length ? " open" : "") + '><summary>Covers expected documents (' + (e.docs || []).length + ')</summary>' + expDocs().map(function (d) { return '<label class="check small"><input type="checkbox" class="edoc" value="' + esc(d.key) + '"' + ((e.docs || []).indexOf(d.key) >= 0 ? " checked" : "") + '> ' + esc(FW[d.fw].short + ": " + d.name) + '</label>'; }).join("") + '</details>' : "") +
      '<div class="field"><label for="eNo">Notes</label><textarea id="eNo">' + esc(e.notes) + '</textarea></div>' +
      '<div class="toolbar"><button class="btn" id="eSave">Save</button>' + (id ? '<button class="btn danger" id="eDel">Delete</button>' : "") + '</div>';
    openPanel(id ? "Edit evidence" : "New evidence", h, function (body) {
      $("#eSave", body).addEventListener("click", function () {
        var t = $("#eT", body).value.trim(); if (!t) { toast("Give the evidence a title"); return; }
        var raw = $("#eI", body).value.split(/[,;\n]+/), items = [], bad = [];
        raw.forEach(function (x) { if (!x.trim()) return; var r = resolveId(x); if (r) { if (items.indexOf(r) < 0) items.push(r); } else bad.push(x.trim()); });
        if (bad.length) { toast("Unknown: " + bad.join(", ")); return; }
        e.title = t; e.location = $("#eL", body).value.trim(); e.owner = $("#eO", body).value.trim();
        e.reviewed = $("#eR", body).value; e.nextReview = $("#eN", body).value; e.items = items; e.notes = $("#eNo", body).value.trim();
        e.kind = $("#eK", body).value; if (!e.kind) delete e.kind;
        e.version = $("#eV", body).value.trim().slice(0, 20); e.approvedBy = $("#eAb", body).value.trim().slice(0, 120); e.approved = $("#eAp", body).value;
        ["version", "approvedBy", "approved"].forEach(function (k) { if (!e[k]) delete e[k]; });
        var keep = (e.docs || []).filter(function (k) { return !$('.edoc[value="' + k + '"]', body); });
        e.docs = keep.concat($all(".edoc", body).filter(function (x) { return x.checked; }).map(function (x) { return x.value; })); if (!e.docs.length) delete e.docs;
        var cv = Number($("#eC", body).value); if (CADS.indexOf(cv) >= 0) e.cad = cv; else delete e.cad;
        if (!id) S.evidence.push(e);
        save(); toast("Evidence saved");
        if (back) back(); else { closePanel(); render(current); }
      });
      var del = $("#eDel", body);
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete this evidence record? Controls keep their own notes.")) return;
        S.evidence = S.evidence.filter(function (x) { return x.id !== id; }); save(); closePanel(); render(current); toast("Evidence deleted");
      });
    });
  }

  /* ---------- Actions ---------- */
  var af = { show: "open" };
  function actionLate(a) { return a.status !== "Done" && a.due && a.due < today(); }
  function renderActions() {
    var el = $("#view-actions");
    var list = S.actions.filter(function (a) {
      if (!ownerMatch(a.owner)) return false;
      if (af.show === "open") return a.status !== "Done";
      if (af.show === "overdue") return actionLate(a);
      if (af.show === "done") return a.status === "Done";
      return true;
    }).sort(function (a, b) { return (a.due || "9999") < (b.due || "9999") ? -1 : 1; });
    var h = '<div class="view-head"><div><h1>Actions</h1><p>Work to close gaps and treat risks, with owners and due dates. Create them from any control or requirement, or in bulk from the gaps of a framework.</p></div>' +
      '<div class="toolbar">' + ownerSelect("aO") + '<button class="btn" id="acAdd">Add action</button><button class="btn ghost" id="acLib">Action library</button></div></div>' +
      '<div class="fwtabs" role="group" aria-label="Show actions">' + [["open", "Open"], ["overdue", "Overdue"], ["done", "Done"], ["all", "All"]].map(function (x) {
        var n = x[0] === "open" ? S.actions.filter(function (a) { return a.status !== "Done"; }).length : x[0] === "overdue" ? S.actions.filter(actionLate).length : x[0] === "done" ? S.actions.filter(function (a) { return a.status === "Done"; }).length : S.actions.length;
        return '<button data-af="' + x[0] + '" aria-pressed="' + (af.show === x[0]) + '">' + x[1] + ' (' + n + ')</button>';
      }).join("") + '</div>' +
      '<div class="tablewrap"><table><thead><tr><th>Action</th><th class="hide-sm">For</th><th class="hide-sm">Owner</th><th>Due</th><th>Status</th></tr></thead><tbody>';
    if (!list.length) h += '<tr><td colspan="5" class="empty">No actions here.</td></tr>';
    list.forEach(function (a) {
      h += '<tr class="click" tabindex="0" data-act="' + esc(a.id) + '"><td>' + esc(a.title) + '</td><td class="hide-sm">' + (a.link ? itemChip(a.link) : "") + '</td>' +
        '<td class="hide-sm">' + esc(a.owner || "") + '</td><td>' + (a.status === "Done" ? esc(a.due || "") : duePill(a.due)) + '</td>' +
        '<td><span class="pill ' + (a.status === "Done" ? "s-impl" : actionLate(a) ? "s-none" : "s-prog") + '">' + esc(a.status) + '</span></td></tr>';
    });
    h += '</tbody></table></div>';
    el.innerHTML = h;
    $("#acAdd", el).addEventListener("click", function () { openAction(null, {}); });
    $("#acLib", el).addEventListener("click", function () { libPanel(); });
    bindOwner(el, "aO", renderActions);
    $all("[data-af]", el).forEach(function (b) { b.addEventListener("click", function () { af.show = b.dataset.af; renderActions(); }); });
  }
  function openAction(id, preset) {
    var a = id ? S.actions.filter(function (x) { return x.id === id; })[0] : { id: uid(), title: preset.title || "", link: preset.link || "", owner: preset.owner || "", due: preset.due || inDays(90), status: "Open", notes: "", created: today() };
    if (!a) return;
    var h = '<div class="field"><label for="xT">Action</label><input type="text" id="xT" value="' + esc(a.title) + '"></div>' +
      '<div class="field"><label for="xL">For (ISO 27001 number or requirement id, optional)</label><input type="text" id="xL" list="idlist2" value="' + esc(/^risk:/.test(a.link) ? "" : a.link) + '"><datalist id="idlist2">' + idOptions() + '</datalist>' +
      (/^risk:/.test(a.link) ? '<div class="small muted">Linked to a risk: ' + itemChip(a.link) + '</div>' : "") + '</div>' +
      '<div class="row2"><div class="field"><label for="xO">Owner</label><input type="text" id="xO" value="' + esc(a.owner) + '"></div>' +
      '<div class="field"><label for="xD">Due</label><input type="date" id="xD" value="' + esc(a.due) + '"></div></div>' +
      '<div class="field"><label for="xS">Status</label><select id="xS">' + opts(["Open", "In progress", "Done"], a.status) + '</select></div>' +
      '<div class="field"><label for="xN">Notes</label><textarea id="xN">' + esc(a.notes) + '</textarea></div>' +
      '<div class="toolbar"><button class="btn" id="xSave">Save</button>' + (id ? '<button class="btn danger" id="xDel">Delete</button>' : "") + '</div>';
    openPanel(id ? "Edit action" : "New action", h, function (body) {
      $("#xSave", body).addEventListener("click", function () {
        var t = $("#xT", body).value.trim(); if (!t) { toast("Describe the action"); return; }
        var lk = $("#xL", body).value.trim(), r = lk ? resolveId(lk) : (/^risk:/.test(a.link) ? a.link : "");
        if (lk && !r) { toast("Unknown control or requirement: " + lk); return; }
        a.title = t; a.link = r || ""; a.owner = $("#xO", body).value.trim(); a.due = $("#xD", body).value; a.status = $("#xS", body).value; a.notes = $("#xN", body).value.trim();
        if (a.status === "Done" && !a.closed) a.closed = today();
        if (!id) S.actions.push(a);
        save(); closePanel(); render(current); toast("Action saved");
      });
      var del = $("#xDel", body);
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete this action?")) return;
        S.actions = S.actions.filter(function (x) { return x.id !== id; }); save(); closePanel(); render(current); toast("Action deleted");
      });
    });
  }
  function actionsForGaps(fw, only) {
    var made = 0, is27 = fw === "iso27001", skipped = 0;
    var list = (only || (is27 ? D.iso27001 : D.requirements[fw])).filter(function (it) {
      if (is27 ? ctlStatus(it.id) !== "none" : reqCoverage(it.id).v !== "gap") return false;
      if (S.actions.some(function (a) { return a.link === it.id && a.status !== "Done"; })) return false;
      if (!assessed(fw, it.id)) { skipped++; return false; }
      return true;
    });
    if (!list.length) { toast(skipped ? "No assessed gaps without an action. " + skipped + " not assessed yet are left out." : "Every gap already has an open action"); return; }
    if (!confirm("Create " + list.length + " action" + (list.length === 1 ? "" : "s") + " for the assessed gaps of " + FW[fw].short + ", due in 90 days?" + (skipped ? " " + skipped + " requirement" + (skipped === 1 ? "" : "s") + " not assessed yet are left out." : "") + " You can edit or delete them in Actions.")) return;
    list.forEach(function (it) {
      S.actions.push({ id: uid(), title: "Close gap: " + FW[fw].short + " " + (is27 ? label(it) : (it.ref || it.id)) + " " + it.name, link: it.id, owner: ((is27 ? S.controls : S.reqs)[it.id] || {}).owner || "", due: inDays(90), status: "Open", notes: "", created: today() });
      made++;
    });
    save(); toast(made + " action" + (made === 1 ? "" : "s") + " created");
    go("actions");
  }

  /* ---------- Internal audit (1.31: ISO 42001; 1.32: ISO 27001 and its own area) ----------
     One audit per standard: a checklist of clauses 4 to 10 and the Annex A controls, a findings and corrective-action
     register and a printable report. Audit questions are the author's own wording (indicative).
     Every user value is escaped with esc() before it reaches the page. */
  var AU_STDS = ["iso27001", "iso42001"];
  var AUDS = {
    iso27001: { data: D.audit27 || { clauses: {}, parents: {}, domains: {}, checks: [] }, short: "ISO 27001", name: "ISO/IEC 27001:2022", sys: "ISMS", sysLong: "information security management system",
      criteria: "ISO/IEC 27001:2022 (incl. Amd 1:2024) clauses 4 to 10 and the Annex A controls in the Statement of Applicability; the organisation's own ISMS policies and procedures" },
    iso42001: { data: D.audit42 || { clauses: {}, parents: {}, checks: [] }, short: "ISO 42001", name: "ISO/IEC 42001:2023", sys: "AIMS", sysLong: "AI management system",
      criteria: "ISO/IEC 42001:2023 clauses 4 to 10 and the Annex A controls in the Statement of Applicability; the organisation's own AI policy and procedures" }
  };
  var AUQ = Object.create(null), AUSTD = Object.create(null);
  AU_STDS.forEach(function (s) { AUDS[s].data.checks.forEach(function (c) { AUQ[c.id] = c; AUSTD[c.id] = s; }); });
  var AU_RTXT = { "": "Not audited", c: "Conforming", ofi: "Conforming, opportunity for improvement", minor: "Minor nonconformity", major: "Major nonconformity", na: "Not applicable" };
  var AU_RSHORT = { "": "Not audited", c: "Conforms", ofi: "OFI", minor: "Minor NC", major: "Major NC", na: "N/A" };
  var AU_RCLS = { "": "s-na", c: "s-impl", ofi: "au-ofi", minor: "s-prog", major: "s-none", na: "s-na" };
  var AU_FTTXT = { major: "Major nonconformity", minor: "Minor nonconformity", ofi: "Opportunity for improvement" };
  var AU_FTSHORT = { major: "Major NC", minor: "Minor NC", ofi: "OFI" };
  var AU_DEF = "Major: a required process or control is missing or has broken down, or several related lapses show that a requirement is not met. Minor: a single lapse or partial gap that does not stop the requirement being met overall. Opportunity for improvement: the requirement is met but could work better; no corrective action is required. Indicative: follow your own audit procedure.";
  var AU_VIEWS = { audithome: 1, audit: 1, auditfind: 1, auditreport: 1 };
  var AU_KEEP = { evidence: 1, actions: 1, due: 1, data: 1, guide: 1, about: 1 };
  var auf = { sec: "", res: "", q: "", fshow: "open", fstd: "" };
  function auStdOn(s) { return on(s); }
  function auStdList() { return AU_STDS.filter(auStdOn); }
  function auCur() { var l = auStdList(); return l.indexOf(S.auStd) >= 0 ? S.auStd : (l[0] || "iso27001"); }
  function auA(std) { return S.audits[std]; }
  function auHas() { return AU_STDS.some(function (s) { var a = (S.audits || {})[s] || {}; return Object.keys(a.ans || {}).length > 0 || (a.findings || []).length > 0; }); }
  function auAns(std, id) { return auA(std).ans[id] || { r: "", ev: "" }; }
  function auIsAnnex(c) { return c.ref.indexOf("A.") === 0; }
  function auItem(std, id) { return std === "iso27001" ? ISO[id] || null : (REQ[id] && REQ[id].fw === "iso42001" ? REQ[id].item : null); }
  function auItemRef(std, id) { var it = auItem(std, id); return !it ? id : std === "iso27001" ? label(it) : (it.ref || it.id); }
  function auTitle(std, c) { var it = auItem(std, c.item); return auIsAnnex(c) ? (it ? it.name : c.ref) : (AUDS[std].data.clauses[c.ref] || c.ref); }
  function auFullRef(std, c) { var p = AUDS[std].data.parents[c.ref]; return auIsAnnex(c) ? c.ref : (p ? p + " / " : "") + c.ref; }
  /* Section of a check: "Clause 6 Planning", or the Annex A theme (ISO 27001) or group (ISO 42001). */
  function auSection(std, c) {
    var d = AUDS[std].data;
    if (auIsAnnex(c)) { if (std === "iso27001") return (d.domains || {})[c.ref.split(".").slice(0, 2).join(".")] || "Annex A"; var it = auItem(std, c.item); return it ? it.group : "Annex A"; }
    var top = c.ref.split(".")[0]; return "Clause " + top + " " + (d.clauses[top] || "");
  }
  function auSelf(std, c) {
    if (!c.item || !auItem(std, c.item)) return "";
    if (std === "iso27001") return isSetCtl(c.item) ? statusText(ctlStatus(c.item)) : "not set";
    var cv = reqCoverage(c.item); return cv.manual ? covWord("iso42001", cv.v) : "not set";
  }
  function auSoaNa(std, c) { return auIsAnnex(c) && !!auItem(std, c.item) && (std === "iso27001" ? ctlStatus(c.item) === "na" : reqCoverage(c.item).v === "na"); }
  function auFindings(std, chk) { return auA(std).findings.filter(function (f) { return f.chk === chk; }); }
  function auOpen(f) { return f.status !== "Closed"; }
  function auLate(f) { return auOpen(f) && !!f.due && f.due < today(); }
  function auNoFinding(std, c) { var r = auAns(std, c.id).r; return (r === "minor" || r === "major" || r === "ofi") && !auFindings(std, c.id).length; }
  function auStats(std, list) {
    var st = { total: 0, audited: 0, c: 0, ofi: 0, minor: 0, major: 0, na: 0, noF: 0 };
    (list || AUDS[std].data.checks).forEach(function (c) {
      st.total++; var r = auAns(std, c.id).r; if (r) { st.audited++; st[r]++; }
      if (auNoFinding(std, c)) st.noF++;
    });
    var base = st.audited - st.na;
    st.rate = base > 0 ? Math.round((st.c + st.ofi) / base * 100) : null;
    st.pct = st.total ? Math.round(st.audited / st.total * 100) : 0;
    var F = auA(std).findings;
    st.fOpen = F.filter(auOpen).length; st.fLate = F.filter(auLate).length; st.fAll = F.length;
    return st;
  }
  function auSections(std) {
    var out = [], idx = {};
    AUDS[std].data.checks.forEach(function (c) { var s = auSection(std, c); if (!idx[s]) { idx[s] = { name: s, list: [] }; out.push(idx[s]); } idx[s].list.push(c); });
    return out;
  }
  function auProgBar(st) {
    var t = st.total || 1, w = function (n) { return Math.round(n / t * 100); };
    return '<div class="bar" role="img" aria-label="' + st.audited + ' of ' + st.total + ' checks audited"><span class="b-ok" data-w="' + w(st.c + st.ofi) + '"></span><span class="b-part" data-w="' + w(st.minor) + '"></span><span class="b-gap" data-w="' + w(st.major) + '"></span><span class="b-na" data-w="' + w(st.na) + '"></span></div>';
  }
  function auStdSwitch(cur, withAll) {
    var l = auStdList();
    if (l.length < 2 && !withAll) return "";
    return '<div class="fwtabs au-std" role="group" aria-label="Standard">' + (withAll && l.length > 1 ? '<button data-austd="" aria-pressed="' + (!cur) + '">All standards</button>' : "") +
      l.map(function (s) { return '<button data-austd="' + s + '" aria-pressed="' + (cur === s) + '">' + AUDS[s].short + '</button>'; }).join("") + '</div>';
  }
  function bindStdSwitch(el, cb) { $all("[data-austd]", el).forEach(function (b) { b.addEventListener("click", function () { cb(b.dataset.austd); }); }); }
  function auMetaLine(std) {
    var m = auA(std).meta, p = [];
    if (m.title) p.push(esc(m.title));
    if (m.from || m.to) p.push(esc(m.from || "?") + (m.to && m.to !== m.from ? " to " + esc(m.to) : ""));
    if (m.lead) p.push("Lead auditor: " + esc(m.lead));
    return '<p class="small">' + (p.length ? p.join(" · ") : '<span class="muted">No audit details yet.</span>') + '</p>' +
      (m.indep ? "" : '<p class="small muted">Auditor independence is not confirmed under Audit details. Internal auditors should not audit their own work.</p>');
  }

  /* Overview: one card per standard, the five steps of an audit and the open findings. */
  function renderAuditHome() {
    var el = $("#view-audithome"), l = auStdList();
    var steps = [["Plan", "Set the scope, criteria, dates and team under Audit details. Confirm the auditors do not audit their own work."], ["Audit", "Work through the checklist: one result and the evidence you saw for each check."], ["Report findings", "Raise a finding for every nonconformity and improvement point."], ["Correct", "Agree the root cause, corrective action, owner and due date with the auditee."], ["Close", "Print the report, then check each corrective action worked before closing the finding."]];
    var h = '<div class="view-head"><div><h1>Internal audit</h1><p>Plan and run internal audits of your ' + l.map(function (s) { return AUDS[s].short + " " + AUDS[s].sysLong; }).join(" and ") + ', as clause 9.2 asks. The checks are written in our own words as an auditor would test them: what to ask, what to sample, what to look for. They are indicative; use them with your copy of the standard and your own judgement.</p></div></div>' +
      '<ol class="austeps">' + steps.map(function (x, i) { return '<li><span class="ausn">' + (i + 1) + '</span><strong>' + x[0] + '</strong><span class="small muted">' + x[1] + '</span></li>'; }).join("") + '</ol><div class="grid g2">';
    l.forEach(function (s) {
      var st = auStats(s), m = auA(s).meta, next = AUDS[s].data.checks.filter(function (c) { return !auAns(s, c.id).r; })[0];
      h += '<div class="card aucard"><h2>' + AUDS[s].short + ' internal audit</h2>' + (m.title ? '<p class="small">' + esc(m.title) + (m.from ? " · " + esc(m.from) : "") + '</p>' : '<p class="small muted">Not planned yet: start with Audit details.</p>') +
        '<p class="small"><strong>' + st.audited + ' of ' + st.total + '</strong> checks audited (' + AUDS[s].data.checks.filter(function (c) { return !auIsAnnex(c); }).length + ' for clauses 4 to 10, ' + AUDS[s].data.checks.filter(auIsAnnex).length + ' Annex A controls)</p>' + auProgBar(st) +
        '<div class="legend"><span><i class="b-ok"></i>Conforming ' + (st.c + st.ofi) + '</span><span><i class="b-part"></i>Minor NC ' + st.minor + '</span><span><i class="b-gap"></i>Major NC ' + st.major + '</span><span><i class="b-na"></i>N/A ' + st.na + '</span></div>' +
        '<p class="small">Findings: <strong>' + st.fOpen + '</strong> open' + (st.fLate ? ', <strong class="matgap">' + st.fLate + ' overdue</strong>' : "") + ', ' + (st.fAll - st.fOpen) + ' closed' + (st.noF ? '. <span class="matgap">' + st.noF + ' result' + (st.noF === 1 ? " needs" : "s need") + ' a finding.</span>' : ".") + '</p>' +
        '<div class="toolbar"><button class="btn" data-augo="audit" data-aus="' + s + '"' + (next ? ' data-aunext="' + esc(next.id) + '"' : "") + '>' + (st.audited ? (next ? "Continue the checklist" : "Open the checklist") : "Start the checklist") + '</button>' +
        '<button class="btn ghost" data-aumeta="' + s + '">Audit details</button><button class="btn ghost" data-augo="auditfind" data-aus="' + s + '">Findings</button><button class="btn ghost" data-augo="auditreport" data-aus="' + s + '">Report</button></div></div>';
    });
    AU_STDS.filter(function (s) { return !auStdOn(s); }).forEach(function (s) {
      var cat = s === "iso27001" ? "sec" : "ai";
      h += '<div class="card aucard off"><h2>' + AUDS[s].short + ' internal audit</h2><p class="small muted">' + AUDS[s].short + ' is not switched on in this project. Add the ' + esc(CAT[cat].name) + ' category to audit it.</p><div class="toolbar"><button class="btn ghost" data-catadd="' + cat + '">Add ' + esc(CAT[cat].short) + '</button></div></div>';
    });
    h += '</div>';
    var smp = l.indexOf("iso42001") >= 0 ? S.aiSystems.filter(sysActive).map(function (x) { return { s: x, q: sysPrio(x) }; }).sort(function (a, b) { return b.q.p - a.q.p; }) : [];
    if (smp.length) h += '<div class="card"><h2>AI systems to sample first (ISO 42001, indicative)</h2><p class="small muted">From the audit priority in the AI systems register. Sample the top systems in the operation checks (clause 8 and Annex A.5 to A.10) and test the register itself for completeness.</p><ul class="maplist">' +
      smp.slice(0, 5).map(function (x) { return '<li><button class="linkish" data-ausys="' + esc(x.s.id) + '">' + esc(x.s.name) + '</button> <span class="pill lvl-' + x.q.lv + '">' + x.q.t + '</span> <span class="small muted">' + esc(x.q.why.join("; ")) + '</span></li>'; }).join("") + '</ul>' +
      (smp.length > 5 ? '<p class="small muted">' + (smp.length - 5) + ' more in the AI systems register.</p>' : "") + '</div>';
    var open = [];
    l.forEach(function (s) { auA(s).findings.filter(auOpen).forEach(function (f) { open.push({ s: s, f: f }); }); });
    open.sort(function (a, b) { return (auLate(b.f) - auLate(a.f)) || ((a.f.due || "9999") < (b.f.due || "9999") ? -1 : 1); });
    h += '<div class="card"><h2>Open findings</h2>' + (open.length ? '<div class="tablewrap"><table><thead><tr><th>Finding</th><th>Type</th><th class="hide-sm">Owner</th><th>Due</th></tr></thead><tbody>' + open.slice(0, 8).map(function (x) {
      return '<tr class="click" tabindex="0" data-fnd="' + esc(x.f.id) + '" data-fstd="' + x.s + '"><td><span class="small muted">' + AUDS[x.s].short + ' ' + esc(x.f.ref) + '</span> ' + esc(x.f.stmt.length > 110 ? x.f.stmt.slice(0, 107) + "..." : x.f.stmt) + '</td><td>' + auTypePill(x.f.type) + '</td><td class="hide-sm">' + esc(x.f.owner) + '</td><td>' + duePill(x.f.due) + '</td></tr>';
    }).join("") + '</tbody></table></div>' + (open.length > 8 ? '<p class="small muted">' + (open.length - 8) + ' more under Findings.</p>' : "") : '<p class="small muted">No open findings.</p>') + '</div>';
    el.innerHTML = h; setWidths(el);
    el.onclick = function (e) {
      var g = e.target.closest("[data-augo]");
      if (g) { S.auStd = g.dataset.aus; if (g.dataset.augo === "auditfind") auf.fstd = g.dataset.aus; auf.sec = ""; auf.res = ""; auf.q = ""; save(); go(g.dataset.augo); if (g.dataset.aunext) auFocus(g.dataset.aunext); return; }
      var m = e.target.closest("[data-aumeta]"); if (m) { openAuditMeta(m.dataset.aumeta); return; }
      var ys = e.target.closest("[data-ausys]"); if (ys) { openSystem(ys.dataset.ausys); return; }
      var tr = e.target.closest("[data-fnd]"); if (tr && !e.target.closest(".chip")) openFinding(tr.dataset.fstd, tr.dataset.fnd);
    };
  }
  function auTypePill(t) { return '<span class="pill ' + (t === "major" ? "s-none" : t === "minor" ? "s-prog" : "au-ofi") + '">' + AU_FTSHORT[t] + '</span>'; }
  function auFocus(id) {
    var card = document.querySelector('.auq[data-auq="' + id + '"]'); if (!card) return;
    card.scrollIntoView({ block: "center" }); var b = card.querySelector("[data-aur]"); if (b) b.focus({ preventScroll: true });
  }

  /* Checklist */
  function renderAudit() {
    var el = $("#view-audit"), std = auCur(), A = AUDS[std], st = auStats(std);
    if (!auStdList().length) { el.innerHTML = '<p class="muted">Switch on ISO 27001 or ISO 42001 to run an internal audit.</p>'; return; }
    var h = '<div class="view-head"><div><h1>' + A.short + ' audit checklist</h1>' +
      '<p>One check per sub-clause of clauses 4 to 10 and per Annex A control. Pick a result, note the evidence you saw, and raise a finding for anything that does not conform. Results save as you go.</p>' + auMetaLine(std) + '</div>' +
      '<div class="toolbar"><button class="btn ghost" id="auMeta">Audit details</button><button class="btn ghost" id="auRep">Report</button><button class="btn ghost" id="auCsv">Checklist (CSV)</button></div></div>' +
      auStdSwitch(std) + '<div id="auStats">' + auStatsHtml(std) + '</div>' +
      '<div class="qnav aunav" role="group" aria-label="Sections">' + auSections(std).map(function (g) {
        var s2 = auStats(std, g.list), k = "s:" + g.name;
        return '<button class="qnavb ' + (s2.audited === s2.total ? "qn-done" : s2.audited ? "qn-some" : "qn-none") + '" data-ausec="' + esc(k) + '" aria-pressed="' + (auf.sec === k) + '">' + esc(g.name) + ' <span class="qnavc">' + s2.audited + '/' + s2.total + (s2.minor + s2.major ? ' · ' + (s2.minor + s2.major) + ' NC' : "") + '</span></button>';
      }).join("") + '</div>' +
      '<div class="toolbar"><input type="search" id="auQ" placeholder="Search number, title, question or notes" value="' + esc(auf.q) + '" aria-label="Search audit checks">' +
      '<select id="auS" aria-label="Filter by section"><option value="">All sections</option><option value="cl"' + (auf.sec === "cl" ? " selected" : "") + '>Clauses 4 to 10</option><option value="ax"' + (auf.sec === "ax" ? " selected" : "") + '>Annex A controls</option>' +
      auSections(std).map(function (g) { return '<option value="s:' + esc(g.name) + '"' + (auf.sec === "s:" + g.name ? " selected" : "") + '>' + esc(g.name) + '</option>'; }).join("") + '</select>' +
      '<select id="auR" aria-label="Filter by result">' + [["", "Any result"], ["none", "Not audited"], ["nc", "Nonconformities"], ["nof", "Needs a finding"], ["ofi", "Opportunities for improvement"], ["c", "Conforming"], ["na", "Not applicable"]].map(function (x) { return '<option value="' + x[0] + '"' + (auf.res === x[0] ? " selected" : "") + '>' + x[1] + '</option>'; }).join("") + '</select>' +
      '<button class="btn small" id="auNext">Next not audited</button></div>' +
      '<div id="auList" class="aulist"></div>';
    el.innerHTML = h; setWidths(el);
    $("#auMeta", el).addEventListener("click", function () { openAuditMeta(std); });
    $("#auRep", el).addEventListener("click", function () { go("auditreport"); });
    $("#auCsv", el).addEventListener("click", function () { exportAuditCsv(std); });
    bindStdSwitch(el, function (s) { S.auStd = s; auf.sec = ""; save(); renderAudit(); });
    $("#auStats", el).addEventListener("click", function (e) { if (e.target.closest("[data-aunof]")) { auf.res = "nof"; auf.sec = ""; auf.q = ""; renderAudit(); } });
    $all("[data-ausec]", el).forEach(function (b) { b.addEventListener("click", function () { auf.sec = auf.sec === b.dataset.ausec ? "" : b.dataset.ausec; renderAudit(); var x = $('[data-ausec="' + b.dataset.ausec.replace(/"/g, "") + '"]'); if (x) x.focus(); }); });
    ["auQ", "auS", "auR"].forEach(function (id) {
      $("#" + id, el).addEventListener(id === "auQ" ? "input" : "change", function () { auf.q = $("#auQ", el).value; auf.sec = $("#auS", el).value; auf.res = $("#auR", el).value; fillAudit(); });
    });
    $("#auNext", el).addEventListener("click", function () {
      var n = A.data.checks.filter(function (c) { return !auAns(std, c.id).r && auMatch(std, c); })[0];
      if (!n && (auf.sec || auf.res || auf.q)) { n = A.data.checks.filter(function (c) { return !auAns(std, c.id).r; })[0]; if (n) { auf.sec = ""; auf.res = ""; auf.q = ""; renderAudit(); } }
      if (n) auFocus(n.id); else toast("Every check has a result");
    });
    bindAuditList($("#auList", el), std);
    fillAudit();
  }
  function auStatsHtml(std) {
    var st = auStats(std);
    return '<div class="grid g4">' +
      stat(st.audited + " / " + st.total, "Checks audited") +
      stat(st.rate == null ? "-" : st.rate + "%", "Audited checks that conform (indicative; N/A left out)") +
      stat(st.major + " / " + st.minor, "Major / minor nonconformities") +
      stat(st.fOpen + " / " + st.fLate, "Open / overdue findings") + '</div>' +
      (st.noF ? '<p class="fwnote small au-warn" role="status"><strong>' + st.noF + ' check' + (st.noF === 1 ? " has" : "s have") + ' a nonconformity or opportunity for improvement without a finding.</strong> Raise a finding so that it gets an owner, a corrective action and a due date. <button class="linkish" data-aunof="1">Show them</button></p>' : "");
  }
  function auMatch(std, c) {
    var a = auAns(std, c.id);
    if (auf.sec === "cl" && auIsAnnex(c)) return false;
    if (auf.sec === "ax" && !auIsAnnex(c)) return false;
    if (auf.sec.indexOf("s:") === 0 && auSection(std, c) !== auf.sec.slice(2)) return false;
    if (auf.res === "none" && a.r) return false;
    if (auf.res === "nc" && a.r !== "minor" && a.r !== "major") return false;
    if (auf.res === "nof" && !auNoFinding(std, c)) return false;
    if ((auf.res === "ofi" || auf.res === "c" || auf.res === "na") && a.r !== auf.res) return false;
    var q = auf.q.trim().toLowerCase();
    if (q && (c.ref + " " + auTitle(std, c) + " " + c.q + " " + c.look + " " + a.ev).toLowerCase().indexOf(q) < 0) return false;
    return true;
  }
  function auActHtml(std, c) {
    var a = auAns(std, c.id), fl = auFindings(std, c.id), need = auNoFinding(std, c);
    return (fl.length ? '<span class="small">Findings: ' + fl.map(function (f) { return '<button class="linkish" data-fnd="' + esc(f.id) + '">' + esc(f.ref) + '</button> <span class="pill ' + (auOpen(f) ? "s-prog" : "s-impl") + '">' + esc(f.status) + '</span>'; }).join(" ") + '</span> ' : "") +
      '<button class="btn small ' + (need ? "" : "ghost") + '" data-aufnew="' + esc(c.id) + '">' + (need ? "Raise finding" : "Add finding") + '</button>' +
      (a.r === "na" && !auSoaNa(std, c) ? ' <span class="small muted">Not applicable: record why in the notes' + (auIsAnnex(c) ? " and check the exclusion in the SoA" : ". Clauses 4 to 10 always apply for certification") + '.</span>' : "");
  }
  function auResBtns(std, c) {
    var r = auAns(std, c.id).r;
    return '<div class="aures" role="group" aria-label="Result for ' + esc(c.ref) + '">' + ["c", "ofi", "minor", "major", "na"].map(function (v) {
      return '<button type="button" class="aurb ' + (r === v ? AU_RCLS[v] + " on" : "") + '" data-aur="' + v + '" data-auid="' + esc(c.id) + '" aria-pressed="' + (r === v) + '" title="' + esc(AU_RTXT[v]) + '">' + AU_RSHORT[v] + '</button>';
    }).join("") + '</div>';
  }
  function fillAudit() {
    var box = $("#auList"); if (!box) return;
    var std = auCur(), h = "", last = "";
    AUDS[std].data.checks.forEach(function (c) {
      if (!auMatch(std, c)) return;
      var s = auSection(std, c), a = auAns(std, c.id), soaNa = auSoaNa(std, c), self = auSelf(std, c);
      if (s !== last) { h += '<h2 class="auhd">' + esc(s) + '</h2>'; last = s; }
      var sid = "aue-" + c.id.replace(/[^a-zA-Z0-9-]/g, "_");
      h += '<div class="auq ' + AU_RCLS[a.r] + '-b" data-auq="' + esc(c.id) + '">' +
        '<div class="auh"><span class="auref">' + esc(c.ref) + '</span> <strong>' + esc(auTitle(std, c)) + '</strong>' +
        (AUDS[std].data.parents[c.ref] ? ' <span class="small muted">(' + esc(AUDS[std].data.parents[c.ref]) + ')</span>' : "") +
        (c.item && auItem(std, c.item) ? ' ' + itemChip(c.item) : "") +
        (self && auIsAnnex(c) ? ' <span class="small muted">Self-assessed: ' + esc(self) + '</span>' : "") +
        (soaNa ? ' <span class="pill s-na">Excluded in your SoA</span>' : "") + '</div>' +
        '<p class="auqq">' + esc(c.q) + '</p>' +
        (soaNa ? '<p class="small au-warn">Marked not applicable under Controls. Audit the reason for the exclusion: is it justified and approved, and does nothing in scope need this control?</p>' : "") +
        '<details class="aulook"><summary>What to check</summary><p class="small">' + esc(c.look) + '</p></details>' +
        '<div class="aurow">' + auResBtns(std, c) + '<div class="auact" data-auact="' + esc(c.id) + '">' + auActHtml(std, c) + '</div></div>' +
        '<label for="' + sid + '" class="small">Evidence seen and notes</label><textarea id="' + sid + '" class="auev" data-auid="' + esc(c.id) + '" maxlength="4000" rows="2" placeholder="Documents and records sampled, people interviewed, what you observed">' + esc(a.ev) + '</textarea>' +
        '</div>';
    });
    box.innerHTML = h || '<p class="muted">No checks match the filters.</p>';
  }
  function auSet(std, id, k, v) {
    var A = auA(std), a = A.ans[id] || { r: "", ev: "" };
    a[k] = v;
    if (!a.r && !a.ev) delete A.ans[id]; else A.ans[id] = a;
  }
  function bindAuditList(box, std) {
    var timers = {};
    var ok = function (id) { return !!id && !!AUQ[id] && AUSTD[id] === std; };
    box.addEventListener("change", function (e) {
      var t = e.target, id = t.dataset.auid; if (!ok(id) || !t.classList.contains("auev")) return;
      clearTimeout(timers[id]); auSet(std, id, "ev", t.value.slice(0, 4000)); save();
    });
    box.addEventListener("input", function (e) {
      var t = e.target, id = t.dataset.auid; if (!ok(id) || !t.classList.contains("auev")) return;
      clearTimeout(timers[id]);
      var st0 = S;
      timers[id] = setTimeout(function () { if (st0 !== S || !document.contains(t)) return; auSet(std, id, "ev", t.value.slice(0, 4000)); save(); }, 600);
    });
    box.addEventListener("click", function (e) {
      if (e.target.closest(".chip")) return;
      var rb = e.target.closest("[data-aur]");
      if (rb && ok(rb.dataset.auid)) {
        var id = rb.dataset.auid, cur = auAns(std, id).r, v = AU_RES.indexOf(rb.dataset.aur) >= 0 ? rb.dataset.aur : "";
        if (v === cur) v = "";            // a second tap clears the result
        auSet(std, id, "r", v); save();
        var card = rb.closest(".auq"); if (card) { card.className = "auq " + AU_RCLS[v] + "-b"; var g = card.querySelector(".aures"); if (g) { var w = document.createElement("div"); w.innerHTML = auResBtns(std, AUQ[id]); g.replaceWith(w.firstChild); var nb = card.querySelector('[data-aur="' + rb.dataset.aur + '"]'); if (nb) nb.focus(); } }
        var act = box.querySelector('[data-auact="' + id + '"]'); if (act) act.innerHTML = auActHtml(std, AUQ[id]);
        var sb = $("#auStats"); if (sb) sb.innerHTML = auStatsHtml(std);
        auNavUpdate(std);
        toast(AUQ[id].ref + ": " + AU_RTXT[v] + ((v === "minor" || v === "major") && !auFindings(std, id).length ? ". Raise a finding for it." : ""));
        return;
      }
      var nb2 = e.target.closest("[data-aufnew]");
      if (nb2 && ok(nb2.dataset.aufnew)) { var c = AUQ[nb2.dataset.aufnew], r = auAns(std, c.id).r; openFinding(std, null, { chk: c.id, type: r === "major" || r === "ofi" ? r : "minor", evid: auAns(std, c.id).ev }); return; }
      var fb = e.target.closest("[data-fnd]"); if (fb) openFinding(std, fb.dataset.fnd);
    });
  }
  function auNavUpdate(std) {
    auSections(std).forEach(function (g) {
      var b = document.querySelector('[data-ausec="s:' + g.name.replace(/"/g, "") + '"]'); if (!b) return;
      var s2 = auStats(std, g.list), c = b.querySelector(".qnavc");
      b.className = "qnavb " + (s2.audited === s2.total ? "qn-done" : s2.audited ? "qn-some" : "qn-none");
      if (c) c.textContent = s2.audited + "/" + s2.total + (s2.minor + s2.major ? " · " + (s2.minor + s2.major) + " NC" : "");
    });
  }

  /* Findings register (all standards or one) */
  function renderAuditFind() {
    var el = $("#view-auditfind"), l = auStdList();
    if (auf.fstd && l.indexOf(auf.fstd) < 0) auf.fstd = "";
    var stds = auf.fstd ? [auf.fstd] : l, all = [];
    stds.forEach(function (s) { auA(s).findings.forEach(function (f) { all.push({ s: s, f: f }); }); });
    var cnt = function (fn) { return all.filter(function (x) { return fn(x.f); }).length; };
    var h = '<div class="view-head"><div><h1>Findings and corrective actions</h1><p>Every finding from your internal audits: what was found, the evidence, the root cause, the corrective action, who owns it and by when. A nonconformity is closed only after the corrective action has been checked and found effective (clause 10.2).</p></div>' +
      '<div class="toolbar"><button class="btn" id="auFNew">New finding</button><button class="btn ghost" id="auFCsv">Findings (CSV)</button></div></div>' +
      auStdSwitch(auf.fstd, true) +
      '<div class="fwtabs" role="group" aria-label="Show findings">' + [["open", "Open", cnt(auOpen)], ["late", "Overdue", cnt(auLate)], ["closed", "Closed", cnt(function (f) { return !auOpen(f); })], ["all", "All", all.length]].map(function (x) {
        return '<button data-aufs="' + x[0] + '" aria-pressed="' + (auf.fshow === x[0]) + '">' + x[1] + ' (' + x[2] + ')</button>'; }).join("") + '</div>' +
      '<div class="tablewrap"><table><thead><tr><th>ID</th><th>Type</th><th>Clause / control</th><th>Finding</th><th class="hide-sm">Owner</th><th>Due</th><th>Status</th></tr></thead><tbody id="auFBody"></tbody></table></div>' +
      '<p class="small muted">' + esc(AU_DEF) + ' Findings tracked in Actions also show under Due.</p>';
    el.innerHTML = h;
    bindStdSwitch(el, function (s) { auf.fstd = s; if (s) S.auStd = s; renderAuditFind(); });
    $all("[data-aufs]", el).forEach(function (b) { b.addEventListener("click", function () { auf.fshow = b.dataset.aufs; renderAuditFind(); }); });
    $("#auFNew", el).addEventListener("click", function () { openFinding(auf.fstd || auCur(), null, {}); });
    $("#auFCsv", el).addEventListener("click", function () { exportFindingsCsv(stds); });
    var list = all.filter(function (x) { var f = x.f; return auf.fshow === "open" ? auOpen(f) : auf.fshow === "late" ? auLate(f) : auf.fshow === "closed" ? !auOpen(f) : true; })
      .sort(function (a, b) { return a.s !== b.s ? (a.s < b.s ? -1 : 1) : (a.f.ref < b.f.ref ? -1 : 1); });
    var body = $("#auFBody", el);
    body.innerHTML = list.length ? list.map(function (x) {
      var f = x.f, c = f.chk && AUQ[f.chk] ? AUQ[f.chk] : null;
      return '<tr class="click" tabindex="0" data-fnd="' + esc(f.id) + '" data-fstd="' + x.s + '"><td class="id">' + (l.length > 1 ? '<span class="small muted">' + AUDS[x.s].short + '</span><br>' : "") + esc(f.ref) + '</td><td>' + auTypePill(f.type) + '</td>' +
        '<td>' + (c ? '<span class="auref">' + esc(c.ref) + '</span> ' : "") + f.items.filter(function (i) { return !(c && c.item === i); }).map(itemChip).join(" ") + '</td><td>' + esc(f.stmt.length > 160 ? f.stmt.slice(0, 157) + "..." : f.stmt) + '</td><td class="hide-sm">' + esc(f.owner) + '</td>' +
        '<td>' + (auOpen(f) ? duePill(f.due) : esc(f.closed || "")) + '</td><td><span class="pill ' + (auOpen(f) ? (auLate(f) ? "s-none" : "s-prog") : "s-impl") + '">' + esc(f.status) + '</span></td></tr>';
    }).join("") : '<tr><td colspan="7" class="empty">No findings here. Raise them from the checklist, or add one with New finding.</td></tr>';
    body.addEventListener("click", function (e) { if (e.target.closest(".chip")) return; var tr = e.target.closest("[data-fnd]"); if (tr) openFinding(tr.dataset.fstd, tr.dataset.fnd); });
  }
  /* Items typed by reference, only from the audited standard. */
  function auResolve(std, t) {
    t = String(t || "").trim(); if (!t) return null;
    if (std === "iso27001") { var r = resolveId(t.replace(/^cl(ause)?\.?\s*/i, "")); return r && ISO[r] ? r : null; }
    t = t.toLowerCase().replace(/^cl(ause)?\.?\s*/, "");
    var hit = null;
    D.requirements.iso42001.forEach(function (it) {
      if (hit) return;
      var ref = String(it.ref || "").toLowerCase().replace(/^cl\.\s*/, "");
      if (it.id.toLowerCase() === t || ref === t) hit = it.id;
    });
    if (!hit) { var top = t.split(".")[0]; if (/^(4|5|7|8|9|10)$/.test(top) && REQ["42-" + top]) hit = "42-" + top; }
    return hit;
  }
  function auItemList(std) { return std === "iso27001" ? D.iso27001 : D.requirements.iso42001; }
  function openFinding(std, id, preset) {
    if (AU_STDS.indexOf(std) < 0) return;
    preset = preset || {};
    var A = auA(std), f = id ? A.findings.filter(function (x) { return x.id === id; })[0] : null;
    if (id && !f) return;
    var isNew = !f, CH = AUDS[std].data.checks;
    if (isNew) {
      var c0 = preset.chk && AUQ[preset.chk] && AUSTD[preset.chk] === std ? AUQ[preset.chk] : null, ty = AU_FTYPE.indexOf(preset.type) >= 0 ? preset.type : "minor";
      f = { id: uid(), ref: "", type: ty, chk: c0 ? c0.id : "", items: c0 && c0.item ? [c0.item] : [], stmt: "", evid: String(preset.evid || "").slice(0, 4000), corr: "", cause: "", action: "", owner: "", due: inDays(ty === "major" ? 30 : ty === "minor" ? 90 : 180), status: "Open", verBy: "", verDate: "", eff: "", verNote: "", raised: today(), closed: "", act: "" };
    }
    var c = f.chk && AUQ[f.chk] ? AUQ[f.chk] : null;
    var prim = f.items[0] || "", others = f.items.slice(1).map(function (x) { return auItemRef(std, x); }).join(", ");
    var act = f.act ? S.actions.filter(function (a) { return a.id === f.act; })[0] : null;
    var h = '<p class="small muted">' + AUDS[std].name + ' internal audit</p>' + (c ? '<p class="desc small"><strong>' + esc(auFullRef(std, c)) + ' ' + esc(auTitle(std, c)) + '</strong><br>' + esc(c.q) + '</p>' : "") +
      '<div class="row2"><div class="field"><label for="fT">Type</label><select id="fT">' + AU_FTYPE.map(function (v) { return '<option value="' + v + '"' + (f.type === v ? " selected" : "") + '>' + AU_FTTXT[v] + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="fS">Status</label><select id="fS">' + AU_FST.map(function (v) { return '<option' + (f.status === v ? " selected" : "") + '>' + esc(v) + '</option>'; }).join("") + '</select></div></div>' +
      '<details class="small"><summary>Major, minor or improvement?</summary><p>' + esc(AU_DEF) + '</p></details>' +
      '<div class="field"><label for="fC">Audit check</label><select id="fC"><option value="">None (general finding)</option>' + CH.map(function (x) { return '<option value="' + esc(x.id) + '"' + (f.chk === x.id ? " selected" : "") + '>' + esc(x.ref + " " + auTitle(std, x) + (CH.filter(function (y) { return y.ref === x.ref; }).length > 1 ? " (" + x.id.split("-").pop() + ")" : "")) + '</option>'; }).join("") + '</select></div>' +
      '<div class="row2"><div class="field"><label for="fI">' + AUDS[std].short + ' item it concerns</label><select id="fI"><option value="">None</option>' + auItemList(std).map(function (it) { return '<option value="' + esc(it.id) + '"' + (prim === it.id ? " selected" : "") + '>' + esc(auItemRef(std, it.id) + " " + it.name) + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="fI2">Other ' + AUDS[std].short + ' items <span class="small muted">(numbers, comma-separated)</span></label><input type="text" id="fI2" value="' + esc(others) + '" placeholder="' + (std === "iso27001" ? "e.g. A.8.8, 6.1.3" : "e.g. A.6.2.4, 6.1.3") + '"></div></div>' +
      '<div class="field"><label for="fSt">Finding <span class="small muted">(which requirement, what you found, why it does not meet it)</span></label><textarea id="fSt" maxlength="4000" placeholder="Requirement: ... Found: ... Because: ...">' + esc(f.stmt) + '</textarea></div>' +
      '<div class="field"><label for="fE">Objective evidence</label><textarea id="fE" maxlength="4000" placeholder="Records sampled, interviews, observations, with dates and references">' + esc(f.evid) + '</textarea></div>' +
      '<p class="maphead">Correction and corrective action</p>' +
      '<div class="field"><label for="fCo">Correction <span class="small muted">(immediate fix of this case)</span></label><textarea id="fCo" maxlength="2000">' + esc(f.corr) + '</textarea></div>' +
      '<div class="field"><label for="fRc">Root cause</label><textarea id="fRc" maxlength="2000" placeholder="Why did it happen? For example: ask why five times">' + esc(f.cause) + '</textarea></div>' +
      '<div class="field"><label for="fA">Corrective action <span class="small muted">(removes the cause so it does not happen again)</span></label><textarea id="fA" maxlength="2000">' + esc(f.action) + '</textarea></div>' +
      '<div class="row2"><div class="field"><label for="fO">Owner</label><input type="text" id="fO" list="ownList" maxlength="120" value="' + esc(f.owner) + '"></div>' +
      '<div class="field"><label for="fD">Due</label><input type="date" id="fD" value="' + esc(f.due) + '"></div></div>' + ownDatalist() +
      '<p class="maphead">Verification of effectiveness</p>' +
      '<div class="row2"><div class="field"><label for="fVb">Verified by</label><input type="text" id="fVb" maxlength="120" value="' + esc(f.verBy) + '"></div>' +
      '<div class="field"><label for="fVd">Verified on</label><input type="date" id="fVd" value="' + esc(f.verDate) + '"></div></div>' +
      '<div class="field"><label for="fEf">Result of the check</label><select id="fEf"><option value=""' + (f.eff ? "" : " selected") + '>Not checked yet</option><option value="yes"' + (f.eff === "yes" ? " selected" : "") + '>Effective: the cause is removed</option><option value="no"' + (f.eff === "no" ? " selected" : "") + '>Not effective: further action needed</option></select></div>' +
      '<div class="field"><label for="fVn">Verification notes</label><textarea id="fVn" maxlength="2000">' + esc(f.verNote) + '</textarea></div>' +
      (act ? '<p class="small">Tracked in Actions: <button class="linkish" data-act="' + esc(act.id) + '">' + esc(act.title) + '</button> (' + esc(act.status) + ')</p>'
        : '<label class="check small"><input type="checkbox" id="fTrack"' + (isNew && f.type !== "ofi" ? " checked" : "") + '> Track the corrective action in Actions, so that it shows under Due</label>') +
      '<p class="small muted">Raised ' + esc(f.raised || today()) + (f.closed ? " · closed " + esc(f.closed) : "") + '. Due dates default to 30 days for a major and 90 days for a minor nonconformity; change them to your audit procedure.</p>' +
      '<div class="toolbar"><button class="btn" id="fSave">Save</button>' + (isNew ? "" : '<button class="btn danger" id="fDel">Delete</button>') + '</div>';
    openPanel(isNew ? "New audit finding" : AUDS[std].short + " finding " + f.ref, h, function (body) {
      $("#fC", body).addEventListener("change", function () { var cc = AUQ[this.value], pi = $("#fI", body); if (cc && cc.item && !pi.value) pi.value = cc.item; });
      $("#fT", body).addEventListener("change", function () { var tr0 = $("#fTrack", body); if (tr0 && isNew) tr0.checked = this.value !== "ofi"; });
      $("#fSave", body).addEventListener("click", function () {
        var g = function (s) { return $(s, body).value.trim(); };
        var n = { type: $("#fT", body).value, status: $("#fS", body).value, chk: $("#fC", body).value, stmt: g("#fSt").slice(0, 4000), evid: g("#fE").slice(0, 4000), corr: g("#fCo").slice(0, 2000), cause: g("#fRc").slice(0, 2000), action: g("#fA").slice(0, 2000),
          owner: g("#fO").slice(0, 120), due: $("#fD", body).value, verBy: g("#fVb").slice(0, 120), verDate: $("#fVd", body).value, eff: $("#fEf", body).value, verNote: g("#fVn").slice(0, 2000) };
        if (AU_FTYPE.indexOf(n.type) < 0 || AU_FST.indexOf(n.status) < 0) return;
        if (n.chk && !(AUQ[n.chk] && AUSTD[n.chk] === std)) n.chk = "";
        if (["yes", "no"].indexOf(n.eff) < 0) n.eff = "";
        if (!AU_DATE.test(n.due)) n.due = ""; if (!AU_DATE.test(n.verDate)) n.verDate = "";
        if (!n.stmt) { toast("Write the finding"); $("#fSt", body).focus(); return; }
        var items = [], pi = $("#fI", body).value, bad = [];
        if (pi && auItem(std, pi)) items.push(pi);
        g("#fI2").split(/[,;]+/).forEach(function (t) { t = t.trim(); if (!t) return; var r = auResolve(std, t); if (r) { if (items.indexOf(r) < 0) items.push(r); } else bad.push(t); });
        if (bad.length) { toast("Not an " + AUDS[std].short + " item: " + bad.join(", ")); return; }
        if (n.status === "Closed" && n.type !== "ofi") {
          var miss = [];
          if (!n.cause) miss.push("root cause"); if (!n.action) miss.push("corrective action");
          if (!n.verBy) miss.push("verified by"); if (!n.verDate) miss.push("verification date"); if (n.eff !== "yes") miss.push("an effective verification result");
          if (miss.length) { toast("To close a nonconformity, add: " + miss.join(", ")); return; }
        }
        if (n.verDate && n.verDate > today()) { toast("The verification date is in the future"); return; }
        if (n.verDate && f.raised && n.verDate < f.raised) { toast("The verification date is before the finding was raised (" + f.raised + ")"); return; }
        if (isNew && (A.seq >= 9999 || A.findings.length >= 1000)) { toast("Too many findings in this audit: start a new audit"); return; }
        var wasOpen = auOpen(f);
        Object.keys(n).forEach(function (k) { f[k] = n[k]; });
        f.items = items.slice(0, 20);
        if (f.status === "Closed") { if (wasOpen || !f.closed) f.closed = today(); } else f.closed = "";
        if (isNew) { A.seq++; f.ref = "F-" + ("00" + A.seq).slice(-3); f.raised = today(); A.findings.push(f); }
        var tr = $("#fTrack", body);
        if (tr && tr.checked && !f.act) {
          var a = { id: uid(), title: ("Corrective action " + AUDS[std].short + " " + f.ref + ": " + (f.action || f.stmt)).slice(0, 200), link: f.items[0] || "", owner: f.owner, due: f.due || inDays(90), status: "Open", notes: "From " + AUDS[std].short + " internal audit finding " + f.ref + ". Close the finding under Internal audit after checking that the action worked.", created: today() };
          S.actions.push(a); f.act = a.id;
        }
        var la = f.act ? S.actions.filter(function (x) { return x.id === f.act; })[0] : null;
        if (la) {
          if (la.status !== "Done") { la.owner = f.owner || la.owner; if (f.due) la.due = f.due; }
          if (f.status === "Closed" && la.status !== "Done") { la.status = "Done"; la.closed = today(); }
        } else f.act = "";
        save(); closePanel(); render(current); toast("Finding " + f.ref + " saved");
      });
      var del = $("#fDel", body);
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete finding " + f.ref + "?" + (f.act ? " The linked action stays in Actions." : ""))) return;
        A.findings = A.findings.filter(function (x) { return x.id !== f.id; }); save(); closePanel(); render(current); toast("Finding deleted");
      });
    });
  }
  function openAuditMeta(std) {
    if (AU_STDS.indexOf(std) < 0) std = auCur();
    var A = auA(std), m = A.meta;
    var t = function (id, lab, k, ph, max) { return '<div class="field"><label for="' + id + '">' + lab + '</label><input type="text" id="' + id + '" maxlength="' + max + '" value="' + esc(m[k]) + '" placeholder="' + esc(ph || "") + '"></div>'; };
    var ta = function (id, lab, k, ph, max) { return '<div class="field"><label for="' + id + '">' + lab + '</label><textarea id="' + id + '" maxlength="' + max + '" placeholder="' + esc(ph || "") + '">' + esc(m[k]) + '</textarea></div>'; };
    var h = '<p class="small muted">' + AUDS[std].name + ' internal audit. The audit plan: what is audited, against what, by whom and when.</p>' +
      t("amT", "Audit", "title", "e.g. " + AUDS[std].sys + " internal audit 2027", 200) +
      ta("amO", "Objectives", "objectives", "e.g. confirm the " + AUDS[std].sys + " meets " + AUDS[std].short + " and our own requirements before the certification audit", 2000) +
      ta("amS", "Scope", "scope", "Processes, sites, systems and Annex A controls covered by this audit", 2000) +
      ta("amC", "Criteria", "criteria", AUDS[std].criteria, 2000) +
      ta("amM", "Method and sampling", "method", "e.g. interviews, document review, observation; samples of 3 to 5 records per control, chosen at random from the last 12 months", 2000) +
      '<div class="row2"><div class="field"><label for="amF">From</label><input type="date" id="amF" value="' + esc(m.from) + '"></div><div class="field"><label for="amTo">To</label><input type="date" id="amTo" value="' + esc(m.to) + '"></div></div>' +
      '<div class="row2">' + t("amL", "Lead auditor", "lead", "", 120) + t("amTe", "Audit team", "team", "", 400) + '</div>' +
      t("amA", "Auditees (roles)", "auditees", "e.g. CISO, IT operations lead, HR", 400) +
      '<label class="check"><input type="checkbox" id="amI"' + (m.indep ? " checked" : "") + '> The auditors are independent: no one audits their own work</label>' +
      t("amCl", "Report classification", "cls", "e.g. Internal, Confidential", 40) +
      ta("amSu", "Audit conclusion <span class=\"small muted\">(for the report; leave empty to generate a summary)</span>", "summary", "", 4000) +
      '<div class="toolbar"><button class="btn" id="amSave">Save</button><button class="btn danger" id="amClear">Start a new audit</button></div>' +
      '<p class="small muted">Start a new audit clears the results and notes of this ' + AUDS[std].short + ' audit and its closed findings. Open findings stay, so you can follow them up in the next audit. Download a backup or print the report first.</p>';
    openPanel("Audit details: " + AUDS[std].short, h, function (body) {
      $("#amSave", body).addEventListener("click", function () {
        var g = function (s, n) { return $(s, body).value.trim().slice(0, n); };
        var f = $("#amF", body).value, to = $("#amTo", body).value;
        if (f && to && to < f) { toast("The end date is before the start date"); return; }
        A.meta = { title: g("#amT", 200), objectives: g("#amO", 2000), scope: g("#amS", 2000), criteria: g("#amC", 2000), method: g("#amM", 2000), from: AU_DATE.test(f) ? f : "", to: AU_DATE.test(to) ? to : "", lead: g("#amL", 120), team: g("#amTe", 400), auditees: g("#amA", 400), indep: $("#amI", body).checked, cls: g("#amCl", 40), summary: g("#amSu", 4000) };
        save(); closePanel(); render(current); toast("Audit details saved");
      });
      $("#amClear", body).addEventListener("click", function () {
        if (!auHas()) { toast("Nothing to clear"); return; }
        var keep = A.findings.filter(auOpen);
        if (!confirm("Start a new " + AUDS[std].short + " audit? Results, notes and " + (A.findings.length - keep.length) + " closed finding(s) are cleared; " + keep.length + " open finding(s) stay for follow-up. This cannot be undone.")) return;
        S.audits[std] = normAudit({ meta: { criteria: m.criteria, method: m.method, cls: m.cls, indep: false }, findings: keep, seq: A.seq }, std);
        save(); closePanel(); render(current); toast("New audit started");
      });
    });
  }
  function auConclusion(std, st) {
    var A = AUDS[std], m = auA(std).meta;
    if (m.summary) return esc(m.summary);
    if (!st.audited) return "No checks have been audited yet.";
    var p = [st.audited + " of " + st.total + " checks were audited" + (st.na ? " (" + st.na + " not applicable)" : "") + "."];
    p.push(st.major ? st.major + " major nonconformit" + (st.major === 1 ? "y was" : "ies were") + " found; the " + A.sys + " does not yet meet the requirements in " + (st.major === 1 ? "that area" : "those areas") + "." : "No major nonconformity was found.");
    if (st.minor || st.ofi) p.push(st.minor + " minor nonconformit" + (st.minor === 1 ? "y" : "ies") + " and " + st.ofi + " opportunit" + (st.ofi === 1 ? "y" : "ies") + " for improvement were recorded.");
    if (st.audited < st.total) p.push((st.total - st.audited) + " checks were not audited in this audit and should be covered within the audit programme.");
    var prev = auA(std).findings.filter(function (f) { return auOpen(f) && m.from && f.raised && f.raised < m.from; }).length;
    if (prev) p.push(prev + " finding" + (prev === 1 ? " from an earlier audit is" : "s from earlier audits are") + " still open.");
    p.push("This summary was generated from the recorded results; review it before sharing.");
    return esc(p.join(" "));
  }
  function renderAuditReport() {
    var el = $("#view-auditreport"), std = auCur(), A = AUDS[std], m = auA(std).meta, st = auStats(std), F = auA(std).findings.slice().sort(function (a, b) { return a.ref < b.ref ? -1 : 1; });
    if (!auStdList().length) { el.innerHTML = '<p class="muted">Switch on ISO 27001 or ISO 42001 to run an internal audit.</p>'; return; }
    var row = function (k, v) { return v ? '<tr><th scope="row">' + k + '</th><td>' + v + '</td></tr>' : ""; };
    var h = '<div class="noprint">' + auStdSwitch(std) + '</div><div class="toolbar noprint"><button class="btn" id="arPrint">Print or save as PDF</button><button class="btn ghost" data-goto="audit">Back to the checklist</button><label class="check small"><input type="checkbox" id="arAll"' + (auf.repAll ? " checked" : "") + '> Include checks not audited</label></div>' +
      '<article class="report aurep"><header><p class="small muted">' + A.name + ' internal audit report · ' + esc(today()) + (m.cls ? ' · <strong>' + esc(m.cls) + '</strong>' : "") + '</p><h1>' + esc(S.org || projName() || "Organisation") + '</h1>' + (m.title ? '<p>' + esc(m.title) + '</p>' : "") + '</header>' +
      '<h2>Audit details</h2><table class="aumeta"><tbody>' +
      row("Objectives", esc(m.objectives)) + row("Scope", esc(m.scope || S.scope || "")) + row("Criteria", esc(m.criteria || A.criteria)) + row("Method", esc(m.method)) +
      row("Dates", esc((m.from || "") + (m.to && m.to !== m.from ? " to " + m.to : ""))) + row("Lead auditor", esc(m.lead)) + row("Audit team", esc(m.team)) + row("Auditees", esc(m.auditees)) +
      row("Independence", m.indep ? "Confirmed: no auditor audited their own work" : "Not confirmed") + '</tbody></table>' +
      '<h2>Summary</h2><div class="kpis"><div><b>' + st.audited + '/' + st.total + '</b><span>checks audited</span></div><div><b>' + (st.rate == null ? "-" : st.rate + "%") + '</b><span>conform (indicative)</span></div><div><b>' + st.major + '</b><span>major NC</span></div><div><b>' + st.minor + '</b><span>minor NC</span></div><div><b>' + st.ofi + '</b><span>OFI</span></div></div>' +
      '<p>' + auConclusion(std, st) + '</p>' +
      '<h2>Results by clause and control group</h2><table class="long"><thead><tr><th>Area</th><th>Audited</th><th>Conforming</th><th>OFI</th><th>Minor NC</th><th>Major NC</th><th>N/A</th></tr></thead><tbody>' +
      auSections(std).map(function (g) { var s2 = auStats(std, g.list); return '<tr><td>' + esc(g.name) + '</td><td>' + s2.audited + '/' + s2.total + '</td><td>' + s2.c + '</td><td>' + s2.ofi + '</td><td>' + s2.minor + '</td><td>' + s2.major + '</td><td>' + s2.na + '</td></tr>'; }).join("") + '</tbody></table>' +
      '<h2>Findings (' + F.length + ')</h2>' + (F.length ? '<table class="long detail"><thead><tr><th>ID</th><th>Type and reference</th><th>Finding and evidence</th><th>Correction, root cause and corrective action</th><th>Owner, due, status</th></tr></thead><tbody>' + F.map(function (f) {
        var c = f.chk && AUQ[f.chk] ? AUQ[f.chk] : null;
        return '<tr><td>' + esc(f.ref) + '</td><td>' + AU_FTTXT[f.type] + (c ? '<br><span class="small">' + esc(c.ref + " " + auTitle(std, c)) + '</span>' : "") + (f.items.length ? '<br><span class="small muted">' + esc(f.items.map(function (x) { return auItemRef(std, x); }).join(", ")) + '</span>' : "") + (m.from && f.raised && f.raised < m.from ? '<br><span class="small muted">From an earlier audit (' + esc(f.raised) + ')</span>' : "") + '</td>' +
          '<td>' + esc(f.stmt) + (f.evid ? '<br><span class="small muted">Evidence: ' + esc(f.evid) + '</span>' : "") + '</td>' +
          '<td>' + [["Correction", f.corr], ["Root cause", f.cause], ["Corrective action", f.action]].filter(function (x) { return x[1]; }).map(function (x) { return '<span class="small"><strong>' + x[0] + ':</strong> ' + esc(x[1]) + '</span>'; }).join("<br>") + '</td>' +
          '<td>' + esc(f.owner || "-") + '<br>' + esc(f.due || "") + '<br>' + esc(f.status) + (f.status === "Closed" && f.verDate ? '<br><span class="small">Verified ' + esc(f.verDate) + (f.verBy ? " by " + esc(f.verBy) : "") + '</span>' : "") + '</td></tr>';
      }).join("") + '</tbody></table>' : '<p>No findings recorded.</p>') +
      '<h2>Checklist results</h2><table class="long detail"><thead><tr><th>Ref.</th><th>Clause or control</th><th>Result</th><th>Evidence seen and notes</th></tr></thead><tbody>' +
      A.data.checks.filter(function (c) { return auf.repAll || auAns(std, c.id).r; }).map(function (c) { var a = auAns(std, c.id); return '<tr><td>' + esc(c.ref) + '</td><td>' + esc(auTitle(std, c)) + '</td><td>' + esc(AU_RSHORT[a.r]) + '</td><td>' + esc(a.ev) + '</td></tr>'; }).join("") + '</tbody></table>' +
      (auf.repAll || st.audited === st.total ? "" : '<p class="small muted">' + (st.total - st.audited) + ' checks not audited are left out of this list.</p>') +
      '<p class="small muted">Prepared with EU GRC Workbench. The audit questions are our own wording and indicative; the results are the auditors\' judgement, not a certification decision. ISO/IEC numbers and titles are used for identification only; no text of the standard is included. The report may contain confidential audit evidence: handle it according to its classification.</p></article>';
    el.innerHTML = h;
    bindStdSwitch(el, function (s) { S.auStd = s; save(); renderAuditReport(); });
    $("#arAll", el).addEventListener("change", function () { auf.repAll = this.checked; renderAuditReport(); });
    $("#arPrint", el).addEventListener("click", function () {
      document.body.classList.add("printing"); window.print(); setTimeout(function () { document.body.classList.remove("printing"); }, 500);
    });
  }
  function exportAuditCsv(std) {
    var rows = [["Standard", "Reference", "Clause or control", "Section", "Audit question (indicative)", "What to check", "Result", "Evidence seen and notes", "Self-assessed status", "Findings"]];
    AUDS[std].data.checks.forEach(function (c) {
      var a = auAns(std, c.id);
      rows.push([AUDS[std].short, c.ref, auTitle(std, c), auSection(std, c), c.q, c.look, AU_RTXT[a.r], a.ev, auIsAnnex(c) ? auSelf(std, c) : "", auFindings(std, c.id).map(function (f) { return f.ref + " (" + f.status + ")"; }).join("; ")]);
    });
    download(std + "-internal-audit-checklist-" + stamp() + ".csv", csv(rows));
  }
  function exportFindingsCsv(stds) {
    var rows = [["Standard", "ID", "Type", "Check", "Items", "Finding", "Objective evidence", "Correction", "Root cause", "Corrective action", "Owner", "Due", "Status", "Raised", "Verified by", "Verified on", "Effective", "Verification notes", "Closed"]];
    stds.forEach(function (std) {
      auA(std).findings.slice().sort(function (a, b) { return a.ref < b.ref ? -1 : 1; }).forEach(function (f) {
        var c = AUQ[f.chk];
        rows.push([AUDS[std].short, f.ref, AU_FTTXT[f.type], c ? c.ref + " " + auTitle(std, c) : "", f.items.map(function (x) { return auItemRef(std, x); }).join("; "), f.stmt, f.evid, f.corr, f.cause, f.action, f.owner, f.due, f.status, f.raised, f.verBy, f.verDate, f.eff === "yes" ? "Yes" : f.eff === "no" ? "No" : "", f.verNote, f.closed]);
      });
    });
    download("internal-audit-findings-" + stamp() + ".csv", csv(rows));
  }
  function setAuditMode(onm) {
    S.mode = onm ? "audit" : ""; save();
    go(onm ? "audithome" : "dashboard");
  }

  /* ---------- Setup wizard ---------- */
  function openWizard() {
    var h = '<p>A few questions suggest the categories and frameworks that apply. You decide: adjust the ticks before applying, or later with Choose standards.</p>' +
      '<div class="field"><label for="wOrg">Organisation name</label><input type="text" id="wOrg" value="' + esc(S.org) + '"></div>' +
      '<div class="field"><label for="wType">What kind of organisation is it?</label><select id="wType">' +
      '<option value="credit">Credit institution (bank) in Cyprus</option><option value="payment">Payment or e-money institution</option>' +
      '<option value="fin">Other EU financial entity (investment firm, insurer, fund manager, crypto-asset provider...)</option>' +
      '<option value="ict">ICT, cloud, data centre, managed (security) service or other digital provider</option><option value="other" selected>Other organisation</option></select></div>' +
      '<div class="field"><label for="wNis">Is it in a NIS2 sector (energy, transport, health, water, digital infrastructure, ICT services, public administration, space, postal, waste, chemicals, food, manufacturing, digital providers, research) and medium-sized or larger?</label>' +
      '<select id="wNis"><option value="yes">Yes</option><option value="unsure" selected>Not sure</option><option value="no">No</option></select></div>' +
      '<div class="field"><label for="wPii">Does it process personal data of people in the EU?</label><select id="wPii"><option value="yes" selected>Yes</option><option value="no">No</option></select></div>' +
      '<div class="field"><label for="wAi">Does it develop, provide or use AI systems that need governance?</label><select id="wAi"><option value="no" selected>No</option><option value="yes">Yes</option></select></div>' +
      '<div class="field"><label for="wFocus">What should this project cover?</label><select id="wFocus"><option value="sec" selected>Information security &amp; resilience</option><option value="ai">AI governance</option><option value="both">Both</option></select></div>' +
      '<div id="wOut" class="fwnote"></div><div class="toolbar"><button class="btn" id="wApply">Apply</button><button class="btn ghost" id="wCancel">Cancel</button></div>';
    var rec = {}, reason = {};
    function decide(body) {
      var t = $("#wType", body).value, nis = $("#wNis", body).value, pii = $("#wPii", body).value === "yes", ai = $("#wAi", body).value === "yes";
      var fin = t === "credit" || t === "payment" || t === "fin";
      var fo = $("#wFocus", body).value, sec = fo !== "ai", aiOn = fo !== "sec";
      rec = { iso27001: sec, dora: sec && fin, rts: sec && fin, cbc: sec && t === "credit", nis2: sec && !fin && (t === "ict" || nis !== "no"), nis2ir: sec && t === "ict", gdpr: pii, soc2: false, csf: false, iso42001: aiOn, aiact: aiOn, nistrmf: false };
      reason = {
        iso27001: sec ? "the base for security and every regulation in this category." : "",
        dora: fin ? "You are an EU financial entity." : "Not a financial entity." + (t === "ict" ? " If you serve banks or insurers, DORA reaches you through their contracts (Art. 30)." : ""),
        rts: fin ? "Detailed ICT risk management rules under DORA." : "Only for DORA financial entities.",
        nis2: fin ? "For financial entities DORA applies instead (lex specialis)." : rec.nis2 ? (nis === "unsure" ? "Possibly in scope: check the sector and size thresholds." : "You are in a NIS2 sector.") : "Not in a NIS2 sector.",
        nis2ir: t === "ict" ? "Sets the detailed NIS2 measures for digital and ICT providers." : "Only for digital infrastructure and digital providers; useful as good practice.",
        cbc: t === "credit" ? "Applies to credit institutions in Cyprus." : "Applies to credit institutions only." + (t === "payment" ? " The CBC 2026 directives for payment and e-money institutions are not in the tool yet." : ""),
        gdpr: pii ? "You process personal data of people in the EU." : "No personal data processed.",
        aiact: aiOn ? "Applies when you provide, use, import or distribute AI systems in the EU; the AI systems register shows which articles." : "",
        nistrmf: "Voluntary US framework: tick it if clients ask for it or you want its practical checklist.",
        soc2: "Voluntary assurance report (AICPA): tick it if customers ask you for a SOC 2 report.",
        csf: "Voluntary NIST framework: tick it if your group, customers or board report in NIST CSF terms.",
        iso42001: aiOn ? "the base for governing AI systems." + (ai ? "" : " You said you have no AI systems: check this choice.") : (ai ? "You have AI systems: consider adding AI governance (choose Both)." : "No AI systems to govern.")
      };
      $("#wOut", body).innerHTML = '<strong>Standards for this project</strong><p class="small muted">Ticked as recommended. Change any of them before you apply.</p>' + pickerHtml(rec, rec, reason);
      bindPicker($("#wOut", body), function (cb, id) { flag(body, id, cb.checked); });
    }
    function flag(body, id, checked) {
      $all('[data-dev="' + id + '"]', body).forEach(function (d) {
        var want = !!rec[id];
        d.textContent = checked === want ? "" : checked ? "Not usually required for this kind of organisation: kept as you chose." : "Usually required: make sure you mean to leave it out.";
      });
    }
    openPanel("Setup wizard", h, function (body) {
      var focusTouched = false, sOn = on("iso27001"), aOn = on("iso42001");
      if (S.wizardDone || hasData()) {
        $("#wFocus", body).value = sOn && aOn ? "both" : aOn ? "ai" : "sec";
        if (aOn) $("#wAi", body).value = "yes";
      }
      $("#wFocus", body).addEventListener("change", function () { focusTouched = true; });
      $("#wAi", body).addEventListener("change", function () { if (!focusTouched && this.value === "yes") $("#wFocus", body).value = "both"; });
      $all(".field select", body).forEach(function (x) { x.addEventListener("change", function () { decide(body); }); });
      decide(body);
      $("#wApply", body).addEventListener("click", function () {
        var e = readPicker($("#wOut", body));
        D.frameworks.forEach(function (f) { if (typeof e[f.id] !== "boolean") e[f.id] = false; });
        S.enabled = e;
        S.cat = $("#wFocus", body).value === "ai" ? "ai" : (S.cat === "ai" && e.iso42001 ? "ai" : "sec");
        if (!catOn(S.cat)) S.cat = curCat();
        var n = $("#wOrg", body).value.trim();
        if (n) { S.org = n; var p = META.projects.filter(function (x) { return x.id === META.active; })[0]; if (p) { p.name = n; saveMeta(); renderProjects(); } }
        S.wizardDone = true; save(); closePanel(); render(current); toast("Frameworks set for this project");
      });
      $("#wCancel", body).addEventListener("click", closePanel);
    });
  }

  /* ---------- CSV import (statuses from an existing SoA or gap analysis) ---------- */
  /* A row is an ISO 42001 row when its number matches an ISO 42001 control whose name matches the row, and not the ISO 27001 control of that number. */
  function is42Row(raw, name, isoId) {
    var nm = String(name || "").toLowerCase().trim(); if (!nm) return false;
    var pre = function (a, b) { a = a.toLowerCase(); return a.indexOf(b.slice(0, 12)) === 0 || b.indexOf(a.slice(0, 12)) === 0; };
    if (pre(ISO[isoId].name, nm)) return false;
    var ref = String(raw).trim().replace(/^A(?!\.)/, "A.");
    return D.requirements.iso42001.some(function (it) { return (it.ref === ref || it.ref === raw) && pre(it.name, nm); });
  }
  function parseCsv(text) {
    text = text.replace(/^﻿/, "");
    var delim = (text.split("\n")[0].match(/;/g) || []).length > (text.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
    var rows = [], row = [], cur = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ""; }
      else if (ch === "\n") { row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = ""; }
      else cur += ch;
    }
    if (cur || row.length) { row.push(cur.replace(/\r$/, "")); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c.trim(); }); });
  }
  function statusFrom(t) {
    t = String(t || "").toLowerCase().trim();
    if (!t) return null;
    if (/not\s*applicable|^n\/?a$|exclud/.test(t)) return "na";
    if (/progress|partial|ongoing|planned|in work/.test(t)) return "prog";
    if (/not\s*(started|implemented|in place)|^no$|missing|gap|open/.test(t)) return "none";
    if (/implement|done|complete|^yes$|in place|compliant|effective/.test(t)) return "impl";
    return null;
  }
  function importCsv(text) {
    var rows = parseCsv(text); if (rows.length < 2) { toast("The file has no data rows"); return; }
    var head = rows[0].map(function (h) { return h.toLowerCase().trim(); });
    function col(re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; }
    var cId = col(/^(control|id|ref|reference|clause|annex|no\.?|number)/), cName = col(/name|title|description/), cSt = col(/status|implement/),
      cApp = col(/applicab|included/), cJ = col(/justif|reason/), cOwn = col(/owner|responsib/), cEv = col(/evidence/), cRev = col(/review/);
    if (cId < 0) cId = 0;
    var plan = [], unknown = [], from42 = [];
    rows.slice(1).forEach(function (r) {
      var raw = (r[cId] || "").trim(); if (!raw || /^notice:/i.test(raw)) return;
      var id = resolveId(raw);
      if (id && !/^A\./.test(id) && !ISO[raw] && cName >= 0) {       // "5.1" could be clause 5.1 or Annex A 5.1: decide by the name
        var nm = (r[cName] || "").toLowerCase().slice(0, 18), annex = ISO["A." + raw];
        if (annex && nm && annex.name.toLowerCase().indexOf(nm.slice(0, 12)) === 0) id = "A." + raw;
      } else if (id && !/^A\./.test(id) && ISO["A." + raw] && cName < 0) id = "A." + raw;
      if (!id || !ISO[id]) { unknown.push(raw); return; }
      if (cName >= 0 && is42Row(raw, r[cName], id)) { from42.push(raw); return; }
      var st = cSt >= 0 ? statusFrom(r[cSt]) : null;
      var app = cApp >= 0 ? !/^(no|false|n|excluded|0)$/i.test((r[cApp] || "").trim()) : null;
      plan.push({ id: id, st: st, app: st === "na" ? false : app, j: cJ >= 0 ? r[cJ] : null, o: cOwn >= 0 ? r[cOwn] : null, ev: cEv >= 0 ? r[cEv] : null, rev: cRev >= 0 && /^\d{4}-\d{2}-\d{2}$/.test((r[cRev] || "").trim()) ? r[cRev].trim() : null });
    });
    var only42 = rows.slice(1).filter(function (r) { var raw = String(r[cId] || "").trim(); return D.requirements.iso42001.some(function (it) { return it.ref === raw && /^A\./.test(raw); }) && !ISO[raw]; }).length;
    if (from42.length >= 3 || only42 >= 3) { toast("This looks like an ISO 42001 file; nothing was changed. Use Import ISO 42001 statuses instead."); return; }
    if (!plan.length) { toast("No ISO 27001 controls recognised in the first column"); return; }
    var h = '<p>' + plan.length + ' controls recognised' + (unknown.length ? ', ' + unknown.length + ' rows skipped (' + esc(unknown.slice(0, 6).join(", ")) + (unknown.length > 6 ? "..." : "") + ')' : "") + (from42.length ? ', ' + from42.length + ' ISO 42001 rows ignored' : "") + '.</p>' +
      '<p class="small muted">Columns used: ' + ["control", cSt >= 0 && "status", cApp >= 0 && "applicable", cJ >= 0 && "justification", cOwn >= 0 && "owner", cEv >= 0 && "evidence", cRev >= 0 && "last reviewed"].filter(Boolean).join(", ") + '. Empty cells leave the current value unchanged.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Control</th><th>Status</th><th>Owner</th></tr></thead><tbody>' + plan.slice(0, 12).map(function (p2) {
        return '<tr><td class="id">' + esc(label(ISO[p2.id])) + '</td><td>' + (p2.st ? statusText(p2.st) : '<span class="muted">unchanged</span>') + '</td><td>' + esc(p2.o || "") + '</td></tr>';
      }).join("") + '</tbody></table></div>' + (plan.length > 12 ? '<p class="small muted">and ' + (plan.length - 12) + ' more.</p>' : "") +
      '<div class="toolbar"><button class="btn" id="imApply">Import into this project</button><button class="btn ghost" id="imCancel">Cancel</button></div>';
    openPanel("Import statuses", h, function (body) {
      $("#imApply", body).addEventListener("click", function () {
        plan.forEach(function (p2) {
          var c = ctl(p2.id);
          if (p2.st === "na") c.applicable = false; else if (p2.st) { c.status = p2.st; if (p2.app !== false) c.applicable = true; }
          if (p2.app === false) c.applicable = false;
          if (p2.j && p2.j.trim()) c.justification = p2.j.trim();
          if (p2.o && p2.o.trim()) c.owner = p2.o.trim();
          if (p2.ev && p2.ev.trim()) c.evidence = p2.ev.trim();
          if (p2.rev) c.reviewed = p2.rev;
        });
        save(); closePanel(); go("controls"); toast(plan.length + " controls imported");
      });
      $("#imCancel", body).addEventListener("click", closePanel);
    });
  }


  /* ISO 42001 import. Clause rows (4-10) and Annex A rows share numbers with ISO 27001 and, for 6.1.2-6.1.4,
     with each other, so a Name column decides where it is given. Never writes ISO 27001 controls. */
  /* ISO 42001 sub-clause numbers and official short titles, only to recognise rows in an imported SoA. */
  var T42 = { "4.1": "Understanding the organization and its context", "4.2": "Understanding the needs and expectations of interested parties",
    "4.3": "Determining the scope of the AI management system", "4.4": "AI management system", "5.1": "Leadership and commitment", "5.2": "AI policy",
    "5.3": "Roles, responsibilities and authorities", "6.1": "Actions to address risks and opportunities", "6.1.1": "General", "6.2": "AI objectives and planning to achieve them",
    "6.3": "Planning of changes", "7.1": "Resources", "7.2": "Competence", "7.3": "Awareness", "7.4": "Communication", "7.5": "Documented information",
    "8.1": "Operational planning and control", "8.2": "AI risk assessment", "8.3": "AI risk treatment", "8.4": "AI system impact assessment",
    "9.1": "Monitoring, measurement, analysis and evaluation", "9.2": "Internal audit", "9.3": "Management review", "10.1": "Continual improvement", "10.2": "Nonconformity and corrective action" };
  /* Returns { it: the item or null, clause: the clause the row could belong to, amb: number could be a clause or Annex A and no name was given }. */
  function resolve42(raw, name) {
    var L = D.requirements.iso42001, r = String(raw || "").trim().replace(/^(cl\.?|clause)\s*/i, "").replace(/^A(?!\.)/, "A.");
    var norm = function (x) { return String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); };   // punctuation and case do not matter
    var nm = norm(name);
    var pre = function (a) { a = norm(a); return !!nm && !!a && (a.indexOf(nm.slice(0, 12)) === 0 || nm.indexOf(a.slice(0, 12)) === 0); };
    var annex = L.filter(function (it) { return it.type !== "clause" && it.ref === (/^A\./.test(r) ? r : "A." + r); })[0] || null;
    var clauses = L.filter(function (it) { return it.type === "clause"; }), clause = null;
    if (!/^A\./.test(r)) {
      clause = clauses.filter(function (it) { return it.ref === r || it.ref === "Cl. " + r; })[0] ||
        /* a sub-clause such as 9.2 counts towards its clause (Cl. 9), except 6.x, which is split in this tool */
        (/^(4|5|7|8|9|10)\.\d/.test(r) ? clauses.filter(function (it) { return it.ref === "Cl. " + r.split(".")[0]; })[0] : null) || null;
    }
    if (annex && clause) {
      /* Both possible: the Name column decides; without it the Annex A control is used, as in the ISO 27001 import.
         A name that fits neither is skipped, not guessed. */
      if (!nm) return { it: annex, clause: clause, amb: true };
      if (pre(clause.name) || pre(T42[r]) || (/^6\.1\.[234]$/.test(r) && pre(clause.name))) return { it: clause, clause: clause };
      return { it: pre(annex.name) ? annex : null, clause: pre(annex.name) ? null : clause };
    }
    if (clause && nm && !pre(clause.name) && !pre(T42[r]) && !(clause.ref === r)) return { it: null, clause: clause };
    return { it: annex || clause || null, clause: null };
  }
  function importCsv42(text) {
    var rows = parseCsv(text); if (rows.length < 2) { toast("The file has no data rows"); return; }
    var head = rows[0].map(function (h) { return h.toLowerCase().trim(); });
    function col(re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; }
    var cId = col(/^(control|id|ref|reference|clause|annex|no\.?|number)/), cName = col(/name|title|description/), cSt = col(/status|implement/),
      cApp = col(/applicab|included/), cJ = col(/justif|reason/), cOwn = col(/owner|responsib/), cEv = col(/evidence/), cRev = col(/review/);
    if (cId < 0) cId = 0;
    var plan = [], unknown = [], from27 = 0, seen = {}, amb = [], clauseGap = {};
    rows.slice(1).forEach(function (r) {
      var raw = (r[cId] || "").trim(); if (!raw || /^notice:/i.test(raw)) return;
      var nm = cName >= 0 ? r[cName] : "", res = resolve42(raw, nm), it = res.it;
      if (res.amb) amb.push(raw);
      var r27 = raw.replace(/^A(?!\.)/, "A."), iso = ISO[r27] || ISO["A." + raw];
      if (/^A/i.test(raw) && iso && nm && iso.name.toLowerCase().indexOf(String(nm).toLowerCase().trim().slice(0, 12)) === 0 && !(it && it.name.toLowerCase().indexOf(String(nm).toLowerCase().trim().slice(0, 12)) === 0)) { from27++; return; }
      if (!it) {
        if (iso && /^A/i.test(raw)) { from27++; return; }
        if (res.clause) (clauseGap[res.clause.id] = clauseGap[res.clause.id] || []).push(raw);   // a part of this clause could not be read
        unknown.push(raw); return;
      }
      var st = cSt >= 0 ? statusFrom(r[cSt]) : null;
      var app = cApp >= 0 ? !/^(no|false|n|excluded|0)$/i.test((r[cApp] || "").trim()) : null;
      if (app === false) st = "na";
      if (seen[it.id]) {   // several rows for one item (e.g. 9.1, 9.2, 9.3 for clause 9): the weakest status wins
        var p0 = seen[it.id], rk = { none: 0, prog: 1, impl: 2 };
        if (st && (!p0.st || p0.st === "na" || (st !== "na" && rk[st] < rk[p0.st]))) p0.st = st;
        if (!p0.o && cOwn >= 0) p0.o = r[cOwn];
        if (cEv >= 0 && (r[cEv] || "").trim()) p0.ev = [p0.ev, r[cEv]].filter(function (x) { return x && x.trim(); }).join("; ");
        return;
      }
      plan.push(seen[it.id] = { it: it, st: st, j: cJ >= 0 ? r[cJ] : null, o: cOwn >= 0 ? r[cOwn] : null, ev: cEv >= 0 ? r[cEv] : null, rev: cRev >= 0 && /^\d{4}-\d{2}-\d{2}$/.test((r[cRev] || "").trim()) ? r[cRev].trim() : null });
    });
    if (from27 >= 3) { toast("This looks like an ISO 27001 file; nothing was changed. Use Import ISO 27001 statuses instead."); return; }
    if (!plan.length) { toast("No ISO 42001 clauses or controls recognised in the first column"); return; }
    /* A clause with an unreadable sub-clause row keeps its status: importing the rest could overstate it. */
    plan.forEach(function (p2) { if (clauseGap[p2.it.id]) { p2.keep = true; } });
    Object.keys(clauseGap).forEach(function (id) { if (!plan.some(function (p2) { return p2.it.id === id; })) plan.push({ it: REQ[id].item, st: null, keep: true }); });
    var noItem = unknown.filter(function (x) { return /^(cl\.?\s*)?6(\.[1-3])?(\.1)?$/i.test(x.trim()) && !/^6\.1\.[234]$/.test(x.trim()); });
    var COV = { impl: "covered", prog: "partial", none: "gap", na: "na" };
    var calcSame = plan.filter(function (p2) { return p2.st && !p2.keep && !(S.reqs[p2.it.id] || {}).status && COV[p2.st] === reqCoverage(p2.it.id).v; }).length;
    var h = '<p>' + plan.length + ' ISO 42001 items recognised' + (unknown.length ? ', ' + unknown.length + ' rows skipped (' + esc(unknown.slice(0, 6).join(", ")) + (unknown.length > 6 ? "..." : "") + ')' : "") + (from27 ? ', ' + from27 + ' ISO 27001 row' + (from27 === 1 ? "" : "s") + ' ignored' : "") + '.</p>' +
      (noItem.length ? '<p class="small muted">' + esc(noItem.join(", ")) + ': no matching item in this tool (it tracks 6.1.2, 6.1.3 and 6.1.4 of clause 6).</p>' : "") +
      (Object.keys(clauseGap).length ? '<div class="fwnote small">' + Object.keys(clauseGap).map(function (id) { return esc(REQ[id].item.ref) + ' keeps its current status: row' + (clauseGap[id].length === 1 ? " " : "s ") + esc(clauseGap[id].join(", ")) + ' could not be matched by name, and importing only the other rows could overstate it.'; }).join(" ") + '</div>' : "") +
      (amb.length ? '<div class="fwnote small">No Name column: ' + esc(amb.slice(0, 8).join(", ")) + (amb.length > 8 ? "..." : "") + ' could be a clause or an Annex A control and ' + (amb.length === 1 ? "was" : "were") + ' read as Annex A. Add a Name column if these rows are clauses.</div>' : "") +
      '<p class="small muted">Columns used: ' + ["control", cName >= 0 && "name", cSt >= 0 && "status", cApp >= 0 && "applicable", cJ >= 0 && "justification", cOwn >= 0 && "owner", cEv >= 0 && "evidence (added to the notes)", cRev >= 0 && "last reviewed"].filter(Boolean).join(", ") + '. Empty cells leave the current value unchanged. ISO 27001 controls are not touched. The EU AI Act and NIST AI RMF are then calculated from these statuses.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Item</th><th>Status</th><th>Owner</th></tr></thead><tbody>' + plan.slice(0, 12).map(function (p2) {
        return '<tr><td class="id">' + esc(p2.it.ref + " " + p2.it.name) + '</td><td>' + (p2.keep ? '<span class="muted">kept (see note)</span>' : p2.st ? statusText(p2.st) : '<span class="muted">unchanged</span>') + '</td><td>' + esc(p2.o || "") + '</td></tr>';
      }).join("") + '</tbody></table></div>' + (plan.length > 12 ? '<p class="small muted">and ' + (plan.length - 12) + ' more.</p>' : "") +
      (plan.some(function (p2) { return p2.st === "na" && p2.it.type === "clause"; }) ? '<div class="fwnote small">Clauses 4 to 10 cannot be excluded in ISO 42001; rows marking a clause not applicable are imported without a status change.</div>' : "") +
      (calcSame ? '<label class="check"><input type="checkbox" id="imKeepCalc"' + (plan.every(function (p2) { return !p2.st || p2.keep || COV[p2.st] === reqCoverage(p2.it.id).v; }) ? " checked" : "") + '> Keep calculated statuses: skip the ' + calcSame + ' row' + (calcSame === 1 ? "" : "s") + ' whose status equals what the tool already calculates from ISO 27001 ; ticked when every row matches, as when re-importing this tool\'s own export)</label>' : "") +
      '<div class="toolbar"><button class="btn" id="imApply">Import into this project</button><button class="btn ghost" id="imCancel">Cancel</button></div>';
    openPanel("Import ISO 42001 statuses", h, function (body) {
      $("#imApply", body).addEventListener("click", function () {
        var keepCalc = $("#imKeepCalc", body) ? $("#imKeepCalc", body).checked : false;
        plan.forEach(function (p2) {
          var id = p2.it.id, o = S.reqs[id] || {};
          var same = !o.status && p2.st && COV[p2.st] === reqCoverage(id).v;
          if (p2.st && !p2.keep && !(p2.st === "na" && p2.it.type === "clause") && !(keepCalc && same)) setReq(id, "status", COV[p2.st]);
          if (p2.j && p2.j.trim()) setReq(id, "justification", p2.j.trim());
          if (p2.o && p2.o.trim()) setReq(id, "owner", p2.o.trim());
          if (p2.ev && p2.ev.trim() && String(o.note || "").indexOf(p2.ev.trim()) < 0) setReq(id, "note", (o.note ? o.note + " | " : "") + "Evidence (imported): " + p2.ev.trim());
          if (p2.rev) setReq(id, "reviewed", p2.rev);
        });
        if (catOn("ai")) S.cat = "ai";
        save(); closePanel(); go("controls"); renderCatSwitch(); toast(plan.length + " ISO 42001 items imported");
      });
      $("#imCancel", body).addEventListener("click", closePanel);
    });
  }

  /* ---------- Gap assessment report (per framework, printable) ---------- */
  var assessFw = "dora";
  function itemsOf(fw) { return fw === "iso27001" ? D.iso27001 : D.requirements[fw]; }
  function itemCov(fw, it) {
    if (fw !== "iso27001") return reqCoverage(it.id);
    var s = ctlStatus(it.id);
    return { v: s === "impl" ? "covered" : s === "prog" ? "partial" : s === "na" ? "na" : "gap" };
  }
  function itemRec(fw, it) { return fw === "iso27001" ? (S.controls[it.id] || {}) : (S.reqs[it.id] || {}); }
  function covWord(fw, v) {
    if (fw === "iso27001" || fw === "iso42001") return { covered: "Implemented", partial: "In progress", gap: "Not started", na: "Not applicable" }[v];
    return COVTXT[v];
  }
  function openActionsFor(fw, it) {
    var links = [it.id].concat(fw === "iso27001" ? [] : supRaw(it.id));
    return S.actions.filter(function (a) { return a.status !== "Done" && links.indexOf(a.link) >= 0; });
  }
  /* What is missing: the user's own finding, else a statement built from the data. */
  function gapText(fw, it) {
    var o = itemRec(fw, it), cov = itemCov(fw, it);
    var stale = o.gap && o.gap.indexOf(QGAPMARK) === 0 && (cov.v === "covered" || cov.v === "na");   // old questionnaire finding
    if (o.gap && !stale) return { t: o.gap, auto: false };
    if (cov.v === "covered" || cov.v === "na") return { t: "", auto: false };
    var p = [];
    if (fw === "iso27001") {
      p.push("Control is " + statusText(ctlStatus(it.id)).toLowerCase() + ".");
    } else if (cov.manual) {
      p.push("Assessed directly as " + covWord(fw, cov.v).toLowerCase() + "; no finding recorded.");
    } else {
      var hub = hubOf(it.id), all = supIds(it.id);
      var sup = all.filter(function (s) { var st = supSt(s); return st !== "impl" && st !== "na"; });
      if (sup.length) p.push("Supporting " + hub + " items not in place: " + sup.map(function (s) { return supLbl(s) + " (" + statusText(supSt(s)) + ")"; }).join(", ") + ".");
      else if (!all.length) p.push(fw === "iso42001" ? "Not assessed yet." : "Not assessed yet; no " + hub + " item covers this requirement.");
    }
    if (fw !== "iso27001" && it.beyond && !cov.manual) p.push("Check directly: " + it.beyond);
    if (!evShared(it.id).length) p.push("No evidence recorded.");
    if (!o.owner) p.push("No owner assigned.");
    return { t: p.join(" "), auto: true };
  }
  function recText(fw, it) {
    var o = itemRec(fw, it), cov = itemCov(fw, it);
    if (o.rec) return { t: o.rec, auto: false };
    if (cov.v === "covered" || cov.v === "na") return { t: "", auto: false };
    var acts = openActionsFor(fw, it);
    if (acts.length) return { t: acts.map(function (a) { return a.title + (a.due ? " (due " + a.due + ")" : ""); }).join("; "), auto: true };
    if (fw === "iso27001") return { t: "Implement and evidence " + label(it) + ", assign an owner and set a target date.", auto: true };
    var sup = supIds(it.id).filter(function (s) { var st = supSt(s); return st !== "impl" && st !== "na"; });
    if (sup.length && !cov.manual) return { t: "Complete " + hubOf(it.id) + " " + sup.map(supLbl).join(", ") + (it.beyond ? " and address the specifics directly." : "."), auto: true };
    return { t: "Assess " + (it.ref || it.id) + " directly, document how it is met and plan the missing measures.", auto: true };
  }
  function fwScore(s2) { var t = s2.total - s2.na || 1; return Math.round((s2.covered + s2.partial / 2) / t * 100); }
  function openAssessment(fw) { assessFw = fw; S.reported = S.reported || {}; S.reported[fw] = today(); save(); go("assessment"); }
  function assessData(fw) {
    var items = itemsOf(fw), sum = fwSummary(fw);
    var rows = items.map(function (it) { return { it: it, cov: itemCov(fw, it), o: itemRec(fw, it) }; });
    var open = rows.filter(function (r) { return r.cov.v === "gap" || r.cov.v === "partial"; });
    var beyondOpen = fw === "iso27001" ? 0 : rows.filter(function (r) { return r.it.beyond && !r.cov.manual && r.cov.v !== "na"; }).length;
    var groups = [], gmap = {};
    rows.forEach(function (r) { var g = r.it.group || "Other"; if (!gmap[g]) { gmap[g] = { name: g, covered: 0, partial: 0, gap: 0, na: 0, total: 0 }; groups.push(gmap[g]); } gmap[g][r.cov.v]++; gmap[g].total++; });
    /* Open gaps on articles in supervisory focus come first (indicative); the order within stays gap before partial. */
    var key = open.slice().sort(function (a, b) {
      var w = function (r) { return (sfOf(r.it.id).length ? 4 : 0) + (r.cov.v === "gap" ? 2 : 0) + (r.it.beyond ? 1 : 0); };
      return w(b) - w(a);
    }).slice(0, 8);
    var sfOpen = fw === "iso27001" || fw === "iso42001" ? 0 : open.filter(function (r) { return sfOf(r.it.id).length; }).length;
    var acts = S.actions.filter(function (a) {
      if (a.status === "Done" || !a.link) return false;
      if (fw === "iso27001") return !!ISO[a.link];
      if (REQ[a.link]) return REQ[a.link].fw === fw;
      return !!ISO[a.link] && (D.map[a.link] || []).some(function (r) { return REQ[r] && REQ[r].fw === fw; });
    }).sort(function (a, b) { return (a.due || "9") < (b.due || "9") ? -1 : 1; });
    var summary = "Of " + (sum.total - sum.na) + " applicable " + (fw === "iso27001" ? "clauses and controls" : "requirements") + ", " + sum.covered + " are " + covWord(fw, "covered").toLowerCase() + ", " + sum.partial + " " + covWord(fw, "partial").toLowerCase() + " and " + sum.gap + " " + covWord(fw, "gap").toLowerCase() + unTxt(fw) + "." +
      (beyondOpen ? " " + beyondOpen + " requirements contain obligations beyond " + (AIFW[fw] ? "ISO 42001" : "ISO 27001") + " that have not been assessed directly yet." : "") +
      (groups.length > 1 ? " Weakest area: " + groups.slice().sort(function (a, b) { return fwScore(a) - fwScore(b); })[0].name + "." : "") +
      (sfOpen ? " " + sfOpen + " open " + (sfOpen === 1 ? "gap is" : "gaps are") + " in areas where supervisors have publicly reported frequent weaknesses (supervisory focus, indicative); they are listed first in the key findings." : "");
    var scope = profScope(fw);
    var method = function (anyAuto) {
      return scope.concat([methodText(fw)]).concat([
        "Score counts partial coverage as half; not applicable items are excluded."])
        .concat(anyAuto ? ["Text marked auto was generated from the recorded data where no finding or recommendation was written; review it before sharing."] : [])
        .concat(sfOpen ? [sfMethod()] : [])
        .concat(["This is a self-assessment based on the information recorded. It is not an audit opinion or legal advice, and evidence has not been verified unless stated.",
          "ISO/IEC numbers and short titles are used for identification only; no text of the standards is included. EU acts: EUR-Lex. Prepared with EU GRC Workbench by Iakovos Ellinas."]);
    };
    return { sum: sum, rows: rows, open: open, beyondOpen: beyondOpen, groups: groups, key: key, acts: acts, summary: summary, method: method, sfOpen: sfOpen };
  }
  /* Scoping for a framework report: the profile answers and the articles it rules out, with the reason. */
  function profScope(fw) {
    var pr = profOf(fw); if (!pr) return (D.infoOnly || {})[fw] ? [D.infoOnly[fw]] : [];
    var v = profVals(pr.key), ans = pr.def.fields.map(function (f) { var o = f.options.filter(function (x) { return x[0] === v[f.id]; })[0]; return f.label + ": " + (o ? o[1] : "not answered"); });
    var na = D.requirements[fw].filter(function (it) { var c = reqCoverage(it.id); return c.prof; }).map(function (it) { return it.ref + " (" + reqCoverage(it.id).why + ")"; });
    var out = ["Scope and profile. " + ans.join("; ") + "."];
    out.push(na.length ? "Not applicable per profile: " + na.join("; ") + "." : "No article is ruled out by the profile" + (profAnswered(pr.key) < pr.def.fields.length ? " (some profile questions are not answered, so all articles are assessed)." : "."));
    if ((D.infoOnly || {})[fw]) out.push(D.infoOnly[fw]);
    return out;
  }
  function methodText(fw) {
    if (fw === "iso27001" || fw === "iso42001") return "Status is taken from each clause and control as recorded in the workbench." ;
    if (AIFW[fw]) return "Coverage is calculated from the status of the ISO 42001 items linked to each requirement, unless the requirement was assessed directly (\"assessed\"). Requirements that ask for more than ISO 42001 need a direct assessment and are shown as partial at most until assessed." +
      (fw === "aiact" ? " Articles that do not apply to any active system in the AI systems register count as not applicable; this applicability is indicative, not legal advice." : "");
    return "Coverage is calculated from the status of the ISO 27001 controls mapped to each requirement, unless the requirement was assessed directly (\"assessed\"). Requirements with obligations beyond ISO 27001 need a direct assessment and are shown as partial at most until assessed.";
  }
  function renderAssessment() {
    var el = $("#view-assessment");
    if (!vis(assessFw)) assessFw = onList()[0].id;
    var fw = assessFw, f = FW[fw], AD = assessData(fw), sum = AD.sum, rows = AD.rows, groups = AD.groups, key = AD.key, acts = AD.acts, beyondOpen = AD.beyondOpen;
    var prevS = prevSnapshot(), sg = signOf(fw), sw = signWarn(fw), sn = 0, sec = function (t) { return '<h2>' + (++sn) + '. ' + t + '</h2>'; };
    var rks = risksFor(fw).filter(function (r) { return r.status !== "Closed"; }).sort(function (a, b) { return riskScore(b) - riskScore(a); }), mAny = Object.keys(matOf(fw)).length > 0;
    var anyAuto = false;
    var cell = function (x) { if (!x.t) return '<span class="muted">-</span>'; if (x.auto) anyAuto = true; return esc(x.t) + (x.auto ? ' <span class="auto">auto</span>' : ""); };
    var sel1 = false;
    var opts = catList().map(function (c) {
      return '<optgroup label="' + esc(c.name) + '">' + catFws(c.id, true).map(function (x) {
        var sl = x.id === fw && !sel1; if (sl) sel1 = true;
        return '<option value="' + x.id + '"' + (sl ? " selected" : "") + '>' + esc(x.short) + '</option>';
      }).join("") + '</optgroup>';
    }).join("");
    var h = '<div class="toolbar noprint"><label class="small" for="asFw">Framework</label><select id="asFw">' + opts + '</select>' +
      '<button class="btn ghost" id="asSign">Sign-off: ' + esc(sg.status) + (sw.length ? " (check)" : "") + '</button>' +
      '<label class="check small"><input type="checkbox" id="asAll"' + (S.settings.assessAll ? " checked" : "") + '> Show covered items in the detail</label>' +
      '<button class="btn" id="asPrint">Print or save as PDF</button><button class="btn ghost" id="asDocx">Word (.docx)</button><button class="btn ghost" id="asCsv">Excel (CSV)</button><button class="btn ghost" data-goto="reports">Back</button></div>' +
      (sw.length ? '<div class="fwnote small noprint"><strong>Sign-off:</strong> ' + sw.map(esc).join(" ") + '</div>' : "") +
      '<article class="report"><header><p class="small muted">Gap assessment · ' + esc(today()) + (sg.prep ? " · Prepared by " + esc(sg.prep) : "") + (sg.rev ? " · Reviewed by " + esc(sg.rev) + (sg.revDate ? " on " + esc(sg.revDate) : "") : "") + ' · Status: ' + esc(sg.status) + '</p>' +
      '<h1>' + esc(S.org || projName() || "Organisation") + '</h1><p><strong>' + esc(f.name) + '</strong>' + (S.scope ? '<br>Scope: ' + esc(S.scope) : "") + '</p></header>' +
      sec("Executive summary") + '<div class="kpis">' +
      '<div><b>' + fwScore(sum) + '%</b><span>overall score</span></div><div><b>' + sum.covered + '</b><span>' + covWord(fw, "covered").toLowerCase() + '</span></div>' +
      '<div><b>' + sum.partial + '</b><span>' + covWord(fw, "partial").toLowerCase() + '</span></div><div><b>' + sum.gap + '</b><span>' + covWord(fw, "gap").toLowerCase() + (unOf(fw) ? ', ' + unOf(fw) + ' not assessed' : "") + '</span></div>' +
      '<div><b>' + acts.length + '</b><span>open actions</span></div>' + (rks.length ? '<div><b>' + rks.length + '</b><span>open risks</span></div>' : "") + '</div>' +
      '<p>' + esc(AD.summary) + '</p>' + (prevS && prevS.scores[fw] != null ? '<p>Progress: ' + prevS.scores[fw] + '% on ' + esc(prevS.date) + ', ' + fwScore(sum) + '% now ' + delta(prevS.scores[fw], fwScore(sum)) + '.</p>' : "") +
      sec("Coverage by area") + '<table><thead><tr><th>Area</th><th>' + covWord(fw, "covered") + '</th><th>' + covWord(fw, "partial") + '</th><th>' + covWord(fw, "gap") + '</th><th>N/A</th><th>Score</th></tr></thead><tbody>' +
      groups.map(function (g) { return '<tr><td>' + esc(g.name) + '</td><td>' + g.covered + '</td><td>' + g.partial + '</td><td>' + g.gap + '</td><td>' + g.na + '</td><td>' + fwScore(g) + '%</td></tr>'; }).join("") + '</tbody></table>' +
      '<section class="' + (mAny ? "" : "noprint") + '" id="asMat">' + sec("Maturity by area (indicative)") + matHtml(fw, groups) + '</section>' +
      sec("Key findings") + (key.length ? '<ol class="findings">' + key.map(function (r) {
        var g = gapText(fw, r.it), rc = recText(fw, r.it);
        var sfk = sfOf(r.it.id);
        return '<li><strong>' + esc((fw === "iso27001" ? label(r.it) : (r.it.ref || r.it.id)) + " " + r.it.name) + '</strong> <span class="pill s-' + r.cov.v + '">' + covWord(fw, r.cov.v) + '</span>' + (sfk.length ? ' ' + sfTag(sfk.length) + '<div class="small sfsrc"><em>Supervisory focus:</em> ' + sfk.map(function (f) { return esc(f.finding) + ' (' + sfSrc(f) + ')'; }).join(" ") + '</div>' : "") +
          (g.t ? '<div><em>Gap:</em> ' + cell(g) + '</div>' : "") + (rc.t ? '<div><em>Recommendation:</em> ' + cell(rc) + '</div>' : "") + '</li>';
      }).join("") + '</ol>' : '<p>No open gaps.</p>') +
      sec("Detailed assessment") + '<table class="long detail"><thead><tr><th>Ref.</th><th>Requirement</th><th>Status</th><th>Gap / finding</th><th>Recommendation</th><th>Owner / target</th></tr></thead><tbody>';
    var last = "";
    rows.forEach(function (r) {
      if (!S.settings.assessAll && (r.cov.v === "covered" || r.cov.v === "na")) return;
      if ((r.it.group || "") !== last) { h += '<tr class="grouprow"><td colspan="6">' + esc(r.it.group || "") + '</td></tr>'; last = r.it.group || ""; }
      var ev = evShared(r.it.id);
      h += '<tr><td class="id">' + esc(fw === "iso27001" ? label(r.it) : (r.it.ref || r.it.id)) + '</td><td>' + esc(r.it.name) + (sfOf(r.it.id).length ? ' ' + sfTag(sfOf(r.it.id).length) : "") + '</td><td><span class="pill s-' + r.cov.v + '">' + covWord(fw, r.cov.v) + '</span>' + (r.cov.manual ? '<div class="small muted">assessed</div>' : "") + '</td>' +
        '<td class="gaptext">' + cell(gapText(fw, r.it)) + (ev.length ? '<div class="small muted">Evidence: ' + esc(ev.map(function (e) { return e.title; }).join("; ")) + '</div>' : "") + '</td>' +
        '<td>' + cell(recText(fw, r.it)) + '</td><td class="small">' + esc(r.o.owner || "") + (r.o.due ? '<br>' + esc(r.o.due) : "") + '</td></tr>';
    });
    h += '</tbody></table>' + (!S.settings.assessAll ? '<p class="small muted">Only items with gaps are listed; ' + (sum.covered + sum.na) + ' ' + covWord(fw, "covered").toLowerCase() + ' or not applicable items are left out.</p>' : "") +
      sec("Remediation plan") + (acts.length ? '<table class="long"><thead><tr><th>Action</th><th>For</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead><tbody>' +
        acts.map(function (a) { return '<tr><td>' + esc(a.title) + '</td><td class="small">' + esc(itemName(a.link)) + '</td><td>' + esc(a.owner || "") + '</td><td>' + esc(a.due || "") + (actionLate(a) ? ' <span class="pill s-gap">overdue</span>' : "") + '</td><td>' + esc(a.status) + '</td></tr>'; }).join("") + '</tbody></table>'
        : '<p>No open actions yet. Use <em>Create actions for open gaps</em> in the framework view, the <button class="linkish noprint" id="asLib">action library</button>, or add actions per item.</p>') +
      (rks.length ? sec("Open risks: inherent and residual") + '<table class="long"><thead><tr><th>Risk</th><th>Inherent</th><th>Residual</th><th>Treatment</th><th>Owner</th></tr></thead><tbody>' + rks.map(function (r) { var rs = riskRes(r); return '<tr><td>' + esc(r.title) + (r.src ? ' <span class="auto">suggested</span>' : "") + '</td><td>' + riskScore(r) + ' ' + riskLevel(riskScore(r)) + '</td><td>' + (rs == null ? "not set" : rs + " " + riskLevel(rs)) + '</td><td>' + esc(r.treatment || "") + '</td><td>' + esc(r.owner || "") + '</td></tr>'; }).join("") + '</tbody></table>' : "") +
      sec("Gap timeline") + timelineHtml(fw) +
      sec("Assessment rounds") + '<div id="asRounds">' + roundsHtml(fw, rdPick[fw]) + '</div>' +
      sec("Method and limitations") + '<ul class="small">' + profScope(fw).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join("") +
      '<li>' + esc(methodText(fw)) + '</li>' +
      '<li>Score counts partial coverage as half; not applicable items are excluded.</li>' +
      (anyAuto ? '<li>Text marked <span class="auto">auto</span> was generated from the recorded data where no finding or recommendation was written; review it before sharing.</li>' : "") +
      (AD.sfOpen ? '<li>' + esc(sfMethod()) + '</li>' : "") +
      '<li>This is a self-assessment based on the information recorded. It is not an audit opinion or legal advice, and evidence has not been verified unless stated.</li>' +
      '<li>ISO/IEC numbers and short titles are used for identification only; no text of the standards is included. EU acts: EUR-Lex. Prepared with EU GRC Workbench.</li>' +
      (mAny ? '<li>Maturity levels are set by the assessor on an indicative scale of our own (0 to 5); they are judgement, not a measurement.</li>' : "") +
      (rks.some(function (r) { return r.src; }) ? '<li>Risks marked suggested were proposed from questionnaire gaps; likelihood and impact were set by the user.</li>' : "") + '</ul>' +
      sec("Sign-off") + '<table class="signtab"><thead><tr><th></th><th>Name</th><th>Date</th></tr></thead><tbody>' + signRows(fw).map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td></tr>'; }).join("") + '</tbody></table>' +
      (sw.length ? '<p class="small">' + sw.map(esc).join(" ") + '</p>' : "") + '</article>';
    el.innerHTML = h;
    setWidths(el);
    $("#asSign", el).addEventListener("click", function () { signPanel(fw); });
    var al = $("#asLib", el); if (al) al.addEventListener("click", function () { libPanel(fw); });
    $all("select[data-mat]", el).forEach(function (sl) {
      sl.addEventListener("change", function () {
        S.maturity = S.maturity || {}; var M = S.maturity[fw] = S.maturity[fw] || {}, g = this.dataset.mat, k = this.dataset.mk, x = M[g] = M[g] || {};
        if (this.value === "") delete x[k]; else x[k] = Number(this.value);
        if (!Object.keys(x).length) delete M[g];
        save(); var y = window.scrollY; renderAssessment(); window.scrollTo(0, y);
        var back = $all("select[data-mat]").filter(function (z) { return z.dataset.mat === g && z.dataset.mk === k; })[0]; if (back) back.focus({ preventScroll: true });
      });
    });
    var rdc = $("#rdClose", el); if (rdc) rdc.addEventListener("click", function () { roundPanel(fw); });
    var bindRounds = function () {
      var rp = $("#rdPick"); if (rp) rp.addEventListener("change", function () { rdPick[fw] = this.value; $("#asRounds").innerHTML = roundsHtml(fw, rdPick[fw]); bindRounds(); var b2 = $("#rdPick"); if (b2) b2.focus(); });
      var c2 = $("#rdCsv"); if (c2) c2.addEventListener("click", function () { var r = roundsOf(fw).filter(function (x) { return x.id === c2.dataset.rd; })[0]; if (r) roundCsv(fw, r); });
      var d2 = $("#rdDel"); if (d2) d2.addEventListener("click", function () {
        if (!confirm("Delete this round? Its record, including the saved answers, cannot be recovered.")) return;
        S.rounds[fw] = roundsOf(fw).filter(function (x) { return x.id !== d2.dataset.rd; }); delete rdPick[fw]; save(); renderAssessment(); toast("Round deleted");
      });
      var rc2 = $("#rdClose"); if (rc2 && rc2 !== rdc) rc2.addEventListener("click", function () { roundPanel(fw); });
      setWidths($("#asRounds"));
    };
    bindRounds();
    $("#asFw", el).addEventListener("change", function () { assessFw = this.value; renderAssessment(); });

    $("#asAll", el).addEventListener("change", function () { S.settings.assessAll = this.checked; save(); renderAssessment(); });
    $("#asCsv", el).addEventListener("click", function () { exportAssessment(fw); });
    $("#asDocx", el).addEventListener("click", function () { exportAssessmentDocx(fw); });
    $("#asPrint", el).addEventListener("click", function () {
      document.body.classList.add("printing"); window.print(); setTimeout(function () { document.body.classList.remove("printing"); }, 500);
    });
  }
  function exportAssessment(fw) {
    var hubN = AIFW[fw] ? "ISO 42001" : fw === "iso42001" ? "anchor (not used for ISO 42001)" : "ISO 27001";
    var rows = [["Framework", "Reference", "Requirement", "Area", "Status", "Assessed directly", "Gap / finding", "Recommendation", "Text generated", "Owner", "Target date", "Evidence", "Supporting " + hubN + " items", "Beyond " + hubN, "Supervisory focus (indicative)"]];
    itemsOf(fw).forEach(function (it) {
      var cov = itemCov(fw, it), o = itemRec(fw, it), g = gapText(fw, it), rc = recText(fw, it);
      rows.push([FW[fw].short, fw === "iso27001" ? label(it) : (it.ref || it.id), it.name, it.group || "", covWord(fw, cov.v), cov.manual ? "Yes" : cov.prof ? "No (not applicable per profile: " + cov.why + ")" : "No", g.t, rc.t,
        (g.auto || rc.auto) ? "Auto (review)" : (g.t || rc.t ? "Written" : ""), o.owner || "", o.due || "", evShared(it.id).map(function (e) { return e.title; }).join("; "),
        fw === "iso27001" ? "" : supIds(it.id).map(function (s) { return supLbl(s) + " " + statusText(supSt(s)); }).join("; "), fw === "iso27001" ? "" : (it.beyond || ""),
        sfOf(it.id).map(function (f) { var sc = SFD.sources[f.src]; return f.finding + " (" + sc.auth + ", " + sc.date + ", " + sc.url + ")"; }).join(" | ")]);
    });
    if (!CAPTURE) {
      rows.push([]); signRows(fw).forEach(function (r) { rows.push(r); });
      var mr = matRows(fw, assessData(fw).groups); if (mr.length) { rows.push([]); rows.push(["Maturity (indicative): area", "Coverage", "Current", "Target", "Gap"]); mr.forEach(function (r) { rows.push(r); }); }
    }
    download("gap-assessment-" + fw + "-" + stamp() + ".csv", csv(rows));
  }

  /* ---------- Board report (printable) ---------- */
  function renderReport() {
    var el = $("#view-report");
    var open = S.risks.filter(function (r) { return r.status !== "Closed"; }).sort(function (a, b) { return riskScore(b) - riskScore(a); });
    var gaps = [];
    onList().forEach(function (f) { if (f.id === "iso27001") return; D.requirements[f.id].forEach(function (it) { var c = reqCoverage(it.id); if (c.v === "gap" || c.v === "partial") gaps.push({ f: f, it: it, v: c.v }); }); });
    var wt = function (g) { return (g.v === "gap" ? 2 : 0) + (g.it.beyond ? 1 : 0); };
    gaps.sort(function (a, b) { return wt(b) - wt(a); });
    // balance: take gaps round-robin across frameworks so one framework cannot fill the list
    var byF = {}, order = [];
    gaps.forEach(function (g) { if (!byF[g.f.id]) { byF[g.f.id] = []; order.push(g.f.id); } byF[g.f.id].push(g); });
    var bal = [], more = true;
    for (var round = 0; more; round++) { more = false; order.forEach(function (k) { if (byF[k][round]) { bal.push(byF[k][round]); more = true; } }); }
    gaps = bal;
    var prevB = prevSnapshot();
    var late = S.actions.filter(actionLate), reviewDue = reviewList().filter(function (x) { return dueState(x.next) === "overdue"; });
    var offKpi = D.kpis.filter(function (k) { var v = S.kpis[k.id]; if (!v || v.value === "" || v.value == null) return false; var n = Number(v.value); return k.unit === "count" ? n > k.target : n < k.target; });
    var h = '<div class="toolbar noprint"><button class="btn" id="rpPrint">Print or save as PDF</button><button class="btn ghost" data-goto="reports">Back</button></div>' +
      '<article class="report"><header><p class="small muted">' + (catList().length > 1 ? "Information security and AI governance status" : catOn("ai") ? "AI governance status" : "Information security and compliance status") + ' · ' + esc(today()) + '</p><h1>' + esc(S.org || projName() || "Organisation") + '</h1>' + (S.scope ? '<p>' + esc(S.scope) + '</p>' : "") + '</header>' +
      '<h2>Coverage by framework</h2><table><thead><tr><th>Framework</th><th>Covered</th><th>Partial</th><th>Gap</th><th>N/A</th><th>Score</th>' + (prevB ? '<th>Change since ' + esc(prevB.date) + '</th>' : "") + '</tr></thead><tbody>' +
      byCat().map(function (g) { return (catList().length > 1 ? '<tr class="grouprow"><td colspan="' + (prevB ? 7 : 6) + '">' + esc(g.cat.name) + '</td></tr>' : "") + g.fws.map(function (f) { var s2 = fwSummary(f.id), sc = fwScore(s2); return '<tr><td>' + esc(f.short) + (f.id === "gdpr" && catList().length > 1 ? ' <span class="small muted">(also in AI governance)</span>' : "") + '</td><td>' + s2.covered + '</td><td>' + s2.partial + '</td><td>' + s2.gap + '</td><td>' + s2.na + '</td><td>' + sc + '%</td>' + (prevB ? '<td>' + (prevB.scores[f.id] == null ? "-" : delta(prevB.scores[f.id], sc)) + '</td>' : "") + '</tr>'; }).join(""); }).join("") +
      '</tbody></table><p class="small muted">Score counts partial coverage as half. ' + (catOn("sec") || catOn("ai") ? "Coverage is based on " + (catOn("sec") && catOn("ai") ? "implemented ISO 27001 controls (security) and ISO 42001 items (AI governance)" : catOn("sec") ? "implemented ISO 27001 controls" : "implemented ISO 42001 items") + " and direct assessments; requirements marked * also contain obligations beyond " + (catOn("sec") && catOn("ai") ? "those standards" : catOn("sec") ? "ISO 27001" : "ISO 42001") + "." : "Coverage is based on direct assessments.") + '</p>' +
      '<h2>Main gaps and partial items</h2>' + (gaps.length ? '<ol>' + gaps.slice(0, 10).map(function (g) { return '<li>' + esc(g.f.short + " " + (g.it.ref || g.it.id) + " " + g.it.name) + (g.it.beyond ? " *" : "") + ' <span class="pill s-' + g.v + '">' + COVTXT[g.v] + '</span></li>'; }).join("") + '</ol>' + (gaps.length > 10 ? '<p class="small muted">' + (gaps.length - 10) + ' more open items in the gap assessment reports.</p>' : "") : '<p>No open gaps.</p>') +
      '<h2>Top risks</h2>' + (open.length ? '<table><thead><tr><th>Risk</th><th>Inherent</th><th>Residual</th><th>Owner</th><th>Treatment due</th></tr></thead><tbody>' + open.slice(0, 8).map(function (r) { var rs = riskRes(r); return '<tr><td>' + esc(r.title) + '</td><td>' + riskScore(r) + ' ' + riskLevel(riskScore(r)) + '</td><td>' + (rs == null ? "not set" : rs + " " + riskLevel(rs)) + '</td><td>' + esc(r.owner || "") + '</td><td>' + esc(r.due || "") + '</td></tr>'; }).join("") + '</tbody></table>' : '<p>No open risks recorded.</p>') +
      '<h2>Attention points</h2><ul><li>' + late.length + ' overdue action' + (late.length === 1 ? "" : "s") + '</li><li>' + reviewDue.length + ' evidence or control review' + (reviewDue.length === 1 ? "" : "s") + ' overdue</li><li>' +
      (offKpi.length ? offKpi.length + ' KPI' + (offKpi.length === 1 ? "" : "s") + ' off target: ' + esc(offKpi.map(function (k) { return k.name + " (" + S.kpis[k.id].value + (k.unit === "%" ? "%" : "") + " vs " + k.target + (k.unit === "%" ? "%" : "") + ")"; }).join("; ")) : "All recorded KPIs on target") + '</li></ul>' +
      '<p class="small muted">Prepared with EU GRC Workbench. Mappings are professional judgement, not an audit opinion. ISO/IEC numbers and short titles are used for identification only; no text of the standards is included.</p></article>';
    el.innerHTML = h;
    $("#rpPrint", el).addEventListener("click", function () {
      document.body.classList.add("printing"); window.print(); setTimeout(function () { document.body.classList.remove("printing"); }, 500);
    });
  }
  function reviewList() {
    var out = [];
    S.evidence.forEach(function (e) { var n = evNext(e); if (n) out.push({ kind: "Evidence", name: e.title, next: n, open: function () { openEvidence(e.id); } , ref: "ev:" + e.id }); });
    D.iso27001.forEach(function (c) { var n = ctlNext(c.id); if (n) out.push({ kind: "Control", name: label(c) + " " + c.name, next: n, ref: "ctl:" + c.id }); });
    return out.sort(function (a, b) { return a.next < b.next ? -1 : 1; });
  }

  /* ---------- Due: one list of what is overdue or due soon, across all frameworks (1.22) ---------- */
  var dueView = { days: 30 };
  /* Frameworks an item counts for: the item itself, the requirements an ISO control supports, and direct links. */
  function fwsOf(id) {
    var out = [];
    var add = function (fw) { if (fw && vis(fw) && out.indexOf(fw) < 0) out.push(fw); };
    if (ISO[id]) { add("iso27001"); (D.map[id] || []).forEach(function (r) { if (REQ[r]) add(REQ[r].fw); }); }
    else if (REQ[id]) { add(REQ[id].fw); (XL[id] || []).forEach(function (x) { if (x.full) add(REQ[x.to].fw); }); (D.map42 && D.map42[id] || []).forEach(function (r) { if (REQ[r]) add(REQ[r].fw); }); }
    return out;
  }
  function dueItems(days) {
    var lim = inDays(days), out = [];
    var push = function (o) { if (o.date && o.date <= lim) out.push(o); };
    S.evidence.forEach(function (e) {
      var f = []; e.items.forEach(function (i) { fwsOf(i).forEach(function (x) { if (f.indexOf(x) < 0) f.push(x); }); });
      push({ date: evNext(e), what: "Evidence review", name: e.title, owner: e.owner, fws: f, attr: 'data-ev="' + esc(e.id) + '"' });
    });
    if (catOn("sec") && vis("iso27001")) D.iso27001.forEach(function (c) { var n = ctlNext(c.id); if (n) push({ date: n, what: "Control review", name: label(c) + " " + c.name, owner: (S.controls[c.id] || {}).owner, fws: fwsOf(c.id), attr: 'data-ctl="' + esc(c.id) + '"' }); });
    Object.keys(S.reqs || {}).forEach(function (rid) {
      var o = S.reqs[rid], R = REQ[rid]; if (!R || !vis(R.fw)) return;
      var nm = FW[R.fw].short + " " + (R.item.ref || rid) + " " + R.item.name;
      if (o.reviewed && o.status !== "na") push({ date: addMonths(o.reviewed, S.settings.reviewMonths), what: "Requirement review", name: nm, owner: o.owner, fws: fwsOf(rid), attr: 'data-req="' + esc(rid) + '"' });
      if (o.due && o.status !== "na" && reqCoverage(rid).v !== "covered") push({ date: o.due, what: "Target date", name: nm, owner: o.owner, fws: fwsOf(rid), attr: 'data-req="' + esc(rid) + '"' });
    });
    S.actions.forEach(function (a) { if (a.status !== "Done") push({ date: a.due, what: "Action", name: a.title, owner: a.owner, fws: a.link && !/^risk:/.test(a.link) ? fwsOf(a.link) : [], attr: 'data-act="' + esc(a.id) + '"' }); });
    S.risks.forEach(function (r) { if (r.status !== "Closed") push({ date: r.due, what: "Risk treatment", name: r.title, owner: r.owner, fws: [], attr: 'data-risk="' + esc(r.id) + '"' }); });
    S.risks.forEach(function (r) { if (r.status !== "Closed" && r.accBy && r.accReview) push({ date: r.accReview, what: "Risk acceptance review", name: r.title, owner: r.owner, fws: [], attr: 'data-risk="' + esc(r.id) + '"' }); });
    S.suppliers.forEach(function (sp) {
      var f = []; supFor(sp).forEach(function (i) { fwsOf(i).forEach(function (x) { if (f.indexOf(x) < 0) f.push(x); }); });
      push({ date: supNext(sp), what: "Supplier assessment", name: sp.name, owner: sp.owner, fws: f, attr: 'data-sup="' + esc(sp.id) + '"' });
      push({ date: sp.cEnd, what: "Supplier contract end", name: sp.name, owner: sp.owner, fws: f, attr: 'data-sup="' + esc(sp.id) + '"' });
    });
    S.incidents.forEach(function (ic) {
      if (ic.status === "Closed") return;
      incSteps(ic).forEach(function (x) { if (!x.sent && x.due) push({ at: x.due, step: x.k, date: ymd(x.due), what: "Incident report due " + dtl(x.due).slice(11), name: ic.title + ": " + x.reg + " " + x.t.charAt(0).toLowerCase() + x.t.slice(1), owner: ic.owner, fws: vis(x.reg.toLowerCase()) ? [x.reg.toLowerCase()] : [], attr: 'data-inc="' + esc(ic.id) + '"' }); });
    });
    Object.keys(S.miles || {}).forEach(function (fw) {
      if (!FW[fw] || !vis(fw)) return; var m = S.miles[fw];
      milesOf(fw).forEach(function (x) { var o = m[x[0]]; if (o && o.d && !o.done) push({ date: o.d, what: "Milestone", name: FW[fw].short + ": " + x[1], owner: "", fws: [fw], attr: 'data-miles="' + esc(fw) + '"' }); });
    });
    Object.keys(S.roundDue || {}).forEach(function (fw) { if (FW[fw] && vis(fw)) push({ date: S.roundDue[fw], what: "Assessment round", name: "Next " + FW[fw].short + " assessment round", owner: signOf(fw).prep, fws: [fw], attr: 'data-round="' + esc(fw) + '"' }); });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  function icsEsc(t) { return String(t || "").replace(/\\/g, "\\\\").replace(/[,;]/g, "\\$&").replace(/\r?\n/g, " "); }
  function dueIcs(list) {
    var d8 = function (d) { return d.replace(/-/g, ""); }, now = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    var L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//EU GRC Workbench//Due list//EN", "CALSCALE:GREGORIAN"];
    list.forEach(function (x, i) {
      var nx = new Date(x.date + "T00:00:00Z"); nx.setUTCDate(nx.getUTCDate() + 1);
      var key = (x.what + "-" + (x.step ? x.step + "-" : "") + x.attr.replace(/^data-|="|"$/g, "").replace(/[^A-Za-z0-9.-]/g, "") + "-" + d8(x.date)).replace(/\s+/g, "-"), desc = (x.owner ? "Owner: " + x.owner + ". " : "") + (x.fws.length ? "Counts for: " + x.fws.map(function (f) { return FW[f].short; }).join(", ") + "." : "");
      L.push("BEGIN:VEVENT", "UID:" + key + "@eu-grc-workbench", "DTSTAMP:" + now,
        x.at ? "DTSTART:" + x.at.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z" : "DTSTART;VALUE=DATE:" + d8(x.date),
        x.at ? "DTEND:" + new Date(x.at.getTime() + 1800000).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z" : "DTEND;VALUE=DATE:" + d8(nx.toISOString().slice(0, 10)),
        "SUMMARY:" + icsEsc(x.what + ": " + x.name));
      if (desc) L.push("DESCRIPTION:" + icsEsc(desc));
      L.push(
        "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsEsc(x.what + ": " + x.name), "TRIGGER:" + (x.at ? "-PT2H" : "-P7D"), "END:VALARM", "END:VEVENT");
    });
    L.push("END:VCALENDAR");
    /* Fold lines longer than 75 octets (RFC 5545 section 3.1), never inside a UTF-8 character. */
    var fold = function (ln) {
      var out = [], cur = "", n = 0;
      Array.from(ln).forEach(function (ch) { var b = unescape(encodeURIComponent(ch)).length; if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; n = 0; } cur += ch; n += b; });
      out.push(cur); return out.join("\r\n ");
    };
    return L.map(fold).join("\r\n") + "\r\n";
  }
  function renderDue() {
    var el = $("#view-due"), list = dueItems(dueView.days), late = list.filter(function (x) { return x.date < today(); }).length;
    var h = '<div class="view-head"><div><h1>Due</h1><p>Everything that is overdue or due soon, in one list for all your frameworks: evidence and control reviews, requirement reviews and target dates, actions and risk treatment. "Counts for" shows which frameworks each item affects.</p></div>' +
      '<div class="toolbar"><label class="small" for="dueDays">Show</label><select id="dueDays">' + [30, 60, 90, 365].map(function (d) { return '<option value="' + d + '"' + (dueView.days === d ? " selected" : "") + '>Overdue and next ' + (d === 365 ? "12 months" : d + " days") + '</option>'; }).join("") + '</select>' +
      '<button class="btn ghost" id="dueIcs"' + (list.length ? "" : " disabled") + '>Add to my calendar (.ics)</button></div></div>';
    h += '<p class="small"><strong>' + list.length + '</strong> item' + (list.length === 1 ? "" : "s") + (late ? ', <strong>' + late + ' overdue</strong>' : "") + '. Review dates come from the date last reviewed plus the review cycle (every ' + S.settings.reviewMonths + ' months, or the cycle set on each evidence record), unless you set a next review date. Milestones you plan per framework appear here too. The calendar file holds one event per item: all-day with a reminder a week before, or at the exact time with a reminder two hours before for incident reports. Import it into Outlook, Google Calendar or Apple Calendar. Nothing is sent anywhere.</p>';
    if (!list.length) h += '<div class="card"><p class="small muted">Nothing is overdue or due in this period. Dates appear here once you record when evidence, controls or requirements were last reviewed, and give actions and risks a due date.</p></div>';
    else h += '<div class="tablewrap"><table class="duetbl"><thead><tr><th>Date</th><th>Item</th><th class="hide-sm">Owner</th><th>Counts for</th></tr></thead><tbody>' + list.map(function (x) {
      return '<tr><td>' + duePill(x.date) + '</td><td><span class="small muted">' + esc(x.what) + '</span><br><button class="linkish" ' + x.attr + '>' + esc(x.name) + '</button></td><td class="hide-sm small">' + esc(x.owner || "") + '</td>' +
        '<td><div class="chips">' + x.fws.map(function (f) { return '<span class="chip fw-' + f + '">' + esc(FW[f].short) + '</span>'; }).join("") + '</div></td></tr>';
    }).join("") + '</tbody></table></div>';
    el.innerHTML = h;
    $("#dueDays", el).addEventListener("change", function () { dueView.days = Number(this.value) || 30; renderDue(); var dd = $("#dueDays"); if (dd) dd.focus(); });
    $("#dueIcs", el).addEventListener("click", function () { download("grc-due-" + stamp() + ".ics", dueIcs(list), "text/calendar;charset=utf-8"); });
  }

  /* ---------- Global search ---------- */
  function searchAll(q) {
    q = q.trim().toLowerCase(); if (q.length < 2) return [];
    var out = [];
    if (catOn("sec")) D.iso27001.forEach(function (c) { if ((label(c) + " " + c.name + " " + (c.desc || "")).toLowerCase().indexOf(q) >= 0) out.push({ t: "ISO 27001", n: label(c) + " " + c.name, a: "data-ctl", v: c.id }); });
    Object.keys(REQ).forEach(function (r) {
      var R = REQ[r]; if (!vis(R.fw)) return;
      if (((R.item.ref || "") + " " + r + " " + R.item.name + " " + (R.item.hint || "") + " " + (R.item.desc || "")).toLowerCase().indexOf(q) >= 0) out.push({ t: FW[R.fw].short, n: (R.item.ref || r) + " " + R.item.name, a: "data-req", v: r });
    });
    S.evidence.forEach(function (e) { if ((e.title + " " + (e.location || "")).toLowerCase().indexOf(q) >= 0) out.push({ t: "Evidence", n: e.title, a: "data-ev", v: e.id }); });
    S.actions.forEach(function (x) { if (x.title.toLowerCase().indexOf(q) >= 0) out.push({ t: "Action", n: x.title, a: "data-act", v: x.id }); });
    S.risks.forEach(function (x) { if ((x.title + " " + (x.threat || "")).toLowerCase().indexOf(q) >= 0) out.push({ t: "Risk", n: x.title, a: "data-risk", v: x.id }); });
    S.assets.forEach(function (x) { if (x.name.toLowerCase().indexOf(q) >= 0) out.push({ t: "Asset", n: x.name, a: "data-asset", v: x.id }); });
    S.suppliers.forEach(function (x) { if ((x.name + " " + (x.service || "")).toLowerCase().indexOf(q) >= 0) out.push({ t: "Supplier", n: x.name, a: "data-sup", v: x.id }); });
    S.incidents.forEach(function (x) { if (x.title.toLowerCase().indexOf(q) >= 0) out.push({ t: "Incident", n: x.title, a: "data-inc", v: x.id }); });
    if (catOn("ai")) S.aiSystems.forEach(function (x) { if ((x.name + " " + (x.purpose || "")).toLowerCase().indexOf(q) >= 0) out.push({ t: "AI system", n: x.name, a: "data-sys", v: x.id }); });
    return out.slice(0, 40);
  }
  function showSearch() {
    var box = $("#gResults"), q = $("#gSearch").value, res = searchAll(q);
    if (q.trim().length < 2) { box.hidden = true; return; }
    box.innerHTML = res.length ? res.map(function (r) { return '<button class="gres" ' + r.a + '="' + esc(r.v) + '"><span class="chip">' + esc(r.t) + '</span> ' + esc(r.n) + '</button>'; }).join("") : '<p class="small muted gres-empty">Nothing found.</p>';
    box.hidden = false;
  }


  /* ---------- Guide ---------- */
  function renderGuide() {
    var g = [
      ["start", "Getting started", '<ol>' +
        '<li><strong>Follow the path.</strong> The card <em>Your path to a complete gap assessment</em> on the Dashboard shows each step, what is done and what to do now. Unknown term? See the <a href="#" data-gloss="">Glossary</a>.</li>' +
        '<li><strong>Create a project</strong> for each organisation or certification scope: open the <em>Project</em> selector at the top right and choose <em>+ New project</em>. You can start empty or with the demo company. <em>Manage projects</em> in the same list renames, duplicates or deletes them.</li>' +
        '<li><strong>Choose what the project covers.</strong> Run the setup wizard (Dashboard) or press <em>Choose standards</em> at the top. Pick one or both categories, <em>Information security &amp; resilience</em> and <em>AI governance</em>, and the frameworks inside each. You can change this at any time; data of a category you switch off is kept.</li>' +
        '<li><strong>Fill in the anchor list of the category</strong> under Controls: ISO 27001 for Security (or answer the <a href="#" data-goto="questionnaire">questionnaire</a>, ' + D.questions.length + ' plain-language questions), ISO 42001 for AI governance. Already have a Statement of Applicability? Import it from Data.</li>' +
        '<li><strong>Look at each framework</strong> (Frameworks). Coverage is calculated for you. Assess directly what ISO 27001 does not cover, such as the DORA register of information.</li>' +
        '<li><strong>Record evidence and actions</strong>, then add risks and assets.</li>' +
        '<li><strong>Report</strong>: gap assessment reports per framework, the board report, the Statement of Applicability and the registers. See <a href="#" data-sec="g-reports">What each report contains</a>.</li></ol>'],
      ["glossary", "Glossary", '<p>Short explanations of the terms used in the tool. Article numbers point to the official text; the wording here is ours.</p><dl class="gloss">' +
        '<dt id="gl-gap">Gap assessment</dt><dd>A comparison of what your organisation does today with what a standard or law requires. Each difference is a gap; for each gap you name an owner, an action and a date. This tool keeps the result per framework.</dd>' +
        '<dt id="gl-requirement">Requirement</dt><dd>One obligation you must meet: an article or paragraph of a law, a clause of a standard, or a control. In the Framework view each row is one requirement.</dd>' +
        '<dt id="gl-control">Control</dt><dd>A measure that manages a risk, such as access reviews, backups or supplier checks. ISO 27001 lists 93 reference controls in Annex A; ISO 42001 lists 38 for AI.</dd>' +
        '<dt id="gl-annexa">Annex A</dt><dd>The list of reference controls at the end of ISO 27001 and ISO 42001. You decide which apply to you and record why in the Statement of Applicability.</dd>' +
        '<dt id="gl-soa">Statement of Applicability (SoA)</dt><dd>The document ISO 27001 asks for (clause 6.1.3 d) that lists every Annex A control, whether you apply it, why, and whether it is implemented. The tool builds it from your control statuses.</dd>' +
        '<dt id="gl-coverage">Covered, Partial, Gap, Not applicable</dt><dd>Covered: the requirement is met and you can show it. Partial: some of it is in place. Gap: nothing is in place yet. Not applicable: it does not apply to you, with the reason.</dd>' +
        '<dt id="gl-evidence">Evidence</dt><dd>A document, record, log or screenshot that shows a control works in practice, for example an approved policy, a signed review or a test report. An auditor will ask for it.</dd>' +
        '<dt id="gl-owner">Owner</dt><dd>The person responsible for a control, requirement or action. Every Yes or Partial answer should name one, so that the answer can be checked.</dd>' +
        '<dt id="gl-profile">Profile</dt><dd>A few questions per law about your organisation (type, size, role). Your answers take out the articles that do not apply to you, with the reason.</dd>' +
        '<dt id="gl-indicative">Indicative</dt><dd>A judgement made by this tool, such as an article marked not applicable or an AI system classification. Check it before you rely on it; it is not legal advice.</dd>' +
        '<dt id="gl-proportionality">Proportionality</dt><dd>The rule that you apply a requirement in a way that fits your size, risk profile and the nature, scale and complexity of your services (for example DORA Art. 4, CBC Para. 5). Smaller firms may do less, but not nothing.</dd>' +
        '<dt id="gl-finentity">Financial entity (DORA)</dt><dd>The types of company DORA applies to, listed in its Art. 2(1): banks, payment and e-money institutions, investment firms, insurers, crypto-asset service providers and others.</dd>' +
        '<dt id="gl-micro">Microenterprise (DORA)</dt><dd>A financial entity with fewer than 10 staff and an annual turnover or balance sheet of no more than EUR 2 million (DORA Art. 3(60)). Some DORA paragraphs do not apply to it.</dd>' +
        '<dt id="gl-simplified">Simplified ICT risk management framework (DORA Art. 16)</dt><dd>A lighter set of rules for some small firms, such as small and non-interconnected investment firms and exempted payment or e-money institutions. It replaces DORA Art. 5 to 15.</dd>' +
        '<dt id="gl-ict3p">ICT third-party service provider</dt><dd>A company that provides you with digital or data services, such as cloud, software or data centre services. DORA Art. 28 to 30 set the rules for using them.</dd>' +
        '<dt id="gl-register">Register of information (DORA Art. 28(3))</dt><dd>The list of all your contracts with ICT third-party service providers, in the format set by the EU, that you keep up to date and give to your supervisor.</dd>' +
        '<dt id="gl-ctpp">Critical ICT third-party provider</dt><dd>A provider the European Supervisory Authorities have designated as critical for the financial sector (DORA Art. 31). It is overseen directly at EU level.</dd>' +
        '<dt id="gl-incident">Major ICT-related incident (DORA)</dt><dd>An ICT incident with a high adverse impact on the network and information systems that support critical or important functions, judged with the criteria of DORA Art. 18. It must be reported to your supervisor (Art. 19).</dd>' +
        '<dt id="gl-tlpt">Threat-led penetration testing (TLPT)</dt><dd>An advanced test that imitates a real attacker against live production systems (DORA Art. 26 and 27). Only firms selected by their supervisor must do it, at least every 3 years.</dd>' +
        '<dt id="gl-esas">ESAs</dt><dd>The European Supervisory Authorities: EBA (banking), EIOPA (insurance and pensions) and ESMA (securities and markets). They draft the detailed DORA rules.</dd>' +
        '<dt id="gl-rts">RTS and ITS</dt><dd>Regulatory and implementing technical standards: detailed rules under a law, drafted by the ESAs and adopted by the Commission as regulations. They are binding like the law itself.</dd>' +
        '<dt id="gl-ess">Essential and important entity (NIS2)</dt><dd>The two groups of organisations NIS2 covers (Art. 3). The security duties are the same; essential entities are supervised more closely.</dd>' +
        '<dt id="gl-nis2ir">NIS2 Implementing Regulation (EU) 2024/2690</dt><dd>Detailed security and incident rules under NIS2 for digital service providers, such as cloud, data centre, DNS and managed service providers.</dd>' +
        '<dt id="gl-soc2">SOC 2</dt><dd>A report by an independent auditor on a service organisation\'s controls, against the AICPA Trust Services Criteria. Security (the Common Criteria) is always in scope; Availability, Confidentiality, Processing Integrity and Privacy are optional. A Type 1 report looks at the design of controls at a point in time, a Type 2 report also tests whether they worked over a period (often 6 to 12 months). It is an attestation, not a certification, and not an EU legal obligation.</dd>' +
        '<dt id="gl-csf">NIST CSF 2.0</dt><dd>The Cybersecurity Framework of the U.S. National Institute of Standards and Technology, version 2.0 (2024). It describes outcomes, not controls: 106 subcategories grouped in six Functions (Govern, Identify, Protect, Detect, Respond, Recover). A Current Profile describes where the organisation stands, a Target Profile where it wants to be. Voluntary, and widely used as a common language for boards and groups.</dd>' +
        '<dt id="gl-ctrl">Controller and processor (GDPR)</dt><dd>The controller decides why and how personal data is used (Art. 4(7)). The processor uses personal data only on the controller\'s instructions (Art. 4(8)). One organisation can be both, for different data.</dd>' +
        '<dt id="gl-special">Special categories of data (GDPR Art. 9)</dt><dd>Sensitive personal data, such as health or genetic data, biometric data used to identify people, racial or ethnic origin, religious or philosophical beliefs, political opinions, trade union membership and sex life or sexual orientation. Processing it is allowed only under Art. 9(2).</dd>' +
        '<dt id="gl-dpia">DPIA</dt><dd>Data protection impact assessment (GDPR Art. 35): a documented analysis of a processing that is likely to result in a high risk to people, done before the processing starts.</dd>' +
        '<dt id="gl-dpo">Data protection officer (DPO)</dt><dd>The person who advises on and monitors GDPR compliance (Art. 37 to 39). Required for public bodies and for some large-scale processing.</dd>' +
        '<dt id="gl-breach">Personal data breach</dt><dd>A security incident that leads to personal data being lost, destroyed, changed, disclosed or accessed without authorisation (GDPR Art. 4(12)). Notify the supervisory authority without undue delay and, where feasible, within 72 hours of becoming aware, unless it is unlikely to result in a risk to people (Art. 33).</dd>' +
        '<dt id="gl-aisys">AI system (EU AI Act)</dt><dd>A machine-based system, designed to operate with some autonomy, that infers from its input how to produce outputs such as predictions, content, recommendations or decisions (Art. 3(1)). Record yours in the AI systems register.</dd>' +
        '<dt id="gl-provider">Provider and deployer (EU AI Act)</dt><dd>The provider develops an AI system, or has it developed, and places it on the market or puts it into service under its own name or trademark (Art. 3(3)). Building an AI system for your own use also makes you a provider. The deployer uses an AI system under its authority (Art. 3(4)). Many companies are only deployers.</dd>' +
        '<dt id="gl-highrisk">High-risk AI system</dt><dd>An AI system that is a safety component of, or itself is, a product under the EU laws listed in Annex I and needs a third-party conformity assessment, or that is used for a purpose listed in Annex III, such as assessing the creditworthiness of people or recruitment (Art. 6). An Annex III system is not high-risk if it poses no significant risk (Art. 6(3)). Strict obligations apply.</dd>' +
        '<dt id="gl-gpai">General-purpose AI model</dt><dd>An AI model that can perform a wide range of different tasks, such as a large language model (Art. 3(63)). Its providers have their own obligations (Art. 53 and 54; Art. 55 adds more for models with systemic risk).</dd>' +
        '<dt id="gl-mgmt">Management body</dt><dd>The board of directors or equivalent body. DORA Art. 5, NIS2 Art. 20 and the CBC directive make it responsible for approving and overseeing risk management.</dd>' + '</dl>'],
      ["supfocus", "Supervisory focus (indicative)", '<p>A small <span class="sftag">Supervisory focus</span> badge marks requirements and questions where supervisors and authorities have publicly reported frequent weaknesses. Open it to read the finding, the authority, the date, the link to the publication and <em>what to check</em>.</p><ul>' +
        '<li><strong>Only official publications:</strong> supervisors and authorities themselves (for example ECB Banking Supervision, the ESAs, national supervisors, ENISA, the EDPB and data protection authorities). Each finding is summarised in our own words and dated; the link to the requirement is our judgement (indicative).</li>' +
        '<li><strong>It never changes a score, a status or an answer.</strong> It helps you decide where to look first: use <em>Supervisory focus only</em> in the Framework view filter or the questionnaire <em>Show</em> list. In the gap assessment report, open gaps on these requirements come first in the key findings.</li>' +
        '<li><strong>Where there is no badge:</strong> ISO 27001 and ISO 42001 have no supervisor, and certification bodies publish no statistics on frequent nonconformities; the NIST AI RMF is voluntary; no AI Act compliance findings have been published so far. The CBC has published no thematic findings, so CBC paragraphs carry ECB findings only where they match. NIS2 badges come from ENISA\'s sector maturity assessment (NIS360), not from inspections.</li>' +
        '<li><strong>Turn it off</strong> under Dashboard, <em>Organisation and scope</em>.</li></ul>' +
        '<p class="small muted">Sources (' + Object.keys(SFD.sources).length + ', research as of ' + esc(sfDate(SFD.asOf)) + '): ' + Object.keys(SFD.sources).map(function (k) { var sc = SFD.sources[k]; return '<a href="' + esc(sc.url) + '" target="_blank" rel="noopener">' + esc(sc.auth + ", " + sc.title) + '</a> (' + esc(sfDate(sc.date)) + '; ' + esc(sc.kind) + ')'; }).join("; ") + '.</p>'],
      ["cats", "Categories: Security and AI governance", '<p>The workbench has two categories. Switch between them with the <em>Category</em> buttons at the top; <em>Choose standards</em> sets which categories and frameworks the project uses.</p><ul>' +
        '<li><strong>Information security &amp; resilience.</strong> Anchor: ISO 27001. Frameworks: DORA, DORA RTS, NIS2, NIS2 Implementing Regulation, GDPR, CBC directive, SOC 2 and NIST CSF 2.0 (both voluntary, off by default). The questionnaire belongs here.</li>' +
        '<li><strong>AI governance.</strong> Anchor: ISO 42001. Frameworks: EU AI Act, NIST AI RMF and GDPR (the AI-relevant articles first). It also has the <em>AI systems</em> register and its own questionnaire.</li>' +
        '<li><strong>GDPR is one record in both categories.</strong> Whatever you set for a GDPR article in one category shows in the other.</li>' +
        '<li><strong>ISO 27001 and ISO 42001 are separate management systems</strong> (ISMS and AIMS) with their own scope, policy, risk assessment, audit and review, so neither sets the status of the other. The tool keeps them fully independent: no ISO 27001 status, answer or hint is used for ISO 42001.</li>' +
        '<li>Evidence, actions, risks, assets, reports and backups are shared by both categories. The Dashboard, Controls, Frameworks and Next steps show the category you are in.</li></ul>'],
      ["fill", "How filling in works", '<p>In the Security category ISO 27001 is the hub. Requirements of DORA, its RTS, NIS2, its Implementing Regulation, the GDPR, the CBC directive, SOC 2 and NIST CSF 2.0 are linked to ISO 27001 controls where a control requires the same activity; the others are assessed directly. In the AI governance category ISO 42001 is the anchor you assess directly.</p><ul>' +
        '<li><strong>Change a control once</strong> and every linked requirement in every framework updates.</li>' +
        '<li><strong>Coverage rule:</strong> a requirement is <em>Covered</em> when all its applicable linked controls are Implemented, <em>Partial</em> when some are started, <em>Gap</em> when none are. Controls marked not applicable are left out.</li>' +
        '<li><strong>Direct assessment:</strong> open a requirement to set your own assessment, owner, review and target dates. Your assessment overrides the calculation. If you mark it Covered or Partial, the tool offers to update the ISO controls behind it; nothing changes unless you tick them.</li>' +
        '<li><strong>+ regulatory specifics</strong> marks requirements with obligations that no ISO control covers (deadlines, registers, notifications). Covered there means the ISO side is in place; check the rest directly.</li>' +
        '<li><strong>Requirements with no ISO link</strong> (for example DORA Art. 4, 31(12) and 42(3), NIS2 Art. 3(4), 27 and 28, GDPR Art. 6, 30, 35 and 44-49, and AI-specific items in ISO 42001) are always assessed directly.</li>' +
        '<li><strong>Where it applies.</strong> DORA and NIS2 have a card in the Framework view with notes on Cyprus, the EEA and fines, with official sources and the date they were checked.</li>' +
        '<li><strong>Each framework stands on its own.</strong> It holds every article that sets an obligation for the organisation, linked to ISO or not, so a framework gap assessment is complete. DORA and its RTS have a <em>profile</em> at the top of the Framework view and of their questionnaires (entity type, microenterprise, simplified framework of Art. 16, TLPT, third-country critical providers). NIS2 and its Implementing Regulation share one (essential or important entity, financial entity under DORA, type of digital entity, established in the EU). GDPR has one in both categories (controller or processor, special categories, DPO and more). The CBC directive has one too (scope, group position, committees, securitisation, government intervention). The EU AI Act takes applicability from the AI systems register instead. Articles that do not apply show as <em>Not applicable (per profile)</em> with the reason, and paragraphs that do not apply to microenterprises are noted under each article. Articles addressed only to authorities are listed there as information.</li>' +
        '<li><strong>In AI governance the hub is ISO 42001.</strong> The EU AI Act articles and NIST AI RMF subcategories are linked to the ISO 42001 items that support them, with the same coverage rule. <em>+ more than ISO 42001</em> marks NIST subcategories that ask for more than the linked items.</li>' +
        '<li><strong>Quick editing:</strong> change status and owner straight in the Controls table; click the number or name to open all details. Tick several controls to bulk edit status, applicability, owner or justification.</li>' +
        '<li><strong>Typical evidence:</strong> each ISO 27001 control shows examples of evidence auditors usually ask for, in our own words, as a tick list. Tick what you have actually seen; the Controls table shows how many you have ticked. The ticks are a working aid: they do not change the status.</li>' +
        '<li><strong>Biggest wins</strong> on the Dashboard ranks the open ISO 27001 controls (or ISO 42001 items) by the open framework requirements that depend on them. It follows the links in the tool, not your risks, so use it to plan, not to set priorities on its own.</li>' +
        '<li><strong>Before you switch on a framework</strong>, <em>Choose standards</em> shows how many of its requirements are linked to the anchor standard, how many you assess on their own, and how what you already recorded would carry over (indicative).</li>' +
        '<li><strong>Owner filter:</strong> Controls, Frameworks and Actions can show only the items of one owner, so each person sees their own work.</li>' +
        '<li><strong>Filters</strong> you set show as chips above the table; click one to remove it, or <em>Clear all</em>. In Controls you can add several frameworks: the list keeps the controls that support all of them. <em>Not linked to any framework switched on</em> shows controls that count for ISO 27001 only.</li>' +
        '<li><strong>Needs attention</strong> on the Dashboard counts what is overdue or due in 30 days, and the controls with no status, no owner or no evidence. Click a count to open the matching list.</li>' +
        '<li><strong>Milestones:</strong> plan your own dates per standard or framework (gap assessment, remediation, internal audit, management review, Stage 1 and 2 for ISO; review, sign-off and your own target date for laws). The Dashboard shows them as a timeline, the Framework view shows the next one, and Due lists them. The tool adds no regulatory deadline.</li>' +
        '<li><strong>Review cycle per evidence:</strong> set monthly, quarterly, yearly or other cycles on each evidence record; the next review follows it.</li></ul>'],
      ["quest", "Questionnaires", '<p>Each category has a questionnaire for its anchor standard, and each framework has its own (DORA, DORA RTS, NIS2, NIS2 IR, GDPR, CBC, EU AI Act). Pick one with the tabs at the top of the Questionnaire page. The EU AI Act questionnaire shows only what applies to your AI systems, based on the register.</p><ul>' +
        '<li><strong>Anchor questionnaires.</strong> ' + D.questions.length + ' questions, one per ISO 27001 clause and Annex A control; ' + D.aiQuestions.length + ' questions, one per ISO 42001 item (clauses 4 to 10 and Annex A controls). Each answer belongs to one item only, so the picture stays clear. Questions are grouped by topic; open one group at a time, show only unanswered questions, or mark the unanswered controls of a group Not applicable with one reason (clauses 4 to 10 always apply, so they are left out). Applying them sets the anchor standard, and the frameworks of the category follow from it.</li>' +
        '<li><strong>Framework questionnaires</strong> ask about the requirements of one framework and set those requirements directly. Every framework questionnaire has one question per requirement (an article, or for CBC a paragraph or sub-paragraph), so each answer belongs to one requirement; DORA Art. 6 and 28 are long, so they have several questions and the article takes the lowest answer. After applying, you can choose which ISO controls behind them to update too; nothing changes there without your confirmation, because one requirement often covers only part of a control.</li>' +
        '<li><strong>What your answer must show.</strong> Every question lists, item by item, what has to be in place for the answer to cover it. Read it before answering: if one point is missing, the answer is Partial, not Yes.</li>' +
        '<li><strong>Answers.</strong> <em>Yes</em>: it exists, is approved, is applied in practice and you can show evidence. <em>Partial</em>: some of that is missing; set which items are in place and say what is missing. <em>No</em>: it does not exist. <em>Not applicable</em>: it does not apply to you; give the reason. <em>Not sure</em>: changes nothing.</li>' +
        '<li><strong>Details.</strong> For Yes and Partial, name the document or record and its owner, and when it was approved or last reviewed. The tool shows <em>Add: ...</em> until these are filled in. They are copied to the notes of each item when you apply.</li>' +
        '<li><strong>Evidence.</strong> <em>Add evidence</em> on a question records it once, linked to all the items the question covers; it then shows on every requirement of the other frameworks that those items support. Keep it simple: the name of the document or record and where it is kept is enough.</li>' +
        '<li><strong>Direct links between frameworks.</strong> Requirements on the same subject in different laws of one category are linked directly (for example DORA Art. 19 and NIS2 Art. 23, NIS2 Art. 21 and the NIS2 Implementing Regulation, EU AI Act Art. 27 and the GDPR DPIA). Each requirement shows its links under <em>Linked in other frameworks</em>, with any evidence recorded on the linked item. Questionnaire answers are offered through them. Most links cover only part of the other requirement, so a Yes or a No counts as Partial; Not applicable is never carried over, and answers to articles that do not apply to you (profile or AI systems register) are not used. Articles without a link are answered in their own framework. For financial entities DORA applies instead of NIS2 Art. 21 and 23 (NIS2 Art. 4). The links are indicative.</li>' +
        '<li><strong>Answer once, reuse it.</strong> An answer in one questionnaire is offered in the others through the direct links: in Security through ISO 27001 (for example, after DORA the ISO 27001 questionnaire shows which questions you already answered, which only in part, and what is left); in AI governance through ISO 42001 (EU AI Act answers feed ISO 42001, as Partial at most, and ISO 42001 answers feed the EU AI Act; ISO 27001 answers are never used for ISO 42001). Take one answer or all of them, check them, then apply. Where an item asks for more than its source, a Yes is offered only as Partial.</li>' +
        '<li><strong>Nothing changes until you apply.</strong> You see how many items will change first; statuses you already set are kept unless you choose to overwrite them.</li>' +
        '<li><strong>Applicability rules.</strong> Some answers decide others: for example, Not applicable to DORA Art. 28 (no ICT third-party services) marks the dependent third-party questions Not applicable, with the reason and the article. Only unanswered questions are changed, and they change back if you change the first answer. The rules are indicative; change any answer that does apply to you.</li>' +
        '<li><strong>Find your way.</strong> The section buttons show each section with answered and gap counts; <em>Next unanswered</em> takes you to the next open question; <em>Show</em> filters to unanswered questions, gaps (No or Partial) or answers missing details.</li>' +
        '<li><strong>Audit-ready answers.</strong> Tick it to require a justification and a document or record for Yes and Partial (and what is missing for No) before an answer is applied. Incomplete answers stay in the questionnaire and are listed when you apply.</li>' +
        '<li><strong>Answer in Excel.</strong> <em>Excel template</em> downloads every question with the answers so far. Fill it in, then <em>Import answers</em> (.xlsx or .csv): you see a preview, choose whether to keep or replace answers already recorded, and nothing is applied until you press Apply answers. The Apply panel lists every status change before you confirm.</li>' +
        '<li><strong>From a gap to a risk or an action.</strong> On a No or Partial answer, <em>Suggest a risk</em> opens a prefilled risk; you set likelihood and impact (indicative). <em>Plan actions from the library</em> proposes one action per requirement with a link to the official text.</li>' +
        '<li><strong>Example of a good answer</strong> (access rights): Yes · Document: Access Management Procedure v2 · Owner: IT Manager · Reviewed: 2026-09-15 · Evidence: quarterly access review reports Q1-Q3 2026. <strong>Not enough</strong>: "Yes, we review access" with no document, owner or record.</li>' +
        '<li>Export the answers to CSV as a record of the workshop. They are also in the Excel workbook and the backup.</li></ul>'],
      ["aisys", "AI systems register and the EU AI Act", '<p>The EU AI Act sets obligations by role and by the risk of each AI system. The register (tab <em>AI systems</em>, in the AI governance category) turns that into a list you can work with.</p><ol>' +
        '<li><strong>Add each AI system</strong> you build, use, import or distribute, and each general-purpose AI model you provide. Start with systems that make or support decisions about people, or that people interact with.</li>' +
        '<li><strong>Tick your role</strong>: provider, deployer, importer, distributor or authorised representative. One system can have more than one.</li>' +
        '<li><strong>Answer the classification helper</strong>: prohibited practices (Art. 5), Annex I products, Annex III use cases with the Art. 6(3) exception and profiling, and transparency (Art. 50). You get an indicative class, the key date and the articles that apply. <em>Not sure</em> answers are treated as high-risk until you confirm them.</li>' +
        '<li><strong>Impact assessment</strong>: each system has fields for the ISO 42001 impact assessment. Where the AI Act requires a fundamental rights impact assessment (Art. 27: public bodies and public service providers using Annex III systems, and credit scoring or life and health insurance pricing), the fields follow Art. 27(1).</li>' +
        '<li><strong>AI risks</strong>: add risks to a system from its panel or in the risk register; they appear on both.</li>' +
        '<li><strong>What it can do and audit priority</strong>: record whether the system only informs, recommends, or acts on its own. The register then gives an indicative audit priority (our own scoring: classification, autonomy, personal data, external supplier, missing owner or impact assessment, open high AI risks) and the Internal audit overview lists the systems to sample first.</li>' +
        '<li><strong>Completeness</strong>: suppliers marked under Suppliers as including AI features, with no system from them in the register, are flagged on both lists. The register also lists where AI systems are usually missed.</li>' +
        '<li><strong>The EU AI Act view</strong> (Frameworks) then keeps the articles that apply to at least one active system; the others count as not applicable. Retired systems do not count. You can always set an article yourself.</li></ol>' +
        '<ul><li><strong>Dates</strong> follow the consolidated text of 27 July 2026: prohibitions and AI literacy since 2 Feb 2025, general-purpose AI models since 2 Aug 2025, transparency from 2 Aug 2026, high-risk obligations from 2 Dec 2027 (Annex III) or 2 Aug 2028 (Annex I).</li>' +
        '<li><strong>Coverage</strong> of AI Act articles and NIST AI RMF subcategories is calculated from the ISO 42001 items linked to them. AI Act articles with legal specifics (deadlines, notifications, registration, CE marking) stay <em>Partial</em> at most until you assess them directly: ISO 42001 supports the AI Act but does not give conformity.</li>' +
        '<li><strong>Indicative only.</strong> The classification is a structured first view based on your answers, not legal advice. Confirm it with your legal or compliance function.</li></ul>'],
      ["next", "Next steps and progress", '<ul>' +
        '<li><strong>Next steps</strong> on the Dashboard lists what to do now: controls not started or without owner, implemented controls without evidence, requirements that need a direct assessment, gaps without actions, overdue actions and reviews, high risks without owner, missing backup. Click a line to go straight to the filtered list.</li>' +
        '<li><strong>Progress:</strong> a snapshot of every framework score is saved automatically once a month, and you can save one yourself (for example before and after a workshop). The Dashboard shows the change, the board report adds a change column and the gap assessment report states the progress.</li></ul>'],
      ["assess", "Running a gap assessment", '<p>Tip: in the Framework view, <em>Mark several as not applicable</em> scopes out a group of requirements at once with one rationale, which is kept in the notes of each requirement and shown in the reports.</p><p>Use the workbench for an internal readiness check, an advisory engagement or audit preparation. The same steps work for any framework in the project.</p><ol>' +
        '<li><strong>Create a project</strong> for the organisation or scope (one per client or entity), enter organisation and scope, and choose the frameworks.</li>' +
        '<li><strong>Record the current state</strong> of the ISO 27001 controls: run the questionnaire with the people involved, import an existing SoA, or fill in Controls directly. Every framework is calculated from this. Save a snapshot to mark the starting point.</li>' +
        '<li><strong>Assess what ISO 27001 does not cover.</strong> Open the requirements marked <em>+ regulatory specifics</em> or <em>no ISO 27001 link</em> and set your own assessment (for DORA, for example: register of information, incident reporting deadlines, TLPT).</li>' +
        '<li><strong>Write the findings.</strong> In each open control or requirement, fill in <em>Gap / finding</em> (what is missing or not working) and <em>Recommendation</em> (what should be done). Where you leave them empty the report generates them from your data and marks them <span class="auto">auto</span>.</li>' +
        '<li><strong>Plan the remediation.</strong> Use <em>Create actions for open gaps</em> in the framework view, then set owners and due dates.</li>' +
        '<li><strong>Set maturity and sign off.</strong> In the report, set the current and target maturity of each area (indicative 0 to 5 scale) and press <em>Sign-off</em> to record who prepared and who reviewed it, the dates and the status (Draft, Reviewed, Final). The report warns if the same person did both, or if statuses changed after the review.</li>' +
        '<li><strong>Repeat it.</strong> Close the round when the assessment is complete (for example yearly). The next report compares itself with the previous round, item by item, and the gap timeline shows when each gap opened and closed.</li>' +
        '<li><strong>Produce the report.</strong> Frameworks, <em>Gap assessment report</em> (or Reports). Add <em>Prepared by</em>, decide whether covered items appear in the detail, then print or save as PDF, or download it as Word (.docx) to edit before sending. The Excel workbook holds everything in one file.</li>' +
        '<li><strong>Review before sharing.</strong> Read every <span class="auto">auto</span> text, check evidence, and remember that the report reflects what was recorded: it is a self-assessment, not an audit opinion.</li></ol>'],
      ["evidence", "Evidence and reviews", '<ul>' +
        '<li>Record each document or record once (Evidence) and link it to controls or requirements. It then shows on every linked item, and on the requirements of other frameworks that share the same ISO controls.</li>' +
        '<li>Attach evidence straight from any control or requirement.</li>' +
        '<li>Next review defaults to the review cycle after the last review (12 months unless changed under Organisation and scope). Controls use their last review date the same way. The Dashboard lists what is overdue or due within 30 days.</li>' +
        '<li><strong>Due</strong> (under Manage) shows everything overdue or due soon in one list for all frameworks: evidence and control reviews, requirement reviews and target dates, actions and risk treatment, milestones you planned, each with the frameworks it counts for. <em>Add to my calendar</em> downloads an .ics file with a reminder before each date (a week before; two hours before for incident reports).</li>' +
        '<li><strong>Control health.</strong> Each implemented ISO 27001 control shows Healthy, At risk or Critical. Critical: no evidence, or all its evidence overdue for review. At risk: no owner, a control review overdue or never done, evidence due within 30 days or an overdue action. Filter Controls by health under <em>More filters</em>. Indicative rules, not an audit opinion.</li>' +
        '<li><strong>Evidence index.</strong> In the Framework view, <em>Evidence index (CSV)</em> lists each applicable requirement with its supporting controls and every evidence record behind it: location, owner, last and next review. Hand it to an auditor as the index of your evidence. The Excel workbook has it for all active frameworks.</li>' +
        '<li><strong>History.</strong> Every change of a control\'s status or of your assessment of a requirement is kept with its date and shown in the item\'s panel (last 50 changes per item).</li></ul>'],
      ["actions", "Actions", '<ul><li>Add actions with an owner and due date from any control or requirement, from the Actions tab, or in bulk for the open gaps of a framework.</li>' +
        '<li>Overdue actions are highlighted on the Dashboard and counted in the board report.</li></ul>'],
      ["audit", "Internal audit (ISO 27001 and ISO 42001)", '<ul><li><strong>Its own area.</strong> Press <em>Internal audit</em> next to the categories at the top. It has an Overview, the Checklist, Findings and the Audit report; Evidence, Actions, Due, Data and the Guide stay available. Press Security or AI governance to go back.</li>' +
        '<li><strong>One audit per standard</strong>, for the standards switched on in the project. ISO 27001: ' + AUDS.iso27001.data.checks.filter(function (c) { return !auIsAnnex(c); }).length + ' checks for clauses 4 to 10 (by sub-clause) and one for each of the 93 Annex A controls, grouped in the four themes: organizational, people, physical and technological. ISO 42001: ' + AUDS.iso42001.data.checks.filter(function (c) { return !auIsAnnex(c); }).length + ' checks for clauses 4 to 10 and one for each of the 38 Annex A controls. Each check has an audit question and what to check (documents, records, interviews, samples), in our own words and indicative.</li>' +
        '<li><strong>How to run it:</strong> 1. Plan: Audit details (objectives, scope, criteria, method and sampling, dates, team, independence). 2. Audit: tap a result for each check (Conforms, OFI, Minor NC, Major NC, N/A; tap again to clear) and note the evidence you saw. The section buttons show progress per clause and theme; <em>Next not audited</em> takes you to the next open check. 3. Raise a finding for every nonconformity and improvement point. 4. Agree correction, root cause, corrective action, owner and due date. 5. Print the report; close each nonconformity only after checking that the corrective action worked.</li>' +
        '<li>Annex A controls you marked not applicable under Controls are flagged: audit the reason for the exclusion. Each Annex A check also shows the status you gave the control under Controls, so you can compare the claim with what you saw.</li>' +
        '<li>' + esc(AU_DEF) + '</li>' +
        '<li><strong>Findings</strong> list every finding of both audits, with filters for open, overdue and closed. Tick <em>Track in Actions</em> to see a corrective action under Actions and Due; closing the finding closes the action. <em>Start a new audit</em> (in Audit details) clears results and closed findings but keeps open findings for follow-up.</li>' +
        '<li>Results are the auditor\'s judgement, not a certification decision. The conformity figure counts conforming checks (with or without an improvement point) out of the audited checks, leaving out not applicable ones; it is indicative.</li></ul>'],
      ["risks", "Risks and assets", '<ul><li>Risks use a 5 by 5 scale: score = likelihood × impact.</li>' +
        '<li>Link each risk to an asset and to the ISO controls that treat it.</li>' +
        '<li>Set a <strong>target risk</strong> (the level you aim for, within your risk appetite). The register shows whether the residual risk is above it.</li>' +
        '<li><strong>Risk acceptance</strong>: record who accepted the remaining risk, when, and when to revisit it. The register flags open risks with treatment Accept, or with residual risk above target, that have no signed acceptance. Revisit dates appear in Due.</li>' +
        '<li>Assets carry confidentiality, integrity and availability ratings and a flag for supporting a critical or important function under DORA.</li></ul>'],
      ["suppliers", "Suppliers and ICT third parties", '<ul><li>Record each supplier once: what it does for you, whether it provides ICT services or processes personal data for you, whether it supports a critical or important function (DORA), contract dates, exit plan, processor contract and when you last assessed it.</li>' +
        '<li>The list flags what needs attention: a critical ICT provider without a tested exit plan, a supplier never assessed, an expired contract, a processor without a processor contract, or (with AI governance on) a supplier whose product includes AI but has no system in the AI systems register. Next assessments and contract ends appear in Due.</li>' +
        '<li>It is a working list for ISO 27001 A.5.19 to A.5.22, DORA Art. 28 to 30, NIS2 Art. 21(2)(d) and GDPR Art. 28. It is not the reporting template of the DORA register of information, which your authority defines.</li></ul>'],
      ["incidents", "Incidents and reporting deadlines", '<ul><li>Record when you became aware of an incident and tick each law under which you assessed it as reportable: NIS2 (significant incident), DORA (major ICT-related incident) or the GDPR (personal data breach).</li>' +
        '<li>The tool shows each report that follows and its deadline: NIS2 Art. 23 (early warning 24 hours, or 6 when you choose Cyprus as the national NIS2 law, notification 72 hours, final report one month), DORA Art. 19 with the time limits of Delegated Regulation (EU) 2025/301 Art. 5 (initial 4 hours after classification and at the latest 24 hours after awareness, intermediate 72 hours, final one month), GDPR Art. 33 (72 hours where feasible) and Art. 34 (without undue delay).</li>' +
        '<li>Enter the date and time you sent each report; the next deadline follows from it. Times use this device\'s time zone. Check national rules, weekend and holiday rules and your authority\'s templates. The clocks are a working aid, not legal advice.</li></ul>'],
      ["documents", "Policies and expected documents", '<ul><li>Evidence records can carry a type (policy, procedure, plan, record and more), a version, who approved it and when. The register shows <em>Approved</em>, <em>Renew soon</em>, <em>Review overdue</em> or <em>Not approved</em> for policies, procedures, plans and standards.</li>' +
        '<li><em>Documents each framework expects</em>, at the end of the Evidence register, lists the documents the switched-on frameworks ask for in writing, with the clause or article, and how many you have recorded. Indicative: one document can cover several lines and your auditor may expect more. The tool gives no policy templates.</li></ul>'],
      ["reports", "What each report contains", '<p>All reports use the data of the open project and only its active frameworks. PDF reports open in the tool and print or save as PDF; CSV files open in Excel. Every export ends with a licensing notice row.</p>' +
        '<div class="tablewrap"><table><thead><tr><th>Report</th><th>Where</th><th>What it contains</th><th>Use it for</th></tr></thead><tbody>' +
        '<tr><td><strong>Excel workbook</strong><br><span class="small muted">.xlsx, all in one</span></td><td>Reports</td><td>Sheets: summary with scores (and the previous snapshot), Statement of Applicability for ISO 27001 and ISO 42001, gap assessment for every active framework, actions, risks, evidence, questionnaire answers (Security and AI governance), the AI systems register, notice. Header row frozen and filtered.</td><td>Working copy for consultants and compliance teams; sharing with people who use Excel.</td></tr>' +
        '<tr><td><strong>Gap assessment report</strong><br><span class="small muted">PDF, Word (.docx) and CSV, per framework</span></td><td>Frameworks; Reports</td><td>1. Executive summary: score, counts of covered, partial and gap, open actions, weakest area. 2. Coverage by area (chapter, theme or clause group). 3. Key findings: up to 8, gaps first, each with gap and recommendation. 4. Detailed assessment: reference, requirement, status, gap / finding, recommendation, evidence, owner and target date. 5. Remediation plan: open actions with owner, due date, status and overdue flag. 6. Method and limitations.<br>CSV columns: framework, reference, requirement, area, status, assessed directly, gap / finding, recommendation, written or auto, owner, target date, evidence, supporting ISO 27001 items with status, beyond ISO 27001.</td><td>Gap assessments, readiness reviews, advisory deliverables, audit preparation.</td></tr>' +
        '<tr><td><strong>Internal audit report (ISO 27001, ISO 42001)</strong><br><span class="small muted">PDF; checklist and findings as CSV</span></td><td>Internal audit</td><td>Audit details, summary and conclusion, results by clause and Annex A group, every finding with correction, root cause, corrective action and verification, and the result and evidence of every check.</td><td>Internal audits under clause 9.2 of each standard; follow-up of corrective actions under 10.2.</td></tr>' +
        '<tr><td><strong>Board report</strong><br><span class="small muted">PDF</span></td><td>Reports</td><td>Coverage and score for every active framework; main gaps and partial items, balanced across frameworks; top open risks with score, owner and treatment date; attention points: overdue actions, overdue reviews, KPIs off target.</td><td>Management body, board or steering committee updates.</td></tr>' +
        '<tr><td><strong>Statement of Applicability (ISO 27001)</strong><br><span class="small muted">CSV</span></td><td>Reports</td><td>Every clause and Annex A control: number, title, applicable, justification, implementation status, owner, evidence, last reviewed.</td><td>Certification, surveillance audits; can be imported back.</td></tr>' +
        '<tr><td><strong>ISO 42001 SoA</strong><br><span class="small muted">CSV</span></td><td>Reports</td><td>Every Annex A control of ISO 42001 with the same columns as the ISO 27001 SoA.</td><td>AI management system certification.</td></tr>' +
        '<tr><td><strong>Gap report</strong><br><span class="small muted">CSV, per framework</span></td><td>Frameworks; Reports</td><td>Each requirement: reference, name, coverage, assessed directly, supporting ISO 27001 items (ISO 42001 items for the EU AI Act and NIST AI RMF) and their status, gap / finding, recommendation, notes, obligations beyond the anchor standard.</td><td>Working list in Excel; quick status for one regulation.</td></tr>' +
        '<tr><td><strong>Evidence register</strong><br><span class="small muted">CSV</span></td><td>Reports</td><td>Evidence title, type, version, location, owner, last review or approval, review cycle, next review, document status, the expected documents it covers and the controls and requirements it supports.</td><td>Audit evidence requests; review planning.</td></tr>' +
        '<tr><td><strong>Evidence index</strong><br><span class="small muted">CSV per framework; sheet in the workbook</span></td><td>Frameworks; Reports</td><td>Each applicable requirement: reference, name, coverage, supporting controls with status, and one row per evidence record with location, owner, last and next review and review status. Requirements without evidence are listed too.</td><td>Audit evidence requests; finding gaps in evidence.</td></tr>' +
        '<tr><td><strong>Suppliers</strong><br><span class="small muted">CSV; sheet in the workbook</span></td><td>Suppliers</td><td>Each supplier: service, type, critical function, rating, functions and data, location, subcontractors, contract dates, exit plan, processor contract, last and next assessment, owner, open points, the controls and requirements it relates to.</td><td>Third-party risk reviews; preparing the DORA register of information.</td></tr>' +
        '<tr><td><strong>Incidents</strong><br><span class="small muted">CSV; sheet in the workbook</span></td><td>Incidents</td><td>Each incident: awareness and classification time, laws it is reportable under, every report with its deadline and when it was sent, status, owner, impact, cause, lessons learned.</td><td>Incident log; evidence of timely reporting.</td></tr>' +
        '<tr><td><strong>Actions</strong><br><span class="small muted">CSV</span></td><td>Reports</td><td>Action, what it is for, owner, due date, status, created and closed dates, notes.</td><td>Remediation tracking.</td></tr>' +
        '<tr><td><strong>Risk register</strong><br><span class="small muted">CSV</span></td><td>Reports</td><td>Risk, threat, asset, AI system, likelihood, impact, score and level, treatment, treating controls, owner, due date, status.</td><td>Risk committee; ISO 27001 clause 6 and 8 evidence.</td></tr>' +
        '<tr><td><strong>Full mapping table</strong><br><span class="small muted">CSV</span></td><td>Reports</td><td>Every link between an ISO 27001 control, or an ISO 42001 item, and a requirement of the active frameworks.</td><td>Explaining or checking how frameworks connect.</td></tr>' +
        '<tr><td><strong>Questionnaire answers</strong><br><span class="small muted">CSV</span></td><td>Questionnaire</td><td>Area, question, answer, notes, the ISO 27001 (or ISO 42001) items covered, date answered.</td><td>Workshop record.</td></tr>' +
        '<tr><td><strong>AI systems register</strong><br><span class="small muted">CSV</span></td><td>AI systems; Reports</td><td>Each AI system or model: purpose, type, role, status, owner, supplier, indicative classification, key date, AI Act articles that apply, impact assessment status and dates, personal data, notes.</td><td>AI inventory for management, auditors and the DPO; first view of AI Act obligations.</td></tr>' +
        '<tr><td><strong>Backup</strong><br><span class="small muted">JSON</span></td><td>Data</td><td>Full backup: every project. Single backup: the open project. Statuses, findings, questionnaires, evidence, actions, risks, assets, AI systems, KPIs, snapshots. Not the licensed texts.</td><td>Moving to another device; keeping a copy.</td></tr>' +
        '</tbody></table></div>' +
        '<h3>Import from Excel</h3><p>Save your sheet as CSV. First column: the ISO 27001 control number (A.5.1 or 5.1). Optional columns, recognised by their headers: <em>Status</em> (Implemented, In progress, Not started, Not applicable), <em>Applicable</em> (Yes/No), <em>Justification</em>, <em>Owner</em>, <em>Evidence</em>, <em>Last reviewed</em> (YYYY-MM-DD). Commas or semicolons both work. You see a preview before anything changes; empty cells keep the current value. The SoA exported by this tool can be imported back.</p><p>ISO 42001 has its own import on the Data page: first column the clause or Annex A number (6.1.2, Cl. 9 or A.6.2.4). Keep a Name column: ISO 42001 shares numbers with ISO 27001 and, for 6.1.2 to 6.1.4, between its clauses and Annex A, so the name decides; rows whose name fits neither are skipped, not guessed. Sub-clause rows such as 9.1, 9.2 and 9.3 count towards their clause, and the weakest status is used. A file that looks like the other standard is refused, so one SoA never overwrites the other.</p>'],
      ["data", "Your data, projects and backups", '<ul>' +
        '<li>Everything is stored in this browser on this device. Nothing is sent to a server; the page cannot make network calls.</li>' +
        '<li>Another browser, another device or clearing browser data means an empty workbench. <strong>Download a full backup</strong> (all projects) from Data regularly and restore it wherever you need it. A reminder appears when the last backup is older than 14 days.</li>' +
        '<li><strong>Auto-save to a file</strong> (Chrome and Edge on a computer): choose a file once, for example in a synced folder, and every change is written to it. After a browser restart, press <em>Resume auto-save</em> once.</li>' +
        '<li>Each project is a separate workspace with its own frameworks and data. Switch, create or manage projects with the <em>Project</em> selector at the top right (on phones, under Menu).</li>' +
        '<li>Licensed standard texts you load yourself stay in this browser and are never exported.</li></ul>'],
      ["updates", "Keeping up to date", '<p>Every Monday a script checks EUR-Lex (including the EU AI Act), iso.org, the Central Bank of Cyprus announcements and NIST (AI RMF) for new amendments, versions, revisions, directives or circulars. Changes are reviewed by hand before the mappings are updated. When the reference data changes you see a short note on what changed; your own data is not touched. The Dashboard of each project also lists the requirements of its own frameworks that are new or were updated (summary, applicability rule or ISO link), with their coverage then and now, until you mark them as reviewed. The status of each source is under About.</p>'],
      ["copyright", "Copyright and licensing", '<ul>' +
        '<li><strong>ISO/IEC standards are copyrighted</strong> by ISO and IEC. This tool shows only clause and control numbers with their official short titles, used to identify them. It contains no control text, guidance or other content of the standards. Buy the standards from ISO or your national standards body (in Cyprus: CYS).</li>' +
        '<li>The one-line summaries under each control are <strong>our own plain-language descriptions</strong>, written from general practice. They are not the wording of the standards and do not replace them.</li>' +
        '<li>EU acts are cited by article number and official heading from EUR-Lex; notes are our own words. CBC entries are English summaries, not an official translation.</li>' +
        '<li>Please do not add copyrighted text to shared copies, exports or forks of this tool. If you hold a licence, load the texts locally (Data).</li>' +
        '<li><strong>Code:</strong> GNU AGPL-3.0. Changed versions that are shared or offered online must publish their source under the same licence and keep the attribution "EU GRC Workbench by Iakovos Ellinas".</li>' +
        '<li><strong>Mapping data, summaries and descriptions:</strong> CC BY-NC-SA 4.0. Free to use for your own organisation (also inside a company), study and research, with credit. Selling it, putting it in a paid product or using it for paid services to third parties, such as consulting or audit engagements, needs written permission from the author.</li>' +
        '<li>Mappings are professional judgement at article level. A link means the control contributes evidence, not that it satisfies the requirement in full. This tool is not legal advice or an audit opinion.</li></ul>'],
      ["keys", "Shortcuts", '<ul><li><kbd>/</kbd> search everything</li><li><kbd>Esc</kbd> close the side panel or search</li></ul>']
    ];
    $("#view-guide").innerHTML = '<div class="prose"><h1>Guide</h1><p>How to fill in the workbench, how the frameworks connect and what you may and may not do with the content.</p>' +
      '<nav class="toc" aria-label="Guide contents">' + g.map(function (x) { return '<a href="#" data-sec="g-' + x[0] + '">' + esc(x[1]) + '</a>'; }).join("") + '</nav>' +
      g.map(function (x) { return '<section id="g-' + x[0] + '"><h2>' + esc(x[1]) + '</h2>' + x[2] + '</section>'; }).join("") + '</div>';
    $all("[data-sec]", $("#view-guide")).forEach(function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); var t = document.getElementById(a.dataset.sec); if (t) t.scrollIntoView({ block: "start" }); });
    });
  }

  /* Small screens: the header folds into one Menu button. */
  function setMenu(open) {
    var b = $("#menuBtn"), m = $("#topMenu"); if (!b || !m) return;
    b.setAttribute("aria-expanded", open ? "true" : "false"); m.classList.toggle("open", !!open);
  }
  function showGloss(id) {
    go("guide");
    var t = document.getElementById(id ? "gl-" + id : "g-glossary") || document.getElementById("g-glossary");
    if (!t) return;
    t.scrollIntoView({ block: "start" });
    if (id) { t.classList.add("flash"); setTimeout(function () { t.classList.remove("flash"); }, 2500); }
  }

  /* ---------- Panel ---------- */
  var lastFocus = null;
  function openPanel(title, html, bind) {
    lastFocus = document.activeElement;
    $("#panelTitle").textContent = title;
    $("#panelBody").innerHTML = html;
    $("#panel").hidden = false;
    if (bind) bind($("#panelBody"));
    var f = $("#panelBody input, #panelBody select, #panelBody textarea, #panelBody button");
    (f || $("#panelClose")).focus();
  }
  function closePanel() {
    if ($("#panel").hidden) return;
    $("#panel").hidden = true; $("#panelBody").innerHTML = "";
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }


  /* ---------- Owners (shared filter) ---------- */
  function ownersList() {
    var m = {};
    function add(o) { o = String(o || "").trim(); if (o) m[o] = 1; }
    Object.keys(S.controls).forEach(function (k) { add(S.controls[k].owner); });
    Object.keys(S.reqs).forEach(function (k) { add(S.reqs[k].owner); });
    S.actions.forEach(function (a) { add(a.owner); }); S.evidence.forEach(function (e) { add(e.owner); }); S.risks.forEach(function (r) { add(r.owner); });
    return Object.keys(m).sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; });
  }
  function ownerSelect(id) {
    var list = ownersList();
    if (OWN && OWN !== "__none" && list.indexOf(OWN) < 0) OWN = "";
    return '<select id="' + id + '" class="ownsel" aria-label="Filter by owner"><option value="">All owners</option>' +
      list.map(function (o) { return '<option' + (OWN === o ? " selected" : "") + '>' + esc(o) + '</option>'; }).join("") +
      '<option value="__none"' + (OWN === "__none" ? " selected" : "") + '>No owner</option></select>';
  }
  /* A requirement belongs to an owner if it is theirs, or (when it has no owner) if one of its ISO controls is theirs. */
  function reqOwnerMatch(rid) {
    var o = (S.reqs[rid] || {}).owner;
    if (OWN === "__none") return !o;
    if (o) return ownerMatch(o);
    return supRaw(rid).some(function (c) { return ownerMatch(ISO[c] ? (S.controls[c] || {}).owner : (S.reqs[c] || {}).owner); });
  }
  function ownerMatch(o) { if (!OWN) return true; o = String(o || "").trim(); return OWN === "__none" ? !o : o === OWN; }
  function bindOwner(el, id, rerender) { var s = $("#" + id, el); if (s) s.addEventListener("change", function () { OWN = this.value; rerender(); }); }
  function ownDatalist() { return '<datalist id="ownList">' + ownersList().map(function (o) { return '<option value="' + esc(o) + '">'; }).join("") + '</datalist>'; }
  function hasEv(id) { return !!((S.controls[id] || {}).evidence) || evShared(id).length > 0; }
  function isSetCtl(id) { var c = S.controls[id]; return !!c && (c.applicable === false || (c.status && c.status !== "none")); }
  function hasData() { return Object.keys(S.controls).length > 0 || Object.keys(S.reqs).length > 0 || S.risks.length > 0 || S.assets.length > 0 || S.evidence.length > 0 || S.actions.length > 0 || S.aiSystems.length > 0 || S.suppliers.length > 0 || S.incidents.length > 0 || Object.keys(S.quest || {}).length > 0 || auHas(); }

  /* ---------- Questionnaire ---------- */
  var QANS = [["yes", "Yes"], ["partly", "Partial"], ["no", "No"], ["na", "Not applicable"], ["unsure", "Not sure"]];
  var QMAP = { yes: "impl", partly: "prog", no: "none", na: "na" };
  /* ---------- Questionnaires ----------
     One per anchor standard (ISO 27001 in Security, ISO 42001 in AI governance) and one per framework.
     Answers are kept per question; "Apply" writes them to the items the questionnaire covers. */
  var qsel = {}, qview = { filter: "all", open: {} };
  var QCOV = { impl: "covered", prog: "partial", none: "gap", na: "na" };
  var QFROM = { covered: "impl", partial: "prog", gap: "none", na: "na" };
  function qSets(cat) {
    var out = [];
    if (cat === "sec" && vis("iso27001")) out.push({ key: "iso27001", label: "ISO 27001", Q: D.questions });
    if (cat === "ai" && vis("iso42001")) out.push({ key: "iso42001", label: "ISO 42001", Q: D.aiQuestions });
    catFws(cat).forEach(function (f) { var Q = (D.fwQuestions || {})[f.id]; if (Q && Q.length) out.push({ key: f.id, label: f.short, Q: Q }); });
    return out;
  }
  function qSet() {
    var cat = curCat(), sets = qSets(cat), s = sets.filter(function (x) { return x.key === qsel[cat]; })[0] || sets[0];
    if (!s) return null;
    var ctlKind = s.key === "iso27001", anchor = s.key === "iso27001" || s.key === "iso42001";
    var Q = s.Q, hidden = 0, app = null;
    if (s.key === "aiact") {
      app = aiAppMap();
      if (!app.known) app = null;
    } else if (!anchor && profOf(s.key)) {
      /* Frameworks with a profile (DORA, RTS, NIS2, GDPR, CBC): questions and articles that the profile rules out are hidden */
      app = { by: {} }; D.requirements[s.key].forEach(function (it) { var pa = profApplies(it.id); if (!pa || pa.on) app.by[it.id] = true; });
    }
    if (app) Q = Q.filter(function (q) { var keep = q.items.some(function (i) { return app.by[i]; }); if (!keep) hidden++; return keep; });
    return { key: s.key, sets: sets, Q: Q, hidden: hidden, anchor: anchor, ctl: ctlKind,
      std: ctlKind ? "ISO 27001" : s.key === "iso42001" ? "ISO 42001" : FW[s.key].short,
      appliedKey: s.key === "iso27001" ? "_applied" : s.key === "iso42001" ? "_appliedAi" : "_applied_" + s.key,
      /* AI Act: only the articles that apply per the AI systems register. */
      items: function (q) { var it = q.controls || q.items; return app ? it.filter(function (i) { return app.by[i]; }) : it; },
      st: function (id) { return ctlKind ? ctlStatus(id) : QFROM[reqCoverage(id).v]; },
      isSet: function (id) { return ctlKind ? isSetCtl(id) : !!(S.reqs[id] || {}).status; },
      lbl: function (id) { return ctlKind ? label(ISO[id]) : REQ[id] ? REQ[id].item.ref : id; },
      chip: function (id) { return ctlKind ? '<button class="chip" data-ctl="' + esc(id) + '">' + esc(label(ISO[id])) + '</button>' : supChip(id).replace('fw-iso42001', 'fw-' + (REQ[id] ? REQ[id].fw : "")); } };
  }
  /* A worked example of a strong and a weak answer, built from the evidence the question asks for. */
  function qExample(q) {
    var ev = (q.ev || []).slice();
    return '<details class="qex small"><summary>Example of a good answer</summary>' +
      (q.good ? '<p><strong>What good looks like:</strong> ' + esc(q.good) + '</p>' : "") +
      '<p><strong>Strong Yes:</strong> every point under <em>What your answer must show</em> is met. Name the document or record' + (ev.length ? ' (here: <em>' + esc(ev.join("; ")) + '</em>)' : "") + ', its owner, and when it was approved or last reviewed. Keep it up to date and review it at the interval you set (often yearly), or after a change. Be ready to show that it is applied in practice, for example with a log, report, ticket or minutes.</p>' +
      '<p><strong>Partial instead:</strong> it exists but is a draft, out of date or not applied everywhere, or one of the points above is missing. Say exactly what is missing, for example "approved, but not tested this year".</p>' +
      '<p><strong>Not applicable:</strong> if the question does not apply to you (for example it is for providers of high-risk AI, or for entities selected for TLPT), answer Not applicable and say why.</p>' +
      '<p><strong>Weak answer:</strong> "Yes, we do this" with no document, owner or date, or a Yes based on a plan that has not started. An auditor will treat it as a gap.</p></details>';
  }
  var QSTEXT = { impl: "Implemented", prog: "In progress", none: "Not started", na: "Not applicable" };
  /* Details an answer still needs, so that it can stand as evidence of what is in place. */
  function qMissing(a) {
    var m = [];
    if (!a || !a.a) return m;
    var strict = S.settings && S.settings.strict;
    if (a.a === "yes" || a.a === "partly") { if (!a.doc) m.push("document or record"); if (!a.owner) m.push("owner"); }
    if (strict && (a.a === "yes" || a.a === "partly") && !a.why) m.push("justification");
    if (a.a === "partly" && !a.gap) m.push("what is missing");
    if (strict && a.a === "no" && !a.gap) m.push("what is missing");
    if (a.a === "na" && !a.gap) m.push("reason");
    return m;
  }
  function qEvidence(QS, q) {
    var its = QS.items(q);
    return S.evidence.filter(function (e) { return e.items.some(function (x) { return its.indexOf(x) >= 0; }); });
  }
  /* ---------- Reuse of answers between questionnaires ----------
     Through the hub (ISO 27001 controls or ISO 42001 items) and through direct links between frameworks of the
     same category (xlinks). Nothing is applied by itself: the user takes a suggestion, then applies the questionnaire as usual. */
  var QWORD = { impl: "yes", prog: "partly", none: "no", na: "na" };
  /* Questionnaires that can lend answers to each other in the current category.
     kind: c27 = ISO 27001, c42 = ISO 42001, fw = a framework. In AI governance ISO 27001 lends answers to GDPR only, never to ISO 42001. */
  var FWD42 = D.map42 || {};
  function qKind(key) { return key === "iso27001" ? "c27" : key === "iso42001" ? "c42" : "fw"; }
  function qReuseSets() {
    var cat = curCat(), out = [];
    if (vis("iso27001")) out.push({ key: "iso27001", label: "ISO 27001", kind: "c27", ctl: true, Q: D.questions });
    if (cat === "ai" && vis("iso42001")) out.push({ key: "iso42001", label: "ISO 42001", kind: "c42", ctl: false, Q: D.aiQuestions });
    catFws(cat).forEach(function (f) { var Q = (D.fwQuestions || {})[f.id]; if (Q && Q.length) out.push({ key: f.id, label: f.short, kind: "fw", ctl: false, Q: Q }); });
    return out;
  }
  /* Items of the source questionnaire that require the same activity as item c of the target. */
  function qLinks(tKind, c, sKind) {
    if (tKind === "c27") return sKind === "fw" ? (D.map[c] || []) : [];
    if (tKind === "c42") return sKind === "fw" ? (FWD42[c] || []) : [];   // ISO 27001 does not count for ISO 42001
    var R = REQ[c]; if (!R) return [];
    if (sKind === "fw") return (XL[c] || []).map(function (x) { return x.to; });   // direct link between two frameworks
    return AIFW[R.fw] ? (sKind === "c42" ? REV42[c] || [] : []) : (sKind === "c27" ? REV[c] || [] : []);
  }
  /* A source item counts only if it applies to you: not ruled out by the profile or the AI systems register. */
  function srcOn(i) {
    if (!REQ[i]) return true;
    if (REQ[i].fw === "aiact") { var am = aiAppMap(); return !am.known || !!am.by[i]; }
    var pa = profApplies(i); return !pa || pa.on;
  }
  /* For one question: what the answered questions of the other side say about its items. */
  function qReuse(QS, q) {
    var tKind = qKind(QS.key), its = QS.items(q), A = S.quest || {}, per = {}, src = [];
    qReuseSets().forEach(function (s) {
      if (s.key === QS.key) return;
      s.Q.forEach(function (oq) {
        var a = A[oq.id]; if (!a || !QMAP[a.a] || a.reused) return;   // an answer that was itself taken from elsewhere is not a source
        var oits = (oq.controls || oq.items).filter(srcOn), used = false;
        if (!oits.length) return;
        its.forEach(function (c) {
          var links = qLinks(tKind, c, s.kind);
          oits.forEach(function (oi) {
            if (links.indexOf(oi) < 0) return;
            var to = a.a === "partly" ? qPartOf(oits, a, oi) : QMAP[a.a];
            /* An EU AI Act duty applies per system and role, not to the whole AI management system: never more than Partial for ISO 42001. */
            if (tKind === "c42" && s.kind === "fw" && to === "impl") to = "prog";
            else if (tKind === "fw" && s.kind === "fw") {
              /* Framework to framework: Not applicable in one law says nothing about the other; a "part" link counts at most as Partial. */
              if (to === "na") return;
              var xl = (XL[oi] || []).filter(function (x) { return x.to === c; })[0];
              if ((to === "impl" || to === "none") && !(xl && xl.full)) to = "prog";   // a partial link says only that part is in place or missing
            }
            else if (tKind !== "c27" && to === "impl" && REQ[c] && REQ[c].item.beyond) to = "prog";   // the item asks for more than the source covers
            var p = per[c];
            if (!p) per[c] = to;
            else if (p === "na" || (to !== "na" && QRANK[to] < QRANK[p])) per[c] = to;
            used = true;
          });
        });
        if (used) src.push({ set: s.label, q: oq, a: a });
      });
    });
    if (!src.length) return null;
    var reached = its.filter(function (c) { return per[c]; }), full = reached.length === its.length;
    var vals = reached.map(function (c) { return per[c]; }), same = vals.every(function (v) { return v === vals[0]; });
    var ans = full ? (same ? QWORD[vals[0]] : "partly") : "";
    var withDoc = src.filter(function (x) { return x.a.doc || x.a.owner; })[0];
    return { src: src, per: per, reached: reached, full: full, ans: ans, doc: withDoc ? withDoc.a : null,
      sets: src.map(function (x) { return x.set; }).filter(function (x, i, arr) { return arr.indexOf(x) === i; }) };
  }
  function qReuseTake(QS, q, r) {
    S.quest = S.quest || {};
    var o = S.quest[q.id] || {};
    if (r.ans) {
      o.a = r.ans; o.date = today();
      if (r.ans === "partly") { o.per = {}; QS.items(q).forEach(function (c) { o.per[c] = r.per[c] || "prog"; }); }
      if (r.ans === "na" && !o.gap) { var g = r.src.map(function (x) { return x.a.gap; }).filter(Boolean)[0]; if (g) o.gap = g; }
      if (r.ans === "partly" && !o.gap) o.gap = "Check against " + QS.std + ": parts reused from " + r.sets.join(", ") + ".";
    }
    if (!r.ans) o.pre = r.per;   // partly answered elsewhere: the covered items are prefilled when the user picks Partial
    if (r.doc) { if (!o.doc && r.doc.doc) o.doc = r.doc.doc; if (!o.owner && r.doc.owner) o.owner = r.doc.owner; if (!o.when && r.doc.when) o.when = r.doc.when; }
    o.reused = r.sets.join(", "); delete o.rule;
    S.quest[q.id] = o;
    qRulesAll();
  }
  function qReuseBox(QS, q, a) {
    if (a.a) return a.reused ? '<p class="small qreused">Answer taken from ' + esc(a.reused) + '. Check that it holds for ' + esc(QS.std) + ' too before you apply.</p>' : "";
    var r = qReuse(QS, q); if (!r) return "";
    var srcTxt = r.src.slice(0, 3).map(function (x) { return esc(x.set) + ' "' + esc(x.q.text.slice(0, 80)) + (x.q.text.length > 80 ? "..." : "") + '": <strong>' + esc(qAnsText(x.a)) + '</strong>'; }).join("<br>");
    return '<div class="qreuse"><p class="small"><strong>Already answered in ' + esc(r.sets.join(", ")) + '</strong> for ' + r.reached.length + ' of ' + QS.items(q).length + ' items of this question.</p><p class="small">' + srcTxt + (r.src.length > 3 ? "<br>+" + (r.src.length - 3) + " more" : "") + '</p>' +
      (r.ans ? '<button class="btn small" data-qreuse="' + esc(q.id) + '">Use this answer: ' + esc(qAnsText({ a: r.ans })) + '</button>'
        : (a.pre ? '<span class="small muted">Taken: pick Partial (or Yes) and the covered items are prefilled; set the other items yourself.</span>' : '<button class="btn ghost small" data-qreuse="' + esc(q.id) + '">Prefill the ' + r.reached.length + ' covered item' + (r.reached.length === 1 ? "" : "s") + (r.doc ? ", document and owner" : "") + '</button> <span class="small muted">Then pick Partial and set the other items yourself.</span>')) + '</div>';
  }
  /* Number of unanswered questions per questionnaire that can take a full answer from another one (for Next steps). */
  function qReuseCount() {
    var A = S.quest || {}, out = [];
    qReuseSets().forEach(function (s) {
      var QS = { key: s.key, ctl: s.ctl, std: s.label, Q: s.Q, items: function (q) { return q.controls || q.items; } };
      if (s.key === "iso27001" && curCat() === "ai") return;     // ISO 27001 only lends answers (to GDPR) in AI governance
      if (s.key === "aiact") { var am = aiAppMap(); if (am.known) { QS.items = function (q) { return q.items.filter(function (i) { return am.by[i]; }); }; QS.Q = s.Q.filter(function (q) { return QS.items(q).length; }); } }
      else if (s.kind === "fw" && profOf(s.key)) QS.Q = s.Q.filter(function (q) { return q.items.some(function (i) { var pa = profApplies(i); return !pa || pa.on; }); });
      var n = QS.Q.filter(function (q) { if (A[q.id] && A[q.id].a) return false; var r = qReuse(QS, q); return r && r.ans; }).length;
      if (n) out.push({ key: s.key, std: s.label, n: n });
    });
    return out;
  }
  /* Summary at the top of a questionnaire: what can be reused and what is still to answer. */
  function qReuseSummary(QS) {
    var A = S.quest || {}, can = [], part = [], left = [];
    QS.Q.forEach(function (q) {
      if (A[q.id] && A[q.id].a) return;
      var r = qReuse(QS, q);
      if (r && r.ans) can.push(q); else if (r) part.push(q); else left.push(q);
    });
    var partNew = part.filter(function (q) { return !(A[q.id] || {}).pre; }).length;
    if (!can.length && !part.length) return "";
    var link = function (q) { return '<li><a href="#q-' + esc(q.id) + '" data-qjump="' + esc(q.id) + '">' + esc(q.text.slice(0, 110)) + (q.text.length > 110 ? "..." : "") + '</a></li>'; };
    return '<div class="card qreusecard"><p><strong>Reuse what you already answered.</strong> ' +
      (QS.key === "iso42001" ? 'Your EU AI Act answers are linked to these ISO 42001 items where an item supports the article. They count at most as Partial: an AI Act duty covers single systems, not the whole AI management system. ISO 27001 answers are not used here: the AI management system is separate.' :
       AIFW[QS.key] ? 'Your ISO 42001 answers, and your answers in the other questionnaires of this category through direct links between laws, are linked to these requirements; where the requirement asks for more, a Yes counts only as Partial, and Not applicable elsewhere is never carried over.' :
       QS.ctl ? 'Your answers in the framework questionnaires are linked to ISO 27001 controls where a control requires the same activity.' : 'Your ISO 27001 answers, and your answers in the other frameworks of this category through direct links (for example DORA Art. 19 and NIS2 Art. 23), are linked to these requirements; where the requirement asks for more, a Yes counts only as Partial, and Not applicable elsewhere is never carried over.') + '</p>' +
      '<ul class="small qreusel"><li><strong>' + can.length + '</strong> unanswered question' + (can.length === 1 ? "" : "s") + ' can take an answer from another questionnaire.</li>' +
      '<li><strong>' + part.length + '</strong> are answered elsewhere only for some of their items.</li>' +
      '<li><strong>' + left.length + '</strong> are not covered by any other answer: still to answer for ' + esc(QS.std) + '.</li></ul>' +
      (can.length || partNew ? '<button class="btn small" id="qReuseAll">' + (can.length ? 'Use ' + can.length + ' answer' + (can.length === 1 ? "" : "s") + (partNew ? ' and prefill ' + partNew + ' in part' : '') : 'Prefill ' + partNew + ' question' + (partNew === 1 ? "" : "s") + ' in part') + '</button> <span class="small muted">You can change any of them; nothing is applied until you press Apply answers.</span>' : "") +
      (left.length ? '<details class="small"><summary>What is left for ' + esc(QS.std) + ' (' + left.length + ')</summary><ul>' + left.map(link).join("") + '</ul></details>' : "") +
      (part.length ? '<details class="small"><summary>Answered only in part elsewhere (' + part.length + ')</summary><ul>' + part.map(link).join("") + '</ul></details>' : "") + '</div>';
  }
  function qCard(QS, q, n) {
    var a = (S.quest || {})[q.id] || {}, its = QS.items(q), now = { impl: 0, prog: 0, none: 0, na: 0 };
    its.forEach(function (c) { now[QS.st(c)]++; });
    var miss = qMissing(a), evs = qEvidence(QS, q), per = a.per || {};
    var rl = qRuleOf(q.id), rfrom = qRulesFrom(q.id);
    var qsl = qSrcLinks(QS, q);
    var h = '<div class="card q" id="q-' + esc(q.id) + '"><p class="small muted qof">Question ' + n + ' of ' + QS.Q.length + '</p><p class="qtext"><span class="qn">' + n + '</span>' + esc(q.text) + '</p>' +
      (q.refs || qsl ? '<p class="small muted qsrc">' + (q.refs ? 'Reference: ' + esc(q.refs) : "") + (qsl ? (q.refs ? " · " : "") + 'Official source: ' + qsl : "") + '</p>' : "") +
      sfBox(sfUniq(its), false) +
      (a.rule && rl ? '<p class="small qrule"><strong>Set to Not applicable by your answer to question ' + (qNumIn(QS, a.rule) || "") + '</strong> (' + esc(rl.ref) + '). Indicative: if it does apply to you, change the answer.</p>' : "") +
      (rfrom.length ? '<p class="small muted qrulehint">If you answer Not applicable here, ' + rfrom.map(function (r) { var ns = r.then.map(function (t) { return qNumIn(QS, t); }).filter(Boolean); return ns.length ? 'question' + (ns.length === 1 ? " " : "s ") + ns.join(", ") + (ns.length === 1 ? " is" : " are") + ' also marked Not applicable (' + esc(r.ref) + ')' : ""; }).filter(Boolean).join("; ") + ', unless already answered.</p>' : "");
    var bul = (q.bullets || []).filter(function (b) { return its.indexOf(b[0]) >= 0; });
    if (bul.length) h += '<div class="qguide"><p class="qgh">What your answer must show</p><ul class="qbul">' + bul.map(function (b) {
      return '<li><span class="qref">' + esc(QS.lbl(b[0])) + '</span> ' + esc(b[1]) + '</li>'; }).join("") + '</ul></div>';
    h += '<p class="small qev"><strong>Evidence to keep:</strong> ' + esc((q.ev && q.ev.length ? q.ev.join("; ") : q.good) || "") + '</p>' + qExample(q) +
      '<div class="qans" role="radiogroup" aria-label="Answer to question ' + n + '">' + QANS.map(function (x) {
        return '<label class="qopt' + (a.a === x[0] ? " on" : "") + '"><input type="radio" name="qa-' + esc(q.id) + '" value="' + x[0] + '" data-q="' + esc(q.id) + '"' + (a.a === x[0] ? " checked" : "") + '> ' + x[1] + '</label>';
      }).join("") + '</div>' + qReuseBox(QS, q, a);
    if (a.a === "partly" && its.length > 1) h += '<div class="qper"><p class="small"><strong>Which parts are in place?</strong> Set each item; they are applied one by one.</p>' + its.map(function (c) {
      var v = per[c] || (a.pre || {})[c] || "prog";
      return '<div class="qperrow"><span class="qref">' + esc(QS.lbl(c)) + '</span> <select data-qp="' + esc(q.id) + '" data-it="' + esc(c) + '" aria-label="Status of ' + esc(QS.lbl(c)) + '">' +
        ["impl", "prog", "none", "na"].map(function (k) { return '<option value="' + k + '"' + (v === k ? " selected" : "") + '>' + QSTEXT[k] + '</option>'; }).join("") + '</select></div>';
    }).join("") + '</div>';
    if (a.a && a.a !== "unsure") h += '<div class="qdet">' +
      (a.a === "yes" || a.a === "partly" ? '<label class="wide">Justification: how it is met' + (S.settings.strict ? " (required)" : "") + '<input type="text" data-qf="why" data-qid="' + esc(q.id) + '" value="' + esc(a.why || "") + '" placeholder="e.g. Policy approved by the board on 2026-03-01 and applied to all staff"></label>' : "") +
      '<label>Document or record<input type="text" data-qf="doc" data-qid="' + esc(q.id) + '" value="' + esc(a.doc || "") + '" placeholder="e.g. Access Control Policy v3"></label>' +
      '<label>Owner<input type="text" data-qf="owner" data-qid="' + esc(q.id) + '" value="' + esc(a.owner || "") + '"></label>' +
      '<label>Approved or last reviewed<input type="date" data-qf="when" data-qid="' + esc(q.id) + '" value="' + esc(a.when || "") + '"></label>' +
      (a.a !== "yes" ? '<label class="wide">' + (a.a === "na" ? "Reason it does not apply" : "What is missing") + (S.settings.strict || a.a !== "no" ? " (required)" : "") + '<input type="text" data-qf="gap" data-qid="' + esc(q.id) + '" value="' + esc(a.gap || "") + '"></label>' : "") + '</div>' +
      (miss.length ? '<p class="small qmiss">Add: ' + esc(miss.join(", ")) + '</p>' : "");
    if (a.a === "no" || a.a === "partly") { var rk = qRiskOf(q.id), libFw = QS.key; h += '<div class="toolbar qgapbar">' +
      (rk ? '<button class="btn ghost small" data-qrisk="' + esc(q.id) + '">Open the linked risk (' + riskScore(rk) + (riskRes(rk) != null ? " to " + riskRes(rk) : "") + ')</button>' : '<button class="btn ghost small" data-qrisk="' + esc(q.id) + '">Suggest a risk from this gap</button>') +
      (itemsOf(libFw) ? '<button class="btn ghost small" data-qlib="' + esc(q.id) + '">Plan actions from the library</button>' : "") + '</div>'; }
    h += '<textarea class="qnote" data-qn="' + esc(q.id) + '" rows="1" placeholder="Discussion notes (optional)" aria-label="Notes for question ' + n + '">' + esc(a.note || "") + '</textarea>' +
      '<div class="small qevrow"><strong>Evidence on these items:</strong> ' + (evs.length ? evs.slice(0, 4).map(function (e) { return '<button class="linkish" data-ev="' + esc(e.id) + '">' + esc(e.title) + '</button>'; }).join(", ") + (evs.length > 4 ? " +" + (evs.length - 4) : "") : '<span class="muted">none yet</span>') +
      ' <button class="btn ghost small" data-qev="' + esc(q.id) + '">Add evidence</button></div>' +
      '<div class="small muted qcov">Covers ' + its.length + ' item' + (its.length === 1 ? "" : "s") + ': <span class="chips">' + its.map(QS.chip).join("") + '</span>' +
      ' · now ' + ["impl", "prog", "none", "na"].filter(function (k) { return now[k]; }).map(function (k) { return now[k] + " " + statusText(k).toLowerCase(); }).join(", ") + '</div></div>';
    return h;
  }
  function renderQuestionnaire() {
    var el = $("#view-questionnaire"), QS = qSet(), A = S.quest || {};
    if (!QS) { el.innerHTML = '<div class="view-head"><div><h1>Questionnaire</h1><p>Turn on a standard or framework in this category to use its questionnaire.</p></div></div>'; return; }
    var Q = QS.Q, done = Q.filter(function (q) { return A[q.id] && A[q.id].a; }).length;
    var inc = Q.filter(function (q) { return qMissing(A[q.id]).length; }).length;
    var h = '<div class="view-head"><div><h1>Questionnaire: ' + esc(QS.std) + '</h1><p>' + Q.length + ' questions in plain language' +
      (QS.anchor ? ' that cover every ' + QS.std + ' clause and Annex A control' + (QS.key === "iso42001" ? '; the EU AI Act and NIST AI RMF views follow from it.' : '; the frameworks of this category follow from it.') : ' on the requirements of ' + esc(FW[QS.key].name) + '.') +
      ' Each question lists what your answer must show. Nothing changes until you apply the answers. New to the terms? See the <a href="#" data-gloss="">glossary</a>.</p></div>' +
      '<div class="toolbar"><button class="btn" id="qApply">Apply answers to ' + esc(QS.std) + '</button><button class="btn ghost" id="qCsv">Export answers (CSV)</button>' +
      '<button class="btn ghost" id="qTpl">Excel template</button><input type="file" id="qImp" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" class="vh"><label class="btn ghost fileb" for="qImp">Import answers</label>' +
      '<button class="btn ghost" id="qClear">Clear answers</button></div></div>';
    if (QS.sets.length > 1) h += '<div class="tabs2 qsets" role="tablist" aria-label="Questionnaire">' + QS.sets.map(function (s) {
      return '<button role="tab" data-qset="' + esc(s.key) + '" aria-selected="' + (s.key === QS.key) + '"' + (s.key === QS.key ? ' class="on"' : "") + '>' + esc(s.label) + '</button>'; }).join("") + '</div>';
    if (QS.key === "gdpr" && curCat() === "ai") h += '<p class="fwnote small">This is the full GDPR questionnaire, the same as in the Security category; answers are shared. Questions on Art. 5, 6, 7, 9, 13 to 15, 17, 21, 22, 25, 28, 30, 35, 36 and 44-49 are the most relevant to AI systems.</p>';
    if (QS.hidden) h += '<p class="fwnote small">' + QS.hidden + ' question' + (QS.hidden === 1 ? " is" : "s are") + ' hidden because ' + (QS.key === "aiact" ? 'the articles do not apply to any active system in your <a href="#" data-goto="aisystems">AI systems register</a>.' : (QS.key === "cbc" ? 'the paragraphs' : QS.key === "soc2" ? 'the criteria' : 'the articles') + ' do not apply according to the ' + esc(FW[QS.key].short) + ' profile above (also in the Framework view).') + '</p>';
    var qpf = !QS.anchor && profOf(QS.key);
    /* The profile sits here too, so profile, questions and Apply are one page. */
    if (qpf) h += (profAnswered(qpf.key) < qpf.def.fields.length ? '<p class="fwnote small"><strong>Step 1: answer the ' + esc(qpf.def.title) + ' below.</strong> Questions on ' + (qpf.key === "cbc" ? "paragraphs" : qpf.key === "soc2" ? "criteria" : "articles") + ' that do not apply to you are then hidden (' + esc(qpf.def.qhint || "for example Art. 16 or Art. 5 to 14, depending on the simplified framework") + ').</p>' : "") + profCard(qpf, QS.key);
    if (Q.length && done === Q.length) h += '<div class="card fwnote qnext"><strong>All ' + Q.length + ' questions answered.</strong> ' + (A[QS.appliedKey] ? "" : 'Press <em>Apply answers to ' + esc(QS.std) + '</em> above, then continue. ') + pathContinue().replace('class="btn"', 'class="btn small"') + '</div>';
    h += '<div class="card qprog"><strong id="qDone">' + done + ' of ' + Q.length + ' answered</strong>' + (inc ? ' <span class="small qmiss">' + inc + ' answer' + (inc === 1 ? " needs" : "s need") + ' details</span>' : "") + (A[QS.appliedKey] ? ' <span class="small muted">Last applied ' + esc(A[QS.appliedKey]) + '</span>' : "") +
      '<div class="bar" role="img" aria-label="' + done + ' of ' + Q.length + ' answered"><span class="b-ok" data-w="' + (Q.length ? Math.round(done / Q.length * 100) : 0) + '"></span></div>' +
      '<p class="small"><strong>How to answer.</strong> <strong>Yes</strong>: it exists, is approved, is applied in practice and you can show evidence. <strong>Partial</strong>: some of that is missing; set which parts are in place and say what is missing. ' +
      '<strong>No</strong>: it does not exist. <strong>Not applicable</strong>: it does not apply to you; give the reason. <strong>Not sure</strong>: changes nothing. ' +
      'For Yes and Partial, name the document or record and its owner, so that the answer can be checked.</p>' +
      '<label class="check small"><input type="checkbox" id="qStrict"' + (S.settings.strict ? " checked" : "") + '> Audit-ready answers: require a justification and a document or record (and what is missing for No) before an answer is applied</label></div>' + qNavHtml(QS);
    h += qReuseSummary(QS);
    /* Questions are grouped by topic. Each group opens and closes and shows its own progress. */
    var areas = [], byArea = {};
    Q.forEach(function (q, i) { if (!byArea[q.area]) { byArea[q.area] = []; areas.push(q.area); } byArea[q.area].push({ q: q, n: i + 1 }); });
    var isAns = function (q) { return A[q.id] && A[q.id].a; };
    var naN = function (list) { return list.filter(function (x) { return !isAns(x.q) && !qIsClause(QS, x.q); }).length; };
    /* Many small groups (e.g. one article each): show them all open, so nobody has to open each one. */
    var smallGroups = areas.length && Q.length / areas.length < 3;
    var firstOpen = areas.filter(function (ar) { return byArea[ar].some(function (x) { return !isAns(x.q); }); })[0];
    var fcnt = function (f) { return Q.filter(function (q) { return qMatch(A[q.id], f, QS.items(q)); }).length; };
    if (qview.filter === "sf" && !fcnt("sf")) qview.filter = "all";
    h += '<div class="toolbar qtools"><label class="small" for="qFilter">Show</label><select id="qFilter">' + QFILT.filter(function (f) { return f[0] !== "sf" || fcnt("sf"); }).map(function (f) { return '<option value="' + f[0] + '"' + (qview.filter === f[0] ? " selected" : "") + '>' + f[1] + ' (' + fcnt(f[0]) + ')</option>'; }).join("") + '</select>' +
      '<button class="btn ghost small" id="qNext">Next unanswered</button>' +
      '<button class="btn ghost small" id="qOpenAll">Open all groups</button><button class="btn ghost small" id="qCloseAll">Close all groups</button></div>';
    areas.forEach(function (ar, ai) {
      var list = byArea[ar], dn = list.filter(function (x) { return isAns(x.q); }).length, key = QS.key + "|" + ar;
      var open = qview.open[key] != null ? qview.open[key] : (smallGroups || ar === firstOpen);
      var shown = list.filter(function (x) { return qMatch(A[x.q.id], qview.filter, QS.items(x.q)); });
      if (qview.filter === "sf" && !shown.length) return;
      h += '<details class="qgrp" data-area="' + esc(key) + '"' + (open ? " open" : "") + '><summary><span class="qarea">' + esc(ar) + '</span> <span class="small muted qgcount">' + dn + ' of ' + list.length + ' answered</span>' + (dn === list.length ? ' <span class="pill s-impl">Done</span>' : "") + '</summary>' +
        (naN(list) ? '<div class="toolbar qnabar"><button class="btn ghost small" data-qna="' + esc(ar) + '">Mark the ' + naN(list) + ' unanswered here Not applicable</button></div>' : "") +
        '<div class="qlist">' + (shown.length ? shown.map(function (x) { return qCard(QS, x.q, x.n); }).join("") : '<p class="small muted">' + (qview.filter === "open" ? "All questions in this group are answered." : qview.filter === "all" ? "" : "No question in this group matches the filter.") + '</p>') + '</div></details>';
    });
    el.innerHTML = h; setWidths(el);
    $all("details.qgrp", el).forEach(function (d) { d.addEventListener("toggle", function () { qview.open[d.dataset.area] = d.open; }); });
    $("#qFilter", el).addEventListener("change", function () { qview.filter = this.value; renderQuestionnaire(); var qo = $("#qFilter"); if (qo) qo.focus(); });
    $("#qStrict", el).addEventListener("change", function () { S.settings.strict = this.checked; save(); var y = window.scrollY; renderQuestionnaire(); window.scrollTo(0, y); var st = $("#qStrict"); if (st) st.focus({ preventScroll: true }); });
    $("#qNext", el).addEventListener("click", function () {
      var cur = document.activeElement && document.activeElement.closest ? document.activeElement.closest(".card.q") : null, curN = cur ? qNumIn(QS, cur.id.slice(2)) : (qview.last && qview.last.k === QS.key ? qNumIn(QS, qview.last.id) : 0);
      var todo = Q.filter(function (q) { return !isAns(q); }), nx = todo.filter(function (q) { return qNumIn(QS, q.id) > curN; })[0] || todo[0];
      if (!nx) { toast("Every question is answered"); return; }
      if (!document.getElementById("q-" + nx.id)) { qview.filter = "open"; renderQuestionnaire(); }
      qview.last = { k: QS.key, id: nx.id }; qJump(nx.id);
    });
    $("#qTpl", el).addEventListener("click", function () { qTemplate(QS); });
    $("#qImp", el).addEventListener("change", function () { var f = this.files && this.files[0]; this.value = ""; qImportFile(QS, f); });
    $("#qOpenAll", el).addEventListener("click", function () { $all("details.qgrp", el).forEach(function (d) { d.open = true; qview.open[d.dataset.area] = true; }); });
    $("#qCloseAll", el).addEventListener("click", function () { $all("details.qgrp", el).forEach(function (d) { d.open = false; qview.open[d.dataset.area] = false; }); });
    $all("[data-qna]", el).forEach(function (b) {
      b.addEventListener("click", function (e) {
        e.preventDefault(); e.stopPropagation();
        var ar = b.dataset.qna, todo = byArea[ar].filter(function (x) { return !isAns(x.q) && !qIsClause(QS, x.q); });
        openPanel("Not applicable: " + ar, '<p class="small">' + todo.length + ' unanswered question' + (todo.length === 1 ? "" : "s") + ' in <strong>' + esc(ar) + '</strong> will be answered Not applicable' + (todo.length < byArea[ar].filter(function (x) { return !isAns(x.q); }).length ? ' (management system clauses 4 to 10 are left out: they always apply)' : "") + '. Give the reason once; it is kept with each answer and goes into the Statement of Applicability when you apply.</p>' +
          '<div class="field"><label for="qnaWhy">Reason</label><textarea id="qnaWhy" placeholder="e.g. No software development in scope: all development is bought as a service"></textarea></div><div class="toolbar"><button class="btn" id="qnaGo">Mark Not applicable</button></div>', function (body) {
          $("#qnaGo", body).addEventListener("click", function () {
            var why = $("#qnaWhy", body).value.trim(); if (!why) { toast("Give the reason first"); $("#qnaWhy", body).focus(); return; }
            todo.forEach(function (x) { var o = S.quest[x.q.id] || {}; o.a = "na"; o.gap = why.slice(0, 500); o.date = today(); delete o.rule; S.quest[x.q.id] = o; });
            qRulesAll(); save(); closePanel(); renderQuestionnaire(); toast(todo.length + " marked Not applicable; check them, then apply");
            var sm = document.querySelector('details.qgrp[data-area="' + (QS.key + "|" + ar).replace(/["\\]/g, "\\$&") + '"] > summary'); if (sm) sm.focus();
          });
        });
      });
    });
    el.onchange = qChange;
    el.onclick = function (e) {
      var t = e.target.closest("[data-qset],[data-qev],[data-qreuse],[data-qjump],[data-qrisk],[data-qlib],[data-qarea],#qReuseAll"); if (!t) return;
      if (t.dataset.qarea) {
        var dga = $all("details.qgrp", el).filter(function (d) { return d.dataset.area === t.dataset.qarea; })[0];
        if (!dga && qview.filter === "sf") { qview.filter = "all"; renderQuestionnaire(); el = $("#view-questionnaire"); dga = $all("details.qgrp", el).filter(function (d) { return d.dataset.area === t.dataset.qarea; })[0]; }
        if (dga) { dga.open = true; qview.open[dga.dataset.area] = true; dga.scrollIntoView({ block: "start" }); var smm = $("summary", dga); if (smm) smm.focus({ preventScroll: true }); }
        return;
      }
      if (t.dataset.qrisk || t.dataset.qlib) {
        var qq = QS.Q.filter(function (x) { return x.id === (t.dataset.qrisk || t.dataset.qlib); })[0]; if (!qq) return;
        if (t.dataset.qrisk) qSuggestRisk(QS, qq); else libPanel(QS.key, QS.items(qq));
        return;
      }
      if (t.dataset.qset) { qsel[curCat()] = t.dataset.qset; renderQuestionnaire(); return; }
      if (t.dataset.qjump) { e.preventDefault(); var tg = document.getElementById("q-" + t.dataset.qjump); if (tg) { var dj = tg.closest("details"); if (dj) dj.open = true; tg.scrollIntoView({ block: "start" }); var r0 = tg.querySelector("input[data-q]"); if (r0) r0.focus({ preventScroll: true }); } return; }
      if (t.id === "qReuseAll") {
        var nU = 0, nP = 0; QS.Q.forEach(function (x) { var ax = (S.quest || {})[x.id]; if (ax && (ax.a || ax.pre)) return; var rx = qReuse(QS, x); if (!rx) return; qReuseTake(QS, x, rx); if (rx.ans) nU++; else nP++; });
        save(); renderQuestionnaire(); toast(nU + " answer" + (nU === 1 ? "" : "s") + " taken" + (nP ? ", " + nP + " prefilled in part" : "") + "; check them, then apply"); return;
      }
      if (t.dataset.qreuse) {
        var qx = QS.Q.filter(function (x) { return x.id === t.dataset.qreuse; })[0], rr = qx && qReuse(QS, qx);
        if (rr) { qReuseTake(QS, qx, rr); save(); renderQuestionnaire(); var cd = document.getElementById("q-" + qx.id); if (cd) { cd.scrollIntoView({ block: "center" }); var r1 = cd.querySelector("input[data-q]:checked") || cd.querySelector("input[data-q]"); if (r1) r1.focus({ preventScroll: true }); } }
        return;
      }
      var q = QS.Q.filter(function (x) { return x.id === t.dataset.qev; })[0]; if (!q) return;
      openEvidence(null, QS.items(q), function () { closePanel(); renderQuestionnaire(); });
    };
    $("#qApply", el).addEventListener("click", qApplyPanel);
    $all("select[data-prof]", el).forEach(function (sel) {
      sel.addEventListener("change", function () {
        var k = this.getAttribute("data-prof"); S.profile = S.profile || {}; S.profile[k] = S.profile[k] || {};
        if (this.value) S.profile[k][this.getAttribute("data-pf")] = this.value; else delete S.profile[k][this.getAttribute("data-pf")];
        var pf = this.getAttribute("data-pf");
        save(); var y = window.scrollY; renderQuestionnaire(); var p = $(".profcard", el); if (p) p.open = true; window.scrollTo(0, y);
        var s2 = $('select[data-pf="' + pf + '"]', el); if (s2) s2.focus({ preventScroll: true });
      });
    });
    $("#qCsv", el).addEventListener("click", function () { download("questionnaire-" + QS.key + "-" + stamp() + ".csv", csv(qRows(QS))); });
    $("#qClear", el).addEventListener("click", function () {
      if (!confirm("Clear the answers and notes of this questionnaire? Statuses already applied are not changed.")) return;
      var all = QS.sets.filter(function (x) { return x.key === QS.key; })[0];   // incl. questions hidden by the AI register
      ((all && all.Q) || QS.Q).forEach(function (q) { delete S.quest[q.id]; }); delete S.quest[QS.appliedKey]; save(); renderQuestionnaire();
    });
  }
  function qAnsText(a) { var x = QANS.filter(function (y) { return y[0] === (a || {}).a; })[0]; return x ? x[1] : ""; }
  function qRows(QS) {
    var rows = [["Question ID", "Area", "Reference", "Question", "Answer", "Justification (how it is met)", "Document or record", "Owner", "Approved or reviewed", "What is missing / reason", "Per item (Partial)", "Notes", QS.std + " items", "Answered on", "Set by"]];
    QS.Q.forEach(function (q) {
      var a = (S.quest || {})[q.id] || {};
      rows.push([q.id, q.area, q.refs || "", q.text, qAnsText(a), a.why || "", a.doc || "", a.owner || "", a.when || "", a.gap || "",
        a.a === "partly" ? QS.items(q).map(function (c) { return QS.lbl(c) + ": " + QSTEXT[qPartOf(QS.items(q), a, c)]; }).join("; ") : "",
        a.note || "", QS.items(q).map(QS.lbl).join("; "), a.date || "", a.rule ? "Applicability rule (" + ((qRuleOf(q.id) || {}).ref || "") + ")" : a.reused ? "Reused from " + a.reused : a.imported ? "Imported " + a.imported : ""]);
    });
    return rows;
  }
  function qChange(e) {
    var t = e.target, QS = qSet(); if (!QS) return; S.quest = S.quest || {};
    var qid = t.dataset.q || t.dataset.qp || t.dataset.qid || t.dataset.qn; if (!qid) return;
    var o = S.quest[qid] || {};
    if (t.dataset.q) { o.a = t.value; o.date = today(); delete o.reused; delete o.rule; }
    else if (t.dataset.qp) { o.per = o.per || {}; o.per[t.dataset.it] = t.value; }
    else if (t.dataset.qf) { o[t.dataset.qf] = t.value.trim().slice(0, 500); delete o.rule; }
    else if (t.dataset.qn) o.note = t.value.trim().slice(0, 4000);
    S.quest[qid] = o;
    var ruled = t.dataset.q ? qRulesAll() : 0;
    save();
    if (ruled) {      // other questions changed through an applicability rule: redraw, keep the place
      var y0 = window.scrollY; renderQuestionnaire(); window.scrollTo(0, y0);
      var nr0 = (document.getElementById("q-" + qid) || document).querySelector('input[data-q][value="' + t.value + '"]'); if (nr0) nr0.focus({ preventScroll: true });
      toast(ruled + " related question" + (ruled === 1 ? "" : "s") + " updated by the applicability rule" + (S.quest[(QS.appliedKey)] ? ". Already applied? Press Apply answers to update their status too." : ""));
      return;
    }
    var q = QS.Q.filter(function (x) { return x.id === qid; })[0], card = document.getElementById("q-" + qid);
    if (t.dataset.qf && card) {          // keep focus: only refresh the "Add: ..." hint
      var miss = qMissing(o), mEl = $(".qmiss", card);
      if (miss.length) { if (!mEl) { mEl = document.createElement("p"); mEl.className = "small qmiss"; $(".qdet", card).insertAdjacentElement("afterend", mEl); } mEl.textContent = "Add: " + miss.join(", "); }
      else if (mEl) mEl.remove();
    }
    if (t.dataset.q) {
      if (q && card) {
        card.outerHTML = qCard(QS, q, Number($(".qn", card).textContent));
        var nr = (document.getElementById("q-" + qid) || document).querySelector('input[data-q][value="' + t.value + '"]'); if (nr) nr.focus();
      }
      var Q = QS.Q, done = Q.filter(function (x) { return S.quest[x.id] && S.quest[x.id].a; }).length;
      $("#qDone").textContent = done + " of " + Q.length + " answered";
      var cd2 = document.getElementById("q-" + qid), dg = cd2 && cd2.closest("details.qgrp");
      if (dg && q) { var inA = Q.filter(function (x) { return x.area === q.area; }), dA = inA.filter(function (x) { return S.quest[x.id] && S.quest[x.id].a; }).length; var cs = $(".qgcount", dg); if (cs) cs.textContent = dA + " of " + inA.length + " answered";
        var pl = $("summary .pill", dg); if (dA === inA.length && !pl && cs) cs.insertAdjacentHTML("afterend", ' <span class="pill s-impl">Done</span>'); else if (dA < inA.length && pl) pl.remove();
        var nN = inA.filter(function (x) { return !(S.quest[x.id] && S.quest[x.id].a) && !qIsClause(QS, x); }).length, nb = $(".qnabar", dg);
        if (nb) { if (nN) $("button", nb).textContent = "Mark the " + nN + " unanswered here Not applicable"; else nb.remove(); } }
      var b = $("#view-questionnaire .qprog .b-ok"); if (b) b.style.width = Math.round(done / Q.length * 100) + "%";
      var nv = $("#qNav"); if (nv) nv.outerHTML = qNavHtml(QS);
    }
  }
  /* One entry per item. When several answered questions cover the same item (for example an article asked
     about in two questions), the weakest answer wins: Not started < In progress < Implemented; Not applicable
     only when every answer says so. */
  var QRANK = { none: 0, prog: 1, impl: 2 };
  /* Status of one item under a Partial answer. A question with one item has no per-item choice: Partial means In progress. */
  function qPartOf(its, a, c) { return its.length > 1 ? ((a.per || {})[c] || (a.pre || {})[c] || "prog") : "prog"; }
  /* Clauses 4 to 10 of a management system standard always apply. */
  function qIsClause(QS, q) {
    var L = QS.key === "iso27001" ? D.iso27001 : QS.key === "iso42001" ? (D.requirements.iso42001 || []) : null; if (!L) return false;
    return QS.items(q).some(function (c) { return L.some(function (x) { return x.id === c && x.type === "clause"; }); });
  }
  /* Audit-ready mode: answers that are incomplete, and answers set by an applicability rule whose trigger answer is
     incomplete, are held back. Every item such an answer covers is held, so a complete answer elsewhere cannot make it look better. */
  function qHeld(QS) {
    var A = S.quest || {}, qs = [], items = {};
    if (!S.settings.strict) return { qs: qs, items: items };
    var inc = function (a) { return a && QMAP[a.a] && qMissing(a).length; };
    QS.Q.forEach(function (q) {
      var a = A[q.id]; if (!a || !QMAP[a.a]) return;
      if (inc(a) || (a.rule && inc(A[a.rule]))) { qs.push(q); QS.items(q).forEach(function (c) { items[c] = 1; }); }
    });
    return { qs: qs, items: items };
  }
  function qPlan(QS) {
    var by = {}, order = [], hold = qHeld(QS).items;
    QS.Q.forEach(function (q) {
      var a = (S.quest || {})[q.id]; if (!a || !QMAP[a.a]) return;
      QS.items(q).forEach(function (c) {
        if (hold[c]) return;     // audit-ready mode: held back
        var to = a.a === "partly" ? qPartOf(QS.items(q), a, c) : QMAP[a.a];
        var p = by[c];
        if (!p) { by[c] = { c: c, to: to, cur: QS.st(c), set: QS.isSet(c), note: a.note || "", a: a, q: q, parts: [{ q: q, a: a, to: to }] }; order.push(c); return; }
        p.parts.push({ q: q, a: a, to: to });
        if (p.to === "na" || (to !== "na" && QRANK[to] < QRANK[p.to])) { p.to = to; p.a = a; p.q = q; p.note = a.note || p.note; }
      });
    });
    return order.map(function (c) { return by[c]; });
  }
  /* "What is missing" for one item, from every answered question that covers it: the parts not in place with
     what the answer must show for them, and the parts in place. Goes to the item's Gap / finding, which feeds
     the gap assessment view and the Word, Excel and CSV reports. */
  var QGAPMARK = "From the questionnaire: ";
  /* One-line version of a finding for lists: for questionnaire findings, the parts not in place. */
  function gapShort(g) {
    g = String(g || "");
    if (g.indexOf(QGAPMARK) === 0) {
      return g.slice(QGAPMARK.length).split("\n").filter(function (l) { return /^\s*\[/.test(l); }).map(function (l) {
        l = l.trim().split(". Required: ")[0];
        var m = l.split(". Missing: "), head = m[0].replace(/, question "/, " (").replace(/"$/, ")");
        return head + (m.length > 1 ? ": " + (m.slice(1).join(". Missing: ").length > 100 ? m.slice(1).join(". Missing: ").slice(0, 100) + "..." : m.slice(1).join(". Missing: ")) : "");
      }).join("; ").slice(0, 320);
    }
    return g.length > 200 ? g.slice(0, 200) + "..." : g;
  }
  function qGapText(QS, p) {
    if (p.to === "impl" || p.to === "na") return "";
    var word = { impl: "in place", prog: "in progress", none: "not in place", na: "not applicable" };
    var src = function (x) { return (x.q.refs ? x.q.refs + ", " : "") + "question \"" + x.q.text.slice(0, 90) + (x.q.text.length > 90 ? "..." : "") + "\""; };
    var weak = p.parts.filter(function (x) { return x.to === "none" || x.to === "prog"; }), ok = p.parts.filter(function (x) { return x.to === "impl"; });
    var out = weak.map(function (x) {
      var bul = (x.q.bullets || []).filter(function (b) { return b[0] === p.c; }).map(function (b) { return b[1]; });
      return "[" + word[x.to] + "] " + src(x) + ". " + (x.a.gap ? "Missing: " + x.a.gap + ". " : "") + (bul.length ? "Required: " + bul.join(" ") : "");
    });
    if (ok.length) out.push("In place: " + ok.map(function (x) { return (x.q.refs ? x.q.refs + " " : "") + "(" + x.q.text.slice(0, 60) + (x.q.text.length > 60 ? "..." : "") + ")"; }).join("; ") + ".");
    return (QGAPMARK + out.join(" \n")).slice(0, 3000);
  }
  function qApplyPanel() {
    var QS = qSet(); if (!QS) return;
    var plan = qPlan(QS);
    var hq = qHeld(QS), heldQ = hq.qs, held = hq.items, left = ruleLeftovers(QS);
    if (!plan.length && !left.length) { toast(heldQ.length ? "Audit-ready mode: complete the details of the " + heldQ.length + " answer" + (heldQ.length === 1 ? "" : "s") + " first" : "Answer at least one question with Yes, Partial, No or Not applicable"); return; }
    var change = plan.filter(function (p) { return p.cur !== p.to; });
    var clash = change.filter(function (p) { return p.set; });
    var inc = QS.Q.filter(function (q) { return qMissing((S.quest || {})[q.id]).length; }).length;
    var by = { impl: 0, prog: 0, none: 0, na: 0 }; change.forEach(function (p) { by[p.to]++; });
    var finds = plan.filter(function (p) { var cur = QS.ctl ? (S.controls[p.c] || {}).gap : (S.reqs[p.c] || {}).gap; return (!cur || cur.indexOf(QGAPMARK) === 0) && (cur || "") !== qGapText(QS, p); }).length;
    openPanel("Apply answers to " + QS.std, (finds ? '<p>' + finds + ' item' + (finds === 1 ? "" : "s") + ': Gap / finding updated with what is missing.</p>' : "") + '<p>' + change.length + ' of ' + plan.length + ' answered items would change status' + (change.length ? ': ' : '.') +
      ["impl", "prog", "none", "na"].filter(function (k) { return by[k]; }).map(function (k) { return by[k] + " to " + (QS.ctl ? statusText(k) : COVTXT[QCOV[k]]).toLowerCase(); }).join(", ") + '.</p>' +
      (heldQ.length ? '<div class="fwnote small"><strong>Audit-ready mode:</strong> ' + heldQ.length + ' answer' + (heldQ.length === 1 ? " is" : "s are") + ' held back until the justification and evidence are complete (question' + (heldQ.length === 1 ? " " : "s ") + heldQ.slice(0, 12).map(function (q) { return qNumIn(QS, q.id); }).join(", ") + (heldQ.length > 12 ? ", ..." : "") + '); answers that depend on them through an applicability rule are held too. The ' + Object.keys(held).length + ' item' + (Object.keys(held).length === 1 ? "" : "s") + ' they cover are not changed by any answer until then.</div>'
        : inc ? '<div class="fwnote small">' + inc + ' answer' + (inc === 1 ? " is" : "s are") + ' missing details (document, owner or what is missing). You can apply now and add them later, or turn on audit-ready answers to require them.</div>' : "") +
      (left.length ? '<label class="check fwnote small"><input type="checkbox" id="qLeft" checked> Clear the Not applicable status of ' + left.length + ' item' + (left.length === 1 ? "" : "s") + ' (' + esc(left.map(QS.lbl).join(", ")) + ') set earlier by an applicability rule whose first answer has since changed</label>' : "") +
      (change.length ? '<details class="small"><summary>See the ' + change.length + ' status change' + (change.length === 1 ? "" : "s") + ' before you apply</summary><div class="tablewrap"><table><thead><tr><th>Item</th><th>Now</th><th>After</th><th>From question</th></tr></thead><tbody>' +
        change.slice(0, 400).map(function (p) { var stx = function (k) { return QS.ctl ? statusText(k) : COVTXT[QCOV[k]]; }; return '<tr><td>' + esc(QS.lbl(p.c)) + '</td><td>' + esc(stx(p.cur)) + (p.set ? "" : ' <span class="muted">(not set)</span>') + '</td><td><strong>' + esc(stx(p.to)) + '</strong></td><td>' + p.parts.map(function (x) { return qNumIn(QS, x.q.id); }).filter(function (x, i, arr) { return arr.indexOf(x) === i; }).join(", ") + '</td></tr>'; }).join("") +
        '</tbody></table></div></details>' : "") +
      (clash.length ? '<div class="fwnote">' + clash.length + ' of them already have a status set (' + clash.slice(0, 8).map(function (p) { return QS.lbl(p.c) + " " + QSTEXT[p.cur].toLowerCase(); }).join(", ") + (clash.length > 8 ? ", ..." : "") + ').</div>' +
        '<label class="check"><input type="checkbox" id="qOver"> Overwrite statuses already set</label>' : "") +
      '<p class="small muted">The document and owner go to each item\'s notes. What is missing goes to its Gap / finding, which shows in the gap assessment and the reports: for an item asked about in several questions, it lists the parts not in place with what they need, and the parts in place. Findings you wrote yourself are never replaced. Items marked Not applicable get the reason you gave as justification.' +
      (QS.anchor ? "" : ' After applying, you can choose which ISO controls behind these requirements to update; nothing changes there without your confirmation.') + '</p>' +
      '<div class="toolbar"><button class="btn" id="qGo">Apply</button><button class="btn ghost" id="qNo">Cancel</button></div>', function (body) {
      $("#qNo", body).addEventListener("click", closePanel);
      $("#qGo", body).addEventListener("click", function () {
        var over = $("#qOver", body) ? $("#qOver", body).checked : true, n = 0, touched = [];
        if ($("#qLeft", body) && $("#qLeft", body).checked) left.forEach(function (c) {
          if (QS.ctl) { var rc0 = S.controls[c]; rc0.applicable = true; rc0.justification = ""; }
          else { setReq(c, "status", ""); setReq(c, "justification", ""); }
          n++;
        });
        plan.forEach(function (p) {
          var a = p.a, why = a.gap || "", uniq = function (arr) { return arr.filter(function (x, i) { return x && arr.indexOf(x) === i; }); };
          var docs = uniq(p.parts.map(function (x) { return x.a.doc; })), owners = uniq(p.parts.map(function (x) { return x.a.owner; })), whens = uniq(p.parts.map(function (x) { return x.a.when; }));
          var whys = uniq(p.parts.map(function (x) { return x.a.a === "yes" || x.a.a === "partly" ? x.a.why : ""; }));
          var detail = [whys.length ? "Justification: " + whys.join("; ") : "", docs.length ? "Document: " + docs.join("; ") : "", owners.length ? "Owner: " + owners.join(", ") : "", whens.length ? "Approved or reviewed: " + whens.join(", ") : ""].filter(Boolean).join("; ");
          var noteTxt = uniq([detail].concat(p.parts.map(function (x) { return x.a.note; }))).join(" | ");
          var gapTxt = qGapText(QS, p);
          var applied = p.cur === p.to || !(p.set && !over);
          var setGap = function (cur, put) { if (applied && (!cur || cur.indexOf(QGAPMARK) === 0)) put(gapTxt); };   // never overwrite a finding written by hand
          if (!QS.ctl) {
            var o = S.reqs[p.c] || {};
            if (noteTxt && (!o.note || o.note.indexOf("Questionnaire: ") === 0)) setReq(p.c, "note", "Questionnaire: " + noteTxt);
            setGap(o.gap, function (v) { setReq(p.c, "gap", v); });
            if (a.owner && !o.owner) setReq(p.c, "owner", a.owner);
            if (p.cur === p.to || (p.set && !over)) return;
            setReq(p.c, "status", QCOV[p.to]);
            if (p.to === "na" && !(S.reqs[p.c] || {}).justification) setReq(p.c, "justification", why || NAWHY);
            n++; touched.push(p); return;
          }
          var r = ctl(p.c);
          if (noteTxt && (!r.notes || r.notes.indexOf("Questionnaire: ") === 0)) r.notes = "Questionnaire: " + noteTxt;
          setGap(r.gap, function (v) { if (v) r.gap = v; else delete r.gap; });
          if (a.owner && !r.owner) r.owner = a.owner;
          if (p.cur === p.to || (p.set && !over)) return;
          if (p.to === "na") { r.applicable = false; if (!r.justification) r.justification = why || NAWHY; }
          else { r.applicable = true; r.status = p.to; }
          n++;
        });
        var inPlan = {}; plan.forEach(function (p) { inPlan[p.c] = 1; });
        QS.Q.forEach(function (q) { QS.items(q).forEach(function (c) {      // answers removed or set to Not sure: drop their old findings
          if (inPlan[c] || held[c]) return;     // held back in audit-ready mode: keep the earlier finding
          if (QS.ctl) { var rc = S.controls[c]; if (rc && rc.gap && rc.gap.indexOf(QGAPMARK) === 0) delete rc.gap; }
          else { var ro = S.reqs[c]; if (ro && ro.gap && ro.gap.indexOf(QGAPMARK) === 0) setReq(c, "gap", ""); }
        }); });
        S.quest[QS.appliedKey] = today(); save(); toast(n + " " + QS.std + " item" + (n === 1 ? "" : "s") + " updated" + (finds ? "; " + finds + " finding" + (finds === 1 ? "" : "s") + " updated" : ""));
        if (!QS.anchor && touched.length) { qIsoSuggest(QS, touched); return; }
        closePanel(); render(current);
      });
    });
  }
  /* After a framework questionnaire: propose updating the ISO items behind the requirements. Never automatic. */
  function qIsoSuggest(QS, touched) {
    var byIso = {};
    touched.forEach(function (p) {
      if (p.to === "na") return;
      supIds(p.c).forEach(function (c) { (byIso[c] = byIso[c] || []).push(p); });
    });
    var rows = Object.keys(byIso).filter(function (c) { var st = supSt(c); return st !== "na" && st !== "impl" && byIso[c].some(function (p) { return p.to === "impl" || p.to === "prog"; }); });
    if (!rows.length) { closePanel(); render(current); return; }
    var hubN = hubOf(touched[0].c);
    var h = '<p>The requirements you just updated rely on these ' + hubN + ' items. Do you want to update them too? Their status then flows to every other framework they support.</p>' +
      '<p class="small muted">A requirement often covers only part of an ISO control, so nothing is ticked: tick only what is really in place for the whole control.</p><ul class="maplist">' +
      rows.map(function (c) {
        var ps = byIso[c], allOk = ps.every(function (p) { return p.to === "impl"; }), sug = allOk ? "impl" : ps.some(function (p) { return p.to === "impl" || p.to === "prog"; }) ? "prog" : "";
        if (!sug) return "";
        return '<li><label class="check"><input type="checkbox" value="' + esc(c) + '"> <strong>' + esc(supLbl(c)) + '</strong> ' + esc(supName(c)) + ' <span class="pill s-' + supSt(c) + '">' + statusText(supSt(c)) + '</span></label> ' +
          '<select data-to="' + esc(c) + '" aria-label="New status for ' + esc(supLbl(c)) + '"><option value="impl"' + (sug === "impl" ? " selected" : "") + '>Implemented</option><option value="prog"' + (sug === "prog" ? " selected" : "") + '>In progress</option></select>' +
          '<div class="small muted">From: ' + esc(ps.map(function (p) { return QS.lbl(p.c); }).filter(function (x, i, arr) { return arr.indexOf(x) === i; }).join(", ")) + '</div></li>';
      }).join("") + '</ul><div class="toolbar"><button class="btn" id="qiApply">Update selected</button><button class="btn ghost" id="qiSkip">Skip</button></div>';
    openPanel("Update " + hubN + " too?", h, function (body) {
      $("#qiSkip", body).addEventListener("click", function () { closePanel(); render(current); });
      $("#qiApply", body).addEventListener("click", function () {
        var picked = $all("input:checked", body).map(function (x) { return x.value; });
        picked.forEach(function (c) {
          var to = $('select[data-to="' + c + '"]', body).value;
          if (ISO[c]) { var r = ctl(c); r.applicable = true; r.status = to; }
          else setReq(c, "status", QCOV[to]);
        });
        save(); closePanel(); render(current); toast(picked.length + " " + hubN + " item" + (picked.length === 1 ? "" : "s") + " updated");
      });
    });
  }


  /* ==================== 1.23: assessment features ==================== */

  /* ---------- 1. Applicability rules between questions ----------
     An answer of Not applicable to a trigger question marks the questions that depend on it Not applicable too,
     with the reason. Only unanswered questions are touched; an answer set by a rule is removed again when the
     trigger answer changes, unless the user has edited it. Indicative: the user can change any of them. */
  var QRULES = D.qRules || [];
  function qRulesAll(st) {
    st = st || S;
    var A = st.quest = st.quest || {}, changed = 0;
    (D.qRules || []).forEach(function (r) {
      var on = !!(A[r["if"]] && r.a.indexOf(A[r["if"]].a) >= 0);
      r.then.forEach(function (t) {
        var o = A[t];
        if (on) {
          if (o && o.a) return;
          o = o || {}; o.a = "na"; o.gap = r.why; o.rule = r["if"]; o.date = today(); A[t] = o; changed++;
        } else if (o && o.rule === r["if"]) {
          delete o.a; delete o.rule; if (o.gap === r.why) delete o.gap; delete o.date;
          if (!Object.keys(o).length) delete A[t];
          changed++;
        }
      });
    });
    return changed;
  }
  function qRuleOf(qid) { return QRULES.filter(function (r) { return r.then.indexOf(qid) >= 0; })[0]; }
  function qRulesFrom(qid) { return QRULES.filter(function (r) { return r["if"] === qid; }); }
  /* Items still Not applicable from an earlier Apply of a rule-set answer, whose question is no longer answered. */
  function ruleLeftovers(QS) {
    var A = S.quest || {}, out = [];
    QRULES.forEach(function (r) {
      r.then.forEach(function (t) {
        var q = QS.Q.filter(function (x) { return x.id === t; })[0]; if (!q || (A[t] && A[t].a)) return;
        QS.items(q).forEach(function (c) {
          var o = QS.ctl ? S.controls[c] : S.reqs[c];
          if (o && o.justification === r.why && (QS.ctl ? o.applicable === false : o.status === "na") && out.indexOf(c) < 0) out.push(c);
        });
      });
    });
    return out;
  }
  function qById(qid) {
    var all = D.questions.concat(D.aiQuestions); Object.keys(D.fwQuestions || {}).forEach(function (k) { all = all.concat(D.fwQuestions[k]); });
    return all.filter(function (q) { return q.id === qid; })[0];
  }
  function qNumIn(QS, qid) { for (var i = 0; i < QS.Q.length; i++) if (QS.Q[i].id === qid) return i + 1; return 0; }

  /* ---------- 2. Maturity, current and target, per area ---------- */
  var MAT = [
    [0, "0 Not in place", "Nothing exists yet."],
    [1, "1 Initial", "Done ad hoc; depends on individuals; little or no documentation."],
    [2, "2 Developing", "Partly documented; applied, but not everywhere or not consistently."],
    [3, "3 Defined", "Documented, approved, assigned to owners and applied across the scope."],
    [4, "4 Managed", "Measured and reviewed at set intervals; results reach management."],
    [5, "5 Optimised", "Improved continuously from measurements, incidents, audits and tests."]
  ];
  function matOf(fw) { S.maturity = S.maturity || {}; return S.maturity[fw] || {}; }
  function matSel(fw, g, k, v) {
    return '<select class="noprint" data-mat="' + esc(g) + '" data-mk="' + k + '" aria-label="' + (k === "c" ? "Current" : "Target") + ' maturity of ' + esc(g) + '"><option value="">-</option>' +
      MAT.map(function (m) { return '<option value="' + m[0] + '"' + (v === m[0] ? " selected" : "") + '>' + esc(m[1]) + '</option>'; }).join("") + '</select>';
  }
  function matHtml(fw, groups) {
    var M = matOf(fw), any = groups.some(function (g) { return M[g.name]; });
    var h = '<p class="small">Set where each area stands today and where it should be (for example in 12 months). The gap shows where to put effort first. The scale is our own and indicative; the coverage score next to it is calculated from the recorded statuses and is only a guide.</p>' +
      '<details class="small noprint"><summary>The scale</summary><ul>' + MAT.map(function (m) { return '<li><strong>' + esc(m[1]) + '</strong>: ' + esc(m[2]) + '</li>'; }).join("") + '</ul></details>' +
      '<table class="mattab"><thead><tr><th>Area</th><th class="matcov">Coverage</th><th>Current</th><th>Target</th><th>Gap</th><th class="matchart" aria-hidden="true">0 to 5</th></tr></thead><tbody>';
    groups.forEach(function (g) {
      var m = M[g.name] || {}, c = m.c, t = m.t, has = c != null && t != null, gap = has ? t - c : null;
      h += '<tr><td>' + esc(g.name) + '</td><td class="matcov">' + fwScore(g) + '%</td>' +
        '<td>' + matSel(fw, g.name, "c", c) + '<span class="printonly">' + (c != null ? esc(MAT[c][1]) : "-") + '</span></td>' +
        '<td>' + matSel(fw, g.name, "t", t) + '<span class="printonly">' + (t != null ? esc(MAT[t][1]) : "-") + '</span></td>' +
        '<td>' + (has ? '<strong class="' + (gap > 0 ? "matgap" : "") + '">' + (gap > 0 ? "+" + gap : gap) + '</strong>' + (gap < 0 ? '<div class="small muted">target below current</div>' : "") : '<span class="muted">-</span>') + '</td>' +
        '<td class="matchart">' + (c != null || t != null ? '<div class="mbar" role="img" aria-label="Current ' + (c == null ? "not set" : c) + ', target ' + (t == null ? "not set" : t) + ' of 5">' +
          (c != null ? '<span class="mcur" data-w="' + (c * 20) + '"></span>' : "") + (t != null ? '<i class="mtgt" data-l="' + (t * 20) + '"></i>' : "") + '</div>' : "") + '</td></tr>';
    });
    h += '</tbody></table>' + (any ? '<p class="small muted">Bar: current level; line: target. Gap = target minus current.</p>' : "");
    return h;
  }
  function matRows(fw, groups) {
    var M = matOf(fw);
    return groups.filter(function (g) { return M[g.name] && (M[g.name].c != null || M[g.name].t != null); }).map(function (g) {
      var m = M[g.name]; return [g.name, fwScore(g) + "%", m.c != null ? MAT[m.c][1] : "-", m.t != null ? MAT[m.t][1] : "-", m.c != null && m.t != null ? m.t - m.c : "-"];
    });
  }

  /* ---------- 3. A suggested risk from a gap ---------- */
  function qRiskOf(qid) { return S.risks.filter(function (r) { return r.src === "q:" + qid; })[0]; }
  function qSuggestRisk(QS, q) {
    var a = (S.quest || {})[q.id] || {}, its = QS.items(q);
    var ex = qRiskOf(q.id); if (ex) { openRisk(ex.id); return; }
    var first = its[0], nm = QS.ctl ? (ISO[first] || {}).name : REQ[first] ? REQ[first].item.name : "";
    var ctls = [];
    its.forEach(function (c) {
      if (QS.ctl) ctls.push(label(ISO[c]));
      else if (QS.key === "iso42001") ctls.push(QS.lbl(c));
      else supRaw(c).forEach(function (s) { var l = supLbl(s); if (ctls.indexOf(l) < 0) ctls.push(l); });
    });
    openRisk(null, {
      suggest: true, src: "q:" + q.id,
      title: (QS.std + " " + (q.refs || its.map(QS.lbl).join(", ")) + ": " + (nm || q.area) + (a.a === "no" ? " not in place" : " only partly in place")).slice(0, 160),
      threat: ("Requirement not met. " + (a.gap ? "What is missing: " + a.gap + ". " : "") + "From the " + QS.std + " questionnaire, question " + qNumIn(QS, q.id) + ": " + q.text).slice(0, 1500),
      controls: ctls.join(", "), owner: a.owner || ""
    });
  }

  /* Official source of one item, as specific as the source allows: the article on EUR-Lex (#art_N, the annex for the
   * NIS2 IR), the page of the paragraph in the CBC consolidation, the subcategory in the NIST AI RMF Playbook.
   * ISO publishes no page per clause or control, so ISO items link to the standard's page on iso.org. */
  var EURLEX = { dora: 1, rts: 1, nis2: 1, nis2ir: 1, gdpr: 1, aiact: 1 };
  function srcOf(fw, it) {
    var f = FW[fw] || {}, ref = String((it && it.ref) || ""), base = String(f.source || "").split("#")[0], m, cp = D.cbcPdf;
    if (EURLEX[fw] && base.indexOf("eur-lex.europa.eu") >= 0) {
      if ((m = /^Art\.\s*(\d+[a-z]?)\b/.exec(ref))) return { url: base + "#art_" + m[1], label: f.short + " " + ref + " (EUR-Lex" + (/^Art\.\s*\d+[a-z]?(\(|$)/.test(ref) ? "" : ", opens at Art. " + m[1]) + ")", exact: true };
      if (/^Annex/.test(ref)) return { url: base + "#anx_1", label: f.short + " Annex (section " + ref.replace(/^Annex\s*(s\.)?\s*/, "") + " within it; EUR-Lex)", exact: true };
    }
    if (fw === "cbc" && cp && cp.pages && (m = /^Para\.\s*(\d+[AB]?)(\(\d+\))?/.exec(ref))) {
      var pg = cp.pages[m[1] + (m[2] || "")] || cp.pages[m[1]];
      if (pg) return { url: cp.url + "#page=" + pg, label: "CBC Directive Para. " + m[1] + (m[2] || "") + ", unofficial consolidation by the CBC, in Greek (centralbank.cy), p. " + pg, exact: true };
    }
    if (fw === "nistrmf" && (m = /^(GOVERN|MAP|MEASURE|MANAGE)\s+(\d+)\.(\d+)$/.exec(ref))) {
      var fn = m[1].toLowerCase();
      return { url: "https://airc.nist.gov/airmf-resources/playbook/" + fn + "/#" + fn + "-" + m[2] + "-" + m[3], label: ref + " (NIST AI RMF Playbook, airc.nist.gov)", exact: true };
    }
    return { url: base, label: (f.name || fw) + (/^iso/.test(fw) ? " (iso.org; ISO publishes no page per clause or control)" : fw === "soc2" ? " (aicpa-cima.com; the AICPA publishes no page per criterion)" : fw === "csf" ? " (NIST CSWP 29, Core in Appendix A)" : ""), exact: false };
  }
  function srcA(s, txt) { return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener" title="' + esc(s.label) + '">' + esc(txt || s.label) + '</a>'; }
  /* Source links of a question: one per distinct source location of its items. */
  function qSrcLinks(QS, q) {
    var seen = {}, out = [];
    (q.controls || q.items || []).forEach(function (id) {
      var R = REQ[id], fw = R ? R.fw : ISO[id] ? "iso27001" : null; if (!fw) return;
      var s = srcOf(fw, R ? R.item : ISO[id]), t = s.exact ? (R.item.ref || R.item.id) : /^iso/.test(fw) ? FW[fw].short + " (iso.org)" : s.label;
      if (seen[s.url + "|" + t]) return; seen[s.url + "|" + t] = 1;
      out.push(srcA(s, t));
    });
    return out.join(", ");
  }
  /* ---------- 4. Action library: one suggested action per requirement, with its official source ---------- */
  function libAction(fw, it) {
    var f = FW[fw], s = srcOf(fw, it);
    if (fw === "iso27001") return { title: "Implement ISO 27001 " + label(it) + " " + it.name, detail: it.desc || "", src: s.url, srcLabel: "ISO/IEC 27001 (iso.org; no page per control); numbers and titles only" };
    var txt = it.hint || it.desc || "";
    return { title: "Meet " + f.short + " " + (it.ref || it.id) + ": " + it.name, detail: txt + (it.beyond ? (txt ? " " : "") + "Also: " + it.beyond : ""),
      src: s.url, srcLabel: s.label };
  }
  function libPanel(fw0, only) {
    var fws = onList().filter(function (f) { return itemsOf(f.id) && itemsOf(f.id).length; });
    if (!fws.length) { toast("Turn on a framework first"); return; }
    var fw = fw0 && fws.some(function (f) { return f.id === fw0; }) ? fw0 : fws[0].id, openOnly = true;
    function draw(body) {
      var items = itemsOf(fw).filter(function (it) { return !only || only.indexOf(it.id) >= 0; });
      var list = items.filter(function (it) { var v = itemCov(fw, it).v; return !openOnly || v === "gap" || v === "partial"; });
      $("#libList", body).innerHTML = list.length ? list.map(function (it) {
        var L = libAction(fw, it), v = itemCov(fw, it).v, has = openActionsFor(fw, it).length;
        return '<li><label class="check"><input type="checkbox" value="' + esc(it.id) + '"' + (has ? "" : " checked") + '> <strong>' + esc(L.title) + '</strong> <span class="pill s-' + v + '">' + esc(covWord(fw, v)) + '</span>' + (has ? ' <span class="small muted">(already has an open action)</span>' : "") + '</label>' +
          (L.detail ? '<div class="small">' + esc(L.detail) + '</div>' : "") +
          '<div class="small"><a href="' + esc(L.src) + '" target="_blank" rel="noopener">Official source: ' + esc(L.srcLabel) + '</a></div></li>';
      }).join("") : '<li class="muted">' + (openOnly ? "No open gaps or partial items here." : "No items.") + '</li>';
      $("#libN", body).textContent = String($all("#libList input:checked", body).length);
    }
    openPanel("Action library", '<p class="small">One suggested action per requirement, in plain language, with a link to the official text. Pick the ones you want; they are added to Actions with a due date in 90 days, which you can change. The wording is a summary for planning: check it against the official text.</p>' +
      (only ? "" : '<div class="row2"><div class="field"><label for="libFw">Framework</label><select id="libFw">' + fws.map(function (f) { return '<option value="' + f.id + '"' + (f.id === fw ? " selected" : "") + '>' + esc(f.short) + '</option>'; }).join("") + '</select></div>' +
        '<div class="field"><label class="check libopen"><input type="checkbox" id="libOpen" checked> Only gaps and partial items</label></div></div>') +
      '<ul class="maplist" id="libList"></ul><div class="toolbar"><button class="btn" id="libAdd">Add selected (<span id="libN">0</span>)</button></div>', function (body) {
      draw(body);
      var fs = $("#libFw", body); if (fs) fs.addEventListener("change", function () { fw = this.value; draw(body); });
      var oo = $("#libOpen", body); if (oo) oo.addEventListener("change", function () { openOnly = this.checked; draw(body); });
      $("#libList", body).addEventListener("change", function () { $("#libN", body).textContent = String($all("#libList input:checked", body).length); });
      $("#libAdd", body).addEventListener("click", function () {
        var ids = $all("#libList input:checked", body).map(function (x) { return x.value; }), n = 0;
        ids.forEach(function (id) {
          var it = itemsOf(fw).filter(function (x) { return x.id === id; })[0]; if (!it) return;
          var L = libAction(fw, it);
          S.actions.push({ id: uid(), title: L.title.slice(0, 200), link: it.id, owner: itemRec(fw, it).owner || "", due: inDays(90), status: "Open",
            notes: ((L.detail ? L.detail + "\n" : "") + "Source: " + L.srcLabel + " " + L.src + "\nSuggested action from the library; check it against the official text.").slice(0, 4000), created: today(), lib: 1 });
          n++;
        });
        if (!n) { toast("Pick at least one action"); return; }
        save(); closePanel(); render(current); toast(n + " action" + (n === 1 ? "" : "s") + " added");
      });
    });
  }

  /* ---------- 5. Compliance overview: covered, partial, gap, not applicable and not yet assessed ---------- */
  /* An ISO control counts as assessed once a status other than the default was recorded, or "Not implemented" was
     recorded on purpose (with a finding, a review date or a change in the history). */
  function ctlAssessed(id) {
    var c = S.controls[id]; if (!c) return false;
    return c.applicable === false || (c.status && c.status !== "none") || !!c.gap || !!c.reviewed || !!(S.hist[id] && S.hist[id].length);
  }
  function assessed(fw, id) {
    if (fw === "iso27001") return ctlAssessed(id);
    var o = S.reqs[id]; if (o && o.status) return true;
    var c = reqCoverage(id); if (c.prof || c.reg) return true;
    if (fw === "iso42001") return false;
    return supIds(id).some(function (s) { return ISO[s] ? ctlAssessed(s) : !!(S.reqs[s] || {}).status; });
  }
  function unOf(fw, cat) { return fwBreak(fw, cat).un; }
  function unTxt(fw, cat) { var u = unOf(fw, cat); return u ? " (" + u + " of them not assessed yet)" : ""; }
  function fwBreak(fw, cat) {
    var items = fw === "iso27001" ? D.iso27001 : itemsIn(fw, cat || curCat()), o = { covered: 0, partial: 0, gap: 0, na: 0, un: 0, total: items.length };
    items.forEach(function (it) { var v = itemCov(fw, it).v; if (v === "gap" && !assessed(fw, it.id)) o.un++; else o[v]++; });
    return o;
  }
  function covBar5(b, name) {
    var T = b.total || 1, seg = [["covered", "b-ok", "Covered"], ["partial", "b-part", "Partial"], ["gap", "b-gap", "Gap"], ["na", "b-na", "Not applicable"], ["un", "b-un", "Not assessed"]];
    var txt = seg.map(function (s) { return b[s[0]] + " " + s[2].toLowerCase(); }).join(", ");
    return '<div class="bar bar5" role="img" aria-label="' + esc(name) + ': ' + txt + '">' + seg.map(function (s) {
      return b[s[0]] ? '<span class="' + s[1] + '" data-w="' + (b[s[0]] / T * 100).toFixed(2) + '" title="' + s[2] + ': ' + b[s[0]] + ' of ' + b.total + ' (' + Math.round(b[s[0]] / T * 100) + '%)"></span>' : "";
    }).join("") + '</div><div class="small muted bar5n">' + seg.filter(function (s) { return b[s[0]]; }).map(function (s) { return '<span><i class="' + s[1] + '"></i>' + b[s[0]] + " " + s[2].toLowerCase() + '</span>'; }).join("") + '</div>';
  }
  function overviewCard(cat) {
    var h = '<div class="card"><h2>Compliance overview</h2><div class="cov cov5">';
    catFws(cat, true).forEach(function (f) {
      var b = fwBreak(f.id, cat), s = f.id === "iso27001" ? fwSummary(f.id) : fwSummaryIn(f.id, cat), t = s.total - s.na || 1;
      h += '<span class="name">' + esc(f.short) + (f.id === "gdpr" && cat === "ai" ? ' <span class="small muted">(AI-relevant)</span>' : "") + '</span><div>' + covBar5(b, f.short) + '</div>' +
        '<span class="pct" title="Score: partial counts as half; not applicable left out">' + Math.round((s.covered + s.partial * 0.5) / t * 100) + '%</span>';
    });
    return h + '</div><div class="legend"><span><i class="b-ok"></i>Covered</span><span><i class="b-part"></i>Partial</span><span><i class="b-gap"></i>Gap</span><span><i class="b-na"></i>Not applicable</span><span><i class="b-un"></i>Not assessed yet</span><span>% counts partial as half</span></div>' +
      '<p class="small muted">Not assessed: no status recorded for the item, and none for the ISO items behind it. Point at a segment, or read the numbers under each bar.</p></div>';
  }

  /* ---------- 7. Sign-off: prepared by, reviewed by, status ---------- */
  var SIGNST = ["Draft", "Reviewed", "Final"];
  function signOf(fw) { S.signoff = S.signoff || {}; var o = S.signoff[fw] || {}; return { prep: o.prep || "", prepDate: o.prepDate || "", rev: o.rev || "", revDate: o.revDate || "", status: o.status || "Draft" }; }
  /* Changes recorded in the history after the review date: the report no longer shows what was reviewed. */
  /* What the reviewer saw: the coverage of every item (including coverage calculated from ISO controls), and a
     fingerprint of the findings and questionnaire answers. Saved with a Reviewed or Final sign-off. */
  function hashStr(t) { var h = 5381; for (var i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return String(h >>> 0); }
  function signSnap(fw) {
    var cov = {}, parts = [], A = S.quest || {};
    itemsOf(fw).forEach(function (it) { cov[it.id] = itemCov(fw, it).v; var o = itemRec(fw, it); parts.push(it.id + "|" + (o.gap || "") + "|" + (o.rec || "")); });
    qsOfFw(fw).forEach(function (q) { var a = A[q.id]; if (a) parts.push(q.id + "|" + [a.a, a.why, a.doc, a.owner, a.when, a.gap].join("|")); });
    return { cov: cov, h: hashStr(parts.join("\n")) };
  }
  function changedSince(fw) {
    var o = (S.signoff || {})[fw]; if (!o || !o.snap) return { n: 0, text: false };
    var now = signSnap(fw), n = 0;
    Object.keys(now.cov).forEach(function (id) { if (o.snap.cov[id] && o.snap.cov[id] !== now.cov[id]) n++; });
    return { n: n, text: now.h !== o.snap.h };
  }
  function signWarn(fw) {
    var s = signOf(fw), w = [];
    if (s.status !== "Draft" && (!s.rev || !s.revDate)) w.push("A " + s.status.toLowerCase() + " report needs the reviewer's name and the review date.");
    if (s.rev && s.prep && s.rev.trim().toLowerCase() === s.prep.trim().toLowerCase()) w.push("Prepared and reviewed by the same person: the review is not independent.");
    if (s.status !== "Draft") {
      var ch = changedSince(fw);
      if (ch.n) w.push(ch.n + " item" + (ch.n === 1 ? " has" : "s have") + " a different coverage than when the report was reviewed (including changes to the ISO controls behind them): review again before you share.");
      else if (ch.text) w.push("Findings or questionnaire answers changed after the review: review again before you share.");
    }
    if (s.revDate && s.prepDate && s.revDate < s.prepDate) w.push("The review date is before the preparation date.");
    return w;
  }
  function signRows(fw) { var s = signOf(fw); return [["Prepared by", s.prep || "-", s.prepDate || "-"], ["Reviewed by", s.rev || "-", s.revDate || "-"], ["Status", s.status, ""]]; }

  /* ---------- 1.28: target risk and acceptance ---------- */
  function riskTgt(r) { return r.tlik && r.timp ? Number(r.tlik) * Number(r.timp) : null; }
  function riskNow(r) { var rs = riskRes(r); return rs != null ? rs : riskScore(r); }
  function riskNeedsAcc(r) { var t = riskTgt(r); return r.status !== "Closed" && !r.accBy && (r.treatment === "Accept" || (t != null && riskRes(r) != null && riskRes(r) > t)); }
  function riskTargetLine(r) {
    var t = riskTgt(r); if (t == null) return "";
    var above = riskNow(r) > t, warn = above && r.status !== "Closed" && !r.accBy;
    return '<div class="small ' + (warn ? "tgt-above" : "muted") + '">Target ' + t + ' ' + riskLevel(t) + (above ? (r.accBy ? ": above target, accepted" : riskRes(r) != null ? ": residual above target" : ": not yet at target") : ": met") + '</div>';
  }
  function riskAccLine(r) {
    if (r.accBy) return '<div class="small muted">Accepted ' + esc(r.accOn || "") + ' by ' + esc(r.accBy) + (r.accReview ? '; revisit ' + duePill(r.accReview) : "") + '</div>';
    return riskNeedsAcc(r) ? '<div class="small tgt-above">Acceptance not signed</div>' : "";
  }
  /* ---------- 9. Inherent and residual risk ---------- */
  function riskRes(r) { return r.rlik && r.rimp ? Number(r.rlik) * Number(r.rimp) : null; }
  function riskPair(r) {
    var i = riskScore(r), rs = riskRes(r);
    return '<span class="pill lvl-' + riskLevel(i) + '">' + i + ' ' + riskLevel(i) + '</span>' + (rs != null ? ' <span class="small muted">to</span> <span class="pill lvl-' + riskLevel(rs) + '">' + rs + ' ' + riskLevel(rs) + '</span>' : ' <span class="small muted">residual not set</span>');
  }
  function heatMapOf(kind) {
    var grid = {}, n = 0;
    S.risks.forEach(function (r) {
      if (r.status === "Closed") return;
      var l = kind === "res" ? r.rlik : r.likelihood, im = kind === "res" ? r.rimp : r.impact; if (!l || !im) return;
      grid[l + "-" + im] = (grid[l + "-" + im] || 0) + 1; n++;
    });
    var h = '<div class="heat" role="table" aria-label="' + (kind === "res" ? "Residual" : "Inherent") + ' risk heat map"><span class="ax"></span>';
    for (var i = 1; i <= 5; i++) h += '<span class="ax" role="columnheader">I' + i + '</span>';
    for (var l = 5; l >= 1; l--) {
      h += '<span class="ax" role="rowheader">L' + l + '</span>';
      for (var im = 1; im <= 5; im++) { var c = grid[l + "-" + im] || 0; h += '<span class="cell lvl-' + riskLevel(l * im) + '" role="cell" aria-label="Likelihood ' + l + ', impact ' + im + ': ' + c + ' risks">' + (c || "") + '</span>'; }
    }
    return { html: h + '</div>', n: n };
  }
  function riskLevelsTable(list) {
    var lv = ["critical", "high", "medium", "low"], cnt = function (f) { var o = {}; lv.forEach(function (k) { o[k] = 0; }); list.forEach(function (r) { var s = f(r); if (s != null) o[riskLevel(s)]++; }); return o; };
    var a = cnt(riskScore), b = cnt(riskRes), notSet = list.filter(function (r) { return riskRes(r) == null; }).length;
    return '<table class="small"><thead><tr><th>Level</th><th>Inherent</th><th>Residual</th></tr></thead><tbody>' + lv.map(function (k) { return '<tr><td><span class="pill lvl-' + k + '">' + k + '</span></td><td>' + a[k] + '</td><td>' + b[k] + '</td></tr>'; }).join("") +
      (notSet ? '<tr><td>Residual not set</td><td></td><td>' + notSet + '</td></tr>' : "") + '</tbody></table>';
  }
  /* Risks that concern a framework: suggested from its questionnaire, or treated by its controls (ISO 27001 / ISO 42001). */
  function risksFor(fw) {
    var qs = fw === "iso27001" ? D.questions : fw === "iso42001" ? D.aiQuestions : (D.fwQuestions || {})[fw] || [], ids = {};
    qs.forEach(function (q) { ids["q:" + q.id] = 1; });
    var labels = fw === "iso27001" ? D.iso27001.map(label) : fw === "iso42001" ? D.requirements.iso42001.map(function (x) { return x.ref || x.id; }) : [];
    return S.risks.filter(function (r) {
      if (ids[r.src]) return true;
      if (!labels.length || !r.controls) return false;
      var cs = String(r.controls).split(/[,;]\s*/).map(function (x) { return x.trim(); });
      return cs.some(function (c) { return labels.indexOf(c) >= 0; });
    });
  }

  /* ---------- 10. Gap timeline, from the change history ---------- */
  var OPEN = { none: 1, prog: 1, gap: 1, partial: 1 }, SHUT = { impl: 1, covered: 1, na: 1 };
  function gapEvents(fw) {
    var out = [];
    itemsOf(fw).forEach(function (it) {
      (S.hist[it.id] || []).forEach(function (e) {
        var f = e.f || "", t = e.t || "", k = "";
        if (OPEN[t] && !OPEN[f]) k = "opened";
        else if (SHUT[t] && OPEN[f]) k = "closed";
        else if (OPEN[t] && OPEN[f] && f !== t) k = (t === "prog" || t === "partial") ? "improved" : "worsened";
        if (k) out.push({ d: e.d, k: k, it: it, f: f, t: t });
      });
    });
    return out.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
  }
  function timelineHtml(fw) {
    var ev = gapEvents(fw), ref = function (it) { return fw === "iso27001" ? label(it) : (it.ref || it.id); };
    var h = '<p class="small">When each gap was opened and closed, from the change history (one entry per status change you saved). ' + (fw === "iso27001" || fw === "iso42001" ? "" : "Requirements whose coverage is calculated from the ISO items have no history of their own; see the ISO timeline for those. ") + '</p>';
    if (!ev.length) return h + '<p class="muted">No status changes recorded yet for this framework.</p>';
    var months = [], byM = {}, now = new Date();
    for (var i = 11; i >= 0; i--) { var dt = new Date(now.getFullYear(), now.getMonth() - i, 1), k = ymd(dt).slice(0, 7); months.push(k); byM[k] = { opened: 0, closed: 0 }; }
    ev.forEach(function (e) { var k = e.d.slice(0, 7); if (byM[k] && (e.k === "opened" || e.k === "closed")) byM[k][e.k]++; });
    var mx = 1; months.forEach(function (m) { mx = Math.max(mx, byM[m].opened, byM[m].closed); });
    h += '<div class="tline" role="img" aria-label="Gaps opened and closed per month over the last 12 months">' + months.map(function (m) {
      return '<div class="tlm"><div class="tlb"><span class="tlo" data-h="' + Math.round(byM[m].opened / mx * 100) + '" title="' + m + ': ' + byM[m].opened + ' opened"></span><span class="tlc" data-h="' + Math.round(byM[m].closed / mx * 100) + '" title="' + m + ': ' + byM[m].closed + ' closed"></span></div><span class="tll">' + m.slice(5) + '/' + m.slice(2, 4) + '</span></div>';
    }).join("") + '</div><div class="legend"><span><i class="b-gap"></i>Opened</span><span><i class="b-ok"></i>Closed</span><span>last 12 months</span></div>';
    /* Oldest open gaps: when the current gap was opened. */
    var openSince = {};
    ev.slice().reverse().forEach(function (e) { if (e.k === "opened") openSince[e.it.id] = e.d; if (e.k === "closed") delete openSince[e.it.id]; });
    var stillOpen = Object.keys(openSince).filter(function (id) { var it = itemsOf(fw).filter(function (x) { return x.id === id; })[0]; var v = itemCov(fw, it).v; return v === "gap" || v === "partial"; })
      .sort(function (a, b) { return openSince[a] < openSince[b] ? -1 : 1; }).slice(0, 8);
    if (stillOpen.length) h += '<p class="small"><strong>Open the longest:</strong> ' + stillOpen.map(function (id) { var it = itemsOf(fw).filter(function (x) { return x.id === id; })[0]; return esc(ref(it)) + ' since ' + esc(openSince[id].slice(0, 10)) + ' (' + daysSince(openSince[id].slice(0, 10)) + ' days)'; }).join("; ") + '.</p>';
    h += '<table class="long small"><thead><tr><th>When</th><th>Item</th><th>Change</th></tr></thead><tbody>' + ev.slice(0, 40).map(function (e) {
      return '<tr><td>' + esc(e.d) + '</td><td>' + esc(ref(e.it) + " " + e.it.name) + '</td><td><span class="pill ' + (e.k === "closed" || e.k === "improved" ? "s-impl" : "s-none") + '">' + e.k + '</span> <span class="muted">' + esc(histText(e.f, fw === "iso27001")) + ' to ' + esc(histText(e.t, fw === "iso27001")) + '</span></td></tr>';
    }).join("") + '</tbody></table>' + (ev.length > 40 ? '<p class="small muted">' + (ev.length - 40) + ' older changes not shown.</p>' : "");
    return h;
  }

  /* ---------- 14. Assessment rounds: close a round, compare with the previous one ---------- */
  function qsOfFw(fw) { return fw === "iso27001" ? D.questions : fw === "iso42001" ? D.aiQuestions : (D.fwQuestions || {})[fw] || []; }
  function appliedKeyOf(fw) { return fw === "iso27001" ? "_applied" : fw === "iso42001" ? "_appliedAi" : "_applied_" + fw; }
  function roundsOf(fw) { S.rounds = S.rounds || {}; return S.rounds[fw] || []; }
  function closeRound(fw, lbl, date, clear, next) {
    var cov = {}, q = {}, A = S.quest || {};
    itemsOf(fw).forEach(function (it) { cov[it.id] = itemCov(fw, it).v; });
    qsOfFw(fw).forEach(function (x) { if (A[x.id]) q[x.id] = JSON.parse(JSON.stringify(A[x.id])); });
    var sum = fwSummary(fw);
    S.rounds = S.rounds || {}; S.rounds[fw] = roundsOf(fw).concat([{ id: uid(), date: date || today(), label: String(lbl || "").slice(0, 80), score: fwScore(sum), sum: sum, cov: cov, quest: q, sign: signOf(fw) }]);
    if (S.rounds[fw].length > 20) S.rounds[fw] = S.rounds[fw].slice(-20);
    if (clear) { qsOfFw(fw).forEach(function (x) { delete A[x.id]; }); delete A[appliedKeyOf(fw)]; }
    S.roundDue = S.roundDue || {}; if (next) S.roundDue[fw] = next; else delete S.roundDue[fw];
    if (S.signoff && S.signoff[fw]) S.signoff[fw] = { prep: S.signoff[fw].prep || "", status: "Draft" };   // a new cycle starts as a draft; the old sign-off stays in the round
    save();
  }
  function roundCompare(fw, r) {
    var rank = { gap: 0, partial: 1, covered: 2 }, better = [], worse = [], other = [];
    itemsOf(fw).forEach(function (it) {
      var a = r.cov[it.id], b = itemCov(fw, it).v; if (!a || a === b) return;
      if (rank[a] != null && rank[b] != null) (rank[b] > rank[a] ? better : worse).push({ it: it, a: a, b: b }); else other.push({ it: it, a: a, b: b });
    });
    return { better: better, worse: worse, other: other };
  }
  function roundsHtml(fw, pick) {
    var R = roundsOf(fw), due = (S.roundDue || {})[fw];
    var h = '<p class="small">Close a round when an assessment is complete, for example each year. The round keeps the scores, the status of every item and the questionnaire answers, so the next round can be compared with it.' + (due ? ' Next round due: ' + duePill(due) + '.' : "") + '</p>' +
      '<div class="toolbar noprint"><button class="btn ghost small" id="rdClose">Close this round</button></div>';
    if (!R.length) return h + '<p class="muted">No round closed yet for this framework.</p>';
    var r = R.filter(function (x) { return x.id === pick; })[0] || R[R.length - 1], c = roundCompare(fw, r), now = fwSummary(fw), sc = fwScore(now);
    var ref = function (it) { return fw === "iso27001" ? label(it) : (it.ref || it.id); };
    h += (R.length > 1 ? '<div class="noprint"><label class="small" for="rdPick">Compare with</label> <select id="rdPick">' + R.slice().reverse().map(function (x) { return '<option value="' + esc(x.id) + '"' + (x === r ? " selected" : "") + '>' + esc(x.date + (x.label ? " " + x.label : "")) + '</option>'; }).join("") + '</select></div>' : "") +
      '<table class="small"><thead><tr><th></th><th>' + esc(r.date + (r.label ? " (" + r.label + ")" : "")) + '</th><th>Now</th></tr></thead><tbody>' +
      '<tr><td>Score</td><td>' + (Number(r.score) || 0) + '%</td><td><strong>' + sc + '%</strong> ' + delta(r.score, sc) + '</td></tr>' +
      ["covered", "partial", "gap", "na"].map(function (k) { return '<tr><td>' + esc(covWord(fw, k)) + '</td><td>' + (Number(r.sum[k]) || 0) + '</td><td>' + now[k] + '</td></tr>'; }).join("") + '</tbody></table>' +
      '<p class="small"><strong>' + c.better.length + '</strong> improved, <strong>' + c.worse.length + '</strong> worse, <strong>' + c.other.length + '</strong> moved to or from not applicable since that round.</p>' +
      (c.worse.length ? '<p class="small"><strong>Worse:</strong> ' + c.worse.slice(0, 15).map(function (x) { return esc(ref(x.it)) + ' (' + esc(covWord(fw, x.a)) + ' to ' + esc(covWord(fw, x.b)) + ')'; }).join("; ") + (c.worse.length > 15 ? "; ..." : "") + '</p>' : "") +
      (c.better.length ? '<p class="small"><strong>Improved:</strong> ' + c.better.slice(0, 15).map(function (x) { return esc(ref(x.it)) + ' (' + esc(covWord(fw, x.a)) + ' to ' + esc(covWord(fw, x.b)) + ')'; }).join("; ") + (c.better.length > 15 ? "; ..." : "") + '</p>' : "") +
      '<div class="toolbar noprint"><button class="btn ghost small" id="rdCsv" data-rd="' + esc(r.id) + '">Download this round (CSV)</button><button class="btn ghost small" id="rdDel" data-rd="' + esc(r.id) + '">Delete this round</button></div>';
    return h;
  }
  function roundCsv(fw, r) {
    var rows = [["Round", r.date + (r.label ? " " + r.label : ""), "Score " + r.score + "%"], ["Reference", "Requirement", "Status in the round", "Status now"]];
    itemsOf(fw).forEach(function (it) { rows.push([fw === "iso27001" ? label(it) : (it.ref || it.id), it.name, r.cov[it.id] ? covWord(fw, r.cov[it.id]) : "", covWord(fw, itemCov(fw, it).v)]); });
    rows.push([]); rows.push(["Question", "Answer", "Document or record", "Owner", "What is missing / reason"]);
    qsOfFw(fw).forEach(function (q) { var a = r.quest[q.id]; if (a && a.a) rows.push([q.text, qAnsText(a), a.doc || "", a.owner || "", a.gap || ""]); });
    download("round-" + fw + "-" + r.date + ".csv", csv(rows));
  }
  function roundPanel(fw) {
    openPanel("Close this round: " + FW[fw].short, '<p class="small">Saves today\'s scores, the status of every ' + esc(FW[fw].short) + ' item and the questionnaire answers as a round. Nothing else changes, unless you tick the box below.</p>' +
      '<div class="row2"><div class="field"><label for="rdL">Label</label><input type="text" id="rdL" placeholder="e.g. Annual assessment 2026"></div><div class="field"><label for="rdD">Date</label><input type="date" id="rdD" value="' + today() + '"></div></div>' +
      '<div class="field"><label for="rdN">Next round due (optional, shown under Due)</label><input type="date" id="rdN" value="' + addMonths(today(), 12) + '"></div>' +
      '<p class="small muted">The sign-off of the new cycle starts again as Draft; the current one is kept in the round. Maturity levels stay as they are: update them as part of the next round.</p>' +
      '<label class="check"><input type="checkbox" id="rdC"> Clear the questionnaire answers for a fresh round (they stay in the round record; the statuses already applied stay as they are)</label>' +
      '<div class="toolbar"><button class="btn" id="rdGo">Close the round</button></div>', function (body) {
      $("#rdGo", body).addEventListener("click", function () {
        var d = $("#rdD", body).value || today(), nx = $("#rdN", body).value;
        if (nx && nx <= d) { toast("The next round must be after this one"); return; }
        closeRound(fw, $("#rdL", body).value.trim(), d, $("#rdC", body).checked, nx);
        closePanel(); render(current); toast("Round saved");
      });
    });
  }

  var rdPick = {};
  function signPanel(fw) {
    var s0 = signOf(fw);
    openPanel("Sign-off: " + FW[fw].short, '<p class="small">Who prepared and who reviewed this gap assessment. It is printed in the report header and in a sign-off table at the end, and goes into the Word and Excel exports. There are no user accounts: the names are what you type.</p>' +
      '<div class="row2"><div class="field"><label for="sgP">Prepared by</label><input type="text" id="sgP" value="' + esc(s0.prep || S.settings.preparer || "") + '" placeholder="Name, role"></div><div class="field"><label for="sgPD">Prepared on</label><input type="date" id="sgPD" value="' + esc(s0.prepDate || today()) + '"></div></div>' +
      '<div class="row2"><div class="field"><label for="sgR">Reviewed by</label><input type="text" id="sgR" value="' + esc(s0.rev) + '" placeholder="Name, role"></div><div class="field"><label for="sgRD">Reviewed on</label><input type="date" id="sgRD" value="' + esc(s0.revDate) + '"></div></div>' +
      '<div class="field"><label for="sgS">Status</label><select id="sgS">' + SIGNST.map(function (x) { return '<option' + (x === s0.status ? " selected" : "") + '>' + x + '</option>'; }).join("") + '</select></div>' +
      '<p class="small muted">Reviewed and Final need the reviewer and the review date. If statuses change after the review date, the report says so.</p>' +
      '<div class="toolbar"><button class="btn" id="sgGo">Save</button></div>', function (body) {
      $("#sgGo", body).addEventListener("click", function () {
        var o = { prep: $("#sgP", body).value.trim().slice(0, 120), prepDate: $("#sgPD", body).value, rev: $("#sgR", body).value.trim().slice(0, 120), revDate: $("#sgRD", body).value, status: $("#sgS", body).value };
        if (o.status !== "Draft" && (!o.rev || !o.revDate)) { toast("A " + o.status.toLowerCase() + " report needs the reviewer and the review date"); ($("#sgR", body).value ? $("#sgRD", body) : $("#sgR", body)).focus(); return; }
        if (o.revDate && o.revDate > today()) { toast("The review date cannot be in the future"); $("#sgRD", body).focus(); return; }
        if (o.revDate && o.prepDate && o.revDate < o.prepDate) { toast("The review date is before the preparation date"); $("#sgRD", body).focus(); return; }
        if (o.rev && o.prep && o.rev.toLowerCase() === o.prep.toLowerCase() && !confirm("The same person prepared and reviewed it, so the review is not independent. Save anyway?")) return;
        if (o.status !== "Draft") o.snap = signSnap(fw);
        S.signoff = S.signoff || {}; S.signoff[fw] = o;
        save(); closePanel(); renderAssessment(); toast("Sign-off saved");
      });
    });
  }
  /* ---------- 12. Excel or CSV import of questionnaire answers, with a preview ---------- */
  var QHEAD = ["Question ID", "Area", "Reference", "Question", "Answer", "Justification (how it is met)", "Document or record", "Owner", "Approved or reviewed (YYYY-MM-DD)", "What is missing / reason", "Notes"];
  function qTemplate(QS) {
    var A = S.quest || {}, rows = [QHEAD];
    QS.Q.forEach(function (q) { var a = A[q.id] || {}; rows.push([q.id, q.area, q.refs || "", q.text, qAnsText(a), a.why || "", a.doc || "", a.owner || "", a.when || "", a.gap || "", a.note || ""]); });
    var help = [["How to fill in this file"], ["One row per question. Do not change the Question ID column; it is how the answers are matched."], ["Answer: Yes, Partial, No, Not applicable or Not sure. Leave it empty to skip the question."],
      ["Dates as YYYY-MM-DD, for example " + today() + "."], ["Empty cells never clear what is already recorded in the workbench."], ["Import the file in the questionnaire with Import answers. You see a preview first; nothing is applied to the controls or requirements until you press Apply answers."]];
    downloadBlob("questionnaire-" + QS.key + "-template-" + stamp() + ".xlsx", xlsxBlob([{ name: "Answers", rows: rows, widths: [18, 22, 14, 60, 14, 36, 30, 18, 16, 36, 30] }, { name: "How to fill", rows: help, widths: [110] }]));
    toast("Template downloaded");
  }
  function unzip(buf) {
    var u = new Uint8Array(buf), dv = new DataView(buf), eo = -1;
    for (var i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eo = i; break; }
    if (eo < 0) return Promise.reject(new Error("Not an Excel file"));
    var n = dv.getUint16(eo + 10, true), p = dv.getUint32(eo + 16, true), out = {}, jobs = [], total = 0, seen = 0;
    for (var k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var meth = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      var name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (!/^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^\/]+\.xml)$/.test(name)) continue;
      total += usize; if (total > 30e6) return Promise.reject(new Error("File too large"));
      var ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), data = u.subarray(ds, ds + csize);
      jobs.push((function (nm, m, d) {
        if (m === 0) { out[nm] = new TextDecoder().decode(d); return Promise.resolve(); }
        if (m !== 8 || typeof DecompressionStream !== "function") return Promise.reject(new Error("This browser cannot read compressed Excel files; save the sheet as CSV instead"));
        var rd = new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), parts = [], got = 0;
        var pump = function () { return rd.read().then(function (x) {
          if (x.done) { out[nm] = new TextDecoder().decode(concatU8(parts, got)); return; }
          got += x.value.length; seen += x.value.length;
          if (got > 20e6 || seen > 40e6) { try { rd.cancel(); } catch (e) { /* ignore */ } throw new Error("File too large when unpacked"); }
          parts.push(x.value); return pump(); }); };
        return pump();
      })(name, meth, data));
    }
    return Promise.all(jobs).then(function () { return out; });
  }
  function concatU8(parts, n) { var o = new Uint8Array(n), at = 0; parts.forEach(function (x) { o.set(x, at); at += x.length; }); return o; }
  function xlsxRows(files) {
    var P = new DOMParser(), doc = function (t) { return P.parseFromString(t, "application/xml"); };
    var ss = files["xl/sharedStrings.xml"] ? Array.prototype.map.call(doc(files["xl/sharedStrings.xml"]).getElementsByTagName("si"), function (si) { return Array.prototype.map.call(si.getElementsByTagName("t"), function (t) { return t.textContent; }).join(""); }) : [];
    var sheet = "xl/worksheets/sheet1.xml";
    try {
      var wb = doc(files["xl/workbook.xml"]), first = wb.getElementsByTagName("sheet")[0], rid = first && (first.getAttribute("r:id") || first.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id"));
      var rels = doc(files["xl/_rels/workbook.xml.rels"]).getElementsByTagName("Relationship");
      for (var i = 0; i < rels.length; i++) if (rels[i].getAttribute("Id") === rid) { var tg = rels[i].getAttribute("Target").replace(/^\/?xl\//, "").replace(/^\//, ""); sheet = "xl/" + tg; }
    } catch (e) { /* fall back to sheet1 */ }
    if (!files[sheet]) throw new Error("No worksheet found");
    var rows = [], colN = function (ref) { var m = /^([A-Z]+)/.exec(ref || ""), n = 0; if (!m) return -1; for (var j = 0; j < m[1].length; j++) n = n * 26 + m[1].charCodeAt(j) - 64; return n - 1; };
    Array.prototype.forEach.call(doc(files[sheet]).getElementsByTagName("row"), function (r) {
      var row = [], ci = 0, rn = Number(r.getAttribute("r")) || rows.length + 1;
      while (rows.length < rn - 1 && rows.length < 100000) rows.push([]);
      Array.prototype.forEach.call(r.getElementsByTagName("c"), function (c) {
        var at = colN(c.getAttribute("r")); if (at >= 0) ci = at;
        var t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0], val = "";
        if (t === "s") val = ss[Number(v && v.textContent)] || "";
        else if (t === "inlineStr") val = Array.prototype.map.call(c.getElementsByTagName("t"), function (x) { return x.textContent; }).join("");
        else if (v) { val = v.textContent; if (t !== "str" && t !== "b" && t !== "e" && /^\d+(\.\d+)?$/.test(val)) val = { num: Number(val) }; }
        row[ci++] = val;
      });
      rows.push(row);
    });
    return rows;
  }
  var ANSIN = { "yes": "yes", "y": "yes", "partial": "partly", "partly": "partly", "no": "no", "n": "no", "not applicable": "na", "n/a": "na", "na": "na", "not sure": "unsure", "unsure": "unsure" };
  function cellStr(v) { return v && typeof v === "object" ? String(v.num) : String(v == null ? "" : v).trim(); }
  /* A date from a cell: YYYY-MM-DD, an Excel date serial, or D/M/YYYY when the day is clearly the day (13 or more).
     Returns "" for empty, null when the value is invalid or ambiguous (for example 03/04/2026). */
  function validYmd(y, mo, d) { var t = new Date(Date.UTC(y, mo - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && y >= 1990 && y <= 2100 ? t.toISOString().slice(0, 10) : null; }
  function cellDate(v) {
    if (v && typeof v === "object") { if (v.num > 20000 && v.num < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(v.num) * 86400000).toISOString().slice(0, 10); return null; }
    var s = String(v || "").trim(); if (!s) return "";
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s.replace(/[T ].*$/, "")); if (m) return validYmd(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(s);
    if (m) { var a = +m[1], b = +m[2]; if (a > 12 && b <= 12) return validYmd(+m[3], b, a); if (b > 12 && a <= 12) return validYmd(+m[3], a, b); if (a === b) return validYmd(+m[3], a, a); return null; }
    return null;
  }
  function qImportPlan(QS, rows) {
    var hi = -1; for (var i = 0; i < Math.min(rows.length, 10); i++) if ((rows[i] || []).some(function (c) { return /^question id$/i.test(cellStr(c)); })) { hi = i; break; }
    if (hi < 0) return { err: "No column named Question ID. Download the template, fill it in and import it again." };
    var H = rows[hi].map(function (c) { return cellStr(c).toLowerCase(); }), col = function (pfx) { for (var j = 0; j < H.length; j++) if (H[j].indexOf(pfx) === 0) return j; return -1; };
    var C = { id: col("question id"), a: col("answer"), why: col("justification"), doc: col("document"), owner: col("owner"), when: col("approved"), gap: col("what is missing"), note: col("notes") };
    if (C.a < 0) return { err: "No Answer column found." };
    var byId = {}; QS.Q.forEach(function (q, k) { byId[q.id] = { q: q, n: k + 1 }; });
    var A = S.quest || {}, out = [], warn = [], seen = {};
    rows.slice(hi + 1).forEach(function (r, k) {
      var line = hi + k + 2, id = cellStr(r[C.id]); if (!id && !r.some(function (c) { return cellStr(c); })) return;
      if (!byId[id]) { warn.push("Row " + line + ": unknown or hidden question \"" + id.slice(0, 40) + "\"; skipped."); return; }
      if (seen[id]) { warn.push("Row " + line + ": question " + byId[id].n + " appears twice; the later row is used."); }
      seen[id] = 1;
      var raw = cellStr(r[C.a]).toLowerCase(), a = raw ? ANSIN[raw] : "";
      if (raw && !a) { warn.push("Row " + line + ": answer \"" + raw.slice(0, 30) + "\" is not Yes, Partial, No, Not applicable or Not sure; skipped."); return; }
      var f = {}; ["why", "doc", "owner", "gap", "note"].forEach(function (k2) { if (C[k2] >= 0) { var v = cellStr(r[C[k2]]); if (v) f[k2] = v.slice(0, k2 === "note" ? 4000 : 500); } });
      if (C.when >= 0 && r[C.when] != null && cellStr(r[C.when])) { var dd = cellDate(r[C.when]); if (dd === null) warn.push("Row " + line + ": date \"" + cellStr(r[C.when]).slice(0, 20) + "\" is not a valid date or is ambiguous (day and month could be swapped); left out. Use YYYY-MM-DD."); else if (dd) f.when = dd; }
      if (!a && !Object.keys(f).length) return;
      out = out.filter(function (x) { return x.q.id !== id; });
      out.push({ q: byId[id].q, n: byId[id].n, cur: A[id] || {}, a: a, f: f });
    });
    return { rows: out, warn: warn };
  }
  function qImportPanel(QS, plan) {
    var nNew = plan.rows.filter(function (x) { return x.a && !x.cur.a; }).length, nChg = plan.rows.filter(function (x) { return x.a && x.cur.a && x.cur.a !== x.a; }).length;
    var draw = function (over) {
      return plan.rows.slice(0, 300).map(function (x) {
        var keep = x.cur.a && !over, to = x.a && !keep ? x.a : x.cur.a;
        return '<tr><td>' + x.n + '</td><td>' + esc(x.q.text.slice(0, 90)) + (x.q.text.length > 90 ? "..." : "") + '</td><td>' + esc(qAnsText(x.cur) || "-") + '</td><td>' + (to !== x.cur.a ? '<strong>' + esc(qAnsText({ a: to }) || "-") + '</strong>' : esc(qAnsText({ a: to }) || "-")) + (x.a && x.cur.a && x.a !== x.cur.a && keep ? ' <span class="small muted">(file says ' + esc(qAnsText({ a: x.a })) + '; recorded answer kept, the row\'s details are not imported)</span>' : "") + '</td><td class="small">' + esc(Object.keys(x.f).map(function (k) { return { why: "justification", doc: "document", owner: "owner", when: "date", gap: "what is missing", note: "notes" }[k]; }).join(", ")) + '</td></tr>';
      }).join("");
    };
    openPanel("Import answers: preview", '<p>' + plan.rows.length + ' question' + (plan.rows.length === 1 ? "" : "s") + ' in the file have an answer or details: ' + nNew + ' new answer' + (nNew === 1 ? "" : "s") + ', ' + nChg + ' different from the answer already recorded.</p>' +
      (plan.warn.length ? '<div class="fwnote small"><strong>' + plan.warn.length + ' row' + (plan.warn.length === 1 ? "" : "s") + ' need attention:</strong><ul>' + plan.warn.slice(0, 20).map(function (w) { return '<li>' + esc(w) + '</li>'; }).join("") + '</ul>' + (plan.warn.length > 20 ? "+" + (plan.warn.length - 20) + " more" : "") + '</div>' : "") +
      '<fieldset class="small"><legend>Answers already recorded</legend><label class="check"><input type="radio" name="impOver" value="0" checked> Keep them; fill only unanswered questions</label><label class="check"><input type="radio" name="impOver" value="1"> Replace them with the answers in the file</label></fieldset>' +
      '<p class="small muted">Empty cells never clear what is recorded. Details in the file (document, owner, dates, text) fill empty fields, or replace them when you choose to replace. Nothing is applied to the controls or requirements until you press Apply answers.</p>' +
      '<div class="tablewrap"><table class="small"><thead><tr><th>#</th><th>Question</th><th>Now</th><th>After import</th><th>Details</th></tr></thead><tbody id="impBody">' + draw(false) + '</tbody></table></div>' +
      (plan.rows.length > 300 ? '<p class="small muted">First 300 rows shown.</p>' : "") +
      '<div class="toolbar"><button class="btn" id="impGo">Import</button><button class="btn ghost" id="impNo">Cancel</button></div>', function (body) {
      $all('input[name="impOver"]', body).forEach(function (r) { r.addEventListener("change", function () { $("#impBody", body).innerHTML = draw(this.value === "1"); }); });
      $("#impNo", body).addEventListener("click", closePanel);
      $("#impGo", body).addEventListener("click", function () {
        var over = $('input[name="impOver"]:checked', body).value === "1", n = 0;
        S.quest = S.quest || {};
        plan.rows.forEach(function (x) {
          var o = S.quest[x.q.id] || {}, touched = false;
          if (!over && x.a && o.a && o.a !== x.a) return;     // the recorded answer is kept: the file's details belong to a different answer
          if (x.a && (!o.a || over) && o.a !== x.a) { o.a = x.a; o.date = today(); delete o.rule; delete o.reused; touched = true; }
          Object.keys(x.f).forEach(function (k) { if (!o[k] || over) { if (o[k] !== x.f[k]) { o[k] = x.f[k]; touched = true; } } });
          if (touched) { o.imported = today(); S.quest[x.q.id] = o; n++; }
        });
        qRulesAll(); save(); closePanel(); renderQuestionnaire();
        toast(n + " question" + (n === 1 ? "" : "s") + " updated from the file. Check them, then press Apply answers.");
      });
    });
  }
  function qImportFile(QS, file) {
    if (!file) return;
    if (file.size > 10e6) { toast("The file is larger than 10 MB"); return; }
    var done = function (rows) { var p = qImportPlan(QS, rows); if (p.err) { toast(p.err); return; } if (!p.rows.length && !p.warn.length) { toast("No answers found in the file"); return; } qImportPanel(QS, p); };
    var fail = function (e) { toast("Could not read the file: " + (e && e.message ? e.message : "unknown error")); };
    if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
      file.arrayBuffer().then(function (buf) {
        var txt, cp = false;
        try { txt = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { txt = new TextDecoder("windows-1252").decode(buf); cp = true; }
        if (cp) toast("The CSV is not UTF-8; it was read as Windows-1252 (Excel on Windows). Check accented letters in the preview.");
        done(parseCsv(txt));
      }).catch(fail);
      return;
    }
    file.arrayBuffer().then(unzip).then(function (files) { done(xlsxRows(files)); }).catch(fail);
  }

  /* ---------- 11 and 15. Section navigator, filter, next unanswered ---------- */
  var QFILT = [["all", "All questions"], ["open", "Unanswered"], ["gaps", "Gaps only (No or Partial)"], ["inc", "Answers missing details"], ["sf", "Supervisory focus only"]];
  function qMatch(a, f, its) {
    a = a || {};
    if (f === "sf") return !!its && sfUniq(its).length > 0;
    if (f === "open") return !a.a;
    if (f === "gaps") return a.a === "no" || a.a === "partly";
    if (f === "inc") return qMissing(a).length > 0;
    return true;
  }
  function qNavHtml(QS) {
    var A = S.quest || {}, areas = [], by = {};
    QS.Q.forEach(function (q) { if (!by[q.area]) { by[q.area] = { n: 0, d: 0, g: 0 }; areas.push(q.area); } var a = A[q.id] || {}; by[q.area].n++; if (a.a) by[q.area].d++; if (a.a === "no" || a.a === "partly") by[q.area].g++; });
    if (areas.length < 2) return '<nav id="qNav" hidden></nav>';
    return '<nav id="qNav" class="qnav" aria-label="Sections of the questionnaire">' + areas.map(function (ar) {
      var x = by[ar], st = x.d === x.n ? "done" : x.d ? "some" : "none";
      return '<button class="qnavb qn-' + st + '" data-qarea="' + esc(QS.key + "|" + ar) + '" title="' + esc(ar + ": " + x.d + " of " + x.n + " answered" + (x.g ? ", " + x.g + " gaps" : "")) + '"><span class="qnavt">' + esc(ar) + '</span> <span class="qnavc">' + x.d + '/' + x.n + (x.g ? ' · ' + x.g + ' gap' + (x.g === 1 ? "" : "s") : "") + '</span></button>';
    }).join("") + '</nav>';
  }
  function qJump(qid) {
    var cd = document.getElementById("q-" + qid); if (!cd) return false;
    var dg = cd.closest("details.qgrp"); if (dg && !dg.open) { dg.open = true; qview.open[dg.dataset.area] = true; }
    cd.scrollIntoView({ block: "start" }); var r1 = cd.querySelector("input[data-q]:checked") || cd.querySelector("input[data-q]"); if (r1) r1.focus({ preventScroll: true });
    return true;
  }

  /* ---------- Next steps ---------- */
  function nextSteps() {
    if (curCat() === "ai") return nextStepsAI();
    var out = [], items = D.iso27001;
    var applicable = items.filter(function (c) { return ctlStatus(c.id) !== "na"; });
    var answered = D.questions.filter(function (q) { return S.quest[q.id] && S.quest[q.id].a; }).length;
    if (!items.some(function (c) { return isSetCtl(c.id); }) && !answered) out.push({ n: D.questions.length, t: "questions in the questionnaire fill in all controls quickly, also in a workshop", k: "quest" });
    var reuse = qReuseCount();
    reuse.forEach(function (r) { out.push({ n: r.n, t: r.std + " questions can take an answer you already gave in another questionnaire", k: "quest:" + r.key }); });
    var ns = applicable.filter(function (c) { return ctlStatus(c.id) === "none"; }).length;
    if (ns) out.push({ n: ns, t: "applicable controls not started yet", k: "c-none" });
    var no = applicable.filter(function (c) { return !(S.controls[c.id] || {}).owner; }).length;
    if (no) out.push({ n: no, t: "applicable controls without an owner", k: "c-noowner" });
    var ne = items.filter(function (c) { return ctlStatus(c.id) === "impl" && !hasEv(c.id); }).length;
    if (ne) out.push({ n: ne, t: "implemented controls without evidence", k: "c-noev" });
    Object.keys(D.profiles || {}).forEach(function (pk) {
      var dpr = D.profiles[pk], fv = dpr.fws.filter(vis)[0];
      if (fv && profAnswered(pk) < dpr.fields.length) out.push({ n: dpr.fields.length - profAnswered(pk), t: dpr.todo || "DORA profile questions unanswered: answer them so articles that do not apply (e.g. Art. 16 or Art. 5 to 14) drop out", k: "f-prof:" + fv });
    });
    var direct = [], noAct = [];
    catFws("sec", false).forEach(function (f) {
      D.requirements[f.id].forEach(function (it) {
        var cv = reqCoverage(it.id);
        if ((it.beyond || !(REV[it.id] || []).length) && !cv.manual && cv.v !== "na") direct.push(f.id);
        if (cv.v === "gap" && !S.actions.some(function (a) { return a.link === it.id && a.status !== "Done"; })) noAct.push(f.id);
      });
    });
    if (direct.length) out.push({ n: direct.length, t: "requirements need a direct assessment (obligations beyond ISO 27001)", k: "f-direct:" + direct[0] });
    if (noAct.length) out.push({ n: noAct.length, t: "gaps have no action yet", k: "f-gap:" + noAct[0] });
    commonSteps(out);
    return out;
  }
  function nextStepsAI() {
    var out = [], items = D.requirements.iso42001;
    var unset = items.filter(function (it) { return !(S.reqs[it.id] || {}).status; });
    var aiAns = D.aiQuestions.filter(function (q) { return S.quest[q.id] && S.quest[q.id].a; }).length;
    if (unset.length === items.length && !aiAns) out.push({ n: D.aiQuestions.length, t: "questions in the AI governance questionnaire fill in all ISO 42001 items quickly", k: "quest" });
    qReuseCount().forEach(function (r) { out.push({ n: r.n, t: r.std + " questions can take an answer you already gave in another questionnaire", k: "quest:" + r.key }); });
    var act = S.aiSystems.filter(sysActive);
    if (vis("aiact") && !act.length) out.push({ n: "No", t: "AI systems in the register yet: add them to see which AI Act articles apply to you", k: "ai-reg" });
    var tbc = act.filter(function (s) { return s.kind !== "gpai" && (!(s.roles || []).length || sysFlags(s).unsure); }).length;
    if (tbc) out.push({ n: tbc, t: "AI systems need their role or classification confirmed", k: "ai-reg" });
    var pro = act.filter(function (s) { return sysClass(s).k === "prohibited"; }).length;
    if (pro) out.push({ n: pro, t: "AI systems may fall under a prohibited practice: check them now", k: "ai-reg" });
    var noIa = act.filter(function (s) { return sysImpactNeed(s) && !(s.impact || {}).date; }).length;
    if (noIa) out.push({ n: noIa, t: "AI systems need an impact assessment" + (act.some(function (s) { return sysImpactNeed(s) === "fria" && !(s.impact || {}).date; }) ? " (some need a fundamental rights impact assessment)" : ""), k: "ai-reg" });
    if (vis("aiact")) {
      var dirA = D.requirements.aiact.filter(function (it) { var cv = reqCoverage(it.id); return !cv.manual && cv.v !== "na" && (it.beyond || !supRaw(it.id).length); }).length;
      if (dirA) out.push({ n: dirA, t: act.length ? "AI Act articles that apply need a direct assessment (legal specifics)" : "AI Act articles need a direct assessment; the register narrows them down to what applies", k: "f-direct:aiact" });
    }
    var gapN = items.filter(function (it) { return reqCoverage(it.id).v === "gap"; }).length;
    if (gapN) out.push({ n: gapN, t: "ISO 42001 items not started or not assessed yet", k: "ai-gap" });
    var no = items.filter(function (it) { return reqCoverage(it.id).v !== "na" && !(S.reqs[it.id] || {}).owner; }).length;
    if (no) out.push({ n: no, t: "applicable ISO 42001 items without an owner", k: "ai-noowner" });
    var noAct = [];
    catFws("ai", false).forEach(function (f) {
      D.requirements[f.id].forEach(function (it) {
        if (f.id === "gdpr" && !it.ai) return;
        if (reqCoverage(it.id).v === "gap" && !S.actions.some(function (a) { return a.link === it.id && a.status !== "Done"; })) noAct.push(f.id);
      });
    });
    if (noAct.length) out.push({ n: noAct.length, t: "gaps in the AI governance frameworks have no action yet", k: "f-gap:" + noAct[0] });
    commonSteps(out);
    return out;
  }
  function commonSteps(out) {
    var late = S.actions.filter(actionLate).length;
    if (late) out.push({ n: late, t: "actions are overdue", k: "a-late" });
    var rev = reviewList().filter(function (x) { return dueState(x.next) === "overdue"; }).length;
    if (rev) out.push({ n: rev, t: "evidence or control reviews are overdue", k: "evid" });
    var hr = S.risks.filter(function (r) { var l = riskLevel(riskScore(r)); return r.status !== "Closed" && (l === "high" || l === "critical") && (!r.owner || !r.due); }).length;
    if (hr) out.push({ n: hr, t: "high or critical risks without owner or due date", k: "risks" });
    if (backupDue()) out.push({ n: META.lastBackup ? daysSince(META.lastBackup) + " days" : "No", t: META.lastBackup ? "since the last backup" : "backup yet; your data lives only in this browser", k: "backup" });
  }
  function doNext(k) {
    var p = k.split(":");
    if (p[0] === "quest") { if (p[1]) qsel[curCat()] = p[1]; go("questionnaire"); }
    else if (p[0] === "ai-reg") go("aisystems");
    else if (p[0] === "ai-gap") { acf = { q: "", group: "", status: "gap", fws: [], x: "" }; go("controls"); }
    else if (p[0] === "ai-direct") { acf = { q: "", group: "", status: "", fws: [], x: "direct" }; go("controls"); }
    else if (p[0] === "ai-noowner") { acf = { q: "", group: "", status: "", fws: [], x: "noowner" }; go("controls"); }
    else if (p[0] === "c-none") { cf = { q: "", group: "", status: "none", fws: [], x: "" }; go("controls"); }
    else if (p[0] === "c-noowner") { cf = { q: "", group: "", status: "", fws: [], x: "noowner" }; go("controls"); }
    else if (p[0] === "c-noev") { cf = { q: "", group: "", status: "", fws: [], x: "noev" }; go("controls"); }
    else if (p[0] === "f-direct") { activeFw = p[1]; ff.cov = "direct"; go("frameworks"); }
    else if (p[0] === "f-prof") { activeFw = p[1]; ff.cov = ""; go("frameworks"); }
    else if (p[0] === "f-gap") { activeFw = p[1]; ff.cov = "gap"; go("frameworks"); }
    else if (p[0] === "report") openAssessment(p[1]);
    else if (p[0] === "wizard") openWizard();
    else if (p[0] === "cert") { go("dashboard"); var cc = document.getElementById("certCard"); if (cc) cc.scrollIntoView({ block: "start" }); }
    else if (p[0] === "ai-reg-path") go("aisystems");
    else if (p[0] === "a-late") { af.show = "overdue"; go("actions"); }
    else if (p[0] === "evid") go("evidence");
    else if (p[0] === "risks") go("risks");
    else if (p[0] === "backup") downloadFull();
  }
  /* ---------- Certification readiness (ISO 27001 or ISO 42001, clauses 4 to 10) ---------- */
  /* What a certification body checks in the management system, in our own words, with the clause numbers. */
  var CERT = {
    sec: { std: "ISO 27001", items: [
      ["Scope of the ISMS, written down, with exclusions and interfaces", ["4.1", "4.2", "4.3", "4.4"]],
      ["Information security policy approved by top management and communicated, with roles and responsibilities assigned", ["5.1c", "5.2c", "5.3c"]],
      ["Risk assessment method and its results", ["6.1.2", "8.2c"]],
      ["Risk treatment plan and the Statement of Applicability, with the plan and the residual risks accepted by the risk owners", ["6.1.3", "8.3c"]],
      ["Information security objectives with plans and measures", ["6.2c", "6.3c"]],
      ["Resources, evidence of competence, awareness and communication", ["7.1c", "7.2c", "7.3c", "7.4c"]],
      ["Control of documented information (versions, approval, access) and operational planning and control", ["7.5c", "8.1c"]],
      ["Monitoring and measurement results", ["9.1c"]],
      ["Internal audit programme, with at least one complete internal audit and its report", ["9.2c"]],
      ["Management review held, with minutes and decisions", ["9.3c"]],
      ["Nonconformities and corrective actions recorded, and continual improvement", ["10.1c", "10.2c"]]
    ] },
    ai: { std: "ISO 42001", items: [
      ["Context, interested parties, AI roles and the scope of the AI management system", ["42-4"]],
      ["AI policy and roles, approved by top management", ["42-5"]],
      ["Measurable AI objectives with owners and deadlines", ["42-6.2"]],
      ["AI risk assessment method and its results", ["42-6.1.2"]],
      ["AI risk treatment plan and the Statement of Applicability", ["42-6.1.3"]],
      ["AI system impact assessments", ["42-6.1.4"]],
      ["Resources, competence, awareness, communication and documented information", ["42-7"]],
      ["Operation: risk assessments, treatment and impact assessments carried out as planned", ["42-8"]],
      ["Monitoring results, at least one complete internal audit and one management review", ["42-9"]],
      ["Nonconformities, corrective actions and continual improvement", ["42-10"]]
    ] }
  };
  /* Text the questionnaire puts in when no reason was given: a prompt, not a justification */
  var NAWHY = "Not applicable (questionnaire answer); add the reason.";
  function hasJust(o) { var j = String((o && o.justification) || "").trim(); return !!j && j !== NAWHY; }
  function certState(cat) {
    var def = CERT[cat]; if (!def) return null;
    var rows = def.items.map(function (it) {
      var st = it[1].map(function (id) { return cat === "sec" ? ctlStatus(id) : QFROM[reqCoverage(id).v]; });
      var ev = it[1].every(function (id) { return cat === "sec" ? hasEv(id) : !!((S.reqs[id] || {}).evidence) || evShared(id).length > 0; });
      var v = st.every(function (x) { return x === "impl"; }) ? (ev ? "ready" : "noev") : st.some(function (x) { return x === "impl" || x === "prog"; }) ? "prog" : "none";
      return { t: it[0], ids: it[1], v: v };
    });
    var soa = null;
    if (cat === "sec") {
      var ann = D.iso27001.filter(function (c) { return c.type !== "clause"; });
      soa = { open: ann.filter(function (c) { return !isSetCtl(c.id); }).length, nojust: ann.filter(function (c) { var o = S.controls[c.id]; return o && o.applicable === false && !hasJust(o); }).length, total: ann.length };
    }
    if (cat === "ai") {
      var a42 = D.requirements.iso42001.filter(function (r) { return r.id.indexOf("42-") !== 0; });
      soa = { open: a42.filter(function (r) { return !(S.reqs[r.id] || {}).status; }).length, nojust: a42.filter(function (r) { return reqCoverage(r.id).v === "na" && !hasJust(S.reqs[r.id]); }).length, total: a42.length };
    }
    var ready = rows.filter(function (r) { return r.v === "ready"; }).length;
    return { std: def.std, rows: rows, soa: soa, ready: ready, done: ready === rows.length && (!soa || (!soa.open && !soa.nojust)) };
  }
  var CERTTXT = { ready: ["s-impl", "Ready"], noev: ["s-prog", "Implemented, no evidence linked"], prog: ["s-prog", "In progress"], none: ["s-none", "Not started"] };
  function certCard(cat) {
    var c = certState(cat); if (!c) return "";
    return '<div class="card certcard" id="certCard"><h2>Certification readiness: ' + esc(c.std) + ' (clauses 4 to 10)</h2>' +
      '<p class="small">For certification the auditor checks the management system first, not only the controls. Each line below must be in place and backed by evidence before the Stage 2 audit. Status comes from Controls, so apply your questionnaire answers first. ' + c.ready + ' of ' + c.rows.length + ' ready.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>What the auditor looks for</th><th>Clauses</th><th>Status</th></tr></thead><tbody>' +
      c.rows.map(function (r) {
        return '<tr><td>' + esc(r.t) + '</td><td>' + r.ids.map(function (id) { return cat === "sec" ? '<button class="chip" data-ctl="' + esc(id) + '" title="' + esc(ISO[id] ? ISO[id].name : id) + '">' + esc(label(ISO[id] || { id: id })) + '</button>' : '<button class="chip" data-req="' + esc(id) + '">' + esc(reqLabel(id)) + '</button>'; }).join(" ") + '</td><td><span class="pill ' + CERTTXT[r.v][0] + '">' + CERTTXT[r.v][1] + '</span></td></tr>';
      }).join("") + '</tbody></table></div>' +
      (c.soa ? '<p class="small"><strong>Statement of Applicability:</strong> ' + (c.soa.open ? c.soa.open + ' of ' + c.soa.total + ' Annex A controls have no decision (status) yet' : 'every Annex A control has a decision') + (c.soa.nojust ? '; ' + c.soa.nojust + ' excluded control' + (c.soa.nojust === 1 ? " has" : "s have") + ' no justification' : "") + '. <a href="#" data-goto="reports">Export it</a> from Reports when complete.</p>' : "") +
      '<details class="small"><summary>How certification works (indicative)</summary><ul>' +
      '<li><strong>Stage 1:</strong> the certification body reviews your documents (scope, policy, risk assessment, Statement of Applicability, internal audit, management review) and whether you are ready.</li>' +
      '<li><strong>Stage 2:</strong> it checks on site or remotely that the management system and the controls work in practice, using your records as evidence.</li>' +
      '<li>Certification bodies usually expect the management system to have run for a few months, with at least one internal audit and one management review, before Stage 2. Ask your certification body.</li>' +
      '<li>A certificate normally runs for three years, with surveillance audits in between and a recertification audit at the end.</li>' +
      '<li>' + (cat === "ai" ? "EU AI Act answers are offered in the ISO 42001 questionnaire, as Partial. ISO 27001 does not count for ISO 42001: the AI management system is certified on its own." : "Work you already did for DORA, NIS2, GDPR or the CBC directive counts: the ISO 27001 questionnaire reuses those answers.") + '</li></ul></details></div>';
  }
  /* ---------- Guided path: the steps of a complete gap assessment, with what is done ---------- */
  function pathSteps(cat) {
    var steps = [], A = S.quest || {}, fws = catFws(cat, false), isAi = cat === "ai";
    steps.push({ t: "Choose what applies to you", d: "Run the setup wizard: a few questions on your organisation suggest the standards and laws that apply.",
      done: !!(S.wizardDone || S.chosen || S.org), info: fws.length ? fws.map(function (f) { return f.short; }).join(", ") : "Only " + FW[CAT[cat].hub].short, k: "wizard" });
    var prof = [];
    Object.keys(D.profiles || {}).forEach(function (pk) {
      var dp = D.profiles[pk], fv = dp.fws.filter(function (f) { return fws.some(function (x) { return x.id === f; }); })[0];
      if (fv) prof.push({ n: dp.title, ok: profAnswered(pk) >= dp.fields.length, k: (D.fwQuestions || {})[fv] ? "quest:" + fv : "f-prof:" + fv });
    });
    if (isAi && on("aiact")) prof.push({ n: "AI systems register", ok: S.aiSystems.length > 0, k: "ai-reg-path" });
    var pOpen = prof.filter(function (x) { return !x.ok; });
    steps.push({ t: "Describe your organisation", d: "Short questions per law (for example: are you a microenterprise?). They take out the articles that do not apply to you, so you answer only what matters.",
      done: !pOpen.length, skip: !prof.length, info: prof.length ? prof.map(function (x) { return x.n + (x.ok ? " done" : " open"); }).join(", ") : "Nothing to describe for these standards", k: pOpen.length ? pOpen[0].k : "" });
    var sets = [], saved = JSON.stringify(qsel);
    try {
      qSets(cat).forEach(function (st) {
        qsel[cat] = st.key; var QS = qSet(); if (!QS || QS.key !== st.key) return;
        var n = QS.Q.filter(function (q) { return A[q.id] && A[q.id].a; }).length;
        sets.push({ key: st.key, lbl: st.label, n: n, t: QS.Q.length, applied: !!A[QS.appliedKey] });
      });
    } finally { qsel = JSON.parse(saved); }
    var qOpen = sets.filter(function (x) { return x.n < x.t; }), anyAns = sets.some(function (x) { return x.n; });
    /* Statuses set by hand or imported (SoA) also count: the questionnaires are then optional. */
    var manual = isAi ? D.requirements.iso42001.some(function (r) { return (S.reqs[r.id] || {}).status; }) : D.iso27001.some(function (c) { return isSetCtl(c.id); });
    var qSkip = manual && !anyAns;
    steps.push({ t: "Answer the questionnaires", d: "Plain-language questions with guidance on what a good answer must show. Answers you already gave in another questionnaire are offered again, so you do not start from zero.",
      done: sets.length > 0 && !qOpen.length, skip: qSkip, info: (qSkip ? "Statuses were set directly; the questionnaires are optional. " : "") + sets.map(function (x) { return x.lbl + " " + x.n + "/" + x.t; }).join(", "), k: "quest:" + (qOpen[0] || sets[0] || {}).key });
    var notApplied = sets.filter(function (x) { return x.n && !x.applied; });
    steps.push({ t: "Apply the answers", d: "Press Apply in each questionnaire. Your answers then set the status of every control and article they cover; you see the change before it is saved.",
      done: sets.some(function (x) { return x.applied; }) && !notApplied.length, skip: qSkip, info: notApplied.length ? "Not applied yet: " + notApplied.map(function (x) { return x.lbl; }).join(", ") : sets.some(function (x) { return x.applied; }) ? "All answered questionnaires applied" : "Nothing applied yet", k: "quest:" + (notApplied[0] || qOpen[0] || sets[0] || {}).key });
    var gaps = 0, noAct = 0, gfw = "", direct = 0;
    function hasAct(id) { return S.actions.some(function (a) { return a.link === id && a.status !== "Done"; }); }
    if (!isAi && vis("iso27001")) D.iso27001.forEach(function (c) {
      if (c.type === "clause" || ctlStatus(c.id) !== "none") return;
      gaps++; if (!hasAct(c.id)) { noAct++; if (!gfw) gfw = "c-none"; }
    });
    catFws(cat, isAi).forEach(function (f) {
      (itemsIn(f.id, cat) || []).forEach(function (it) {
        var cv = reqCoverage(it.id);
        if (cv.v === "gap") { gaps++; if (!hasAct(it.id)) { noAct++; if (!gfw) gfw = f.id; } }
        if (f.id !== CAT[cat].hub && (it.beyond || !supRaw(it.id).length) && !cv.manual && cv.v !== "na") direct++;
      });
    });
    var applied = steps[3].done || manual;
    steps.push({ t: "Review the gaps and plan actions", d: "In each framework view, check the result, assess directly what the questions could not decide, and create an action with an owner and a date for every gap.",
      done: applied && !noAct, info: gaps + " gap" + (gaps === 1 ? "" : "s") + ", " + noAct + " without an action" + (direct ? ", " + direct + " item" + (direct === 1 ? "" : "s") + " to assess directly" : ""), k: noAct ? (gfw === "iso42001" ? "ai-gap" : gfw === "c-none" ? "c-none" : "f-gap:" + gfw) : fws.length ? "f-direct:" + fws[0].id : isAi ? "ai-gap" : "c-none" });
    var goal = (S.certGoal || {})[cat];
    if (goal && CERT[cat]) {
      var cs = certState(cat);
      steps.push({ t: "Get ready for " + cs.std + " certification", d: "The auditor checks the management system itself (scope, policy, risk assessment, Statement of Applicability, internal audit, management review). The readiness check below shows what is still missing.",
        done: cs.done, info: cs.ready + " of " + cs.rows.length + " management system items ready", k: "cert" });
    }
    var rf = catFws(cat, true), rep = rf.filter(function (f) { return (S.reported || {})[f.id]; });
    steps.push({ t: "Produce the report", d: "Open the gap assessment report of each standard and framework: findings, evidence, owners and actions, ready to print or export.",
      done: rep.length === rf.length, info: rep.length + " of " + rf.length + " reports opened", k: "report:" + (rf.filter(function (f) { return !(S.reported || {})[f.id]; })[0] || rf[0]).id });
    return steps;
  }
  /* The one main button of the Dashboard: the next step of the path. */
  function pathContinue() {
    var st = pathSteps(curCat()), cur = st.filter(function (x) { return !x.done && !x.skip && x.k; })[0];
    return cur ? '<button class="btn" data-next="' + esc(cur.k) + '">Continue: ' + esc(cur.t) + '</button>' : '<button class="btn" data-goto="reports">Open the reports</button>';
  }
  function pathCard() {
    var cat = curCat(), st = pathSteps(cat), done = st.filter(function (x) { return x.done || x.skip; }).length, cur = -1;
    st.forEach(function (x, i) { if (cur < 0 && !x.done && !x.skip) cur = i; });
    var all = cur < 0;
    var cg = CERT[cat] ? '<label class="check small certgoal"><input type="checkbox" id="certGoal"' + ((S.certGoal || {})[cat] ? " checked" : "") + '> Our goal is ' + esc(CERT[cat].std) + ' certification (adds a readiness check of clauses 4 to 10)</label>' : "";
    return '<details class="card pathcard"' + (all ? "" : " open") + '><summary><strong>Your path to a complete gap assessment</strong> <span class="small muted">' + done + ' of ' + st.length + ' steps done</span></summary>' + cg +
      '<div class="bar" role="img" aria-label="' + done + ' of ' + st.length + ' steps done"><span class="b-ok" data-w="' + Math.round(done / st.length * 100) + '"></span></div>' +
      '<ol class="path">' + st.map(function (x, i) {
        var cls = x.done || x.skip ? "done" : i === cur ? "now" : "todo";
        return '<li class="' + cls + '"><span class="pmark" aria-hidden="true">' + (cls === "done" ? "&#10003;" : i + 1) + '</span><div><strong>' + esc(x.t) + '</strong>' + (cls === "done" ? ' <span class="small muted">' + (x.skip ? "Not needed" : "Done") + '</span>' : "") +
          (i === cur ? '<p class="small">' + esc(x.d) + '</p>' : "") + (x.info ? '<p class="small muted">' + esc(x.info) + '</p>' : "") +
          (x.k ? '<button class="btn ' + (i === cur ? "" : "ghost ") + 'small" data-next="' + esc(x.k) + '">' + (i === cur ? "Start this step" : cls === "done" ? "Open" : "Go") + '</button>' : "") + '</div></li>';
      }).join("") + '</ol>' +
      (all ? '<p class="small">All steps done. Keep evidence, actions and reviews current, and repeat the questionnaires when something changes.</p>' : '<p class="small muted">New to these terms? See the <a href="#" data-gloss="">glossary</a>. Nothing here is legal advice; results marked indicative need your judgement.</p>') + '</details>';
  }
  function nextCard() {
    var ns = nextSteps();
    if (!ns.length) return '<div class="card next"><h2>Next steps</h2><p class="muted">Nothing urgent. Keep evidence and reviews current.</p></div>';
    return '<div class="card next"><h2>Next steps</h2><ul class="nextlist">' + ns.slice(0, 6).map(function (x) {
      return '<li><button class="linkish" data-next="' + esc(x.k) + '"><b>' + esc(x.n) + '</b> ' + esc(x.t) + '</button></li>';
    }).join("") + '</ul>' + (ns.length > 6 ? '<p class="small muted">' + (ns.length - 6) + ' more once these are done.</p>' : "") + '</div>';
  }

  /* ---------- Milestones (1.26): your own plan per framework; the tool sets no regulatory deadline ---------- */
  /* A function, not a variable: normalize() needs it before this part of the file has run. */
  function milesOf(fw) {
    return fw === "iso27001" || fw === "iso42001" ? [["gap", "Gap assessment complete"], ["fix", "Remediation complete"], ["ia", "Internal audit"], ["mr", "Management review"], ["s1", "Stage 1 audit"], ["s2", "Stage 2 audit"]]
      : [["gap", "Gap assessment complete"], ["fix", "Remediation complete"], ["rev", "Independent review or internal audit"], ["mb", "Management sign-off"], ["tgt", "Own target date"]];
  }
  function milesSet(fw) { return (S.miles || {})[fw] || {}; }
  function milesAny(fw) { var m = milesSet(fw); return Object.keys(m).some(function (k) { return m[k].d; }); }
  function milesNext(fw) {
    var m = milesSet(fw), L = milesOf(fw).filter(function (x) { return m[x[0]] && m[x[0]].d && !m[x[0]].done; });
    L.sort(function (a, b) { return m[a[0]].d < m[b[0]].d ? -1 : 1; });
    return L.length ? { k: L[0][0], t: L[0][1], d: m[L[0][0]].d } : null;
  }
  function daysTo(d) { return Math.round((new Date(d + "T00:00:00Z") - new Date(today() + "T00:00:00Z")) / 86400000); }
  function inWords(d) { var n = daysTo(d); return n === 0 ? "today" : n > 0 ? "in " + n + " day" + (n === 1 ? "" : "s") : -n + " day" + (n === -1 ? "" : "s") + " late"; }
  function milesStrip(fw) {
    var m = milesSet(fw), nx = milesNext(fw);
    return '<ol class="mstrip">' + milesOf(fw).map(function (x) {
      var o = m[x[0]] || {}, cls = o.done ? "done" : o.d && o.d < today() ? "late" : nx && nx.k === x[0] ? "next" : o.d ? "plan" : "none";
      return '<li class="ms-' + cls + '"><span class="dot" aria-hidden="true"></span><span class="mt">' + esc(x[1]) + '</span><span class="md">' + (o.done ? "Done" + (o.d ? ", " + esc(o.d) : "") : o.d ? esc(o.d) : "Not planned") + '</span></li>';
    }).join("") + '</ol>';
  }
  function milesLine(fw) {
    var nx = milesNext(fw);
    if (!milesAny(fw)) return '<p class="small milesline">No milestones planned. <button class="linkish" data-miles="' + esc(fw) + '">Plan milestones</button></p>';
    return '<p class="small milesline">' + (nx ? 'Next milestone: <strong>' + esc(nx.t) + '</strong>, ' + esc(nx.d) + ' <span class="pill ' + (daysTo(nx.d) < 0 ? "s-none" : daysTo(nx.d) <= 30 ? "s-prog" : "s-na") + '">' + inWords(nx.d) + '</span>' : "All planned milestones are done.") +
      ' <button class="linkish" data-miles="' + esc(fw) + '">Edit milestones</button></p>';
  }
  function milesCard(cat) {
    var fws = catFws(cat, true);
    return '<div class="card milescard"><h2>Milestones</h2><p class="small">Your own plan for each standard and framework. Dates are what you set: the tool adds no regulatory deadline. Open milestones also appear under <a href="#" data-goto="due">Due</a>.</p>' +
      fws.filter(function (f) { return milesAny(f.id); }).map(function (f) { return '<div class="msfw"><h3 class="small">' + esc(f.short) + '</h3>' + milesStrip(f.id) + milesLine(f.id) + '</div>'; }).join("") +
      (fws.some(function (f) { return !milesAny(f.id); }) ? '<p class="small msplan">' + (fws.some(function (f) { return milesAny(f.id); }) ? "Plan another: " : "Plan milestones for: ") +
        fws.filter(function (f) { return !milesAny(f.id); }).map(function (f) { return '<button class="chip fw-' + f.id + '" data-miles="' + f.id + '">' + esc(f.short) + '</button>'; }).join(" ") + '</p>' : "") + '</div>';
  }
  function openMiles(fw) {
    if (!FW[fw]) return;
    var m = milesSet(fw);
    var h = '<p class="small">Set the dates you plan for ' + esc(FW[fw].short) + '. Leave a date empty to skip a step. Tick a step when it is done. ' +
      (fw === "iso27001" || fw === "iso42001" ? "Certification bodies usually expect at least one internal audit and one management review before Stage 2; ask yours." : "Regulatory deadlines come from the law and your supervisor; enter them yourself as your own target date.") + '</p>' +
      '<div class="tablewrap"><table class="mstbl"><thead><tr><th>Step</th><th>Date</th><th>Done</th></tr></thead><tbody>' + milesOf(fw).map(function (x) {
        var o = m[x[0]] || {};
        return '<tr><td>' + esc(x[1]) + '</td><td><input type="date" data-md="' + x[0] + '" value="' + esc(o.d || "") + '" aria-label="Date: ' + esc(x[1]) + '"></td><td><input type="checkbox" data-mdone="' + x[0] + '"' + (o.done ? " checked" : "") + ' aria-label="Done: ' + esc(x[1]) + '"></td></tr>';
      }).join("") + '</tbody></table></div><div class="toolbar"><button class="btn" id="msSave">Save</button></div>';
    openPanel("Milestones: " + FW[fw].short, h, function (body) {
      $("#msSave", body).addEventListener("click", function () {
        var n = {};
        milesOf(fw).forEach(function (x) {
          var d = $('[data-md="' + x[0] + '"]', body).value, dn = $('[data-mdone="' + x[0] + '"]', body).checked, o = {};
          if (/^\d{4}-\d{2}-\d{2}$/.test(d)) o.d = d; if (dn) o.done = true;
          if (Object.keys(o).length) n[x[0]] = o;
        });
        S.miles = S.miles || {}; if (Object.keys(n).length) S.miles[fw] = n; else delete S.miles[fw];
        save(); closePanel(); render(current); toast("Milestones saved");
      });
    });
  }

  /* ---------- Biggest wins (1.25): open anchor items ranked by the open requirements that depend on them (indicative) ---------- */
  /* ---------- Needs attention (1.26): counts that open the matching filtered list ---------- */
  function attnCounts(cat) {
    var all = dueItems(30), late = all.filter(function (x) { return x.date < today(); }).length, c = { late: late, soon: all.length - late, noowner: 0, noev: 0, unset: 0 };
    if (cat === "ai") D.requirements.iso42001.forEach(function (it) {
      var cv = reqCoverage(it.id), o = S.reqs[it.id] || {};
      if (cv.v !== "na" && !o.owner) c.noowner++;
      if (cv.v === "covered" && !evShared(it.id).length) c.noev++;
      if (!cv.manual) c.unset++;
    });
    else D.iso27001.forEach(function (x) {
      var st = ctlStatus(x.id), r = S.controls[x.id] || {};
      if (st !== "na" && !r.owner) c.noowner++;
      if (st === "impl" && !hasEv(x.id)) c.noev++;
      if (st === "none") c.unset++;
    });
    return c;
  }
  function attnCard(cat) {
    var c = attnCounts(cat), ai = cat === "ai", what = ai ? "ISO 42001 items" : "ISO 27001 controls";
    var T = [["late", "Overdue", "reviews, actions, target dates and milestones"], ["soon", "Due in 30 days", "across all frameworks"],
      ["unset", "Not assessed", what + " with no status yet"], ["noowner", "No owner", "applicable " + what], ["noev", "No evidence", (ai ? "implemented ISO 42001 items" : "implemented ISO 27001 controls") + " with no evidence recorded"]];
    var open = T.filter(function (x) { return c[x[0]]; }).length;
    return '<div class="card attn"><h2>Needs attention</h2>' + (open ? '<div class="attngrid">' + T.map(function (x) {
      return '<button class="attnbtn' + (c[x[0]] ? (x[0] === "late" ? " bad" : "") : " zero") + '" data-attn="' + x[0] + '"' + (c[x[0]] ? "" : " disabled") + '><span class="num">' + c[x[0]] + '</span><span class="lbl"><strong>' + x[1] + '</strong> ' + esc(x[2]) + '</span></button>';
    }).join("") + '</div>' : '<p class="small muted">Nothing needs attention: no item is overdue or due soon, and every ' + (ai ? "ISO 42001 item" : "ISO 27001 control") + ' has a status, an owner and evidence.</p>') + '</div>';
  }
  function goAttn(k, cat) {
    if (k === "late" || k === "soon") { dueView.days = 30; go("due"); return; }
    if (cat === "ai") { acf.q = ""; acf.group = ""; acf.status = ""; acf.fws = []; acf.x = k; }
    else { cf.q = ""; cf.group = ""; cf.fws = []; cf.status = k === "unset" ? "none" : ""; cf.x = k === "unset" ? "" : k; }
    OWN = ""; go("controls");
  }
  function winsList(cat) {
    if (!catOn(cat)) return [];
    var ai = cat === "ai", W = {};
    var st = ai ? function (x) { var v = reqCoverage(x).v; return v === "covered" ? "impl" : v === "partial" ? "prog" : v === "na" ? "na" : "none"; } : ctlStatus;
    Object.keys(REQ).forEach(function (rid) {
      var R = REQ[rid];
      if (R.fw === "iso42001" || !!AIFW[R.fw] !== ai || !vis(R.fw)) return;
      var cov = reqCoverage(rid); if (cov.manual || (cov.v !== "gap" && cov.v !== "partial")) return;
      var sup = supRaw(rid).filter(function (x) { return st(x) !== "na"; }); if (!sup.length) return;
      var open = sup.filter(function (x) { return st(x) !== "impl"; });
      open.forEach(function (a) {
        var w = W[a] = W[a] || { id: a, close: 0, adv: 0, fws: [] };
        w.adv++; if (w.fws.indexOf(R.fw) < 0) w.fws.push(R.fw);
        if (open.length === 1 && !R.item.beyond) w.close++;
      });
    });
    return Object.keys(W).map(function (k) { return W[k]; }).sort(function (a, b) { return (b.adv + b.close) - (a.adv + a.close) || b.close - a.close || b.fws.length - a.fws.length || (a.id < b.id ? -1 : 1); });
  }
  function winLine(w) {
    return '<li>' + supChip(w.id) + ' ' + esc(supName(w.id)) +
      '<div class="small muted">Helps ' + w.adv + ' open requirement' + (w.adv === 1 ? "" : "s") + (w.close ? ", completes " + (w.close === w.adv ? (w.adv === 1 ? "it" : "all of them") : w.close + " of them") : "") + "</div>" +
      '<div class="chips">' + D.frameworks.filter(function (f) { return w.fws.indexOf(f.id) >= 0; }).map(function (f) { return '<span class="chip fw-' + f.id + '">' + esc(f.short) + '</span>'; }).join("") + '</div></li>';
  }
  function winsIntro(cat) {
    var hub = cat === "ai" ? "ISO 42001 items" : "ISO 27001 controls";
    return 'Open ' + hub + ' ranked by the open framework requirements that depend on them. "Completes" counts requirements where this is the last linked item still open, and weighs double. Requirements you assessed yourself are left out. Indicative: it follows the links in this tool, not your risk priorities.';
  }
  function winsCard(cat) {
    if (!catFws(cat, false).length) return "";
    var L = winsList(cat);
    return '<div class="card wins"><h2>Biggest wins</h2><p class="small">' + winsIntro(cat) + '</p>' +
      (L.length ? '<ul class="maplist">' + L.slice(0, 6).map(winLine).join("") + '</ul>' + (L.length > 6 ? '<button class="btn ghost small" id="winsAll">Show all ' + L.length + '</button>' : "")
        : '<p class="small muted">No open requirement depends on an open ' + (cat === "ai" ? "ISO 42001 item" : "ISO 27001 control") + '.</p>') + '</div>';
  }
  function openWins(cat) {
    var L = winsList(cat);
    openPanel("Biggest wins", '<p class="small">' + winsIntro(cat) + '</p><ul class="maplist">' + L.map(winLine).join("") + '</ul>');
  }

  /* ---------- Snapshots (progress over time) ---------- */
  function scoreNow(fw) { return fwScore(fwSummary(fw)); }
  function takeSnapshot(lbl, auto) {
    S.snapshots = S.snapshots || [];
    var sc = {}; onList().forEach(function (f) { sc[f.id] = scoreNow(f.id); });
    S.snapshots.push({ date: today(), label: String(lbl || "").slice(0, 80), auto: !!auto, scores: sc });
    if (S.snapshots.length > 60) S.snapshots = S.snapshots.slice(-60);
    save();
  }
  function autoSnapshot() {
    if (!hasData()) return;
    var sn = S.snapshots || [], last = sn[sn.length - 1];
    if (!last || last.date.slice(0, 7) !== today().slice(0, 7)) takeSnapshot("Monthly", true);
  }
  function prevSnapshot() {
    var sn = (S.snapshots || []).filter(function (x) { return x.date < today(); });
    return sn.length ? sn[sn.length - 1] : null;
  }
  function delta(a, b) { if (a == null || b == null) return ""; var d = b - a; return d === 0 ? '<span class="small muted">±0</span>' : '<span class="small ' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "+" : "") + d + '</span>'; }
  function progressCard() {
    var sn = S.snapshots || [], first = sn[0], prev = prevSnapshot();
    var h = '<div class="card"><h2>Progress</h2>';
    if (!first) h += '<p class="small muted">A snapshot of the scores is saved automatically once a month. Save one now to mark a starting point, for example before a workshop.</p>';
    else {
      h += '<div class="tablewrap"><table><thead><tr><th>Framework</th><th>' + esc(first.date) + '</th>' + (prev && prev !== first ? '<th>' + esc(prev.date) + '</th>' : "") + '<th>Now</th></tr></thead><tbody>' +
        catFws(curCat(), true).map(function (f) {
          var a = first.scores[f.id], b = prev && prev !== first ? prev.scores[f.id] : null, n = scoreNow(f.id);
          return '<tr><td>' + esc(f.short) + (f.id === "gdpr" && curCat() === "ai" ? ' <span class="small muted">(all articles)</span>' : "") + '</td><td>' + (a == null ? "-" : a + "%") + '</td>' + (prev && prev !== first ? '<td>' + (b == null ? "-" : b + "%") + '</td>' : "") + '<td><strong>' + n + '%</strong> ' + delta(prev ? prev.scores[f.id] : a, n) + '</td></tr>';
        }).join("") + '</tbody></table></div><p class="small muted">' + sn.length + ' snapshot' + (sn.length === 1 ? "" : "s") + '. Change shown against the last one' + (prev ? " (" + esc(prev.date) + ")" : "") + ', as in the reports.</p>';
    }
    h += '<div class="toolbar"><input type="text" id="snLbl" placeholder="Label, e.g. After workshop" aria-label="Snapshot label"><button class="btn ghost small" id="snGo">Save snapshot</button></div></div>';
    return h;
  }

  /* ---------- Backups: reminder, full backup, auto-save to a file ---------- */
  function daysSince(iso) { return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)); }
  function backupDue() {
    if (AUTO.state === "on") return false;
    if (!hasData() && META.projects.length < 2) return false;
    if (META.backupSnooze && META.backupSnooze > today()) return false;
    return !META.lastBackup || daysSince(META.lastBackup) >= 14;
  }
  function markBackup() { META.lastBackup = new Date().toISOString(); try { localStorage.setItem(META_KEY, JSON.stringify(META)); } catch (e) { /* ignore */ } }
  function fullBackup() {
    var projects = {};
    META.projects.forEach(function (p) { projects[p.id] = p.id === META.active ? S : load(pKey(p.id), null); });
    return { app: "eu-grc-workbench", kind: "all-projects", dataVersion: D.version, exported: new Date().toISOString(), meta: { projects: META.projects, active: META.active }, projects: projects };
  }
  function downloadFull() {
    download("eu-grc-workbench-full-backup-" + stamp() + ".json", JSON.stringify(fullBackup(), null, 2), "application/json");
    markBackup(); renderBackupBanner(); toast("Full backup downloaded (" + META.projects.length + " project" + (META.projects.length === 1 ? "" : "s") + ")");
  }
  function idb(mode, fn) {
    return new Promise(function (res, rej) {
      var r = indexedDB.open("eugrc", 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("kv"); };
      r.onerror = function () { rej(r.error); };
      r.onsuccess = function () {
        try {
          var tx = r.result.transaction("kv", mode), st = tx.objectStore("kv"), q = fn(st);
          tx.oncomplete = function () { res(q && q.result); r.result.close(); };
          tx.onerror = function () { rej(tx.error); };
        } catch (e) { r.result.close(); rej(e); }
      };
    });
  }
  function autoSupported() { return typeof window.showSaveFilePicker === "function"; }
  function autoInit() {
    if (!autoSupported() || !window.indexedDB) return;
    idb("readonly", function (st) { return st.get("autosave"); }).then(function (h) {
      if (!h || !h.queryPermission) return;
      AUTO.handle = h; AUTO.name = h.name || "";
      return h.queryPermission({ mode: "readwrite" }).then(function (p) { AUTO.state = p === "granted" ? "on" : "paused"; renderBackupBanner(); if (AUTO.state === "on") autoWrite(true); });
    }).catch(function () { /* no stored handle */ });
  }
  function autoEnable() {
    if (!autoSupported()) { toast("Auto-save to a file works in Chrome and Edge"); return; }
    window.showSaveFilePicker({ suggestedName: "eu-grc-workbench-autosave.json", types: [{ description: "Workbench backup", accept: { "application/json": [".json"] } }] }).then(function (h) {
      AUTO.handle = h; AUTO.name = h.name || ""; AUTO.state = "on";
      if (window.indexedDB) idb("readwrite", function (st) { return st.put(h, "autosave"); }).catch(function () { /* handle not storable */ });
      autoWrite(true); toast("Auto-save is on");
    }).catch(function (e) { if (!e || e.name !== "AbortError") toast("Auto-save could not start"); });
  }
  function autoResume() {
    if (!AUTO.handle) return;
    AUTO.handle.requestPermission({ mode: "readwrite" }).then(function (p) { if (p === "granted") { AUTO.state = "on"; autoWrite(true); toast("Auto-save resumed"); } });
  }
  function autoStop() {
    AUTO = { handle: null, state: "off", last: "", name: "", t: null };
    if (window.indexedDB) idb("readwrite", function (st) { return st.delete("autosave"); }).catch(function () { /* ignore */ });
    renderBackupBanner(); if (current === "reports" || current === "data") renderReports(); toast("Auto-save is off");
  }
  function autoWrite(now) {
    if (AUTO.state !== "on" || !AUTO.handle) return;
    clearTimeout(AUTO.t);
    AUTO.t = setTimeout(function () {
      var text = JSON.stringify(fullBackup());
      AUTO.handle.createWritable().then(function (w) { return w.write(text).then(function () { return w.close(); }); }).then(function () {
        AUTO.last = new Date().toTimeString().slice(0, 5); markBackup(); renderBackupBanner();
        var s = $("#autoStatus"); if (s) s.textContent = autoStatusText();
      }).catch(function () { AUTO.state = "paused"; renderBackupBanner(); });
    }, now ? 0 : 2500);
  }
  function autoStatusText() {
    if (!autoSupported()) return "Auto-save to a file works in Chrome and Edge on a computer.";
    if (AUTO.state === "on") return "Auto-save is on" + (AUTO.name ? " to " + AUTO.name : "") + (AUTO.last ? ", last saved " + AUTO.last : "") + ". Every change is written to that file.";
    if (AUTO.state === "paused") return "Auto-save is paused" + (AUTO.name ? " (" + AUTO.name + ")" : "") + ". The browser needs your permission again.";
    return "Auto-save is off.";
  }
  function renderBackupBanner() {
    var b = $("#bkBanner"); if (!b) return;
    var h = "";
    if (AUTO.state === "paused") h = '<span>Auto-save to your file is paused. The browser asks for permission again after a restart.</span><button class="btn small" id="bkResume">Resume auto-save</button>';
    else if (backupDue()) h = '<span><strong>Your data is stored only in this browser.</strong> ' + (META.lastBackup ? "Last backup " + daysSince(META.lastBackup) + " days ago." : "No backup yet.") + '</span>' +
      '<button class="btn small" id="bkNow">Download backup</button>' + (autoSupported() ? '<button class="btn ghost small" id="bkAuto">Turn on auto-save</button>' : "") + '<button class="btn ghost small" id="bkLater">Remind me in a week</button>';
    b.innerHTML = h; b.hidden = !h;
    if (!h) return;
    var x;
    if ((x = $("#bkResume", b))) x.addEventListener("click", autoResume);
    if ((x = $("#bkNow", b))) x.addEventListener("click", downloadFull);
    if ((x = $("#bkAuto", b))) x.addEventListener("click", autoEnable);
    if ((x = $("#bkLater", b))) x.addEventListener("click", function () { var d = new Date(); d.setDate(d.getDate() + 7); META.backupSnooze = d.toISOString().slice(0, 10); saveMeta(); renderBackupBanner(); });
  }

  /* ---------- Office files: minimal ZIP, DOCX and XLSX writers (no libraries) ---------- */
  var CRCT = (function () { var t = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u) { var c = 0xFFFFFFFF; for (var i = 0; i < u.length; i++) c = CRCT[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zipBlob(files, type) {
    var enc = new TextEncoder(), parts = [], cen = [], off = 0;
    files.forEach(function (f) {
      var nm = enc.encode(f.name), d = enc.encode(f.data), crc = crc32(d);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true);
      h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nm, d);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true);
      c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cen.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + d.length;
    });
    var cs = 0; cen.forEach(function (x) { cs += x.length; });
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(cen, [new Uint8Array(e.buffer)]), { type: type });
  }
  function downloadBlob(name, blob) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }
  function xe(s) { return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  var XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  /* DOCX */
  var WNS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  function wRun(t, o) {
    o = o || {};
    var pr = (o.b ? "<w:b/>" : "") + (o.i ? "<w:i/>" : "") + (o.color ? '<w:color w:val="' + o.color + '"/>' : "") + (o.sz ? '<w:sz w:val="' + o.sz + '"/>' : "");
    return "<w:r>" + (pr ? "<w:rPr>" + pr + "</w:rPr>" : "") + '<w:t xml:space="preserve">' + xe(t) + "</w:t></w:r>";
  }
  function wP(runs, style, o) {
    o = o || {};
    if (typeof runs === "string") runs = [[runs]];
    var ppr = (style ? '<w:pStyle w:val="' + style + '"/>' : "") + (o.keep ? "<w:keepNext/>" : "") + (o.after != null ? '<w:spacing w:after="' + o.after + '"/>' : "");
    return "<w:p>" + (ppr ? "<w:pPr>" + ppr + "</w:pPr>" : "") + runs.map(function (r) { return wRun(r[0], r[1]); }).join("") + "</w:p>";
  }
  function wTable(head, rows, widths) {
    var b = '<w:tblBorders>' + ["top", "left", "bottom", "right", "insideH", "insideV"].map(function (k) { return '<w:' + k + ' w:val="single" w:sz="4" w:space="0" w:color="C9C2B2"/>'; }).join("") + '</w:tblBorders>';
    var cell = function (t, w, hd) {
      return '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' + (hd ? '<w:shd w:val="clear" w:color="auto" w:fill="F2EDE0"/>' : "") + '</w:tcPr>' +
        String(t == null ? "" : t).split("\n").map(function (line) { return wP([[line, { b: hd, sz: 17 }]], null, { after: 0 }); }).join("") + "</w:tc>";
    };
    return '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblLayout w:type="fixed"/>' + b + '<w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
      '<w:tblGrid>' + widths.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join("") + '</w:tblGrid>' +
      '<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' + head.map(function (t, i) { return cell(t, widths[i], true); }).join("") + '</w:tr>' +
      rows.map(function (r) { return '<w:tr><w:trPr><w:cantSplit/></w:trPr>' + r.map(function (t, i) { return cell(t, widths[i], false); }).join("") + '</w:tr>'; }).join("") + '</w:tbl>' + wP("", null, { after: 80 });
  }
  function docxBlob(body) {
    var styles = XMLH + '<w:styles ' + WNS + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:color w:val="0F2440"/><w:sz w:val="40"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="0F2440"/><w:sz w:val="26"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Subtle"><w:name w:val="Subtle"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="5D6470"/><w:sz w:val="18"/></w:rPr></w:style>' +
      '</w:styles>';
    var doc = XMLH + '<w:document ' + WNS + '><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="900" w:bottom="1000" w:left="900" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>';
    return zipBlob([
      { name: "[Content_Types].xml", data: XMLH + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>' },
      { name: "_rels/.rels", data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: "word/_rels/document.xml.rels", data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: "word/document.xml", data: doc },
      { name: "word/styles.xml", data: styles }
    ], "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  }
  function exportAssessmentDocx(fw) {
    var A = assessData(fw), f = FW[fw], sum = A.sum, anyAuto = false;
    var tx = function (x) { if (!x.t) return "-"; if (x.auto) anyAuto = true; return x.t + (x.auto ? " [auto]" : ""); };
    var ref = function (it) { return fw === "iso27001" ? label(it) : (it.ref || it.id); };
    var prev = prevSnapshot(), b = [], sg = signOf(fw), sn = 0, H1 = function (t) { b.push(wP((++sn) + ". " + t, "Heading1")); };
    b.push(wP([["Gap assessment · " + today() + (sg.prep ? " · Prepared by " + sg.prep : "") + (sg.rev ? " · Reviewed by " + sg.rev + (sg.revDate ? " on " + sg.revDate : "") : "") + " · Status: " + sg.status, { color: "5D6470", sz: 18 }]]));
    b.push(wP(S.org || projName() || "Organisation", "Title"));
    b.push(wP([[f.name, { b: 1 }]]));
    if (S.scope) b.push(wP("Scope: " + S.scope));
    H1("Executive summary");
    b.push(wP([["Overall score " + fwScore(sum) + "%", { b: 1 }], [" · " + sum.covered + " " + covWord(fw, "covered").toLowerCase() + " · " + sum.partial + " " + covWord(fw, "partial").toLowerCase() + " · " + sum.gap + " " + covWord(fw, "gap").toLowerCase() + unTxt(fw) + " · " + sum.na + " not applicable · " + A.acts.length + " open actions"]]));
    b.push(wP(A.summary));
    if (prev && prev.scores[fw] != null) b.push(wP("Progress: " + prev.scores[fw] + "% on " + prev.date + ", " + fwScore(sum) + "% now."));
    H1("Coverage by area");
    b.push(wTable(["Area", covWord(fw, "covered"), covWord(fw, "partial"), covWord(fw, "gap"), "N/A", "Score"], A.groups.map(function (g) { return [g.name, g.covered, g.partial, g.gap, g.na, fwScore(g) + "%"]; }), [4306, 1120, 1120, 1120, 1120, 1120]));
    var mr = matRows(fw, A.groups);
    if (mr.length) { H1("Maturity by area (indicative)"); b.push(wTable(["Area", "Coverage", "Current", "Target", "Gap"], mr, [3906, 1200, 1900, 1900, 1120])); }
    H1("Key findings");
    if (!A.key.length) b.push(wP("No open gaps."));
    A.key.forEach(function (r, i) {
      var g = gapText(fw, r.it), rc = recText(fw, r.it);
      b.push(wP([[(i + 1) + ". " + ref(r.it) + " " + r.it.name, { b: 1 }], ["  (" + covWord(fw, r.cov.v) + ")", { color: "5D6470" }]], null, { keep: true, after: 20 }));
      if (g.t) b.push(wP([["Gap: ", { b: 1 }], [tx(g)]], null, { after: 20 }));
      sfOf(r.it.id).forEach(function (f) { var sc = SFD.sources[f.src]; b.push(wP([["Supervisory focus (indicative): ", { b: 1 }], [f.finding + " (" + sc.auth + ", " + sfDate(sc.date) + ", " + sc.url + ")"]], null, { after: 20 })); });
      if (rc.t) b.push(wP([["Recommendation: ", { b: 1 }], [tx(rc)]]));
    });
    H1("Detailed assessment");
    var det = A.rows.filter(function (r) { return S.settings.assessAll || (r.cov.v !== "covered" && r.cov.v !== "na"); });
    b.push(wTable(["Ref.", "Requirement", "Status", "Gap / finding", "Recommendation", "Owner / target"], det.map(function (r) {
      var ev = evShared(r.it.id).map(function (e) { return e.title; }).join("; ");
      return [ref(r.it), r.it.name, covWord(fw, r.cov.v) + (r.cov.manual ? "\n(assessed)" : ""), tx(gapText(fw, r.it)) + (ev ? "\nEvidence: " + ev : ""), tx(recText(fw, r.it)), (r.o.owner || "") + (r.o.due ? "\n" + r.o.due : "")];
    }), [800, 1700, 1000, 2800, 2500, 1306]));
    if (!S.settings.assessAll) b.push(wP([["Only items with gaps are listed; " + (sum.covered + sum.na) + " covered or not applicable items are left out.", { color: "5D6470", sz: 18 }]]));
    H1("Remediation plan");
    if (A.acts.length) b.push(wTable(["Action", "For", "Owner", "Due", "Status"], A.acts.map(function (a) { return [a.title, itemName(a.link), a.owner || "", (a.due || "") + (actionLate(a) ? " (overdue)" : ""), a.status]; }), [3306, 2800, 1500, 1300, 1200]));
    else b.push(wP("No open actions yet."));
    var rks = risksFor(fw).filter(function (r) { return r.status !== "Closed"; }).sort(function (x, y) { return riskScore(y) - riskScore(x); });
    if (rks.length) { H1("Open risks: inherent and residual"); b.push(wTable(["Risk", "Inherent", "Residual", "Treatment", "Owner"], rks.map(function (r) { var rs = riskRes(r); return [r.title + (r.src ? " (suggested)" : ""), riskScore(r) + " " + riskLevel(riskScore(r)), rs == null ? "not set" : rs + " " + riskLevel(rs), r.treatment || "", r.owner || ""]; }), [4106, 1300, 1300, 1400, 1920])); }
    var ge = gapEvents(fw);
    if (ge.length) { H1("Gap timeline"); b.push(wP(ge.filter(function (e) { return e.k === "opened"; }).length + " gaps opened and " + ge.filter(function (e) { return e.k === "closed"; }).length + " closed since the history started; latest changes:")); b.push(wTable(["When", "Item", "Change"], ge.slice(0, 20).map(function (e) { return [e.d, ref(e.it) + " " + e.it.name, e.k + ": " + histText(e.f, fw === "iso27001") + " to " + histText(e.t, fw === "iso27001")]; }), [2000, 4826, 3200])); }
    var RR = roundsOf(fw);
    if (RR.length) { var lr = RR[RR.length - 1], cmp = roundCompare(fw, lr); H1("Comparison with the previous round"); b.push(wP("Round " + lr.date + (lr.label ? " (" + lr.label + ")" : "") + ": " + lr.score + "%. Now: " + fwScore(sum) + "%. " + cmp.better.length + " improved, " + cmp.worse.length + " worse, " + cmp.other.length + " moved to or from not applicable.")); }
    H1("Method and limitations");
    A.method(anyAuto).forEach(function (t) { b.push(wP("• " + t)); });
    if (mr.length) b.push(wP("• Maturity levels are set by the assessor on an indicative scale of our own (0 to 5); they are judgement, not a measurement."));
    H1("Sign-off");
    b.push(wTable(["", "Name", "Date"], signRows(fw), [2400, 4626, 3000]));
    signWarn(fw).forEach(function (t) { b.push(wP([[t, { color: "9B2C22" }]])); });
    downloadBlob("gap-assessment-" + fw + "-" + stamp() + ".docx", docxBlob(b.join("")));
    toast("Word file downloaded");
  }

  /* XLSX */
  function colL(n) { var s = ""; n++; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function sheetXml(rows, widths) {
    var maxC = 0; rows.forEach(function (r) { if (r.length > maxC) maxC = r.length; });
    var sd = rows.map(function (r, i) {
      return '<row r="' + (i + 1) + '">' + r.map(function (v, j) {
        var ref = colL(j) + (i + 1), s = i === 0 ? 1 : 2;
        if (typeof v === "number" && isFinite(v)) return '<c r="' + ref + '" s="' + s + '"><v>' + v + '</v></c>';
        if (v == null || v === "") return "";
        return '<c r="' + ref + '" s="' + s + '" t="inlineStr"><is><t xml:space="preserve">' + xe(String(v).slice(0, 32000)) + '</t></is></c>';
      }).join("") + '</row>';
    }).join("");
    return XMLH + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' + (widths || []).map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join("") + '</cols>' +
      '<sheetData>' + sd + '</sheetData>' + (rows.length > 1 && maxC ? '<autoFilter ref="A1:' + colL(maxC - 1) + rows.length + '"/>' : "") + '</worksheet>';
  }
  function xlsxBlob(sheets) {
    var files = [
      { name: "[Content_Types].xml", data: XMLH + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("") + '</Types>' },
      { name: "_rels/.rels", data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: "xl/workbook.xml", data: XMLH + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        sheets.map(function (s, i) { return '<sheet name="' + xe(s.name.replace(/[\\\/\?\*\[\]:]/g, " ").slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") + '</sheets>' +
        '<definedNames>' + sheets.map(function (s, i) { var mc = 0; s.rows.forEach(function (r) { if (r.length > mc) mc = r.length; }); return s.rows.length > 1 && mc ? '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">\'' + xe(s.name.replace(/[\\\/\?\*\[\]:]/g, " ").slice(0, 31)).replace(/'/g, "''") + '\'!$A$1:$' + colL(mc - 1) + '$' + s.rows.length + '</definedName>' : ""; }).join("") + '</definedNames></workbook>' },
      { name: "xl/_rels/workbook.xml.rels", data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("") +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: "xl/styles.xml", data: XMLH + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2EDE0"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' }
    ];
    sheets.forEach(function (s, i) { files.push({ name: "xl/worksheets/sheet" + (i + 1) + ".xml", data: sheetXml(s.rows, s.widths) }); });
    return zipBlob(files, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }
  function rowsOf(fn, arg) { CAPTURE = true; try { fn(arg); } finally { CAPTURE = false; } return csv.rows || []; }
  function exportWorkbook() {
    var sum = [["Framework", "Covered", "Partial", "Gap", "Of which not assessed", "Not applicable", "Total", "Score %"]], prev = prevSnapshot();
    if (prev) sum[0].push("Score % on " + prev.date);
    sum[0].splice(1, 0, "Category");
    byCat().forEach(function (g) { g.fws.forEach(function (f) { var s = fwSummary(f.id), r = [f.name, g.cat.short, s.covered, s.partial, s.gap, unOf(f.id, "sec"), s.na, s.total, fwScore(s)]; if (prev) r.push(prev.scores[f.id] == null ? "" : prev.scores[f.id]); sum.push(r); }); });
    onList().forEach(function (f) { var sc = profScope(f.id); if (sc.length) { sum.push([""]); sum.push([FW[f.id].short + ": scope and profile"]); sc.forEach(function (t) { sum.push([t]); }); } });
    var sheets = [{ name: "Summary", rows: sum, widths: [52, 16, 10, 10, 10, 12, 14, 8, 9, 16] }];
    if (vis("iso27001")) sheets.push({ name: "SoA ISO 27001", rows: rowsOf(exportSoA), widths: [9, 40, 11, 40, 16, 18, 40, 13] });
    if (vis("iso42001")) sheets.push({ name: "SoA ISO 42001", rows: rowsOf(exportSoA42), widths: [9, 40, 11, 40, 16, 18, 40, 13] });
    var gaps = []; onList().forEach(function (f) { var r = rowsOf(exportAssessment, f.id); if (!gaps.length) gaps.push(r[0].slice()); gaps = gaps.concat(r.slice(1)); });
    if (gaps.length && vis("iso42001")) { gaps[0][12] = "Supporting anchor items (ISO 27001 for security frameworks, ISO 42001 for AI frameworks; none for ISO 42001 itself)"; gaps[0][13] = "Beyond the anchor standard"; }
    sheets.push({ name: "Gap assessment", rows: gaps, widths: [11, 12, 36, 24, 13, 9, 50, 45, 12, 16, 12, 30, 34, 30] });
    sheets.push({ name: "Actions", rows: rowsOf(exportActions), widths: [44, 40, 18, 12, 12, 12, 12, 30] });
    sheets.push({ name: "Risks", rows: rowsOf(exportRisks), widths: [36, 30, 24, 24, 10, 10, 9, 10, 10, 10, 9, 10, 9, 10, 12, 24, 18, 12, 10, 22, 12, 12, 30, 24] });
    var so = [["Framework", "Prepared by", "Prepared on", "Reviewed by", "Reviewed on", "Status", "Checks"]], mt = [["Framework", "Area", "Coverage", "Current maturity", "Target maturity", "Gap"]];
    onList().forEach(function (f) { var sgx = signOf(f.id); so.push([f.short, sgx.prep, sgx.prepDate, sgx.rev, sgx.revDate, sgx.status, signWarn(f.id).join(" ")]); matRows(f.id, assessData(f.id).groups).forEach(function (r) { mt.push([f.short].concat(r)); }); });
    sheets.push({ name: "Sign-off", rows: so, widths: [16, 24, 12, 24, 12, 10, 60] });
    if (mt.length > 1) sheets.push({ name: "Maturity", rows: mt.concat([[""], ["Indicative scale 0 to 5, set by the assessor: " + MAT.map(function (m) { return m[1]; }).join("; ")]]), widths: [16, 34, 10, 18, 18, 6] });
    sheets.push({ name: "Evidence", rows: rowsOf(exportEvidence), widths: [40, 12, 10, 34, 18, 13, 16, 13, 16, 40, 40] });
    var eiFws = D.frameworks.filter(function (f) { return f.id !== "iso27001" && vis(f.id); }).map(function (f) { return f.id; });
    if (eiFws.length) sheets.push({ name: "Evidence index", rows: evIndexRows(eiFws), widths: [10, 12, 40, 12, 40, 36, 30, 18, 13, 13, 14] });
    if (S.assets.length) sheets.push({ name: "Assets", rows: [["Asset", "Type", "Owner", "Confidentiality", "Integrity", "Availability", "Supports a critical or important function", "Notes"]].concat(S.assets.map(function (a) { return [a.name, a.type, a.owner, a.c, a.i, a.a, a.critical ? "Yes" : "No", a.notes]; })), widths: [32, 16, 20, 10, 10, 10, 16, 40] });
    if (S.suppliers.length) sheets.push({ name: "Suppliers", rows: rowsOf(exportSuppliers), widths: [26, 30, 22, 12, 30, 18, 22, 22, 12, 12, 20, 12, 10, 12, 12, 18, 40, 12, 30] });
    if (S.incidents.length) sheets.push({ name: "Incidents", rows: rowsOf(exportIncidents), widths: [30, 16, 16, 16, 40, 16, 16, 10, 18, 30, 30, 30] });
    var savedSel = JSON.stringify(qsel), savedCat = S.cat, doneSets = {};
    try {
      catList().forEach(function (c) {
        S.cat = c.id;
        qSets(c.id).forEach(function (st) {
          if (doneSets[st.key]) return;      // GDPR is in both categories: one sheet only
          if (!st.Q.some(function (x) { return S.quest[x.id] && S.quest[x.id].a; })) return;
          qsel[c.id] = st.key; var QS = qSet();
          if (QS && QS.key === st.key) { doneSets[st.key] = true; sheets.push({ name: ("Q " + st.label).slice(0, 31), rows: qRows(QS), widths: [16, 16, 14, 60, 11, 30, 26, 16, 12, 30, 30, 30, 24, 12, 20] }); }
        });
      });
    } finally { S.cat = savedCat; qsel = JSON.parse(savedSel); }
    if (S.aiSystems.length) sheets.push({ name: "AI systems", rows: rowsOf(exportAiSystems), widths: [28, 34, 16, 24, 10, 18, 20, 30, 26, 34, 20, 12, 12, 12, 30, 40, 40] });
    sheets.push({ name: "Notice", rows: [["Notice"], [NOTICE.replace(/^Notice: /, "")], ["Organisation: " + (S.org || projName()) + ". Exported " + today() + " from EU GRC Workbench " + D.version + "."]], widths: [120] });
    downloadBlob("eu-grc-workbench-" + stamp() + ".xlsx", xlsxBlob(sheets));
    toast("Excel workbook downloaded");
  }

  /* ---------- ICT third-party and supplier register (1.27) ---------- */
  /* A working list for ISO 27001 A.5.19-A.5.22, DORA Art. 28-30, NIS2 Art. 21(2)(d) and GDPR Art. 28.
     It is not the reporting template of the DORA register of information. */
  var spf = { show: "" };
  function supNext(s) { return s.assessed ? addMonths(s.assessed, CADS.indexOf(Number(s.cad)) >= 0 ? Number(s.cad) : 12) : ""; }
  function supWarn(s) {
    var w = [];
    if (vis("dora") && s.ict && s.critical === "yes" && s.exit !== "yes") w.push("Supports a critical or important function but has no complete exit plan (DORA Art. 28)");
    if ((s.ict || s.processor) && !s.assessed) w.push("Not assessed yet");
    if (s.cEnd && s.cEnd < today()) w.push("Contract end date has passed");
    if (s.processor && !s.dpa) w.push("No processor contract (GDPR Art. 28) recorded");
    if (catOn("ai") && s.ai === "yes" && !supAiSys(s).length) w.push("Includes AI features, but no AI system from this supplier is in the AI systems register");
    if (catOn("ai") && s.ai === "unsure") w.push("Not known whether its product or service includes AI: check its release notes and terms");
    return w;
  }
  function supFor(s) {
    var out = [];
    var add = function (id) { if ((ISO[id] && catOn("sec")) || (REQ[id] && vis(REQ[id].fw))) if (out.indexOf(id) < 0) out.push(id); };
    if (s.ict || s.processor || s.other) ["A.5.19", "A.5.20", "A.5.22"].forEach(add);
    if (s.ict) { add("A.5.21"); add("DORA-28"); add("DORA-30"); add("NIS2-21.2.d"); }
    if (s.ict && s.critical === "yes") add("DORA-29");
    if (s.processor) add("GDPR-28");
    return out;
  }
  function supKinds(s) { return [s.ict ? "ICT service" : "", s.processor ? "Processor" : "", s.other ? "Other" : ""].filter(Boolean); }
  function renderSuppliers() {
    var el = $("#view-suppliers");
    var list = S.suppliers.filter(function (s) {
      if (spf.show === "crit") return s.critical === "yes";
      if (spf.show === "ict") return s.ict;
      if (spf.show === "proc") return s.processor;
      if (spf.show === "warn") return supWarn(s).length > 0;
      return true;
    });
    var h = '<div class="view-head"><div><h1>Suppliers and ICT third parties</h1><p>One list of suppliers, ICT service providers and processors: what they do for you, whether they support a critical or important function, contract, exit plan and assessments. It supports ISO 27001 A.5.19 to A.5.22, DORA Art. 28 to 30, NIS2 Art. 21(2)(d) and GDPR Art. 28. It is a working list, not the reporting template of the DORA register of information.</p></div>' +
      '<div class="toolbar"><button class="btn" id="supAdd">Add supplier</button><button class="btn ghost" id="supCsv"' + (S.suppliers.length ? "" : " disabled") + '>Export (CSV)</button></div></div>' +
      '<div class="fwtabs" role="group" aria-label="Show suppliers">' + [["", "All"], ["crit", "Critical or important function"], ["ict", "ICT services"], ["proc", "Processors"], ["warn", "Needs attention"]].map(function (x) {
        return '<button data-spf="' + x[0] + '" aria-pressed="' + (spf.show === x[0]) + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      '<div class="tablewrap"><table><thead><tr><th>Supplier</th><th class="hide-sm">Type</th><th>Critical function</th><th class="hide-sm">Your rating</th><th>Next assessment</th><th class="hide-sm">Contract end</th></tr></thead><tbody>';
    if (!list.length) h += '<tr><td colspan="6" class="empty">' + (S.suppliers.length ? "No supplier matches." : "No suppliers yet. Start with the ICT providers that support your critical or important functions, and the processors of personal data.") + '</td></tr>';
    list.forEach(function (s) {
      var w = supWarn(s);
      h += '<tr class="click" tabindex="0" data-sup="' + esc(s.id) + '"><td>' + esc(s.name) + (s.service ? '<div class="small muted">' + esc(s.service) + '</div>' : "") + (w.length ? '<div class="gapline">' + esc(w[0]) + (w.length > 1 ? " (+" + (w.length - 1) + ")" : "") + '</div>' : "") + '</td>' +
        '<td class="hide-sm small">' + esc(supKinds(s).join(", ")) + '</td>' +
        '<td>' + (s.critical === "yes" ? '<span class="pill lvl-high">Yes</span>' : s.critical === "no" ? "No" : '<span class="small muted">Not set</span>') + '</td>' +
        '<td class="hide-sm">' + (s.tier ? '<span class="pill lvl-' + esc(s.tier.toLowerCase()) + '">' + esc(s.tier) + '</span>' : "") + '</td>' +
        '<td>' + duePill(supNext(s)) + '</td><td class="hide-sm">' + duePill(s.cEnd || "") + '</td></tr>';
    });
    h += '</tbody></table></div>';
    el.innerHTML = h;
    $("#supAdd", el).addEventListener("click", function () { openSupplier(null); });
    $("#supCsv", el).addEventListener("click", exportSuppliers);
    $all("[data-spf]", el).forEach(function (b) { b.addEventListener("click", function () { spf.show = b.dataset.spf; renderSuppliers(); }); });
  }
  function openSupplier(id) {
    var s = id ? S.suppliers.filter(function (x) { return x.id === id; })[0] : { id: uid(), name: "", service: "", ict: true, processor: false, other: false, critical: "", functions: "", data: "", location: "", sub: "", cStart: "", cEnd: "", exit: "", dpa: false, tier: "", owner: "", assessed: "", cad: 12, ai: "", notes: "" };
    if (!s) return;
    var sel = function (idv, list, v) { return '<select id="' + idv + '">' + list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(v || "") === o[0] ? " selected" : "") + '>' + esc(o[1]) + '</option>'; }).join("") + '</select>'; };
    var w = supWarn(s), f = id ? supFor(s) : [];
    var h = (w.length ? '<div class="fwnote small">' + w.map(esc).join("<br>") + '</div>' : "") +
      '<div class="field"><label for="sN">Name</label><input type="text" id="sN" value="' + esc(s.name) + '"></div>' +
      '<div class="field"><label for="sS">Service provided</label><input type="text" id="sS" value="' + esc(s.service) + '" placeholder="e.g. Core banking hosting, payroll, email"></div>' +
      '<fieldset class="fwpick"><legend>Type</legend><label class="check"><input type="checkbox" id="sIct"' + (s.ict ? " checked" : "") + '> ICT service provider</label>' +
      '<label class="check"><input type="checkbox" id="sPr"' + (s.processor ? " checked" : "") + '> Processes personal data for us (processor)</label>' +
      '<label class="check"><input type="checkbox" id="sOt"' + (s.other ? " checked" : "") + '> Other supplier with access to information or premises</label></fieldset>' +
      '<div class="row2"><div class="field"><label for="sCr">Supports a critical or important function (DORA)</label>' + sel("sCr", [["", "Not set"], ["yes", "Yes"], ["no", "No"]], s.critical) + '</div>' +
      '<div class="field"><label for="sTi">Your risk rating</label>' + sel("sTi", [["", "Not rated"], ["Low", "Low"], ["Medium", "Medium"], ["High", "High"]], s.tier) + '</div></div>' +
      '<div class="field"><label for="sFu">Functions it supports</label><input type="text" id="sFu" value="' + esc(s.functions) + '" placeholder="e.g. Payments processing; customer onboarding"></div>' +
      '<div class="row2"><div class="field"><label for="sDa">Data it handles</label>' + sel("sDa", [["", "Not set"], ["none", "No personal data"], ["personal", "Personal data"], ["special", "Special categories of personal data"]], s.data) + '</div>' +
      '<div class="field"><label for="sLo">Where the data or service is located</label><input type="text" id="sLo" value="' + esc(s.location) + '" placeholder="e.g. EU (Frankfurt); US support access"></div></div>' +
      '<div class="field"><label for="sAi">Includes AI features</label>' + sel("sAi", [["", "Not checked"], ["no", "No"], ["yes", "Yes"], ["unsure", "Not sure"]], s.ai) + '<p class="small muted">Providers often add AI to products you already use, announced in release notes or updated terms. If yes, add each AI system you use from it to the AI systems register (AI governance), with this supplier\'s name as provider.</p>' +
        (s.ai === "yes" && supAiSys(s).length ? '<p class="small">In the AI systems register: ' + supAiSys(s).map(function (a) { return esc(a.name); }).join(", ") + '</p>' : "") + '</div>' +
      '<div class="field"><label for="sSu">Main subcontractors</label><input type="text" id="sSu" value="' + esc(s.sub) + '" placeholder="e.g. Cloud host of the provider"></div>' +
      '<div class="row2"><div class="field"><label for="sCs">Contract start</label><input type="date" id="sCs" value="' + esc(s.cStart) + '"></div>' +
      '<div class="field"><label for="sCe">Contract end or renewal</label><input type="date" id="sCe" value="' + esc(s.cEnd) + '"></div></div>' +
      '<div class="row2"><div class="field"><label for="sEx">Exit plan</label>' + sel("sEx", [["", "Not set"], ["yes", "Documented and tested"], ["partly", "Documented, not tested"], ["no", "None"]], s.exit) + '</div>' +
      '<div class="field"><label class="check chkpad"><input type="checkbox" id="sDp"' + (s.dpa ? " checked" : "") + '> Processor contract (GDPR Art. 28) in place</label></div></div>' +
      '<div class="row2"><div class="field"><label for="sAs">Last assessed</label><input type="date" id="sAs" value="' + esc(s.assessed) + '"></div>' +
      '<div class="field"><label for="sCa">Assessment cycle</label><select id="sCa">' + CADS.map(function (m) { return '<option value="' + m + '"' + (Number(s.cad || 12) === m ? " selected" : "") + '>' + cadText(m).charAt(0).toUpperCase() + cadText(m).slice(1) + '</option>'; }).join("") + '</select></div></div>' +
      '<div class="field"><label for="sOw">Owner</label><input type="text" id="sOw" value="' + esc(s.owner) + '"></div>' +
      '<div class="field"><label for="sNo">Notes</label><textarea id="sNo">' + esc(s.notes) + '</textarea></div>' +
      '<div class="toolbar"><button class="btn" id="sSave">Save</button>' + (id ? '<button class="btn danger" id="sDel">Delete</button>' : "") + '</div>' +
      (f.length ? '<p class="maphead">Counts for</p><div class="chips">' + f.map(itemChip).join("") + '</div>' : "");
    openPanel(id ? s.name || "Supplier" : "New supplier", h, function (body) {
      $("#sSave", body).addEventListener("click", function () {
        var n = $("#sN", body).value.trim(); if (!n) { toast("Give the supplier a name"); return; }
        var v = function (k) { return $("#" + k, body).value.trim(); };
        s.name = n.slice(0, 160); s.service = v("sS"); s.ict = $("#sIct", body).checked; s.processor = $("#sPr", body).checked; s.other = $("#sOt", body).checked;
        s.critical = v("sCr"); s.tier = v("sTi"); s.functions = v("sFu"); s.data = v("sDa"); s.location = v("sLo"); s.sub = v("sSu"); s.ai = v("sAi");
        s.cStart = v("sCs"); s.cEnd = v("sCe"); s.exit = v("sEx"); s.dpa = $("#sDp", body).checked; s.assessed = v("sAs"); s.cad = Number(v("sCa")) || 12;
        s.owner = v("sOw"); s.notes = v("sNo");
        if (!id) S.suppliers.push(s);
        save(); closePanel(); render(current); toast("Supplier saved");
      });
      var del = $("#sDel", body);
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete this supplier?")) return;
        S.suppliers = S.suppliers.filter(function (x) { return x.id !== id; }); save(); closePanel(); render(current); toast("Supplier deleted");
      });
    });
  }
  function exportSuppliers() {
    var rows = [["Supplier", "Service", "Type", "Critical or important function", "Functions supported", "Data", "Location", "Subcontractors", "Contract start", "Contract end", "Exit plan", "Processor contract", "Your rating", "Last assessed", "Next assessment", "Owner", "Needs attention", "Includes AI features", "Notes"]];
    S.suppliers.forEach(function (s) {
      rows.push([s.name, s.service, supKinds(s).join(", "), s.critical === "yes" ? "Yes" : s.critical === "no" ? "No" : "", s.functions, { none: "No personal data", personal: "Personal data", special: "Special categories" }[s.data] || "", s.location, s.sub, s.cStart, s.cEnd,
        { yes: "Documented and tested", partly: "Documented, not tested", no: "None" }[s.exit] || "", s.processor ? (s.dpa ? "Yes" : "No") : "", s.tier, s.assessed, supNext(s), s.owner, supWarn(s).join("; "), { yes: "Yes", no: "No", unsure: "Not sure" }[s.ai] || "", s.notes]);
    });
    download("suppliers-" + stamp() + ".csv", csv(rows));
  }

  /* ---------- Incident register with notification clocks (1.27) ---------- */
  /* Deadlines: NIS2 Art. 23(4); DORA Art. 19 with Commission Delegated Regulation (EU) 2025/301, Art. 5 (checked on EUR-Lex 2026-12-07);
     GDPR Art. 33(1) and 34(1). Whether an incident is significant, major or a notifiable breach is the user's assessment. */
  var DR301 = "https://eur-lex.europa.eu/eli/reg_del/2025/301/oj";
  function dt(s) { if (!s) return null; if (String(s).indexOf("T") < 0) s += "T00:00"; var d = new Date(s); return isNaN(d) ? null : d; }
  function addH(d, h) { return d ? new Date(d.getTime() + h * 3600000) : null; }
  function addMo(d) { if (!d) return null; var x = new Date(d.getTime()), day = x.getDate(); x.setDate(1); x.setMonth(x.getMonth() + 1); x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; }
  function dtl(d) { if (!d) return ""; var p2 = function (n) { return (n < 10 ? "0" : "") + n; }; return ymd(d) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes()); }
  /* National NIS2 law from the NIS2 profile: "cy", "other" or "" (not answered). */
  function nis2Law() { return ((S.profile || {}).nis2 || {}).ncy || ""; }
  function incSteps(i) {
    var aw = dt(i.aware), out = [], s = i.sent || {};
    if (i.regs.nis2) {
      var nn = dt(s.nis2n), nl = nis2Law();
      out.push(nl === "cy" ? { k: "nis2ew", reg: "NIS2", req: "NIS2-23", t: "Early warning to the Digital Security Authority (Cyprus: 6 h)", due: addH(aw, 6), rule: "Cyprus: without undue delay and within 6 hours of becoming aware of the significant incident (Law 89(I)/2020, s. 35B(4)(a); Decision 281/2026). The Directive allows 24 hours." } :
        { k: "nis2ew", reg: "NIS2", req: "NIS2-23", t: "Early warning to the CSIRT or competent authority" + (nl ? "" : " (24 h EU limit; Cyprus: 6 h)"), due: addH(aw, 24), rule: "Within 24 hours of becoming aware of the significant incident (Art. 23(4)(a)). National law can be stricter" + (nl ? ": check yours." : ": in Cyprus it is within 6 hours. Choose the national NIS2 law above to set the clock.") });
      var tsp = ((S.profile || {}).nis2 || {}).irtype === "tsp", cite = nl === "cy" ? "s. 35B(4)(b), (f)" : "Art. 23(4)";
      out.push({ k: "nis2n", reg: "NIS2", req: "NIS2-23", t: "Incident notification" + (tsp ? " (trust services: 24 h)" : ""), due: addH(aw, tsp ? 24 : 72), rule: tsp ? "Trust service provider: within 24 hours of becoming aware if the incident affects your trust services; otherwise within 72 hours (" + cite + ")." : "Within 72 hours of becoming aware (trust service providers: 24 hours for incidents affecting the trust services, " + cite + ")." });
      out.push({ k: "nis2f", reg: "NIS2", req: "NIS2-23", t: "Final report", due: addMo(nn), rule: (nn ? "Not later than one month after the incident notification." : "One month after the incident notification: record when you sent it.") + (nl === "cy" ? " If the incident is still ongoing then: a progress report every 15 days after the incident notification, and the final report within 15 days of restoring the system (s. 35B(4)(e)). An intermediate report is also due when the Authority asks for it, when the facts you reported change materially, or when you cannot complete the final report on time; in that last case give the reasons and the expected date (Decision 281/2026, Art. 4(6))." : " If the incident is still ongoing then, send a progress report and the final report within one month of handling it (Art. 23(4)(e)). The CSIRT or authority may also ask for an intermediate report (Art. 23(4)(c)).") });
    }
    if (i.regs.dora) {
      var cl = dt(i.classified), di = dt(s.dorai), dm = dt(s.doram), initDue = null;
      if (cl && aw) { var c4 = addH(cl, 4), a24 = addH(aw, 24); initDue = cl > a24 ? c4 : (c4 < a24 ? c4 : a24); } else if (cl) initDue = addH(cl, 4);
      out.push({ k: "dorai", reg: "DORA", req: "DORA-19", t: "Initial notification to the competent authority", due: initDue, rule: cl ? "Within 4 hours of classifying the incident as major, and at the latest 24 hours after becoming aware of it; if classified later than that, within 4 hours of classification." : "Record when you classified the incident as major: due within 4 hours of classification, at the latest 24 hours after becoming aware." });
      out.push({ k: "doram", reg: "DORA", req: "DORA-19", t: "Intermediate report", due: addH(di, 72), rule: di ? "At the latest 72 hours after the initial notification; update it without undue delay when the situation changes." : "72 hours after the initial notification: record when you sent it." });
      out.push({ k: "doraf", reg: "DORA", req: "DORA-19", t: "Final report", due: addMo(dm), rule: dm ? "No later than one month after the latest intermediate report." : "One month after the latest intermediate report: record when you sent it." });
    }
    if (i.regs.gdpr) {
      out.push({ k: "gdprsa", reg: "GDPR", req: "GDPR-33", t: "Notification to the supervisory authority", due: addH(aw, 72), rule: "Without undue delay and, where feasible, within 72 hours of becoming aware, unless the breach is unlikely to result in a risk; give reasons for any delay." });
      out.push({ k: "gdprds", reg: "GDPR", req: "GDPR-34", t: "Communication to the people affected", due: null, rule: "Without undue delay, where the breach is likely to result in a high risk to them." });
    }
    out.forEach(function (x) { x.sent = s[x.k] || ""; });
    return out;
  }
  function clockText(due) {
    if (!due) return "";
    var ms = due.getTime() - Date.now(), hrs = Math.round(Math.abs(ms) / 3600000);
    var span = hrs >= 48 ? Math.round(hrs / 24) + " days" : hrs + " h";
    return ms >= 0 ? "in " + span : span + " late";
  }
  function stepPill(x) {
    if (x.sent) return '<span class="pill s-impl">Sent ' + esc(x.sent.replace("T", " ")) + '</span>';
    if (!x.due) return '<span class="pill s-na">' + (x.k === "gdprds" ? "If high risk" : "Waiting") + '</span>';
    var late = x.due.getTime() < Date.now(), soon = x.due.getTime() - Date.now() < 12 * 3600000;
    return '<span class="pill ' + (late ? "s-none" : soon ? "s-prog" : "s-na") + '">' + esc(dtl(x.due)) + ', ' + clockText(x.due) + '</span>';
  }
  function incOpenNext(i) {
    if (i.status === "Closed") return null;
    var L = incSteps(i).filter(function (x) { return !x.sent && x.due; }).sort(function (a, b) { return a.due - b.due; });
    return L[0] || null;
  }
  function renderIncidents() {
    var el = $("#view-incidents"), any = vis("nis2") || vis("dora") || vis("gdpr");
    var h = '<div class="view-head"><div><h1>Incidents</h1><p>Record incidents and personal data breaches and see the reporting deadlines that follow from your own assessment: a significant incident under NIS2, a major ICT-related incident under DORA, a personal data breach under the GDPR. Times are in this device\'s time zone. Check national rules and your authority\'s templates; the clocks are a working aid, not legal advice.</p></div>' +
      '<div class="toolbar"><button class="btn" id="incAdd">Record incident</button><button class="btn ghost" id="incCsv"' + (S.incidents.length ? "" : " disabled") + '>Export (CSV)</button></div></div>' +
      (any ? "" : '<div class="fwnote small">NIS2, DORA and the GDPR are switched off in this project, so no reporting clock applies. You can still keep the incident log (ISO 27001 A.5.24 to A.5.28).</div>') +
      '<div class="tablewrap"><table><thead><tr><th>Incident</th><th>Aware since</th><th>Reportable under</th><th>Next deadline</th><th class="hide-sm">Status</th></tr></thead><tbody>';
    if (!S.incidents.length) h += '<tr><td colspan="5" class="empty">No incidents recorded.</td></tr>';
    S.incidents.slice().sort(function (a, b) { return String(b.aware || "").localeCompare(String(a.aware || "")); }).forEach(function (i) {
      var nx = incOpenNext(i), regs = ["nis2", "dora", "gdpr"].filter(function (r) { return i.regs[r]; });
      h += '<tr class="click" tabindex="0" data-inc="' + esc(i.id) + '"><td>' + esc(i.title) + '</td><td class="small">' + esc((i.aware || "").replace("T", " ")) + '</td>' +
        '<td><div class="chips">' + (regs.length ? regs.map(function (r) { return '<span class="chip fw-' + r + '">' + esc(FW[r].short) + '</span>'; }).join("") : '<span class="small muted">None</span>') + '</div></td>' +
        '<td>' + (nx ? '<span class="small">' + esc(nx.reg + ": " + nx.t) + '</span><br>' + stepPill(nx) : '<span class="small muted">' + (i.status === "Closed" ? "Closed" : regs.length ? "Nothing open with a date" : "-") + '</span>') + '</td>' +
        '<td class="hide-sm">' + esc(i.status || "Open") + '</td></tr>';
    });
    h += '</tbody></table></div>';
    el.innerHTML = h;
    $("#incAdd", el).addEventListener("click", function () { openIncident(null); });
    $("#incCsv", el).addEventListener("click", exportIncidents);
  }
  function openIncident(id) {
    var i = id ? S.incidents.filter(function (x) { return x.id === id; })[0] : { id: uid(), title: "", aware: "", classified: "", regs: {}, sent: {}, status: "Open", owner: "", impact: "", cause: "", lessons: "", notes: "" };
    if (!i) return;
    var regBox = function (r, t) { return vis(r) || i.regs[r] ? '<label class="check"><input type="checkbox" class="increg" value="' + r + '"' + (i.regs[r] ? " checked" : "") + '> ' + t + '</label>' : ""; };
    var steps = incSteps(i);
    var h = '<div class="field"><label for="iT">What happened</label><input type="text" id="iT" value="' + esc(i.title) + '" placeholder="e.g. Ransomware on file server"></div>' +
      '<div class="row2"><div class="field"><label for="iA">Became aware on</label><input type="datetime-local" id="iA" value="' + esc(i.aware) + '"></div>' +
      '<div class="field"><label for="iC">Classified as major (DORA) on</label><input type="datetime-local" id="iC" value="' + esc(i.classified) + '"></div></div>' +
      '<fieldset class="fwpick"><legend>Reportable under (your assessment)</legend>' + regBox("nis2", "NIS2: significant incident (Art. 23)") + regBox("dora", "DORA: major ICT-related incident (Art. 19)") + regBox("gdpr", "GDPR: personal data breach to notify (Art. 33)") +
      (i.regs.nis2 ? '<div class="field"><label for="iNl">National NIS2 law (sets the early warning clock for the whole project)</label><select id="iNl"><option value="">Not answered (24 h)</option><option value="cy"' + (nis2Law() === "cy" ? " selected" : "") + '>Cyprus (6 h)</option><option value="other"' + (nis2Law() === "other" ? " selected" : "") + '>Another country (24 h, check national law)</option></select></div>' : "") +
      '<p class="small muted">Tick only after you have assessed it against the criteria in the law and its implementing acts. Every breach is documented under GDPR Art. 33(5), notified or not. Changing a time or a law saves the record so that the deadlines can be shown.</p></fieldset>' +
      (i.aware && i.classified && i.classified < i.aware ? '<p class="small tgt-above">The classification time is before the time you became aware. Check both.</p>' : "");
    if (steps.length) h += '<p class="maphead">Deadlines and what you sent</p><div class="incsteps">' + steps.map(function (x) {
      return '<div class="incstep"><div class="incstep-h"><span class="chip fw-' + x.reg.toLowerCase() + '">' + esc(x.reg) + '</span> <strong>' + esc(x.t) + '</strong> ' + stepPill(x) + '</div>' +
        '<div class="small muted">' + esc(x.rule) + ' ' + itemChip(x.req) + '</div>' +
        '<label class="small incsent">Sent on <input type="datetime-local" data-sent="' + x.k + '" value="' + esc(x.sent) + '" aria-label="Sent on: ' + esc(x.reg + " " + x.t) + '"></label></div>';
    }).join("") + '</div>' +
      (i.regs.dora ? '<p class="small muted">If you cannot meet a DORA deadline, inform the authority without undue delay and at the latest by the deadline, with the reasons (Art. 5(3)). DORA time limits: <a href="' + DR301 + '" target="_blank" rel="noopener">Commission Delegated Regulation (EU) 2025/301, Art. 5</a>. A deadline on a weekend or bank holiday may move to noon of the next working day, except for initial and intermediate reports of credit institutions, central counterparties, trading venue operators and entities designated essential or important under NIS2; authorities may also disapply it for significant entities (Art. 5(4) to (6)).</p>' : "");
    h += '<div class="row2"><div class="field"><label for="iS">Status</label><select id="iS">' + opts(["Open", "Contained", "Closed"], i.status || "Open") + '</select></div>' +
      '<div class="field"><label for="iO">Owner</label><input type="text" id="iO" value="' + esc(i.owner) + '"></div></div>' +
      '<div class="field"><label for="iI">Impact</label><textarea id="iI" placeholder="Services, clients, data and duration affected">' + esc(i.impact) + '</textarea></div>' +
      '<div class="field"><label for="iR">Root cause</label><textarea id="iR">' + esc(i.cause) + '</textarea></div>' +
      '<div class="field"><label for="iL">Lessons learned and follow-up</label><textarea id="iL">' + esc(i.lessons) + '</textarea></div>' +
      '<div class="field"><label for="iN">Notes</label><textarea id="iN">' + esc(i.notes) + '</textarea></div>' +
      '<div class="toolbar"><button class="btn" id="iSave">Save</button>' + (id ? '<button class="btn danger" id="iDel">Delete</button>' : "") + '</div>';
    openPanel(id ? i.title || "Incident" : "Record incident", h, function (body) {
      var read = function () {
        var t = $("#iT", body).value.trim(); if (!t) { toast("Say what happened"); return false; }
        i.title = t.slice(0, 200); i.aware = $("#iA", body).value; i.classified = $("#iC", body).value;
        var r = {}; $all(".increg", body).forEach(function (cb) { if (cb.checked) r[cb.value] = true; }); i.regs = r;
        var snt = {}; $all("[data-sent]", body).forEach(function (x) { if (x.value) snt[x.dataset.sent] = x.value; }); Object.keys(i.sent || {}).forEach(function (k) { if (!$('[data-sent="' + k + '"]', body) && i.sent[k]) snt[k] = i.sent[k]; }); i.sent = snt;
        i.status = $("#iS", body).value; i.owner = $("#iO", body).value.trim();
        i.impact = $("#iI", body).value.trim(); i.cause = $("#iR", body).value.trim(); i.lessons = $("#iL", body).value.trim(); i.notes = $("#iN", body).value.trim();
        if (!id && S.incidents.indexOf(i) < 0) S.incidents.push(i);
        return true;
      };
      /* Ticking a law or setting a time shows its deadlines at once. */
      $all(".increg, #iA, #iC", body).forEach(function (x) { x.addEventListener("change", function () { if ($("#iT", body).value.trim() && read()) { save(); openIncident(i.id); render(current); } }); });
      var nls = $("#iNl", body);
      if (nls) nls.addEventListener("change", function () {
        if (!read()) { nls.value = nis2Law(); return; }
        S.profile = S.profile || {}; S.profile.nis2 = S.profile.nis2 || {};
        if (nls.value) S.profile.nis2.ncy = nls.value; else delete S.profile.nis2.ncy;
        save(); openIncident(i.id); render(current);
      });
      $("#iSave", body).addEventListener("click", function () { if (!read()) return; save(); closePanel(); render(current); toast("Incident saved"); });
      var del = $("#iDel", body);
      if (del) del.addEventListener("click", function () {
        if (!confirm("Delete this incident record?")) return;
        S.incidents = S.incidents.filter(function (x) { return x.id !== id; }); save(); closePanel(); render(current); toast("Incident deleted");
      });
    });
  }
  function exportIncidents() {
    var rows = [["Incident", "Aware on", "Classified as major on", "Reportable under", "Step", "Due", "Sent on", "Status", "Owner", "Impact", "Root cause", "Lessons learned"]];
    S.incidents.forEach(function (i) {
      var regs = ["nis2", "dora", "gdpr"].filter(function (r) { return i.regs[r]; }).map(function (r) { return FW[r].short; }).join(", "), st = incSteps(i);
      if (!st.length) st = [{ reg: "", t: "", due: null, sent: "" }];
      st.forEach(function (x) { rows.push([i.title, (i.aware || "").replace("T", " "), (i.classified || "").replace("T", " "), regs, x.reg ? x.reg + ": " + x.t : "", dtl(x.due), (x.sent || "").replace("T", " "), i.status, i.owner, i.impact, i.cause, i.lessons]); });
    });
    download("incidents-" + stamp() + ".csv", csv(rows));
  }

  /* ---------- Documents and policies: lifecycle and what each framework expects (1.27) ---------- */
  var DOCKINDS = ["Policy", "Procedure", "Plan", "Standard", "Record", "Report", "Contract", "Other"];
  function isDoc(e) { return ["Policy", "Procedure", "Plan", "Standard"].indexOf(e.kind) >= 0; }
  function docStatus(e) {
    if (!isDoc(e)) return null;
    if (!e.approved) return { k: "draft", t: "Not approved", c: "s-na" };
    var n = evNext(e);
    if (n && n < today()) return { k: "expired", t: "Review overdue", c: "s-none" };
    if (n && n <= inDays(30)) return { k: "renew", t: "Renew soon", c: "s-prog" };
    return { k: "ok", t: "Approved", c: "s-impl" };
  }
  function expDocs() {
    var out = [];
    Object.keys(D.expDocs || {}).forEach(function (fw) {
      if (!vis(fw)) return;
      D.expDocs[fw].forEach(function (d) { if (ISO[d[2]] || REQ[d[2]]) out.push({ key: fw + ":" + d[0], fw: fw, name: d[1], ref: d[2] }); });
    });
    return out;
  }
  function docsFor(key) { return S.evidence.filter(function (e) { return (e.docs || []).indexOf(key) >= 0; }); }
  function expDocsCard() {
    var L = expDocs(); if (!L.length) return "";
    var byFw = {}; L.forEach(function (d) { (byFw[d.fw] = byFw[d.fw] || []).push(d); });
    var have = L.filter(function (d) { return docsFor(d.key).length; }).length;
    return '<details class="card expdocs"><summary><strong>Documents each framework expects</strong> <span class="small muted">' + have + ' of ' + L.length + ' recorded</span></summary>' +
      '<p class="small">The policies, plans and records that the standards and laws switched on in this project ask for in writing, in our own words, with the clause or article. Indicative: your auditor or authority may expect more, and one document can cover several lines. Link a record to a line with <em>Covers</em> in the evidence record, or add it from here.</p>' +
      Object.keys(byFw).map(function (fw) {
        return '<h3 class="small">' + esc(FW[fw].short) + '</h3><ul class="maplist">' + byFw[fw].map(function (d) {
          var es = docsFor(d.key);
          return '<li>' + esc(d.name) + ' ' + itemChip(d.ref) + '<div class="small">' + (es.length ? es.map(function (e) { var st = docStatus(e); return '<button class="linkish" data-ev="' + esc(e.id) + '">' + esc(e.title) + '</button>' + (st ? ' <span class="pill ' + st.c + '">' + st.t + '</span>' : ""); }).join(", ")
            : '<span class="muted">Not recorded.</span> <button class="linkish" data-docadd="' + esc(d.key) + '">Add it</button>') + '</div></li>';
        }).join("") + '</ul>';
      }).join("") + '</details>';
  }

  /* ---------- 1.28: control health ---------- */
  /* Only for implemented, applicable ISO 27001 controls. Rules are ours and indicative. */
  function ctlHealth(id) {
    if (ctlStatus(id) !== "impl") return null;
    var rec = S.controls[id] || {}, crit = [], risk = [], t = today(), soon = inDays(30);
    var evs = evShared(id), own = !!rec.evidence;
    if (!evs.length && !own) crit.push("No evidence recorded");
    else if (evs.length && !own && evs.every(function (e) { var n = evNext(e); return n && n < t; })) crit.push("All linked evidence is overdue for review");
    else if (evs.some(function (e) { var n = evNext(e); return n && n < t; })) risk.push("Some linked evidence is overdue for review");
    if (!evs.length && own && evParts(id).length && !evTicked(id)) risk.push("Evidence only described in notes: link an evidence record or tick the typical evidence you have seen");
    else if (evs.some(function (e) { var n = evNext(e); return n && n <= soon; })) risk.push("Evidence review due in the next 30 days");
    if (!rec.owner) risk.push("No owner");
    var cn = ctlNext(id); if (cn && cn < t) risk.push("Control review overdue");
    if (!rec.reviewed) risk.push("Never reviewed");
    if (S.actions.some(function (a) { return a.link === id && a.status !== "Done" && a.due && a.due < t; })) risk.push("Overdue action");
    return crit.length ? { k: "crit", t: "Critical", why: crit.concat(risk) } : risk.length ? { k: "risk", t: "At risk", why: risk } : { k: "ok", t: "Healthy", why: [] };
  }
  function healthPill(h) { return h ? '<span class="pill hl-' + h.k + '" title="' + esc(h.why.join("; ")) + '">' + h.t + '</span>' : ""; }
  function healthBlock(id) {
    var h = ctlHealth(id); if (!h) return "";
    return '<div class="hlbox hlb-' + h.k + '"><strong>Health: ' + h.t + '</strong>' + (h.why.length ? '<ul>' + h.why.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join("") + '</ul>' : ' <span class="small">Owner, evidence and reviews are in order.</span>') +
      '<div class="small muted">Shown for implemented controls. Critical: no evidence, or all of it overdue. At risk: evidence only in notes, no owner, a review overdue or never done, evidence due soon or an overdue action. Indicative rules, not an audit opinion.</div></div>';
  }
  function healthCounts() {
    var c = { ok: 0, risk: 0, crit: 0 };
    if (!vis("iso27001")) return c;
    D.iso27001.forEach(function (x) { var h = ctlHealth(x.id); if (h) c[h.k]++; });
    return c;
  }

  /* ---------- 1.28: bulk not applicable for requirements ---------- */
  function bulkNa(fw) {
    var items = curCat() === "ai" && fw === "gdpr" && !ff.all ? itemsIn("gdpr", "ai") : D.requirements[fw] || [];
    var open = items.filter(function (it) { return reqCoverage(it.id).v !== "na"; });
    var last = "", list = open.map(function (it) {
      var g = it.group !== last ? '<p class="maphead">' + esc(it.group) + '</p>' : ""; last = it.group;
      return g + '<label class="check small"><input type="checkbox" class="bna" value="' + esc(it.id) + '"> <strong>' + esc(it.ref || it.id) + '</strong> ' + esc(it.name) + '</label>';
    }).join("");
    var h = '<p class="small">Mark several requirements of ' + esc(FW[fw].short) + ' as not applicable at once, with one rationale. It is stored in the notes of each requirement and shown in the gap reports. You can change any of them later one by one.</p>' +
      '<div class="field"><label for="bnaWhy">Rationale (required)</label><textarea id="bnaWhy" placeholder="e.g. We do not offer this service; confirmed with the compliance function on ' + today() + '"></textarea></div>' +
      '<div class="toolbar"><button class="btn ghost small" id="bnaAll">Select all shown</button><button class="btn ghost small" id="bnaNone">Clear</button><span class="small muted" id="bnaN">0 selected</span></div>' +
      '<div class="bnalist">' + (list || '<p class="small muted">Every requirement is already not applicable.</p>') + '</div>' +
      '<div class="toolbar"><button class="btn" id="bnaSave">Mark as not applicable</button></div>';
    openPanel("Mark as not applicable: " + FW[fw].short, h, function (body) {
      var cnt = function () { $("#bnaN", body).textContent = $all(".bna", body).filter(function (x) { return x.checked; }).length + " selected"; };
      body.addEventListener("change", function (e) { if (e.target.classList.contains("bna")) cnt(); });
      $("#bnaAll", body).addEventListener("click", function () { $all(".bna", body).forEach(function (x) { x.checked = true; }); cnt(); });
      $("#bnaNone", body).addEventListener("click", function () { $all(".bna", body).forEach(function (x) { x.checked = false; }); cnt(); });
      $("#bnaSave", body).addEventListener("click", function () {
        var why = $("#bnaWhy", body).value.trim(), ids = $all(".bna", body).filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
        if (!ids.length) { toast("Select at least one requirement"); return; }
        if (why.length < 10) { toast("Write the rationale (at least a few words)"); $("#bnaWhy", body).focus(); return; }
        if (!confirm("Mark " + ids.length + " requirement" + (ids.length === 1 ? "" : "s") + " of " + FW[fw].short + " as not applicable?")) return;
        ids.forEach(function (rid) {
          var o = S.reqs[rid] || {}, n = {}; Object.keys(o).forEach(function (k) { n[k] = o[k]; });
          n.status = "na"; n.note = why + (o.note && o.note !== why ? "\n" + o.note : ""); if (!n.reviewed) n.reviewed = today();
          if (AIFW[REQ[rid].fw] || /^42-|^A\./.test(rid)) n.justification = n.justification || why;
          S.reqs[rid] = n;
        });
        save(); closePanel(); render(current); toast(ids.length + " requirement" + (ids.length === 1 ? "" : "s") + " marked not applicable");
      });
    });
  }

  /* ---------- 1.28: audit evidence index ---------- */
  function evIndexRows(fws) {
    var rows = [["Framework", "Ref.", "Requirement", "Coverage", "Supported by", "Evidence", "Location or link", "Owner", "Last reviewed", "Next review", "Review status"]];
    fws.forEach(function (fw) {
      (D.requirements[fw] || []).forEach(function (it) {
        var cov = reqCoverage(it.id); if (cov.v === "na") return;
        var sup = supIds(it.id), evs = evShared(it.id);
        var supTxt = sup.map(function (s) { return ISO[s] ? label(ISO[s]) + " (" + statusText(ctlStatus(s)) + ")" : supLbl(s) + " (" + COVTXT[reqCoverage(s).v] + ")"; }).join("; ");
        var base = [FW[fw].short, it.ref || it.id, it.name, COVTXT[cov.v], supTxt];
        var txt = sup.filter(function (c) { return ISO[c] && (S.controls[c] || {}).evidence && ctlStatus(c) !== "na"; });
        if (!evs.length && !txt.length) { rows.push(base.concat(["No evidence recorded", "", "", "", "", ""])); return; }
        var byT = {}, order = [];
        txt.forEach(function (c) { var k = S.controls[c].evidence.trim(); if (!byT[k]) { byT[k] = []; order.push(k); } byT[k].push(c); });
        order.forEach(function (k) {
          var cs = byT[k], rc = S.controls[cs[0]], n = cs.map(ctlNext).filter(Boolean).sort()[0] || "", ds = dueState(n);
          rows.push(base.concat([k + " (noted on " + cs.map(function (c) { return label(ISO[c]); }).join(", ") + ")", "", rc.owner || "", rc.reviewed || "", n, ds === "overdue" ? "Overdue" : ds === "soon" ? "Due in 30 days" : n ? "Current" : "No review date"]));
        });
        evs.forEach(function (e) {
          var n = evNext(e), ds = dueState(n);
          rows.push(base.concat([e.title + (e.version ? " v" + String(e.version).replace(/^v/i, "") : ""), e.location || "", e.owner || "", e.reviewed || e.approved || "", n || "", ds === "overdue" ? "Overdue" : ds === "soon" ? "Due in 30 days" : n ? "Current" : "No review date"]));
        });
      });
    });
    return rows;
  }
  function exportEvIndex(fw) { download("evidence-index-" + fw + "-" + stamp() + ".csv", csv(evIndexRows([fw]))); }

  /* ---------- 1.28: what changed in this project after a data update ---------- */
  function hashStr(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function reqSig(it) { return hashStr([it.name, it.hint, it.desc, it.from, it.beyond, JSON.stringify(it.when || ""), supRaw(it.id).join(",")].join("|")); }
  function seenSnap() {
    var sig = {}, cov = {};
    D.frameworks.forEach(function (f) { if (f.id === "iso27001" || !on(f.id)) return; (D.requirements[f.id] || []).forEach(function (it) { sig[it.id] = reqSig(it); cov[it.id] = reqCoverage(it.id).v.charAt(0); }); });
    return { ver: D.version, date: today(), sig: sig, cov: cov };
  }
  function seenDiff() {
    var s = S.seen; if (!s || s.ver === D.version) return null;
    var out = { from: s.ver, added: [], changed: [], removed: [] }, C = { c: "covered", p: "partial", g: "gap", n: "na" };
    D.frameworks.forEach(function (f) {
      if (f.id === "iso27001" || !on(f.id)) return;
      (D.requirements[f.id] || []).forEach(function (it) {
        var now = reqCoverage(it.id).v;
        if (!(it.id in s.sig)) { if (Object.keys(s.sig).some(function (k) { return REQ[k] && REQ[k].fw === f.id; })) out.added.push({ id: it.id, now: now }); return; }
        if (s.sig[it.id] !== reqSig(it)) out.changed.push({ id: it.id, now: now, was: C[s.cov[it.id]] || "" });
      });
    });
    Object.keys(s.sig).forEach(function (k) { if (!REQ[k]) out.removed.push(k); });
    return out;
  }
  function seenInit() { if (!S.seen || typeof S.seen !== "object" || !S.seen.sig) { S.seen = seenSnap(); save(); } }
  function changedCard() {
    seenInit();
    var d = seenDiff(); if (!d) return "";
    var n = d.added.length + d.changed.length + d.removed.length;
    var line = function (x) { var it = REQ[x.id].item; return '<li>' + itemChip(x.id) + ' ' + esc(it.name) + ' <span class="pill s-' + x.now + '">' + COVTXT[x.now] + '</span>' + (x.was && x.was !== x.now ? ' <span class="small muted">was ' + esc(COVTXT[x.was]) + '</span>' : "") + '</li>'; };
    return '<div class="card chgcard"><h2>What changed in this project</h2><p class="small">The reference data moved from ' + esc(d.from) + ' to ' + esc(D.version) + '. ' +
      (n ? 'For the frameworks switched on here: ' + d.added.length + ' new requirement' + (d.added.length === 1 ? "" : "s") + ', ' + d.changed.length + ' with an updated summary, applicability rule or ISO link, ' + d.removed.length + ' removed. Check them and your assessment.' : 'Nothing changed in the requirements of the frameworks switched on here; see the release notes for other changes.') + '</p>' +
      (d.added.length ? '<p class="maphead">New</p><ul class="maplist">' + d.added.slice(0, 15).map(line).join("") + '</ul>' : "") +
      (d.changed.length ? '<p class="maphead">Updated</p><ul class="maplist">' + d.changed.slice(0, 15).map(line).join("") + '</ul>' + (d.changed.length > 15 ? '<p class="small muted">And ' + (d.changed.length - 15) + ' more.</p>' : "") : "") +
      (d.removed.length ? '<p class="maphead">Removed or renumbered</p><p class="small">' + esc(d.removed.slice(0, 20).join(", ")) + '</p>' : "") +
      '<div class="toolbar"><button class="btn small" data-chgok="1">Mark as reviewed</button></div></div>';
  }

  /* ---------- Global events ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target;
    var mb = t.closest("#menuBtn"); if (mb) { setMenu(mb.getAttribute("aria-expanded") !== "true"); return; }
    var nav = t.closest(".tabs button"); if (nav) { setMenu(false); go(nav.dataset.view); return; }
    var cb = t.closest("[data-cat]"); if (cb) { setMenu(false); setCat(cb.dataset.cat); return; }
    if (t.closest("[data-auditmode]")) { setMenu(false); setAuditMode(true); return; }
    var ca = t.closest("[data-catadd]"); if (ca) { addCat(ca.dataset.catadd); return; }
    if (t.closest("#catPick")) { setMenu(false); chooseStandards(); return; }
    var gto = t.closest("[data-goto]"); if (gto) { e.preventDefault(); go(gto.dataset.goto); return; }
    var gl = t.closest("[data-gloss]"); if (gl) { e.preventDefault(); showGloss(gl.dataset.gloss); return; }
    if (t.closest("td.cb, th.cb")) return;
    if (t.closest(".inl")) return;
    var nx = t.closest("[data-next]"); if (nx) { doNext(nx.dataset.next); return; }
    if (!t.closest("#gSearchWrap")) { var gr = $("#gResults"); if (gr) gr.hidden = true; }
    if (t.closest(".gres")) { $("#gResults").hidden = true; setMenu(false); }
    var chip = t.closest("[data-ctl]"); if (chip) { e.stopPropagation(); openControl(chip.dataset.ctl); return; }
    var rq = t.closest("[data-req]"); if (rq) { openReq(rq.dataset.req); return; }
    var rk = t.closest("[data-risk]"); if (rk) { openRisk(rk.dataset.risk); return; }
    var as = t.closest("[data-asset]"); if (as) { openAsset(as.dataset.asset); return; }
    var sy = t.closest("[data-sys]"); if (sy) { openSystem(sy.dataset.sys); return; }
    if (t.closest("[data-chgok]")) { S.seen = seenSnap(); save(); render(current); toast("Marked as reviewed"); return; }
    var sp = t.closest("[data-sup]"); if (sp) { openSupplier(sp.dataset.sup); return; }
    var ic = t.closest("[data-inc]"); if (ic) { openIncident(ic.dataset.inc); return; }
    var da = t.closest("[data-docadd]"); if (da) { var dd = expDocs().filter(function (x) { return x.key === da.dataset.docadd; })[0]; if (dd) openEvidence(null, [dd.ref], null, { title: dd.name, kind: /polic|strategy/i.test(dd.name) ? "Policy" : /\bplans?\b/i.test(dd.name) ? "Plan" : /procedure|process|method/i.test(dd.name) ? "Procedure" : /contract/i.test(dd.name) ? "Contract" : "Record", docs: [dd.key] }); return; }
    var ev = t.closest("[data-ev]"); if (ev) { openEvidence(ev.dataset.ev); return; }
    var ac = t.closest("[data-act]"); if (ac) { openAction(ac.dataset.act); return; }
    var ms = t.closest("[data-miles]"); if (ms) { e.preventDefault(); openMiles(ms.dataset.miles); return; }
    var rdu = t.closest("[data-round]"); if (rdu && FW[rdu.dataset.round]) { assessFw = rdu.dataset.round; go("assessment"); return; }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" && !/input|textarea|select/i.test((e.target.tagName || ""))) { e.preventDefault(); setMenu(true); $("#gSearch").focus(); return; }
    if (e.key === "Escape") { var tm = $("#topMenu"), inM = tm && tm.classList.contains("open") && tm.contains(document.activeElement); closePanel(); setMenu(false); if (inM) $("#menuBtn").focus(); $("#gResults").hidden = true; }
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("tr.click")) { e.preventDefault(); e.target.click(); }
  });
  $("#panelClose").addEventListener("click", closePanel);

  renderProjects();
  $("#gSearch").addEventListener("input", showSearch);
  $("#gSearch").addEventListener("focus", showSearch);
  $("#projSel").addEventListener("change", function () {
    var v = this.value;
    if (v === "__new") { this.value = META.active; newProjectPanel(); return; }
    setMenu(false);
    if (v === "__manage") { this.value = META.active; go("data"); var pc = document.getElementById("projCard"); if (pc) pc.scrollIntoView({ block: "start" }); return; }
    switchProject(v); toast("Opened " + projName());
  });
  function newProjectPanel() {
    openPanel("New project", '<p class="small">A project is a separate workspace, for example one per organisation, client or certification scope. It has its own frameworks, controls, evidence, actions, risks and assets.</p>' +
      '<div class="field"><label for="npName">Project name</label><input type="text" id="npName" placeholder="e.g. Acme Bank - DORA readiness"></div>' +
      '<div class="toolbar"><button class="btn" id="npAdd">Create and choose frameworks</button><button class="btn ghost" id="npDemo">Create with demo data</button></div>', function (body) {
      var nm = $("#npName", body); nm.focus();
      function make(demo) {
        var n = nm.value.trim().slice(0, 120); if (!n) { toast("Give the project a name"); nm.focus(); return; }
        var st = blank(); st.org = n; closePanel(); addProject(n, st);
        if (demo) loadDemo(true); else { go("dashboard"); openWizard(); }
      }
      $("#npAdd", body).addEventListener("click", function () { make(false); });
      $("#npDemo", body).addEventListener("click", function () { make(true); });
      nm.addEventListener("keydown", function (e) { if (e.key === "Enter") make(false); });
    });
  }
  function showUpdates() {
    if (!META.seen) { META.seen = D.version; saveMeta(); return; }
    if (META.seen === D.version) return;
    var fresh = [];
    for (var i = 0; i < D.changelog.length && D.changelog[i].version !== META.seen; i++) fresh.push(D.changelog[i]);
    if (!fresh.length) { META.seen = D.version; saveMeta(); return; }
    var b = document.createElement("div");
    b.className = "updbanner"; b.setAttribute("role", "status");
    b.innerHTML = '<strong>Reference data updated to ' + esc(D.version) + '.</strong><ul>' +
      fresh.map(function (c) { return c.items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(""); }).join("") +
      '</ul><button class="btn small" id="updOk">Got it</button>';
    $("#main").insertBefore(b, $("#main").firstChild);
    $("#updOk").addEventListener("click", function () { META.seen = D.version; saveMeta(); b.remove(); });
  }
  showUpdates();
  autoSnapshot();
  autoInit();
  try { history.scrollRestoration = "manual"; } catch (e) { /* ignore */ }
  var start = (location.hash || "").replace("#", "");
  /* Print every questionnaire group, then restore what was open. */
  var qPrintClosed = [];
  window.addEventListener("beforeprint", function () { qPrintClosed = $all("details.qgrp:not([open])"); qPrintClosed.forEach(function (d) { d.open = true; }); });
  window.addEventListener("afterprint", function () { qPrintClosed.forEach(function (d) { d.open = false; }); qPrintClosed = []; });
  go(["dashboard", "controls", "frameworks", "aisystems", "audithome", "audit", "auditfind", "auditreport", "evidence", "actions", "risks", "assets", "suppliers", "incidents", "due", "reports", "data", "report", "assessment", "questionnaire", "guide", "about"].indexOf(start) >= 0 ? start : "dashboard");
  window.addEventListener("load", function () { window.scrollTo(0, 0); });
  window.addEventListener("hashchange", function () {
    var v = (location.hash || "").replace("#", "");
    if (v !== current && ["dashboard", "controls", "frameworks", "aisystems", "audithome", "audit", "auditfind", "auditreport", "evidence", "actions", "risks", "assets", "suppliers", "incidents", "due", "reports", "data", "report", "assessment", "questionnaire", "guide", "about"].indexOf(v) >= 0) go(v);
  });
})();
