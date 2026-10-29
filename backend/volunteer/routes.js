'use strict';

// Volunteer HTTP routes.
//
// Volunteers may offer services and schedule sessions only at libraries
// where they have an authorized membership. Scheduling is a separate,
// explicitly enabled capability; it does not award time credits.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireRole } = require('../middleware/access');
const { AccessError, authorizeLibrary, validId } = require('../auth/authorization');
const { renewPasswordSession } = require('../auth/renew-password-session');
const { listOptions } = require('../admin/routes');
const { createVolunteerRepository } = require('./repository');
const { createVolunteerService } = require('./service');
const { createSessionCreationService } = require('../sessions/creation-service');

const RESOURCES = new Set([
  'services', 'requests', 'credits', 'sessions', 'session-scheduling',
  'transactions', 'categories', 'locations'
]);

function createVolunteerRouter(
  repository = createVolunteerRepository(),
  service = createVolunteerService(),
  sessionSecret,
  sessionCreation = createSessionCreationService()
) {
  const router = express.Router();
  router.use(requireRole('Volunteer'));

  router.use((req, _res, next) => {
    req.volunteerLibraryId = req.query.libraryId === undefined
      ? null
      : authorizeLibrary(req.identity, req.query.libraryId);
    next();
  });

  const context = req => ({
    personId: req.identity.person_id,
    libraryId: req.volunteerLibraryId
  });

  const recordId = value => {
    const id = validId(value);
    if (!id) throw new AccessError('Invalid record ID.', 400);
    return id;
  };

  // SESSION CREATION: one group session can link multiple approved requests.
  // The service and its SQL writer repeat eligibility and conflict checks.
  router.post('/sessions', async (req, res) => {
    if (sessionCreation.available !== true) {
      throw new AccessError(
        'Session creation is disabled pending database compatibility and security approval.',
        405
      );
    }
    if (Object.keys(req.query).some(key => key !== 'libraryId')) {
      throw new AccessError('Unknown session filter.', 400);
    }

    authorizeLibrary(req.identity, req.body?.library_id);
    const result = await sessionCreation.create(
      { ...context(req), role: 'Volunteer' },
      req.body,
      req.get('Idempotency-Key')
    );
    res.status(result.replayed ? 200 : 201).json(result);
  });

  // PREVIEW: POST carries a structured proposal, but does not save anything.
  // The shared /api CSRF middleware still protects this endpoint.
  router.post('/session-scheduling/validate', async (req, res) => {
    if (!repository.validateSessionPlan) {
      throw new AccessError('Session planning is unavailable in this workspace.', 409);
    }
    if (req.body?.library_id !== undefined) {
      authorizeLibrary(req.identity, req.body.library_id);
    }
    res.json(await repository.validateSessionPlan(
      { ...context(req), role: 'Volunteer' },
      req.body
    ));
  });

  // SERVICES AND REQUESTS: the Volunteer offers a service, then decides
  // whether to accept eligible requests for their approved services.
  router.post('/services', async (req, res) => {
    if (req.body?.library_id !== undefined) {
      authorizeLibrary(req.identity, req.body.library_id);
    }
    res.status(201).json(await service.offerService(context(req), req.body));
  });

  for (const decision of ['approve', 'reject']) {
    router.post('/requests/:id/' + decision, async (req, res) => {
      res.json(await service.decideRequest(
        context(req),
        recordId(req.params.id),
        decision,
        req.body
      ));
    });
  }

  // PROFILE: update only the authenticated Volunteer account.
  router.put('/profile', async (req, res) => {
    res.json(await service.updateProfile(context(req), req.body));
  });

  router.post(
    '/profile/password',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 5,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many password attempts. Try again later.' }
    }),
    async (req, res) => {
      const personId = req.identity.person_id;
      const { hash } = await service.changePassword(context(req), req.body);
      await renewPasswordSession(req, res, hash, personId, sessionSecret);
    }
  );

  router.get('/profile', async (req, res) => {
    res.json(await repository.profile(req.identity.person_id));
  });

  router.get('/dashboard', async (req, res) => {
    res.json(await repository.dashboard(
      req.identity.person_id,
      req.volunteerLibraryId
    ));
  });

  // READ LISTS: include the session-scheduling options when requested.
  router.get('/:resource', async (req, res, next) => {
    const resource = req.params.resource;
    if (!RESOURCES.has(resource)) return next();

    const allowedFilters = [
      'libraryId', 'search', 'page', 'pageSize',
      'status', 'dateFrom', 'dateTo'
    ];
    if (Object.keys(req.query).some(key => !allowedFilters.includes(key))) {
      throw new AccessError('Unknown list filter.', 400);
    }

    const options = listOptions(resource, req.query);
    const result = await (
      resource === 'sessions' && repository.sessionList
        ? repository.sessionList(
            { ...context(req), role: 'Volunteer' },
            options
          )
        : resource === 'session-scheduling' && repository.sessionPlanningOptions
          ? repository.sessionPlanningOptions(
              { ...context(req), role: 'Volunteer' }
            )
          : repository.list(
              resource,
              req.identity.person_id,
              req.volunteerLibraryId,
              options
            )
    );

    if (resource === 'session-scheduling') {
      result.writingEnabled =
        result.available === true && sessionCreation.available === true;
      if (result.writingEnabled) {
        result.reason =
          'Create one online session for the selected approved requests. Attendance and credits are separate.';
      }
    }

    res.json(result);
  });

  // DETAILS: a record is visible only in the signed-in membership scope.
  router.get('/:resource/:id', async (req, res, next) => {
    const resource = req.params.resource;
    if (!RESOURCES.has(resource)) return next();

    const options = { id: recordId(req.params.id), page: 1, pageSize: 1 };
    const result = await (
      resource === 'sessions' && repository.sessionList
        ? repository.sessionList(
            { ...context(req), role: 'Volunteer' },
            options
          )
        : repository.list(
            resource,
            req.identity.person_id,
            req.volunteerLibraryId,
            options
          )
    );

    if (!result.available) throw new AccessError(result.reason, 409);
    if (!result.rows.length) {
      throw new AccessError('Record not found in your registered memberships.', 404);
    }
    res.json({ record: result.rows[0], scope: result.scope });
  });

  // All other write methods and unknown endpoints remain prohibited.
  router.use((req, res) => res.status(
    ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? 404 : 405
  ).json({ error: 'This operation is not permitted for the Volunteer role.' }));

  return router;
}

module.exports = { createVolunteerRouter };
