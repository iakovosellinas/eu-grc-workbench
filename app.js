/* EU GRC Workbench - application logic. No dependencies, no network calls. */
(function () {
  "use strict";

  var D = window.GRC_DATA;
  var KEY = "eugrc.v1";            // v1.0 single-project key, migrated on first run
  var META_KEY = "eugrc.meta.v1";
  var TEXT_KEY = "eugrc.texts.v1";
  var SRC = window.GRC_SOURCES || { lastRun: null, items: [] };

  /* ---------- Helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function uid() { return Math.random().toString(36).slice(2, 10); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, 2200);
  }
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function pKey(id) { return "eugrc.p." + id; }
  function save() {
    try { localStorage.setItem(pKey(META.active), JSON.stringify(S)); }
    catch (e) { toast("Could not save in this browser. Export a backup from Reports."); }
  }
  function saveMeta() { try { localStorage.setItem(META_KEY, JSON.stringify(META)); } catch (e) { /* storage unavailable */ } }
  function saveTexts() {
    try { localStorage.setItem(TEXT_KEY, JSON.stringify(TX)); } catch (e) { toast("Could not store the texts in this browser."); }
  }

  /* ---------- State ---------- */
  function allOn() { var e = {}; D.frameworks.forEach(function (f) { e[f.id] = true; }); return e; }
  function blank() {
    return { org: "", scope: "", enabled: allOn(), controls: {}, reqs: {}, risks: [], assets: [], kpis: {}, savedAt: null };
  }
  function normalize(st) {
    st = st && typeof st === "object" ? st : blank();
    ["controls", "reqs", "kpis"].forEach(function (k) { if (!st[k] || typeof st[k] !== "object" || Array.isArray(st[k])) st[k] = {}; });
    ["risks", "assets"].forEach(function (k) { if (!Array.isArray(st[k])) st[k] = []; });
    if (!st.enabled || typeof st.enabled !== "object") st.enabled = allOn();
    D.frameworks.forEach(function (f) { if (typeof st.enabled[f.id] !== "boolean") st.enabled[f.id] = true; });
    st.enabled.iso27001 = true;
    st.org = String(st.org || ""); st.scope = String(st.scope || "");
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
  function on(fw) { return fw === "iso27001" || (S.enabled && S.enabled[fw] !== false); }
  function onList() { return D.frameworks.filter(function (f) { return on(f.id); }); }
  function projName() { var p = META.projects.filter(function (x) { return x.id === META.active; })[0]; return p ? p.name : ""; }
  function switchProject(id) {
    META.active = id; saveMeta(); S = normalize(load(pKey(id), null)); render(current); renderProjects();
  }
  function renderProjects() {
    var sel = $("#projSel"); if (!sel) return;
    sel.innerHTML = META.projects.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === META.active ? " selected" : "") + '>' + esc(p.name) + '</option>'; }).join("");
  }

  /* ---------- Indexes ---------- */
  var FW = {}; D.frameworks.forEach(function (f) { FW[f.id] = f; });
  var ISO = {}; D.iso27001.forEach(function (c) { ISO[c.id] = c; });
  var REQ = {};         // req id -> {fw, item}
  Object.keys(D.requirements).forEach(function (fw) {
    D.requirements[fw].forEach(function (r) { REQ[r.id] = { fw: fw, item: r }; });
  });
  var REV = {};         // req id -> [iso ids]
  Object.keys(D.map).forEach(function (isoId) {
    D.map[isoId].forEach(function (rid) {
      if (!REQ[rid]) { console.warn("Unknown requirement in map:", rid); return; }
      (REV[rid] = REV[rid] || []).push(isoId);
    });
  });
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

  /* Requirement coverage: manual override wins, else derived from mapped ISO items. */
  function reqCoverage(rid) {
    var o = S.reqs[rid];
    if (o && o.status) return { v: o.status, manual: true };
    var ids = REV[rid] || [];
    if (!ids.length) return { v: "gap", none: true };
    var st = ids.map(ctlStatus).filter(function (s) { return s !== "na"; });
    if (!st.length) return { v: "na" };
    var impl = st.filter(function (s) { return s === "impl"; }).length;
    var started = st.filter(function (s) { return s === "impl" || s === "prog"; }).length;
    if (impl === st.length) return { v: "covered" };
    if (started > 0) return { v: "partial" };
    return { v: "gap" };
  }
  var COVTXT = { covered: "Covered", partial: "Partial", gap: "Gap", na: "Not applicable" };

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

  /* ---------- Navigation ---------- */
  var current = "dashboard";
  function go(view) {
    current = view;
    $all(".tabs button").forEach(function (b) {
      if (b.dataset.view === view) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    $all(".view").forEach(function (v) { v.hidden = v.id !== "view-" + view; });
    closePanel();
    render(view);
    try { history.replaceState(null, "", "#" + view); } catch (e) { /* ignore */ }
    $("#main").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function render(view) {
    ({ dashboard: renderDashboard, controls: renderControls, frameworks: renderFrameworks,
       risks: renderRisks, assets: renderAssets, reports: renderReports, about: renderAbout }[view] || renderDashboard)();
    $("#orgLabel").textContent = onList().map(function (f) { return f.short; }).join(" · ");
  }
  function setWidths(root) {
    $all("[data-w]", root).forEach(function (el) { el.style.width = el.getAttribute("data-w") + "%"; });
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
    var el = $("#view-dashboard");
    var iso = fwSummary("iso27001");
    var annex = D.iso27001.filter(function (c) { return c.type !== "clause"; });
    var applicable = annex.filter(function (c) { return ctlStatus(c.id) !== "na"; }).length;
    var impl = annex.filter(function (c) { return ctlStatus(c.id) === "impl"; }).length;
    var openRisks = S.risks.filter(function (r) { return r.status !== "Closed"; });
    var highRisks = openRisks.filter(function (r) { var l = riskLevel(riskScore(r)); return l === "high" || l === "critical"; }).length;
    var empty = !Object.keys(S.controls).length && !S.risks.length && !S.assets.length;

    var h = '<div class="view-head"><div><h1>' + (S.org ? esc(S.org) : "Dashboard") + '</h1>' +
      '<p>' + (S.scope ? esc(S.scope) : "Implementation status of ISO 27001 and coverage of each framework, based on what you record under Controls.") + '</p></div>' +
      '<div class="toolbar"><button class="btn ghost" id="editOrg">Organisation and scope</button></div></div>';
    if (empty) {
      h += '<div class="card fwnote"><strong>Start here.</strong> Set each ISO 27001 control status under <a href="#" data-goto="controls">Controls</a>; every framework view updates from it. ' +
        'Or <button class="btn small" id="loadDemo">load the demo company</button> to see a filled-in example. You can clear it any time under Reports &amp; data.</div>';
    }
    h += '<div class="grid g4">' +
      stat(Math.round(impl / (applicable || 1) * 100) + "%", "Annex A controls implemented (" + impl + " of " + applicable + " applicable)") +
      stat(annex.length - applicable, "Annex A controls marked not applicable") +
      stat(openRisks.length, "Open risks") +
      stat(highRisks, "Open high or critical risks") +
      '</div>';

    h += '<div class="grid g2" style-free><div class="card"><h2>Coverage by framework</h2><div class="cov">';
    onList().forEach(function (f) {
      var s = fwSummary(f.id), t = s.total - s.na || 1;
      h += '<span class="name">' + esc(f.short) + '</span>' + covBar(s) +
        '<span class="pct">' + Math.round((s.covered + s.partial * 0.5) / t * 100) + '%</span>';
    });
    h += '</div><div class="legend"><span><i class="b-ok"></i>Covered</span><span><i class="b-part"></i>Partial</span><span><i class="b-gap"></i>Gap</span><span>% counts partial as half</span></div></div>';

    // Top gaps
    var gaps = [];
    Object.keys(D.requirements).forEach(function (fw) {
      if (!on(fw)) return;
      D.requirements[fw].forEach(function (r) {
        if (reqCoverage(r.id).v === "gap") gaps.push({ fw: fw, r: r });
      });
    });
    h += '<div class="card"><h2>Open gaps (' + gaps.length + ')</h2>';
    if (!gaps.length) h += '<p class="muted">No gaps. Check the evidence before you believe it.</p>';
    else {
      h += '<ul class="maplist">';
      gaps.slice(0, 10).forEach(function (g) {
        h += '<li><span class="chip fw-' + g.fw + '">' + esc(FW[g.fw].short) + '</span> <span class="ref">' + esc(g.r.ref) + '</span>' + esc(g.r.name) + '</li>';
      });
      h += '</ul>' + (gaps.length > 10 ? '<p class="small muted">And ' + (gaps.length - 10) + ' more under Frameworks.</p>' : "");
    }
    h += '</div></div>';

    // KPIs + heat map
    h += '<div class="grid g2"><div class="card"><h2>KPIs</h2><div class="tablewrap"><table><thead><tr><th>KPI</th><th>Target</th><th>Actual</th><th class="hide-sm">As of</th></tr></thead><tbody>';
    D.kpis.forEach(function (k) {
      var v = S.kpis[k.id] || {};
      var val = v.value === "" || v.value == null ? "" : Number(v.value);
      var good = val === "" ? null : (k.unit === "count" ? val <= k.target : val >= k.target);
      h += '<tr><td>' + esc(k.name) + '<div class="chips">' + k.controls.map(function (c) { return '<button class="chip" data-ctl="' + esc(c) + '">' + esc(label(ISO[c])) + '</button>'; }).join("") + '</div></td>' +
        '<td>' + k.target + (k.unit === "%" ? "%" : "") + '</td>' +
        '<td><input type="number" class="kpi" data-kpi="' + k.id + '" value="' + esc(val) + '" aria-label="Actual value for ' + esc(k.name) + '" style-free> ' +
        (good === null ? "" : '<span class="pill ' + (good ? "s-impl" : "s-none") + '">' + (good ? "On target" : "Off target") + '</span>') + '</td>' +
        '<td class="hide-sm small muted">' + esc(v.date || "") + '</td></tr>';
    });
    h += '</tbody></table></div></div>';
    h += '<div class="card"><h2>Open risks by likelihood and impact</h2>' + heatMap() + '<p class="small muted">Count of open risks in each cell. Score = likelihood × impact (1-25).</p></div></div>';

    el.innerHTML = h.replace(/ style-free/g, "");
    setWidths(el);
    $all("input.kpi", el).forEach(function (inp) {
      inp.addEventListener("change", function () {
        S.kpis[inp.dataset.kpi] = { value: inp.value, date: today() }; save(); renderDashboard();
      });
    });
    var d = $("#loadDemo", el); if (d) d.addEventListener("click", loadDemo);
    $("#editOrg", el).addEventListener("click", editOrg);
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
      '<fieldset class="field fwpick"><legend>Frameworks in this project</legend>' +
      D.frameworks.map(function (f) {
        return '<label class="check"><input type="checkbox" value="' + f.id + '"' + (on(f.id) ? " checked" : "") + (f.id === "iso27001" ? " disabled" : "") + '> ' + esc(f.short) +
          (f.id === "iso27001" ? ' <span class="small muted">(always on: the anchor list)</span>' : "") + '</label>';
      }).join("") + '<p class="small muted">Only ISO 27001? Leave the others unticked. Only ISO 42001 or GDPR? Keep that one ticked and assess its requirements directly under Frameworks.</p></fieldset>' +
      '<button class="btn" id="saveOrg">Save</button>', function (body) {
        $("#saveOrg", body).addEventListener("click", function () {
          S.org = $("#fOrg", body).value.trim(); S.scope = $("#fScope", body).value.trim();
          $all(".fwpick input", body).forEach(function (cb) { S.enabled[cb.value] = cb.value === "iso27001" ? true : cb.checked; });
          var p = META.projects.filter(function (x) { return x.id === META.active; })[0];
          if (p && S.org) { p.name = S.org; saveMeta(); renderProjects(); }
          save(); closePanel(); render(current); toast("Saved");
        });
      });
  }

  /* ---------- Controls ---------- */
  var cf = { q: "", group: "", status: "", fw: "" };
  function renderControls() {
    var el = $("#view-controls");
    var groups = [];
    D.iso27001.forEach(function (c) { if (groups.indexOf(c.group) < 0) groups.push(c.group); });
    var h = '<div class="view-head"><div><h1>ISO/IEC 27001:2022 controls</h1>' +
      '<p>The anchor list. Record status, owner and evidence once; DORA, NIS2, GDPR, CBC and ISO 42001 coverage is calculated from it. Click a row for details and mappings.</p></div></div>' +
      '<div class="toolbar">' +
      '<input type="search" id="cQ" placeholder="Search number, name or owner" value="' + esc(cf.q) + '" aria-label="Search controls">' +
      '<select id="cG" aria-label="Filter by group"><option value="">All groups</option>' + groups.map(function (g) { return '<option' + (cf.group === g ? " selected" : "") + '>' + esc(g) + '</option>'; }).join("") + '</select>' +
      '<select id="cS" aria-label="Filter by status"><option value="">Any status</option>' + STATUS.map(function (s) { return '<option value="' + s.v + '"' + (cf.status === s.v ? " selected" : "") + '>' + s.t + '</option>'; }).join("") + '</select>' +
      '<select id="cF" aria-label="Filter by mapped framework"><option value="">Mapped to any framework</option>' + onList().filter(function (f) { return f.id !== "iso27001"; }).map(function (f) { return '<option value="' + f.id + '"' + (cf.fw === f.id ? " selected" : "") + '>Mapped to ' + esc(f.short) + '</option>'; }).join("") + '</select>' +
      '</div><div class="tablewrap"><table><thead><tr><th>No.</th><th>Name</th><th>Status</th><th class="hide-sm">Owner</th><th class="hide-sm">Maps to</th></tr></thead><tbody id="cBody"></tbody></table></div>';
    el.innerHTML = h;
    ["cQ", "cG", "cS", "cF"].forEach(function (id) {
      $("#" + id, el).addEventListener(id === "cQ" ? "input" : "change", function () {
        cf.q = $("#cQ", el).value; cf.group = $("#cG", el).value; cf.status = $("#cS", el).value; cf.fw = $("#cF", el).value; fillControls();
      });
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
      if (cf.fw && !maps.some(function (r) { return REQ[r] && REQ[r].fw === cf.fw; })) return;
      if (q && (label(c) + " " + c.name + " " + (rec.owner || "")).toLowerCase().indexOf(q) < 0) return;
      if (c.group !== lastGroup) { rows += '<tr class="grouprow"><td colspan="5">' + esc(c.group) + '</td></tr>'; lastGroup = c.group; }
      var fws = {}; maps.forEach(function (r) { if (REQ[r] && on(REQ[r].fw)) fws[REQ[r].fw] = 1; });
      rows += '<tr class="click" tabindex="0" data-ctl="' + esc(c.id) + '"><td class="id">' + esc(label(c)) + '</td><td>' + esc(c.name) + '</td>' +
        '<td><span class="pill s-' + st + '">' + statusText(st) + '</span></td><td class="hide-sm">' + esc(rec.owner || "") + '</td>' +
        '<td class="hide-sm"><div class="chips">' + Object.keys(fws).map(function (f) { return '<span class="chip fw-' + f + '">' + esc(FW[f].short) + '</span>'; }).join("") + '</div></td></tr>';
      n++;
    });
    $("#cBody").innerHTML = rows || '<tr><td colspan="5" class="empty">No controls match the filters.</td></tr>';
  }

  function openControl(id) {
    var c = ISO[id]; if (!c) return;
    var r = ctl(id);
    var maps = D.map[id] || [];
    var byFw = {};
    maps.forEach(function (rid) { if (REQ[rid] && on(REQ[rid].fw)) (byFw[REQ[rid].fw] = byFw[REQ[rid].fw] || []).push(REQ[rid].item); });
    var h = '<p class="small muted">' + esc(c.group) + '</p>' + (c.note ? '<div class="fwnote">' + esc(c.note) + '</div>' : "") +
      '<div class="row2"><div class="field"><label for="pStatus">Status</label><select id="pStatus">' + STATUS.filter(function (s) { return s.v !== "na"; }).map(function (s) { return '<option value="' + s.v + '"' + (r.status === s.v ? " selected" : "") + '>' + s.t + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="pApp">Applicable</label><select id="pApp"><option value="yes"' + (r.applicable !== false ? " selected" : "") + '>Yes</option><option value="no"' + (r.applicable === false ? " selected" : "") + '>No (excluded)</option></select></div></div>' +
      '<div class="field"><label for="pJust">Justification (for the Statement of Applicability)</label><textarea id="pJust" placeholder="Why it is included or excluded">' + esc(r.justification) + '</textarea></div>' +
      '<div class="row2"><div class="field"><label for="pOwner">Owner</label><input type="text" id="pOwner" value="' + esc(r.owner) + '"></div>' +
      '<div class="field"><label for="pRev">Last reviewed</label><input type="date" id="pRev" value="' + esc(r.reviewed) + '"></div></div>' +
      '<div class="field"><label for="pEv">Evidence (documents, records, links)</label><textarea id="pEv" placeholder="e.g. Access Control Policy v3, Q3 access review, ticket ref.">' + esc(r.evidence) + '</textarea></div>' +
      '<div class="field"><label for="pNotes">Notes</label><textarea id="pNotes">' + esc(r.notes) + '</textarea></div>' +
      '<button class="btn" id="pSave">Save</button>';
    if (TX[id]) h += '<p class="maphead">Your licensed text</p><div class="licensed">' + esc(TX[id]) + '</div>';
    h += '<p class="maphead">Mapped requirements</p>';
    if (!maps.length) h += '<p class="small muted">No direct mapping in v1.</p>';
    D.frameworks.forEach(function (f) {
      if (!byFw[f.id]) return;
      h += '<h3 class="small">' + esc(f.short) + '</h3><ul class="maplist">' + byFw[f.id].map(function (it) {
        return '<li><span class="ref">' + esc(it.ref || it.id) + '</span>' + esc(it.name) + (it.hint ? '<div class="small muted">' + esc(it.hint) + '</div>' : "") + '</li>';
      }).join("") + '</ul>';
    });
    openPanel(label(c) + " " + c.name, h, function (body) {
      $("#pSave", body).addEventListener("click", function () {
        r.status = $("#pStatus", body).value;
        r.applicable = $("#pApp", body).value === "yes";
        r.justification = $("#pJust", body).value.trim();
        r.owner = $("#pOwner", body).value.trim();
        r.reviewed = $("#pRev", body).value;
        r.evidence = $("#pEv", body).value.trim();
        r.notes = $("#pNotes", body).value.trim();
        save(); toast("Saved " + label(c)); closePanel(); render(current);
      });
    });
  }

  /* ---------- Frameworks ---------- */
  var activeFw = "dora", ff = { cov: "" };
  function renderFrameworks() {
    var el = $("#view-frameworks");
    var list = onList().filter(function (f) { return f.id !== "iso27001"; });
    if (!list.length) {
      el.innerHTML = '<div class="view-head"><div><h1>Framework view</h1><p>This project uses ISO 27001 only. Turn on DORA, NIS2, GDPR, CBC or ISO 42001 under Dashboard, Organisation and scope.</p></div></div>' +
        '<button class="btn" id="fwEnable">Choose frameworks</button>';
      $("#fwEnable", el).addEventListener("click", editOrg);
      return;
    }
    if (!on(activeFw) || activeFw === "iso27001") activeFw = list[0].id;
    var f = FW[activeFw];
    var items = D.requirements[activeFw];
    var sum = fwSummary(activeFw);
    var h = '<div class="view-head"><div><h1>Framework view</h1><p>Each requirement with the ISO 27001 items that support it. Coverage is calculated from control status unless you assess the requirement directly.</p></div></div>' +
      '<div class="fwtabs" role="group" aria-label="Choose framework">' + list.map(function (x) { return '<button data-fw="' + x.id + '" aria-pressed="' + (x.id === activeFw) + '">' + esc(x.short) + '</button>'; }).join("") + '</div>' +
      '<div class="fwnote"><strong>' + esc(f.name) + '.</strong> ' + esc(f.note) + ' <a href="' + esc(f.source) + '" target="_blank" rel="noopener">Source</a></div>' +
      '<div class="grid g4">' + stat(sum.covered, "Covered") + stat(sum.partial, "Partial") + stat(sum.gap, "Gap") + stat(sum.na, "Not applicable") + '</div>' +
      '<div class="toolbar" style-free><select id="fCov" aria-label="Filter by coverage"><option value="">All requirements</option>' +
      ["covered", "partial", "gap", "na"].map(function (v) { return '<option value="' + v + '"' + (ff.cov === v ? " selected" : "") + '>' + COVTXT[v] + '</option>'; }).join("") + '</select>' +
      '<button class="btn ghost" id="fExport">Export this gap report (CSV)</button></div>' +
      '<div class="tablewrap"><table><thead><tr><th>Ref.</th><th>Requirement</th><th>Coverage</th><th class="hide-sm">Supported by ISO 27001</th></tr></thead><tbody>';
    var last = "";
    items.forEach(function (it) {
      var cov = reqCoverage(it.id);
      if (ff.cov && cov.v !== ff.cov) return;
      if (it.group !== last) { h += '<tr class="grouprow"><td colspan="4">' + esc(it.group) + '</td></tr>'; last = it.group; }
      var sup = REV[it.id] || [];
      h += '<tr class="click" tabindex="0" data-req="' + esc(it.id) + '"><td class="id">' + esc(it.ref || it.id) + '</td><td>' + esc(it.name) +
        (it.hint ? '<div class="small muted">' + esc(it.hint) + '</div>' : "") + '</td>' +
        '<td><span class="pill s-' + cov.v + '">' + COVTXT[cov.v] + '</span>' + (cov.manual ? ' <span class="small muted">assessed</span>' : "") + (cov.none ? ' <span class="small muted">no ISO 27001 link</span>' : "") +
        (it.beyond && !cov.manual ? '<div class="beyond" title="' + esc(it.beyond) + '">+ regulatory specifics</div>' : "") + '</td>' +
        '<td class="hide-sm"><div class="chips">' + sup.map(function (s) { return '<button class="chip" data-ctl="' + esc(s) + '">' + esc(label(ISO[s])) + '</button>'; }).join("") + '</div></td></tr>';
    });
    h += '</tbody></table></div>';
    el.innerHTML = h.replace(/ style-free/g, "");
    $all(".fwtabs button", el).forEach(function (b) { b.addEventListener("click", function () { activeFw = b.dataset.fw; ff.cov = ""; renderFrameworks(); }); });
    $("#fCov", el).addEventListener("change", function () { ff.cov = this.value; renderFrameworks(); });
    $("#fExport", el).addEventListener("click", function () { exportGap(activeFw); });
  }
  function openReq(rid) {
    var R = REQ[rid]; if (!R) return;
    var it = R.item, o = S.reqs[rid] || {}, cov = reqCoverage(rid), sup = REV[rid] || [];
    var h = '<p class="small muted">' + esc(FW[R.fw].name) + '</p>' + (it.hint ? '<p>' + esc(it.hint) + '</p>' : "") +
      '<p>Calculated coverage: <span class="pill s-' + cov.v + '">' + COVTXT[cov.v] + '</span></p>' +
      (it.beyond ? '<div class="fwnote"><strong>Beyond ISO 27001:</strong> ' + esc(it.beyond) + ' ISO controls give evidence but do not cover this. Assess it directly.</div>' : "") +
      '<div class="field"><label for="rSt">Assess directly (overrides the calculation)</label><select id="rSt"><option value="">Use the calculation</option>' +
      ["covered", "partial", "gap", "na"].map(function (v) { return '<option value="' + v + '"' + (o.status === v ? " selected" : "") + '>' + COVTXT[v] + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="rNote">Assessment note or evidence</label><textarea id="rNote">' + esc(o.note || "") + '</textarea></div>' +
      '<button class="btn" id="rSave">Save</button>';
    if (TX[rid]) h += '<p class="maphead">Your text</p><div class="licensed">' + esc(TX[rid]) + '</div>';
    h += '<p class="maphead">Supported by ISO 27001</p>';
    if (!sup.length) h += '<p class="small muted">No ISO 27001 item maps to this requirement. Assess it directly.</p>';
    else h += '<ul class="maplist">' + sup.map(function (s) {
      var st = ctlStatus(s);
      return '<li><button class="chip" data-ctl="' + esc(s) + '">' + esc(label(ISO[s])) + '</button> ' + esc(ISO[s].name) + ' <span class="pill s-' + st + '">' + statusText(st) + '</span></li>';
    }).join("") + '</ul>';
    openPanel((it.ref || it.id) + " " + it.name, h, function (body) {
      $("#rSave", body).addEventListener("click", function () {
        var v = $("#rSt", body).value, n = $("#rNote", body).value.trim();
        if (!v && !n) delete S.reqs[rid]; else S.reqs[rid] = { status: v, note: n };
        save(); toast("Saved"); closePanel(); render(current);
      });
    });
  }

  /* ---------- Risks ---------- */
  function renderRisks() {
    var el = $("#view-risks");
    var rows = S.risks.slice().sort(function (a, b) { return riskScore(b) - riskScore(a); });
    var h = '<div class="view-head"><div><h1>Risk register</h1><p>Likelihood and impact on a 1-5 scale. Link each risk to the ISO 27001 controls that treat it.</p></div>' +
      '<div class="toolbar"><button class="btn" id="addRisk">Add risk</button></div></div>' +
      '<div class="tablewrap"><table><thead><tr><th>Risk</th><th>Score</th><th class="hide-sm">Asset</th><th class="hide-sm">Treatment</th><th class="hide-sm">Owner</th><th>Status</th></tr></thead><tbody>';
    if (!rows.length) h += '<tr><td colspan="6" class="empty">No risks yet.</td></tr>';
    rows.forEach(function (r) {
      var sc = riskScore(r), lv = riskLevel(sc), a = S.assets.filter(function (x) { return x.id === r.asset; })[0];
      h += '<tr class="click" tabindex="0" data-risk="' + esc(r.id) + '"><td>' + esc(r.title) + '<div class="small muted">' + esc(r.threat || "") + '</div></td>' +
        '<td><span class="pill lvl-' + lv + '">' + sc + ' ' + lv + '</span></td><td class="hide-sm">' + esc(a ? a.name : "") + '</td>' +
        '<td class="hide-sm">' + esc(r.treatment || "") + '</td><td class="hide-sm">' + esc(r.owner || "") + '</td><td>' + esc(r.status || "Open") + '</td></tr>';
    });
    h += '</tbody></table></div>';
    el.innerHTML = h;
    $("#addRisk", el).addEventListener("click", function () { openRisk(null); });
  }
  function opts(list, sel) { return list.map(function (v) { return '<option' + (String(v) === String(sel) ? " selected" : "") + '>' + esc(v) + '</option>'; }).join(""); }
  function openRisk(id) {
    var r = id ? S.risks.filter(function (x) { return x.id === id; })[0] : { id: uid(), title: "", threat: "", asset: "", likelihood: 3, impact: 3, treatment: "Mitigate", controls: "", owner: "", due: "", status: "Open" };
    var h = '<div class="field"><label for="kT">Risk title</label><input type="text" id="kT" value="' + esc(r.title) + '"></div>' +
      '<div class="field"><label for="kTh">Threat and vulnerability</label><textarea id="kTh">' + esc(r.threat) + '</textarea></div>' +
      '<div class="field"><label for="kA">Asset</label><select id="kA"><option value="">None</option>' + S.assets.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === r.asset ? " selected" : "") + '>' + esc(a.name) + '</option>'; }).join("") + '</select></div>' +
      '<div class="row2"><div class="field"><label for="kL">Likelihood (1-5)</label><select id="kL">' + opts([1, 2, 3, 4, 5], r.likelihood) + '</select></div>' +
      '<div class="field"><label for="kI">Impact (1-5)</label><select id="kI">' + opts([1, 2, 3, 4, 5], r.impact) + '</select></div></div>' +
      '<div class="row2"><div class="field"><label for="kTr">Treatment</label><select id="kTr">' + opts(["Mitigate", "Accept", "Transfer", "Avoid"], r.treatment) + '</select></div>' +
      '<div class="field"><label for="kS">Status</label><select id="kS">' + opts(["Open", "In treatment", "Closed"], r.status) + '</select></div></div>' +
      '<div class="field"><label for="kC">Treating controls (ISO 27001 numbers, comma separated)</label><input type="text" id="kC" value="' + esc(r.controls) + '" placeholder="A.5.15, A.8.5"></div>' +
      '<div class="row2"><div class="field"><label for="kO">Owner</label><input type="text" id="kO" value="' + esc(r.owner) + '"></div>' +
      '<div class="field"><label for="kD">Treatment due</label><input type="date" id="kD" value="' + esc(r.due) + '"></div></div>' +
      '<div class="toolbar"><button class="btn" id="kSave">Save</button>' + (id ? '<button class="btn danger" id="kDel">Delete</button>' : "") + '</div>';
    openPanel(id ? "Edit risk" : "New risk", h, function (body) {
      $("#kSave", body).addEventListener("click", function () {
        var t = $("#kT", body).value.trim(); if (!t) { toast("Give the risk a title"); return; }
        r.title = t; r.threat = $("#kTh", body).value.trim(); r.asset = $("#kA", body).value;
        r.likelihood = Number($("#kL", body).value); r.impact = Number($("#kI", body).value);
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
  function csv(rows) {
    return "﻿" + rows.map(function (r) {
      return r.map(function (v) {
        var s = String(v == null ? "" : v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;             // block formula injection in Excel
        return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\r\n");
  }
  function download(name, text, type) {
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
      rows.push([c.id, c.name, r.applicable === false ? "No" : "Yes", r.justification || "", statusText(ctlStatus(c.id)), r.owner || "", r.evidence || "", r.reviewed || ""]);
    });
    download("statement-of-applicability-" + stamp() + ".csv", csv(rows));
  }
  function exportGap(fw) {
    var rows = [["Framework", "Reference", "Requirement", "Coverage", "Assessed directly", "Supporting ISO 27001 items", "Their status", "Note", "Beyond ISO 27001"]];
    D.requirements[fw].forEach(function (it) {
      var cov = reqCoverage(it.id), sup = REV[it.id] || [], o = S.reqs[it.id] || {};
      rows.push([FW[fw].short, it.ref || it.id, it.name, COVTXT[cov.v], cov.manual ? "Yes" : "No",
        sup.map(function (s) { return label(ISO[s]); }).join("; "), sup.map(function (s) { return label(ISO[s]) + " " + statusText(ctlStatus(s)); }).join("; "), o.note || "", it.beyond || ""]);
    });
    download("gap-report-" + fw + "-" + stamp() + ".csv", csv(rows));
  }
  function exportRisks() {
    var rows = [["Risk", "Threat", "Asset", "Likelihood", "Impact", "Score", "Level", "Treatment", "Treating controls", "Owner", "Due", "Status"]];
    S.risks.forEach(function (r) {
      var a = S.assets.filter(function (x) { return x.id === r.asset; })[0], sc = riskScore(r);
      rows.push([r.title, r.threat, a ? a.name : "", r.likelihood, r.impact, sc, riskLevel(sc), r.treatment, r.controls, r.owner, r.due, r.status]);
    });
    download("risk-register-" + stamp() + ".csv", csv(rows));
  }
  function exportMapping() {
    var rows = [["ISO 27001", "ISO 27001 name", "Framework", "Reference", "Requirement"]];
    D.iso27001.forEach(function (c) {
      (D.map[c.id] || []).forEach(function (rid) {
        var R = REQ[rid]; if (!R || !on(R.fw)) return;
        rows.push([label(c), c.name, FW[R.fw].short, R.item.ref || R.item.id, R.item.name]);
      });
    });
    download("mapping-iso27001-eu-" + D.version + ".csv", csv(rows));
  }
  function renderReports() {
    var el = $("#view-reports");
    var h = '<div class="view-head"><div><h1>Reports and data</h1><p>Exports open in Excel. Everything you enter lives only in this browser, so keep a backup.</p></div></div>' +
      '<div class="grid g2">' +
      '<div class="card"><h2>Reports</h2><p class="small muted">CSV files with a UTF-8 marker so Greek and accented text opens correctly in Excel.</p><div class="toolbar">' +
      '<button class="btn" id="xSoA">Statement of Applicability</button><button class="btn ghost" id="xRisk">Risk register</button><button class="btn ghost" id="xMap">Full mapping table</button></div>' +
      '<p class="small">Gap report per framework:</p><div class="toolbar">' + onList().filter(function (f) { return f.id !== "iso27001"; }).map(function (f) { return '<button class="btn ghost small" data-gap="' + f.id + '">' + esc(f.short) + '</button>'; }).join("") + '</div></div>' +
      '<div class="card"><h2>Backup and restore</h2><p class="small muted">The backup holds your statuses, notes, risks, assets and KPIs. It does not include imported standard texts.</p><div class="toolbar">' +
      '<button class="btn" id="xBackup">Download backup (JSON)</button><label class="btn ghost" for="iBackup">Restore from backup</label><input type="file" id="iBackup" accept="application/json,.json" hidden></div>' +
      '<p class="small muted">' + (S.savedAt ? "Last restore or demo load: " + esc(S.savedAt) : "") + '</p></div>' +
      '<div class="card"><h2>Your licensed standard texts (optional)</h2><p class="small">If you hold a licence for ISO 27001 or ISO 42001, you can load the control texts from your own JSON file to see them next to each control. ' +
      'They stay in this browser only and are never part of exports or the public tool. Format: <code>{"A.5.1": "text", "A.5.2": "text"}</code>. Keys can also be requirement ids such as <code>DORA-9</code>.</p>' +
      '<div class="toolbar"><label class="btn ghost" for="iTexts">Load texts file</label><input type="file" id="iTexts" accept="application/json,.json" hidden>' +
      '<button class="btn danger" id="xTexts">Remove loaded texts</button></div><p class="small muted">' + Object.keys(TX).length + ' texts loaded.</p></div>' +
      '<div class="card"><h2>Projects</h2><p class="small">Keep separate workspaces, for example one per organisation or per certification scope. Each has its own frameworks, controls, risks and assets. Switch with the selector at the top.</p>' +
      '<ul class="maplist">' + META.projects.map(function (p) {
        return '<li><strong>' + esc(p.name) + '</strong>' + (p.id === META.active ? ' <span class="pill s-impl">open</span>' : ' <button class="btn ghost small" data-popen="' + esc(p.id) + '">Open</button>') +
          ' <button class="btn ghost small" data-pren="' + esc(p.id) + '">Rename</button>' + (META.projects.length > 1 ? ' <button class="btn danger small" data-pdel="' + esc(p.id) + '">Delete</button>' : "") + '</li>';
      }).join("") + '</ul><div class="toolbar"><input type="text" id="pNew" placeholder="New project name" aria-label="New project name"><button class="btn" id="pAdd">Add project</button><button class="btn ghost" id="pDup">Duplicate current</button></div></div>' +
      '<div class="card"><h2>Start over</h2><p class="small">Load a fictional demo company to explore the tool, or clear everything.</p><div class="toolbar">' +
      '<button class="btn ghost" id="xDemo">Load demo company</button><button class="btn danger" id="xReset">Clear all my data</button></div></div>' +
      '</div>';
    el.innerHTML = h;
    $("#xSoA", el).addEventListener("click", exportSoA);
    $("#xRisk", el).addEventListener("click", exportRisks);
    $("#xMap", el).addEventListener("click", exportMapping);
    $all("[data-gap]", el).forEach(function (b) { b.addEventListener("click", function () { exportGap(b.dataset.gap); }); });
    $("#xBackup", el).addEventListener("click", function () {
      download("eu-grc-workbench-backup-" + stamp() + ".json", JSON.stringify({ app: "eu-grc-workbench", dataVersion: D.version, exported: new Date().toISOString(), state: S }, null, 2), "application/json");
    });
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
    function addProject(name, state) {
      var id = uid(); META.projects.push({ id: id, name: name });
      try { localStorage.setItem(pKey(id), JSON.stringify(state)); } catch (e) { toast("Could not save in this browser"); return; }
      saveMeta(); switchProject(id); toast("Project created");
    }
    $("#pAdd", el).addEventListener("click", function () {
      var n = $("#pNew", el).value.trim(); if (!n) { toast("Give the project a name"); return; }
      var st = blank(); st.org = n; addProject(n, st);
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
    var st = obj && obj.state ? obj.state : obj;
    if (!st || typeof st !== "object" || !st.controls) { toast("Not a workbench backup"); return; }
    if (!confirm("Replace your current data with this backup?")) return;
    var n = blank();
    n.org = String(st.org || ""); n.scope = String(st.scope || "");
    n.controls = st.controls && typeof st.controls === "object" ? st.controls : {};
    n.reqs = st.reqs && typeof st.reqs === "object" ? st.reqs : {};
    n.kpis = st.kpis && typeof st.kpis === "object" ? st.kpis : {};
    n.risks = Array.isArray(st.risks) ? st.risks : [];
    n.assets = Array.isArray(st.assets) ? st.assets : [];
    n.enabled = st.enabled && typeof st.enabled === "object" ? st.enabled : allOn();
    n.savedAt = new Date().toISOString().slice(0, 16).replace("T", " ");
    S = normalize(n); save(); render(current); toast("Backup restored");
  }

  /* ---------- Demo data (fictional company) ---------- */
  function loadDemo() {
    if ((Object.keys(S.controls).length || S.risks.length || S.assets.length) && !confirm("Replace the data of this project with the demo company? Tip: create a separate project for the demo under Reports & data.")) return;
    var n = blank();
    n.org = "Demo: Aegean Pay Ltd (fictional)";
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
      { id: uid(), title: "Cloud provider outage beyond RTO", threat: "Single-region deployment; concentration on one provider", asset: a3, likelihood: 2, impact: 5, treatment: "Mitigate", controls: "A.5.30, A.8.14, A.5.23", owner: "Head of IT", due: "2027-06-30", status: "Open" },
      { id: uid(), title: "Unauthorised access to customer PII", threat: "Excessive access rights not reviewed", asset: a2, likelihood: 3, impact: 4, treatment: "Mitigate", controls: "A.5.18, A.8.2, A.8.3", owner: "DPO", due: "2027-01-31", status: "In treatment" },
      { id: uid(), title: "Major incident not reported on time", threat: "Classification criteria unclear to on-call staff", asset: "", likelihood: 2, impact: 4, treatment: "Mitigate", controls: "A.5.25, A.5.26", owner: "CISO", due: "2026-12-31", status: "Open" },
      { id: uid(), title: "Lost laptop with local data", threat: "Unencrypted local copies", asset: a4, likelihood: 3, impact: 2, treatment: "Mitigate", controls: "A.8.1, A.8.24", owner: "IT Operations", due: "2026-12-15", status: "Closed" }
    ];
    n.kpis = { K1: { value: 88, date: "2026-11-01" }, K2: { value: 97, date: "2026-11-01" }, K3: { value: 100, date: "2026-10-01" }, K4: { value: 75, date: "2026-10-01" }, K5: { value: 60, date: "2026-11-01" }, K6: { value: 100, date: "2026-11-01" }, K7: { value: 1, date: "2026-11-01" }, K8: { value: 92, date: "2026-11-01" } };
    n.reqs["DORA-26"] = { status: "na", note: "Not identified for TLPT by the competent authority (demo)." };
    n.savedAt = "demo data";
    S = normalize(n); save(); render(current); toast("Demo company loaded");
  }

  /* ---------- About ---------- */
  function renderAbout() {
    var el = $("#view-about");
    var counts = D.frameworks.map(function (f) {
      var n = f.id === "iso27001" ? D.iso27001.length : D.requirements[f.id].length;
      var links = f.id === "iso27001" ? Object.keys(D.map).reduce(function (s, k) { return s + D.map[k].length; }, 0) : Object.keys(REV).filter(function (r) { return REQ[r].fw === f.id; }).length;
      return '<tr><td>' + esc(f.name) + '</td><td>' + n + '</td><td>' + (f.id === "iso27001" ? links + " links in total" : links + " mapped") + '</td><td><a href="' + esc(f.source) + '" target="_blank" rel="noopener">Source</a></td></tr>';
    }).join("");
    el.innerHTML = '<div class="prose"><h1>About this workbench</h1>' +
      '<p>A free, practical GRC tool for organisations in the EU, built around ISO/IEC 27001:2022 and mapped to DORA, NIS2, the GDPR, the Central Bank of Cyprus governance directive and ISO/IEC 42001:2023. ' +
      'You record each control once; the coverage of every other framework follows.</p>' +
      '<h2>How it works</h2><ul>' +
      '<li><strong>One anchor.</strong> ISO 27001 clauses 4-10 and the 93 Annex A controls. Each links to the requirements it supports in the other frameworks.</li>' +
      '<li><strong>Calculated coverage.</strong> A requirement is covered when all linked, applicable ISO items are implemented, partial when some are started, a gap when none are. Requirements with no ISO 27001 equivalent (for example AI impact assessment in ISO 42001) need a direct assessment.</li>' +
      '<li><strong>Your data stays here.</strong> No server, no account, no tracking. Data is stored in this browser; use Reports &amp; data to back it up or move it.</li>' +
      '<li><strong>Exports.</strong> Statement of Applicability, gap report per framework, risk register and the full mapping table as CSV files for Excel.</li></ul>' +
      '<h2>Content and licensing</h2><ul>' +
      '<li>ISO/IEC standards are copyrighted. This tool shows only clause and control numbers with their short names, never the control text or guidance. You can load texts from your own licensed copy; they stay in your browser.</li>' +
      '<li>EU legal acts are referenced with article numbers and official headings from EUR-Lex. Short explanatory notes are our own words.</li>' +
      '<li>The CBC entries summarise ICT-relevant paragraphs of the Directive on the Internal Governance of Credit Institutions (2021, consolidated up to 2026). They are not an official translation.</li>' +
      '<li>ISO 42001 entries are listed for verification against your copy of the standard.</li></ul>' +
      '<h2>Method and limits</h2><p>Mappings are made at article level by professional judgement. A link means that implementing the ISO item contributes evidence for the requirement, not that it satisfies it in full. ' +
      'DORA and the CBC directive contain obligations with no ISO equivalent (for example regulatory reporting timelines, register of information, notification before material outsourcing); treat them as such. This tool is not legal advice or an audit opinion.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Framework</th><th>Items</th><th>Links</th><th>Source</th></tr></thead><tbody>' + counts + '</tbody></table></div>' +
      '<h2>Keeping up to date</h2><p>Every Monday a script checks EUR-Lex and iso.org for new amendments, corrigenda, consolidated versions or editions of each source, and the Central Bank of Cyprus announcements for new directives and circulars. ' +
      'When something changes, an issue is opened on GitHub for review and the mappings are updated by hand: a new amendment has to be read before a mapping can be trusted. Reference data updates reach you the next time you open the page; your own data is not touched.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Source</th><th>Status</th><th class="hide-sm">Last change seen</th><th class="hide-sm">Detail</th></tr></thead><tbody>' +
      (SRC.items || []).map(function (s) {
        var cls = { unchanged: "s-impl", baseline: "s-impl", changed: "s-prog", unreachable: "s-none", manual: "s-na", pending: "s-na" }[s.status] || "s-na";
        return '<tr><td><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a></td><td><span class="pill ' + cls + '">' + esc(s.status) + '</span></td>' +
          '<td class="hide-sm small">' + esc(s.lastChanged || "-") + '</td><td class="hide-sm small muted">' + esc(s.detail || "") + '</td></tr>';
      }).join("") + '</tbody></table></div><p class="small muted">Last check: ' + esc(SRC.lastRun || "not yet run") + '. Changelog: ' +
      D.changelog.map(function (c) { return esc(c.version) + " (" + esc(c.date) + ")"; }).join(", ") + '.</p>' +
      '<h2>Credits</h2><p>Built by <a href="https://iakovosellinas.github.io" target="_blank" rel="noopener">Iakovos Ellinas</a>. Written from scratch; ideas were drawn from open-source GRC projects including CtrlMap (cross-framework views), Cycorgi (risk and asset registers) and Gapps (control tracking). Data version ' + esc(D.version) + ', updated ' + esc(D.updated) + '.</p>' +
      '<p class="small muted">Code: MIT licence. Mapping data: CC BY 4.0. Suggestions and corrections are welcome through the contact form on the website.</p></div>';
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

  /* ---------- Global events ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target;
    var nav = t.closest(".tabs button"); if (nav) { go(nav.dataset.view); return; }
    var gto = t.closest("[data-goto]"); if (gto) { e.preventDefault(); go(gto.dataset.goto); return; }
    var chip = t.closest("[data-ctl]"); if (chip) { e.stopPropagation(); openControl(chip.dataset.ctl); return; }
    var rq = t.closest("[data-req]"); if (rq) { openReq(rq.dataset.req); return; }
    var rk = t.closest("[data-risk]"); if (rk) { openRisk(rk.dataset.risk); return; }
    var as = t.closest("[data-asset]"); if (as) { openAsset(as.dataset.asset); return; }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closePanel();
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("tr.click")) { e.preventDefault(); e.target.click(); }
  });
  $("#panelClose").addEventListener("click", closePanel);

  renderProjects();
  $("#projSel").addEventListener("change", function () { switchProject(this.value); toast("Opened " + projName()); });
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
  try { history.scrollRestoration = "manual"; } catch (e) { /* ignore */ }
  var start = (location.hash || "").replace("#", "");
  go(["dashboard", "controls", "frameworks", "risks", "assets", "reports", "about"].indexOf(start) >= 0 ? start : "dashboard");
  window.addEventListener("load", function () { window.scrollTo(0, 0); });
})();
