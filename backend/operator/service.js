const {activeMembership}=require('../database/stages');
const { AccessError } = require('../auth/authorization');
const { fields } = require('../admin/validation');
const { createSqlWriteStore } = require('../admin/write-store');
const { createProfileOperations } = require('../auth/profile-service');

async function assertLibrarian(tx, context) {
  const people = await tx.select('Persons',{person_id:context.personId});
  const assignments = await tx.select('Operators',{person_id:context.personId});
  const otherRoles = [];
  for (const table of ['Itadmins','Volunteers','Library_users']) otherRoles.push(...await tx.select(table,{person_id:context.personId}));
  if (people.length !== 1 || people[0].role !== 'Operator' || assignments.length !== 1 || otherRoles.length ||
      assignments[0].library_id !== context.libraryId || (await tx.select('Libraries',{library_id:context.libraryId})).length !== 1) {
    throw new AccessError('Your Librarian library assignment changed. Please sign in again.');
  }
}
function createOperatorService(store = createSqlWriteStore(undefined,{capability:'operator'})) {
  const run = (context, work) => store.transaction(async (tx) => { await assertLibrarian(tx,context); return work(tx); });
  return {
    ...createProfileOperations(run),
    async decideService(context, serviceId, decision, body) {
      fields(body === undefined ? {} : body,[]);
      if (!['approve','reject'].includes(decision)) throw new AccessError('Invalid service decision.',400);
      return run(context,async (tx) => {
        const services = await tx.select('Services',{service_id:serviceId});
        if (services.length !== 1 || (await tx.select('Volunteers_libraries',{vlid:services[0].vlid,library_id:context.libraryId})).filter((m)=>activeMembership(m,tx.stage)).length !== 1) throw new AccessError('Service not found at your library.',404);
        const statuses = await tx.select('Statuses');
        const targetName = decision === 'approve' ? 'approved' : 'rejected';
        const resolveStatus = (name) => {
          const matches = statuses.filter((s) => typeof s.status_name === 'string' && s.status_name.trim().toLowerCase() === name);
          if (matches.length !== 1) throw new AccessError(`A unique ${name} service status is required. Ask the database owner to review Statuses. Nothing was changed.`,409);
          return matches[0].status_id;
        };
        const pendingId = resolveStatus('pending'), targetId = resolveStatus(targetName);
        if (services[0].status_id !== pendingId) throw new AccessError('Only pending services can be approved or rejected. Refresh to see the latest decision.',409);
        await tx.decideService(serviceId,context.libraryId,pendingId,targetId);
        return {id:serviceId,message:`Service ${targetName}.`};
      });
    },
  };
}
module.exports={createOperatorService,assertLibrarian};
