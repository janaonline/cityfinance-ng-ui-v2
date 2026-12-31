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
- **XVI FC** (`features/xvi-fc-module/`) — 16th Finance Commission data entry split into mohua/state/ulb/pmu/doe/admin sub-modules (role-gated via `canMatch` in `xvi-fc-module.routes.ts`) — `pmu-module/` is the MOHUA_PMU reviewer role's placeholder Overview + People and Roles + worklist + form/row review detail pages, sitting between state submission and MoHUA's own review; `doe-module/` is the XVIFC_DOE role's view-only copy of the MoHUA dashboard (it reuses `MOHUA_DASHBOARD_ROUTES` from `mohua-module.routes.ts` — overview, state view, ULB view, read-only form screens — plus its own People and Roles page, and registers none of MoHUA's review/claims routes; the API's `DoeReadOnlyGuard` enforces the same rule); `admin-module/` is the Portal Admin's area (Overview, Scheduled Reminders, ULB List, Manual Review Queue/History, and Review > ULB Submissions at `ulb-submissions` / `ulb-submissions/:formId/:ulbId`: one form's ULBs, its read-only view, and the admin actions the API's `xvi-fc/admin/form-actions` offers for it from `formjsons.adminWorkflow`, e.g. returning a submitted SLB to the ULB, one at a time, for the ticked rows, or for every eligible ULB of a picked State after a preview, plus the audit timeline; buttons and dialog fields are built from the API response, not hardcoded). MoHUA, PMU and DoE People and Roles pages are all `shared/roles-teams-overview/` driven by a `RolesTeamsConfig` in route data. Their profile verification takes the no-entity "mohua" flow. Sidebar rows for PMU/DoE are database rows seeded by the API's `seed:xvifc-pmu-doe-menu` script — plus `shared/` (dynamic form pieces, profile verification, years selection, and the role-neutral `status-history/` click-the-status-pill timeline dialog reused by any reviewer worklist via `ReviewWorklistColumn.historyLoader`, and the read-only `status-summary-cards/` overview cards fed by a worklist endpoint's `data.summary`) and `styles/` (theme/layout partials) used across all five. The ULB/State/MoHUA `data-hub` routes lazy-load `features/dalgo/` (`DalgoComponent`, an embedded Superset "Municipal Finance" dashboard): MoHUA sees the full Superset filter bar, State/ULB get the bar hidden with their own state (and ULB name) pre-applied from `AuthService`'s user (`stateName`/`name`); State/ULB users only get the Data Hub sidebar item and dashboard when their state is in `DALGO_ENABLED_STATES` (Andhra Pradesh, Telangana, Kerala) — `XvifcModuleService.loadSideMenu` strips the item via `filterDataHubItem`. Superset only allows framing from allow-listed origins (not `localhost:4300`). MoHUA's Office Memorandum page (`mohua-module/om-generation/om-letter/`) shows the OM in `om-rich-editor/`, the app's only TipTap editor (`@tiptap/*` pinned at 3.35.0): the whole OM is stored as TipTap JSON, autosaved (2 s pause or blur) with a revision the API checks (409 = edited elsewhere, reload), editable as a draft (the list's Generate OM button; No./Dated boxes sit above it) and straight after Generate (a generated OM opened with View OM, or one whose signed copy is uploaded, is read-only; the API itself accepts edits until the signed upload); the API allowlists the nodes and marks and prints the PDF from that JSON, so a new toolbar feature needs the API sanitizer and PDF renderer to learn it too.
- **XVI FC Form** (`features/xvi-fc-form/`) — Form submission for 16th FC; protected by `authGuard`.
- **Public Dalgo dashboards** (`features/dalgo/public/`) — no-login `dalgo/:pageType` route (served at `/fc/dalgo/<pageType>` in built apps, `/dalgo/<pageType>` under `ng serve`; no guard) embedding one of four Superset dashboards (`market_readiness`, `ap_dashboard`, `nmam_city_response_dashboard`, `rt_municipal_finance_dashboard`) from `PUBLIC_DASHBOARD_REGISTRY` in `public/dalgo-public.config.ts`; full filter bar, no role-based filters, unknown slug shows an error. Both the public and the role-based dashboards embed through the shared `SupersetEmbedService` (`features/dalgo/superset-embed.service.ts`) and must not import each other: to remove the public pages, delete `features/dalgo/public/` and the `dalgo/:pageType` route in `app.routes.ts`.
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

| Category | Library |
|---|---|
| UI | Angular Material 20, Bootstrap 5 |
| Maps | Leaflet 1.9 (CSS included via angular.json global styles) |
| Charts | Chart.js 4 + chartjs-plugin-datalabels |
| PDF/Excel export | jsPDF, pdfmake, pdf-lib, xlsx, jszip, file-saver |
| Auth | @auth0/angular-jwt (JWT decoding) |
| Alerts | sweetalert2 11 |
