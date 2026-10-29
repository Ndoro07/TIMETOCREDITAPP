const { withConnection } = require('../database/connection');
const { SCHEMA_QUERY } = require('../database/schema');
const contract = require('../database/admin-schema.json');
const {detectStage,verifyAttendanceStage,activeSql,stageContract,stagePolicy}=require('../database/stages');
const {extended:attendanceContract,backupFreeParticipants,backupFreeExtended}=require('../database/contracts/attendance-extension');
const { AccessError } = require('../auth/authorization');

const writable = new Set(['Persons','Operators','Volunteers','Library_users','Volunteers_libraries','Libraryusers_libraries','Libraries','Cities','Locations','Service_categories']);
// Writable columns remain the original explicitly supported columns. Newly recognized
// tables/columns are read-only for internal reference checks, never new capabilities.
const originalColumns=new Set(contract.columns.map(c=>`${c.table_name}.${c.column_name}`));
function storageMetadata(approved) {
  const metadata=new Map();
  for(const column of approved.columns){
    if(!metadata.has(column.table_name))metadata.set(column.table_name,new Map());
    metadata.get(column.table_name).set(column.column_name,column);
  }
  const primaryKey=table=>{
    const keys=approved.indexes.filter(i=>i.table_name===table&&i.is_primary_key);
    if(keys.length!==1)throw new Error('Unsupported storage primary key');
    return keys[0].column_name;
  };
  const tableSql=table=>{if(!metadata.has(table))throw new Error('Unknown storage table');return `[dbo].[${table}]`;};
  const columnSql=(table,column)=>{if(!metadata.get(table)?.has(column))throw new Error('Unknown storage column');return `[${column}]`;};
  function explicitDefaults(table,values){
    for(const column of metadata.get(table)?.values()||[])if(column.has_default===1 && (!Object.hasOwn(values,column.column_name)||values[column.column_name]===undefined)){
      throw new AccessError('A defaulted column requires an explicit value in this operation. Nothing was saved.',503);
    }
  }
  return{metadata,primaryKey,tableSql,columnSql,explicitDefaults};
}
function assertSchema(recordsets) { return detectStage(recordsets); }
function sqlError(error,logger,capability) {
  if (error instanceof AccessError) return error;
  // msnodesqlv8 may attach the SQL Server number to a nested originalError.
  const number=[error?.number,error?.originalError?.info?.number,error?.originalError?.number]
    .map(value=>Number(value)).find(Number.isInteger);
  const code=typeof error?.code==='string'?error.code:null;
  // Diagnostics stay server-side. Never send SQL text, parameter values or
  // driver stack traces to the browser.
  try { logger?.error?.('SQL write failed', {
    capability,number:number??null,code,message:error?.message||String(error)
  }); } catch { /* Logging must not hide the original failure. */ }
  if ([547,2601,2627].includes(number)) return new AccessError('The change conflicts with an existing record or historical reference. Nothing was saved.',409);
  if ([1205,1222].includes(number)) return new AccessError('Another update conflicted with this request. Please try again.',409);
  if ([229,230,297].includes(number)) return new AccessError('The SQL Server account lacks permission for this change. Ask the database administrator to check write access. Nothing was saved.',503);
  if ([207,208].includes(number)) return new AccessError('The SQL Server tables or columns do not match the application. Database schema review is required. Nothing was saved.',503);
  return new AccessError('The database operation could not be completed. Nothing was saved. Check the server logs for the SQL error.',503);
}

function createSqlWriteStore(connect = withConnection, { capability = 'admin', logger = console } = {}) {
  if (!['admin','operator','volunteer','library-user'].includes(capability)) throw new Error('Unknown write capability');
  return {
    async transaction(work) {
      return connect(async (pool, sql) => {
        const transaction = new sql.Transaction(pool);
        let completed = false;
        transaction.on('rollback', () => { completed = true; });
        await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
        try {
          async function execute(text, parameters = {}) {
            const request = new sql.Request(transaction);
            for (const [key, value] of Object.entries(parameters)) {
              request.input(key, typeof value === 'number' ? sql.Int : sql.NVarChar(sql.MAX), value);
            }
            return (await request.query(text)).recordsets;
          }
          const lock = await execute(`DECLARE @result int;
            EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
            SELECT @result AS result;`);
          if (lock[0][0].result < 0) throw new AccessError('Another library update is being saved. Please retry.',409);
          const observed = await execute(SCHEMA_QUERY);
          const stage=assertSchema(observed);
          // Phase 8 adds foreign keys from credit settlements to existing memberships.
          // Include those *reviewed* tables for read-only reference checks, or
          // tx.referenced() incorrectly fails with "Unknown storage table".
          // The original write allowlist and originalColumns guards are unchanged.
          const hasAttendanceExtension=observed[0].some((column)=>
            column.schema_name==='dbo' && column.table_name==='Session_credit_settlements');
          const backupRemoved=!observed[0].some((column)=>
            column.schema_name==='dbo' && column.table_name==='Sessions_meetings_backup');
          const approvedMetadata=hasAttendanceExtension
            ? (verifyAttendanceStage(observed),backupRemoved?backupFreeExtended:attendanceContract)
            : stage==='desktop-participants-v1' && backupRemoved
              ? backupFreeParticipants
              : stageContract(stage);
          const {metadata,primaryKey,tableSql,columnSql,explicitDefaults}=storageMetadata(approvedMetadata);
          const collations = new Map(observed[0].map((column) => [`${column.table_name}.${column.column_name}`,column.collation_name]));
          function whereClause(table, where, insensitive = false) {
            const parameters = {};
            const terms = Object.entries(where).map(([column,value], index) => {
              const name = `where${index}`; parameters[name] = value;
              return insensitive && typeof value === 'string' ? `LOWER(LTRIM(RTRIM(${columnSql(table,column)})))=LOWER(@${name})` : `${columnSql(table,column)}=@${name}`;
            });
            if (!terms.length) return { text: '1=1', parameters };
            return { text: terms.join(' AND '), parameters };
          }
          async function validateStrings(table, values) {
            for (const [column,value] of Object.entries(values)) {
              const definition = metadata.get(table)?.get(column);
              if (!definition || !originalColumns.has(`${table}.${column}`) || definition.is_identity || definition.is_computed) throw new Error('Invalid writable column');
              if (typeof value === 'string' && definition.type_name === 'varchar') {
                const collation = collations.get(`${table}.${column}`);
                if (typeof collation !== 'string' || !/^[A-Za-z0-9_]+$/.test(collation)) throw new AccessError('Column encoding metadata requires review before saving.',503);
                const [rows] = await execute(`SELECT CONVERT(nvarchar(max),CONVERT(varchar(max),@value COLLATE ${collation})) AS roundtrip,DATALENGTH(CONVERT(varchar(max),@value COLLATE ${collation})) AS bytes;`, { value });
                if (rows[0].roundtrip !== value || rows[0].bytes > definition.max_length) throw new AccessError(`${column.replace(/_/g,' ')} exceeds the database length or character encoding.`,400);
              }
            }
          }
          const store = {
            stage,
            async select(table, where = {}, insensitive = false) {
              const filter = whereClause(table,where,insensitive);
              return (await execute(`SELECT * FROM ${tableSql(table)} WITH (UPDLOCK,HOLDLOCK) WHERE ${filter.text};`,filter.parameters))[0];
            },
            async insert(table, values) {
              if (capability !== 'admin' || !writable.has(table) || table === 'Libraries') throw new Error('Table does not permit Admin inserts');
              explicitDefaults(table,values);
              await validateStrings(table, values);
              const entries = Object.entries(values);
              const columns = entries.map(([column]) => columnSql(table,column)).join(',');
              const parameters = Object.fromEntries(entries.map(([,value],index) => [`value${index}`,value]));
              const [rows] = await execute(`INSERT INTO ${tableSql(table)} (${columns}) OUTPUT INSERTED.${columnSql(table,primaryKey(table))} AS id VALUES (${entries.map((_,i) => `@value${i}`).join(',')});`,parameters);
              return rows[0].id;
            },
            async update(table, id, values) {
              if ((capability !== 'admin' && table !== 'Persons') || !['Persons','Libraries','Cities','Locations','Service_categories'].includes(table)) throw new Error('Table does not permit Admin updates');
              if (table === 'Persons' && Object.keys(values).some((key) => !['first_name','last_name','username','email','phone','location_id','street','password'].includes(key))) throw new Error('Person role and identity updates are prohibited');
              await validateStrings(table,values);
              const entries = Object.entries(values);
              const parameters = { id, ...Object.fromEntries(entries.map(([,value],i) => [`value${i}`,value])) };
              await execute(`UPDATE ${tableSql(table)} SET ${entries.map(([column],i) => `${columnSql(table,column)}=@value${i}`).join(',')} WHERE ${columnSql(table,primaryKey(table))}=@id;`,parameters);
            },
            async remove(table,id) {
              if (capability !== 'admin' || !['Operators','Volunteers_libraries','Libraryusers_libraries','Cities','Locations','Service_categories'].includes(table)) throw new Error('Deletion is prohibited for this table');
              const [rows]=await execute(`DELETE FROM ${tableSql(table)} OUTPUT DELETED.${columnSql(table,primaryKey(table))} AS id WHERE ${columnSql(table,primaryKey(table))}=@id;`,{id});
              if(rows.length!==1)throw new AccessError('The record changed before it could be removed. Refresh and try again.',409);
            },
            async decideService(serviceId,libraryId,pendingStatusId,targetStatusId) {
              if (capability !== 'operator') throw new Error('Service decisions require Librarian capability');
              const [rows] = await execute(`UPDATE s SET status_id=@targetStatusId OUTPUT INSERTED.service_id AS id
                FROM dbo.Services s JOIN dbo.Volunteers_libraries v ON v.vlid=s.vlid
                WHERE s.service_id=@serviceId AND v.library_id=@libraryId AND s.status_id=@pendingStatusId${activeSql(stage,'v')};`,
              {serviceId,libraryId,pendingStatusId,targetStatusId});
              if (rows.length !== 1) throw new AccessError('The service changed before your decision. Refresh and try again.',409);
            },
            async offerService(personId,membershipId,values) {
              if (capability !== 'volunteer') throw new Error('Service offerings require Volunteer capability');
              const columns=['service_name','description','category_id','time_credit','note','status_id','created_at'];
              if(Object.keys(values).length!==columns.length || Object.keys(values).some((key)=>!columns.includes(key)))throw new Error('Invalid service offering fields');
              explicitDefaults('Services',values);
              await validateStrings('Services',values);
              const [rows]=await execute(`INSERT INTO dbo.Services (service_name,description,category_id,time_credit,note,status_id,created_at,vlid)
                OUTPUT INSERTED.service_id AS id
                SELECT @service_name,@description,@category_id,@time_credit,@note,@status_id,@created_at,m.vlid
                FROM dbo.Volunteers_libraries m JOIN dbo.Volunteers v ON v.volunteer_id=m.volunteer_id
                JOIN dbo.Persons p ON p.person_id=v.person_id JOIN dbo.Libraries l ON l.library_id=m.library_id
                WHERE m.vlid=@membershipId AND v.person_id=@personId AND p.role='Volunteer'${activeSql(stage,'m')};`,{...values,membershipId,personId});
              if(rows.length!==1)throw new AccessError('Your membership changed before this service could be offered. Nothing was saved.',409);
              return rows[0].id;
            },
            async decideRequest(requestId,personId,libraryId,pendingStatusId,approvedStatusId,targetStatusId) {
              if (capability !== 'volunteer') throw new Error('Request decisions require Volunteer capability');
              const [rows]=await execute(`UPDATE r SET status_id=@targetStatusId OUTPUT INSERTED.request_id AS id
                FROM dbo.Service_requests r JOIN dbo.Services s ON s.service_id=r.service_id
                JOIN dbo.Volunteers_libraries m ON m.vlid=s.vlid JOIN dbo.Volunteers v ON v.volunteer_id=m.volunteer_id
                JOIN dbo.Persons owner ON owner.person_id=v.person_id AND owner.role='Volunteer'
                JOIN dbo.Libraries l ON l.library_id=m.library_id JOIN dbo.Library_users u ON u.luid=r.luid
                JOIN dbo.Persons requester ON requester.person_id=u.person_id AND requester.role='Library User'
                WHERE r.request_id=@requestId AND v.person_id=@personId AND m.library_id=@libraryId
                AND r.status_id=@pendingStatusId AND s.status_id=@approvedStatusId
                AND (SELECT COUNT(*) FROM dbo.Libraryusers_libraries um WHERE um.luid=r.luid AND um.library_id=m.library_id${activeSql(stage,'um')})=1${activeSql(stage,'m')};`,
                {requestId,personId,libraryId,pendingStatusId,approvedStatusId,targetStatusId});
              if(rows.length!==1)throw new AccessError('Request eligibility or status changed. Refresh and try again.',409);
            },
            async createServiceRequest(personId,serviceId,membershipId,values) {
              if(capability!=='library-user')throw new Error('Service requests require Library User capability');
              const columns=['request_reason','request_date','pendingStatusId','approvedStatusId'];
              if(Object.keys(values).length!==columns.length || Object.keys(values).some((key)=>!columns.includes(key)))throw new Error('Invalid service request fields');
              // The fixed INSERT supplies note=NULL and status explicitly; no default executes.
              explicitDefaults('Service_requests',{note:null,status_id:values.pendingStatusId,request_reason:values.request_reason,request_date:values.request_date});
              await validateStrings('Service_requests',{request_reason:values.request_reason,request_date:values.request_date});
              const [rows]=await execute(`INSERT INTO dbo.Service_requests (service_id,luid,request_reason,request_date,status_id,note)
                OUTPUT INSERTED.request_id AS id
                SELECT s.service_id,u.luid,@request_reason,@request_date,@pendingStatusId,NULL
                FROM dbo.Services s JOIN dbo.Volunteers_libraries vl ON vl.vlid=s.vlid
                JOIN dbo.Volunteers v ON v.volunteer_id=vl.volunteer_id JOIN dbo.Persons vp ON vp.person_id=v.person_id AND vp.role='Volunteer'
                JOIN dbo.Libraries l ON l.library_id=vl.library_id
                JOIN dbo.Libraryusers_libraries um ON um.library_id=vl.library_id JOIN dbo.Library_users u ON u.luid=um.luid
                JOIN dbo.Persons p ON p.person_id=u.person_id AND p.role='Library User'
                WHERE s.service_id=@serviceId AND s.status_id=@approvedStatusId AND u.person_id=@personId AND um.llid=@membershipId${activeSql(stage,'um')}${activeSql(stage,'vl')}
                AND (SELECT COUNT(*) FROM dbo.Libraryusers_libraries local_registration WHERE local_registration.luid=u.luid AND local_registration.library_id=vl.library_id${activeSql(stage,'local_registration')})=1
                AND NOT EXISTS(SELECT 1 FROM dbo.Service_requests existing WHERE existing.service_id=s.service_id AND existing.luid=u.luid
                  AND existing.status_id IN (@pendingStatusId,@approvedStatusId));`,{...values,personId,serviceId,membershipId});
              if(rows.length!==1)throw new AccessError('Service eligibility, membership or an existing request changed. Refresh and try again. Nothing was saved.',409);
              return rows[0].id;
            },
            async referenced(table,id) {
              for (const fk of observed[2].filter((item) => item.target_table === table && item.target_column === primaryKey(table))) {
                // A single locked existence check avoids SELECT * materialization
                // of large historical/session tables and protects against races.
                const [rows]=await execute(`SELECT TOP (1) 1 AS in_use FROM ${tableSql(fk.source_table)} WITH (UPDLOCK,HOLDLOCK) WHERE ${columnSql(fk.source_table,fk.source_column)}=@id;`,{id});
                if (rows.length) return true;
              }
              return false;
            },
            async userRequestsAtLibrary(luid,libraryId) {
              const [rows] = await execute(`SELECT TOP(1) r.request_id FROM dbo.Service_requests r WITH (UPDLOCK,HOLDLOCK)
                LEFT JOIN dbo.Services s WITH (UPDLOCK,HOLDLOCK) ON s.service_id=r.service_id
                LEFT JOIN dbo.Volunteers_libraries v WITH (UPDLOCK,HOLDLOCK) ON v.vlid=s.vlid
                WHERE r.luid=@luid AND (v.library_id=@libraryId OR v.library_id IS NULL);`,{luid,libraryId});
              if(rows.length)return true;
              if(stagePolicy(stage).participantHistory){
                const [participants]=await execute(`SELECT TOP(1) sp.PARTICIPANT_ID FROM dbo.Session_participants sp WITH (UPDLOCK,HOLDLOCK)
                  JOIN dbo.Service_requests r WITH (UPDLOCK,HOLDLOCK) ON r.request_id=sp.REQUEST_ID
                  LEFT JOIN dbo.Services s WITH (UPDLOCK,HOLDLOCK) ON s.service_id=r.service_id
                  LEFT JOIN dbo.Volunteers_libraries v WITH (UPDLOCK,HOLDLOCK) ON v.vlid=s.vlid
                  WHERE r.luid=@luid AND (v.library_id=@libraryId OR v.library_id IS NULL);`,{luid,libraryId});
                return participants.length>0;
              }
              if(stagePolicy(stage).bridgeHistory){
                // A bridge may name a service inconsistent with its request. Preserve
                // all potentially local history; this never authorizes session access.
                const [bridged]=await execute(`SELECT TOP(1) sm.sr_id FROM dbo.Sessions_meetings sm WITH (UPDLOCK,HOLDLOCK)
                  JOIN dbo.Service_requests r WITH (UPDLOCK,HOLDLOCK) ON r.request_id=sm.request_id
                  LEFT JOIN dbo.Services bs WITH (UPDLOCK,HOLDLOCK) ON bs.service_id=sm.service_id
                  LEFT JOIN dbo.Volunteers_libraries bv WITH (UPDLOCK,HOLDLOCK) ON bv.vlid=bs.vlid
                  WHERE r.luid=@luid AND (bv.library_id=@libraryId OR bv.library_id IS NULL);`,{luid,libraryId});
                return bridged.length>0;
              }
              return false;
            },
          };
          const result = await work(store);
          await transaction.commit(); completed = true;
          return result;
        } catch (error) {
          if (!completed) { try { await transaction.rollback(); } catch { /* Preserve the original operation failure. */ } }
          throw sqlError(error,logger,capability);
        }
      });
    },
  };
}
module.exports = { createSqlWriteStore, assertSchema };
