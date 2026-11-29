import test from 'node:test';
import assert from 'node:assert/strict';
import {createRunData} from '../src/game/state.js';
import {readMessage,logAction,investigationSummary} from '../src/game/actionLog.js';
import {createSubmission} from '../src/game/evaluation.js';
import {askCallQuestion} from '../src/game/smartphoneState.js';
test('열람만 읽음 처리하며 최초 여부와 반복 열람을 함께 보존한다',()=>{const r=createRunData(1);assert.equal(investigationSummary(r).messages.checked,false);readMessage(r,{id:'m',title:'제목',body:'본문'});readMessage(r,{id:'m',title:'제목',body:'본문'});assert.deepEqual(r.readMessages,['m']);assert.equal(r.actionLog.length,2);assert.equal(r.actionLog[1].sequence,2);assert.equal(investigationSummary(createRunData(1)).messages.checked,false);});
test('질문과 컴퓨터 실제 페이지 확인을 요약하고 제출 스냅샷을 분리한다',()=>{const r=createRunData(1);const s={contact:{number:'123'},callQuestions:[{id:'q',title:'질문',answer:'답변'}]};askCallQuestion(r,s,['q']);askCallQuestion(r,s,['q']);logAction(r,'computer_page',{pageId:'company',title:'회사',body:'내용'});r.submission={verdict:'scam',reason:'근거',actions:{}};const p=createSubmission(r);assert.equal(p.investigation.behavior.summary.calls.checked,true);assert.equal(p.investigation.behavior.summary.computer.checked,true);assert.equal(p.investigation.behavior.events.length,2);readMessage(r,{id:'later'});assert.equal(p.investigation.behavior.events.length,2);assert.equal(p.investigation.behavior.summary.messages.checked,false);});
