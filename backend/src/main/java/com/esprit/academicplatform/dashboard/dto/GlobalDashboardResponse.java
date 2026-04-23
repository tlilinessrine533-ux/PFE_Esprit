package com.esprit.academicplatform.dashboard.dto;

import java.math.BigDecimal;

public record GlobalDashboardResponse(
    String periodLabel,
    long totalDepartments,
    long totalUsers,
    long totalTeachers,
    long totalTeachingActivities,
    BigDecimal totalCompletedHours,
    BigDecimal totalTeachingPerformancePoints,
    long totalSupervisions,
    long totalPfe,
    long totalResearchActivities,
    long totalSubmittedActivities,
    long totalValidatedActivities,
    long totalRejectedActivities,
    long totalGeneratedReports
) {
}
