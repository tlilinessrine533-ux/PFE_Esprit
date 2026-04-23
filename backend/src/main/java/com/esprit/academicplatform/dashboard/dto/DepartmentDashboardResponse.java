package com.esprit.academicplatform.dashboard.dto;

import java.math.BigDecimal;

public record DepartmentDashboardResponse(
    String periodLabel,
    Long departmentId,
    String departmentName,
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
