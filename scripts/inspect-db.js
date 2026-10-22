const fs = require('node:fs');
const { inspectSchema } = require('../backend/database/schema');
async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--output') throw new Error('Usage: npm run inspect-db -- --output schema-report.json');
  const report = await inspectSchema();
  if (report.context.database_name !== 'TIMETOCREDITDB') throw new Error('Connected database is not TIMETOCREDITDB; no report saved.');
  fs.writeFileSync(args[1], JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log('Read-only metadata exported. No application records were read or changed.');
  if (report.context.can_view_definition !== 1) console.log('Metadata visibility is incomplete; VIEW DEFINITION permission must be confirmed before writes are designed.');
}
main().catch(() => {
  console.error('Schema export failed. Check the Windows database configuration, metadata permissions, and that the output file does not already exist.');
  process.exitCode = 1;
});
