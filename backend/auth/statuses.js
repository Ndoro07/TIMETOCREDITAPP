const {AccessError}=require('./authorization');
function resolveStatus(statuses,name) {
  const rows=statuses.filter((s)=>typeof s.status_name==='string' && s.status_name.trim().toLowerCase()===name);
  if(rows.length!==1)throw new AccessError(`A unique ${name} status is required. Ask the database owner to review Statuses. Nothing was changed.`,409);
  return rows[0].status_id;
}
module.exports={resolveStatus};
