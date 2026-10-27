const {createAdminRepository,runQuery}=require('../admin/repository');
const {inspectSchema}=require('../database/schema');
const {sessionScope}=require('../admin/session-scope');
const {createLedgerHistory}=require('../sessions/ledger-history');
const {createSessionRepository}=require('../sessions/repository');
const {statusSql,requestLabelSql}=require('../auth/statuses');
const SESSION_REASON='Session scheduling and management are awaiting database integration. Sessions must first be linked to your approved requests and library.';
const TRANSACTION_REASON='Transaction history is unavailable until transactions can be linked to your Volunteer membership credit account.';

const MEMBERSHIP_SCOPE=`FROM dbo.Volunteers_libraries m JOIN dbo.Volunteers v ON v.volunteer_id=m.volunteer_id
  JOIN dbo.Persons owner ON owner.person_id=v.person_id AND owner.role='Volunteer'
  JOIN dbo.Libraries l ON l.library_id=m.library_id
  WHERE v.person_id=@personId AND (@libraryId IS NULL OR m.library_id=@libraryId) /*active:m*/`;
const SERVICE_JOINS=`FROM dbo.Services s JOIN dbo.Volunteers_libraries m ON m.vlid=s.vlid
  JOIN dbo.Volunteers v ON v.volunteer_id=m.volunteer_id JOIN dbo.Persons owner ON owner.person_id=v.person_id AND owner.role='Volunteer'
  JOIN dbo.Libraries l ON l.library_id=m.library_id LEFT JOIN dbo.Service_categories c ON c.category_id=s.category_id
  LEFT JOIN dbo.Statuses st ON st.status_id=s.status_id`;
const OWNER_PREDICATE='v.person_id=@personId AND (@libraryId IS NULL OR m.library_id=@libraryId) /*active:m*/';
const SERVICES=`SELECT s.service_id AS id,s.service_name,s.description,s.category_id,c.category_name,s.time_credit,s.created_at,s.note,
  s.status_id,st.status_name,m.library_id,l.library_name,m.membership_no ${SERVICE_JOINS} WHERE ${OWNER_PREDICATE}`;
// EXISTS avoids multiplying requests when legacy data contains duplicate membership rows.
const REQUESTS=`SELECT r.request_id AS id,r.service_id,s.service_name,r.request_reason,r.request_date,r.note,r.status_id,${requestLabelSql('r')} AS status_name,
  CONCAT(p.first_name,' ',p.last_name) AS requester,m.library_id,l.library_name,
  CAST(CASE WHEN (${statusSql('st','pending')}) AND (${statusSql('service_status','approved')})
    AND (SELECT COUNT(*) FROM dbo.Libraryusers_libraries um WHERE um.luid=r.luid AND um.library_id=m.library_id /*active:um*/)=1
    THEN 1 ELSE 0 END AS bit) AS can_decide
  FROM dbo.Service_requests r JOIN dbo.Services s ON s.service_id=r.service_id
  JOIN dbo.Volunteers_libraries m ON m.vlid=s.vlid JOIN dbo.Volunteers v ON v.volunteer_id=m.volunteer_id
  JOIN dbo.Persons owner ON owner.person_id=v.person_id AND owner.role='Volunteer' JOIN dbo.Libraries l ON l.library_id=m.library_id
  JOIN dbo.Library_users u ON u.luid=r.luid JOIN dbo.Persons p ON p.person_id=u.person_id AND p.role='Library User'
  LEFT JOIN dbo.Statuses st ON st.status_id=r.status_id LEFT JOIN dbo.Statuses service_status ON service_status.status_id=s.status_id
  WHERE ${OWNER_PREDICATE} AND EXISTS(SELECT 1 FROM dbo.Libraryusers_libraries um WHERE um.luid=r.luid AND um.library_id=m.library_id /*active:um*/)`;
const CREDITS=`SELECT m.vlid AS id,m.library_id,l.library_name,m.membership_no,m.credit_balance ${MEMBERSHIP_SCOPE}`;
const SOURCES={services:SERVICES,requests:REQUESTS,credits:CREDITS};
const SEARCH={services:['service_name','description','category_name','library_name','membership_no'],requests:['service_name','requester','request_reason','library_name'],credits:['library_name','membership_no']};
function createVolunteerRepository({query=runQuery,inspect=inspectSchema}={}) {
  const shared=createAdminRepository({query,inspect});
  const ledgerHistory=createLedgerHistory({inspect});
  const sessionViews=createSessionRepository({query,inspect});
  async function unavailable(resource) {
    let detail;
    try {
      const metadata=await inspect();
      if(resource==='transactions') detail='The reviewed Transactions schema does not identify a Volunteer membership credit account or a signed ledger entry. New relationships require review before enabling this view.';
      else {const plan=sessionScope(metadata);detail=plan.available?'New session relationships require review before scheduling or management is enabled.':plan.reason;}
    } catch {detail='Schema metadata could not be read; access remains closed.';}
    return {available:false,reason:resource==='transactions'?TRANSACTION_REASON:SESSION_REASON,detail,rows:[],total:null,scope:'owned-memberships'};
  }
  async function list(resource,personId,libraryId,options) {
    if(resource==='transactions'){
      const history=await ledgerHistory.list('Volunteer',personId,libraryId,options);
      return history.available?history:unavailable('transactions');
    }
    if(['sessions','session-scheduling'].includes(resource))return unavailable(resource);
    if(['categories','locations'].includes(resource))return shared.list(resource,null,options);
    const source=SOURCES[resource];if(!source)throw new Error('Unknown Volunteer resource');
    const filters=[`(@search='' OR CHARINDEX(@search,CONCAT(${SEARCH[resource].map((column)=>`COALESCE(${column},'')`).join(",' ',")}))>0)`];
    const parameters={personId,libraryId,search:options.search || '',offset:(options.page-1)*options.pageSize,pageSize:options.pageSize};
    if(options.id){filters.push('id=@id');parameters.id=options.id;}
    if(options.status){filters.push('status_id=@statusId');parameters.statusId=({pending:3,approved:4,rejected:5,'awaiting response from volunteer':3,'approved, awaiting scheduled session':4})[options.status.toLowerCase()]??0;}
    const cte=`WITH owned AS (${source})`,where=filters.join(' AND ');
    const results=await query(`${cte} SELECT COUNT(*) AS total FROM owned WHERE ${where};
      ${cte} SELECT * FROM owned WHERE ${where} ORDER BY id OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`,parameters);
    return {available:true,rows:results[1],total:results[0][0].total,page:options.page,pageSize:options.pageSize,scope:'owned-memberships'};
  }
  async function dashboard(personId,libraryId) {
    const results=await query(`WITH owned AS (${SERVICES}) SELECT COUNT(*) AS total_services,
      COALESCE(SUM(CASE WHEN status_id=3 THEN 1 ELSE 0 END),0) AS pending_services,
      COALESCE(SUM(CASE WHEN status_id=4 THEN 1 ELSE 0 END),0) AS approved_services,
      COALESCE(SUM(CASE WHEN status_id=5 THEN 1 ELSE 0 END),0) AS rejected_services FROM owned;
      WITH owned AS (${REQUESTS}) SELECT COUNT(*) AS requests_received,
        COALESCE(SUM(CASE WHEN status_id=3 THEN 1 ELSE 0 END),0) AS pending_requests FROM owned;
      SELECT COUNT(DISTINCT m.library_id) AS registered_libraries ${MEMBERSHIP_SCOPE};
      ${CREDITS} ORDER BY m.library_id,m.vlid;
      WITH owned AS (${SERVICES}) SELECT TOP(5) id,service_name,library_name,created_at,status_name FROM owned ORDER BY TRY_CONVERT(datetime2,created_at) DESC,id DESC;`,{personId,libraryId});
    return {counts:{...results[0][0],...results[1][0],...results[2][0]},balances:results[3],recentServices:results[4],scope:libraryId?'selected-library':'all-registered-libraries'};
  }
  return {list,dashboard,profile:shared.profile,sessionList:sessionViews.list,sessionPlanningOptions:sessionViews.planningOptions,validateSessionPlan:sessionViews.validatePlan};
}
module.exports={createVolunteerRepository,SERVICES,REQUESTS,CREDITS,SESSION_REASON,TRANSACTION_REASON};
