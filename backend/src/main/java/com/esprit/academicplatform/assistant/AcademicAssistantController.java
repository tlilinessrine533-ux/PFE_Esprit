package com.esprit.academicplatform.assistant;

import com.esprit.academicplatform.assistant.dto.AssistantChatRequest;
import com.esprit.academicplatform.assistant.dto.AssistantChatResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/assistant")
@RequiredArgsConstructor
public class AcademicAssistantController {

    private final AcademicAssistantService academicAssistantService;

    @PostMapping("/chat")
    public AssistantChatResponse chat(@Valid @RequestBody AssistantChatRequest request) {
        return academicAssistantService.chat("enseignant@esprit.tn", request);
    }
}