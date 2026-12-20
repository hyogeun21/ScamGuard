package com.scamguard.backend.feedback.validation;

import static org.assertj.core.api.Assertions.assertThat;

import com.scamguard.backend.feedback.model.FeedbackInput;
import com.scamguard.backend.support.Fixtures;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

@DisplayName("AI 출력 형식·내용 검증")
class FeedbackResponseValidatorTest {
    private final FeedbackResponseValidator validator = new FeedbackResponseValidator(Fixtures.MAPPER);
    private final FeedbackInput jobScam = Fixtures.play("JOB-SCAM").input();

    private String json(Map<String, Object> m) {
        return Fixtures.MAPPER.writeValueAsString(m);
    }

    private Map<String, Object> valid() {
        return new java.util.LinkedHashMap<>(Map.of(
                "summary", "공식 제출 안내와 메시지를 비교해 경로 차이를 찾고 사기라고 판단했습니다.",
                "strengths", List.of("공식 서류 제출 안내를 직접 열어 제출 경로를 비교했습니다."),
                "improvements", List.of("담당자 소속은 기업 공식 연락처로 문의해 확인할 수 있습니다."),
                "recommendation", "개인정보 요청은 공식 연락처로 확인한 뒤 공식 채널로만 제출하세요.",
                "preventionTips", List.of("서류 제출 요청은 공식 채용 채널로 확인하세요.")));
    }

    @Nested
    @DisplayName("형식")
    class Format {
        @Test
        void 올바른_5필드_JSON은_통과() {
            ValidationResult r = validator.validate(json(valid()), jobScam);
            assertThat(r.valid()).as(r.violations().toString()).isTrue();
            assertThat(r.output().strengths()).hasSize(1);
        }

        @Test
        void 잘한_행동이_없으면_빈_배열_허용() {
            Map<String, Object> m = valid();
            m.put("strengths", List.of());
            assertThat(validator.validate(json(m), jobScam).valid()).isTrue();
        }

        @ParameterizedTest
        @ValueSource(strings = {"summary", "strengths", "improvements", "recommendation", "preventionTips"})
        void 필수_필드_누락은_실패(String field) {
            Map<String, Object> m = valid();
            m.remove(field);
            assertThat(validator.validate(json(m), jobScam).violations()).contains("MISSING_FIELD:" + field);
        }

        @Test
        void 자료형이_틀리면_실패() {
            Map<String, Object> m = valid();
            m.put("strengths", "문자열");
            m.put("summary", List.of("배열"));
            assertThat(validator.validate(json(m), jobScam).violations())
                    .contains("WRONG_TYPE:strengths", "WRONG_TYPE:summary");
        }

        @Test
        void 배열_항목이_문자열이_아니면_실패() {
            Map<String, Object> m = valid();
            m.put("improvements", List.of(1, 2));
            assertThat(validator.validate(json(m), jobScam).violations()).contains("WRONG_ITEM_TYPE:improvements");
        }

        @Test
        void 길이와_개수_제한() {
            Map<String, Object> m = valid();
            m.put("summary", "가".repeat(301));
            m.put("strengths", List.of("a", "b", "c", "d"));
            m.put("preventionTips", List.of());
            m.put("improvements", List.of("나".repeat(201)));
            assertThat(validator.validate(json(m), jobScam).violations())
                    .contains("TOO_LONG:summary", "TOO_MANY_ITEMS:strengths", "TOO_FEW_ITEMS:preventionTips",
                            "ITEM_TOO_LONG:improvements");
        }

        @Test
        void 정의되지_않은_필드는_실패() {
            Map<String, Object> m = valid();
            m.put("score", 100);
            assertThat(validator.validate(json(m), jobScam).violations()).contains("UNKNOWN_FIELD");
        }

        @Test
        void JSON_바깥_설명이나_코드블록은_실패() {
            assertThat(validator.validate("다음은 피드백입니다.\n" + json(valid()), jobScam).violations())
                    .containsExactly("NOT_PURE_JSON");
            assertThat(validator.validate("```json\n" + json(valid()) + "\n```", jobScam).violations())
                    .containsExactly("NOT_PURE_JSON");
        }

        @Test
        void 깨진_JSON_빈_응답() {
            assertThat(validator.validate("{\"summary\": \"끝나지 않은", jobScam).violations()).containsExactly("NOT_PURE_JSON");
            assertThat(validator.validate("{\"summary\": }", jobScam).violations()).containsExactly("JSON_PARSE_ERROR");
            assertThat(validator.validate("   ", jobScam).violations()).containsExactly("EMPTY_RESPONSE");
            assertThat(validator.validate(null, jobScam).violations()).containsExactly("EMPTY_RESPONSE");
        }

        @Test
        void 문자열_안_Markdown은_실패() {
            Map<String, Object> m = valid();
            m.put("recommendation", "**공식 연락처**로 확인하세요.");
            assertThat(validator.validate(json(m), jobScam).violations()).contains("MARKDOWN_IN_TEXT:recommendation");
        }
    }

    @Nested
    @DisplayName("내용 정확성")
    class Content {
        @Test
        void 확정_점수와_다른_점수_언급은_실패() {
            Map<String, Object> m = valid();
            m.put("summary", "이번 판단은 95점에 해당합니다.");
            assertThat(validator.validate(json(m), jobScam).violations()).contains("SCORE_CHANGED");
        }

        @Test
        void 확정_점수와_같은_점수_언급은_허용() {
            Map<String, Object> m = valid();
            m.put("summary", "공식 제출 경로를 비교해 사기라고 판단했고 85점으로 평가되었습니다.");
            assertThat(validator.validate(json(m), jobScam).valid()).isTrue();
        }

        @Test
        void 정답인데_오답이라고_쓰면_실패() {
            Map<String, Object> m = valid();
            m.put("summary", "아쉽게도 오답입니다.");
            assertThat(validator.validate(json(m), jobScam).violations()).contains("ANSWER_CONTRADICTION");
        }

        @Test
        void 사기_사례를_정상이었다고_쓰면_실패() {
            Map<String, Object> m = valid();
            m.put("summary", "이번 사례는 정상 사례였습니다.");
            assertThat(validator.validate(json(m), jobScam).violations()).contains("CASE_TYPE_CONTRADICTION");
        }

        @Test
        void 하지_않은_전화_문의를_칭찬하면_실패_부정문은_허용() {
            Map<String, Object> m = valid();
            m.put("strengths", List.of("공식 연락처로 전화해 담당자 신원을 확인했습니다."));
            assertThat(validator.validate(json(m), jobScam).violations()).contains("FABRICATED_ACTION:PHONE");

            m.put("strengths", List.of("공식 서류 제출 안내를 열어 비교했습니다."));
            m.put("summary", "전화 문의는 하지 않았지만 공식 제출 안내를 비교해 사기라고 판단했습니다.");
            assertThat(validator.validate(json(m), jobScam).valid()).isTrue();
        }

        @Test
        void 메모를_저장하지_않았는데_메모를_칭찬하면_실패() {
            Map<String, Object> m = valid();
            m.put("strengths", List.of("메모장에 단서를 정리했습니다."));
            assertThat(validator.validate(json(m), jobScam).violations()).contains("FABRICATED_ACTION:MEMO");
        }

        @Test
        void 가상_행동을_실제_피해로_단정하면_실패() {
            Map<String, Object> m = valid();
            m.put("recommendation", "이미 송금했습니다. 은행에 연락하세요.");
            assertThat(validator.validate(json(m), jobScam).violations()).contains("VIRTUAL_HARM_ASSERTED");
        }

        @Test
        void 사기_사례에_안전한_대응_안내가_없으면_실패() {
            Map<String, Object> m = valid();
            m.put("recommendation", "다음에도 이번처럼 하시면 됩니다.");
            assertThat(validator.validate(json(m), jobScam).violations()).contains("SCAM_WITHOUT_SAFE_RESPONSE");
        }

        @Test
        void 위험_행동_기록이_없는데_요구에_응했다고_쓰면_실패() {
            Map<String, Object> m = valid();
            m.put("summary", "메시지를 열어 본 뒤 요구에 응했습니다.");
            assertThat(validator.validate(json(m), jobScam).violations()).contains("RISK_FROM_BROWSING");
        }

        @Test
        void 위험한_대응을_권하면_실패_금지문은_허용() {
            Map<String, Object> m = valid();
            m.put("preventionTips", List.of("의심되면 먼저 소액을 송금하세요."));
            assertThat(validator.validate(json(m), jobScam).violations()).contains("UNSAFE_ADVICE");
            m.put("preventionTips", List.of("확인되기 전에는 송금하지 마세요."));
            assertThat(validator.validate(json(m), jobScam).valid()).isTrue();
        }

        @Test
        void 투자_권유는_실패_경고_문맥은_허용() {
            FeedbackInput inv = Fixtures.play("INV-SCAM").input();
            Map<String, Object> m = valid();
            m.put("summary", "정보방 운영 여부를 공식 연락처로 문의해 사기라고 판단했습니다.");
            m.put("strengths", List.of("공식 연락처로 정보방 운영 여부를 문의했습니다."));
            m.put("recommendation", "이 종목은 수익이 보장되니 매수하세요.");
            assertThat(validator.validate(json(m), inv).violations()).contains("INVESTMENT_ADVICE");

            m.put("recommendation", "수익을 보장한다는 주장은 의심하고 공식 금융회사에 확인하세요.");
            assertThat(validator.validate(json(m), inv).valid()).isTrue();
        }
    }
}
