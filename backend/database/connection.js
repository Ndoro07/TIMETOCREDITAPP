const { databaseConfig } = require('../config/environment');

async function withConnection(action) {
  const config = databaseConfig();
  const sql = require('mssql/msnodesqlv8');
  const pool = new sql.ConnectionPool(config);
  pool.on('error', () => {}); // Request errors are handled by the caller.
  try {
    await pool.connect();
    return await action(pool, sql);
  } finally {
    await pool.close();
  }
}

async function getDatabaseName() {
  return withConnection(async (pool) => {
    const result = await pool.request().query('SELECT DB_NAME() AS databaseName;');
    return result.recordset[0].databaseName;
  });
}

module.exports = { getDatabaseName, withConnection };
