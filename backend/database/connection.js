const { databaseConfig } = require('../config/environment');

async function getDatabaseName() {
  // Load the native Windows Authentication driver only when the endpoint is used.
  const config = databaseConfig();
  const sql = require('mssql/msnodesqlv8');
  const pool = new sql.ConnectionPool(config);
  try {
    await pool.connect();
    const result = await pool.request().query('SELECT DB_NAME() AS databaseName;');
    return result.recordset[0].databaseName;
  } finally {
    await pool.close();
  }
}

module.exports = { getDatabaseName };
