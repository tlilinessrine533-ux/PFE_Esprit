export interface AcademicYearPerformanceSnapshot {
  periodLabel: string;
  totalActivities: number;
  totalTeachingActivities: number;
  totalSupervisions: number;
  totalResearchActivities: number;
  totalEventActivities: number;
  totalExamSurveillanceActivities: number;
  totalResponsibilityActivities: number;
  totalPartnershipActivities: number;
  teachingPerformancePoints: number;
  generalScore: number;
}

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
  totalEventActivities: number;
  totalExamSurveillanceActivities: number;
  totalResponsibilityActivities: number;
  totalPartnershipActivities: number;
  teachingActivitiesPermanentTeachers: number;
  teachingActivitiesVacataireTeachers: number;
  academicSupervisionsCount: number;
  jurySupervisionsCount: number;
  supervisionBalanceGap: number;
  colleagueSupervisionsCount: number;
  colleagueResearchActivitiesCount: number;
  colleagueEventActivitiesCount: number;
  colleagueExamSurveillanceActivitiesCount: number;
  colleagueResponsibilityActivitiesCount: number;
  colleaguePartnershipActivitiesCount: number;
  taughtGroupsSemesterS1: number;
  taughtGroupsSemesterS2: number;
  surveillancesSemesterS1: number;
  surveillancesSemesterS2: number;
  surveillanceBalanceGap: number;
  currentGeneralScore: number;
  historicalGeneralScoreMax: number;
  historicalGeneralScoreAverage: number;
  historicalGeneralScoreMin: number;
  availableAcademicYears: string[];
  yearlyPerformance: AcademicYearPerformanceSnapshot[];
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
