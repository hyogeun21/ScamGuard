package com.scamguard.backend.session;

import java.util.Locale;
import java.util.Map;
import java.util.List;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/sessions/{sessionId}")
public class InvestigationController {
    private final InvestigationService investigations;

    public InvestigationController(InvestigationService investigations) {
        this.investigations = investigations;
    }

    @GetMapping("/questions")
    public List<InvestigationService.Question> questions(@PathVariable UUID sessionId,
                                                        @RequestParam String messageId) {
        return investigations.questions(sessionId, messageId);
    }

    @GetMapping("/state")
    public Map<String,Object> state(@PathVariable UUID sessionId) {
        return investigations.state(sessionId);
    }

    @GetMapping("/computer-pages")
    public List<InvestigationService.Page> pages(@PathVariable UUID sessionId,
            @RequestParam(required = false) String menu, @RequestParam(defaultValue = "") String q) {
        return investigations.pages(sessionId).stream()
                .filter(p -> menu == null || menu.equals(p.menuId()))
                .filter(p -> p.title().toLowerCase(Locale.ROOT).contains(q.toLowerCase(Locale.ROOT)))
                .toList();
    }

    @GetMapping("/phone-inquiries")
    public List<InvestigationService.PhoneContact> phoneInquiries(@PathVariable UUID sessionId) {
        return investigations.phoneInquiries(sessionId);
    }

    @GetMapping("/work-tasks")
    public List<InvestigationService.WorkTask> workTasks(@PathVariable UUID sessionId) {
        return investigations.workTasks(sessionId);
    }
}
