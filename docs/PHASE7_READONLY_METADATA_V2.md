# Phase 7 read-only metadata export v2

This Stage 1 branch does not admit `desktop-participants-v1`, install SQL, or enable any Phase 7 write. It prepares a safer private metadata report for later human review and makes participant session reads fail closed when one request is linked to multiple sessions.

The exporter reads SQL Server catalog metadata only. Default expressions are held in memory just long enough to calculate a SHA-256 fingerprint; the JSON contains no raw default, CHECK, filtered-index or module definition. Identity seed/increment and database collation are exported as catalog facts. A strict output allowlist rejects unknown top-level collections, application records, raw SQL definitions and credential-shaped fields before a file can be created.

The export remains private and matches the existing `schema-report*.json` ignore rule. It is created with exclusive-create semantics and will not overwrite an existing report. A matching report is review evidence only: this branch does not add it to production stage detection or create an approved source/target contract.

From PowerShell in the repository root, run:

```powershell
npm run inspect-db -- --output .\schema-report.json
```

The command performs no DDL or application-table query. Preserve the report outside Git and provide it privately for the next contract-review stage.
