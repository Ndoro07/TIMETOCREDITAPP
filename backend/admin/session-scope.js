// Only actual, enabled, trusted foreign keys can establish session ownership.
// Legacy metadata remains inspectable; new relationships use Session_participants.
const allowedTables = new Set(['Online_sessions', 'Sessions_meetings', 'Session_participants', 'Service_requests', 'Services']);
const quote = (name) => `[${name.replace(/]/g, ']]')}]`;
function sessionScope(metadata) {
  if (metadata.context?.can_view_definition !== 1) return { available: false, reason: 'Full schema metadata visibility is required to establish session relationships.' };
  const tables = new Map();
  for (const column of metadata.columns) {
    if (!allowedTables.has(column.table_name)) continue;
    const key = `${column.schema_name}.${column.table_name}`;
    if (!tables.has(key)) tables.set(key, { schema: column.schema_name, name: column.table_name, columns: new Set() });
    tables.get(key).columns.add(column.column_name);
  }
  const uniqueTable = (name) => [...tables.values()].filter((table) => table.name === name);
  if (uniqueTable('Online_sessions').length !== 1 || uniqueTable('Services').length !== 1) return { available: false, reason: 'A unique Online_sessions and Services table must be visible.' };
  const start = uniqueTable('Online_sessions')[0];
  for (const column of ['session_id', 'session_date', 'start_time', 'end_time', 'platform', 'session_title', 'status_id']) {
    if (!start.columns.has(column)) return { available: false, reason: `Online_sessions metadata does not include ${column}.` };
  }
  const groups = new Map();
  for (const fk of metadata.foreignKeys) {
    if (!allowedTables.has(fk.source_table) || !allowedTables.has(fk.target_table) || fk.is_disabled || fk.is_not_trusted) continue;
    const key = `${fk.source_schema}.${fk.source_table}.${fk.constraint_name}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(fk);
  }
  const edges = [];
  for (const group of groups.values()) {
    group.sort((a, b) => a.column_ordinal - b.column_ordinal);
    const first = group[0];
    const from = `${first.source_schema}.${first.source_table}`, to = `${first.target_schema}.${first.target_table}`;
    if (!tables.has(from) || !tables.has(to)) continue;
    if (!group.every((fk) => tables.get(from).columns.has(fk.source_column) && tables.get(to).columns.has(fk.target_column))) continue;
    edges.push({ from, to, columns: group.map((fk) => [fk.source_column, fk.target_column]) });
    edges.push({ from: to, to: from, columns: group.map((fk) => [fk.target_column, fk.source_column]) });
  }
  const paths = [];
  function walk(current, visited, path) {
    if (tables.get(current).name === 'Services') { paths.push(path); return; }
    for (const edge of edges.filter((item) => item.from === current && !visited.has(item.to))) {
      walk(edge.to, new Set([...visited, edge.to]), [...path, edge]);
    }
  }
  walk(`${start.schema}.${start.name}`, new Set([`${start.schema}.${start.name}`]), []);
  if (paths.length !== 1) return { available: false, reason: paths.length ? 'Multiple session-to-service relationships require review before scoped session reporting.' : 'No confirmed foreign-key path from Online_sessions to Services. Export the schema for review.' };
  const path = paths[0];
  let from = `${quote(start.schema)}.${quote(start.name)} os`;
  path.forEach((edge, index) => {
    const target = tables.get(edge.to);
    const previousAlias = index === 0 ? 'os' : `link${index}`;
    from += ` JOIN ${quote(target.schema)}.${quote(target.name)} link${index + 1} ON ` + edge.columns.map(([source, destination]) => `${previousAlias}.${quote(source)}=link${index + 1}.${quote(destination)}`).join(' AND ');
  });
  const service = tables.get(path.at(-1).to);
  if (!service.columns.has('vlid')) return { available: false, reason: 'Services.vlid metadata is unavailable.' };
  from += ` JOIN Volunteers_libraries scope_vl ON scope_vl.vlid=link${path.length}.vlid`;
  return { available: true, from, path: [start.name, ...path.map((edge) => tables.get(edge.to).name)], predicate: 'scope_vl.library_id=@libraryId' };
}
module.exports = { sessionScope };
