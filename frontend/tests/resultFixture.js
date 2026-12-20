export const sessionId = "11111111-2222-4333-8444-555555555555";
export const receipt = { sessionId, evaluationId: "b052ce33-85bd-4516-8d6e-0077b6f97905", decisionCorrect: true,
  correctJudgment: "NORMAL", score: 83, judgmentScore: 30, investigationScore: 28, responseScore: 25, status: "COMPLETED" };
export const exampleFeedback = { feedbackId:"feedback-test", summary:"공식 창구와 공개 자료를 대조한 과정을 돌아보세요.",
  strengths:["공개 자료를 확인했습니다."], improvements:["추가 질문의 답변을 비교해 보세요."],
  recommendation:"연락 경로를 확인하세요.", preventionTips:["공식 창구를 확인하세요."], feedbackSource:"FALLBACK" };
export function exampleResult(scenarioId, draft, feedback = null) {
  const correct = scenarioId === "JOB";
  return {sessionId, scenarioId, status:"COMPLETED", completedAt:"2026-11-29T11:15:00+09:00", difficulty:"MEDIUM",
    decision:{...draft, correctJudgment:correct ? "NORMAL" : "SCAM", decisionCorrect:correct},
    evaluation:{evaluationId:receipt.evaluationId,score:correct ? 83 : 53, judgmentScore:correct ? 30 : 0, investigationScore:28,
      responseScore:25,completedChecks:[{eventName:"MESSAGE_VIEWED",targetId:"M1",score:10}],
      missedChecks:[{eventName:"QUESTION_SELECTED",targetId:"Q1",score:12}],riskActions:[],outcome:""}, feedback};
}
