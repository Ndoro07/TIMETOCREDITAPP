-- REVIEW ONLY. Not installed or executed by app/setup/tests. No grants or reference initialization.
-- Caller owns SERIALIZABLE transaction + common exclusive app lock and validates full schema.
CREATE PROCEDURE dbo.Create_group_online_session
 @person_id int, @operation_key uniqueidentifier, @payload nvarchar(max)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF DB_NAME()<>N'TIMETOCREDITDB' OR @@TRANCOUNT<>1
  THROW 51000,'Reviewed caller transaction required.',1;
 IF ISNULL(APPLOCK_MODE(N'public',N'TIMETOCREDITAPP:admin-writes',N'Transaction'),N'NoLock')<>N'Exclusive'
  THROW 51000,'Exclusive scheduling lock required.',1;
 IF @person_id IS NULL OR @operation_key IS NULL OR ISJSON(@payload)<>1 OR DATALENGTH(@payload)>32768
  THROW 51000,'Invalid scheduling input.',1;
 IF EXISTS(SELECT [key] FROM OPENJSON(@payload) GROUP BY [key] HAVING COUNT(*)>1)
  OR EXISTS(SELECT 1 FROM OPENJSON(@payload) WHERE [key] NOT IN ('library_id','service_id','request_ids','session_title','session_date','start_slot_id','end_slot_id','platform','join_link','note'))
  THROW 51000,'Unexpected scheduling fields.',1;
 DECLARE @library int=TRY_CONVERT(int,JSON_VALUE(@payload,'$.library_id')),
  @service int=TRY_CONVERT(int,JSON_VALUE(@payload,'$.service_id')),
  @start_slot int=TRY_CONVERT(int,JSON_VALUE(@payload,'$.start_slot_id')),
  @end_slot int=TRY_CONVERT(int,JSON_VALUE(@payload,'$.end_slot_id')),
  @title nvarchar(4000)=LTRIM(RTRIM(JSON_VALUE(@payload,'$.session_title'))),
  @date_text nvarchar(4000)=JSON_VALUE(@payload,'$.session_date'),
  @platform nvarchar(4000)=LTRIM(RTRIM(JSON_VALUE(@payload,'$.platform'))),
  @link nvarchar(4000)=JSON_VALUE(@payload,'$.join_link'),
  @note nvarchar(4000)=NULLIF(LTRIM(RTRIM(JSON_VALUE(@payload,'$.note'))),N'');
 IF @library IS NULL OR @library<1 OR @service IS NULL OR @service<1 OR @start_slot IS NULL OR @end_slot IS NULL
  OR @title IS NULL OR LEN(@title)=0 OR LEN(@title)>150 OR @platform IS NULL OR LEN(@platform)=0 OR LEN(@platform)>200
  OR @link IS NULL OR LEN(@link)>1050 OR LEN(ISNULL(@note,N''))>300
  OR LEN(@date_text)<>10 OR TRY_CONVERT(date,@date_text,23) IS NULL
  OR CONVERT(char(10),TRY_CONVERT(date,@date_text,23),23)<>@date_text
  THROW 51000,'Invalid session fields.',1;
 -- Adapter applies the existing URL parser too. This boundary rejects local/credential URLs independently.
 DECLARE @host nvarchar(1100)=SUBSTRING(@link,9,1100),@cut int;
 SELECT @cut=MIN(n) FROM (VALUES(NULLIF(CHARINDEX('/',@host),0)),(NULLIF(CHARINDEX('?',@host),0)),(NULLIF(CHARINDEX('#',@host),0))) p(n);
 IF @cut IS NOT NULL SET @host=LEFT(@host,@cut-1);
 IF RIGHT(@host,4)=':443' SET @host=LEFT(@host,LEN(@host)-4);
 IF LEFT(@link,8) COLLATE Latin1_General_100_BIN2<>N'https://' OR @host NOT LIKE '%.%' OR @host LIKE '%.local' OR @host LIKE '%.localhost' OR @host LIKE '%.internal'
  OR RIGHT(@host,1)='.' OR @host LIKE '%..%' OR @host COLLATE Latin1_General_100_BIN2 LIKE '%[^a-zA-Z0-9.-]%'
  OR @host NOT LIKE '%[^0-9.]%' OR CHARINDEX(N'@',@link)>0 OR CHARINDEX(N'\',@link)>0 OR @link COLLATE Latin1_General_100_BIN2 LIKE '%[^!-~]%'
  THROW 51000,'Public HTTPS meeting URL required.',1;
 IF CHARINDEX(N'\u0000',STRING_ESCAPE(CONCAT(@title,@platform,@note),'json'))>0 THROW 51000,'NUL characters are not permitted.',1;
 DECLARE @i int=1;
 WHILE @i<32 BEGIN
  IF CHARINDEX(NCHAR(@i),CONCAT(@title,@platform,@link,@note) COLLATE Latin1_General_100_BIN2)>0
   THROW 51000,'Control characters are not permitted.',1;
  SET @i=@i+1;
 END;
 -- Explicit roundtrip/byte limits prevent silent varchar loss or truncation.
 IF EXISTS(SELECT 1 FROM (VALUES(@title,150),(@platform,200),(@link,1050),(ISNULL(@note,N''),300)) v(txt,lim)
  WHERE CONVERT(nvarchar(max),CONVERT(varchar(max),txt COLLATE SQL_Latin1_General_CP1_CI_AS)) COLLATE Latin1_General_100_BIN2<>txt COLLATE Latin1_General_100_BIN2
   OR DATALENGTH(CONVERT(varchar(max),txt COLLATE SQL_Latin1_General_CP1_CI_AS))>lim)
  THROW 51000,'Unsupported session encoding or length.',1;
 DECLARE @request_json nvarchar(max)=JSON_QUERY(@payload,'$.request_ids');
 IF @request_json IS NULL OR LEFT(LTRIM(@request_json),1)<>'[' OR (SELECT COUNT(*) FROM OPENJSON(@request_json)) NOT BETWEEN 1 AND 100
  OR EXISTS(SELECT 1 FROM OPENJSON(@request_json) WHERE type NOT IN (1,2) OR TRY_CONVERT(int,value) IS NULL OR TRY_CONVERT(int,value)<1)
  OR EXISTS(SELECT TRY_CONVERT(int,value) FROM OPENJSON(@request_json) GROUP BY TRY_CONVERT(int,value) HAVING COUNT(*)>1)
  THROW 51000,'Select distinct approved requests.',1;
 CREATE TABLE #selected(request_id int NOT NULL PRIMARY KEY);
 INSERT #selected SELECT CONVERT(int,value) FROM OPENJSON(@request_json);
 DECLARE @start_text varchar(30),@end_text varchar(30);
 SELECT @start_text=timeslot FROM dbo.Timeslots WITH (UPDLOCK,HOLDLOCK) WHERE slot_id=@start_slot;
 SELECT @end_text=timeslot FROM dbo.Timeslots WITH (UPDLOCK,HOLDLOCK) WHERE slot_id=@end_slot;
 DECLARE @start time(0)=TRY_CONVERT(time(0),@start_text),@end time(0)=TRY_CONVERT(time(0),@end_text);
 IF @start IS NULL OR @end IS NULL OR @end<=@start OR @start<'10:00' OR @end>'18:00' OR DATEPART(second,@start)<>0 OR DATEPART(second,@end)<>0
  OR DATALENGTH(@start_text)>15 OR DATALENGTH(@end_text)>15 OR CHARINDEX(':',@start_text)=0 OR CHARINDEX(':',@end_text)=0
  OR @start_text COLLATE Latin1_General_100_BIN2 LIKE '%[^0-9: AMPamp]%' OR @end_text COLLATE Latin1_General_100_BIN2 LIKE '%[^0-9: AMPamp]%'
  THROW 51000,'Existing valid Timeslots required.',1;
 DECLARE @starts datetimeoffset(0)=TODATETIMEOFFSET(DATEADD(minute,DATEDIFF(minute,CONVERT(time(0),'00:00'),@start),CONVERT(datetime2(0),CONVERT(date,@date_text))),'+02:00');
 DECLARE @ends datetimeoffset(0)=TODATETIMEOFFSET(DATEADD(minute,DATEDIFF(minute,CONVERT(time(0),'00:00'),@end),CONVERT(datetime2(0),CONVERT(date,@date_text))),'+02:00');
 -- ELIGIBILITY_CTE is generated below from the same reviewed source as session reads.
 SELECT c.* INTO #eligible FROM (SELECT r.request_id,r.service_id,r.luid,s.vlid,vl.library_id,l.library_name,s.service_name,
  vp.person_id AS volunteer_person_id,CONCAT(vp.first_name,' ',vp.last_name) AS volunteer,
  up.person_id AS user_person_id,um.llid,r.request_reason,
  CONCAT(up.first_name,' ',up.last_name) AS requester
  FROM dbo.Service_requests r JOIN dbo.Services s ON s.service_id=r.service_id
  JOIN dbo.Statuses rs ON rs.status_id=r.status_id JOIN dbo.Statuses ss ON ss.status_id=s.status_id
  JOIN dbo.Volunteers_libraries vl ON vl.vlid=s.vlid JOIN dbo.Libraries l ON l.library_id=vl.library_id
  JOIN dbo.Volunteers v ON v.volunteer_id=vl.volunteer_id JOIN dbo.Persons vp ON vp.person_id=v.person_id AND vp.role='Volunteer'
  JOIN dbo.Library_users u ON u.luid=r.luid JOIN dbo.Persons up ON up.person_id=u.person_id AND up.role='Library User'
  JOIN dbo.Libraryusers_libraries um ON um.luid=r.luid AND um.library_id=vl.library_id
  WHERE rs.status_id=4 AND LOWER(LTRIM(RTRIM(rs.status_name))) IN ('approved','approved, awaiting scheduled session') AND (SELECT COUNT(*) FROM dbo.Statuses unique_status WHERE LOWER(LTRIM(RTRIM(unique_status.status_name))) IN ('approved','approved, awaiting scheduled session'))=1 AND ss.status_id=4 AND LOWER(LTRIM(RTRIM(ss.status_name))) IN ('approved','approved, awaiting scheduled session') AND (SELECT COUNT(*) FROM dbo.Statuses unique_status WHERE LOWER(LTRIM(RTRIM(unique_status.status_name))) IN ('approved','approved, awaiting scheduled session'))=1
    AND (SELECT COUNT(*) FROM (SELECT person_id FROM dbo.Itadmins UNION ALL SELECT person_id FROM dbo.Operators UNION ALL SELECT person_id FROM dbo.Volunteers UNION ALL SELECT person_id FROM dbo.Library_users) roles WHERE roles.person_id=vp.person_id)=1 AND (SELECT COUNT(*) FROM (SELECT person_id FROM dbo.Itadmins UNION ALL SELECT person_id FROM dbo.Operators UNION ALL SELECT person_id FROM dbo.Volunteers UNION ALL SELECT person_id FROM dbo.Library_users) roles WHERE roles.person_id=up.person_id)=1
    AND (SELECT COUNT(*) FROM dbo.Libraryusers_libraries unique_um WHERE unique_um.luid=r.luid AND unique_um.library_id=vl.library_id /*active:unique_um*/)=1
    AND (SELECT COUNT(*) FROM dbo.Volunteers_libraries unique_vl WHERE unique_vl.volunteer_id=v.volunteer_id AND unique_vl.library_id=vl.library_id /*active:unique_vl*/)=1
    /*active:vl*/ /*active:um*/) c WHERE c.volunteer_person_id=@person_id AND c.library_id=@library AND c.service_id=@service;
 IF (SELECT COUNT(*) FROM #eligible e JOIN #selected s ON s.request_id=e.request_id)<>(SELECT COUNT(*) FROM #selected)
  THROW 51001,'Request ownership, approval or membership changed.',1;
 DECLARE @vlid int=(SELECT MIN(vlid) FROM #eligible),@canonical nvarchar(max),@ids nvarchar(max),@hash binary(32),@session_id int;
 SELECT @ids=(SELECT request_id FROM #selected ORDER BY request_id FOR JSON PATH);
 SELECT @canonical=(SELECT 2 AS version,@person_id AS person_id,@library AS library_id,@service AS service_id,@start_slot AS start_slot_id,@end_slot AS end_slot_id,
  @title AS session_title,@date_text AS session_date,@start_text AS start_time,@end_text AS end_time,@platform AS platform,@link AS join_link,@note AS note,JSON_QUERY(@ids) AS request_ids FOR JSON PATH,WITHOUT_ARRAY_WRAPPER,INCLUDE_NULL_VALUES);
 SET @hash=HASHBYTES('SHA2_256',CONVERT(varbinary(max),@canonical));
 DECLARE @existing_owner int,@existing_hash binary(32);
 SELECT @session_id=session_id,@existing_owner=created_by_person_id,@existing_hash=payload_hash FROM dbo.Session_schedules WITH (UPDLOCK,HOLDLOCK) WHERE operation_key=@operation_key;
 IF @session_id IS NOT NULL
 BEGIN
  IF @existing_owner<>@person_id OR @existing_hash<>@hash THROW 51001,'Operation key conflicts with another payload.',1;
  IF (SELECT COUNT(*) FROM dbo.Sessions_meetings WHERE session_id=@session_id)<>(SELECT COUNT(*) FROM #selected)
   OR (SELECT COUNT(*) FROM dbo.Session_request_bindings WHERE session_id=@session_id)<>(SELECT COUNT(*) FROM #selected)
   OR EXISTS(SELECT 1 FROM #selected x WHERE NOT EXISTS(SELECT 1 FROM dbo.Session_request_bindings b JOIN dbo.Sessions_meetings sm ON sm.sr_id=b.sr_id
    JOIN #eligible e ON e.request_id=b.request_id AND e.llid=b.llid AND e.luid=b.luid
    WHERE b.session_id=@session_id AND b.request_id=x.request_id AND b.service_id=@service AND b.library_id=@library
     AND sm.session_id=@session_id AND sm.request_id=b.request_id AND sm.service_id=@service))
   THROW 51001,'Existing session bindings require review.',1;
  SELECT CAST(0 AS bit) AS created,CAST(1 AS bit) AS replayed,(SELECT COUNT(*) FROM #selected) AS linked_requests,os.* FROM dbo.Online_sessions os WHERE os.session_id=@session_id;
  RETURN;
 END;
 IF @starts<=TODATETIMEOFFSET(SYSUTCDATETIME(),'+00:00') THROW 51001,'Session must start in the future.',1;
 IF EXISTS(SELECT 1 FROM dbo.Sessions_meetings sm JOIN #selected s ON s.request_id=sm.request_id)
  OR EXISTS(SELECT 1 FROM dbo.Session_request_bindings b JOIN #selected s ON s.request_id=b.request_id)
  THROW 51001,'A selected request is already assigned.',1;
 -- Legacy history reserves known actors too; ambiguous legacy times fail closed.
 SELECT os.* INTO #history FROM dbo.Online_sessions os WHERE EXISTS(SELECT 1 FROM dbo.Sessions_meetings sm
  LEFT JOIN dbo.Service_requests r ON r.request_id=sm.request_id LEFT JOIN dbo.Services bs ON bs.service_id=sm.service_id LEFT JOIN dbo.Services rs ON rs.service_id=r.service_id
  LEFT JOIN dbo.Volunteers_libraries bv ON bv.vlid=bs.vlid LEFT JOIN dbo.Volunteers_libraries rv ON rv.vlid=rs.vlid
  LEFT JOIN dbo.Volunteers bo ON bo.volunteer_id=bv.volunteer_id LEFT JOIN dbo.Volunteers ro ON ro.volunteer_id=rv.volunteer_id
  WHERE sm.session_id=os.session_id AND (bo.person_id=@person_id OR ro.person_id=@person_id OR r.luid IN(SELECT luid FROM #eligible e JOIN #selected s ON s.request_id=e.request_id)));
 IF EXISTS(SELECT 1 FROM #history WHERE LEN(session_date)<>10 OR TRY_CONVERT(date,session_date,23) IS NULL OR CONVERT(char(10),TRY_CONVERT(date,session_date,23),23)<>session_date
  OR DATALENGTH(start_time)>15 OR DATALENGTH(end_time)>15 OR CHARINDEX(':',start_time)=0 OR CHARINDEX(':',end_time)=0
  OR start_time COLLATE Latin1_General_100_BIN2 LIKE '%[^0-9: AMPamp]%' OR end_time COLLATE Latin1_General_100_BIN2 LIKE '%[^0-9: AMPamp]%'
  OR DATEPART(second,TRY_CONVERT(time(0),start_time))<>0 OR DATEPART(second,TRY_CONVERT(time(0),end_time))<>0
  OR TRY_CONVERT(time(0),start_time) IS NULL OR TRY_CONVERT(time(0),end_time) IS NULL OR TRY_CONVERT(time(0),end_time)<=TRY_CONVERT(time(0),start_time)
  OR session_date IS NULL OR start_time IS NULL OR end_time IS NULL)
  THROW 51001,'Historical schedule requires review.',1;
 IF EXISTS(SELECT 1 FROM #history WHERE CONVERT(date,session_date,23)=CONVERT(date,@date_text) AND CONVERT(time(0),start_time)<@end AND CONVERT(time(0),end_time)>@start)
  OR EXISTS(SELECT 1 FROM dbo.Session_schedules ss WHERE ss.starts_at<@ends AND ss.ends_at>@starts AND (ss.created_by_person_id=@person_id OR EXISTS(SELECT 1 FROM dbo.Session_request_bindings b WHERE b.session_id=ss.session_id AND b.released_at_utc IS NULL AND b.luid IN(SELECT luid FROM #eligible e JOIN #selected s ON s.request_id=e.request_id))))
  THROW 51001,'Scheduling overlap.',1;
 IF (SELECT COUNT(*) FROM dbo.Statuses WHERE LOWER(LTRIM(RTRIM(status_name)))='scheduled')<>1
  OR NOT EXISTS(SELECT 1 FROM dbo.Statuses WHERE status_id=1 AND LOWER(LTRIM(RTRIM(status_name)))='scheduled')
  THROW 51001,'Scheduled must retain status ID 1.',1;
 DECLARE @identity TABLE(session_id int NOT NULL);
 INSERT dbo.Online_sessions(session_title,session_date,start_time,end_time,platform,join_link,note,status_id)
 OUTPUT INSERTED.session_id INTO @identity
 VALUES(CONVERT(varchar(150),@title COLLATE SQL_Latin1_General_CP1_CI_AS),CONVERT(varchar(20),@date_text),@start_text,@end_text,CONVERT(varchar(200),@platform COLLATE SQL_Latin1_General_CP1_CI_AS),CONVERT(varchar(1050),@link COLLATE SQL_Latin1_General_CP1_CI_AS),CONVERT(varchar(300),@note COLLATE SQL_Latin1_General_CP1_CI_AS),1);
 IF (SELECT COUNT(*) FROM @identity)<>1 THROW 51000,'Missing generated session identity.',1;
 SELECT @session_id=session_id FROM @identity;
 INSERT dbo.Session_schedules(session_id,service_id,vlid,library_id,created_by_person_id,operation_key,payload_hash,starts_at,ends_at,lifecycle,created_at_utc)
 VALUES(@session_id,@service,@vlid,@library,@person_id,@operation_key,@hash,@starts,@ends,'Scheduled',SYSUTCDATETIME());
 DECLARE @links TABLE(sr_id int NOT NULL,request_id int NOT NULL);
 INSERT dbo.Sessions_meetings(request_id,service_id,session_id,status_id,note)
 OUTPUT INSERTED.sr_id,INSERTED.request_id INTO @links
 SELECT request_id,@service,@session_id,NULL,NULL FROM #selected;
 INSERT dbo.Session_request_bindings(sr_id,session_id,request_id,service_id,luid,llid,library_id,released_at_utc,released_by_person_id,release_reason)
 SELECT sm.sr_id,@session_id,e.request_id,@service,e.luid,e.llid,@library,NULL,NULL,NULL FROM @links sm JOIN #eligible e ON e.request_id=sm.request_id;
 DECLARE @bound_count int=@@ROWCOUNT;
 IF (SELECT COUNT(*) FROM @links)<>(SELECT COUNT(*) FROM #selected) OR @bound_count<>(SELECT COUNT(*) FROM #selected)
  THROW 51000,'Incomplete request linking.',1;
 SELECT CAST(1 AS bit) AS created,CAST(0 AS bit) AS replayed,(SELECT COUNT(*) FROM #selected) AS linked_requests,os.* FROM dbo.Online_sessions os WHERE os.session_id=@session_id;
END;
