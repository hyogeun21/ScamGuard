# ScamGuard 프론트엔드·백엔드 통합 계획

**2026-11-29 · 구현 전 설계 검토 · 최신 백엔드 ZIP 작업 파일 기준**

**권장 순서**는 기존 React·Phaser 화면을 유지하면서 JOB 한 판을 현재 서버의 FALLBACK 결과까지 먼저 연결하고, 공통 조사 흐름 위에 SIDE 검수·정산·가상 출금을 추가하는 것이다. 첫 연결은 현 API만으로 가능하다. 모든 조사 선택지를 동적으로 그리려면 서버가 **선택 전 화면에 공개할 데이터**를 팀이 먼저 합의해야 한다. AI 모듈 통합은 이 작업과 병행할 수 있다.

**근거와 경계.** 프론트 ZIP의 `frontend/src/`, 실제 이미지·테스트·패키지, 최신 백엔드 ZIP의 Java 컨트롤러·서비스·핸들러와 JOB/SIDE 시드를 기준으로 했다. 초기 `1팀_기능 정의서.xlsx`의 SYS-02·08·11과 UI 흐름, `1팀_흐름도.pdf`·`1팀_와이어프레임.pdf`, 수정후 기능정의서·프론트 문서, 인수인계 문서 및 최신 백엔드·AI 통합 계획을 대조했다. Figma는 원본 링크를 직접 열지 못해 첨부된 화면 9개 PNG와 공통 UI 시트를 사용했다. 이하 프론트 파일명은 특별한 표기가 없으면 `src/game/` 기준이다. **현재**는 첨부 소스에서 확인한 내용이고 **제안**은 이후 검토·구현할 내용이다. 이번 작업으로 소스·API·DB·사례 JSON을 변경하지 않았다.

## 1. 화면별 구현 현황

‘구현 완료’는 표에 적힌 기능 단위의 판정이다. 기존 프론트 테스트는 이번에 **47개 실행, 47개 통과**했다. 테스트는 상태·탐색·에셋·모의 평가 요청 등을 다루며 브라우저와 Spring Boot를 함께 구동한 증거는 아니다.

| 화면·기능 | 현재 판정 | 코드 근거와 남은 일 |
|---|---|---|
| 메인·게임 방법·종료 | 구현 완료(로컬 화면 코드), 브라우저 테스트 필요 | `MainScene`에서 시작·방법·종료, `OverlayScene`에서 모달을 처리한다. 시작 전에는 서버 세션이 필요 없다. |
| 시나리오 선택 | 부분 구현 | `ScenarioScene`이 4개 카드를 그린 뒤 숫자 ID로 `createRunData()`를 호출한다. 서버 목록·활성 여부·세션 생성 대기 및 실패 복귀는 미구현이다. |
| 게임 공간·캐릭터 | 구현 완료(이동·충돌·근접 조사 로직), 진행 정보는 부분 구현 | `RoomScene`, `collision.js`, `playerWalk.js`, `playerFacing.js`. WASD·E·ESC, 방 이동·충돌·가까운 대상 선택은 재사용한다. 전구와 알림은 로컬 기록에 의존한다. |
| 스마트폰 메시지·질문 | 부분 구현 | `smartphoneUI.js`, `smartphoneState.js`에 목록·문답·중복 선택 방지가 있다. 본문과 답이 `content.js` 예시이며 서버 해금·실제 답변 연결은 미구현이다. |
| 전화기 | 부분 구현 | 스마트폰의 전화 앱에서 연락처·질문·후속 대화가 열린다. 방의 실제 조사 대상은 스마트폰·컴퓨터·메모장·문 4개다. 독립 전화기 배치 여부는 설계 결정이고 통화 API 연결은 필요하다. |
| 컴퓨터 | 부분 구현 | `computerUI.js`, `computerContent.js`의 좌측 탐색·우측 본문·뒤로가기와 유형별 그래프가 있다. 서버 페이지 분류·공식 자료·행동 기록은 연결되지 않았다. |
| 메모장 | 구현 완료(로컬 편집·선택문 추가), 서버 저장은 미구현 | `OverlayScene.renderNotebook()`, `selectionMemo.js`에서 직접 입력하거나 선택 문구를 확인 후 추가한다. 저장 성공·실패·조회와 Figma의 출처별 카드는 별개다. |
| SIDE 업무·정산·출금 | 부분 구현(예시 조회), 실업무 UI 흐름 미구현 | 컴퓨터에 예시 업무 목록·업무 본문·정산 안내가 있다. 실제 검수 비교·정오 제출·정산 행·가상 출금 판정 연결이 필요하다. INV 데모의 출금 페이지는 SIDE 서버 동작을 대신할 수 없다. |
| 최종 판단 | 부분 구현 | `doorUI.js`의 정상/사기, 이유, 체크 목록, 제출 확인·대기·재시도가 있다. 대응 다중 체크를 서버의 단일 대응 행동으로 바꿔야 한다. |
| 평가 결과 | 부분 구현 | 총점과 해설 배열을 그리지만 로컬 데모 채점 또는 별도 평가 URL을 쓴다. 서버 채점·결과 조회, 재도전 시 새 세션 발급은 미구현이다. |
| AI 피드백 | 부분 구현(표시), 실제 출처 연결 미구현·실호출 테스트 필요 | `evaluation.js`는 성공한 외부 평가를 `isDemo:false`로, `doorUI.js`는 이를 ‘AI 평가 결과’로 표시한다. `feedbackSource` 전달 및 FALLBACK 표시가 필요하다. |

## 2. 유지할 파일과 기능

| 유지 대상 | 유지 이유 |
|---|---|
| `src/App.jsx`, `src/main.jsx` | React가 Phaser 인스턴스를 생성·해제하는 경계와 DOM 오버레이를 유지한다. 게임을 React 컴포넌트로 전면 이식할 필요가 없다. |
| `collision.js`, `playerWalk.js`, `playerFacing.js`, `gameAudio.js` | 위치·보행·판정·음향은 서버 평가와 독립적이다. 이동 프레임이나 버튼 호버를 서버 이벤트로 보내지 않는다. |
| `public/assets/`, `*-layout.json`, `overlay.css`, 폰트·배치 설정 | 기존 맵·캐릭터·버튼·오버레이를 쓴다. 후속 필드와 상태 표시에 필요한 범위만 스타일을 보완한다. |
| `selectionMemo.js`의 선택·확인, `OverlayScene`의 포커스와 씬 복귀, 기존 테스트 | 편집 경험을 보존하고 저장 시점만 연결한다. 모달 종료·한글 입력·입력 중 이동 방지를 브라우저 회귀 항목으로 둔다. |

## 3. 수정할 파일과 책임

| 파일 | 제안하는 변경 |
|---|---|
| `scenes.js` | 카드의 시각적 슬롯과 서버 ID를 매핑한다. 시작 클릭 잠금 → 세션 요청 → 성공 시 registry에 세션 기록 → 방 입장. 방 일시정지/복귀와 서버 중도 종료를 분리한다. 재도전은 새 세션으로 시작한다. |
| `state.js` | 숫자 ID에 의존하는 초기 안내·잠금 함수를 점검한다. 서버가 확정한 세션 상태와 프론트의 위치·초안·오버레이 상태를 구분한다. |
| `content.js`, `computerContent.js` | 기존 예시는 명시적 데모·시험에만 사용한다. 서버 모드에서 미등록 ID가 JOB 기본 예시로 떨어지거나 실패를 예시 데이터로 가리지 않도록 한다. |
| `OverlayScene.js`, `smartphoneUI.js`, `smartphoneState.js` | `getScenario()`의 로컬 질문·각본 대신 서버가 공개한 항목과 확정 답변을 받는다. 오버레이의 재렌더 자체가 API 행동을 만들지 않게 한다. 메모 쓰기·조회와 공통 오류 표시를 연결한다. |
| `computerUI.js` | 목록·본문 패널은 재사용한다. 실제 사용자가 페이지를 열 때에만 페이지 유형에 맞는 행동을 전송하고, 표시된 페이지를 다시 렌더링할 때 중복 전송하지 않는다. |
| `doorUI.js`, `evaluation.js` | 근거 2,000자·대문자 판정·단일 대응으로 폼과 검증을 맞춘다. 제출, 점수 표시, 피드백 생성/재조회 상태를 따로 관리한다. 서버 모드에서 데모 점수 함수를 호출하지 않는다. |

## 4. 새로 추가할 파일 후보

모두 **제안 파일**이다. 범위가 작아지면 기존 모듈에 합쳐도 된다.

| 후보 | 경계 |
|---|---|
| `src/api/gameApi.js` | 실제 엔드포인트별 함수, 기본 URL, JSON·HTTP 오류 처리. 세션 시작·최종 판단 등의 쓰기 요청을 일괄 자동 재시도하지 않는다. |
| `src/game/sessionSync.js` | 세션별 이벤트 전송 순서, UUID/고정 본문 재전송, 응답 적용·중복 제거, 오래된 씬의 응답 무시. Phaser 렌더링과 분리해 테스트한다. |
| `src/game/sideWorkUI.js` | SIDE만의 업무 비교·제출·정산·출금 패널. 공통 컴퓨터 화면의 상세 영역에 연결한다. |
| 테스트용 API 응답 예시 | 서버 컨트롤러·서비스 기준으로 JOB·SIDE 성공, 잠김, 종료, 피드백 대기/실패 응답을 테스트 디렉터리에 둔다. 사례 정답이나 테스트 응답이 운영 번들에 포함되지 않도록 한다. |

## 5. API 계약과 상태 동기화

아래는 **현재 코드**의 계약이다. `{id}`는 세션 UUID다. 주요 근거는 `ScenarioController/Service`, `SessionController/Service`, `EventController/Service`, `MemoController/Service`, `DecisionController/Service`, `FeedbackController/Service`, `ResultController/Service`다.

| 실제 작업·엔드포인트 | 요청 | 응답 필드 | 현재 프론트와 차이 → 수정 대상 |
|---|---|---|---|
| 유형 목록 · `GET /api/scenarios` | 본문 없음 | 배열 항목 `scenarioId,title,description,isActive` | 카드 1·2·3·4 → JOB·SIDE·INV·TRAVEL 매핑. 디자인 슬롯을 유지하고 활성 정보 결합. 미준비 유형은 준비 상태로 구분. `scenes.js, content.js` |
| 사례 조회 | **독립 사례 목록·상세 조회 API 없음** | 해당 없음. 실제 사례는 시작 시 서버에서 선택 | 회사·난이도·정답을 프론트가 뽑거나 전체 시드를 내려받는 경로를 만들지 않는다. `content.js, scenes.js` |
| 세션 시작 · `POST /api/sessions/start` | `scenarioId` 문자열 | `sessionId,scenarioId,currentStepId,messages`. JOB은 `jobPosting`. SIDE는 `sideJobPosting,unlockedTaskIds,settlements,withdrawalPolicy`. 메시지 항목은 `id,senderId,channel,sentAt,text` | 로컬 방 즉시 입장을 서버 성공 후로 이동. isActive여도 활성 사례가 없으면 시작이 실패할 수 있다. `scenes.js, state.js` |
| 조사 · `POST /api/events` | UUID `eventId,sessionId`, 문자열 `eventName,targetId`, 선택 `elapsedMs`(0 이상), 업무에는 `selectedResult` | `eventId,sequenceNo,currentStepId,interaction,unlockedMessageIds,newlyUnlockedMessages`. SIDE는 `unlockedTaskIds,settlements,withdrawalPolicy` 추가 | `message-1, call-1`·로컬 페이지 키를 서버 콘텐츠 ID와 혼용하지 않는다. 응답 성공 후 질문 사용·해금 적용. `smartphoneUI/State, computerUI, OverlayScene` |
| 메모 저장 · `PUT /api/sessions/{id}/memo` | `eventId,memoText`(최대 5,000자, 빈 문자열 허용) | `sessionId,memoText,eventId,sequenceNo,saved` | 로컬 문자열에 저장 초안/서버 저장값을 구분. 메모 API가 `NOTE_SAVED` 로그도 쓰므로 이벤트 API로 재전송하지 않는다. `OverlayScene, selectionMemo` |
| 메모 조회 · `GET /api/sessions/{id}/memo` | 경로 ID, 본문 없음 | `sessionId,memoText` | 진행 중에만 조회. 늦은 조회 응답으로 새 로컬 초안을 덮지 않는다. `OverlayScene, state.js` |
| 최종 판단 · `POST /api/sessions/{id}/decision` | `judgment=NORMAL 또는 SCAM`, 단일 `responseAction`, 필수 `reason` 최대 2,000자 | `sessionId,evaluationId,decisionCorrect,correctJudgment,score,judgmentScore,investigationScore,responseScore,status` | 기존 `verdict=normal/scam`, `responseActions[]`, `investigation`, 이유 10,000자와 불일치. 조사 내역은 서버 행동 기록 기준. `evaluation.js, doorUI.js` |
| 해설 생성 · `POST /api/sessions/{id}/feedback` | 완료 세션 ID, 본문 없음 | `sessionId,feedbackId,summary,strengths,improvements,recommendation,preventionTips,feedbackSource` | 단일 평가 URL 응답으로 점수와 해설을 함께 받는 방식에서 분리. 해설 출처는 `AI/FALLBACK`. `evaluation.js, doorUI.js` |
| 결과 · `GET /api/sessions/{id}/result` | 경로 ID, 본문 없음 | `sessionId,scenarioId,difficulty,status,completedAt,decision,evaluation,feedback`. 세부 구조 아래 참조 | 프론트 기대값은 최상위 `score,strengths,improvements,preventionTips`. 서버는 중첩 객체이며 피드백 생성 전에는 `feedback=null` 가능. `evaluation.js, doorUI.js` |
| 중도 종료 · `POST /api/sessions/{id}/abandon` | 진행 중 세션 ID, 본문 없음 | `sessionId,status,message` | 씬만 닫으면 서버 세션은 계속 진행 중이다. 실제 중단 확인 시 호출하고, 오버레이 닫기나 일시정지에는 호출하지 않는다. `scenes.js, OverlayScene.js` |

결과의 `decision`에는 `judgment,correctJudgment,decisionCorrect,responseAction,reason`이 있고, `evaluation`에는 `evaluationId,score,judgmentScore,investigationScore,responseScore,completedChecks,missedChecks,riskActions,outcome`이 있다. `feedback`이 있으면 생성 응답의 해설 필드·ID·출처를 읽는다. 서버 점수는 판단 30·조사 40·대응 30이다. 현재 데모 점수는 작성 길이와 체크 비율의 영향을 받으므로 운영 결과와 섞지 않는다.

### 조사 행동별 연결

| UI 동작 | 서버 이벤트 · 대상 | `interaction`에서 사용할 값 |
|---|---|---|
| 메시지 열기 | `MESSAGE_VIEWED` · 메시지 ID | `id,senderId,channel,sentAt,text`. 예를 들어 시작 응답으로 받은 `JOB_MSG_001`을 사용한다. |
| 추가 질문 선택 | `QUESTION_SELECTED` · 질문 ID | `id,prompt,responderId,answer` |
| 통화 시작 / 문의 선택 | `PHONE_CALL_STARTED` · actor ID / `PHONE_INQUIRY_SELECTED` · 문의 ID | 시작은 `id,contactActorId,displayName,role`, 문의는 `id,contactActorId,questionText,answer` |
| PC 페이지 열기 | GENERAL → `COMPUTER_PAGE_VIEWED`, DETAIL → `DETAIL_VIEWED`, OFFICIAL → `OFFICIAL_INFO_VIEWED` · 페이지 ID | `id,pageType,title,sourceLabel,body` |
| SIDE 업무 제출 | `WORK_TASK_COMPLETED` · 업무 ID, `selectedResult=NORMAL/ERROR` | `id,taskNumber,selectedResult,correct,completed`. 이미 완료한 업무 재제출 제한 |
| 정산 행 열기 | `SETTLEMENT_VIEWED` · 정산 ID | `id,taskId,settlementStatus,paidAmount` |
| 가상 출금 확인 | `VIRTUAL_WITHDRAWAL_REQUESTED` · `SIDE_WITHDRAWAL` | `id,requestType,withdrawalAvailable,resultStatus,availableAmount,minimumAmount,processingFee,requiresPersonalDeposit,depositAmount,message`. 결과는 AVAILABLE/MINIMUM_NOT_MET/DEPOSIT_REQUIRED. BLOCKED는 정산 상태다. |

### 서버와 화면의 상태 소유권

| 상태 | 권위 있는 위치 | 프론트 동기화 원칙·공백 |
|---|---|---|
| `sessionId,scenarioId,currentStepId` | 시작·이벤트 서비스, 세션 및 `play_session_state` | 시작 응답으로 run을 만들고 이벤트 응답으로 단계 갱신. 슬롯 번호를 세션 ID로 사용하지 않는다. |
| 메시지·선택 문구 | 서버의 해금 ID 및 세션별 선택 문구 | 시작 `messages`로 초기화. 이후 `unlockedMessageIds`와 `newlyUnlockedMessages`를 ID별 병합. 발견 알림과 목록 열람을 구별한다. |
| 질문·전화 문의·PC 페이지 | 서버 상태의 `unlockedQuestionIds,unlockedInquiryIds,unlockedPageIds`, 사용한 질문·문의, 사례 콘텐츠 | 서버가 내부적으로 검사하지만 시작·이벤트 응답이 이 목록과 선택지 표시 데이터를 모두 공개하지 않는다. 문의 후 받은 답변은 대화 이력으로 표시한다. |
| SIDE 업무 해금·검수 완료 | `unlockedTaskIds,completedTaskResults` | 해금 ID는 응답에 있다. 완료 상태는 검수 응답 성공으로 표시할 수 있으나 전체 완료 목록과 제출 전 업무 문제는 일반 응답에 없다. |
| 정산·출금 정책 | `session_settlement`, 세션 상태의 `withdrawalPolicy` | SIDE 응답의 정산·정책으로 교체한다. 금액·지급 상태·출금 가능 여부를 브라우저에서 재계산하지 않는다. |
| 메모·평가 | 저장 메모는 서버, 판단·평가·피드백은 서버 DB | 미저장 초안은 브라우저에 둔다. 해설 실패로 이미 확정한 점수나 판단을 지우지 않는다. |
| 위치·오버레이·선택·대기 | Phaser/DOM | 캐릭터 좌표·충돌·열린 앱/탭·스크롤·포커스·입력 초안·전송 중 표시는 프론트 소유다. 오브젝트 접근 자체를 조사 채점으로 간주하지 않는다. |

**팀 합의가 필요한 단 하나의 핵심 계약.** 현재 서버는 행동을 받은 *뒤*의 본문·답을 반환하지만, 프론트가 행동을 *고르기 전* 필요한 선택지 목록이 불완전하다. 예를 들어 시작 메시지 응답에는 시드의 `questionIds`가 없고, 업무 해금 ID만으로 상품의 등록 가격/주문 가격 또는 문서 원문/제출본을 표시할 수 없다. 별도 사례 상세·범용 세션 상태 조회 API도 확인되지 않는다.

**제안**은 기존 시작·이벤트 응답에 해금된 항목의 공개용 목록을 선택적으로 덧붙이는 방안을 먼저 검토하는 것이다. 메시지별 질문 ID·제목, 연락 대상 ID·표시명과 문의 ID·질문, PC 페이지 ID·유형·제목, 업무 ID·비교 필드·완료 여부가 후보이며 필드명·전체/증분 방식은 미확정이다. 현재 API를 유지해야 한다면 서버가 이미 돌려준 메시지·정산 등만 연동하고, 나머지는 계약 시험용 예시로만 개발한다. 전체 사례 JSON이나 규칙·검수 정답·미해금 문구를 브라우저에 넣거나 ID 규칙으로 역산하는 방안은 채택하지 않는다. 이어하기나 새로고침 후 완전 복구도 기존 API의 제공 기능으로 전제하지 않는다.

**순서·실패 처리.** 세션 안의 상태 변경은 순서대로 보내고 새 행동에는 새 UUID를 부여한다. 같은 행동의 응답 유실 때는 같은 UUID와 `elapsedMs`를 포함한 같은 본문을 재사용한다. 응답은 요청의 세션·이벤트 ID와 `sequenceNo`로 대조해 이전 판의 응답과 상태 역행을 막는다. 모든 응답이 전체 스냅샷은 아니므로 중복된 응답은 효과를 두 번 적용하지 않고, 적용 전의 증분 메시지는 누락하지 않는다. 메모는 저장을 직렬화하고 변경된 초안을 구분한다. 제출 전 미완료 행동·메모 저장을 정리한다. 시작·판단에는 이벤트 UUID 방식의 멱등 계약이 없으므로 중복 클릭을 차단한다. 판단 응답 유실 시 같은 세션의 결과를 먼저 조회하고, 완료 상태를 확인한 경우 피드백 단계부터 재개한다. 400·409는 잠김·종료·중복 등 서버 사유를 구분해 처리하고, 네트워크 실패를 성공으로 표시하지 않는다.

## 6. JOB·SIDE 공통화와 분리

같은 행동의 요청·결과가 같다면 공통 모듈을 사용한다. 스마트폰·전화·PC·메모의 프레임, 요청 전송·재시도, 대화 이력, 출입문 폼, 평가·해설 렌더러는 JOB과 SIDE가 공유한다. 공고 제목과 표시 필드를 고르는 곳에서만 `scenarioId`에 따라 `jobPosting/sideJobPosting`을 선택한다. 카드 이미지 슬롯은 명시적 매핑으로 고정하고 서버 목록의 배열 순서에 의존하지 않는다.

**단일 대응 선택**도 폼은 공통으로 두고 유형별 선택지 표만 분리한다. 현 시드 기준 JOB은 `CONTINUE_OFFICIAL, VERIFY_OFFICIAL, STOP_AND_REPORT, SUBMIT_UNVERIFIED`, SIDE는 `CONTINUE_VERIFIED_WORK, VERIFY_OFFICIAL, REFUSE_PERSONAL_DEPOSIT, STOP_AND_REPORT, TRANSFER_UNVERIFIED`다. 이 목록은 기존 사례 규칙과 대조한 값이며 서버가 점수를 판정한다. 기존 체크 문항을 임의로 단일 코드에 매핑하지 않는다.

**별도 패널이 필요한 곳은 SIDE 업무다.** 공통 PC 화면에서 SIDE 업무 항목일 때만 `sideWorkUI`를 연다. 패널 안에서 상품 가격·수량 비교와 원문·제출본 비교의 표시 방식을 구분한다. 검수 → 정산 행 확인 → 가상 출금은 서로 다른 행동으로 전송한다. 이 분기를 JOB의 메시지·메모·평가 코드마다 반복할 필요가 없다.

## 7. Figma와 실제 구현 대조

비교 기준은 `피그마.png`의 9개 화면과 `피그마2.png`의 공통 컴포넌트다. 초기 와이어프레임에는 유형별 조사 경로가 있고, 흐름도에는 사례 배정·조사·판단·피드백 순서가 있다. 그림이 있는 기능과 실행 코드가 있는 기능은 구별했다.

| 분류 | 확인한 차이와 처리 방향 |
|---|---|
| 화면 목적·구성이 일치 | 시작 메뉴의 방법·시작·종료와 시나리오 카드 4개, 휴대전화의 메시지·추가 질문, PC의 탐색·본문 구조가 대응한다. 배치·버튼 에셋은 유지하고 데이터 공급만 전환한다. 픽셀 단위 동일성은 미검증이다. |
| 양쪽에 있으나 동작·표현이 다름 | JOB 이미지의 다온테크와 실제 시드 기업이 다르다. 공고·연락처는 배정 사례 기준으로 표시한다. Figma 방은 우측 조사 패널과 하단 5개 바로가기를 갖고, 코드는 네 오브젝트에 접근해 E키로 조사한다. 전화 기능은 스마트폰 앱에 있다. |
| 설계 의도 확인 필요 | 수정 문서는 조사 순서 자유를 기술한다. 현재 `state.js`는 TRAVEL은 PC, 다른 유형은 스마트폰을 먼저 열도록 반대 기기를 제한한다. 동선 안내와 실제 서버 해금을 별개로 취급하고, 기존 잠금을 제거할지는 팀이 결정한다. |
| Figma에 있고 대응 구현이 미완 | 수집 증거/직접 메모 탭, 증거 카드의 추가 완료 상태, 우측 조사 진도·비교 정보. 메모 카드의 300자와 서버 메모 전체 5,000자의 관계를 합의한다. 출처별 메모의 영속 저장은 현 단일 텍스트 계약에서 제공되지 않는다. |
| 결과 표현 차이 | Figma는 조사 충실도 35·판단 근거 30·대응 행동 25·설명 명확성 10의 예시, 서버는 30/40/30이다. 이미지의 스타일을 재사용하되 점수는 서버의 세 항목으로 표시하는 안을 권장한다. 팀 합의 없이 넷째 점수를 생성하지 않는다. |
| 코드에 있고 제공 PNG에서 독립 화면 미확인 | 출입문 판단 입력 폼, 제출 확인·대기·오류·재시도, 방법·일시정지·종료 모달, 전화 앱의 후속 질문과 유형별 PC 데모가 있다. Figma의 문 확인창은 판단으로 이동하기 전이며 코드의 제출 확인은 입력 후다. |
| 확인 경계 | 원본의 숨은 프레임·전환·최종 승인 여부 및 SIDE 전용 검수/정산/출금 상세 디자인은 PNG만으로 확정할 수 없다. 공통 UI 시트에 있는 배지·토스트·점수 카드 전체가 실제 공통 코드라는 근거도 없다. |

## 8. 단계별 프론트엔드 통합 계획

| 단계 | 작업 | 다음 단계로 넘어가는 기준 |
|---|---|---|
| 0 · 기준선·계약 | 최신 ZIP의 출금 핸들러 포함 여부, 시험 DB의 활성 JOB·SIDE 사례, 개발 주소·동일 출처 프록시 또는 CORS 구성을 확인한다. 현재 ZIP에는 명시적인 Vite 프록시나 Spring CORS 설정이 보이지 않는다. 별도 인프라 구성 여부는 미확인이다. | 실제 브라우저에서 유형 목록을 읽고, 팀이 현재 응답 예시와 공개 데이터의 공백을 확인한다. |
| 1 · 기존 API만으로 JOB 최소 경로 | 카드 → 세션 시작 → 첫 메시지 열람 → 메모 → 판단 → FALLBACK 생성 → 결과 조회. 서버가 돌려준 ID만 사용한다. | 브라우저 행동 한 건이 같은 세션에 기록되고 UI 세부 점수가 결과 API와 같다. 이 단계에서 미연결 조사 버튼은 명확히 구분한다. |
| 2 · JOB 전체 조사 | 5절 공개 데이터 계약 합의 후 질문·전화·PC를 연결한다. 중복 제한, 해금, 알림, 종료·재도전을 점검한다. | 사례가 바뀌어도 올바른 질문·페이지·회사 정보가 표시되고, 두 번째 판에 이전 메모·응답이 섞이지 않는다. |
| 3 · SIDE | 공통 조사 연결 재사용. 상품·문서 검수 패널, 정산 상세, 가상 출금을 연결한다. | 정답·오답과 출금 조건이 서버 결과와 일치하고 프론트가 금액을 임의로 증가시키지 않는다. |
| 4 · 결과·디자인·회귀 | 해설 준비 중·FALLBACK·AI·조회 오류를 구분한다. 승인된 디자인 차이를 반영하고 주요 브라우저에서 회귀한다. | 점수와 출처를 혼동하지 않으며 피드백 오류 이후에도 완료한 판단과 점수를 볼 수 있다. |

## 9. 백엔드·AI 통합과의 개발 순서

**프론트의 JOB 최소 경로를 먼저 검증하고 AI 라이브러리 통합을 병행한다.** 기존 서버도 FALLBACK을 저장·반환하므로 Claude 실호출은 1~3단계의 선행 조건이 아니다. 프론트 담당자는 공개 API의 요청·응답 예시와 시험용 서버를 사용하고, 백엔드·AI 담당자는 게임 이벤트를 바꾸지 않고 완료 세션 이후의 피드백 생성 내부를 작업할 수 있다.

최신 AI 계획은 같은 JVM의 Gradle 모듈, DB 읽기·외부 호출·저장 분리, 동일 평가 요청 공유와 기존 고유 제약을 제안한다. 이는 **예정 구조**다. 프론트는 현행 공개 피드백·결과 계약에 맞추고, POST 성공 자체를 AI 성공으로 해석하지 않는다. 결과의 점수는 즉시 표시하고 해설은 별도 상태로 갱신한다. 서버 FALLBACK은 정상 반환이고 네트워크 오류는 상태 불명이다. 후자는 결과 조회로 저장 여부를 먼저 확인한다. 브라우저 타임아웃·씬 종료가 서버 작업 취소를 보장하지 않으므로 중복 생성 버튼을 막는다. 백엔드 기본 AI 제한시간과 프론트 현 평가 기본 제한시간이 모두 20초 수준인 점도 통합 시 점검한다. 공유 합격 기준은 같은 세션의 점수 불변·출처 보존·재요청 후 동일 feedbackId다.

## 10. 테스트 및 검증 계획

| 범위 | 방법과 합격 기준 |
|---|---|
| 기존 게임 회귀 | 기존 `npm test` 47개를 기준선으로 삼는다. 통합 후 의존성 설치·`npm run build`와 브라우저에서 시작·이동·충돌·최근접 E키·ESC 복귀·오디오·IME 입력을 확인한다. 기존 ASSETS 등록 이미지 60개 중 ZIP에 없는 20개는 실제 로딩 및 대체 표시를 점검한다. |
| API 계약 시험 | 프론트 API 모듈에 실제 응답 형태를 투입한다. 숫자 ID·소문자 판정·다중 대응·2,001자 이유 거절, 빈 피드백, 비활성 유형, 서버별 400/404/409·연결 실패를 확인한다. 실제 HTTP와 브라우저 출처 설정도 별도 확인한다. |
| 상태·멱등성 | 더블클릭, 응답 유실 후 같은 UUID 재시도, 중복 응답, 이전 씬에서 뒤늦게 온 응답, 메모 편집 중 조회 완료, 오버레이 재렌더를 시험한다. 행동 로그·점수 중복이 없고 메시지·메모를 잃지 않아야 한다. |
| JOB 브라우저 E2E | 실제 시험 서버와 DB에서 정상·사기 한 건씩 시작부터 결과까지 진행한다. 세션 UUID로 행동 순서, 완료·미완료 조사, 점수 세 항목을 대조한다. 조회하지 않은 공식 자료를 확인했다고 표시하지 않아야 한다. |
| SIDE 브라우저 E2E | 정답·오답, 재제출 제한, 1,200원 PAID 과거 사례, AVAILABLE/BLOCKED 정산과 최소액 경계·선입금 요구를 확인한다. 출금 조회 전후 단계·지급액 보존을 검증한다. 동일 사례·행동의 정상 HARD 100점은 재현 목표다. |
| 결과·AI 병합 시험 | `decision` 성공 후 `feedback=null`, FALLBACK, 모의 AI, 타임아웃·재조회, 새 세션 재도전을 각각 확인한다. 실제 Claude와 교육 품질은 별도 승인된 시험에서 검증한다. |
| 데이터 범위·기록 | JOB 18개·SIDE 18개는 파일 수다. 시험 DB 활성 수를 확인하고 정상/사기·난이도·기업별 검사표에 세션 ID, 이벤트 ID, 실제 관찰값, 미실행 분기를 남긴다. 한 사례 성공을 전체 회귀 통과로 확대하지 않는다. |

**현재 검증 상태.** 이번에 직접 재실행한 것은 기존 프론트 테스트 47개다. 과거 팀의 SIDE 100점·FALLBACK 기록은 서버 수동 시험이다. 현 계획의 브라우저 E2E, 통합 후 빌드·실제 Claude·새 공개 응답 계약은 아직 검증 또는 확정되지 않았다. 다음 Codex 작업은 0단계와 1단계 범위부터 분리해 시작할 수 있다.
