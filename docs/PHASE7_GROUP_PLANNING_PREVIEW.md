# Phase 7 — Volunteer group-session conflict preview

**Status: development draft; preview-only; no SQL Server migration or new session writer.**

## What is built

The Volunteer Schedule Session / Create Group Session form already loads:
- approved, unassigned requests for **their** approved services;
- only the Volunteer’s registered libraries;
- reviewed `Timeslots` between 10:00 and 18:00, using South African civil time.

This milestone strengthens **Validate Session Plan**:
1. It validates the selected service, owned library, request membership/status, time range, date and HTTPS meeting link as before.
2. For the selected learners and owning Volunteer, it queries existing **linked** sessions via `Session_participants → Service_requests → Services → Volunteers_libraries`. Selected learner IDs are derived by SQL from the same eligible request source; no browser identity or cross-library claims are trusted.
3. It rejects overlapping intervals, allowing adjacent times, and refuses to claim availability if a relevant existing linked session has an invalid or ambiguous date/time. All returned SQL rows are internal; the response gives only a generic conflict message.
4. If clear, it displays a review card showing the submitted service, library, time, platform and selected approved requests. It is still a **preview**, not a reservation.

The read queries run through the existing strict `desktop-participants-v1` schema guard and serializable read transaction. The preview performs two guarded reads separated in time: eligibility and linked-session conflicts. A concurrent update between them or afterward can invalidate the preview. **No lock or reservation is held across the page preview**, and the server must fully revalidate both within the eventual authorized write transaction.

## Known limitations and safety boundary

- No live creation, inserts, migration, scheduling entitlement, attendance or time-credit writes are enabled. All Phase 7 capability flags remain false and the new tables/procedure remain separately blocked pending permission/schema/native review.
- Only sessions with a current `Session_participants` link can be associated with an actor in the existing source schema. Unlinked or irreparably corrupted historical sessions have no verifiable actor association; a successful preview cannot certify they are conflict-free. That requires a separate reviewed ownership/binding model for safe creation.
- Conservative overlap screening includes recorded cancelled/completed linked sessions when exact status semantics cannot be independently proven. This may require operator review rather than silently allowing a conflicting booking.
- Existing session meeting links, private data about unrelated learners, and records from the legacy backup table are never exposed through the preview.

## Local checks

From the **separate** `TIMETOCREDITAPP-compat` checkout after fetching this branch:

```powershell
npm.cmd run check
node --test test/sessions.test.js
npm.cmd test
```

Optional isolated Chromium review (after Playwright's browser is installed):
```powershell
npm.cmd run test:browser:sessions
```

The browser and default automated tests use isolated in-memory fixtures; they do **not** write to the real SQL Server. A later reviewed writer rollout requires a disposable SQL Server copy, independent-connection races, native permission and rollback verification, and explicit authorization before modifying the real database.
