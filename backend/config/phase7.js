// Workflow gates stay closed. Milestone 2 adds separately guarded read-only bridge views
// and plan validation, never session writes, certified outcomes, attendance or settlement.
// Environment variables cannot activate unfinished features.
// A later reviewed implementation must replace this gate and supply explicit activation controls.
module.exports=Object.freeze({sessions:false,attendance:false,sessionReporting:false,packageCertification:false,accountEnrollment:false,creditPosting:false});
