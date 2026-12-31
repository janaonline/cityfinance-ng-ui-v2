# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Development
npm run local        # Dev server on localhost:4300 with local config
npm run staging      # Dev server with staging config
npm run dev          # Dev server on port 4300 with development config

# Build
npm run build        # Production build (base href: /fc/)
npm run watch        # Build in watch mode

# Testing
npm run test         # Unit tests via Karma + Jasmine (watch mode)

# Code quality
npm run lint         # ESLint (TS + HTML)
npm run lint:fix     # ESLint with auto-fix
npm run format       # Prettier (TS + HTML)

# Bundle analysis
npm run analyze      # Webpack bundle analyzer (builds first)
npm run sm           # source-map-explorer
```

To run a single test file, use the `--include` flag:

```bash
npx ng test --include='src/app/path/to/file.spec.ts'
```

## Architecture

**Angular 20** standalone-component app. No NgRx or other state management library — state is managed via RxJS `BehaviorSubject`s in services.

### Entry Points

- [src/main.ts](src/main.ts) — bootstraps the app
- [src/app/app.config.ts](src/app/app.config.ts) — provider registration (HTTP, router, JWT, interceptors)
- [src/app/app.routes.ts](src/app/app.routes.ts) — top-level routing with lazy-loaded features

### Module Layout

```
src/app/
├── core/           # Singleton services, guards, interceptors, pipes, validators, models
├── shared/         # Reusable UI components (header, footer, map, dialogs, dynamic-form)
├── features/       # Lazy-loaded feature areas (cfr, xvi-fc-module, xvi-fc-form, auth)
├── auth/           # Login, signup, forgot-password, OTP page components
├── admin/          # Admin-only routes
│   ├── ocr/        # OCR validation pipeline UI (job submission, results, comparison table)
│   ├── xvi-fc-review/  # 16th FC review & approval workflow
│   ├── afs-dashboard/  # AFS financial statement dashboards
│   └── events/     # Events dashboard
├── pages/          # Top-level page components
├── material.module.ts  # Centralised Angular Material re-exports
└── app.component.ts
```

### Authentication

Two parallel auth flows coexist:

1. **Session/JWT flow** — `AuthService` (`core/security/`) manages login, token storage, silent refresh, and session restoration. The `customHttpInterceptor` injects `x-access-token`/`Bearer` headers and handles 401 refresh-and-retry.
2. **OTP flow** — `OtpAuthService` (`core/auth/`) manages OTP token separately. `otpAuthInterceptor` is a fallback for OTP-secured endpoints.

Route protection uses the functional `authGuard` (`core/guards/`). A `MaintenanceGuard` redirects to the maintenance page when the site is in maintenance mode.

### Environment Config

All environments (`src/environments/`) derive `baseUrl` from `window.location.origin` at runtime. API base paths (`/api/v1/`, `/api/v2/`, `/api/v3/`) are appended dynamically, so no proxy config is needed. The `local` configuration overrides environment variables for `localhost:4300`.

### Key Feature Areas

- **CFR** (`features/cfr/`) — City Finance Ranking: state/ULB rankings, Leaflet India map, PDF export.
- **XVI FC** (`features/xvi-fc-module/`) — 16th Finance Commission data entry split into mohua/state/ulb/pmu/doe/admin/adc sub-modules (role-gated via `canMatch` in `xvi-fc-module.routes.ts`) — `pmu-module/` is the MOHUA_PMU reviewer role's placeholder Overview + People and Roles + worklist + form/row review detail pages (their ULB row tables share `rows-toolbar/`: search, per-form dropdown filters, server-side column sort and the pager; filter state stays out of the URL, whose query params are the worklist's), sitting between state submission and MoHUA's own review, plus PMU's review of ULB forms the State approved (`review-ulb-submissions`: one form's worklist with bulk approve; `review-ulb-submissions/:ulbId`: one ULB's forms, laid out like the State's ULB review page, with approve / return / undo shown only as the API's per-form `permissions` allow; ULB and State screens show PMU's 14/15 as "Returned by MoHUA" / "Under Review by MoHUA"); `doe-module/` is the XVIFC_DOE role's view-only copy of the MoHUA dashboard (it reuses `MOHUA_DASHBOARD_ROUTES` from `mohua-module.routes.ts` — overview, state view, ULB view, read-only form screens — plus its own People and Roles page, and registers none of MoHUA's review/claims routes; the API's `DoeReadOnlyGuard` enforces the same rule). `adc-module/` is the ADC (Autonomous District Council, Assam) user — a `STATE`-role user whose stored `userData` has an `adc`: `isAdcRole` matches it before `isStateRole` (which now requires no `adc`), route data `role: 'STATE_ADC'` (a menu role the sidebar API is called with), and `ADC_ROUTES` expose only an ADC Overview (per-form status counts built from the existing `state/ulb-submissions` list endpoints), ULB Forms Review (reuses the State `ulb-submissions` + review components), ULB list / Register ULB (reuse the State `ulb-list`), its own team page (`ADC_ROLES_CONFIG`), Support and FAQ — every other path redirects to the overview; the API's `AdcAccessGuard` enforces the same rule, and the UI never infers per-ULB rights itself (list rows carry `canReview` / `adcName`, and a State user sees ADC-owned ULBs read-only). `admin-module/` is the Portal Admin's area (Overview, Scheduled Reminders, ULB List, ADC, Manual Review Queue/History, and Review > ULB Submissions). The Portal Admin owns ADCs: `admin-module/adc/` (route `adc`, sidebar row "ADC" after ULB Registration) lists them (server-paginated `GET master/adc/manage`, at most 20 per page via `shared/adc/adc-paging.constants.ts`; search ADC or Admin name/email, Admin-status filter, server sort, all kept in the URL) with a View link and one shared `adc-actions-menu/` (Rename, Set/Change Admin - a server-side member search - and Delete, shown greyed with its reason when blocked). Add ADC creates an ADC together with its ADC Admin. `adc/:id` (`adc-detail/`, `menuGroup: 'adc'`) is a read-only header plus lazy Members and ULBs tabs (`?tab=`), each a server-paged, filtered, sorted table built on `adc-detail/adc-paged-table.ts`; all calls go through `shared/adc/adc.service.ts`; the ADC Admin manages only Reviewers/Viewers. The State admin does not manage ADC teams (the Portal Admin and the ADC Admin do); the old State `adc-teams` route only redirects to People and Roles. Admin also gets an "Assign ADC" action on the ULB list (`GET master/adc` picker). Review > ULB Submissions (`ulb-submissions` / `ulb-submissions/:formId/:ulbId`) shows one form's ULBs, its read-only view, and the admin actions the API's `xvi-fc/admin/form-actions` offers for it from `formjsons.adminWorkflow`, e.g. returning a submitted SLB to the ULB, one at a time, for the ticked rows, or for every eligible ULB of a picked State after a preview, plus the audit timeline; buttons and dialog fields are built from the API response, not hardcoded. MoHUA, PMU, DoE and ADC People and Roles pages are all `shared/roles-teams-overview/` driven by a `RolesTeamsConfig` in route data. Their profile verification takes the no-entity "mohua" flow. Sidebar rows for PMU/DoE are database rows seeded by the API's `seed:xvifc-pmu-doe-menu` script — plus `shared/` (dynamic form pieces, profile verification, years selection, and the role-neutral `status-history/` click-the-status-pill timeline dialog reused by any role's table via a per-row loader (`ReviewWorklistColumn.historyLoader` in the shared worklist; `FormStatusHistoryService.getHistory` for State forms, `getUlbFormHistory` for ULB forms, e.g. on `review-ulb-submissions`), and the read-only `status-summary-cards/` overview cards fed by a worklist endpoint's `data.summary`) and `styles/` (theme/layout partials) used across all of them. The ULB/State/MoHUA `data-hub` routes lazy-load `features/dalgo/` (`DalgoComponent`, an embedded Superset "Municipal Finance" dashboard): MoHUA sees the full Superset filter bar, State/ULB get the bar hidden with their own state (and ULB name) pre-applied from `AuthService`'s user (`stateName`/`name`); State/ULB users only get the Data Hub sidebar item and dashboard when their state is in `DALGO_ENABLED_STATES` (Andhra Pradesh, Telangana, Kerala) — `XvifcModuleService.loadSideMenu` strips the item via `filterDataHubItem`. Superset only allows framing from allow-listed origins (not `localhost:4300`). Next to Data Hub, MoHUA and State (not DoE/PMU/ULB) get a `report` route lazy-loading `features/property-tax-report/` (`PropertyTaxReportComponent`): Property Tax collection (₹ crore) by state with expandable ULB rows (25 per page), its own State/City filters (every report year is shown) and an Excel download, all served by the API's `property-tax/report/*` endpoints. Its "Report" sidebar item is not a database row: `loadSideMenu` inserts it after the Data Hub item (or after Overview when the menu has no Data Hub row) via `addReportItem` (`property-tax-report.access.ts`), with the same gating as Data Hub (MoHUA always, State users only in `DALGO_ENABLED_STATES`). MoHUA's Office Memorandum page (`mohua-module/om-generation/om-letter/`) shows the OM in `om-rich-editor/`, the app's only TipTap editor (`@tiptap/*` pinned at 3.35.0): the whole OM is stored as TipTap JSON, autosaved (2 s pause or blur) with a revision the API checks (409 = edited elsewhere, reload), editable as a draft (the list's Generate OM button; No./Dated boxes sit above it) and straight after Generate (a generated OM opened with View OM, or one whose signed copy is uploaded, is read-only; the API itself accepts edits until the signed upload); the API allowlists the nodes and marks and prints the PDF from that JSON, so a new toolbar feature needs the API sanitizer and PDF renderer to learn it too.
- **ULB data submission** (`xvi-fc-module/ulb-module/data-submission/`, route `/xvifc/:yearId/data-submission`) — the "Excel Data Submission" upload for ULBs in `DATA_SUBMISSION_STATE_CODES` (`core/auth/data-submission-access.ts`, matched on the user's `stateCode`; today only `DL`). Those ULBs see only Announcements and a **Excel Data Submission** card (under the ULB Data Hub heading) on the home page; the card links to `/xvifc/year?next=data-submission`, and year selection / profile verification honour the allow-listed `next` page (`shared/xvifc-next-page.ts`) instead of landing on Overview. For `next=data-submission` (`skipsYearPicker`) year selection never shows the picker: it takes the first open year, still sends unverified users to profile verification, and adds no Back-blocking history entry. The shell follows the module the ULB opened, kept in sessionStorage by `data-submission-module.ts`: opening the upload page switches the Excel Data Submission module on, and year selection for XVI-FC Grants (no `next`) switches it off, so the same Delhi ULB in XVI-FC Grants gets the API menu and teal theme. In the Excel Data Submission module (`XvifcRouteContext.excelDataSubmission`) `XvifcModuleService.loadSideMenu` sets the fixed `buildDataSubmissionSideMenu` (`data-submission-menu.util.ts`) instead - Excel Data Submission and ULB Profile > People and Roles are links; Data Hub Dashboard and the Support items (For contact & support, Submit Feedback, FAQs) are shown `disabled`. In that module the XVI-FC shell gets `xvifc-shell--cf` on every page (`cfThemed` = `XvifcModuleService.isDataSubmissionShell`), which re-points the side menu's `--nav-*` variables to the sign-in page's navy/orange theme (`src/styles/_cf-theme.scss`) and, through `xvifc-cf-material-theme` in `styles.scss` (navy `$xvifc-cf-primary-palette`, also applied to nested `.xvifc-theme` page roots), turns the pages they open navy too - People and Roles adds `:host-context(.xvifc-shell--cf)` overrides for its hard-coded teal; every other user keeps the teal theme. `dataSubmissionGuard` keeps everyone else out. The page shows one row per financial year from `GET data-collection/excel/status` (one record per ULB + year) with an Upload button per year — there is no period choice: ULBs upload one full-year file, sent to the backend as `period=ANNUAL` (`YEAR_UPLOAD_PERIOD` in the component; the backend accepts ANNUAL over any stored period). It downloads the template from `GET data-collection/excel/template`, runs first-level checks in the browser (`checkDataSubmissionFile`: .xlsx, ≤10 MB, template `_meta` + version, untouched structure, one filled row, own ULB code, the row's year) and then posts the file (with `period=ANNUAL`) to `POST data-collection/excel/upload`. The backend stores every upload (and its error report) in S3 before validating; rulebook errors come back with an Excel error report: the page shows the summary and the first 5 errors, and the user downloads the full report on request (never automatically).
- **XVI FC Form** (`features/xvi-fc-form/`) — Form submission for 16th FC; protected by `authGuard`.
- **Public Dalgo dashboards** (`features/dalgo/public/`) — no-login `dalgo/:pageType` route (served at `/fc/dalgo/<pageType>` in built apps, `/dalgo/<pageType>` under `ng serve`; no guard) embedding one of four Superset dashboards (`market_readiness`, `ap_dashboard`, `nmam_city_response_dashboard`, `rt_municipal_finance_dashboard`) from `PUBLIC_DASHBOARD_REGISTRY` in `public/dalgo-public.config.ts`; full filter bar, no role-based filters, unknown slug shows an error. Both the public and the role-based dashboards embed through the shared `SupersetEmbedService` (`features/dalgo/superset-embed.service.ts`) and must not import each other: to remove the public pages, delete `features/dalgo/public/` and the `dalgo/:pageType` route in `app.routes.ts`.
- **CoP registration** (`features/cop-registration/`) — public, no-login `cop-registration` route (`/fc/cop-registration` in built apps; no guard, no links to it yet) where a practitioner registers for the Community of Practitioners, in two steps on one page (TS-1625; wording follows the design prototype). Uses the app shell's normal header/footer. `CopRegistrationComponent` holds the banner, "How it works" (`cop-how-it-works`, 4 steps, the current one `aria-current="step"`, later ones dimmed: Step 1 → 1, the choice / Step 2 → 2, received → 3) and switches screens: **Step 1** (`cop-step1`: General Information / Professional Background / Contact Details; qualification follow-ups from `options.qualificationFollowUps` — ICAI number for a Chartered Accountant, highest education + awarding institution, or last designation; City is a select from `GET cop-registration/cities?stateId=`, emptied when the State changes; expertise with "Other (Please specify)"; total years and years with ULBs, whole numbers, ULB years ≤ total, 0 allowed, no minimum: there is no experience check; two consents `displayConsent` / `storeConsent` + `consentVersion`). A valid Step 1 always returns `{ email, name, profileToken }` → "You are registered" ("Step 2: Complete your profile. Do you want to do this now or later?"): **Do this now** or **Do this later** (`POST profile/link` emails the link). 409 `COP_PROFILE_INCOMPLETE` (registered before, never did Step 2) shows **Email me the link again** (`POST profile/resend-link` with the same two OTP tokens, which the refused submit did not use). **Step 2** (`cop-step2`): work blocks (`cop-work-block`) State 1 (required), then "Add State 2 / State 3 / Others" (each removable; State blocks take one State, Others several, all from non-UT States); each block's ULBs come from `GET cop-registration/ulbs?stateIds=` in a `cop-pick-list` (search box over tick boxes + "N selected: …" line); ticks of a State no longer chosen are dropped at once (before the new list arrives), a failed lookup keeps the ticks and offers **Retry**; blocks cannot be added or removed while submitting; an optional block is checked only when something in it is filled in; engagement radio with "Clear selection", LinkedIn page, note, CV (PDF ≤ 5 MB, name + Remove); sent as multipart (`data` = JSON, `cv` = file) to `POST cop-registration/profile`; errors come back keyed `workBlocks.<SLOT>.<field>`. Then "We have received your application" (`replyDays` working days). The emailed link is `/cop-registration#profile=<token>`: on load (and on `hashchange`) the page takes the token out of the address bar, calls `POST profile/lookup` with `{ token }` (a body, so the token is never in a request URL) and opens Step 2, or — only when the API answers `COP_LINK_EXPIRED` / `COP_LINK_INVALID` — says the link has expired / no longer works and how to get a new one; any other failure (connection, server) keeps the token and offers **Try again**. Only the latest link check may change the page, and Step 2 is rendered per token (`@for … track token`), so another applicant's link always gets a fresh, empty form. **Do this now** is disabled while **Do this later** is sending, and a send answer is ignored once the page has moved on. Mobile and email are each verified inline by the existing OTP flow (`OtpAuthService.sendOtp` with purpose `mobile-verify` / `email-verify`, then `verifyContactOtp`; 4 digits, 5 minutes, 30 s resend). A pass returns a one-time `verificationToken`; the page then calls `cop-registration/check-availability` with that token and marks the contact Verified only if it is not already registered. Changing or re-sending a contact drops its token. Field limits in `cop-registration.models.ts` mirror the API's; shared field/button styles live in `_cop-shared.scss` (each screen component `@use`s it). All calls suppress the global error snackbar — errors show under each field, a failed submit says "N answers need attention" and scrolls to the first one, and an error goes away when that answer changes.
- **AFS Dashboard** (`pages/`) — Financial statement dashboards (current and legacy versions).
- **MoHUA Announcements** (`features/announcements/`) — `/announcements` page (`authGuard`, every signed-in user; `?open=<id>` opens one: the API answers with the page that holds it), the "New announcement" dialog and `app-latest-announcements-card` for the home page. The write controls follow `canWrite` from the API, never the access level: only a MoHUA user whose sub-role is explicitly `viewer` can publish or withdraw. Announcements cannot be edited. A 403 on these calls is shown in place instead of logging the user out (`KEEP_SESSION_ON_FORBIDDEN`). The page and dialog use the XVI-FC theme and the MoHUA table styles (`claims-shared`, `claims-ui`); the card keeps the home page look. The message is plain text (never bind it as HTML), dates are Indian calendar days, and the limits in `announcements.models.ts` mirror the API's.
- **OCR** (`admin/ocr/`) — Two-step Gemini OCR validation pipeline. Jobs are submitted via `ocr-validation/`, polled for status, and results shown with extraction metadata and financial validation checks. Key models live in `ocr-validation/ocr-validation-models.ts` (`OcrValidationExtraction`, `OcrValidationBasicCheck`, `OcrValidationResult`). The comparison table (`ocr-comparison-table/`) is a legacy view using a different response schema (`upload-file-ocr/ocr-response.ts`) — do not mix the two.

### Shared Infrastructure

- **Dynamic Form** (`shared/dynamic-form/`) — Schema-driven reactive form builder used across feature modules.
- **24 custom pipes** (`core/pipes/`) — INR formatting, rupee conversion, storage URL rewriting, population formatting, etc.
- **Custom validators** (`core/validators/`) — Date range, cross-field comparison, URL, and password validators.
- **Material module** (`app/material.module.ts`) — Import this module (not individual Material modules) in feature modules.

## Code Conventions

- **Selectors:** components use `app-` prefix (kebab-case); directives use `app` prefix (camelCase) — enforced by ESLint.
- **Prettier:** single quotes, semicolons, trailing commas everywhere, 120-char line width.
- **Strict TypeScript:** `strict: true` plus `noImplicitOverride`, `noImplicitReturns`, `noPropertyAccessFromIndexSignature`.
- CFR spec files (`src/app/features/cfr/**/*.spec.ts`) are excluded from the default Karma run.

## Key Dependencies

| Category         | Library                                                   |
| ---------------- | --------------------------------------------------------- |
| UI               | Angular Material 20, Bootstrap 5                          |
| Maps             | Leaflet 1.9 (CSS included via angular.json global styles) |
| Charts           | Chart.js 4 + chartjs-plugin-datalabels                    |
| PDF/Excel export | jsPDF, pdfmake, pdf-lib, xlsx, jszip, file-saver          |
| Auth             | @auth0/angular-jwt (JWT decoding)                         |
| Alerts           | sweetalert2 11                                            |
