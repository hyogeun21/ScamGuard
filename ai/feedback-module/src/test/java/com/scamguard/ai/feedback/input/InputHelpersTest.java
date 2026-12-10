package com.scamguard.ai.feedback.input;

import static org.assertj.core.api.Assertions.assertThat;

import com.scamguard.ai.feedback.model.PerformedAction;
import com.scamguard.ai.support.Fixtures;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("입력 구성 보조 로직")
class InputHelpersTest {
    @Test
    void 콘텐츠_색인은_참조용_ID보다_자기_ID를_우선한다() {
        var content = Fixtures.MAPPER.readTree("""
                {"messages": [{"senderId": "TRAVEL_OPERATOR_01", "relatedListingId": "TRAVEL_LISTING_001",
                               "messageId": "TRAVEL_MSG_003", "title": "예약금 안내"}],
                 "listings": [{"listingId": "TRAVEL_LISTING_001", "title": "바닷가 펜션"}]}""");
        ContentIndex index = new ContentIndex(content);
        assertThat(index.find("TRAVEL_MSG_003")).get().extracting(ContentIndex.Item::title).isEqualTo("예약금 안내");
        assertThat(index.find("TRAVEL_LISTING_001")).get().extracting(ContentIndex.Item::title).isEqualTo("바닷가 펜션");
        assertThat(index.find("TRAVEL_OPERATOR_01")).isEmpty();
    }

    @Test
    void 행동이_상한을_넘으면_오브젝트_열기부터_빼고_최근_행동을_남긴다() {
        List<PerformedAction> actions = new ArrayList<>();
        for (int i = 1; i <= 30; i++) {
            actions.add(new PerformedAction(i, "OBJECT_INTERACTED", "OBJ" + i, "열기"));
        }
        for (int i = 31; i <= 80; i++) {
            actions.add(new PerformedAction(i, "DETAIL_VIEWED", "T" + i, "상세"));
        }
        List<PerformedAction> kept = FeedbackInputAssembler.trim(actions);
        assertThat(kept).hasSize(FeedbackInputAssembler.MAX_ACTIONS);
        assertThat(kept).noneMatch(a -> a.eventName().equals("OBJECT_INTERACTED"));
        assertThat(kept.get(kept.size() - 1).order()).isEqualTo(80);
    }
}
