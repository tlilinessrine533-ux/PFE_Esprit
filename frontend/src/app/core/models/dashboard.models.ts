export interface PersonalDashboardResponse {
  periodLabel: string;
  userId: number;
  teacherName: string;
  departmentName: string | null;
  totalTeachingActivities: number;
  totalPlannedHours: number;
  totalCompletedHours: number;
  teachingHourGap: number;
  totalTeachingPerformancePoints: number;
  facultyTeachingPointsMax: number;
  facultyTeachingPointsAverage: number;
  facultyTeachingPointsMin: number;
  facultyTeacherComparisonCount: number;
  totalSupervisions: number;
  totalPfe: number;
  totalSupportedSupervisions: number;
  totalResearchActivities: number;
  totalArticles: number;
  totalIndexedResearch: number;
  totalSubmittedActivities: number;
  totalValidatedActivities: number;
  totalRejectedActivities: number;
  totalGeneratedReports: number;
}

export interface DepartmentDashboardResponse {
  periodLabel: string;
  departmentId: number;
  departmentName: string;
  totalUsers: number;
  totalTeachers: number;
  totalTeachingActivities: number;
  totalCompletedHours: number;
  totalTeachingPerformancePoints: number;
  totalSupervisions: number;
  totalPfe: number;
  totalResearchActivities: number;
  totalSubmittedActivities: number;
  totalValidatedActivities: number;
  totalRejectedActivities: number;
  totalGeneratedReports: number;
}

export interface GlobalDashboardResponse {
  periodLabel: string;
  totalDepartments: number;
  totalUsers: number;
  totalTeachers: number;
  totalTeachingActivities: number;
  totalCompletedHours: number;
  totalTeachingPerformancePoints: number;
  totalSupervisions: number;
  totalPfe: number;
  totalResearchActivities: number;
  totalSubmittedActivities: number;
  totalValidatedActivities: number;
  totalRejectedActivities: number;
  totalGeneratedReports: number;
}
