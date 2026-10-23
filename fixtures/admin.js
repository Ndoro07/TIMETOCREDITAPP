const bcrypt = require('bcryptjs');
const TEST_PASSWORD = 'isolated-admin-password';
const password = bcrypt.hashSync(TEST_PASSWORD, 4);
function fixtures(role = 'Admin', libraryId = 1) {
  const calls = [];
  const records = {
    users: [{ id: 10, first_name: 'Alice', last_name: 'Member', username: 'alice', role: 'Library User', library_id: 1, membership_no: 'MEM001', library_count: 2 }, { id: 99, first_name: 'Private', username: 'other-library', role: 'Volunteer', library_id: 2 }],
    services: [{ id: 1, service_name: 'Mathematics', category_name: 'Learning', volunteer: 'Alex', description: 'Individual mathematics support', created_at: '2026-10-22', status_name: 'Approved', time_credit: 2, library_id: 1 }, { id: 99, service_name: 'Other private service', library_id: 2 }],
    requests: [{ id: 1, service_name: 'Mathematics', service_id: 1, requester: 'Alice', request_date: '2026-10-23', request_reason: 'Revision', status_name: 'Pending', library_id: 1 }, { id: 99, request_reason: 'Private', library_id: 2 }],
    sessions: [{ id: 1, session_title: 'Revision hour', platform: 'Teams', session_date: '2026-10-22', start_time: '12:00', end_time: '13:00', status_name: 'Approved', library_id: 1 }, { id: 99, session_title: 'Private', library_id: 2 }],
    balances: [{ id: 'Library User:1', first_name: 'Alice', role: 'Library User', membership_no: 'MEM001', credit_balance: 7, library_id: 1 }, { id: 'Library User:99', credit_balance: 1000, library_id: 2 }],
    transactions: [{ id: 1, service_name: 'Mathematics', credit_amount: 2, type_name: 'Earned', status_name: 'Approved', library_id: 1 }, { id: 99, credit_amount: 1000, library_id: 2 }],
    cities: Array.from({ length: 25 }, (_, i) => ({ id: i + 1, city_name: i === 0 ? '=2+2' : `City ${i + 1}` })),
    locations: [{ id: 1, location_name: 'Central', city_name: 'City 2', city_id: 2 }],
    categories: [{ id: 1, category_name: 'Learning', description: 'Education services' }],
  };
  const reports = { usersByRole: [{ label: 'Library User', value: 1 }], servicesByStatus: [{ label: 'Approved', value: 1 }], requestsByStatus: [{ label: 'Pending', value: 1 }], sessionsByStatus: [{ label: 'Approved', value: 1 }], creditBalances: [{ label: 'Library User', value: 7, memberships: 1 }], transactionsByType: [{ label: 'Earned', value: 2, transactions: 1 }], sessionAvailability: { available: true } };
  const identityRepository = {
    async findByUsername(username) { return username === 'admin-test' ? [{ person_id: 5, password }] : []; },
    async loadIdentity() { return { persons: [{ person_id: 5, first_name: 'Alex', role, password }], roles: [{ role, role_id: 5 }], memberships: [{ role, role_id: 5, library_id: libraryId, library_name: `Library ${libraryId}` }] }; },
  };
  const adminRepository = {
    async list(resource, assigned, options) {
      calls.push({ method: 'list', resource, assigned, options });
      let rows = records[resource].filter((row) => row.library_id === undefined || row.library_id === assigned);
      if (options.id) rows = rows.filter((row) => row.id === options.id);
      if (options.search) rows = rows.filter((row) => JSON.stringify(row).toLowerCase().includes(options.search.toLowerCase()));
      if (options.role) rows = rows.filter((row) => row.role === options.role);
      if (options.status) rows = rows.filter((row) => row.status_name === options.status);
      const total = rows.length;
      rows = rows.slice((options.page - 1) * options.pageSize, options.page * options.pageSize);
      return { available: true, rows, total, page: options.page, pageSize: options.pageSize, scope: ['cities','locations','categories'].includes(resource) ? 'global' : 'library' };
    },
    async dashboard(assigned) {
      calls.push({ method: 'dashboard', assigned });
      return { counts: { library_users: 1, volunteers: 0, operators: 0, approved_services: 1, pending_services: 0, service_requests: 1, online_sessions: 1 }, recentServices: records.services.filter((row) => row.library_id === assigned), sessionAvailability: { available: true }, managementAvailable: false };
    },
    async library(assigned) { calls.push({ method: 'library', assigned }); return { library_id: assigned, library_name: `Library ${assigned}`, email: 'library@example.invalid', street: 'Main Street', city_name: 'City 2' }; },
    async profile(personId) { calls.push({ method: 'profile', personId }); return { person_id: personId, first_name: 'Alex', role, username: 'admin-test' }; },
    async reports(assigned) { calls.push({ method: 'reports', assigned }); return structuredClone(reports); },
  };
  return { identityRepository, adminRepository, calls, records, reports };
}
module.exports = { fixtures, TEST_PASSWORD };
