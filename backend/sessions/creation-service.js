'use strict';

// Volunteer group-session application service.
//
// Responsibilities:
// 1. Check whether the reviewed session-saving mode is enabled.
// 2. Verify the authenticated Volunteer and the requested library.
// 3. Pass the validated request to the database writer.
// 4. Return a safe, minimal response to the browser.
//
// Session persistence, duplicate prevention and SQL transactions belong to
// existing-schema-writer.js, not to this HTTP-facing service.
const { AccessError, validId } = require('../auth/authorization');
const { id } = require('../admin/validation');
const { WRITE_REASON } = require('./repository');
const phase7 = require('../config/phase7');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createSessionCreationService({ commit, capabilities = phase7 } = {}) {
  // A dependency-injected commit function allows tests to run without SQL.
  // Its promise must resolve only after the database transaction commits.
  if (commit !== undefined && typeof commit !== 'function') {
    throw Error('Invalid session commit adapter');
  }

  // Classroom mode uses existing reviewed tables; the advanced writer remains
  // separately gated. The environment setting is OFF unless explicitly set.
  const existingSchemaMode =
    commit === undefined &&
    process.env.SESSION_CREATION_MODE === 'existing-schema';

  if (existingSchemaMode) {
    commit = require('./existing-schema-writer').createExistingSchemaWriter().commit;
  }

  if (commit === undefined) {
    const adapter = require('./sql-adapter').createSqlSessionAdapter({ capabilities });
    if (adapter.available) {
      commit = adapter.commit;
    }
  }

  const available =
    (existingSchemaMode || capabilities.sessions === true) &&
    typeof commit === 'function';

  return Object.freeze({
    available,

    async create(context, body, operationKey) {
      if (!available) {
        throw new AccessError(WRITE_REASON, 405);
      }
      if (context.role !== 'Volunteer' || !validId(context.personId)) {
        throw new AccessError('Volunteer authentication required.', 403);
      }
      if (typeof operationKey !== 'string' || !UUID.test(operationKey)) {
        throw new AccessError('A valid Idempotency-Key UUID is required.', 400);
      }

      const libraryId = id(body?.library_id);
      if (context.libraryId != null && context.libraryId !== libraryId) {
        throw new AccessError('Access denied for this library.', 403);
      }

      // The writer rechecks ownership and eligible requests inside its SQL
      // transaction. A client-supplied library ID is never authorization.
      const result = await commit(
        { ...context, libraryId },
        body,
        operationKey.toLowerCase()
      );

      // A committed response must identify exactly one saved or replayed
      // session, with no ambiguity about whether the write succeeded.
      if (
        !result ||
        result.created === result.replayed ||
        typeof result.created !== 'boolean' ||
        typeof result.replayed !== 'boolean' ||
        !validId(result.session?.session_id) ||
        !Number.isInteger(result.linked_requests) ||
        result.linked_requests < 1 ||
        result.linked_requests > 100
      ) {
        throw Error('Invalid committed session result');
      }

      // Only these reviewed fields may be returned to the Volunteer.
      const columns = [
        'session_id', 'session_title', 'session_date', 'start_time',
        'end_time', 'platform', 'join_link', 'note', 'status_id'
      ];
      const session = Object.fromEntries(
        columns
          .filter(key => Object.hasOwn(result.session, key))
          .map(key => [key, result.session[key]])
      );

      return {
        saved: true,
        replayed: result.replayed,
        session,
        linked_requests: result.linked_requests,
        message: result.replayed
          ? 'This scheduling operation was already saved. The existing session is shown.'
          : 'Session created for all selected requests. No attendance or credits were recorded.'
      };
    }
  });
}

module.exports = { createSessionCreationService };
