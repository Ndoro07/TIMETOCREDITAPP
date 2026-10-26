const { withConnection } = require('./connection');
const { SCHEMA_QUERY } = require('./schema');
const { detectStage, scopeSql } = require('./stages');
const { AccessError } = require('../auth/authorization');

// Guard every production read, including login; no cached/fallback schema stage.
// Shared lock holds schema selection and data reads together against approved migrations/writes.
function createReadQuery(connect = withConnection, {verifySchema=detectStage}={}) {
  return async (text, parameters = {}, { requiredStage, serializable = false } = {}) => connect(async (pool, sql) => {
    const transaction = new sql.Transaction(pool);
    let completed = false;
    transaction.on('rollback', () => { completed = true; });
    await transaction.begin(serializable ? sql.ISOLATION_LEVEL.SERIALIZABLE : sql.ISOLATION_LEVEL.READ_COMMITTED);
    try {
      const locked = await new sql.Request(transaction).query(`DECLARE @result int;
        EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Shared',@LockOwner='Transaction',@LockTimeout=10000;
        SELECT @result AS result;`);
      if (locked.recordsets[0][0].result < 0) throw new AccessError('Library data is temporarily busy. Please retry.',503);
      const metadata = await new sql.Request(transaction).query(SCHEMA_QUERY);
      const stage = verifySchema(metadata.recordsets);
      if (requiredStage && stage !== requiredStage) throw new AccessError('This feature requires the reviewed session relationship schema. Nothing was changed.',409);
      const request = new sql.Request(transaction);
      for (const [key, value] of Object.entries(parameters)) request.input(key, typeof value === 'number' ? sql.Int : sql.NVarChar(sql.MAX), value);
      const result = await request.query(scopeSql(text, stage));
      await transaction.commit();
      completed = true;
      return result.recordsets;
    } catch (error) {
      if (!completed) await transaction.rollback().catch(() => {});
      throw error;
    }
  });
}
const runQuery = createReadQuery();
module.exports = { createReadQuery, runQuery };
