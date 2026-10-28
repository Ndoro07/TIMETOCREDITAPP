const { createAdminRepository, runQuery } = require('../admin/repository');
const { inspectSchema } = require('../database/schema');
const { sessionScope } = require('../admin/session-scope');

// Membership IDs, numbers and balances always come from the same library-specific row.
const MEMBERS = `SELECT m.llid AS id,m.membership_no,p.first_name,p.last_name,p.username,p.email,p.phone,
  l.library_name,m.credit_balance,m.library_id
  FROM dbo.Library_users u JOIN dbo.Libraryusers_libraries m ON m.luid=u.luid
  JOIN dbo.Persons p ON p.person_id=u.person_id JOIN dbo.Libraries l ON l.library_id=m.library_id
  WHERE m.library_id=@libraryId AND p.role='Library User' /*active:m*/`;
const VOLUNTEERS = `SELECT m.vlid AS id,p.first_name,p.last_name,p.username,m.membership_no,l.library_name,m.library_id,
  (SELECT COUNT(*) FROM dbo.Services s WHERE s.vlid=m.vlid) AS offered_services
  FROM dbo.Volunteers v JOIN dbo.Volunteers_libraries m ON m.volunteer_id=v.volunteer_id
  JOIN dbo.Persons p ON p.person_id=v.person_id JOIN dbo.Libraries l ON l.library_id=m.library_id
  WHERE m.library_id=@libraryId AND p.role='Volunteer' /*active:m*/`;
const REQUESTS = `SELECT r.request_id AS id,r.service_id,s.service_name,r.request_reason,r.request_date,r.status_id,st.status_name,r.note,
  CONCAT(p.first_name,' ',p.last_name) AS requester,CONCAT(vp.first_name,' ',vp.last_name) AS volunteer,m.library_id
  FROM dbo.Service_requests r JOIN dbo.Services s ON s.service_id=r.service_id
  JOIN dbo.Volunteers_libraries m ON m.vlid=s.vlid JOIN dbo.Volunteers v ON v.volunteer_id=m.volunteer_id
  JOIN dbo.Persons vp ON vp.person_id=v.person_id LEFT JOIN dbo.Library_users u ON u.luid=r.luid
  LEFT JOIN dbo.Persons p ON p.person_id=u.person_id LEFT JOIN dbo.Statuses st ON st.status_id=r.status_id
  WHERE m.library_id=@libraryId /*active:m*/`;
const SERVICE_SCOPE = `FROM dbo.Services s JOIN dbo.Volunteers_libraries m ON m.vlid=s.vlid
  LEFT JOIN dbo.Statuses st ON st.status_id=s.status_id WHERE m.library_id=@libraryId /*active:m*/`;
const UNAVAILABLE = 'Session reporting is unavailable until sessions can be linked to their library.';
function createOperatorRepository({ query=runQuery, inspect=inspectSchema }={}) {
  const shared = createAdminRepository({query,inspect});
  async function sessionAvailability(context) {
    if(context)return shared.sessionSummary(context);
    try {
      const plan = sessionScope(await inspect());
      // The reviewed schema has no safe ownership path. A newly added path must be reviewed
      // with its cardinality and reporting fields before any session records are selected.
      return {available:false,reason:UNAVAILABLE,detail:plan.available ? 'New session relationships require schema review before reporting is enabled.' : plan.reason};
    } catch { return {available:false,reason:UNAVAILABLE,detail:'Schema metadata could not be read; access remains closed.'}; }
  }
  async function list(resource,libraryId,options) {
    if (resource === 'sessions') return {...await sessionAvailability(),rows:[],total:null,scope:'library'};
    // Read-only, library-scoped ledger history; no transaction writes are introduced.
    if (resource === 'transactions') return shared.list('transactions',libraryId,options);
    if (resource === 'services' || resource === 'locations') return shared.list(resource,libraryId,options,resource==='services');
    const source = {members:MEMBERS,volunteers:VOLUNTEERS,requests:REQUESTS}[resource];
    if (!source) throw new Error('Unknown Librarian resource');
    const columns = {members:['membership_no','first_name','last_name','username','email','phone','library_name'],volunteers:['first_name','last_name','username','membership_no','library_name'],requests:['service_name','requester','volunteer','request_reason']}[resource];
    const filters = [`(@search='' OR CHARINDEX(@search,CONCAT(${columns.map((c)=>`COALESCE(${c},'')`).join(",' ',")}))>0)`];
    const parameters={libraryId,search:options.search || '',offset:(options.page-1)*options.pageSize,pageSize:options.pageSize};
    if (options.id) {filters.push('id=@id');parameters.id=options.id;}
    if (options.status) {filters.push('LOWER(LTRIM(RTRIM(status_name)))=LOWER(@status)');parameters.status=options.status;}
    const cte=`WITH scoped AS (${source})`,where=filters.join(' AND ');
    const result=await query(`${cte} SELECT COUNT(*) AS total FROM scoped WHERE ${where};
      ${cte} SELECT * FROM scoped WHERE ${where} ORDER BY id OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`,parameters);
    return {available:true,rows:result[1],total:result[0][0].total,page:options.page,pageSize:options.pageSize,scope:'library'};
  }
  async function dashboard(libraryId,sessionContext) {
    const result=await query(`SELECT COUNT(*) AS total_services,
      COALESCE(SUM(CASE WHEN s.status_id=3 THEN 1 ELSE 0 END),0) AS pending_services,
      COALESCE(SUM(CASE WHEN s.status_id=4 THEN 1 ELSE 0 END),0) AS approved_services,
      COALESCE(SUM(CASE WHEN s.status_id=5 THEN 1 ELSE 0 END),0) AS rejected_services ${SERVICE_SCOPE};
      WITH members AS (${MEMBERS}) SELECT COUNT(*) AS total_members FROM members;
      WITH volunteers AS (${VOLUNTEERS}) SELECT COUNT(*) AS total_volunteers FROM volunteers;
      SELECT TOP(5) s.service_id AS id,s.service_name,s.created_at,st.status_name ${SERVICE_SCOPE}
      ORDER BY TRY_CONVERT(datetime2,s.created_at) DESC,s.service_id DESC;`,{libraryId});
    return {counts:{...result[0][0],...result[1][0],...result[2][0]},recentServices:result[3],sessionAvailability:await sessionAvailability(sessionContext)};
  }
  async function reports(libraryId,sessionContext) {
    const result=await query(`SELECT COALESCE(st.status_name,'Unspecified') AS label,COUNT(*) AS value ${SERVICE_SCOPE} GROUP BY st.status_name;
      WITH requests AS (${REQUESTS}) SELECT COALESCE(status_name,'Unspecified') AS label,COUNT(*) AS value FROM requests GROUP BY status_name;
      WITH volunteers AS (${VOLUNTEERS}) SELECT CONCAT(first_name,' ',last_name,' · ',membership_no) AS label,offered_services AS value FROM volunteers WHERE offered_services>0;
      SELECT s.service_name AS label,COUNT(*) AS value ${SERVICE_SCOPE} AND s.status_id=3 GROUP BY s.service_id,s.service_name;
      WITH members AS (${MEMBERS}) SELECT 'Library members' AS label,COUNT(*) AS value FROM members;`,{libraryId});
    const sessions=await sessionAvailability(sessionContext);
    return {servicesByStatus:result[0],requestsByStatus:result[1],volunteersOffering:result[2],pendingApprovals:result[3],memberships:result[4],sessionsByStatus:sessions.byStatus??null,sessionAvailability:sessions};
  }
  return {list,dashboard,reports,profile:shared.profile,sessionList:shared.sessionList};
}
module.exports={createOperatorRepository,MEMBERS,VOLUNTEERS,REQUESTS,UNAVAILABLE};
