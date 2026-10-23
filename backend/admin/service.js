const bcrypt = require('bcryptjs');
const { AccessError } = require('../auth/authorization');
const validation = require('./validation');
const { createSqlWriteStore } = require('./write-store');
const roleSpecs = {
  'Library User': { table:'Library_users',key:'luid',membership:'Libraryusers_libraries',membershipKey:'llid' },
  Volunteer: { table:'Volunteers',key:'volunteer_id',membership:'Volunteers_libraries',membershipKey:'vlid' },
  Operator: { table:'Operators',key:'operator_id' },
};
const denied = () => { throw new AccessError('Record not found in your permitted scope.',404); };
const conflict = (message) => { throw new AccessError(message,409); };
async function one(tx,table,where) { const rows = await tx.select(table,where); if (rows.length !== 1) denied(); return rows[0]; }
async function roleFor(tx,person) {
  const rows = [];
  for (const [role,spec] of Object.entries({ ...roleSpecs,Admin:{table:'Itadmins',key:'itadmin_id'} })) {
    for (const record of await tx.select(spec.table,{person_id:person.person_id})) rows.push({role,spec,record});
  }
  if (rows.length !== 1 || rows[0].role !== person.role) conflict('This account has inconsistent role records. Contact the database owner.');
  return rows[0];
}
async function assertAdmin(tx,context) {
  const person = await one(tx,'Persons',{person_id:context.personId});
  const role = await roleFor(tx,person);
  if (role.role !== 'Admin' || role.record.library_id !== context.libraryId) throw new AccessError('Your Admin library assignment changed. Please sign in again.');
  await one(tx,'Libraries',{library_id:context.libraryId});
}
async function locationExists(tx,id) { await one(tx,'Locations',{location_id:id}); }
async function uniqueUsername(tx,username,exceptId) {
  if ((await tx.select('Persons',{username},true)).some((p) => p.person_id !== exceptId)) conflict('That username is already in use.');
}
async function member(tx,context,personId) {
  const person = await one(tx,'Persons',{person_id:personId});
  if (!validation.ROLES.includes(person.role)) denied();
  const role = await roleFor(tx,person);
  if (role.role === 'Operator') {
    if (role.record.library_id !== context.libraryId) denied();
    return { person,...role,local:role.record,memberships:[role.record] };
  }
  const memberships = await tx.select(role.spec.membership,{[role.spec.key]:role.record[role.spec.key]});
  const local = memberships.filter((m) => m.library_id === context.libraryId);
  if (local.length !== 1) denied();
  return { person,...role,local:local[0],memberships };
}
async function allocateNumber(tx) {
  const numbers = new Set([...(await tx.select('Libraryusers_libraries')),...(await tx.select('Volunteers_libraries'))].map((m) => typeof m.membership_no === 'string' ? m.membership_no.trim().toUpperCase() : m.membership_no));
  for (let value=1;value<=999;value++) { const number=`MEM${String(value).padStart(3,'0')}`; if (!numbers.has(number)) return number; }
  conflict('All MEM001–MEM999 membership numbers are in use. No membership was created.');
}
async function addMembership(tx,personId,role,libraryId) {
  const spec = roleSpecs[role];
  if (role === 'Operator') { const id=await tx.insert('Operators',{person_id:personId,library_id:libraryId}); return {id}; }
  const roleRecord = await one(tx,spec.table,{person_id:personId});
  if ((await tx.select(spec.membership,{[spec.key]:roleRecord[spec.key],library_id:libraryId})).length) conflict('This person is already registered at your library.');
  const membership_no = await allocateNumber(tx);
  const id = await tx.insert(spec.membership,{[spec.key]:roleRecord[spec.key],library_id:libraryId,membership_no,credit_balance:0});
  return {id,membership_no};
}
function createAdminService(store = createSqlWriteStore()) {
  const run = (context,work) => store.transaction(async (tx) => { await assertAdmin(tx,context); return work(tx); });
  return {
    async createUser(context,body) {
      const data = validation.newPerson(body);
      const hash = await bcrypt.hash(data.password,12);
      return run(context,async (tx) => {
        await locationExists(tx,data.location_id); await uniqueUsername(tx,data.username);
        const personId = await tx.insert('Persons',{...data,password:hash,created_at:new Date().toISOString()});
        if (data.role !== 'Operator') await tx.insert(roleSpecs[data.role].table,{person_id:personId});
        const membership = await addMembership(tx,personId,data.role,context.libraryId);
        return {person_id:personId,...membership};
      });
    },
    async registerExisting(context,body) {
      validation.fields(body,['username','email','role','confirmed']);
      const username=validation.text(body,'username',50), email=validation.email(body,'email',100);
      if (!['Volunteer','Library User'].includes(body.role) || body.confirmed !== true) throw new AccessError('Confirm the exact username, email and membership role with the member.',400);
      return run(context,async (tx) => {
        const people = await tx.select('Persons',{username,email},true);
        if (people.length !== 1 || people[0].role !== body.role || (await tx.select('Persons',{username},true)).length !== 1) throw new AccessError('No eligible account matched the supplied identity details.',404);
        const person=people[0]; const role=await roleFor(tx,person);
        return addMembership(tx,person.person_id,role.role,context.libraryId);
      });
    },
    async updateUser(context,personId,body) {
      const data=validation.personal(body);
      return run(context,async (tx) => {
        const target=await member(tx,context,personId);
        if (target.memberships.length !== 1) conflict('This profile is shared across libraries. Ask the person to update it through an authorized personal-profile process.');
        await locationExists(tx,data.location_id); await uniqueUsername(tx,data.username,personId);
        await tx.update('Persons',personId,data); return {person_id:personId};
      });
    },
    async removeUser(context,personId) {
      return run(context,async (tx) => {
        const target=await member(tx,context,personId);
        if (target.role === 'Operator') {
          if (await tx.referenced('Operators',target.local.operator_id)) conflict('This Operator has historical transactions and cannot be removed.');
          await tx.remove('Operators',target.local.operator_id);
        } else {
          if (target.local.credit_balance !== 0) conflict('Membership removal requires a confirmed zero credit balance. Existing credits are preserved.');
          if (await tx.referenced(target.spec.membership,target.local[target.spec.membershipKey]) ||
            (target.role === 'Library User' && await tx.userRequestsAtLibrary(target.record.luid,context.libraryId))) conflict('Historical services or requests prevent removal of this membership.');
          await tx.remove(target.spec.membership,target.local[target.spec.membershipKey]);
        }
        return {message:'Removed from this library. The global person record and other memberships were preserved.'};
      });
    },
    async updateLibrary(context,body) {
      const data=validation.library(body);
      return run(context,async (tx) => { await locationExists(tx,data.location_id); await tx.update('Libraries',context.libraryId,data); return {library_id:context.libraryId}; });
    },
    async saveReference(context,resource,id,body) {
      const data=validation.reference(resource,body), spec=validation.REFERENCES[resource];
      return run(context,async (tx) => {
        if (id) await one(tx,spec.table,{[spec.key]:id});
        if (resource === 'locations') await one(tx,'Cities',{city_id:data.city_id});
        const where={ [spec.name]:data[spec.name],...(resource === 'locations'?{city_id:data.city_id}:{}) };
        if ((await tx.select(spec.table,where,true)).some((row)=>row[spec.key]!==id)) conflict('That name already exists in this scope.');
        if (id) await tx.update(spec.table,id,data); else id=await tx.insert(spec.table,data);
        return {id};
      });
    },
    async removeReference(context,resource,id) {
      const spec=validation.REFERENCES[resource];
      return run(context,async (tx) => {
        await one(tx,spec.table,{[spec.key]:id});
        if (await tx.referenced(spec.table,id)) conflict('This shared record is in use and cannot be deleted. No history was changed.');
        await tx.remove(spec.table,id); return {id};
      });
    },
    async updateProfile(context,body) {
      const data=validation.personal(body);
      return run(context,async (tx)=>{await locationExists(tx,data.location_id);await uniqueUsername(tx,data.username,context.personId);await tx.update('Persons',context.personId,data);return {person_id:context.personId};});
    },
    async changePassword(context,body) {
      validation.fields(body,['current_password','password','confirm_password']);
      const password=validation.password(body);
      if (typeof body.current_password!=='string' || Buffer.byteLength(body.current_password,'utf8')>72) throw new AccessError('The current password is incorrect.',400);
      return run(context,async(tx)=>{
        const person=await one(tx,'Persons',{person_id:context.personId});
        if (!/^\$2[aby]\$(0[4-9]|1[0-5])\$[./A-Za-z0-9]{53}$/.test(person.password || '') || !await bcrypt.compare(body.current_password,person.password)) throw new AccessError('The current password is incorrect.',400);
        if (await bcrypt.compare(password,person.password)) throw new AccessError('Choose a new password different from your current password.',400);
        const hash=await bcrypt.hash(password,12); await tx.update('Persons',context.personId,{password:hash});
        return {hash}; // Internal only: the router must never serialize this result.
      });
    },
  };
}
module.exports={createAdminService,allocateNumber};
