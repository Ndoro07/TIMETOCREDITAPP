const {test}=require('node:test');
const assert=require('node:assert/strict');
const {timeChoices,schedulePlan}=require('../backend/sessions/validation');

test('session time dropdown uses every existing five-minute slot from 10:00 through 18:00',()=>{
  const rows=[
    {slot_id:1,timeslot:'10:00'},
    {slot_id:2,timeslot:'10:03'},
    {slot_id:3,timeslot:'10:05'},
    {slot_id:4,timeslot:'10:10'},
    {slot_id:5,timeslot:'17:55'},
    {slot_id:6,timeslot:'18:00'},
    {slot_id:7,timeslot:'18:05'},
    {slot_id:8,timeslot:'09:55'},
    {slot_id:9,timeslot:'10:05:00'}, // Duplicate clock time stays a single choice.
  ];
  assert.deepEqual(timeChoices(rows).map(row=>row.timeslot),['10:00','10:05','10:10','17:55','18:00']);
});

test('a Volunteer can schedule at a five-minute boundary without limiting session duration to five minutes',()=>{
  const rows=[
    {slot_id:3,timeslot:'10:05'},
    {slot_id:4,timeslot:'10:10'},
    {slot_id:5,timeslot:'11:35'},
  ];
  const data={
    library_id:1,service_id:1,request_ids:[21],
    session_title:'Short group lesson',session_date:'2030-01-03',
    start_slot_id:3,end_slot_id:4,
    platform:'Teams',join_link:'https://meet.example.org/room',note:null,
  };
  assert.deepEqual([schedulePlan(data,rows,new Date('2030-01-02T08:00:00Z')).start_time,
    schedulePlan(data,rows,new Date('2030-01-02T08:00:00Z')).end_time],['10:05','10:10']);
  assert.equal(schedulePlan({...data,end_slot_id:5},rows,new Date('2030-01-02T08:00:00Z')).end_time,'11:35');
});
