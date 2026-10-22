const { AccessError, resolveIdentity } = require('../auth/authorization');

function requireIdentity(repository, { page = false } = {}) {
  return async (req, res, next) => {
    if (!req.session.personId) return page ? res.redirect('/login') : res.status(401).json({ error: 'Please log in.' });
    try {
      // Resolve current role and membership on every request so revoked access is not cached in a session.
      req.identity = resolveIdentity(await repository.loadIdentity(req.session.personId));
      next();
    } catch (error) {
      if (error instanceof AccessError) {
        req.session.destroy(() => {});
        res.clearCookie('library.sid', { path: '/' });
      }
      next(error);
    }
  };
}

function requireRole(role) {
  return (req, _res, next) => req.identity?.role === role ? next() : next(new AccessError('Access denied for this role.'));
}

function csrfProtection(req, res, next) {
  if (!req.session.csrfToken || req.get('X-CSRF-Token') !== req.session.csrfToken) {
    return res.status(403).json({ error: 'Session token invalid. Reload the page and try again.' });
  }
  next();
}

module.exports = { requireIdentity, requireRole, csrfProtection };
