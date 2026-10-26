const phase7=require('../config/phase7');
const { inspectSchema } = require('../database/schema');

const { runQuery } = require('../database/read-query');
const { createSessionRepository } = require('../sessions/repository');

const PEOPLE = `
SELECT p.person_id AS id,p.first_name,p.last_name,p.username,p.email,p.phone,p.street,p.location_id,p.role,
  m.membership_no,m.credit_balance,m.library_id,
  (SELECT COUNT(*) FROM Libraryusers_libraries other WHERE other.luid=u.luid) AS library_count
FROM Persons p JOIN Library_users u ON u.person_id=p.person_id
JOIN Libraryusers_libraries m ON m.luid=u.luid WHERE m.library_id=@libraryId AND p.role='Library User' /*active:m*/
UNION ALL
SELECT p.person_id,p.first_name,p.last_name,p.username,p.email,p.phone,p.street,p.location_id,p.role,
  m.membership_no,m.credit_balance,m.library_id,
  (SELECT COUNT(*) FROM Volunteers_libraries other WHERE other.volunteer_id=v.volunteer_id)
FROM Persons p JOIN Volunteers v ON v.person_id=p.person_id
JOIN Volunteers_libraries m ON m.volunteer_id=v.volunteer_id WHERE m.library_id=@libraryId AND p.role='Volunteer' /*active:m*/
UNION ALL
SELECT p.person_id,p.first_name,p.last_name,p.username,p.email,p.phone,p.street,p.location_id,p.role,
  NULL,NULL,o.library_id,1
FROM Persons p JOIN Operators o ON o.person_id=p.person_id WHERE o.library_id=@libraryId AND p.role='Operator'`;
const SERVICES = `SELECT s.service_id AS id,s.service_name,s.description,s.time_credit,s.category_id,c.category_name,
  s.status_id,st.status_name,s.created_at,s.note,CONCAT(p.first_name,' ',p.last_name) AS volunteer,
  /*state:v*/ AS owner_membership_state,v.library_id FROM Services s JOIN Volunteers_libraries v ON v.vlid=s.vlid
  JOIN Volunteers volunteer ON volunteer.volunteer_id=v.volunteer_id JOIN Persons p ON p.person_id=volunteer.person_id
  LEFT JOIN Service_categories c ON c.category_id=s.category_id LEFT JOIN Statuses st ON st.status_id=s.status_id
  WHERE v.library_id=@libraryId`;
const REQUESTS = `SELECT r.request_id AS id,s.service_name,r.service_id,
  CONCAT(p.first_name,' ',p.last_name) AS requester,r.request_date,r.request_reason,r.note,
  r.status_id,st.status_name,v.library_id
  FROM Service_requests r JOIN Services s ON s.service_id=r.service_id
  JOIN Volunteers_libraries v ON v.vlid=s.vlid
  LEFT JOIN Library_users u ON u.luid=r.luid LEFT JOIN Persons p ON p.person_id=u.person_id
  LEFT JOIN Statuses st ON st.status_id=r.status_id WHERE v.library_id=@libraryId`;
const TRANSACTIONS = `SELECT t.transaction_id AS id,t.request_id,s.service_name,t.credit_amount,t.transaction_date,
  tt.type_name,st.status_name,t.status_id,CONCAT(p.first_name,' ',p.last_name) AS operator,v.library_id
  FROM Transactions t JOIN Service_requests r ON r.request_id=t.request_id JOIN Services s ON s.service_id=r.service_id
  JOIN Volunteers_libraries v ON v.vlid=s.vlid LEFT JOIN Transaction_types tt ON tt.ttid=t.ttid
  LEFT JOIN Statuses st ON st.status_id=t.status_id LEFT JOIN Operators o ON o.operator_id=t.operator_id
  LEFT JOIN Persons p ON p.person_id=o.person_id WHERE v.library_id=@libraryId`;
const BALANCES = `SELECT CONCAT('Library User:',m.llid) AS id,p.first_name,p.last_name,p.username,'Library User' AS role,
  m.membership_no,m.credit_balance,m.library_id,/*state:m*/ AS membership_state FROM Libraryusers_libraries m
  JOIN Library_users u ON u.luid=m.luid JOIN Persons p ON p.person_id=u.person_id WHERE m.library_id=@libraryId
  UNION ALL SELECT CONCAT('Volunteer:',m.vlid),p.first_name,p.last_name,p.username,'Volunteer',m.membership_no,m.credit_balance,m.library_id,/*state:m*/
  FROM Volunteers_libraries m JOIN Volunteers v ON v.volunteer_id=m.volunteer_id
  JOIN Persons p ON p.person_id=v.person_id WHERE m.library_id=@libraryId`;
const SOURCES = {
  users: PEOPLE, services: SERVICES, requests: REQUESTS, transactions: TRANSACTIONS, balances: BALANCES,
  cities: 'SELECT city_id AS id,city_name FROM Cities',
  locations: `SELECT l.location_id AS id,l.location_name,l.city_id,c.city_name FROM Locations l LEFT JOIN Cities c ON c.city_id=l.city_id`,
  categories: 'SELECT category_id AS id,category_name,description FROM Service_categories',
};
const SEARCH_COLUMNS = {
  users: ['first_name','last_name','username','role','membership_no'], services: ['service_name','description','category_name','volunteer'],
  requests: ['service_name','requester','request_reason'], transactions: ['service_name','operator','type_name'],
  balances: ['first_name','last_name','username','membership_no'], cities: ['city_name'], locations: ['location_name','city_name'], categories: ['category_name','description'],
  sessions: ['session_title','platform'],
};
function createAdminRepository({ query = runQuery, inspect = inspectSchema } = {}) {
  const sessionViews=createSessionRepository({query,inspect});
  async function sessionSource() {
    if (!phase7.sessionReporting) return { available:false, reason:'Session reporting is disabled pending separate Phase 7 session implementation and activation approval.' };
    throw new Error('Session reporting requires a reviewed implementation.');
  }
  async function list(resource, libraryId, options, activeOwner = false) {
    let source = SOURCES[resource];
    if(resource==='services' && activeOwner)source+=' /*active:v*/';
    if (resource === 'sessions') {
      const plan = await sessionSource();
      if (!plan.available) return { available: false, reason: plan.reason, rows: [], total: null };
      source = `SELECT scoped.*,st.status_name FROM (${plan.source}) scoped LEFT JOIN Statuses st ON st.status_id=scoped.status_id`;
    }
    if (!source) throw new Error('Unknown Admin resource');
    const filters = [`(@search='' OR CHARINDEX(@search,CONCAT(${SEARCH_COLUMNS[resource].map((name) => `COALESCE(CONVERT(nvarchar(max),${name}),''),' '`).join(',')}))>0)`];
    if (options.role) filters.push('role=@role');
    if (options.status) filters.push('LOWER(LTRIM(RTRIM(status_name)))=LOWER(@status)');
    if (options.cityId) filters.push('city_id=@cityId');
    const params = { libraryId, search: options.search || '', offset: (options.page - 1) * options.pageSize, pageSize: options.pageSize };
    for (const name of ['role','status','cityId']) if (options[name]) params[name] = options[name];
    if (options.id) { filters.push('id=@id'); params.id = options.id; }
    const cte = `WITH scoped AS (${source})`;
    const where = filters.join(' AND ');
    const result = await query(`${cte} SELECT COUNT(*) AS total FROM scoped WHERE ${where};
      ${cte} SELECT * FROM scoped WHERE ${where} ORDER BY id OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`, params);
    return { available: true, rows: result[1], total: result[0][0].total, page: options.page, pageSize: options.pageSize,
      scope: ['cities','locations','categories'].includes(resource) ? 'global' : 'library' };
  }
  async function library(libraryId) {
    return (await query(`SELECT l.library_id,l.library_name,l.contact_no,l.email,l.street,l.location_id,
      loc.location_name,c.city_name FROM Libraries l LEFT JOIN Locations loc ON loc.location_id=l.location_id
      LEFT JOIN Cities c ON c.city_id=loc.city_id WHERE l.library_id=@libraryId;`, { libraryId }))[0][0];
  }
  async function profile(personId) {
    return (await query(`SELECT p.person_id,p.first_name,p.last_name,p.username,p.email,p.phone,p.street,p.role,p.location_id,
      l.location_name,c.city_name FROM Persons p LEFT JOIN Locations l ON l.location_id=p.location_id
      LEFT JOIN Cities c ON c.city_id=l.city_id WHERE p.person_id=@personId;`, { personId }))[0][0];
  }
  async function dashboard(libraryId,sessionContext) {
    const results = await query(`
      SELECT (SELECT COUNT(DISTINCT luid) FROM Libraryusers_libraries m WHERE library_id=@libraryId /*active:m*/) AS library_users,
        (SELECT COUNT(DISTINCT volunteer_id) FROM Volunteers_libraries m WHERE library_id=@libraryId /*active:m*/) AS volunteers,
        (SELECT COUNT(DISTINCT person_id) FROM Operators WHERE library_id=@libraryId) AS operators,
        CASE WHEN EXISTS(SELECT 1 FROM Statuses WHERE LOWER(LTRIM(RTRIM(status_name)))='approved') THEN
          (SELECT COUNT(*) FROM Services s JOIN Volunteers_libraries v ON v.vlid=s.vlid JOIN Statuses st ON st.status_id=s.status_id
          WHERE v.library_id=@libraryId /*active:v*/ AND LOWER(LTRIM(RTRIM(st.status_name)))='approved') ELSE NULL END AS approved_services,
        CASE WHEN EXISTS(SELECT 1 FROM Statuses WHERE LOWER(LTRIM(RTRIM(status_name)))='pending') THEN
          (SELECT COUNT(*) FROM Services s JOIN Volunteers_libraries v ON v.vlid=s.vlid JOIN Statuses st ON st.status_id=s.status_id
          WHERE v.library_id=@libraryId /*active:v*/ AND LOWER(LTRIM(RTRIM(st.status_name)))='pending') ELSE NULL END AS pending_services,
        (SELECT COUNT(*) FROM Service_requests r JOIN Services s ON s.service_id=r.service_id JOIN Volunteers_libraries v ON v.vlid=s.vlid
          WHERE v.library_id=@libraryId) AS service_requests;
      SELECT TOP(5) s.service_id,s.service_name,s.created_at,st.status_name FROM Services s
        JOIN Volunteers_libraries v ON v.vlid=s.vlid LEFT JOIN Statuses st ON st.status_id=s.status_id
        WHERE v.library_id=@libraryId ORDER BY TRY_CONVERT(datetime2,s.created_at) DESC,s.service_id DESC;`, { libraryId });
    if(sessionContext){
      const plan=await sessionViews.summary(sessionContext);
      return {counts:{...results[0][0],online_sessions:plan.total},recentServices:results[1],sessionAvailability:{available:plan.available,reason:plan.reason},managementAvailable:true};
    }
    const plan = await sessionSource();
    let sessions = null;
    if (plan.available) sessions = (await query(`SELECT COUNT(*) AS total FROM (${plan.source}) scoped;`, { libraryId }))[0][0].total;
    return { counts: { ...results[0][0], online_sessions: sessions }, recentServices: results[1],
      sessionAvailability: { available: plan.available, reason: plan.reason }, managementAvailable: true };
  }
  async function reports(libraryId,sessionContext) {
    const result = await query(`
      WITH people AS (${PEOPLE}) SELECT role AS label,COUNT(DISTINCT id) AS value FROM people GROUP BY role;
      SELECT COALESCE(st.status_name,'Unspecified') AS label,COUNT(*) AS value FROM Services s
        JOIN Volunteers_libraries v ON v.vlid=s.vlid LEFT JOIN Statuses st ON st.status_id=s.status_id WHERE v.library_id=@libraryId GROUP BY st.status_name;
      SELECT COALESCE(st.status_name,'Unspecified') AS label,COUNT(*) AS value FROM Service_requests r
        JOIN Services s ON s.service_id=r.service_id JOIN Volunteers_libraries v ON v.vlid=s.vlid
        LEFT JOIN Statuses st ON st.status_id=r.status_id WHERE v.library_id=@libraryId GROUP BY st.status_name;
      WITH balances AS (${BALANCES}) SELECT role AS label,COUNT(*) AS memberships,COALESCE(SUM(CAST(credit_balance AS bigint)),0) AS value FROM balances GROUP BY role;
      WITH transactions_scoped AS (${TRANSACTIONS}) SELECT COALESCE(type_name,'Unspecified') AS label,COUNT(*) AS transactions,
        COALESCE(SUM(CAST(credit_amount AS bigint)),0) AS value FROM transactions_scoped GROUP BY type_name;`, { libraryId });
    if(sessionContext){
      const plan=await sessionViews.summary(sessionContext);
      return {usersByRole:result[0],servicesByStatus:result[1],requestsByStatus:result[2],creditBalances:result[3],transactionsByType:result[4],sessionsByStatus:plan.byStatus,sessionAvailability:{available:plan.available,reason:plan.reason}};
    }
    const plan = await sessionSource();
    let sessions = null;
    if (plan.available) sessions = (await query(`WITH sessions_scoped AS (${plan.source})
      SELECT COALESCE(st.status_name,'Unspecified') AS label,COUNT(*) AS value FROM sessions_scoped s
      LEFT JOIN Statuses st ON st.status_id=s.status_id GROUP BY st.status_name;`, { libraryId }))[0];
    return { usersByRole: result[0], servicesByStatus: result[1], requestsByStatus: result[2],
      creditBalances: result[3], transactionsByType: result[4], sessionsByStatus: sessions,
      sessionAvailability: { available: plan.available, reason: plan.reason } };
  }
  return { list, library, profile, dashboard, reports, sessionList:sessionViews.list, sessionSummary:sessionViews.summary };
}
module.exports = { createAdminRepository, runQuery };
