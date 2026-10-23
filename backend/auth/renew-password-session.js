const { randomBytes } = require('node:crypto');
const { credentialTag } = require('./credentials');
async function renewPasswordSession(req,res,hash,personId,sessionSecret) {
  try {
    await new Promise((resolve,reject)=>req.session.regenerate((error)=>error?reject(error):resolve()));
    req.session.personId=personId;
    req.session.credentialTag=credentialTag(hash,sessionSecret);
    req.session.csrfToken=randomBytes(32).toString('hex');
    await new Promise((resolve,reject)=>req.session.save((error)=>error?reject(error):resolve()));
    res.json({message:'Password changed. Other sessions will require login on their next protected request.',csrfToken:req.session.csrfToken});
  } catch {
    req.session?.destroy(()=>{});res.clearCookie('library.sid',{path:'/'});
    res.status(503).json({error:'Your password was changed, but this session could not be renewed. Log in with your new password.'});
  }
}
module.exports={renewPasswordSession};
