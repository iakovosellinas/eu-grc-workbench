#!/usr/bin/env python3
"""
Weekly source monitor for the EU GRC Workbench.

For each source in sources.js it builds a fingerprint of what is currently
published (EU acts: amending acts, corrigenda and consolidated versions on
EUR-Lex; ISO standards: editions, amendments and status on iso.org; NIST AI RMF:
the text of every Core subcategory on airc.nist.gov and the revision news on nist.gov;
NIST CSF 2.0: the version and the text of every subcategory in the official NIST OSCAL
catalog, and the revision news on nist.gov).
When a fingerprint changes, the source is marked "changed" and listed in
changes.md so the GitHub workflow can open an issue for review.

Mappings are never changed automatically: a new amendment needs a human
to read it and decide whether the mapping still holds.

Standard library only. Usage: python3 tools/check_sources.py [path/to/sources.js]
"""
import datetime as dt
import json
import os
import re
import sys
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (compatible; eu-grc-workbench-source-monitor; +https://github.com/iakovosellinas/eu-grc-workbench)"
SPARQL = "https://publications.europa.eu/webapi/rdf/sparql"
PREFIX = "window.GRC_SOURCES = "
FAIL_LIMIT = 3


def http_get(url, accept="text/html", timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept, "Accept-Language": "en"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def read_sources(path):
    text = open(path, encoding="utf-8").read()
    start = text.index(PREFIX) + len(PREFIX)
    body = text[start:].strip()
    if body.endswith(";"):
        body = body[:-1]
    head = text[:text.index(PREFIX)]
    return head, json.loads(body)


def write_sources(path, head, data):
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + PREFIX + json.dumps(data, indent=2, ensure_ascii=False) + ";\n")


# ---------- EU acts ----------

def eu_sparql(celex, get=http_get):
    """Acts that amend or correct the act, and its consolidated versions, from the Cellar."""
    q = """
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT DISTINCT ?rel ?id WHERE {
  ?act cdm:resource_legal_id_celex ?c . FILTER(str(?c) = "%s")
  {
    ?w cdm:resource_legal_amends_resource_legal ?act . ?w cdm:resource_legal_id_celex ?id . BIND("amended-by" AS ?rel)
  } UNION {
    ?w cdm:resource_legal_corrects_resource_legal ?act . ?w cdm:resource_legal_id_celex ?id . BIND("corrected-by" AS ?rel)
  } UNION {
    ?w cdm:act_consolidated_consolidates_resource_legal ?act . ?w cdm:act_consolidated_id_celex ?id . BIND("consolidated" AS ?rel)
  }
}""" % celex
    url = SPARQL + "?" + urllib.parse.urlencode({"query": q, "format": "application/sparql-results+json"})
    data = json.loads(get(url, accept="application/sparql-results+json"))
    rows = data.get("results", {}).get("bindings", [])
    return sorted({"%s:%s" % (r["rel"]["value"], r["id"]["value"]) for r in rows})


def eu_html(celex, get=http_get):
    """Fallback: consolidated-version identifiers and amending acts listed on the EUR-Lex 'ALL' page."""
    html = get("https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:" + celex)
    if "CELEX" not in html and celex not in html:
        raise ValueError("unexpected page (possibly a bot check)")
    base = celex[1:]                                      # e.g. 2022R2554
    found = set()
    for m in re.findall(r"0%s-(\d{8})" % re.escape(base), html):
        found.add("consolidated:0%s-%s" % (base, m))
    for m in re.findall(r"\b3(\d{4}[RLD]\d{4})\b", html):
        if m != base:
            found.add("related:3" + m)
    status = "no-longer-in-force" if re.search(r"No longer in force", html, re.I) else "in-force" if re.search(r"\bIn force\b", html) else "status-unknown"
    found.add("status:" + status)
    return sorted(found)


def check_eu(item, get=http_get):
    errors = []
    for fn in (eu_sparql, eu_html):
        try:
            fp = fn(item["celex"], get)
            if fp:
                return fp, fn.__name__
            errors.append(fn.__name__ + ": empty result")
        except Exception as e:  # noqa: BLE001 - report every failure reason
            errors.append("%s: %s" % (fn.__name__, e))
    raise RuntimeError("; ".join(errors))


# ---------- ISO standards ----------

BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
ISO_PAGES = {  # numeric ISO catalogue ids of the current editions
    "27001": ["https://www.iso.org/standard/82875.html", "https://committee.iso.org/standard/82875.html"],
    "42001": ["https://www.iso.org/standard/81230.html", "https://committee.iso.org/standard/81230.html"],
}


def browser_get(url, accept="text/html", timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA, "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def check_iso(item, get=http_get):
    num = item["iso"]
    errors, html = [], None
    for url in [item["url"]] + ISO_PAGES.get(num, []):
        for g in ((get,) if get is not http_get else (http_get, browser_get)):
            try:
                html = g(url)
                break
            except Exception as e:  # noqa: BLE001
                errors.append("%s: %s" % (url, e))
        if html:
            break
    if not html:
        raise RuntimeError("; ".join(errors)[:400])
    refs = set(re.findall(r"ISO/IEC\s*%s:\d{4}(?:/(?:Amd|Cor)\s*\d+:\d{4})?" % re.escape(num), html))
    refs = {re.sub(r"\s+", " ", r).replace("ISO/IEC ", "ISO/IEC ") for r in refs}
    if not refs:
        raise ValueError("no edition references found (page layout changed or blocked)")
    flags = []
    if re.search(r"\bWithdrawn\b", html):
        flags.append("flag:withdrawn-mentioned")
    if re.search(r"will be replaced by|Under development", html, re.I):
        flags.append("flag:revision-under-development")
    return sorted(refs) + flags, "iso.org"


# ---------- Central Bank of Cyprus ----------

CBC_KEYWORDS = re.compile(
    r"directive|circular|guideline|governance|outsourc|ICT|cyber|DORA|NIS|operational resilience|information security|"
    r"οδηγ|εγκύκλι|κατευθυντ|διακυβέρν|εξωτερικ|ΤΠΕ|κυβερνο|ασφάλει", re.I)


def check_cbc(item, get=http_get):
    """Announcements on centralbank.cy whose titles look relevant (new directives, circulars, ICT, governance)."""
    html = get(item["url"])
    rows = re.findall(r"(\d{1,2} [A-Z][a-z]+ 20\d\d)[\s\S]{0,400}?<(?:h\d|a)[^>]*>\s*([^<]{15,240})<", html)
    if not rows:
        raise ValueError("no announcements found (page layout changed or blocked)")
    hits = sorted({"%s | %s" % (d, re.sub(r"\s+", " ", t).strip()) for d, t in rows if CBC_KEYWORDS.search(t)})
    return hits, "centralbank.cy announcements"


# ---------- NIST AI RMF ----------

NIST_SUB = re.compile(r"^(Govern|Map|Measure|Manage)\s*(\d+)\.(\d+)\s*:\s*(.+)$", re.I)
NIST_NEWS = re.compile(r"revis|draft|AI RMF\s*\d+\.\d+|AI\s*100-1", re.I)


def html_text(fragment):
    import html as _html
    return re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def nist_core(html):
    """One entry per Core subcategory: its reference and a hash of its official text."""
    import hashlib
    out = {}
    for cell in re.findall(r"<t[hd][^>]*>([\s\S]*?)</t[hd]>", html, re.I):
        m = NIST_SUB.match(html_text(cell))
        if m:
            ref = "%s %s.%s" % (m.group(1).upper(), m.group(2), m.group(3))
            out[ref] = hashlib.sha256(m.group(4).encode("utf-8")).hexdigest()[:12]
    return out


def nist_news(html):
    """Sentences on the NIST AI RMF page that mention a revision, a draft or a version."""
    body = re.sub(r"<(script|style)[\s\S]*?</\1>", " ", html, flags=re.I)
    sents = re.split(r"(?<=[.!?])\s+", html_text(body))
    return sorted({s[:200] for s in sents if NIST_NEWS.search(s)})


def check_nist(item, get=http_get):
    core = None
    for g in ((get,) if get is not http_get else (http_get, browser_get)):
        try:
            core = nist_core(g(item["url"]))
            if core:
                break
        except Exception:  # noqa: BLE001 - try the next way, report below
            core = None
    if not core or len(core) < 60:
        raise ValueError("Core subcategories not found on %s (page layout changed or blocked)" % item["url"])
    fp = ["core: %s #%s" % (k, v) for k, v in sorted(core.items())]
    if item.get("page"):
        page = None
        for g in ((get,) if get is not http_get else (http_get, browser_get)):
            try:
                page = g(item["page"])
                break
            except Exception:  # noqa: BLE001
                page = None
        if page is None:
            raise RuntimeError("cannot read %s" % item["page"])
        fp += ["news: " + s for s in nist_news(page)]
    return fp, "airc.nist.gov (%d subcategories) and nist.gov" % len(core)


# ---------- NIST CSF 2.0 ----------

CSF_NEWS = re.compile(r"revis|draft|withdrawn|errat|CSF\s*2\.[1-9]|CSF\s*[3-9]|Cybersecurity Framework\s*(2\.[1-9]|[3-9])", re.I)


def csf_core(catalog):
    """Version of the OSCAL catalog and a hash of the text of every subcategory that is not withdrawn."""
    import hashlib
    cat = catalog["catalog"]
    withdrawn = lambda x: any(p.get("name") == "status" and p.get("value") == "withdrawn" for p in x.get("props", []))
    out = {}
    for fn in cat.get("groups", []):
        for c in fn.get("controls", []):
            if withdrawn(c):
                continue
            for s in c.get("controls", []):
                if withdrawn(s):
                    continue
                st = " ".join(p.get("prose", "") for p in s.get("parts", []) if p.get("name") == "statement").strip()
                out[s["id"]] = hashlib.sha256(st.encode("utf-8")).hexdigest()[:12]
    return cat.get("metadata", {}).get("version", "?"), out


def check_csf(item, get=http_get):
    version, core = csf_core(json.loads(get(item["url"], accept="application/json")))
    if len(core) < 100:
        raise ValueError("only %d subcategories found in %s (catalog layout changed)" % (len(core), item["url"]))
    fp = ["catalog version: " + version] + ["core: %s #%s" % (k, v) for k, v in sorted(core.items())]
    if item.get("page"):
        page = None
        for g in ((get,) if get is not http_get else (http_get, browser_get)):
            try:
                page = g(item["page"])
                break
            except Exception:  # noqa: BLE001
                page = None
        if page is None:
            raise RuntimeError("cannot read %s" % item["page"])
        body = re.sub(r"<(script|style)[\s\S]*?</\1>", " ", page, flags=re.I)
        sents = re.split(r"(?<=[.!?])\s+", html_text(body))
        fp += sorted({"news: " + s[:200] for s in sents if CSF_NEWS.search(s)})
    return fp, "NIST OSCAL catalog (%d subcategories) and nist.gov" % len(core)


# Sources added after sources.js was created. The bot adds each one to sources.js on its next run
# (status "baseline"), so sources.js never has to be edited by hand.
DEFAULT_ITEMS = [
    {"id": "csf", "name": "NIST Cybersecurity Framework (CSF) 2.0 (NIST CSWP 29)",
     "url": "https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/CSF/v2.0/json/NIST_CSF_v2.0_catalog.json",
     "page": "https://www.nist.gov/cyberframework",
     "watch": "nist-csf", "status": "pending", "fingerprint": None, "lastChanged": None, "detail": "", "fails": 0},
]


# ---------- Run ----------

def run(path, get=http_get, today=None):
    today = today or dt.date.today().isoformat()
    head, data = read_sources(path)
    have = {it.get("id") for it in data["items"]}
    data["items"] += [dict(it) for it in DEFAULT_ITEMS if it["id"] not in have]
    changes, broken = [], []
    for it in data["items"]:
        if it.get("status") == "manual":
            continue
        try:
            if "celex" in it:
                fp, how = check_eu(it, get)
            elif "iso" in it:
                fp, how = check_iso(it, get)
            elif it.get("watch") == "cbc-announcements":
                fp, how = check_cbc(it, get)
            elif it.get("watch") == "nist-airmf":
                fp, how = check_nist(it, get)
            elif it.get("watch") == "nist-csf":
                fp, how = check_csf(it, get)
            else:
                continue
        except Exception as e:  # noqa: BLE001
            it["fails"] = it.get("fails", 0) + 1
            it["detail"] = "Could not check: %s" % str(e)[:300]
            if it.get("fingerprint") is None:
                it["status"] = "pending"
            elif it["fails"] >= FAIL_LIMIT:
                it["status"] = "unreachable"
                broken.append(it)
            continue
        it["fails"] = 0
        old = it.get("fingerprint")
        if it.get("watch") == "cbc-announcements" and old is not None:
            # announcements scroll off the page: remember everything seen, alert only on new ones
            new_items = sorted(set(fp) - set(old))
            fp = sorted(set(old) | set(fp))[-300:]
            if new_items:
                it["status"] = "changed"; it["lastChanged"] = today
                it["detail"] = "New: " + " || ".join(new_items)
                changes.append((it, new_items, []))
            elif it.get("status") != "changed":
                it["status"] = "unchanged"; it["detail"] = "No new relevant announcement via %s." % how
            it["fingerprint"] = fp
            continue
        if old is None:
            it["status"] = "baseline"
            it["detail"] = "Baseline recorded via %s (%d entries)." % (how, len(fp))
        elif sorted(old) != fp:
            added = sorted(set(fp) - set(old))
            removed = sorted(set(old) - set(fp))
            it["status"] = "changed"
            it["lastChanged"] = today
            it["detail"] = ("New: " + ", ".join(added) if added else "") + ("; removed: " + ", ".join(removed) if removed else "")
            changes.append((it, added, removed))
        else:
            if it.get("status") != "changed":     # keep "changed" until someone reviews and resets it
                it["status"] = "unchanged"
                it["detail"] = "No change via %s." % how
        it["fingerprint"] = fp
    data["lastRun"] = today
    write_sources(path, head, data)

    lines = []
    for it, added, removed in changes:
        lines.append("### %s\n\nSource: %s\n" % (it["name"], it["url"]))
        if added:
            lines.append("New entries:\n" + "\n".join("- `%s`" % a for a in added) + "\n")
        if removed:
            lines.append("No longer listed:\n" + "\n".join("- `%s`" % r for r in removed) + "\n")
    for it in broken:
        lines.append("### Monitor cannot reach: %s\n\n%s\n" % (it["name"], it["detail"]))
    if lines:
        lines.append("\n**To do:** read the change, update `data.js` (requirements, mappings, changelog and version) if needed, "
                     "then set this source's `status` to `unchanged` in `sources.js`. Mappings are never changed automatically.")
    with open("changes.md", "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    return changes, broken


if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else "sources.js"
    ch, br = run(src)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    msg = "Changed: %d, unreachable: %d" % (len(ch), len(br))
    print(msg)
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write("## Source check\n\n" + msg + "\n\n" + open("changes.md", encoding="utf-8").read())
    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with open(gh_out, "a", encoding="utf-8") as f:
            f.write("changed=%s\n" % ("true" if (ch or br) else "false"))
