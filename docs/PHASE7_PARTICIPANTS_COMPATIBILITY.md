# Phase 7: reviewed participant-schema compatibility (draft)

This branch targets **read access and existing role-scoped application behavior**, not new session creation. It builds on Draft PR #17 (`phase-7-readonly-metadata-v2`) and leaves the SQL Server database unchanged.

## Evidence reviewed

A private, metadata-only V2 export was obtained from the actual Windows SQL Server instance on 27 October 2026. It was reviewed without committing the report.

| Metadata | Verified value |
| --- | --- |
| Database | `TIMETOCREDITDB` |
| Database collation | `SQL_Latin1_General_CP1_CI_AS` |
| `VIEW DEFINITION` | `1` |
| Tables / columns | 20 / 93 |
| Indexes / index-column entries | 20 / 21 |
| Foreign keys / FK-column entries | 26 / 26 |
| Check constraints / triggers | 0 / 0 |
| SQL defaulted columns | 4 |
| Report byte SHA-256 | `ed7943658ffd385248c9c324fc36ef3c6c6a71f20407aacd547e1cf14d12a82e` |

The report includes `Session_participants(PARTICIPANT_ID, SESSION_ID, REQUEST_ID)`, its participant primary key and unique `(SESSION_ID, REQUEST_ID)` constraint, two enabled and trusted `NO_ACTION` foreign keys, and the six-column `Sessions_meetings_backup`. There is no active `Sessions_meetings`. The backup is historical and must never authorize sessions or meeting URLs.

The committed `desktop-participants-v1.json` contract contains **structural metadata only**, including identity seed/increment, default-expression hashes, and the database collation. It includes no application records, credentials or SQL definitions. During preparation its five metadata collections (93 column rows, 21 index-column rows, 26 FK rows, zero checks, zero triggers) were normalized and independently matched against the private report; the offline verifier below also performs exact per-field matching and checks the full source SHA-256.

## Production guard and limits

`detectStage` now permits the reviewed **exact** `desktop-participants-v1` shape, subject to the original complete metadata checks and the V2 database collation check. Historical stages remain admitted without relying on the synthetic fixture. The fixture now has the distinct name `desktop-participants-fixture-v1`, and is only used in isolated tests.

This does **not** disable the read/write schema transaction guard. Missing, extra or altered indexes, FKs, columns, defaults, identity attributes or collation must fail closed. Role and library authorization remains server-side. The session reader refuses sessions with conflicting services, owners, memberships or the same request assigned across multiple sessions, and never reads backup rows as current assignments.

**All Phase 7 write/attendance/credit gates remain false.** The proposed scheduling SQL and schema extensions remain blocked; no migration, seed, session creation, credit transfer or change to the user's SQL Server has been performed. Existing administrative/user CRUD remains under its separate established permissions and guarded paths, not the disabled session writer.

Native SQL Server concurrency tests and live application/browser login tests have **not** been run by this GitHub-only change. The approval to merge must follow independent local validation.

## Verify on the Windows laptop without changing SQL Server

The user has an existing checkout at `C:\Users\ndlov\TIMETOCREDITAPP` and a separate Stage 1 checkout at `C:\Users\ndlov\TIMETOCREDITAPP-stage1`. Preserve both and their untracked files. From the original Git folder:

```powershell
git fetch origin
git worktree add --detach ..\TIMETOCREDITAPP-compat origin/phase-7-reviewed-participants-compatibility
cd ..\TIMETOCREDITAPP-compat
npm.cmd ci
```

For local SQL Server access only, copy the existing ignored `.env` into the new folder **if no `.env` exists**, and do not post its contents. Then run the checks:

```powershell
npm.cmd run verify:participant-contract -- ..\TIMETOCREDITAPP-stage1\schema-report-v2.json
npm.cmd run check:db-stage -- ..\TIMETOCREDITAPP-stage1\schema-report-v2.json --compare desktop-participants-v1
npm.cmd run check
npm.cmd test
```

The verifier reads the **local** report, checks its SHA-256 and exact reviewed fields, and does not execute SQL. The schema diagnostic reads that report offline. Default automated tests use fixtures, not the laptop SQL Server; they may skip native database tests. Do not run `npm audit fix` or migrations as an attempted schema repair.

After checks pass, `npm.cmd start` may be used for careful login/dashboard **read** testing on `http://127.0.0.1:3000` (stop the old server first to free port 3000). Check that Admin/Librarian access is restricted to their assigned library, Volunteer/Library User to their registrations, and that unlinked/ambiguous sessions remain unavailable. Do not exercise write flows against production for testing.

If the source report changes, do not update the approved contract automatically: collect and review a new safe metadata-only export, examine all differences, and request explicit approval for any change.

## Review gates

Before merging: verify source report authenticity and byte SHA-256 locally; run JavaScript syntax and all nonnative tests, verify four-role login against the actual Windows database, verify server-side library restrictions and session redactions, review all defaults and backup dependencies, and ensure feature flags remain disabled. Any new session write requires a separate approved schema, disposable SQL Server copy and independent-connection race/rollback tests.
