export const SCORE_ITEMS = [
  { id: "investigation", label: "조사 충실도", max: 35 },
  { id: "reasoning", label: "판단 근거", max: 30 },
  { id: "response", label: "대응 행동", max: 25 },
  { id: "clarity", label: "설명 명확성", max: 10 },
];
export function evaluationDetails(value) {
  const out = {};
  if (value.correctVerdict !== undefined) {
    if (!["normal", "scam"].includes(value.correctVerdict)) throw new Error("실제 정답 형식이 올바르지 않습니다.");
    out.correctVerdict = value.correctVerdict;
  }
  for (const key of ["summary", "feedbackDetail"]) {
    if (value[key] !== undefined && typeof value[key] !== "string") throw new Error("맞춤 피드백 형식이 올바르지 않습니다.");
    if (value[key] !== undefined) out[key] = value[key];
  }
  if (value.breakdown !== undefined) {
    out.breakdown = {};
    for (const item of SCORE_ITEMS) {
      const row = value.breakdown?.[item.id];
      if (!row || !Number.isFinite(row.score) || row.score < 0 || row.score > item.max || typeof row.feedback !== "string") throw new Error("항목별 점수 형식이 올바르지 않습니다.");
      out.breakdown[item.id] = { score: row.score, feedback: row.feedback };
    }
    const sum = SCORE_ITEMS.reduce((n, item) => n + out.breakdown[item.id].score, 0);
    if (Math.abs(sum - value.score) > 0.001) throw new Error("항목별 점수 합계가 종합점수와 다릅니다.");
  }
  return out;
}
export function scoreLevel(score) { return score >= 90 ? "매우 우수" : score >= 80 ? "우수" : score >= 60 ? "보통" : "보완 필요"; }
