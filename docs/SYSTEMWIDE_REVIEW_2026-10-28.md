# Systemwide review and safe UX improvements — 28 October 2026

## Review scope

Code review of the `phase-8-attendance-and-credit-implementation` branch, including:
- All four authenticated workspaces: Administrator, Librarian/Operator, Volunteer, Library User
- Shared layout, page navigation, forms, filters, lists, services, requests, sessions, and credits
- Node.js/Express authentication, session/CSRF protection, library-scoped repositories and routes
- Phase 8 attendance, transaction ledgers and the four-step Librarian settlement wizard
- Isolated unit/browser tests, documentation and deployment restrictions

**This was a GitHub code review, not an interactive test of the user's laptop or
original SQL Server instance.** The original database was not connected to,
migrated or written to. Runtime and native SQL verification remain separate.

## Confirmed architecture and safeguards

- Every protected backend request reloads identity and registered-library permissions.
- Role guards and authorization checks are server-side; client navigation is not
  relied upon for permission enforcement.
- Reads and writes use parameterized SQL and reviewed schema contracts.
- A service request does not deduct time credits.
- Phase 8 credits are conditional on a verified completed session, explicitly
  confirmed attendance, exact membership accounts and guarded atomic settlement.
- The credit-processing wizard delegates to the existing settlement backend rather
  than introducing a second accounting implementation.
- Workspaces already have search/filter, detail dialogs, status indications and
  responsive sidebar navigation; these have not been rebuilt.

## Improvements in this review branch

### Role-aware Help guide

A small Help button in the existing header opens a native accessible dialog,
with four role-specific workflows and links to pages that already exist.
The guide distinguishes request approval, session completion, attendance and
credit settlement. It does not represent unverified features as available.

### Status explanations

Short optional expanders on Services, Requests, Sessions and Transaction History
describe what statuses mean and, importantly, **what they do not prove**.
For example, a Completed session does not automatically establish attendance
or transfer credits.

### Safe export of current list page

A download button on populated list pages exports *only the already displayed
columns and records* from that authenticated, library-scoped API response.
It does not fetch additional rows, expose internal identifiers, change data, or
bypass server filtering. It uses explicit "current page" wording, UTF-8, CSV
quoting and formula-injection escaping for spreadsheet safety.

Official Librarian/Admin reports retain their existing dedicated report CSV.

## Outstanding items before lecturer demonstration or deployment

1. **Native SQL Server verification:** Run the skipped database-dependent tests
   against a separately marked disposable copy, not the original instance.
   Review migration/credit schema gates; do not activate them merely to make
   the wizard show a Process button.
2. **My Joined Sessions:** Do not infer joining or attendance from an approved
   request or an opened meeting link. The existing fail-closed unavailable state
   remains until a verified join/attendance source and authorization rules exist.
3. **Production readiness:** The current app uses in-memory sessions and
   rate limits for local development. HTTPS, a persistent session store,
   production observability and a deployment plan require separate review.
4. **Regression testing:** Run the project tests and role-specific browser suites
   on the actual development environment. Visual and native SQL checks are not
   proven by passing isolated browser fixtures.
5. **Documentation:** Older Phase 6/7 narrative describes earlier review stages;
   follow the current Phase 8 restrictions and branch-specific notes instead.

## Suggested local commands (PowerShell)

Check the branch and working tree before updating:

```powershell
git status
git branch --show-current
```

After reviewing/merging the feature pull request into the current Phase 8
development branch:

```powershell
git pull --ff-only origin phase-8-attendance-and-credit-implementation
npm.cmd run check
npm.cmd test
npm.cmd run test:browser:workspace-ux
npm.cmd run test:browser:librarian
npm.cmd run test:browser:volunteer
npm.cmd run test:browser:library-user
npm.cmd run test:browser:credit-wizard
```

The browser suites require Playwright Chromium. These fixture-based commands
do not deliberately connect to the original SQL Server; do not execute
`scripts/proposals/*.sql` against it.
