# Implemented Design Methods

**Project:** Library Learning Services and Credits System (INF3)  
**Technology:** HTML, CSS, JavaScript, Node.js/Express and Microsoft SQL Server (TIMETOCREDITDB)  
**Reference:** Existing application on `phase-8-attendance-and-credit-implementation`. This document describes the application as it exists; it does not enable unfinished database functions.

## 1. User-Centered Design (UCD)

**Implementation:** The application has four role-specific workspaces:

| Role | Main tasks | Library access rule |
| --- | --- | --- |
| Administrator | Register members, maintain library information, manage reference data, monitor activity | Only assigned-library membership management |
| Librarian (internal Operator role) | Review volunteer services, oversee requests and sessions, verify/process eligible credit records | Only assigned library |
| Volunteer | Offer educational services, respond to requests, plan sessions and view recorded credits | Only registered libraries and owned services |
| Library User | Browse approved services, request help, join eligible sessions and view personal records | Only registered libraries and own requests |

**User-facing implementation:** `frontend/guide.html` gives a role-by-role guide. It is reachable from the homepage and the protected workspace header. Buttons are ordinary links, so the guide requires no JavaScript and remains available while API data is unavailable.

**Check:** Sign in with each role and verify the dashboard, menu and accessible library scope. Do not test another role using only hidden UI controls: the backend must deny unauthorised access.

## 2. Prototyping

**Implementation:** Existing HTML/CSS dashboards, responsive tables, forms and dialogs function as interactive prototypes. The user guide is an additional static prototype for the complete learning journey and role responsibilities.

**Check:** Review the login page, dashboard, navigation, request form and session screens at desktop and 390px mobile widths. Use real labels and realistic records, not placeholder IDs.

## 3. Iterative Design

**Implementation:** Each app phase iterates on the previous one. This branch is a low-risk improvement: guide, navigation link and accessible interactions, without rewriting the APIs or database.

**Check:** Run the isolated tests before and after UI revisions:
```powershell
npm.cmd run check
npm.cmd test
npm.cmd run test:browser:sidebar
npm.cmd run test:browser:volunteer
npm.cmd run test:browser:library-user
```
Run a desktop/mobile review as a separate usability check. Native SQL Server checks require the documented isolated environment and must not be treated as passing merely because fixture tests pass.

## 4. Database Design (Crow's Foot ERD)

The SQL Server schema contract is recorded in `backend/database/admin-schema.json`. The following diagram shows **principal foreign-key relationships confirmed by that contract**, rather than proposing a new database. Crow's Foot `o{` means zero or many child rows. Actual column nullability and optionality must be read from the schema contract.

```mermaid
erDiagram
  Persons ||--o{ Itadmins : person_id
  Persons ||--o{ Operators : person_id
  Persons ||--o{ Volunteers : person_id
  Persons ||--o{ Library_users : person_id
  Libraries ||--o{ Itadmins : library_id
  Libraries ||--o{ Operators : library_id
  Libraries ||--o{ Volunteers_libraries : library_id
  Libraries ||--o{ Libraryusers_libraries : library_id
  Volunteers ||--o{ Volunteers_libraries : volunteer_id
  Library_users ||--o{ Libraryusers_libraries : luid
  Volunteers_libraries ||--o{ Services : vlid
  Services ||--o{ Service_requests : service_id
  Library_users ||--o{ Service_requests : luid
  Service_requests ||--o{ Transactions : request_id
  Operators ||--o{ Transactions : operator_id
  Service_categories ||--o{ Services : category_id
  Statuses ||--o{ Services : status_id
  Statuses ||--o{ Service_requests : status_id
  Statuses ||--o{ Online_sessions : status_id
```

Other confirmed relationships include `Cities -> Locations -> Libraries`, `Persons -> Locations`, `Transaction_types -> Transactions`, and `Statuses -> Transactions`. **Important:** Do not invent a direct `Online_sessions -> Service_requests` foreign key merely because the workflow involves requests and sessions. Session/request linking depends on the verified version of the database contract and application adapter. Any ERD submitted to a lecturer should be regenerated from the actual SQL Server metadata if the laptop schema differs.

## 5. User Interface (UI) Design

**Implementation:** The system uses common branding, dashboards, forms, tables and status messages. This branch adds:

- A responsive guide page with accessible headings, navigation landmarks, skip link and step numbers.
- A visible, keyboard-accessible **Guide** link in the workspace header; it opens in a separate tab to preserve a user's in-progress form.
- Reduced-motion rules and a consistent focus indicator for the added interactive link.

**Check:** Tab through the guide and header; verify readable text at 320px, 390px and desktop widths. Screen-reader navigation should expose a main heading and four role subheadings.

## 6. Process Design

**Workflow implemented/documented:**

```mermaid
flowchart TD
  A[Admin registers library membership] --> B[Volunteer offers educational service]
  B --> C{Librarian approves?}
  C -- No --> D[Volunteer reviews feedback]
  C -- Yes --> E[Library User browses approved service]
  E --> F[Library User sends service request]
  F --> G{Volunteer accepts eligible request?}
  G -- No --> H[Request rejected]
  G -- Yes --> I[Schedule session when supported]
  I --> J[Eligible users join online session]
  J --> K[Verify attendance]
  K --> L[Process credits when enabled]
  L --> M[View recorded balance and transactions]
```

A service approval is **not** the same as request approval; a meeting link is **not** attendance; and a scheduled session is **not** automatic credit settlement.

## 7. Modular Design

**Implementation:** Existing backend features are separated into modules:

- `backend/admin/` — administrator actions and library scoping
- `backend/operator/` — librarian decisions and records
- `backend/volunteer/` — volunteer services and requests
- `backend/library-user/` — eligible browsing and member requests
- `backend/sessions/` — session planning, creation adapters and accounting safeguards
- `backend/auth/` and `backend/middleware/` — authentication and authorization
- `frontend/` — shared UI assets and role-specific rendering

No files or APIs were renamed in this implementation.

## 8. Role-Based Design and Security

**Implementation:** Permissions are checked by the Node/Express backend using the logged-in identity and allowed library membership. Client-side menus improve usability but are never the security boundary. Server-side permission checks must remain in place for each read and write.

**Check:** Use a logged-in user from library A to attempt a request for library B. Confirm the backend rejects the request, even if the URL is changed manually. Check users cannot view another member's private request or mutate credits outside the enabled settlement flow.

## Other design approaches used

- **Top-down:** Start with four user roles, then divide their tasks into dashboard pages, routes and database queries.
- **Bottom-up:** Reuse verified database contracts, shared forms, status labels, and API helpers to build the larger workflows.
- **Structured design:** Follow distinct input, validation, processing and output stages for each operation.
- **Object-oriented concepts:** Some JavaScript objects encapsulate related page settings and state, although the app is primarily modular JavaScript rather than a class-based object-oriented system.

## Scope and acceptance for this change

| Requirement | Evidence | Verification |
| --- | --- | --- |
| Role-specific, beginner-friendly workflow explanation | `frontend/guide.html` | Visit `/guide.html`; inspect all four role sections |
| Guide reachable without guessing a URL | Homepage and workspace header links | Click each link; verify destination |
| Mobile and keyboard navigation | `frontend/guide.css`, `frontend/design-accessibility.css` | Mobile view, Tab and Enter |
| No change to production permissions or SQL | Static frontend and documentation changes only | Compare patch and run tests |
| Preserve unverified / disabled workflow warnings | Guide explicitly qualifies session and credit capabilities | Read availability notice |

**Database safety:** This change performs no migration, no credit transfer, no seed data update and no live SQL Server write. It should be reviewed on the project branch and tested before merging into the presentation branch.
