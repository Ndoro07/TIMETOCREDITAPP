const fs = require('node:fs');
const { inspectSchema } = require('../backend/database/schema');

const allowed=Object.freeze({
  context:new Set(['database_name','database_collation','can_view_definition']),
  columns:new Set(['schema_name','table_name','column_name','type_name','collation_name','max_length','precision','scale','is_nullable','is_identity','is_computed','default_constraint','has_default','default_definition_hash','identity_seed','identity_increment']),
  indexes:new Set(['schema_name','table_name','index_name','is_primary_key','is_unique','is_unique_constraint','has_filter','filter_hash','is_disabled','is_hypothetical','type_desc','column_name','key_ordinal','is_included_column','is_descending_key']),
  foreignKeys:new Set(['constraint_name','source_schema','source_table','source_column','target_schema','target_table','target_column','column_ordinal','delete_action','update_action','is_disabled','is_not_trusted']),
  checks:new Set(['schema_name','table_name','constraint_name','parent_column_id','is_disabled','is_not_trusted','definition_hash']),
  triggers:new Set(['schema_name','table_name','trigger_name','is_disabled']),
});
const topLevel=new Set(['metadata_only','sql_definitions_omitted','metadata_format_version','definition_hash_version','exported_at','context','columns','indexes','foreignKeys','checks','triggers']);
function assertSafeReport(report) {
  if(!report||typeof report!=='object'||Array.isArray(report)||Object.keys(report).some(key=>!topLevel.has(key))
    ||report.metadata_only!==true||report.sql_definitions_omitted!==true||report.metadata_format_version!==2||report.definition_hash_version!==2
    ||!report.context||Object.keys(report.context).some(key=>!allowed.context.has(key))
    ||report.context.database_name!=='TIMETOCREDITDB')throw new Error('Unsafe or incomplete metadata report');
  for(const collection of ['columns','indexes','foreignKeys','checks','triggers']){
    if(!Array.isArray(report[collection]))throw new Error('Unsafe or incomplete metadata report');
    for(const row of report[collection])if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(key=>!allowed[collection].has(key)))throw new Error('Unsafe or incomplete metadata report');
  }
  const serialized=JSON.stringify(report);
  if(/"(?:definition|filter_definition|default_definition|password|connectionString)"\s*:/.test(serialized))throw new Error('Raw or private values are forbidden');
  return report;
}
async function exportReport(output, inspect = inspectSchema) {
  const report = assertSafeReport(await inspect());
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
module.exports = { exportReport,assertSafeReport };
