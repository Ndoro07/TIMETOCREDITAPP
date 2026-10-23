const { createHmac, timingSafeEqual } = require('node:crypto');
const BCRYPT_HASH = /^\$2[aby]\$(0[4-9]|1[0-5])\$[./A-Za-z0-9]{53}$/;
function credentialTag(hash, secret) { return createHmac('sha256',secret).update(hash).digest('hex'); }
function matchesCredential(tag,hash,secret) {
  if (typeof tag !== 'string' || typeof hash !== 'string') return false;
  const expected=credentialTag(hash,secret), actual=Buffer.from(tag);
  return actual.length === expected.length && timingSafeEqual(actual,Buffer.from(expected));
}
module.exports={BCRYPT_HASH,credentialTag,matchesCredential};
