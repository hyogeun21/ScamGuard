package com.scamguard.backend.event.scenario;

import com.scamguard.backend.event.*;
import com.scamguard.backend.session.ScenarioMaterials;
import org.springframework.stereotype.Component;

@Component
public class InvestmentEventHandler implements EventHandler {
    @Override
    public boolean supports(String scenarioId, String eventName) {
        return "INV".equals(scenarioId) && ScenarioMaterials.supports(scenarioId, eventName);
    }

    @Override
    public EventResult handle(EventContext context) {
        return new EventResult(ScenarioMaterials.open(context));
    }
}
