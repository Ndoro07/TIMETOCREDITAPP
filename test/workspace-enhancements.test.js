const {test}=require('node:test');
const assert=require('node:assert/strict');
const {csvCell,buildCsv}=require('../frontend/workspace-enhancements');

test('CSV export escapes quotes, newlines and Unicode without dropping visible text',()=>{
  const csv=buildCsv(['Service','Volunteer','Notes'],[
    ['Academic Support','Ayanda Ndlovu','Help with essays, references and "citations"'],
    ['Programming','Tutor', 'Two lines\nwith details'],
  ]);
  assert(csv.startsWith('"Service","Volunteer","Notes"\r\n'));
  assert(csv.includes('"Help with essays, references and ""citations"""'));
  assert(csv.includes('"Two lines\nwith details"'));
  assert(csv.endsWith('\r\n'));
});

test('CSV export prevents formula injection even after whitespace and control characters',()=>{
  for(const candidate of ['=2+3','+SUM(A1:A2)','-3+2','@SUM(A1:A2)','  =1+1','\t=1+1','\r@IMPORTXML(1)']) {
    assert.equal(csvCell(candidate),'"\''+candidate.replace(/"/g,'""')+'"');
  }
  assert.equal(csvCell('ordinary service'),'"ordinary service"');
  assert.equal(csvCell(10),'"10"');
  assert.equal(csvCell(null),'""');
  assert.equal(csvCell(undefined),'""');
});

test('CSV exporter quotes all columns and cannot add unrequested object properties',()=>{
  const records=[{service_name:'Mathematics',credit_amount:2,internal_note:'PRIVATE',password:'SECRET'}];
  const columns=['service_name','credit_amount'];
  const data=buildCsv(columns.map(x=>x.replace(/_/g,' ')),records.map(record=>columns.map(key=>record[key])));
  assert.equal(data,'"service name","credit amount"\r\n"Mathematics","2"\r\n');
  assert(!data.includes('PRIVATE'));
  assert(!data.includes('SECRET'));
});
