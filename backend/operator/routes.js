'use strict';

// Librarian (Operator in the SQL schema) HTTP routes.
//
// The router is mounted under /api/operator. Each request is restricted to
// the signed-in Librarian's one assigned library. The underlying services
// repeat authority checks inside protected database transactions.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireRole } = require('../middleware/access');
const { AccessError, authorizeLibrary, validId } = require('../auth/authorization');
const { renewPasswordSession } = require('../auth/renew-password-session');
const { listOptions, reportCsv } = require('../admin/routes');
const { createOperatorRepository } = require('./repository');
const { createOperatorService } = require('./service');
const {
  createSessionCompletionService,
  canCompleteSession
} = require('../sessions/completion-service');
const { createCreditPreviewService } = require('../sessions/credit-preview');
const { createSessionAccountingService } = require('../sessions/accounting-service');

const RESOURCES = new Set([
  'services', 'requests', 'members', 'volunteers',
  'sessions', 'locations', 'transactions'
]);

function createOperatorRouter(
  repository = createOperatorRepository(),
  service = createOperatorService(),
  sessionSecret,
  sessionCompletion = createSessionCompletionService(),
  creditPreview = createCreditPreviewService(),
  accounting = createSessionAccountingService()
) {
  const router = express.Router();
  router.use(requireRole('Operator'));

  // Always derive the active library from the authenticated assignment.
  router.use((req, _res, next) => {
    req.librarianLibraryId = req.identity.libraries[0].library_id;
    if (req.query.libraryId !== undefined) {
      authorizeLibrary(req.identity, req.query.libraryId);
    }
    next();
  });

  const context = req => ({
    personId: req.identity.person_id,
    libraryId: req.librarianLibraryId
  });

  const recordId = value => {
    const id = validId(value);
    if (!id) throw new AccessError('Invalid record ID.', 400);
    return id;
  };

  // PROFILE: changes to a Librarian's own account, not their role/library.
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

  // APPROVALS: Librarians decide whether a Volunteer service is approved.
  for (const decision of ['approve', 'reject']) {
    router.post('/services/:id/' + decision, async (req, res) => {
      res.json(await service.decideService(
        context(req),
        recordId(req.params.id),
        decision,
        req.body
      ));
    });
  }

  // SESSIONS: completion only changes the session status.
  // Confirmation of attendance and transfer of credits are separate actions.
  router.post('/sessions/:id/complete', async (req, res) => {
    res.json(await sessionCompletion.complete(
      { ...context(req), role: 'Operator' },
      recordId(req.params.id),
      req.body
    ));
  });

  // This preview is read-only; no learner is automatically marked Present.
  router.get('/sessions/:id/credit-preview', async (req, res) => {
    res.json(await creditPreview.preview(
      { ...context(req), role: 'Operator' },
      recordId(req.params.id)
    ));
  });

  // Four steps in the credit-processing wizard:
  // list Completed sessions -> preview -> confirm attendance -> process.
  router.get('/sessions/:id/accounting', async (req, res) => {
    res.json(await accounting.preview(
      { ...context(req), role: 'Operator' },
      recordId(req.params.id)
    ));
  });

  router.post('/sessions/:id/attendance', async (req, res) => {
    res.json(await accounting.confirmAttendance(
      { ...context(req), role: 'Operator' },
      recordId(req.params.id),
      req.body
    ));
  });

  router.post('/sessions/:id/process-credits', async (req, res) => {
    res.json(await accounting.processCredits(
      { ...context(req), role: 'Operator' },
      recordId(req.params.id),
      req.body
    ));
  });

  // List and detail responses may display an explicit Complete button only
  // when both the feature is enabled and that session is eligible.
  const annotateSessions = result => {
    if (result.available === true && Array.isArray(result.rows)) {
      result.rows = result.rows.map(row => ({
        ...row,
        can_complete:
          sessionCompletion.available === true && canCompleteSession(row)
      }));
    }
    return result;
  };

  // READ-ONLY DATA: dashboard, own profile, reports and CSV export.
  router.get('/dashboard', async (req, res) => {
    res.json(await repository.dashboard(
      req.librarianLibraryId,
      { ...context(req), role: 'Operator' }
    ));
  });

  router.get('/profile', async (req, res) => {
    res.json(await repository.profile(req.identity.person_id));
  });

  router.get('/reports', async (req, res) => {
    res.json(await repository.reports(
      req.librarianLibraryId,
      { ...context(req), role: 'Operator' }
    ));
  });

  router.get('/reports.csv', async (req, res) => {
    const report = await repository.reports(
      req.librarianLibraryId,
      { ...context(req), role: 'Operator' }
    );
    res.type('text/csv; charset=utf-8')
      .attachment('librarian-reports.csv')
      .send(reportCsv(report));
  });

  // GENERIC READ LISTS: allowlisted resources and filters only.
  // "creditProcessing=true" selects verified Completed sessions; it is not
  // permission to post attendance or credits.
  router.get('/:resource', async (req, res, next) => {
    if (!RESOURCES.has(req.params.resource)) return next();

    const allowedFilters = [
      'libraryId', 'search', 'page', 'pageSize',
      'status', 'dateFrom', 'dateTo', 'creditProcessing'
    ];
    if (Object.keys(req.query).some(key => !allowedFilters.includes(key))) {
      throw new AccessError('Unknown list filter.', 400);
    }

    const { creditProcessing, ...filters } = req.query;
    if (
      creditProcessing !== undefined &&
      (req.params.resource !== 'sessions' || creditProcessing !== 'true')
    ) {
      throw new AccessError('Invalid credit-processing filter.', 400);
    }

    const options = listOptions(req.params.resource, filters);
    const result = req.params.resource === 'sessions' &&
      creditProcessing === 'true'
      ? await accounting.listSessions(
          { ...context(req), role: 'Operator' },
          options
        )
      : await (
          req.params.resource === 'sessions' && repository.sessionList
            ? repository.sessionList(
                { ...context(req), role: 'Operator' },
                options
              )
            : repository.list(
                req.params.resource,
                req.librarianLibraryId,
                options
              )
        );

    res.json(
      req.params.resource === 'sessions' ? annotateSessions(result) : result
    );
  });

  // Single-record details repeat the same allowlist and library scope.
  router.get('/:resource/:id', async (req, res, next) => {
    if (!RESOURCES.has(req.params.resource)) return next();

    const options = { id: recordId(req.params.id), page: 1, pageSize: 1 };
    const result = await (
      req.params.resource === 'sessions' && repository.sessionList
        ? repository.sessionList(
            { ...context(req), role: 'Operator' },
            options
          )
        : repository.list(
            req.params.resource,
            req.librarianLibraryId,
            options
          )
    );

    if (!result.available) throw new AccessError(result.reason, 409);
    if (!result.rows.length) {
      throw new AccessError('Record not found at your library.', 404);
    }

    res.json({
      record: req.params.resource === 'sessions'
        ? annotateSessions(result).rows[0]
        : result.rows[0],
      scope: result.scope
    });
  });

  router.use((req, res) => res.status(
    ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? 404 : 405
  ).json({
    error: 'This operation is not permitted for the Librarian role.'
  }));

  return router;
}

module.exports = { createOperatorRouter };
