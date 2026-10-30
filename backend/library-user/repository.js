const {createAdminRepository,runQuery}=require('../admin/repository');
const {inspectSchema}=require('../database/schema');
const {sessionScope}=require('../admin/session-scope');
const {createLedgerHistory}=require('../sessions/ledger-history');
const {createJoinedSessionHistory}=require('./joined-sessions');
const {resolveStatus,statusSql,requestLabelSql}=require('../auth/statuses');
const SESSION_REASON='Available sessions are awaiting database integration. Sessions must first be linked to your approved requests and library before meeting links can be shared.';
const JOINED_REASON='Joined sessions are unavailable until a verified participation model records the sessions you actually joined. An approved request does not prove attendance.';
const TRANSACTION_REASON='Transaction history is unavailable until transactions identify your exact library membership account and verified debit or credit entries.';
const MEMBERSHIP_SCOPE=`FROM dbo.Libraryusers_libraries um JOIN dbo.Library_users u ON u.luid=um.luid
  JOIN dbo.Persons owner ON owner.person_id=u.person_id AND owner.role='Library User' JOIN dbo.Libraries l ON l.library_id=um.library_id
  WHERE u.person_id=@personId AND (@libraryId IS NULL OR um.library_id=@libraryId) /*active:um*/`;
const SERVICE_MEMBERSHIP=`EXISTS(SELECT 1 FROM dbo.Library_users u JOIN dbo.Persons owner ON owner.person_id=u.person_id AND owner.role='Library User'
  JOIN dbo.Libraryusers_libraries um ON um.luid=u.luid WHERE u.person_id=@personId AND um.library_id=vl.library_id /*active:um*/)`;
const SERVICES=`SELECT s.service_id AS id,s.service_name,s.description,s.category_id,c.category_name,s.time_credit,
  CONCAT(vp.first_name,' ',vp.last_name) AS volunteer,vl.library_id,l.library_name,s.status_id,st.status_name
  FROM dbo.Services s JOIN dbo.Volunteers_libraries vl ON vl.vlid=s.vlid JOIN dbo.Libraries l ON l.library_id=vl.library_id
  JOIN dbo.Volunteers v ON v.volunteer_id=vl.volunteer_id JOIN dbo.Persons vp ON vp.person_id=v.person_id AND vp.role='Volunteer'
  LEFT JOIN dbo.Service_categories c ON c.category_id=s.category_id JOIN dbo.Statuses st ON st.status_id=s.status_id
  WHERE s.status_id=@approvedStatusId AND (${statusSql('st','approved')})
  AND (@libraryId IS NULL OR vl.library_id=@libraryId) /*active:vl*/ AND ${SERVICE_MEMBERSHIP}`;
const REQUESTS=`SELECT r.request_id AS id,r.service_id,s.service_name,r.request_date,r.request_reason,r.status_id,${requestLabelSql('r')} AS status_name,
  CONCAT(vp.first_name,' ',vp.last_name) AS volunteer,vl.library_id,l.library_name
  FROM dbo.Service_requests r JOIN dbo.Library_users u ON u.luid=r.luid
  JOIN dbo.Persons owner ON owner.person_id=u.person_id AND owner.role='Library User'
  JOIN dbo.Services s ON s.service_id=r.service_id JOIN dbo.Volunteers_libraries vl ON vl.vlid=s.vlid
  JOIN dbo.Libraries l ON l.library_id=vl.library_id LEFT JOIN dbo.Volunteers v ON v.volunteer_id=vl.volunteer_id
  LEFT JOIN dbo.Persons vp ON vp.person_id=v.person_id AND vp.role='Volunteer' LEFT JOIN dbo.Statuses st ON st.status_id=r.status_id
  WHERE u.person_id=@personId AND (@libraryId IS NULL OR vl.library_id=@libraryId) /*active:vl*/
  AND EXISTS(SELECT 1 FROM dbo.Libraryusers_libraries um WHERE um.luid=u.luid AND um.library_id=vl.library_id /*active:um*/)`;
const CREDITS=`SELECT um.llid AS id,um.library_id,l.library_name,um.membership_no,um.credit_balance ${MEMBERSHIP_SCOPE}`;
const SEARCH={services:['service_name','description','category_name','volunteer','library_name'],requests:['service_name','request_reason','volunteer','library_name'],credits:['library_name','membership_no']};
function createLibraryUserRepository({query=runQuery,inspect=inspectSchema}={}) {
  const shared=createAdminRepository({query,inspect});
  const ledgerHistory=createLedgerHistory({inspect});
  const joinedSessions=createJoinedSessionHistory({inspect});
  async function statusIds(names){const [rows]=await query('SELECT status_id,status_name FROM dbo.Statuses;');return Object.fromEntries(names.map((name)=>[name+'StatusId',resolveStatus(rows,name)]));}
  async function unavailable(resource) {
    let detail;
    try{const metadata=await inspect();if(resource==='transactions')detail='The reviewed transaction model does not bind entries to a Library User membership account. New ledger relationships require review.';
      else{const plan=sessionScope(metadata);detail=plan.available?'New session relationships require ownership and participation review before joining is enabled.':plan.reason;}
    }catch{detail='Schema metadata could not be read; access remains closed.';}
    return {available:false,reason:resource==='transactions'?TRANSACTION_REASON:resource==='joined-sessions'?JOINED_REASON:SESSION_REASON,detail,rows:[],total:null,scope:'registered-memberships'};
  }
  async function list(resource,personId,libraryId,options){
    if(resource==='transactions'){
      const history=await ledgerHistory.list('Library User',personId,libraryId,options);
      return history;
    }
    // "Joined" is a verified Present attendance record, never an inferred join.
    if(resource==='joined-sessions'){
      return joinedSessions.list(personId,libraryId,options);
    }
    if(resource==='sessions')return unavailable(resource);
    if(['categories','locations'].includes(resource))return shared.list(resource,null,options);
    const source={services:SERVICES,requests:REQUESTS,credits:CREDITS}[resource];if(!source)throw new Error('Unknown Library User resource');
    const filters=[`(@search='' OR CHARINDEX(@search,CONCAT(${SEARCH[resource].map((column)=>`COALESCE(${column},'')`).join(",' ',")}))>0)`];
    const parameters={personId,libraryId,search:options.search || '',offset:(options.page-1)*options.pageSize,pageSize:options.pageSize};
    if(resource==='services')Object.assign(parameters,await statusIds(['approved']));
    if(options.id){filters.push('id=@id');parameters.id=options.id;}
    if(options.status){filters.push('status_id=@statusId');parameters.statusId=({pending:3,approved:4,rejected:5,'awaiting response from volunteer':3,'approved, awaiting scheduled session':4})[options.status.toLowerCase()]??0;}
    if(options.categoryId){filters.push('category_id=@categoryId');parameters.categoryId=options.categoryId;}
    const cte=`WITH scoped AS (${source})`,where=filters.join(' AND ');
    const result=await query(`${cte} SELECT COUNT(*) AS total FROM scoped WHERE ${where};
      ${cte} SELECT * FROM scoped WHERE ${where} ORDER BY id OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`,parameters);
    return {available:true,rows:result[1],total:result[0][0].total,page:options.page,pageSize:options.pageSize,scope:'registered-memberships'};
  }
  async function dashboard(personId,libraryId){
    const ids=await statusIds(['approved','pending']);
    const result=await query(`WITH scoped AS (${SERVICES}) SELECT COUNT(*) AS available_services FROM scoped;
      WITH scoped AS (${REQUESTS}) SELECT COUNT(*) AS total_requests,
        COALESCE(SUM(CASE WHEN status_id=3 THEN 1 ELSE 0 END),0) AS pending_requests,
        COALESCE(SUM(CASE WHEN status_id=4 THEN 1 ELSE 0 END),0) AS approved_requests FROM scoped;
      SELECT COUNT(DISTINCT um.library_id) AS registered_libraries ${MEMBERSHIP_SCOPE};
      ${CREDITS} ORDER BY um.library_id,um.llid;
      WITH scoped AS (${REQUESTS}) SELECT TOP(5) id,service_name,volunteer,library_name,request_date,status_name FROM scoped
        ORDER BY TRY_CONVERT(datetime2,request_date) DESC,id DESC;`,{personId,libraryId,...ids});
    const sessions=await shared.sessionSummary({role:'Library User',personId,libraryId});
    return {counts:{...result[0][0],...result[1][0],...result[2][0],available_sessions:sessions.total},balances:result[3],recentRequests:result[4],
      sessionAvailability:{available:sessions.available,reason:sessions.reason},scope:libraryId?'selected-library':'all-registered-libraries'};
  }
  return {list,dashboard,profile:shared.profile,sessionList:shared.sessionList};
}
module.exports={createLibraryUserRepository,SERVICES,REQUESTS,CREDITS,SESSION_REASON,JOINED_REASON,TRANSACTION_REASON};
