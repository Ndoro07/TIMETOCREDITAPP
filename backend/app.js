const express = require('express');
const path = require('node:path');
const { getDatabaseName } = require('./database/connection');

function createApp({ readDatabaseName = getDatabaseName, logger = console } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/test-db', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json({ databaseName: await readDatabaseName() });
    } catch (error) {
      logger.error('Database connectivity check failed:', error.message);
      res.status(503).json({ error: 'Database unavailable. Check local SQL Server configuration and server logs.' });
    }
  });
  app.use(express.static(path.resolve(__dirname, '../frontend')));
  return app;
}

module.exports = { createApp };
