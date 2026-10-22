const ROLE_PATHS = Object.freeze({
  Admin: '/dashboard/admin', Operator: '/dashboard/operator',
  Volunteer: '/dashboard/volunteer', 'Library User': '/dashboard/library-user',
});

class AccessError extends Error {
  constructor(message, status = 403) { super(message); this.status = status; }
}

function validId(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (!/^[1-9]\d*$/.test(String(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id <= 2147483647 ? id : null;
}

function resolveIdentity(data) {
  if (!data || data.persons.length !== 1 || data.roles.length !== 1) {
    throw new AccessError('Your account has an inconsistent role assignment. Contact your library administrator.');
  }
  const person = data.persons[0];
  const record = data.roles[0];
  if (!Object.hasOwn(ROLE_PATHS, person.role) || record.role !== person.role ||
      !validId(person.person_id) || !validId(record.role_id)) {
    throw new AccessError('Your account has an inconsistent role assignment. Contact your library administrator.');
  }
  const libraries = new Map();
  for (const membership of data.memberships) {
    if (membership.role === person.role && membership.role_id === record.role_id && validId(membership.library_id)) {
      libraries.set(membership.library_id, { library_id: membership.library_id, library_name: membership.library_name });
    }
  }
  if (!libraries.size || (['Admin', 'Operator'].includes(person.role) && libraries.size !== 1)) {
    throw new AccessError('Your account has no valid library assignment. Contact your library administrator.');
  }
  return { person_id: person.person_id, first_name: person.first_name, role: person.role,
    role_id: record.role_id, libraries: [...libraries.values()], dashboard: ROLE_PATHS[person.role] };
}

function authorizeLibrary(identity, submittedId) {
  const id = validId(submittedId);
  if (!id || !identity.libraries.some((library) => library.library_id === id)) {
    throw new AccessError('Access denied for this library.');
  }
  return id;
}

// record must come from a parameterized server-side database lookup, never req.body.
// Call before returning or changing any individual record; library list filtering alone is insufficient.
function authorizeRecord(identity, record, { ownerOnly = false, approvedOnly = false } = {}) {
  if (!record) throw new AccessError('Record not found.', 404);
  authorizeLibrary(identity, record.library_id);
  if (ownerOnly && record.owner_person_id !== identity.person_id) throw new AccessError('Access denied for this record.');
  if (approvedOnly && record.status !== 'Approved') throw new AccessError('This service is not approved.');
  return record;
}

module.exports = { ROLE_PATHS, AccessError, validId, resolveIdentity, authorizeLibrary, authorizeRecord };
