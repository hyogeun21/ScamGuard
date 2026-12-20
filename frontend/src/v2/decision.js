// Only the v2 entry point installs service actions in the shared decision validator.
import { responses } from "../game/decision.js";

const serviceResponses = {
  CONTINUE_CURRENT_SERVICE: "현재 서비스 계속 이용",
  VERIFY_OFFICIAL: "공식 경로로 추가 확인",
  STOP_AND_REPORT: "진행 중단 및 신고",
  STOP_USE: "현재 서비스 이용 중단",
  REFUSE_UNVERIFIED_PAYMENT: "검증되지 않은 납부 요구 거절",
};
Object.assign(responses, { INV: serviceResponses, TRAVEL: serviceResponses });

export { checkDecision, confirmDecision, judgments, REASON_LIMIT, responses, submitDecision } from "../game/decision.js";
