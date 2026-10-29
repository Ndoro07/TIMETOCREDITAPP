'use strict';

// My Joined Sessions — read-only, confirmed attendance.
//
// A scheduled session, an approved request and opening a meeting link do NOT
// prove attendance. Only a Librarian's explicit Present confirmation stored
// in Session_attendance qualifies for this list.
//
// Both metadata inspection and the SQL read require the EXACT reviewed Phase 8
// schema. SQL also checks the signed-in learner, active local memberships,
// valid approved session links and the confirming Librarian's assigned library.
const { createReadQuery } = require('../database/read-query');
const { inspectSchema } = require('../database/schema');
const { verifyAttendanceStage } = require('../database/stages');
const { AccessError, validId } = require('../auth/authorization');
const { SESSION_CTE } = require('../sessions/repository');
const { statusSql } = require('../auth/statuses');

const REQUIRED_STAGE = 'desktop-participants-v1';
const UNAVAILABLE_REASON =
  'My Joined Sessions requires the reviewed attendance database structure. ' +
  'Confirmed attendance is not available until the schema can be verified.';

// The read-query transaction must also verify the Phase 8 extension.
// Return the participant stage only AFTER that verification so the existing
// SQL scope markers are expanded without allowing an unreviewed schema.
const protectedRead = createReadQuery(undefined, {
  verifySchema: recordsets => {
    verifyAttendanceStage(recordsets);
    return REQUIRED_STAGE;
  }
});

// Reuse the existing SQL-scoped session bindings, including anti-joins that
// exclude damaged or cross-library session/request assignments.
const JOINED_SOURCE = `
  SELECT
    attendance.attendance_id AS id,
    active_session.id AS session_id,
    active_session.session_title,
    active_session.service_name,
    active_session.volunteer,
    active_session.library_name,
    active_session.library_id,
    active_session.session_date,
    active_session.start_time,
    active_session.end_time,
    active_session.platform,
    active_session.status_name,
    CAST(N'Present' AS nvarchar(20)) AS attendance_status,
    attendance.confirmed_at_utc
  FROM authorized active_session
  JOIN valid_links learner
    ON learner.session_id = active_session.id
   AND learner.library_id = active_session.library_id
   AND learner.user_person_id = @personId
  JOIN dbo.Session_attendance attendance
    ON attendance.participant_id = learner.participant_id
   AND attendance.attended = 1
  JOIN dbo.Operators confirming_librarian
    ON confirming_librarian.operator_id = attendance.confirmed_by_operator_id
   AND confirming_librarian.library_id = learner.library_id
  JOIN dbo.Statuses session_status
    ON session_status.status_id = active_session.status_id
  WHERE (
    (${statusSql('session_status', 'completed')})
    OR (${statusSql('session_status', 'processed')})
  )
  AND (
    SELECT COUNT(*)
    FROM valid_links another
    WHERE another.session_id = active_session.id
      AND another.user_person_id = @personId
  ) = 1
`;

function createJoinedSessionHistory({
  inspect = inspectSchema,
  query = protectedRead
} = {}) {
  return Object.freeze({
    async list(personId, libraryId, options = {}) {
      if (!validId(personId) || (libraryId != null && !validId(libraryId))) {
        throw new AccessError('Valid Library User membership is required.', 403);
      }

      // A schema mismatch is not an empty attendance history. Return an
      // explicit unavailable state; do not guess participation from requests.
      try {
        verifyAttendanceStage(await inspect());
      } catch {
        return {
          available: false,
          reason: UNAVAILABLE_REASON,
          rows: [],
          total: null,
          scope: 'confirmed-attendance'
        };
      }

      const page = options.page || 1;
      const pageSize = options.pageSize || 20;
      const parameters = {
        personId,
        libraryId: libraryId ?? null,
        role: 'Library User',
        search: options.search || '',
        offset: (page - 1) * pageSize,
        pageSize
      };

      const filters = [
        "(@search='' OR CHARINDEX(@search,CONCAT(session_title,' ',service_name,' ',volunteer,' ',library_name))>0)"
      ];
      if (options.id) {
        filters.push('id=@id');
        parameters.id = options.id;
      }

      const where = filters.join(' AND ');
      const joinedCte = SESSION_CTE + ', joined_sessions AS (' + JOINED_SOURCE + ')';
      const results = await query(
        joinedCte + ' SELECT COUNT(*) AS total FROM joined_sessions WHERE ' + where + '; ' +
        joinedCte + ' SELECT * FROM joined_sessions WHERE ' + where +
        ' ORDER BY session_id DESC,id DESC OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;',
        parameters,
        { requiredStage: REQUIRED_STAGE, serializable: true }
      );

      return {
        available: true,
        rows: results[1],
        total: results[0][0].total,
        page,
        pageSize,
        scope: 'confirmed-attendance'
      };
    }
  });
}

module.exports = {
  createJoinedSessionHistory,
  JOINED_SOURCE,
  UNAVAILABLE_REASON
};
