#!/usr/bin/env node
/* EU GRC Workbench by Iakovos Ellinas. © 2026 Iakovos Ellinas. SPDX-License-Identifier: AGPL-3.0-only. See NOTICE.md.
 *
 * Builds the free crosswalk NIST AI RMF 1.0 <-> ISO/IEC 42001:2023 <-> EU AI Act from data.js.
 * Output: crosswalk/index.html (readable, printable page) and crosswalk/*.csv (one row per link).
 * The crosswalk is generated, never edited by hand: change the mappings in data.js, then run
 *   node tools/build_crosswalk.js
 * Sources used from data.js: requirements.nistrmf, requirements.iso42001, requirements.aiact,
 * map42 (ISO 42001 element -> AI Act / AI RMF) and xlinks (direct AI Act <-> AI RMF links).
 */
"use strict";
var fs = require("fs"), path = require("path");
var root = path.join(__dirname, "..");
global.window = {};
require(path.join(root, "data.js"));
var D = global.window.GRC_DATA;

var RMF = D.requirements.nistrmf, ISO = {}, AIA = {};
D.requirements.iso42001.forEach(function (r) { ISO[r.id] = r; });
D.requirements.aiact.forEach(function (r) { AIA[r.id] = r; });
var fwById = {}; D.frameworks.forEach(function (f) { fwById[f.id] = f; });

/* ISO 42001 -> RMF (inverse of map42) */
var isoFor = {};
Object.keys(D.map42).forEach(function (iso) {
  D.map42[iso].forEach(function (t) { if (/^RMF-/.test(t)) (isoFor[t] = isoFor[t] || []).push(iso); });
});
/* Direct AI Act <-> RMF links */
var aiaFor = {};
D.xlinks.forEach(function (x) {
  var a = x[0], b = x[1];
  if (/^AIA-/.test(b) && /^RMF-/.test(a)) { var t = a; a = b; b = t; }
  if (/^AIA-/.test(a) && /^RMF-/.test(b)) (aiaFor[b] = aiaFor[b] || []).push({ id: a, full: x[2] === "full" && x[3] === "full", why: x[4] });
});

function isoKey(id) { /* sort clauses before Annex A, then numerically */
  var r = ISO[id].ref.replace(/^Cl\.\s*/, ""), a = /^A\./.test(r) ? 1 : 0;
  return [a].concat(r.replace(/^A\./, "").split(".").map(function (n) { return parseInt(n, 10) || 0; }));
}
function cmp(x, y) { for (var i = 0; i < Math.max(x.length, y.length); i++) { var d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; }
function aiaKey(id) { var m = /Art\.\s*(\d+)([a-z]?)/.exec(AIA[id].ref) || [0, 999, ""]; return [parseInt(m[1], 10), m[2] ? m[2].charCodeAt(0) : 0]; }
function uniq(a) { return a.filter(function (v, i) { return a.indexOf(v) === i; }); }

var FUNCS = ["GOVERN", "MAP", "MEASURE", "MANAGE"];
var rows = RMF.map(function (r) {
  var iso = uniq(isoFor[r.id] || []).sort(function (a, b) { return cmp(isoKey(a), isoKey(b)); });
  var seen = {}, aia = (aiaFor[r.id] || []).filter(function (l) { if (seen[l.id]) return false; seen[l.id] = 1; return true; })
    .sort(function (a, b) { return cmp(aiaKey(a.id), aiaKey(b.id)); });
  return { r: r, fn: r.ref.split(" ")[0], iso: iso, aia: aia };
});

var stats = {
  sub: rows.length,
  withIso: rows.filter(function (x) { return x.iso.length; }).length,
  withAia: rows.filter(function (x) { return x.aia.length; }).length,
  isoLinks: rows.reduce(function (s, x) { return s + x.iso.length; }, 0),
  aiaLinks: rows.reduce(function (s, x) { return s + x.aia.length; }, 0),
  isoEls: uniq([].concat.apply([], rows.map(function (x) { return x.iso; }))).length,
  aiaArts: uniq([].concat.apply([], rows.map(function (x) { return x.aia.map(function (l) { return l.id; }); }))).length
};

/* ---------- CSV (one row per link) ---------- */
function csvCell(v) { v = String(v == null ? "" : v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
var csv = [["nist_ai_rmf_subcategory", "nist_ai_rmf_function", "nist_ai_rmf_text", "target_framework", "target_reference", "target_title", "relationship", "rationale"]];
rows.forEach(function (x) {
  var base = [x.r.ref, x.fn, x.r.desc];
  if (!x.iso.length && !x.aia.length) csv.push(base.concat(["", "", "", "no direct link", x.r.beyond || ""]));
  x.iso.forEach(function (id) {
    csv.push(base.concat(["ISO/IEC 42001:2023", ISO[id].ref.replace(/^Cl\.\s*/, "Clause "), ISO[id].name, "supports (partial)", ""]));
  });
  x.aia.forEach(function (l) {
    csv.push(base.concat(["EU AI Act (Regulation (EU) 2024/1689)", AIA[l.id].ref, AIA[l.id].name, l.full ? "equivalent" : "related (partial)", l.why]));
  });
});
var csvName = "eu-ai-act-iso42001-nist-ai-rmf-crosswalk.csv";
var csvText = "\ufeff" + csv.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";

/* ---------- HTML ---------- */
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
var aiaFw = fwById.aiact, rmfFw = fwById.nistrmf;
var FN_DESC = {
  GOVERN: "Culture, policies, roles and accountability for AI risk.",
  MAP: "Context, intended purpose, and the risks and impacts of each AI system.",
  MEASURE: "Testing, evaluation and tracking of AI risks and trustworthiness.",
  MANAGE: "Prioritising, treating, monitoring and responding to AI risks."
};

var body = FUNCS.map(function (fn) {
  var fr = rows.filter(function (x) { return x.fn === fn; });
  return '<section class="fn" id="' + fn.toLowerCase() + '">\n<h2>' + fn + ' <span class="cnt">' + fr.length + ' subcategories</span></h2>\n<p class="muted">' + esc(FN_DESC[fn]) + '</p>\n' +
    '<div class="tw"><table>\n<thead><tr><th scope="col" class="c1">NIST AI RMF 1.0</th><th scope="col" class="c2">ISO/IEC 42001:2023</th><th scope="col" class="c3">EU AI Act</th></tr></thead>\n<tbody>\n' +
    fr.map(function (x) {
      var iso = x.iso.length ? '<ul>' + x.iso.map(function (id) { return '<li><b>' + esc(ISO[id].ref.replace(/^Cl\.\s*/, "Clause ")) + '</b> ' + esc(ISO[id].name) + '</li>'; }).join("") + '</ul>' : '<span class="none">No direct link</span>';
      var aia = x.aia.length ? '<ul>' + x.aia.map(function (l) { return '<li><b>' + esc(AIA[l.id].ref) + '</b> ' + esc(AIA[l.id].name) + '<span class="why">' + esc(l.why) + '</span></li>'; }).join("") + '</ul>' : '<span class="none">No direct link</span>';
      return '<tr id="' + esc(x.r.ref.replace(/\s+/g, "-").toLowerCase()) + '"><th scope="row" class="c1"><span class="ref">' + esc(x.r.ref) + '</span><span class="txt">' + esc(x.r.desc) + '</span>' +
        (x.r.beyond ? '<span class="note">' + esc(x.r.beyond) + '</span>' : "") + '</th><td class="c2" data-l="ISO/IEC 42001">' + iso + '</td><td class="c3" data-l="EU AI Act">' + aia + '</td></tr>';
    }).join("\n") + '\n</tbody></table></div>\n</section>';
}).join("\n");

var html = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<title>Crosswalk: NIST AI RMF 1.0, ISO/IEC 42001 and the EU AI Act | EU GRC Workbench</title>\n' +
'<meta name="description" content="Free crosswalk of the 72 NIST AI RMF 1.0 subcategories to ISO/IEC 42001:2023 clauses and Annex A controls and to the articles of the EU AI Act (Regulation (EU) 2024/1689). Downloadable CSV.">\n' +
'<meta name="author" content="Iakovos Ellinas">\n' +
'<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'none\'; style-src \'self\'; img-src \'self\' data:; connect-src \'none\'; object-src \'none\'; base-uri \'self\'; form-action \'none\'">\n' +
'<meta name="referrer" content="no-referrer">\n<link rel="stylesheet" href="crosswalk.css?v=1">\n' +
'<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 32 32\'%3E%3Crect width=\'32\' height=\'32\' rx=\'6\' fill=\'%230f2440\'/%3E%3Cpath d=\'M9 10h14M9 16h14M9 22h9\' stroke=\'%23c9a55a\' stroke-width=\'2.6\' stroke-linecap=\'round\'/%3E%3C/svg%3E">\n' +
'</head>\n<body>\n<a class="skip" href="#main">Skip to content</a>\n' +
'<header class="top"><div class="in"><a class="brand" href="../"><span class="mark" aria-hidden="true">EU</span><span><strong>EU GRC Workbench</strong><span class="sub">Crosswalk</span></span></a>' +
'<a class="btn" href="' + csvName + '" download>Download CSV</a></div></header>\n' +
'<main id="main" class="in">\n' +
'<h1>NIST AI RMF 1.0 to ISO/IEC 42001:2023 and the EU AI Act</h1>\n' +
'<p class="lead">A free crosswalk of the 72 subcategories of the NIST AI Risk Management Framework 1.0 Core to the clauses and Annex A controls of ISO/IEC 42001:2023 and to the articles of the EU AI Act. It helps organisations that already use one of the three reuse their work for the others.</p>\n' +
'<dl class="facts">' +
'<div><dt>Subcategories</dt><dd>' + stats.sub + '</dd></div>' +
'<div><dt>Linked to ISO/IEC 42001</dt><dd>' + stats.withIso + ' <span>(' + stats.isoLinks + ' links, ' + stats.isoEls + ' clauses and controls)</span></dd></div>' +
'<div><dt>Linked to the EU AI Act</dt><dd>' + stats.withAia + ' <span>(' + stats.aiaLinks + ' links, ' + stats.aiaArts + ' articles)</span></dd></div>' +
'<div><dt>Version</dt><dd>' + esc(D.version) + ' <span>(' + esc(D.updated) + ')</span></dd></div>' +
'</dl>\n' +
'<nav class="jump" aria-label="Functions">' + FUNCS.map(function (f) { return '<a href="#' + f.toLowerCase() + '">' + f + '</a>'; }).join("") + '<a href="#method">Method and sources</a></nav>\n' +
'<section class="how"><h2>How to read it</h2><ul>' +
'<li><b>Supports (partial)</b>: work done for the ISO/IEC 42001 clause or control gives evidence towards the NIST outcome. It rarely covers all of it.</li>' +
'<li><b>Related (partial)</b>: the EU AI Act article and the NIST outcome address the same topic, shown in grey. The Act is binding and usually asks for more, per AI system and per role (provider, deployer and others).</li>' +
'<li><b>No direct link</b>: we found no link close enough to be useful. We do not stretch links to fill gaps.</li>' +
'<li>Notes in gold are points where one framework asks for more than the others.</li>' +
'</ul></section>\n' +
body + '\n' +
'<section class="method" id="method"><h2>Method and sources</h2><ul>' +
'<li><b>NIST AI RMF 1.0</b> (NIST AI 100-1): subcategory text as published by NIST in the <a href="' + esc(rmfFw.source) + '" rel="noopener">AI RMF Core</a>, a U.S. Government work. NIST published an initial public draft of the next version on 9 December 2026; this crosswalk stays on version 1.0 until the final text is published.</li>' +
'<li><b>ISO/IEC 42001:2023</b>: clause and control numbers with their short titles, for identification only. No text of the standard is reproduced. Buy the standard from <a href="https://www.iso.org/standard/42001" rel="noopener">ISO</a> or your national standards body.</li>' +
'<li><b>EU AI Act</b>: official article headings of the <a href="' + esc(aiaFw.source) + '" rel="noopener">consolidated text of 27 July 2026</a> on EUR-Lex, which includes Regulation (EU) 2026/1744. Which articles apply depends on your role and the risk class of each AI system.</li>' +
'<li>The links are the author\'s own professional judgement, built for the <a href="../">EU GRC Workbench</a>, where the same data drives the gap assessment. They are <b>indicative</b>: a starting point for your own analysis, not legal advice and not an audit opinion.</li>' +
'<li>Links are checked against the source texts before each release. If you find an error, please open an issue on <a href="https://github.com/iakovosellinas/eu-grc-workbench/issues" rel="noopener">GitHub</a>.</li>' +
'</ul></section>\n' +
'<section class="lic"><h2>Licence</h2><p>The crosswalk (links, short labels and notes) is licensed under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" rel="noopener">CC BY-NC-SA 4.0</a>: free to use, share and adapt for non-commercial purposes, including inside your own organisation, with credit to "EU GRC Workbench by Iakovos Ellinas". The NIST text is in the public domain in the United States. See <a href="https://github.com/iakovosellinas/eu-grc-workbench/blob/main/NOTICE.md" rel="noopener">NOTICE.md</a>.</p>' +
'<p class="muted">Not affiliated with or endorsed by NIST, ISO, IEC or the European Commission.</p></section>\n' +
'</main>\n<footer class="foot"><div class="in">EU GRC Workbench by <a href="https://iakovosellinas.github.io" rel="noopener">Iakovos Ellinas</a> · © 2026 · Data CC BY-NC-SA 4.0 · Generated from data.js ' + esc(D.version) + '</div></footer>\n' +
'</body>\n</html>\n';

var out = path.join(root, "crosswalk");
if (!fs.existsSync(out)) fs.mkdirSync(out);
fs.writeFileSync(path.join(out, "index.html"), html);
fs.writeFileSync(path.join(out, csvName), csvText);
console.log("crosswalk built:", JSON.stringify(stats), "csv rows:", csv.length - 1);
