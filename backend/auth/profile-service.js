const bcrypt = require('bcryptjs');
const { AccessError } = require('./authorization');
const { BCRYPT_HASH } = require('./credentials');
const validation = require('../admin/validation');

// Each caller supplies a transaction that revalidates its own role and library assignment.
function createProfileOperations(run) {
  return {
    async updateProfile(context, body) {
      const data = validation.personal(body);
      return run(context, async (tx) => {
        if ((await tx.select('Locations', {location_id:data.location_id})).length !== 1) throw new AccessError('Choose a valid location.',400);
        if ((await tx.select('Persons', {username:data.username}, true)).some((p) => p.person_id !== context.personId)) throw new AccessError('That username is already in use.',409);
        await tx.update('Persons',context.personId,data);
        return {person_id:context.personId};
      });
    },
    async changePassword(context, body) {
      validation.fields(body,['current_password','password','confirm_password']);
      const password = validation.password(body);
      if (typeof body.current_password !== 'string' || Buffer.byteLength(body.current_password,'utf8') > 72) throw new AccessError('The current password is incorrect.',400);
      return run(context, async (tx) => {
        const [person] = await tx.select('Persons',{person_id:context.personId});
        if (!BCRYPT_HASH.test(person?.password || '') || !await bcrypt.compare(body.current_password,person.password)) throw new AccessError('The current password is incorrect.',400);
        if (await bcrypt.compare(password,person.password)) throw new AccessError('Choose a new password different from your current password.',400);
        const hash = await bcrypt.hash(password,12);
        await tx.update('Persons',context.personId,{password:hash});
        return {hash}; // Internal result: never serialize a password hash.
      });
    },
  };
}
module.exports = { createProfileOperations };
