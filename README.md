# Library Learning Services and Credits System

INF3 university project, Phase 1: an HTML/CSS homepage, Express server, and read-only SQL Server connectivity check. No login, dashboards, role logic, sessions, password handling, or database migrations are implemented yet. bcryptjs and express-session are installed for later phases.

## Windows setup (VS Code / PowerShell)

1. Install Node.js 24 LTS (Node 22 or later supported), Git, and Microsoft ODBC Driver 18 for SQL Server. Use matching 64-bit Node and ODBC installations. The native msnodesqlv8 dependency may require Visual Studio C++ Build Tools if a prebuilt binary is unavailable.
2. Clone this repository and open its folder in VS Code.
3. Run:

   ```powershell
   npm ci
   Copy-Item .env.example .env
   ```

   Copy only if `.env` does not already exist. Edit `.env` for your machine:

   ```dotenv
   PORT=3000
   DB_SERVER=LAPTOP-PK6NTIG6
   DB_INSTANCE=SQLEXPRESS
   DB_NAME=TIMETOCREDITDB
   DB_ODBC_DRIVER=ODBC Driver 18 for SQL Server
   DB_ENCRYPT=true
   DB_TRUST_SERVER_CERTIFICATE=true
   ```

4. Ensure your existing SQL Server Express service is running and the Windows account running VS Code/Node already has access to `TIMETOCREDITDB`. Windows Authentication uses this process account, not a SQL username/password. Do not add credentials to `.env`.
5. Run `npm start` or `npm run dev` for automatic restart on backend file changes. Open `http://127.0.0.1:3000` locally.
6. Open `http://127.0.0.1:3000/test-db` locally, or run:

   ```powershell
   Invoke-RestMethod http://127.0.0.1:3000/test-db
   ```

   Expected success: `{"databaseName":"TIMETOCREDITDB"}`. This is the actual connected database name returned by SQL Server.

`DB_SERVER` is the host only; `DB_INSTANCE` is the named instance. Together they select `LAPTOP-PK6NTIG6\SQLEXPRESS`. The ODBC driver name must exactly match an installed driver. Named-instance discovery can require SQL Server Browser and the instance's supported connection protocols. Diagnose these locally; do not expose SQL Server to the Internet for cloud testing.

`DB_TRUST_SERVER_CERTIFICATE=true` is provided for a local SQL Express self-signed certificate. For a properly trusted certificate, use `false`. Encryption stays enabled. `.env` is ignored by Git; `.env.example` contains settings only.

## Database safety and scope

The only application SQL statement is `SELECT DB_NAME() AS databaseName;`. No tables, views, records, or schema are created or changed. No existing table layout or SQL views are assumed. The connection is opened on demand and closed after each diagnostic request; the homepage does not need SQL Server. Connection and query timeouts are ten seconds each.

`/test-db` returns HTTP 503 with a generic message if configuration or connectivity fails; details appear in the local server console. The server binds to loopback for local development. This diagnostic is not intended for public deployment.

Cloud development does not imply access to the laptop's Windows identity or SQL Server instance. A real Windows Authentication connection must be verified on the Windows laptop. No credentials or SQL permissions are provisioned by this project.

## Checks

```powershell
npm run check
npm test
```

The three HTTP tests cover the homepage/assets, successful database response using an injected stub, and a failed database response. They do not validate a real SQL Server connection. Follow step 6 on Windows for that integration check.

## Structure

- `frontend/`: static HTML and CSS.
- `backend/server.js`: local server entry point.
- `backend/app.js`: Express routes and static file serving.
- `backend/config/environment.js`: environment loading and connection settings.
- `backend/database/connection.js`: Windows Authentication connection and read-only query.
- `test/`: HTTP tests using Node's built-in test runner.
- `.env.example`: local configuration template.
- `package.json` and `package-lock.json`: scripts and reproducible dependency versions.

Future phases will implement authentication and library-scoped roles after inspecting the existing database structure, without assuming schema details.
