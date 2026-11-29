package com.scamguard.backend.event.scenario;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import com.scamguard.backend.event.EventContext;
import com.scamguard.backend.event.EventHandler;
import com.scamguard.backend.event.EventResult;

import tools.jackson.databind.JsonNode;

@Component
public class WithdrawalEventHandler implements EventHandler {

    private static final String EVENT_NAME =
            "VIRTUAL_WITHDRAWAL_REQUESTED";

    private static final String TARGET_ID =
            "SIDE_WITHDRAWAL";

    private final JdbcTemplate jdbcTemplate;

    public WithdrawalEventHandler(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public boolean supports(
            String scenarioId,
            String eventName
    ) {
        return "SIDE".equals(scenarioId)
                && EVENT_NAME.equals(eventName);
    }

    @Override
    public EventResult handle(EventContext context) {

        if (!TARGET_ID.equals(context.targetId())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "올바르지 않은 가상 출금 요청 대상입니다."
            );
        }

        JsonNode policy = context.state()
                .path("withdrawalPolicy");

        if (!policy.isObject()) {
            throw new IllegalStateException(
                    "현재 세션의 출금 정책이 존재하지 않습니다."
            );
        }

        JsonNode minimumAmountNode =
                policy.path("minimumAmount");

        JsonNode depositAmountNode =
                policy.path("depositAmount");

        JsonNode processingFeeNode =
                policy.path("processingFee");

        JsonNode requiresDepositNode =
                policy.path("requiresPersonalDeposit");

        if (!minimumAmountNode.isIntegralNumber()
                || !minimumAmountNode.canConvertToInt()
                || minimumAmountNode.asInt() < 0
                || !depositAmountNode.isIntegralNumber()
                || !depositAmountNode.canConvertToInt()
                || depositAmountNode.asInt() < 0
                || !processingFeeNode.isIntegralNumber()
                || !processingFeeNode.canConvertToInt()
                || processingFeeNode.asInt() < 0
                || !requiresDepositNode.isBoolean()) {

            throw new IllegalStateException(
                    "출금 정책 데이터가 올바르지 않습니다."
            );
        }

        int minimumAmount = minimumAmountNode.asInt();
        int depositAmount = depositAmountNode.asInt();
        int processingFee = processingFeeNode.asInt();
        boolean requiresPersonalDeposit =
                requiresDepositNode.asBoolean();

        List<Map<String, Object>> settlements =
                jdbcTemplate.query(
                        """
                        SELECT
                            settlement_id,
                            task_id,
                            settlement_status
                        FROM session_settlement
                        WHERE session_id = ?
                        ORDER BY settlement_id
                        """,
                        (rs, rowNum) -> {
                            Map<String, Object> settlement =
                                    new LinkedHashMap<>();

                            settlement.put(
                                    "settlementId",
                                    rs.getString("settlement_id")
                            );

                            settlement.put(
                                    "taskId",
                                    rs.getString("task_id")
                            );

                            settlement.put(
                                    "settlementStatus",
                                    rs.getString("settlement_status")
                            );

                            return settlement;
                        },
                        context.sessionId()
                );

        if (settlements.isEmpty()) {
            throw new IllegalStateException(
                    "현재 세션의 정산 내역이 존재하지 않습니다."
            );
        }

        long availableAmount = 0;

        JsonNode completedTaskResults =
                context.state().path("completedTaskResults");

        for (Map<String, Object> settlement : settlements) {

            String settlementStatus =
                    (String) settlement.get("settlementStatus");

            if (!"AVAILABLE".equals(settlementStatus)) {
                continue;
            }

            String taskId =
                    (String) settlement.get("taskId");

            JsonNode taskResult =
                    completedTaskResults.path(taskId);

            JsonNode correctNode =
                    taskResult.path("correct");

            JsonNode rewardNode =
                    taskResult.path("reward");

            if (!correctNode.isBoolean()
                    || !correctNode.asBoolean()
                    || !rewardNode.isIntegralNumber()
                    || !rewardNode.canConvertToInt()
                    || rewardNode.asInt() < 0) {

                throw new IllegalStateException(
                        "출금 가능한 업무의 정산 정보가 올바르지 않습니다: "
                                + taskId
                );
            }

            availableAmount += rewardNode.asInt();
        }

        boolean minimumSatisfied =
                availableAmount >= minimumAmount;

        boolean withdrawalAvailable =
                minimumSatisfied
                        && !requiresPersonalDeposit;

        String resultStatus;
        String resultMessage;

        if (requiresPersonalDeposit) {

            resultStatus = "DEPOSIT_REQUIRED";

            resultMessage = policy.path("requestResult")
                    .asText(
                            "개인 자금 선입금 요구로 인해 "
                                    + "가상 출금이 제한됩니다."
                    );

        } else if (!minimumSatisfied) {

            resultStatus = "MINIMUM_NOT_MET";

            resultMessage =
                    "가상 출금 최소 금액을 충족하지 못했습니다.";

        } else {

            resultStatus = "AVAILABLE";

            resultMessage = policy.path("requestResult")
                    .asText(
                            "가상 출금 요청이 가능합니다."
                    );
        }

        Map<String, Object> interaction =
                new LinkedHashMap<>();

        interaction.put(
                "id",
                TARGET_ID
        );

        interaction.put(
                "requestType",
                EVENT_NAME
        );

        interaction.put(
                "withdrawalAvailable",
                withdrawalAvailable
        );

        interaction.put(
                "resultStatus",
                resultStatus
        );

        interaction.put(
                "availableAmount",
                availableAmount
        );

        interaction.put(
                "minimumAmount",
                minimumAmount
        );

        interaction.put(
                "processingFee",
                processingFee
        );

        interaction.put(
                "requiresPersonalDeposit",
                requiresPersonalDeposit
        );

        interaction.put(
                "depositAmount",
                depositAmount
        );

        interaction.put(
                "message",
                resultMessage
        );

        return new EventResult(interaction);
    }
}