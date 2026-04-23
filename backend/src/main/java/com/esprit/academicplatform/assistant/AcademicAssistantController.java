package com.esprit.academicplatform.assistant;

import com.esprit.academicplatform.assistant.dto.AssistantChatRequest;
import com.esprit.academicplatform.assistant.dto.AssistantChatResponse;
import jakarta.validation.Valid;
import java.security.Principal;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/assistant")
@RequiredArgsConstructor
public class AcademicAssistantController {

    private final AcademicAssistantService academicAssistantService;

    @PostMapping("/chat")
    public AssistantChatResponse chat(@Valid @RequestBody AssistantChatRequest request, Principal principal) {
        return academicAssistantService.chat(principal.getName(), request);
    }
}

