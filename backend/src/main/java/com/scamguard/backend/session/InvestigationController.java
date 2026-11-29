package com.scamguard.backend.session;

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

    @GetMapping("/computer-pages")
    public List<InvestigationService.Page> pages(@PathVariable UUID sessionId) {
        return investigations.pages(sessionId);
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
