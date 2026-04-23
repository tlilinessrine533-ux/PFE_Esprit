package com.esprit.academicplatform.dashboard.dto;

import java.math.BigDecimal;

public record PersonalDashboardResponse(
    String periodLabel,
    Long userId,
    String teacherName,
    String departmentName,
    long totalTeachingActivities,
    BigDecimal totalPlannedHours,
    BigDecimal totalCompletedHours,
    BigDecimal teachingHourGap,
    BigDecimal totalTeachingPerformancePoints,
    BigDecimal facultyTeachingPointsMax,
    BigDecimal facultyTeachingPointsAverage,
    BigDecimal facultyTeachingPointsMin,
    long facultyTeacherComparisonCount,
    long totalSupervisions,
    long totalPfe,
    long totalSupportedSupervisions,
    long totalResearchActivities,
    long totalArticles,
    long totalIndexedResearch,
    long totalSubmittedActivities,
    long totalValidatedActivities,
    long totalRejectedActivities,
    long totalGeneratedReports
) {
}
