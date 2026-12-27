# EU GRC Workbench

A free, browser-only GRC tool for organisations in the EU, in two categories.

**Information security & resilience.** ISO/IEC 27001:2022 is the anchor, mapped to:

- **DORA** (Regulation (EU) 2022/2554) and its **RTS on ICT risk management** (Delegated Regulation (EU) 2024/1774): every article with an obligation for the financial entity, incl. the simplified framework, with a profile (entity type, microenterprise, Art. 16, TLPT) that marks what does not apply
- **NIS2** (Directive (EU) 2022/2555) and its **Implementing Regulation (EU) 2024/2690**
- **GDPR** (Regulation (EU) 2016/679)
- **Central Bank of Cyprus** Directive on the Internal Governance of Credit Institutions (all paragraphs with obligations, CBC unofficial consolidation of 2021 to (No. 2) 2026)
- **SOC 2** (AICPA 2017 Trust Services Criteria, revised points of focus 2022), optional: all 61 criteria. Security (Common Criteria CC1-CC9) is always in scope; Availability, Confidentiality, Processing Integrity and Privacy are chosen in the SOC 2 profile. Criterion numbers only, with our own titles and summaries; a voluntary attestation report, not a certification
- **NIST Cybersecurity Framework (CSF) 2.0** (NIST CSWP 29), optional: all 106 subcategories of the Core in 6 Functions and 22 Categories, with the official NIST text (from the NIST OSCAL catalog), one question per subcategory and indicative links to ISO 27001. Indicative direct links to DORA and NIS2 articles. An indicative current and target view by Category in the maturity table of the framework report (not a full CSF Profile). Voluntary, not an EU legal obligation

**AI governance.** ISO/IEC 42001:2023 (AI management system) is the anchor, linked to:

- the **EU AI Act** (Regulation (EU) 2024/1689, consolidated text of 27 July 2026 with the dates of Regulation (EU) 2026/1744)
- the **NIST AI Risk Management Framework 1.0** (all 72 subcategories)
- the AI-relevant **GDPR** articles (one shared record with the security category)
- a **register of AI systems** with an indicative AI Act classification, the articles and dates that apply to each system, impact assessments and AI risks

Record each control once (status, owner, evidence, applicability) and see the coverage of every framework, open gaps, risks, assets and KPIs. Export a Statement of Applicability, gap reports, the risk register and the full mapping table as CSV for Excel.

**Live:** https://iakovosellinas.github.io/eu-grc-workbench/

> **Copyright notice.** ISO/IEC 27001 and ISO/IEC 42001 are copyrighted by ISO and IEC. This tool shows only clause and control numbers with their official short titles, used for identification. It contains **no text of the standards**. The one-line summaries are the author's own plain-language descriptions, written from general practice. Buy the standards from ISO or your national standards body. Please do not add copyrighted text to forks or shared copies.

## Features

A full user manual is in the **Guide** tab of the tool.


- **Setup wizard:** five questions switch on the frameworks that apply (e.g. DORA and CBC for a Cypriot bank, NIS2 and its Implementing Regulation for a cloud provider).
- **Projects:** separate workspaces, each with only the frameworks it needs. ISO 27001 only is fine.
- **Controls sheet:** status, applicability and justification, owner, evidence notes, review date. Bulk edit for many controls at once. Import an existing Statement of Applicability from CSV, for ISO 27001 and for ISO 42001, with a preview first.
- **Framework sheets:** every requirement of every framework with calculated coverage, your own assessment, owner, review and target dates. Requirements with obligations ISO 27001 does not cover are flagged. ISO 42001 has its own Statement of Applicability. When a requirement is not fully in place after a questionnaire, its finding lists what is missing, question by question.
- **Fill once, see everywhere:** control status flows to every framework it supports. Marking a requirement as covered offers to update the ISO controls behind it (never automatic).
- **Evidence register:** a document recorded once shows on every linked control and requirement in all frameworks, with review reminders.
- **Actions:** owners and due dates, created from any gap, control or requirement, or in bulk for all gaps of a framework.
- **Risks and assets:** 5x5 risk register with heat map, asset inventory with CIA ratings and DORA critical-function flag.
- **Dashboard, KPIs and a one-page board report** (print or PDF).
- **Two categories:** Information security & resilience (anchor ISO 27001: DORA, DORA RTS, NIS2, NIS2 IR, GDPR, CBC) and AI governance (anchor ISO 42001: EU AI Act, NIST AI RMF, the AI-relevant GDPR articles). Switch at the top; *Choose standards* sets what each project covers. GDPR is one record shown in both.
- **AI systems register:** for each AI system or general-purpose AI model, your role (provider, deployer, importer, distributor, authorised representative) and a classification helper (prohibited practices, Annex I, Annex III with the Art. 6(3) exception, transparency). You get an indicative class, the key date and the AI Act articles that apply; the AI Act view keeps only those. Fields for the impact assessment follow Art. 27(1) where a fundamental rights impact assessment is required. Indicative, not legal advice. What each system can do (informs, recommends, acts on its own) and an indicative audit priority (1.33), with the AI systems to sample first in the ISO 42001 internal audit. Suppliers can be marked as including AI features; those with no system in the register are flagged.
- **AI Act coverage from ISO 42001:** AI Act articles and NIST subcategories take their coverage from the linked ISO 42001 items; AI Act articles with legal specifics stay partial until you assess them directly.
- **Questionnaires:** plain-language questions for self-assessment or workshops, each with what the answer must show and the evidence to keep: ISO 27001 (117, one per clause and Annex A control), ISO 42001 (48, one per item: clauses 4 to 10 and Annex A controls), DORA (29; Art. 6 and 28 have several questions), DORA RTS (41), NIS2 (18), NIS2 Implementing Regulation (15), GDPR (34), CBC (90, one per paragraph or sub-paragraph), SOC 2 (61, one per criterion) and EU AI Act (38, filtered by the AI systems register), one per article otherwise. Every item has its own question; answers are applied in one step.
- **Direct links between frameworks:** 230 indicative links between requirements on the same subject in different laws of one category (Security: DORA, DORA RTS, NIS2, NIS2 IR, GDPR, CBC, SOC 2 Privacy; AI governance: EU AI Act, NIST AI RMF, GDPR). Questionnaire answers are offered through them; most count only as Partial (Yes or No), Not applicable is never carried over, and answers to articles that do not apply to you are not used.
- **Internal audit (1.31, 1.32):** its own area next to the categories, for ISO 27001 (33 checks for clauses 4 to 10 by sub-clause and the 93 Annex A controls by theme) and ISO 42001 (39 clause checks and the 38 Annex A controls). Each check has an audit question and what to check, in our own words (indicative). One-tap results with evidence notes, progress per section, findings with correction, root cause, corrective action, owner and due date, effectiveness check before closing, a findings register for both standards, and a printable audit report with CSV exports.
- **Due:** one list of everything overdue or due soon across all frameworks, with an .ics calendar export. **History:** every status change of a control or requirement is kept with its date.
- **Assessment workflow (1.23):** applicability rules between questions (indicative), section navigator and filters, audit-ready answers (justification and evidence required), Excel template and import of answers with a preview, preview of every status change before applying.
- **Reporting (1.23):** compliance overview per framework (covered, partial, gap, not applicable, not yet assessed); maturity by area, current and target, on an indicative 0-5 scale; gap timeline; assessment rounds compared with the previous one; sign-off (prepared by, reviewed by, Draft/Reviewed/Final) in the report, Word and Excel.
- **Risks and actions (1.23):** inherent and residual risk with two heat maps; a risk can be suggested from a gap (you set likelihood and impact); an action library with one suggested action per requirement and a link to the official text.
- **Certification readiness:** with the goal set to ISO 27001 or ISO 42001 certification, a check of clauses 4 to 10 shows what the auditor will look for and what is still missing, including Annex A controls excluded without a justification (ISO 42001 since 1.37).
- **Easy to find your way:** the menu follows the work (Assess, Manage, Output, Help), one *Continue* button on the Dashboard takes you to the next step, the profile sits at the top of each framework questionnaire, and on phones the header folds into one menu button.
- **Guided path for beginners:** a step-by-step card on the Dashboard (choose what applies, describe your organisation, answer the questionnaires, apply, review gaps, report), plain-language profile questions and a glossary of the terms used.
- **Answer once, reuse it:** an answer in one questionnaire is offered in the others through the direct links (ISO 27001 in Security; ISO 42001 in AI governance; ISO 27001 and ISO 42001 stay fully independent) (e.g. DORA done, ISO 27001 shows what is already answered and what is left).
- **Quick editing** of status and owner in the controls table, an owner filter, typical evidence examples, a Next steps list and progress snapshots.
- **Gap assessment report per framework** (print, PDF, Word .docx or CSV): executive summary, coverage by area, key findings, a detailed table with gap / finding, recommendation, owner and target date, remediation plan, and method. Findings you leave empty are generated from your data and marked auto.
- **Suppliers and ICT third parties (1.27):** one register for suppliers, ICT service providers and processors: critical or important function, contracts, exit plan, processor contract and assessment cycle, with what needs attention (ISO 27001 A.5.19-A.5.22, DORA Art. 28-30, NIS2 Art. 21(2)(d), GDPR Art. 28).
- **Incidents and reporting deadlines (1.27):** NIS2 Art. 23, DORA Art. 19 with Delegated Regulation (EU) 2025/301 Art. 5, and GDPR Art. 33-34 clocks from the time you became aware, with what you sent and when.
- **Where it applies (1.35):** for DORA and NIS2, short notes with official sources on Cyprus (law, authority, 6-hour early warning), the EEA and the NIS2 fines, with the date they were checked. Choosing Cyprus as the national NIS2 law sets the early warning clock to 6 hours (1.36).
- **Policies and expected documents (1.27):** type, version, approver and approval date on evidence, with a status, and a list of the documents each active framework asks for in writing (indicative).
- **Control health, risk acceptance and evidence index (1.28):** Healthy / At risk / Critical for implemented controls; target risk and signed risk acceptance; mark several requirements not applicable with one rationale; an evidence index per framework for auditors; and a "what changed" card after a data update.
- **Biggest wins, milestones and filters (1.25-1.26):** the controls that close the most open requirements, milestones per framework, a Needs attention panel, filter chips and a review cycle per evidence record.
- **Excel workbook (.xlsx)** with summary, SoA, gap assessment, actions, risks, evidence, evidence index, suppliers, incidents, questionnaires and the AI systems register in one file.
- **Backups:** full backup of all projects, a reminder when the last one is old, and auto-save to a file in Chrome and Edge.
- **Search** across controls, articles, evidence, actions, risks and assets (press `/`).
- **Exports** to Excel (CSV): SoA, ISO 42001 SoA, gap reports, evidence register, actions, risk register, AI systems register, mapping table. JSON backup and restore. Fictional demo company.

## Free crosswalk: NIST AI RMF 1.0, ISO/IEC 42001 and the EU AI Act

The AI governance mappings are also published as a stand-alone crosswalk: all 72 NIST AI RMF 1.0 subcategories linked to ISO/IEC 42001:2023 clauses and Annex A controls and to EU AI Act articles, with a downloadable CSV (one row per link).

- Page: https://iakovosellinas.github.io/eu-grc-workbench/crosswalk/
- CSV: [crosswalk/eu-ai-act-iso42001-nist-ai-rmf-crosswalk.csv](crosswalk/eu-ai-act-iso42001-nist-ai-rmf-crosswalk.csv)

Both files are generated from `data.js` with `node tools/build_crosswalk.js`; do not edit them by hand. Links are indicative, licensed CC BY-NC-SA 4.0.

## Keeping up to date

`.github/workflows/check-sources.yml` runs every Monday. `tools/check_sources.py` asks the EU Publications Office (Cellar SPARQL, with the EUR-Lex page as fallback) for amending acts, corrigenda and consolidated versions of each EU act, and checks iso.org for new editions or amendments of ISO 27001 and ISO 42001. The EU AI Act is monitored like the other EU acts, and the NIST AI RMF through the text of its Core subcategories on airc.nist.gov and the revision news on nist.gov. Results go to `sources.js` (shown in the app under *About*). When something changes, the workflow opens an issue. Mappings are never changed automatically: an amendment has to be read before a mapping can be trusted. After review, update `data.js` (including `version` and `changelog`) and set the source's status back to `unchanged`. Users see a short "what changed" note the next time they open the tool; their own data is untouched.

For the Central Bank of Cyprus, the script watches the announcements page and opens an issue for each new announcement about directives, circulars, governance, ICT, outsourcing or cyber topics (English and Greek keywords).

For NIST CSF 2.0, the script reads the official NIST OSCAL catalog (usnistgov/oscal-content) and fingerprints its version and the text of every subcategory, plus revision news on the NIST CSF page. The source is added to `sources.js` by the script itself on its next run.

## Privacy

No server, no account, no analytics, no network calls (enforced by the page's Content Security Policy). Data is stored in your browser's local storage. Use *Data* to download a JSON backup.

## Content and licensing

- ISO/IEC standards are copyrighted. The tool contains only clause and control **numbers and official short titles** for identification, never control text or guidance. The one-line summaries are the author's own words, not the standards' wording. Every CSV export ends with a notice row stating this. If you hold a licence, you can load your own texts from a local JSON file; they never leave your browser and are not included in exports.
- EU acts are referenced by article number and official heading from EUR-Lex; explanatory notes are our own words.
- CBC entries are English summaries of the Greek text, not an official translation.
- Internal audit checks (ISO 27001, ISO 42001): sub-clause and control numbers with official titles for identification; the audit questions and what to check are our own wording, not taken from the standard or from third-party audit checklists.
- SOC 2 entries use the AICPA criterion numbers and category names only. Short titles, summaries, questions and links to ISO 27001 and the GDPR are our own words and judgement (indicative). No AICPA criterion text or points of focus are included.
- Mappings are article-level professional judgement. A link means the ISO item contributes evidence for the requirement, not that it satisfies it in full. Requirements marked **+ regulatory specifics** contain obligations with no ISO 27001 equivalent.

Not legal advice or an audit opinion.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page shell and Content Security Policy |
| `app.js` | Application logic (vanilla JavaScript, no dependencies) |
| `app.css` | Styles |
| `data.js` | Frameworks, requirements, mappings, starter KPIs and changelog |
| `sources.js` | Status of the weekly source check (written by the workflow) |
| `tools/check_sources.py` | Source monitor (Python standard library only) |
| `tools/build_crosswalk.js` | Builds the crosswalk page and CSV in `crosswalk/` from `data.js` (Node.js, no dependencies) |
| `crosswalk/` | Generated crosswalk NIST AI RMF 1.0, ISO/IEC 42001 and EU AI Act (page, CSV, styles) |

To change a mapping, edit the `map` object in `data.js`.

## Licence

© 2026 Iakovos Ellinas.

- **Code:** GNU AGPL-3.0 ([LICENSE](LICENSE)), with an additional term that the author attribution must be kept.
- **Mapping data, summaries and descriptions:** CC BY-NC-SA 4.0. Use for your own organisation, study and research is free; selling it, putting it in a paid product or using it for paid services to third parties needs written permission.

Details in [NOTICE.md](NOTICE.md).

Written from scratch. Ideas were drawn from open-source GRC projects including CtrlMap, Cycorgi and Gapps; no code from them is included.
