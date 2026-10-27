const { withConnection } = require('./connection');
const { definitionMetadata } = require('./stages');

const SCHEMA_QUERY = `
SELECT s.name AS schema_name, t.name AS table_name, c.name AS column_name,
  ty.name AS type_name, c.collation_name, c.max_length, c.precision, c.scale, c.is_nullable,
  c.is_identity, c.is_computed, dc.name AS default_constraint, CASE WHEN c.default_object_id=0 THEN 0 ELSE 1 END AS has_default,
  dc.definition AS default_definition,
  CONVERT(nvarchar(100),ident.seed_value) AS identity_seed,
  CONVERT(nvarchar(100),ident.increment_value) AS identity_increment
FROM sys.tables t JOIN sys.schemas s ON s.schema_id=t.schema_id
JOIN sys.columns c ON c.object_id=t.object_id JOIN sys.types ty ON ty.user_type_id=c.user_type_id
LEFT JOIN sys.default_constraints dc ON dc.object_id=c.default_object_id
LEFT JOIN sys.identity_columns ident ON ident.object_id=c.object_id AND ident.column_id=c.column_id
WHERE t.is_ms_shipped=0 ORDER BY s.name,t.name,c.column_id;
SELECT s.name AS schema_name, t.name AS table_name, i.name AS index_name, i.is_primary_key,
  i.is_unique, i.is_unique_constraint, i.has_filter, i.filter_definition, i.is_disabled, i.is_hypothetical, i.type_desc,
  c.name AS column_name, ic.key_ordinal, ic.is_included_column, ic.is_descending_key
FROM sys.tables t JOIN sys.schemas s ON s.schema_id=t.schema_id
JOIN sys.indexes i ON i.object_id=t.object_id JOIN sys.index_columns ic ON ic.object_id=i.object_id AND ic.index_id=i.index_id
JOIN sys.columns c ON c.object_id=t.object_id AND c.column_id=ic.column_id
WHERE t.is_ms_shipped=0 AND i.index_id>0 ORDER BY s.name,t.name,i.index_id,ic.index_column_id;
SELECT fk.name AS constraint_name, ps.name AS source_schema, pt.name AS source_table, pc.name AS source_column,
  rs.name AS target_schema, rt.name AS target_table, rc.name AS target_column,
  fkc.constraint_column_id AS column_ordinal, fk.delete_referential_action_desc AS delete_action,
  fk.update_referential_action_desc AS update_action, fk.is_disabled, fk.is_not_trusted
FROM sys.foreign_keys fk JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id=fk.object_id
JOIN sys.tables pt ON pt.object_id=fkc.parent_object_id JOIN sys.schemas ps ON ps.schema_id=pt.schema_id
JOIN sys.columns pc ON pc.object_id=pt.object_id AND pc.column_id=fkc.parent_column_id
JOIN sys.tables rt ON rt.object_id=fkc.referenced_object_id JOIN sys.schemas rs ON rs.schema_id=rt.schema_id
JOIN sys.columns rc ON rc.object_id=rt.object_id AND rc.column_id=fkc.referenced_column_id
ORDER BY fk.name,fkc.constraint_column_id;
SELECT s.name AS schema_name,t.name AS table_name,cc.name AS constraint_name,cc.parent_column_id,cc.is_disabled,cc.is_not_trusted,cc.definition
FROM sys.check_constraints cc JOIN sys.tables t ON t.object_id=cc.parent_object_id
JOIN sys.schemas s ON s.schema_id=t.schema_id ORDER BY s.name,t.name,cc.name;
SELECT s.name AS schema_name,t.name AS table_name,tr.name AS trigger_name,tr.is_disabled
FROM sys.triggers tr JOIN sys.tables t ON t.object_id=tr.parent_id
JOIN sys.schemas s ON s.schema_id=t.schema_id ORDER BY s.name,t.name,tr.name;
SELECT DB_NAME() AS database_name,
  CONVERT(nvarchar(128),DATABASEPROPERTYEX(DB_NAME(),N'Collation')) AS database_collation,
  HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'VIEW DEFINITION') AS can_view_definition;
`;

async function inspectSchema(connect = withConnection) {
  return connect(async (pool) => {
    const result = await pool.request().query(SCHEMA_QUERY);
    const [columns, indexes, foreignKeys, checks, triggers, context] = result.recordsets;
    return { metadata_only: true, sql_definitions_omitted: true, metadata_format_version: 2, definition_hash_version: 2, exported_at: new Date().toISOString(), ...definitionMetadata({ context: context[0], columns, indexes, foreignKeys, checks, triggers }) };
  });
}

module.exports = { inspectSchema, SCHEMA_QUERY };
