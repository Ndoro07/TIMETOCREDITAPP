const fs = require('node:fs');
const { inspectSchema } = require('../backend/database/schema');

async function exportReport(output, inspect = inspectSchema) {
  const report = await inspect();
  if (report.context.database_name !== 'TIMETOCREDITDB') throw new Error('Unexpected database; no report saved.');
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  return report;
}
async function main(args = process.argv.slice(2)) {
  if (args.length !== 2 || args[0] !== '--output') throw new Error('Usage: npm run inspect-db -- --output schema-report.json');
  const report = await exportReport(args[1]);
  console.log('Read-only metadata exported. No application records were read or changed.');
  if (report.context.can_view_definition !== 1) console.log('Metadata visibility is incomplete; VIEW DEFINITION permission must be confirmed before writes are designed.');
}
if (require.main === module) main().catch(() => {
  console.error('Schema export failed. Check the Windows database configuration, metadata permissions, and that the output file does not already exist.');
  process.exitCode = 1;
});
module.exports = { exportReport };
