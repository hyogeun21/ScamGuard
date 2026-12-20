import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOM_VIEW, roomHUDData } from '../src/game/roomHUD.js';
import { createRunData, createServerRunData } from '../src/game/state.js';

test('room viewport preserves existing aspect ratio and does not cover sidebar', () => {
  assert.ok(Math.abs(ROOM_VIEW.width / 1792 - ROOM_VIEW.height / 900) < 0.001);
  assert.ok(ROOM_VIEW.x + ROOM_VIEW.width < 1300);
  assert.ok(ROOM_VIEW.y + ROOM_VIEW.height < 848);
});
test('fresh server session uses actual posting and unread messages without false progress', () => {
  const run = createServerRunData(1, {sessionId:'test',scenarioId:'JOB',currentStepId:'S1',jobPosting:{companyName:'가온물류서비스',position:'물류 운영 사무원'},messages:[{id:'M1'},{id:'M2'}]});
  let data = roomHUDData(run,'채용 사기');
  assert.match(data.info,/가온물류서비스/);
  assert.equal(data.unread,2); assert.equal(data.count,0);
  run.investigatedObjects.push('smartphone');
  run.memo='미저장';
  assert.equal(roomHUDData(run,'채용 사기').count,0);
  run.viewedMessageIds=['M1']; run.notebook.everSaved=true;
  data=roomHUDData(run,'채용 사기');
  assert.equal(data.unread,1); assert.equal(data.count,2);
});
test('SIDE uses server posting; demo does not fabricate a server case or unread count', () => {
  const run=createServerRunData(2,{sessionId:'test',scenarioId:'SIDE',currentStepId:'S1',sideJobPosting:{companyName:'온리데이터',position:'검수원'},messages:[]});
  assert.match(roomHUDData(run,'재택부업 사기').info,/온리데이터/);
  const demo=roomHUDData(createRunData(3),'투자 리딩방 사기');
  assert.equal(demo.unread,null); assert.equal(demo.count,0); assert.equal(demo.server,false);
});
