const { runQuery } = require('./read-query');

// Identifiers are fixed here; values from the browser are always parameters.
function createIdentityRepository(query=runQuery) {
async function findByUsername(username) {
  const result=await query('SELECT person_id,password FROM Persons WHERE username=@username;', {username});
  return result[0];
}

async function loadIdentity(personId) {
  const result = await query(`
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
        JOIN Libraries l ON l.library_id = m.library_id WHERE v.person_id = @personId /*active:m*/
      UNION ALL SELECT 'Library User', u.luid, l.library_id, l.library_name
        FROM Library_users u JOIN Libraryusers_libraries m ON m.luid = u.luid
        JOIN Libraries l ON l.library_id = m.library_id WHERE u.person_id = @personId /*active:m*/;
    `, {personId});
  return { persons: result[0], roles: result[1], memberships: result[2] };
}

return {findByUsername,loadIdentity};
}
module.exports = {...createIdentityRepository(),createIdentityRepository};
