const { withConnection } = require('./connection');

// Identifiers are fixed here; values from the browser are always parameters.
async function findByUsername(username) {
  return withConnection(async (pool, sql) => {
    const result = await pool.request().input('username', sql.VarChar(50), username).query(`
      SELECT person_id, password FROM Persons WHERE username = @username;
    `);
    return result.recordset;
  });
}

async function loadIdentity(personId) {
  return withConnection(async (pool, sql) => {
    const result = await pool.request().input('personId', sql.Int, personId).query(`
      SELECT person_id, first_name, role, password FROM Persons WHERE person_id = @personId;
      SELECT 'Admin' AS role, itadmin_id AS role_id FROM Itadmins WHERE person_id = @personId
      UNION ALL SELECT 'Operator', operator_id FROM Operators WHERE person_id = @personId
      UNION ALL SELECT 'Volunteer', volunteer_id FROM Volunteers WHERE person_id = @personId
      UNION ALL SELECT 'Library User', luid FROM Library_users WHERE person_id = @personId;
      SELECT 'Admin' AS role, a.itadmin_id AS role_id, l.library_id, l.library_name
        FROM Itadmins a JOIN Libraries l ON l.library_id = a.library_id WHERE a.person_id = @personId
      UNION ALL SELECT 'Operator', o.operator_id, l.library_id, l.library_name
        FROM Operators o JOIN Libraries l ON l.library_id = o.library_id WHERE o.person_id = @personId
      UNION ALL SELECT 'Volunteer', v.volunteer_id, l.library_id, l.library_name
        FROM Volunteers v JOIN Volunteers_libraries m ON m.volunteer_id = v.volunteer_id
        JOIN Libraries l ON l.library_id = m.library_id WHERE v.person_id = @personId
      UNION ALL SELECT 'Library User', u.luid, l.library_id, l.library_name
        FROM Library_users u JOIN Libraryusers_libraries m ON m.luid = u.luid
        JOIN Libraries l ON l.library_id = m.library_id WHERE u.person_id = @personId;
    `);
    return { persons: result.recordsets[0], roles: result.recordsets[1], memberships: result.recordsets[2] };
  });
}

module.exports = { findByUsername, loadIdentity };
