# Public workspace reconstruction

## Supported interface

The product is designed for desktop (1024 CSS pixels and wider). Below that
width the sidebar collapses into a horizontal navigation bar under the header,
the page no longer forces a minimum width, and the country panel is capped at
the viewport width, so public pages can be read and used on a phone. Compact
table layouts, swipe dismissal, map touch gestures and mobile browser test
projects are still not maintained; wide tables scroll inside their container.
Desktop Chrome and Safari, keyboard navigation, accessibility, and desktop
window resizing remain supported. Historical reports describe their original
test scope and are not rewritten as current desktop-only evidence.

## Product catalogue and conversation v2

`/products` is a bilingual product-selection page over the published, governed
catalogue (`catalog_engines`). The public read returns demo rows only: today the
**fictional** demo engine catalogue (every model prefixed `DEMO-`; it represents no
manufacturer). Until records are published the page shows an explicit empty state, and
a failed catalogue read renders an alert.

- Target-market selection: `?market=<ISO3>&scope=<scope>&power=<kW>&asOf=<date>`
  is a shareable URL. `catalog-fit-v1` matches each model's declared citation
  codes literally against the regulations in force for that country, scope,
  power and date. Statuses are `declared_match` (every applicable regulation is
  named; certification still unverified), `declaration_gap` (lists the missing
  citations), `unknown` (no applicable regulation data) and `not_fit` (scope or
  half-open rating band). No cross-jurisdiction equivalence is inferred, and a
  declaration is never shown as certification. The applicable regulations, their
  status, validity interval, source and verification date stay visible. When the
  regulations are real and the products fictional, the page says the result
  demonstrates the workflow and is not a sales conclusion. Invalid input and
  unavailable regulation data render explicit alerts.
- Customer brief: the selection results offer "Export customer brief" with a
  language choice (English, Simplified Chinese, Spanish, Brazilian Portuguese,
  Russian, Arabic). `/products/brief?market=&scope=&power=&asOf=&lang=` renders a
  print-ready, shareable page built only from the deterministic selection:
  applicable regulations with status, validity, source and verification date;
  only `declared_match` models with their covered citations; documents to confirm
  before ordering; and the fictional-catalogue, not-certification and source-language
  notes. Arabic is laid out right to left. "Print / Save as PDF" uses the browser's
  print dialog; the app header, footer and sidebar are hidden in print. Only the
  template is translated (regulation names and source titles stay in their source
  language), and translations should be reviewed by a native speaker before a brief
  is sent. Invalid conditions or unavailable regulation data render an alert, not a
  brief.
- Model page and customer feedback: every catalogue card and selection result links to
  `/products/<model>`, which shows the model's ratings and declaration, then its published
  feedback: total and per-category counts, a high/safety count, a monthly bar chart (by
  problem date, or received date; empty months stay visible), filters by category, country
  and severity in the URL, and the record list with symptom, request, country, dates, units,
  requested power (original unit and kW), tags, source kind and the evidence quote.
  `/products/feedback` compares models (counts by category and high/safety) and links to each
  model page. `/api/product-feedback?modelCode=&category=&countryIso3=&severity=&format=csv|json`
  exports the same records; CSV is UTF-8 with a byte-order mark and neutralises formula
  cells. Public reads return only fictional demo feedback, labelled "Fictional example";
  real customer feedback is visible only in the admin workspace. An unknown model renders
  the 404 page; unavailable feedback renders an alert.
- Feedback in chat: a request naming one model (for example "What feedback do we have for
  DEMO-H13-460?") runs the harness `feedback` action. The server renders the counts, the
  most affected systems and up to five recent records plus the fictional-data note; the
  model may not write those facts, and a model code the user did not write (and no
  catalogue result returned) is refused.
- Browse: search model, series or declaration text, category and rated power.
  Selecting a model prepares a chat question; it does not automatically send a
  paid request or establish legal applicability. Catalogue cards survive chat
  history reload and local analysis saving. Existing approved-product selection
  remains separate.

Every chat request, including uploads and the offline demo, sends conversation
version 2 and runs the single bounded harness loop. Validated query intent,
fictional catalogue declarations and verified regulatory/fit evidence remain
distinct. No catalogue record is an approval or certificate. An upload summary is
labelled as user-provided, unverified material and is never used as evidence.

The public UI follows the structural patterns of Tabler's vertical dashboard:
a fixed desktop sidebar, a separate utility toolbar, compact page headers,
metric tiles, card headers and data tables. It is implemented with the existing
React, Tailwind, lucide and shadcn primitives; no Bootstrap runtime or additional
dependency is loaded.

Reference layouts: [vertical dashboard](https://preview.tabler.io/layout-vertical.html),
[sidebar source](https://github.com/tabler/tabler/blob/main/shared/components/navbar/Sidebar.astro),
[page headers](https://github.com/tabler/tabler/blob/main/docs/content/ui/layout/page-headers.mdx).
Tabler is MIT licensed; the upstream notice is preserved below.

## Page composition

- Home: the versioned published snapshot is the primary metric row: 153
  jurisdictions, 88 regulations, 1,978 limit records, 315 sources and zero approved
  real products. These values are checked against the signed publication closure
  by unit tests; they are not live database counts. API-derived
  catalog/review/freshness counts remain separate. Review counts are not numerical
  regulatory coverage, and the offline Demo retains its fictional counts.
- Map: country selector and shortcuts in the map card's toolbar. At 1440 px and
  above, country details occupy a reserved, non-overlapping right-hand panel;
  smaller screens retain the non-modal drawer and its independent locale control.
- Country: section shortcuts scroll to regulations, product fit, market and
  sources without hiding facts or unmounting the product-fit form. Existing
  cancellation, URL identity and history logic remain unchanged.
- Country regulation research has its own application/power/date form, without
  selecting a product or calling AI. It uses the existing validated country
  query and applicability summary. Submitting removes any product from the
  shared URL, preserves unrelated parameters and cancels pending product work.
  Product fit remains a separate workflow, explicitly labeled when its entire
  catalogue is fictional Demo data.
- Timeline (`/timeline`): one dated list of published regulations that take
  effect or stop applying, across all countries, from 12 months before today to
  12, 36 or 60 months ahead (default 60). Filters (application, power, horizon)
  live in the URL; an invalid filter falls back to the default view. Countries
  and limits are taken as they apply on the event date. Status stays explicit
  and visible: a proposed date is labeled "not adopted, not binding", and demo
  rows carry a demo badge. Each event shows its source and verification date and
  links each country at that date. With both an application and a power, each
  "takes effect" event lists the demo catalogue models that already declare its
  citation code and those that would have a declaration gap, using the same
  literal rule as `catalog-fit-v1`; declarations are not certification.
- Chat: applicability parameters are editable beside a bounded conversation pane.
  Empty, configured, error and completed responses retain their real states.
  The starting context comes from the validated URL, not model memory. Applying
  changed conditions navigates to a separate conversation and prepares a draft;
  it never sends a model request automatically. A blank product means regulatory
  research only. Draft edits can override starting conditions, so every tool card
  separately displays its actual query (including country-profile cards).
- Evidence gaps include localized next steps based on structured result/reason
  codes: verify input, obtain applicable official regulations, manufacturer
  specifications or certificates, or comparable market observations. Successful
  checks do not create missing-field requests. Product gap copies include these
  next steps; they still only copy locally and never submit tickets. No evidence
  boundary or readiness decision is relaxed by this presentation change.

### Conversational workspace

The live text browser sends `conversation.version=2`. One bounded typed-action
loop handles conversation, catalogue selection and evidence queries, with at most
five provider calls, no retries, a 30-second step limit and a 90-second turn limit.
Country/application/power/date/model operands must be grounded in user input or
authenticated state. Catalogue selection is not regulatory confirmation. Source
country/scope and market scope belong to their respective tasks; a source lookup
does not inherit an unrelated target-market filter, and an unsupported market
filter cannot be silently removed to obtain a result. Existing audited tools
still execute deterministic queries, validate query/result identity and expose
structured cards. No email or external-action tools are added. Version 1 and
attachment requests remain on the previous guarded compatibility path.

The server returns a signed, session/context-bound, 24-hour conversation receipt
in assistant metadata. It carries bounded two-sided dialogue and query state,
not reusable tool facts. The browser restores it alongside tab history and sends
the opaque receipt on the next turn. Modified, expired or differently bound
receipts are ignored; raw browser assistant text never becomes trusted history.
With a valid receipt, planning sees the latest question and bounded signed
dialogue/state, not a stack of old unanswered user queries. A rejected plan keeps
the confirmed state in a new receipt and states that unresolved changes were
not applied; it neither invents filters nor resets the whole conversation.
Changing URL context or starting a new chat isolates the state. Receipts are
excluded from saved/exported analysis payloads. No server history database,
public write API or new dependency is introduced.

General concepts and their follow-up explanations need no country/power query.
They are not a channel for jurisdiction/product-specific conclusions. Version 2
answers in three parts: the model's explanation, the server's factual summaries
from validated tool results, then gaps and cards. The explanation may restate this
turn's verified countries, stages, statuses, dates and values; the server checks
each one against the full results (ADR-280). A checked explanation carries a
visible note saying so; one that fails twice is dropped and replaced with a bounded
next step. Approval, certification and compliance claims and links are always
rejected. The check covers these fact types, not arbitrary natural-language claims. Independent
no-data results do not erase successful fact cards; interrupted turns are marked
incomplete and cannot replace the last confirmed working context.

#### Version 1 compatibility behavior

The following describes the retained version 1 planner, not the new text loop.
Neutral specification/certification preparation is not a product-fit verdict.
A checklist or document-request email uses server-authored non-conclusive copy,
preserves the query context for later, and does not assert that documents are
verified or legally mandatory. Missing product evidence does not prevent asking
its owner for those materials; model factual prose still needs the full evidence
contract. Source requests use the resolved state's filters and grounded source
terms rather than reparsing old country mentions. Required page/section delivery
and native quoted/Boolean/exclusion search syntax remain binding.
Regulatory test cycles/methods are separate from product test reports. Concise
draft labels retain methods and applicability/power/date categories through
translation, shortening and email conversion; grouping must not omit a category.

The signed receipt also carries task/presentation working memory, not facts:
the retained source request survives prose-history truncation, and adding a
product task does not replace it. Source edits distinguish retain/replace/refine/clear;
replacements preserve the complete human request, not a model-selected fragment.
Refinements reuse the existing locator/version/native-query parser; ambiguous OR
edits and bounded-context overflow require clarification, never silent truncation.
Market scope is independent of an earlier engine task: a new market-only request
does not inherit irrelevant engine filters, while explicit market restrictions
still require a supported query or clarification. Response language and draft
length persist independently of UI locale, previous answer wording and changed
query filters. Editing a Chinese draft from an English UI keeps it Chinese until
the user asks for a language change.
Market reporting periods are separate half-open observation intervals, never
aliases for a regulatory `asOf` date. Explicit calendar years/ranges filter
observations before latest-record selection; absent periods remain no-data.
The period survives country changes and appears in the evidence card. Mentioning
a historical year in an explanation does not replace the active reporting period.
Neutral materials drafts use task-specific categories rather than always asking
for product certificates. Explicit category choices and bullet limits survive
translation, shortening and format changes; grouping preserves the requested
topics and the unverified-materials disclaimer.

Validated country/profile lookups can finish with a server-authored summary and
evidence cards instead of an extra model prose call. This does not weaken source,
date or fact checks; explanations and factual rewrites still use the guarded
model path. Slow/failed streams remain failures, not successful fallback answers.

#### Shared UI behavior

Greetings are short; greetings and app-capability help return without a provider
call. Their signed context supports later references to that reply. Save/export controls appear only after a completed turn
has a validated structured result (including an honest no-data result, not an
execution error), and its default title comes from an actual
research turn rather than a greeting. The fixed three-step sidebar is removed;
the conversation displays the resolved tasks instead. The offline fictional
Demo model retains its deterministic protocol and is not evidence of semantic
planning quality. Existing transport/browser fixtures remain distinct from
real-model multi-turn testing.

### Chat starter contract

Starters send immediately through the same guarded submission path as the
composer (including attachment validation, locale, cancellation and recovery).
They are disabled while a request or file validation is pending. Browser tests
cover the request body and rendered reply for all three starters in both locales
on desktop; these mocked transport tests are not live-model evidence.

The live entry points are CHN current regulations, CHN/JPN construction-equipment
120 kW regulation comparison, and CHN market metrics/reporting periods. Generic
non-road is not silently expanded to construction. The former AUS/CHN sales-brief
starter was removed because its advertised scope lacked comparable real data;
real products remain unpublished, and missing evidence must still fail closed.
Unscoped regulatory status uses structured country profiles. Explicit requests
for original documents continue to use knowledge retrieval.

When `/chat` has a validated country or model in its URL, these generic starters
are replaced by two or three context starters built from that context (ADR-281):
for a country, its applicable regulations, a comparison with CHN (omitted for
CHN) and its next regulation change; for a model, its fit with the selected
country (when there is one), what to prepare for a market and which markets suit
it. Country and fit starters restate the application, power and date that are set,
because the request carries only the text and `selectedCountryIso3`; the market and
preparation starters do not. They send through the same guarded path as the generic
starters; without a country or model, the generic live and offline-demo starters
are unchanged.

### "Ask AI" entry points

Pages link into `/chat` with `buildChatHref()` (`src/features/ai/chat-url-context.ts`):
`/chat?asOf&countryIso3&applicationScope&powerKw&productModelCode&prompt=`. The
context is re-validated on arrival; a `prompt` over 2,000 characters is left out,
never truncated. Opening such a link only pre-fills the composer. No URL sends a
model request; only Send or a starter click does.

- Country drawer: an "Ask AI" block with the country's applicable regulations, the
  CHN comparison (not for CHN) and the next change, carrying the page's application,
  power and query date (not the selected product).
- Model page: which markets suit the model and what to prepare for a new market,
  with the notice that a declaration is not certification and the catalogue is
  fictional demo data.
- Timeline: one link per change, dated on the change and carrying the country only
  when the change has exactly one. The question names the regulation, countries and
  date; a proposed date says it is not adopted and not binding, and demo rows say
  they are fictional.

Country and model questions state no regulation facts. A timeline question restates
only what that change already shows. Question text is user input, never evidence:
facts in the answer come from that turn's verified results, and the model's
explanation is checked against them (ADR-280). The links are not prefetched.

### User journey corrections

Natural sales-entry questions retain the stated country and power and ask for
the actual application before querying regulations. Explicitly declined product
tasks do not enable product tools. A one-country comparative follow-up extends
the retained country set rather than replacing it; evidence is still re-queried
and checked. Explanation follow-ups answer the latest question concisely rather
than repeating the complete comparison already visible in the fact cards.

Country replacement is resolved before a pair of mentioned country names can
replace the comparison set. For example, after CHN/JPN construction 120 kW,
“replace Japan with Germany” retains CHN and produces CHN/DEU at the original
scope, power and date. A missing original country or a collapsed one-country
comparison remains an explicit parameter gap. The evidence gate is unchanged;
this corrects its input rather than relaxing validation.

Country-profile cards render only their requested topics. Market-only requests
show observations, units, application, reporting periods and source verification,
with a historical-data notice; unrelated regulation lists no longer precede them.
Card source lists are filtered to the requested topics plus country identity,
and their latest-verification date is recalculated from those displayed sources.
The original validated tool output and evidence checks are not changed.
The map legend explicitly describes published evidence boundaries, not numeric
regulatory coverage.

Completed conversations are restored from this browser tab's `sessionStorage`
for at most 24 hours after completion. The cache is bounded to 1 MB and 12 user
turns and validated with Zod, including tool-result/input consistency. Longer
conversations retain the newest complete exchanges that fit these bounds,
including the latest signed receipt; a visible notice identifies omitted older
messages. Refresh restores that recent window, not an unlimited transcript.
The server still re-queries facts, and neither unsigned browser history nor a
tampered receipt establishes query authority. It never
stores uploaded bytes, reasoning or provider metadata. Changing validated URL
context starts a separate conversation; “New chat” clears the cached conversation.
Storage denial or an oversized conversation produces a visible warning while
chat remains usable. Restored cards retain their original query/verification
dates and are labeled as restored; subsequent requests transmit user text
history plus the signed conversation receipt, never raw assistant prose, and
re-query server evidence. This is tab-local recovery, not a new
server-side history store or write API. Browser tests cover reload, follow-up,
clear, context isolation and storage failure in both languages and viewport sizes.

English and Chinese share this composition. Small screens use a top brand bar
and five visible navigation links rather than hiding the primary routes. All
controls remain keyboard accessible; the decorative engine icon is retained.

### Saved analyses, independent comparison and evidence review

- `/compare` compares two or three distinct directory countries at one validated
  application, power and date, preserved in the URL. It reuses the existing public
  country API and its deterministic applicability summary; no model, product
  selection, database schema or public write API is involved. Every response must
  match all requested conditions before the complete table is displayed. Missing
  evidence stays distinct from request failures. Dates, units, future-adopted
  regulations, Demo labels, stale flags and sources remain visible; the table
  does not rank different test cycles or legal scopes as equivalent.
  Pollutants and units have separate, aligned rows; HC, NOx and HC+NOx are never
  combined, converted or ranked. A compact summary distinguishes shared records
  from missing ones, not legal strictness. Power bands and validity dates remain
  visible, while repeated regulation/source titles can be expanded. Live non-road
  evidence gaps offer explicit application-refinement links preserving countries,
  power and date, without assuming the correct application or promising coverage.
- Completed chats and comparison results can be explicitly saved to `/analyses`.
  This is a browser-local archive, not account storage or a cloud backup: at most
  ten analyses / four MB, Zod-validated on read and write, with no silent eviction.
  Clearing site data removes the archive. Storage denial, corrupt data and quota
  failures are visible and do not overwrite prior work. Individual deletion needs
  confirmation. The separate automatic 24-hour tab recovery contract is unchanged.
- Snapshots retain the original structured facts, warnings, query conditions,
  citations and verification dates, plus the saved time. They are labeled as
  historical, locally editable records, not fresh or certified evidence. They
  never feed facts back to the model/server. Attachments, reasoning and provider
  metadata are excluded. Failed or interrupted new chat turns cannot be saved as
  completed analyses.
- JSON export preserves the validated structured snapshot and works directly from
  results even if local storage is unavailable. Readable HTML reports export from
  the saved view, include all expanded sources and the historical notice, work
  offline, and can be printed or saved as PDF using the browser. The report has no
  scripts or remote assets; users should check sensitive content before sharing.
- Source review preserves original-language retrieved excerpts only when the
  citation matches the chunk, document and source IDs. Recorded page and section
  locators are displayed together; a PDF page link is added only for an actual
  recorded page on an unfragmented PDF URL. Structured results without excerpts
  explicitly say so: dates and record IDs are not invented original-text locators.

These are repository capabilities, not a production-release claim; deployment
status remains in `STATUS.md`.

Chat parameter resolution shares the directory's English/Chinese country names
and accepts quantity-adjacent application labels and natural English compounds.
Follow-ups retain unchanged filters; nonpositive or ambiguous power prompts for
correction rather than silently reusing a previous value. Each provider step
receives the remaining exact evidence queries; a mismatched result stops further
tool calls instead of repeating an unsatisfiable loop. Source-only request controls
are separated from search data without removing quoted/native query constraints.
Single-country market-only answers render validated observations directly: the
period start is inclusive and its end exclusive, with a calendar-year label only
for a complete year. Publication, verification and query dates never relabel the
observation year.
Cross-country regulation explanations likewise derive
numeric differences, missing pollutant/unit rows and power-band bounds directly
from validated effective records. They do not assert test-cycle equivalence,
combine different pollutant definitions or rank legal strictness. For research
turns these fact-only summaries stop provider calls once the full evidence
contract passes. Explanation and composition turns use the requested form
against freshly validated evidence instead of repeating that summary.
Returning from a materials email/checklist to research runs the evidence tools
again. Previous draft format is not the current operation: only an explicit
materials-draft revision can retain its tool-free path; factual explanations and
rewrites still need fresh evidence.
No approved real products means no real recommendation; Demo records cannot
substitute for an explicitly requested real product. Query errors
remain distinct from missing data, and legal-sales guarantees are not offered.

The browser tab icon reuses that same approved diesel-engine artwork. The
phone home-screen icon has been removed with mobile support. Regenerate the
favicon with `pnpm exec tsx scripts/assets/generate-brand-icons.ts`.
`src/app/icon.svg` embeds its small PNG directly so it needs no external image
fetch; Next's file-based metadata supplies a content-versioned favicon URL.
The browser regression checks the icon actually selected by the page, not just
whether an arbitrary image endpoint returns HTTP 200.

The user approved publishing this reconstruction on 2026-10-03. Approval does
not establish that it has been deployed: production status remains solely in
`STATUS.md`, and the normal release checks and public readback are required
before recording it as published.

## Accessibility test boundary

The bilingual non-modal country keyboard tests each use a fresh browser context
with an explicitly seeded `diesel_locale` cookie. They assert the server-rendered
language before exercising real focus, Tab/Enter navigation, drawer state and
the destination page. Initializing this keyboard fixture does not make an
unrelated HTTP preference request. Actual preference POSTs and user-driven
switching remain covered by `e2e/locale.spec.ts`, the header accessibility flows
and `tests/locale-route.test.ts`; no retry, timeout or keyboard assertion is
relaxed. Transport diagnostics from earlier CI runs remain failures, not
replacement release evidence.

## Upstream MIT notice

The MIT License (MIT)

Copyright (c) 2018-2026 The Tabler Authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
