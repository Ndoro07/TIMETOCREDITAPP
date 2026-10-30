'use strict';

// Unit and API tests exercise the application's default-disabled feature
// gates using isolated in-memory fixtures. They must not inherit a developer's
// local .env settings, which may enable real SQL Server writes for a demo.
//
// This file is loaded ONLY by the "npm test" command using Node --require.
// A later dotenv.config() call does not override these already-set values.
// Do not import this file from backend/server.js or application code.
const features = [
  'SESSION_CREATION_MODE',
  'SESSION_COMPLETION_MODE',
  'SESSION_ACCOUNTING_MODE'
];

for (const name of features) {
  process.env[name] = 'test-disabled';
}
