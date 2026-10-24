const {stages}=require('../backend/database/stages');
function stageReport(stage='baseline-v1'){
 const report=structuredClone(stages.find((s)=>s.stage===stage));
 report.context={database_name:'TIMETOCREDITDB',can_view_definition:1};
 report.columns=report.columns.map((c)=>({...c,collation_name:['varchar','nvarchar'].includes(c.type_name)?'SQL_Latin1_General_CP1_CI_AS':null}));
 return report;
}
function stageRecordsets(stage){const r=stageReport(stage);return[r.columns,r.indexes,r.foreignKeys,r.checks,r.triggers,[r.context]];}
module.exports={stageReport,stageRecordsets};
