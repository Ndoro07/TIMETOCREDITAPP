const {AccessError}=require('./authorization');
// IDs are the existing database's workflow contract, not generated reference data.
const STATUS_IDS=Object.freeze({scheduled:1,live:2,pending:3,approved:4,rejected:5,completed:6,cancelled:7,processed:8});
const aliases=Object.freeze({scheduled:['scheduled'],live:['live'],pending:['pending','awaiting response','awaiting response from volunteer'],approved:['approved','approved, awaiting scheduled session'],rejected:['rejected'],completed:['completed','online session completed'],cancelled:['cancelled','online session cancelled'],processed:['credits processed']});
function resolveStatus(statuses,name) {
  const accepted=aliases[name];
  const rows=statuses.filter(s=>typeof s.status_name==='string'&&(accepted||[name]).includes(s.status_name.trim().toLowerCase()));
  if(rows.length!==1||(STATUS_IDS[name]!==undefined&&rows[0].status_id!==STATUS_IDS[name]))throw new AccessError(`A unique ${name} status with the reviewed numeric ID is required. Ask the database owner to review Statuses. Nothing was changed.`,409);
  return rows[0].status_id;
}
function statusSql(alias,name){
 if(!/^[a-z_][a-z_0-9]*$/i.test(alias)||!aliases[name])throw Error('Invalid workflow status selector');
 const values=aliases[name].map(s=>"'"+s+"'").join(',');
 return `${alias}.status_id=${STATUS_IDS[name]} AND LOWER(LTRIM(RTRIM(${alias}.status_name))) IN (${values}) AND (SELECT COUNT(*) FROM dbo.Statuses unique_status WHERE LOWER(LTRIM(RTRIM(unique_status.status_name))) IN (${values}))=1`;
}
const requestLabelSql=alias=>`CASE ${alias}.status_id WHEN 3 THEN 'Awaiting Response from Volunteer' WHEN 4 THEN 'Approved, Awaiting Scheduled Session' WHEN 5 THEN 'Rejected' ELSE 'Unreviewed Request Status' END`;
const sessionLabelSql=alias=>`CASE ${alias}.status_id WHEN 1 THEN 'Scheduled' WHEN 2 THEN 'Live' WHEN 3 THEN 'Awaiting Response' WHEN 4 THEN 'Approved' WHEN 5 THEN 'Rejected' WHEN 6 THEN 'Online Session Completed' WHEN 7 THEN 'Online Session Cancelled' WHEN 8 THEN 'Credits Processed' ELSE 'Unreviewed Session Status' END`;
module.exports={resolveStatus,STATUS_IDS,statusSql,requestLabelSql,sessionLabelSql};
