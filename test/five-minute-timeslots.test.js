const {test}=require('node:test');
const assert=require('node:assert/strict');
const {timeChoices,schedulePlan,joinWindow}=require('../backend/sessions/validation');

test('session dropdown accepts existing 08:00–22:00 five-minute slots and rejects out-of-hours or malformed choices',()=>{
  const rows=[
    {slot_id:1,timeslot:'08:00'},
    {slot_id:2,timeslot:'08:03'}, // Not a five-minute boundary.
    {slot_id:3,timeslot:'08:05'},
    {slot_id:4,timeslot:'10:00'},
    {slot_id:5,timeslot:'17:55'},
    {slot_id:6,timeslot:'21:55'},
    {slot_id:7,timeslot:'22:00'},
    {slot_id:8,timeslot:'22:05'},
    {slot_id:9,timeslot:'07:55'},
    {slot_id:10,timeslot:'08:05:00'}, // Duplicate clock time stays a single choice.
  ];
  assert.deepEqual(timeChoices(rows).map(row=>row.timeslot),['08:00','08:05','10:00','17:55','21:55','22:00']);
});

test('complete 08:00 to 22:00 SQL Server dropdown contains 169 five-minute options',()=>{
  const rows=Array.from({length:169},(_,n)=>{
    const minute=8*60+n*5;
    return {slot_id:n+1,timeslot:String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0')};
  });
  const actual=timeChoices(rows);
  assert.equal(actual.length,169);
  assert.equal(actual[0].timeslot,'08:00');
  assert.equal(actual.at(-1).timeslot,'22:00');
});

test('a Volunteer can schedule both morning and evening sessions without limiting duration to five minutes',()=>{
  const rows=[
    {slot_id:1,timeslot:'08:00'},
    {slot_id:2,timeslot:'08:05'},
    {slot_id:3,timeslot:'10:05'},
    {slot_id:4,timeslot:'11:35'},
    {slot_id:5,timeslot:'21:55'},
    {slot_id:6,timeslot:'22:00'},
  ];
  const data={
    library_id:1,service_id:1,request_ids:[21],
    session_title:'Group lesson',session_date:'2030-01-03',
    start_slot_id:1,end_slot_id:4,
    platform:'Teams',join_link:'https://meet.example.org/room',note:null,
  };
  const clock=new Date('2030-01-02T08:00:00Z');
  const morning=schedulePlan(data,rows,clock);
  assert.deepEqual([morning.start_time,morning.end_time],['08:00','11:35']);
  const evening=schedulePlan({...data,start_slot_id:5,end_slot_id:6},rows,clock);
  assert.deepEqual([evening.start_time,evening.end_time],['21:55','22:00']);
  assert.equal(schedulePlan({...data,start_slot_id:3,end_slot_id:4},rows,clock).start_time,'10:05');
  assert.throws(()=>schedulePlan({...data,start_slot_id:6,end_slot_id:5},rows,clock),{status:400});
});

test('Library User join windows support 08:00–22:00 in South African time and close at the end',()=>{
  const date='2030-01-03';
  const am={session_date:date,start_time:'08:00',end_time:'09:00'};
  const pm={session_date:date,start_time:'21:00',end_time:'22:00'};
  assert.equal(joinWindow(am,new Date('2030-01-03T05:59:00Z')),false);
  assert.equal(joinWindow(am,new Date('2030-01-03T06:00:00Z')),true);
  assert.equal(joinWindow(am,new Date('2030-01-03T07:00:00Z')),false);
  assert.equal(joinWindow(pm,new Date('2030-01-03T19:30:00Z')),true);
  assert.equal(joinWindow(pm,new Date('2030-01-03T20:00:00Z')),false);
  assert.equal(joinWindow({...am,start_time:'07:55'},new Date('2030-01-03T06:30:00Z')),false);
  assert.equal(joinWindow({...pm,end_time:'22:05'},new Date('2030-01-03T19:30:00Z')),false);
});
