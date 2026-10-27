'use strict';
const {createReadQuery}=require('../database/read-query');
const {inspectSchema}=require('../database/schema');
const {verifyAttendanceStage}=require('../database/stages');
const {AccessError,validId}=require('../auth/authorization');
// Every ledger read needs the fully reviewed post-migration schema in the SAME
// transaction as the data reads. An older schema must not expose ledger claims.
const accountingQuery=createReadQuery(undefined,{verifySchema:records=>{
  verifyAttendanceStage(records);
  return 'desktop-participants-v1';
}});
const learnerSource=[
  'SELECT ledger.settlement_id AS id,tx.transaction_date,tx.credit_amount,',
  "'Spent' AS type_name,s.service_name,l.library_name,",
  "CONCAT(vp.first_name,' ',vp.last_name) AS volunteer,ul.membership_no,",
  'ul.library_id,sp.REQUEST_ID AS request_id',
  'FROM dbo.Session_credit_settlements ledger',
  'JOIN dbo.Session_attendance attendance ON attendance.attendance_id=ledger.attendance_id',
  'JOIN dbo.Session_participants sp ON sp.PARTICIPANT_ID=attendance.participant_id',
  'JOIN dbo.Service_requests req ON req.request_id=sp.REQUEST_ID',
  'JOIN dbo.Services s ON s.service_id=req.service_id',
  'JOIN dbo.Volunteers_libraries vl ON vl.vlid=s.vlid AND vl.vlid=ledger.volunteer_vlid',
  'JOIN dbo.Volunteers v ON v.volunteer_id=vl.volunteer_id',
  'JOIN dbo.Persons vp ON vp.person_id=v.person_id AND vp.role=N\'Volunteer\'',
  'JOIN dbo.Libraries l ON l.library_id=vl.library_id',
  'JOIN dbo.Libraryusers_libraries ul ON ul.llid=ledger.learner_llid AND ul.luid=req.luid AND ul.library_id=vl.library_id',
  'JOIN dbo.Library_users u ON u.luid=ul.luid',
  'JOIN dbo.Persons owner ON owner.person_id=u.person_id AND owner.role=N\'Library User\'',
  'JOIN dbo.Transactions tx ON tx.transaction_id=ledger.spent_transaction_id AND tx.ttid=2 AND tx.request_id=req.request_id AND tx.credit_amount=ledger.credit_amount',
  'WHERE owner.person_id=@personId AND (@libraryId IS NULL OR ul.library_id=@libraryId)',
].join('\n');
const volunteerSource=[
  'SELECT ledger.settlement_id AS id,tx.transaction_date,tx.credit_amount,',
  "'Earned' AS type_name,s.service_name,l.library_name,",
  "CONCAT(up.first_name,' ',up.last_name) AS requester,vl.membership_no,",
  'vl.library_id,sp.REQUEST_ID AS request_id',
  'FROM dbo.Session_credit_settlements ledger',
  'JOIN dbo.Session_attendance attendance ON attendance.attendance_id=ledger.attendance_id',
  'JOIN dbo.Session_participants sp ON sp.PARTICIPANT_ID=attendance.participant_id',
  'JOIN dbo.Service_requests req ON req.request_id=sp.REQUEST_ID',
  'JOIN dbo.Services s ON s.service_id=req.service_id',
  'JOIN dbo.Volunteers_libraries vl ON vl.vlid=s.vlid AND vl.vlid=ledger.volunteer_vlid',
  'JOIN dbo.Volunteers v ON v.volunteer_id=vl.volunteer_id',
  'JOIN dbo.Persons owner ON owner.person_id=v.person_id AND owner.role=N\'Volunteer\'',
  'JOIN dbo.Libraries l ON l.library_id=vl.library_id',
  'JOIN dbo.Libraryusers_libraries ul ON ul.llid=ledger.learner_llid AND ul.luid=req.luid AND ul.library_id=vl.library_id',
  'JOIN dbo.Library_users u ON u.luid=ul.luid',
  'JOIN dbo.Persons up ON up.person_id=u.person_id AND up.role=N\'Library User\'',
  'JOIN dbo.Transactions tx ON tx.transaction_id=ledger.earned_transaction_id AND tx.ttid=1 AND tx.request_id=req.request_id AND tx.credit_amount=ledger.credit_amount',
  'WHERE owner.person_id=@personId AND (@libraryId IS NULL OR vl.library_id=@libraryId)',
].join('\n');
function createLedgerHistory({inspect=inspectSchema,query=accountingQuery}={}){
  return Object.freeze({
    async list(role,personId,libraryId,options={page:1,pageSize:20}){
      if(!['Library User','Volunteer'].includes(role)||!validId(personId)||
          libraryId!=null&&!validId(libraryId))
        throw new AccessError('Valid library membership and role are required.',403);
      try{verifyAttendanceStage(await inspect());}catch{
        return {available:false,reason:'Personal transaction history requires the reviewed attendance and settlement schema.',rows:[],total:null};
      }
      const source=role==='Library User'?learnerSource:volunteerSource;
      const filters=["(@search='' OR CHARINDEX(@search,CONCAT(service_name,' ',library_name,' ',membership_no))>0)"];
      const parameters={personId,libraryId:libraryId??null,search:options.search||'',
        offset:((options.page||1)-1)*(options.pageSize||20),pageSize:options.pageSize||20};
      if(options.id){filters.push('id=@id');parameters.id=options.id;}
      const where=filters.join(' AND ');
      const cte='WITH owned_ledger AS ('+source+')';
      const rows=await query(cte+' SELECT COUNT(*) AS total FROM owned_ledger WHERE '+where+';'+
        cte+' SELECT * FROM owned_ledger WHERE '+where+' ORDER BY id DESC OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;',
        parameters,{serializable:true,requiredStage:'desktop-participants-v1'});
      return {available:true,rows:rows[1],total:rows[0][0].total,
        page:options.page||1,pageSize:options.pageSize||20,scope:'authenticated-membership-ledger'};
    },
  });
}
module.exports={createLedgerHistory,learnerSource,volunteerSource};
