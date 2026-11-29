import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEvaluation} from '../src/game/evaluation.js';
import {scoreLevel} from '../src/game/evaluationDetails.js';
const value=()=>({score:86,strengths:['잘한 점'],improvements:['보완'],preventionTips:['원칙'],correctVerdict:'scam',summary:'간단 평가',feedbackDetail:'세부 평가',breakdown:{investigation:{score:28,feedback:'조사 평가'},reasoning:{score:25,feedback:'근거 평가'},response:{score:23,feedback:'대응 평가'},clarity:{score:10,feedback:'명확성 평가'}}});
test('세부 평가 계약을 보존하고 합계를 검증한다',()=>{const v=value();assert.deepEqual(validateEvaluation(v).breakdown,v.breakdown);v.breakdown.clarity.score=9;assert.throws(()=>validateEvaluation(v),/합계/);v.breakdown.clarity.score=11;assert.throws(()=>validateEvaluation(v),/항목별/);});
test('기존 응답은 호환하며 정답이나 세부 점수를 만들어내지 않는다',()=>{const r=validateEvaluation({score:80,strengths:[],improvements:[],preventionTips:[]});assert.equal(r.correctVerdict,undefined);assert.equal(r.breakdown,undefined);assert.throws(()=>validateEvaluation({...value(),correctVerdict:'사기'}),/정답/);});
test('수준 경계가 일관된다',()=>{assert.equal(scoreLevel(90),'매우 우수');assert.equal(scoreLevel(80),'우수');assert.equal(scoreLevel(60),'보통');assert.equal(scoreLevel(59),'보완 필요');});
