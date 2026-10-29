# Code Review Guide — Library Learning Services and Credits System

> **Purpose:** This guide helps a lecturer or project reviewer find the code
> that implements each user role and the main workflow. It describes the
> repository; it is not evidence that a particular deployment has passed tests.

## 1. Project overview

The application is a local web app built for an INF3 project:

| Layer | Technology | Where to look |
| --- | --- | --- |
| Browser interface | HTML, CSS and JavaScript | `frontend/` |
| HTTP and login | Node.js, Express, server-side sessions | `backend/app.js`, `backend/server.js` |
| Permissions | Role and library membership checks | `backend/auth/`, `backend/middleware/` |
| Business rules | Services for each role | `backend/admin/`, `backend/operator/`, `backend/volunteer/`, `backend/library-user/` |
| SQL database | Microsoft SQL Server, `TIMETOCREDITDB` | `backend/database/` |
| Sessions | Group scheduling, linking, completion | `backend/sessions/` |
| Testing | Automated test cases and browser flows | `test/`, `scripts/browser-*.js` |

**Terminology:** The interface says *Librarian*. Some older code and the
database use *Operator*. These refer to the same application role; do not
rename tables or security role identifiers merely to update presentation text.

## 2. How one browser request works

1. A user signs in through `/login`. `backend/app.js` verifies credentials
   and establishes a server-side session.
2. The browser opens the appropriate role dashboard and loads its scripts,
   including `frontend/admin.js` and the role-specific UI.
3. The browser requests `/api/<role>/<resource>`.
4. `backend/app.js` checks the current session identity and protects
   write requests with CSRF validation.
5. The matching `routes.js` checks the role and acceptable parameters.
6. The role service/repository applies business rules and checks the user's
   assigned or registered libraries.
7. Database code uses the reviewed schema contract and parameterized SQL.
8. The server returns only data allowed for that user; the page displays it.

**Security principle:** Filtering a list in JavaScript is not a substitute
for authorization. Library restrictions are checked again on the backend.

## 3. The four roles

### Admin
- **Frontend:** `frontend/admin.js`.
- **Routes:** `backend/admin/routes.js`.
- **Business rules:** `backend/admin/service.js`, `backend/admin/write-store.js`.
- **Main job:** Manage members of the Admin's assigned library, locations,
  categories and related records; monitor services and transactions.
- **Important safeguard:** Removing a library membership is different from
  deleting a global person. Historical references and balances are protected.

### Librarian (Operator)
- **Frontend:** `frontend/admin.js`, `frontend/credit-wizard.js`.
- **Routes:** `backend/operator/routes.js`.
- **Business rules:** `backend/operator/service.js`,
  `backend/sessions/completion-service.js`,
  `backend/sessions/accounting-service.js`.
- **Main job:** Approve Volunteer services, monitor sessions, confirm
  attendance and process verified time credits.
- **Important safeguard:** Marking a session *Completed* does not itself
  mark users Present or transfer credits.

### Volunteer
- **Frontend:** `frontend/volunteer.js`, `frontend/sessions.js`.
- **Routes:** `backend/volunteer/routes.js`.
- **Business rules:** `backend/volunteer/service.js`,
  `backend/sessions/creation-service.js`,
  `backend/sessions/existing-schema-writer.js`.
- **Main job:** Offer services, respond to requests and create an online
  group session linking one or more approved requests.
- **Important safeguard:** Service and request ownership, approved status,
  same-library memberships, schedule conflicts and duplicate assignment
  are checked server-side before any session write.

### Library User
- **Frontend:** `frontend/library-user.js`, `frontend/sessions.js`.
- **Routes:** `backend/library-user/routes.js`.
- **Business rules:** `backend/library-user/service.js`,
  `backend/sessions/repository.js`.
- **Main job:** Browse approved services in their registered libraries,
  submit requests, view linked sessions, and join at permitted times.
- **Important safeguard:** The Join endpoint checks the user's library
  and approved request, session status, join window, and HTTPS meeting link
  on every request. Opening the link is **not** attendance.

## 4. End-to-end workflow

| Step | Action | Main implementation |
| --- | --- | --- |
| 1 | Volunteer offers an educational service | `backend/volunteer/service.js` |
| 2 | Librarian approves or rejects that service | `backend/operator/service.js` |
| 3 | Library User requests an approved service | `backend/library-user/service.js` |
| 4 | Volunteer approves an eligible request | `backend/volunteer/service.js` |
| 5 | Volunteer saves one group session for approved requests | `backend/sessions/creation-service.js`, `existing-schema-writer.js` |
| 6 | Eligible learners open the session link during its join window | `backend/library-user/routes.js`, `backend/sessions/repository.js` |
| 7 | Librarian marks an eligible session Completed | `backend/sessions/completion-service.js` |
| 8 | Librarian records each learner Present or Absent | `backend/sessions/accounting-service.js` |
| 9 | Librarian reviews and processes credits | `frontend/credit-wizard.js`, `backend/sessions/accounting-service.js` |

**Credit direction:** An attending Library User's library-specific balance
is debited; the Volunteer receives the corresponding credit at the same
library. Each settlement links the confirmed attendance to distinct Earned
and Spent transactions. Absent users are not charged. SQL transactions are
used so a partial write is rolled back.

## 5. Key database tables and relationships

- `Persons` holds personal accounts; role tables (`Itadmins`, `Operators`,
  `Volunteers`, `Library_users`) represent role membership.
- `Libraries` identifies a participating library.
- `Libraryusers_libraries` and `Volunteers_libraries` hold membership
  records and **library-specific** credit balances.
- `Services` and `Service_requests` represent offered support and learner requests.
- `Online_sessions` is the scheduled online event.
- `Session_participants` joins a group session to its approved requests.
- `Session_attendance` records Librarian-confirmed attendance.
- `Session_credit_settlements` links attendance, membership accounts and
  Earned/Spent `Transactions`; settlement records prevent repeat posting.

The removed `Sessions_meetings_backup` table is not required for the active
group-session workflow. Do not delete any other table to make a schema check pass.

## 6. Important settings

Settings are stored in the local, **untracked** `.env` file; do not commit
it or share credentials.

| Setting | Purpose |
| --- | --- |
| `SESSION_CREATION_MODE=existing-schema` | Enables guarded group-session saving |
| `SESSION_COMPLETION_MODE=existing-schema` | Enables eligible session completion |
| `SESSION_ACCOUNTING_MODE=existing-schema` | Enables attendance and real credit settlement |

These switches are independent. A switch does not grant permission to change
database structure or override the backend checks. Credit-processing mode
must only be enabled after schema verification and testing on a disposable
database copy. A production/original database should have a verified backup.

## 7. What to show during code inspection

A useful reading order for a demonstration:

1. **Start:** `backend/server.js` and `backend/app.js`.
2. **Authorization:** `backend/middleware/access.js` and
   `backend/auth/authorization.js`.
3. **Roles:** The four `backend/<role>/routes.js` modules.
4. **Session creation:** `backend/sessions/creation-service.js`.
5. **Group authorization and meeting links:**
   `backend/sessions/repository.js` and `validation.js`.
6. **Attendance and credits:** `backend/sessions/accounting-service.js`.
7. **UI:** `frontend/sessions.js`, `frontend/credit-wizard.js` and
   `frontend/admin.js`.
8. **Tests:** `test/sessions.test.js` and relevant accounting/authorization
   tests in `test/`.

Explain **what is checked**, **why** it is checked, **where** the database is
updated, and **how a failure is handled**.

## 8. Commands for verification

Use PowerShell in the project directory:

```powershell
cd C:\Users\ndlov\TIMETOCREDITAPP
npm.cmd run check
npm.cmd test
npm.cmd run test:browser:sessions
npm.cmd run test:browser:credit-wizard
```

The `npm.cmd test` command preloads
`scripts/isolated-test-config.js` to force the three optional session
creation/completion/accounting settings into a **test-only disabled mode**.
This ensures expected default-deny behaviour stays reproducible even if the
developer's private `.env` opts into those features for a live demo. It does
not modify `.env`, SQL Server, or the running application. Feature-enabled
tests instead inject isolated in-memory services and SQL fixtures.

Some database-native tests intentionally skip when there is no isolated test
server. Do not present skipped tests as passed tests. `npm.cmd start` starts
the app locally; keep the terminal open and stop other processes listening on
port 3000 before launching another server.

A database-only, read-only metadata check can be performed with:

```powershell
npm.cmd run inspect-db -- --output review-schema.json
npm.cmd run check:db-stage -- review-schema.json
```

Avoid reusing an existing output file because the inspector deliberately
refuses to overwrite prior reports.

## 9. Common lecturer questions

**Why four dashboards?** Users perform different actions. Separate role
workspaces reduce confusion and support role-based authorization.

**Why use foreign keys?** They express valid relationships and protect
existing session and financial history from accidental removal.

**Why does a learner not receive credits merely by opening a meeting link?**
Opening a URL does not prove participation. A Librarian must confirm actual
attendance before the credit-processing step.

**Why is there a `Session_participants` table?** One session can have
multiple approved requests, and a request must not be silently attached to
unrelated sessions.

**How do you prevent duplicate credits?** A verified settlement ledger,
unique relationships, repeat checks and a database transaction guard against
reprocessing a completed transfer.

**Why does the application sometimes refuse a database write?** It compares
the real SQL Server metadata to reviewed structures. Unknown columns,
relationships or incomplete metadata access require investigation, not a
shortcut around the database protections.

---

*For design-method explanations, see [Design Methods Implementation](DESIGN_METHODS_IMPLEMENTATION.md). For detailed setup and existing constraints, see the project [README](../README.md).*
