const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const { getDatabaseName } = require('./database/connection');
const defaultRepository = require('./database/identity');
const { createAdminRouter } = require('./admin/routes');
const { createOperatorRouter } = require('./operator/routes');
const { createVolunteerRouter } = require('./volunteer/routes');
const { createLibraryUserRouter } = require('./library-user/routes');
const { ROLE_PATHS, AccessError, validId, resolveIdentity, authorizeLibrary } = require('./auth/authorization');
const { requireIdentity, requireRole, csrfProtection } = require('./middleware/access');

const { BCRYPT_HASH, credentialTag } = require('./auth/credentials');
// Use comparable work even for unknown accounts; no dummy credential is stored in the database.
const dummyHash = bcrypt.hashSync(randomBytes(32).toString('hex'), 10);

// Application entry point for HTTP, authentication and four roles.
// The frontend is static HTML/CSS/JS; all private data flows through /api.
// Session identity, CSRF checking and authorization stay server-side.
function createApp({ readDatabaseName = getDatabaseName, repository = defaultRepository, logger = console,
  sessionSecret = process.env.SESSION_SECRET, sessionStore, loginLimit = 10, adminRepository, adminService, operatorRepository, operatorService, volunteerRepository, volunteerService, libraryUserRepository, libraryUserService, sessionCreationService, sessionCompletionService, sessionCreditPreviewService, sessionAccountingService } = {}) {
  if (typeof sessionSecret !== 'string' || sessionSecret.length < 32) throw new Error('Set SESSION_SECRET to at least 32 random characters in .env.');
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.use(session({ name: 'library.sid', secret: sessionSecret, store: sessionStore,
    resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 60 * 1000 } }));
  app.use(['/api', '/login', '/logout', '/dashboard'], (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const apiIdentity = requireIdentity(repository,{sessionSecret});
  const pageIdentity = requireIdentity(repository, { page: true, sessionSecret });

  app.get('/api/session', async (req, res, next) => {
    req.session.csrfToken ||= randomBytes(32).toString('hex');
    if (!req.session.personId) return res.json({ csrfToken: req.session.csrfToken, user: null });
    return apiIdentity(req, res, (error) => error ? next(error) : res.json({ csrfToken: req.session.csrfToken, user: req.identity }));
  });
  app.get('/login', (_req, res) => res.sendFile(path.join(__dirname, '../frontend/login.html')));
  app.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: loginLimit,
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many login attempts. Try again in 15 minutes.' } }), csrfProtection, async (req, res) => {
    const { username, password } = req.body || {};
    const invalid = () => res.status(401).json({ error: 'Invalid username or password.' });
    if (typeof username !== 'string' || !username.trim() || username.length > 50 ||
        typeof password !== 'string' || !password || Buffer.byteLength(password, 'utf8') > 72) return invalid();
    const people = await repository.findByUsername(username.trim());
    const person = people.length === 1 ? people[0] : null;
    // Costs above 15 are rejected to bound CPU work from malformed/corrupted data.
    const supported = person && typeof person.password === 'string' && BCRYPT_HASH.test(person.password);
    const matches = await bcrypt.compare(password, supported ? person.password : dummyHash);
    if (!supported || !matches || !validId(person.person_id)) return invalid();
    const current = await repository.loadIdentity(person.person_id);
    const identity = resolveIdentity(current);
    if (current.persons[0].password !== person.password) return invalid();
    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.personId = identity.person_id;
    req.session.credentialTag = credentialTag(person.password,sessionSecret);
    req.session.csrfToken = randomBytes(32).toString('hex');
    await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
    res.json({ redirect: identity.dashboard });
  });
  app.post('/logout', csrfProtection, (req, res, next) => {
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie('library.sid', { path: '/' });
      res.sendStatus(204);
    });
  });
  for (const [role, route] of Object.entries(ROLE_PATHS)) {
    app.get(route, pageIdentity, requireRole(role), (_req, res) => res.sendFile(path.join(__dirname, 'pages/admin.html')));
  }
  // Every API placed in this router requires fresh session-derived identity and library membership.
  // All role APIs share fresh authenticated identity and CSRF protection.
  const protectedApi = express.Router();
  protectedApi.use(apiIdentity);
  protectedApi.use((req, res, next) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? next() : csrfProtection(req, res, next));
  protectedApi.get('/dashboard', (req, res) => {
    const libraryId = req.query.libraryId === undefined ? null : authorizeLibrary(req.identity, req.query.libraryId);
    res.json({ user: req.identity, selectedLibraryId: libraryId,
      libraries: libraryId ? req.identity.libraries.filter((l) => l.library_id === libraryId) : req.identity.libraries });
  });
  // Role modules: Admin, Librarian (internally Operator), Volunteer, Library User.
  protectedApi.use('/admin', createAdminRouter(adminRepository,adminService,sessionSecret));
  protectedApi.use('/operator', createOperatorRouter(operatorRepository,operatorService,sessionSecret,sessionCompletionService,sessionCreditPreviewService,sessionAccountingService));
  protectedApi.use('/volunteer', createVolunteerRouter(volunteerRepository,volunteerService,sessionSecret,sessionCreationService));
  protectedApi.use('/library-user', createLibraryUserRouter(libraryUserRepository,libraryUserService,sessionSecret));
  // Future APIs must also authorize each database-loaded record and apply role/ownership/status rules.
  app.use('/api', protectedApi);
  app.get('/test-db', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ databaseName: await readDatabaseName() }); }
    catch (error) {
      logger.error('Database connectivity check failed:', error.message);
      res.status(503).json({ error: 'Database unavailable. Check local SQL Server configuration and server logs.' });
    }
  });
  app.use(express.static(path.resolve(__dirname, '../frontend'), { index: 'index.html' }));
  app.use((error, _req, res, _next) => {
    if (error instanceof AccessError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') return res.status(400).json({ error: 'Invalid request body.' });
    logger.error('Request failed:', error.message);
    res.status(503).json({ error: 'The application is temporarily unavailable. Please try again later.' });
  });
  return app;
}

module.exports = { createApp };
