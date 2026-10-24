const {AccessError}=require('../auth/authorization');
const {fields,text,id}=require('../admin/validation');
function serviceOffering(body) {
  fields(body,['library_id','service_name','description','category_id','time_credit','note']);
  if(typeof body.time_credit!=='number' || !Number.isInteger(body.time_credit) || body.time_credit<=0 || body.time_credit>2147483647) throw new AccessError('Time credits must be a positive whole number within the database range.',400);
  return {library_id:id(body.library_id),service_name:text(body,'service_name',100),description:text(body,'description',300),
    category_id:id(body.category_id),time_credit:body.time_credit,note:text(body,'note',150,{optional:true})};
}
module.exports={serviceOffering};
