package com.esprit.academicplatform.assistant.dto;

import java.util.List;

public record AssistantChatResponse(
    String role,
    String language,
    String periodLabel,
    String summary,
    String analysis,
    List<String> recommendations,
    List<String> risks,
    List<String> evidence,
    List<AssistantSuggestedAction> suggestedActions,
    String formattedAnswer
) {
}

