행동 로그 및 최종 제출 확인창 패치

package.json이 있는 프로젝트 폴더에 src, public, tests를 덮어쓰세요.
기준은 최근 업로드한 프론트엔드입니다. 게임방법 패치의 파일은 건드리지 않습니다.

동작
- 메시지 본문을 열면 읽음 ✓, 아직 열지 않았으면 ● 표시. 툴팁으로 의미 표시.
- 메시지 재열람도 순서와 시간을 기록. 읽은 메시지 목록은 중복 제거.
- 메시지 추가질문과 전화 질문은 질문·답변·ID를 기록.
- 컴퓨터의 실제 세부 페이지 이동을 기록. 초기 목록만 여는 것은 확인 아님.
- 메뉴 재렌더링이나 창을 다시 여는 동작만으로 컴퓨터 조사 로그를 만들지 않음.
- 기존에 중복 전송을 막는 질문은 다시 선택해도 질문 로그를 중복 생성하지 않음.
- 새 게임에서 새 상태를 사용하므로 이전 행동 로그 초기화.

최종 제출 확인창
제공된 이미지 submit-confirm-panel.png를 사용해 960x696 비율로 표시.
기존 휴대전화/컴퓨터 두 칸을 HTML로 덮고 메시지/전화/컴퓨터 3칸 표시.
O: 해당 채널에서 최소 한 번 실제 행동 완료. X: 해당 행동 기록 없음.
메시지 O = 메시지 본문 열람, 전화 O = 전화 질문 선택,
컴퓨터 O = 세부 조사 페이지 열람.
O는 모든 단서를 조사했다는 뜻이나 정답을 보장한다는 뜻이 아님.
아니요는 방으로 돌아가 추가 조사. 예는 기존 평가 요청 실행.

로그 JSON
행동은 run.actionLog에 메모리로 보관. 읽음 목록은 run.readMessages.
시간은 ISO UTC, sequence는 플레이 내 순서.
타입: message_read, message_question, call_question, computer_page.
해당 항목 ID와 제목·본문 또는 질문·답변을 함께 기록.
현재 콘텐츠가 로컬 예시이면 로그에도 그 예시 내용이 들어감.

평가 결과 화면의 '행동 로그 JSON 저장'으로 action_log_case_번호.json 다운로드.
브라우저에서 임의 파일에 자동 누적 저장하지는 않음.
새로고침/게임 종료 전에는 다운로드하거나 서버에 전송해야 지속 보관 가능.
별도 서버 자동 저장 API는 이번 패치에 추가하지 않음.

AI 평가 API
기존 요청 JSON을 유지하고 investigation.behavior를 추가:
{
  "summary": {
    "messages": {"checked": true, "ids": ["message-1"]},
    "calls": {"checked": true, "ids": ["call-1"]},
    "computer": {"checked": false, "ids": []}
  },
  "events": [
    {"sequence": 1, "at": "ISO 시간", "scenarioId": 1,
     "type": "message_read", "messageId": "message-1",
     "title": "메시지 제목", "sender": "담당자", "body": "본문"}
  ]
}
서버가 추가 필드를 거부하는 스키마이면 behavior 허용 필드를 추가하세요.
제출 당시의 독립 스냅샷을 보내므로 이후 플레이로 요청 내용이 변하지 않음.
서버 AI 평가 프롬프트/채점에서 behavior.events와 summary를 사용해야
조사 성실도를 실제 점수에 반영할 수 있음. 테스트 평가 점수 규칙은 변경하지 않음.
반복 열람 횟수만으로 점수를 올리기보다 고유 항목과 근거를 비교해 평가 권장.
클라이언트 로그는 사용자 측에서 수정 가능하므로 서버 검증이 필요한 경우 별도 처리.

핵심 파일
src/game/actionLog.js: 로그, 요약, 스냅샷, 파일 다운로드
src/game/smartphoneUI.js: 열람 이벤트와 읽음 아이콘
src/game/smartphoneState.js: 메시지/전화 질문 이벤트
src/game/computerUI.js: 세부 페이지 조사 이벤트
src/game/evaluation.js: API 요청에 behavior 포함
src/game/doorUI.js: 3칸 O/X 확인창, 결과 로그 저장 버튼
src/game/OverlayScene.js: 확인창 전용 스타일 정리
src/game/overlay.css: 읽음 표시 및 확인창 배치
