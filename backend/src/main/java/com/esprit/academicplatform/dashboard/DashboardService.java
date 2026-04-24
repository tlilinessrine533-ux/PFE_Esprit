package com.esprit.academicplatform.dashboard;

import com.esprit.academicplatform.activity.Activity;
import com.esprit.academicplatform.activity.EventActivity;
import com.esprit.academicplatform.activity.EventActivityRepository;
import com.esprit.academicplatform.activity.ExamSurveillanceActivity;
import com.esprit.academicplatform.activity.ExamSurveillanceActivityRepository;
import com.esprit.academicplatform.activity.ResearchActivity;
import com.esprit.academicplatform.activity.ResearchActivityRepository;
import com.esprit.academicplatform.activity.ResponsibilityActivity;
import com.esprit.academicplatform.activity.ResponsibilityActivityRepository;
import com.esprit.academicplatform.activity.SupervisionActivity;
import com.esprit.academicplatform.activity.SupervisionActivityRepository;
import com.esprit.academicplatform.activity.TeachingActivity;
import com.esprit.academicplatform.activity.TeachingActivityRepository;
import com.esprit.academicplatform.activity.TeachingPerformanceCalculator;
import com.esprit.academicplatform.common.enums.ActivityStatus;
import com.esprit.academicplatform.common.enums.PublicationType;
import com.esprit.academicplatform.common.enums.RoleType;
import com.esprit.academicplatform.common.enums.SemesterType;
import com.esprit.academicplatform.common.enums.StatutEncadrement;
import com.esprit.academicplatform.common.enums.SupervisionType;
import com.esprit.academicplatform.common.enums.TeacherType;
import com.esprit.academicplatform.dashboard.dto.AcademicYearPerformanceSnapshot;
import com.esprit.academicplatform.dashboard.dto.DepartmentDashboardResponse;
import com.esprit.academicplatform.dashboard.dto.GlobalDashboardResponse;
import com.esprit.academicplatform.dashboard.dto.PersonalDashboardResponse;
import com.esprit.academicplatform.department.Department;
import com.esprit.academicplatform.department.DepartmentRepository;
import com.esprit.academicplatform.reporting.Report;
import com.esprit.academicplatform.reporting.ReportRepository;
import com.esprit.academicplatform.user.User;
import com.esprit.academicplatform.user.UserRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

@Service
@RequiredArgsConstructor
public class DashboardService {

    private static final Logger log = LoggerFactory.getLogger(DashboardService.class);

    private final UserRepository userRepository;
    private final DepartmentRepository departmentRepository;
    private final TeachingActivityRepository teachingActivityRepository;
    private final TeachingPerformanceCalculator teachingPerformanceCalculator;
    private final SupervisionActivityRepository supervisionActivityRepository;
    private final ResearchActivityRepository researchActivityRepository;
    private final EventActivityRepository eventActivityRepository;
    private final ExamSurveillanceActivityRepository examSurveillanceActivityRepository;
    private final ResponsibilityActivityRepository responsibilityActivityRepository;
    private final ReportRepository reportRepository;

    @Transactional(readOnly = true)
    public PersonalDashboardResponse getPersonalDashboard(String currentUserEmail, String periodLabel) {
        User currentUser = findCurrentUser(currentUserEmail);

        if (currentUser.getRole() != RoleType.ENSEIGNANT && currentUser.getRole() != RoleType.CHEF_DEPARTEMENT) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Acces reserve au tableau de bord personnel");
        }

        String resolvedPeriodLabel = resolvePeriodLabel(periodLabel);

        List<TeachingActivity> teachings = safeList(
            () -> getTeachingsForUser(currentUser.getId(), resolvedPeriodLabel),
            "teachings-for-user"
        );
        List<SupervisionActivity> supervisions = safeList(
            () -> getSupervisionsForUser(currentUser.getId(), resolvedPeriodLabel),
            "supervisions-for-user"
        );
        List<ResearchActivity> researches = safeList(
            () -> getResearchesForUser(currentUser.getId(), resolvedPeriodLabel),
            "researches-for-user"
        );
        List<EventActivity> events = safeList(
            () -> getEventsForUser(currentUser.getId(), resolvedPeriodLabel),
            "events-for-user"
        );
        List<ExamSurveillanceActivity> surveillances = safeList(
            () -> getExamSurveillancesForUser(currentUser.getId(), resolvedPeriodLabel),
            "exam-surveillances-for-user"
        );
        List<ResponsibilityActivity> responsibilities = safeList(
            () -> getResponsibilitiesForUser(currentUser.getId(), resolvedPeriodLabel),
            "responsibilities-for-user"
        );
        List<Report> reports = safeList(
            () -> reportRepository.findByGeneratedByIdOrTargetUserIdOrderByGeneratedAtDesc(currentUser.getId(), currentUser.getId())
                .stream()
                .filter(report -> matchesPeriod(report.getPeriodLabel(), resolvedPeriodLabel))
                .toList(),
            "reports-for-user"
        );

        BigDecimal totalPlannedHours = teachings.stream()
            .map(item -> nullSafe(item.getPlannedHours()))
            .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal totalCompletedHours = teachings.stream()
            .map(item -> nullSafe(item.getCompletedHours()))
            .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal totalTeachingPerformancePoints = teachings.stream()
            .map(this::calculateDeclaredPointsSafely)
            .reduce(BigDecimal.ZERO, BigDecimal::add);

        TeacherPointsComparisonStats teacherPointsComparison = safeTeacherPointsComparison(resolvedPeriodLabel);

        long totalSubmittedActivities = countActivitiesWithStatus(
            ActivityStatus.SOUMISE,
            teachings,
            supervisions,
            researches,
            events,
            surveillances,
            responsibilities
        );
        long totalValidatedActivities = countValidatedActivities(
            teachings,
            supervisions,
            researches,
            events,
            surveillances,
            responsibilities
        );
        long totalRejectedActivities = countActivitiesWithStatus(
            ActivityStatus.REJETEE,
            teachings,
            supervisions,
            researches,
            events,
            surveillances,
            responsibilities
        );

        long totalPartnershipActivities = countPartnershipActivities(teachings);

        long academicSupervisionsCount = supervisions.stream()
            .filter(this::isAcademicSupervision)
            .count();
        long jurySupervisionsCount = supervisions.stream()
            .filter(this::isJurySupervision)
            .count();
        long supervisionBalanceGap = Math.abs(academicSupervisionsCount - jurySupervisionsCount);

        SemesterCounts taughtGroups = calculateTaughtGroupsBySemester(teachings);
        SemesterCounts surveillanceCounts = calculateSurveillancesBySemester(surveillances);
        long surveillanceBalanceGap = Math.abs(taughtGroups.s1Count() - surveillanceCounts.s1Count())
            + Math.abs(taughtGroups.s2Count() - surveillanceCounts.s2Count());

        List<TeachingActivity> facultyTeachings = safeList(
            () -> getTeachings(resolvedPeriodLabel),
            "teachings-for-faculty-period"
        );
        List<SupervisionActivity> facultySupervisions = safeList(
            () -> getSupervisions(resolvedPeriodLabel),
            "supervisions-for-faculty-period"
        );
        List<ResearchActivity> facultyResearches = safeList(
            () -> getResearches(resolvedPeriodLabel),
            "researches-for-faculty-period"
        );
        List<EventActivity> facultyEvents = safeList(
            () -> getEvents(resolvedPeriodLabel),
            "events-for-faculty-period"
        );
        List<ExamSurveillanceActivity> facultySurveillances = safeList(
            () -> getExamSurveillances(resolvedPeriodLabel),
            "surveillances-for-faculty-period"
        );
        List<ResponsibilityActivity> facultyResponsibilities = safeList(
            () -> getResponsibilities(resolvedPeriodLabel),
            "responsibilities-for-faculty-period"
        );

        long teachingActivitiesPermanentTeachers = facultyTeachings.stream()
            .filter(this::isCourseDeclaration)
            .filter(activity -> resolveTeacherType(activity.getUser()) == TeacherType.PERMANENT)
            .count();
        long teachingActivitiesVacataireTeachers = facultyTeachings.stream()
            .filter(this::isCourseDeclaration)
            .filter(activity -> resolveTeacherType(activity.getUser()) == TeacherType.VACATAIRE)
            .count();

        Set<Long> colleagueTeacherIds = getColleagueTeacherIds(currentUser.getId());

        long colleagueSupervisionsCount = countActivitiesByTeacherIds(facultySupervisions, colleagueTeacherIds);
        long colleagueResearchActivitiesCount = countActivitiesByTeacherIds(facultyResearches, colleagueTeacherIds);
        long colleagueEventActivitiesCount = countActivitiesByTeacherIds(facultyEvents, colleagueTeacherIds);
        long colleagueExamSurveillanceActivitiesCount = countActivitiesByTeacherIds(facultySurveillances, colleagueTeacherIds);
        long colleagueResponsibilityActivitiesCount = countActivitiesByTeacherIds(facultyResponsibilities, colleagueTeacherIds);
        long colleaguePartnershipActivitiesCount = countPartnershipActivitiesByTeacherIds(facultyTeachings, colleagueTeacherIds);

        List<AcademicYearPerformanceSnapshot> yearlyPerformance = buildYearlyPerformanceHistory(
            currentUser.getId(),
            resolvedPeriodLabel
        );

        GeneralScoreRange historicalGeneralScoreRange = calculateGeneralScoreRange(yearlyPerformance);
        BigDecimal currentGeneralScore = yearlyPerformance.stream()
            .filter(item -> resolvedPeriodLabel.equals(item.periodLabel()))
            .findFirst()
            .map(AcademicYearPerformanceSnapshot::generalScore)
            .orElseGet(this::zero);

        List<String> availableAcademicYears = yearlyPerformance.stream()
            .map(AcademicYearPerformanceSnapshot::periodLabel)
            .toList();

        return new PersonalDashboardResponse(
            resolvedPeriodLabel,
            currentUser.getId(),
            currentUser.getFirstName() + " " + currentUser.getLastName(),
            currentUser.getDepartment() != null ? currentUser.getDepartment().getName() : null,
            teachings.size(),
            totalPlannedHours,
            totalCompletedHours,
            totalCompletedHours.subtract(totalPlannedHours),
            totalTeachingPerformancePoints,
            teacherPointsComparison.maxPoints(),
            teacherPointsComparison.averagePoints(),
            teacherPointsComparison.minPoints(),
            teacherPointsComparison.teacherCount(),
            supervisions.size(),
            supervisions.stream().filter(item -> item != null && isPfeSupervisionType(item.getSupervisionType())).count(),
            supervisions.stream().filter(item -> item != null && item.getSupervisionStatus() == StatutEncadrement.SOUTENU).count(),
            researches.size(),
            researches.stream().filter(item ->
                item != null
                    && (item.getPublicationType() == PublicationType.ARTICLE
                    || item.getPublicationType() == PublicationType.PUBLICATION_ARTICLE
                )
            ).count(),
            researches.stream().filter(item -> item != null && StringUtils.hasText(item.getIndexingName())).count(),
            totalSubmittedActivities,
            totalValidatedActivities,
            totalRejectedActivities,
            reports.size(),
            events.size(),
            surveillances.size(),
            responsibilities.size(),
            totalPartnershipActivities,
            teachingActivitiesPermanentTeachers,
            teachingActivitiesVacataireTeachers,
            academicSupervisionsCount,
            jurySupervisionsCount,
            supervisionBalanceGap,
            colleagueSupervisionsCount,
            colleagueResearchActivitiesCount,
            colleagueEventActivitiesCount,
            colleagueExamSurveillanceActivitiesCount,
            colleagueResponsibilityActivitiesCount,
            colleaguePartnershipActivitiesCount,
            taughtGroups.s1Count(),
            taughtGroups.s2Count(),
            surveillanceCounts.s1Count(),
            surveillanceCounts.s2Count(),
            surveillanceBalanceGap,
            currentGeneralScore,
            historicalGeneralScoreRange.max(),
            historicalGeneralScoreRange.average(),
            historicalGeneralScoreRange.min(),
            availableAcademicYears,
            yearlyPerformance
        );
    }

    @Transactional(readOnly = true)
    public DepartmentDashboardResponse getDepartmentDashboard(String currentUserEmail, String periodLabel, Long departmentId) {
        User currentUser = findCurrentUser(currentUserEmail);

        if (currentUser.getRole() != RoleType.CHEF_DEPARTEMENT) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Acces reserve au tableau de bord departemental");
        }

        String resolvedPeriodLabel = resolvePeriodLabel(periodLabel);
        Department department = resolveDepartmentForDashboard(currentUser, departmentId);
        Long resolvedDepartmentId = department.getId();

        List<User> departmentUsers = userRepository.findAll()
            .stream()
            .filter(user -> user.getDepartment() != null && resolvedDepartmentId.equals(user.getDepartment().getId()))
            .toList();

        List<TeachingActivity> teachings = safeList(
            () -> getTeachingsForDepartment(resolvedDepartmentId, resolvedPeriodLabel),
            "teachings-for-department"
        );
        List<SupervisionActivity> supervisions = safeList(
            () -> getSupervisionsForDepartment(resolvedDepartmentId, resolvedPeriodLabel),
            "supervisions-for-department"
        );
        List<ResearchActivity> researches = safeList(
            () -> getResearchesForDepartment(resolvedDepartmentId, resolvedPeriodLabel),
            "researches-for-department"
        );
        List<Report> reports = safeList(
            () -> reportRepository.findAllByOrderByGeneratedAtDesc()
                .stream()
                .filter(report -> matchesPeriod(report.getPeriodLabel(), resolvedPeriodLabel))
                .filter(report -> report.getTargetUser() != null
                    && report.getTargetUser().getDepartment() != null
                    && resolvedDepartmentId.equals(report.getTargetUser().getDepartment().getId()))
                .toList(),
            "reports-for-department"
        );

        BigDecimal totalCompletedHours = teachings.stream()
            .map(item -> nullSafe(item.getCompletedHours()))
            .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal totalTeachingPerformancePoints = teachings.stream()
            .map(this::calculateApprovedPointsSafely)
            .reduce(BigDecimal.ZERO, BigDecimal::add);

        return new DepartmentDashboardResponse(
            resolvedPeriodLabel,
            department.getId(),
            department.getName(),
            departmentUsers.size(),
            departmentUsers.stream().filter(user -> user.getRole() == RoleType.ENSEIGNANT).count(),
            teachings.size(),
            totalCompletedHours,
            totalTeachingPerformancePoints,
            supervisions.size(),
            supervisions.stream().filter(item -> item != null && isPfeSupervisionType(item.getSupervisionType())).count(),
            researches.size(),
            countSubmitted(teachings, supervisions, researches),
            countValidated(teachings, supervisions, researches),
            countRejected(teachings, supervisions, researches),
            reports.size()
        );
    }

    @Transactional(readOnly = true)
    public GlobalDashboardResponse getGlobalDashboard(String currentUserEmail, String periodLabel) {
        User currentUser = findCurrentUser(currentUserEmail);

        if (currentUser.getRole() != RoleType.ADMINISTRATION) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Acces reserve au tableau de bord global");
        }

        String resolvedPeriodLabel = resolvePeriodLabel(periodLabel);

        List<User> users = userRepository.findAll();
        List<TeachingActivity> teachings = safeList(
            () -> getTeachings(resolvedPeriodLabel),
            "teachings-global"
        );
        List<SupervisionActivity> supervisions = safeList(
            () -> getSupervisions(resolvedPeriodLabel),
            "supervisions-global"
        );
        List<ResearchActivity> researches = safeList(
            () -> getResearches(resolvedPeriodLabel),
            "researches-global"
        );
        List<Report> reports = safeList(
            () -> reportRepository.findAllByOrderByGeneratedAtDesc()
                .stream()
                .filter(report -> matchesPeriod(report.getPeriodLabel(), resolvedPeriodLabel))
                .toList(),
            "reports-global"
        );

        BigDecimal totalCompletedHours = teachings.stream()
            .map(item -> nullSafe(item.getCompletedHours()))
            .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal totalTeachingPerformancePoints = teachings.stream()
            .map(this::calculateApprovedPointsSafely)
            .reduce(BigDecimal.ZERO, BigDecimal::add);

        return new GlobalDashboardResponse(
            resolvedPeriodLabel,
            departmentRepository.findAll().size(),
            users.size(),
            users.stream().filter(user -> user.getRole() == RoleType.ENSEIGNANT).count(),
            teachings.size(),
            totalCompletedHours,
            totalTeachingPerformancePoints,
            supervisions.size(),
            supervisions.stream().filter(item -> item != null && isPfeSupervisionType(item.getSupervisionType())).count(),
            researches.size(),
            countSubmitted(teachings, supervisions, researches),
            countValidated(teachings, supervisions, researches),
            countRejected(teachings, supervisions, researches),
            reports.size()
        );
    }

    private User findCurrentUser(String email) {
        return userRepository.findByEmail(email)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Utilisateur non authentifie"));
    }

    private Department resolveDepartmentForDashboard(User currentUser, Long departmentId) {
        if (currentUser.getRole() != RoleType.CHEF_DEPARTEMENT) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Acces reserve au tableau de bord departemental");
        }

        if (currentUser.getDepartment() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Aucun departement associe a ce chef");
        }

        return currentUser.getDepartment();
    }

    private List<TeachingActivity> getTeachingsForUser(Long userId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? teachingActivityRepository.findByUserIdAndAcademicYearOrderByCreatedAtDesc(userId, periodLabel)
            : teachingActivityRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    private List<SupervisionActivity> getSupervisionsForUser(Long userId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? supervisionActivityRepository.findByUserIdAndAcademicYearOrderByCreatedAtDesc(userId, periodLabel)
            : supervisionActivityRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    private List<ResearchActivity> getResearchesForUser(Long userId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? researchActivityRepository.findByUserIdAndAcademicYearOrderByCreatedAtDesc(userId, periodLabel)
            : researchActivityRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    private List<EventActivity> getEventsForUser(Long userId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? eventActivityRepository.findByUserIdAndAcademicYearOrderByCreatedAtDesc(userId, periodLabel)
            : eventActivityRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    private List<ExamSurveillanceActivity> getExamSurveillancesForUser(Long userId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? examSurveillanceActivityRepository.findByUserIdAndAcademicYearOrderByCreatedAtDesc(userId, periodLabel)
            : examSurveillanceActivityRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    private List<ResponsibilityActivity> getResponsibilitiesForUser(Long userId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? responsibilityActivityRepository.findByUserIdAndAcademicYearOrderByCreatedAtDesc(userId, periodLabel)
            : responsibilityActivityRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    private List<TeachingActivity> getTeachingsForDepartment(Long departmentId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? teachingActivityRepository.findByUserDepartmentIdAndAcademicYearOrderByCreatedAtDesc(departmentId, periodLabel)
            : teachingActivityRepository.findByUserDepartmentIdOrderByCreatedAtDesc(departmentId);
    }

    private List<SupervisionActivity> getSupervisionsForDepartment(Long departmentId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? supervisionActivityRepository.findByUserDepartmentIdAndAcademicYearOrderByCreatedAtDesc(departmentId, periodLabel)
            : supervisionActivityRepository.findByUserDepartmentIdOrderByCreatedAtDesc(departmentId);
    }

    private List<ResearchActivity> getResearchesForDepartment(Long departmentId, String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? researchActivityRepository.findByUserDepartmentIdAndAcademicYearOrderByCreatedAtDesc(departmentId, periodLabel)
            : researchActivityRepository.findByUserDepartmentIdOrderByCreatedAtDesc(departmentId);
    }

    private List<TeachingActivity> getTeachings(String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? teachingActivityRepository.findByAcademicYearOrderByCreatedAtDesc(periodLabel)
            : teachingActivityRepository.findAllByOrderByCreatedAtDesc();
    }

    private List<SupervisionActivity> getSupervisions(String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? supervisionActivityRepository.findByAcademicYearOrderByCreatedAtDesc(periodLabel)
            : supervisionActivityRepository.findAllByOrderByCreatedAtDesc();
    }

    private List<ResearchActivity> getResearches(String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? researchActivityRepository.findByAcademicYearOrderByCreatedAtDesc(periodLabel)
            : researchActivityRepository.findAllByOrderByCreatedAtDesc();
    }

    private List<EventActivity> getEvents(String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? eventActivityRepository.findByAcademicYearOrderByCreatedAtDesc(periodLabel)
            : eventActivityRepository.findAllByOrderByCreatedAtDesc();
    }

    private List<ExamSurveillanceActivity> getExamSurveillances(String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? examSurveillanceActivityRepository.findByAcademicYearOrderByCreatedAtDesc(periodLabel)
            : examSurveillanceActivityRepository.findAllByOrderByCreatedAtDesc();
    }

    private List<ResponsibilityActivity> getResponsibilities(String periodLabel) {
        return StringUtils.hasText(periodLabel)
            ? responsibilityActivityRepository.findByAcademicYearOrderByCreatedAtDesc(periodLabel)
            : responsibilityActivityRepository.findAllByOrderByCreatedAtDesc();
    }

    private boolean matchesPeriod(String reportPeriod, String requestedPeriod) {
        if (!StringUtils.hasText(requestedPeriod)) {
            return true;
        }
        return requestedPeriod.equals(reportPeriod);
    }

    private long countSubmitted(List<TeachingActivity> teachings, List<SupervisionActivity> supervisions, List<ResearchActivity> researches) {
        return countActivitiesWithStatus(ActivityStatus.SOUMISE, teachings, supervisions, researches);
    }

    private long countValidated(List<TeachingActivity> teachings, List<SupervisionActivity> supervisions, List<ResearchActivity> researches) {
        return countValidatedActivities(teachings, supervisions, researches);
    }

    private long countRejected(List<TeachingActivity> teachings, List<SupervisionActivity> supervisions, List<ResearchActivity> researches) {
        return countActivitiesWithStatus(ActivityStatus.REJETEE, teachings, supervisions, researches);
    }

    @SafeVarargs
    private final long countActivitiesWithStatus(ActivityStatus status, List<? extends Activity>... activityGroups) {
        long total = 0;
        for (List<? extends Activity> activities : activityGroups) {
            total += activities.stream()
                .filter(activity -> activity != null && activity.getStatus() == status)
                .count();
        }
        return total;
    }

    @SafeVarargs
    private final long countValidatedActivities(List<? extends Activity>... activityGroups) {
        long total = 0;
        for (List<? extends Activity> activities : activityGroups) {
            total += activities.stream()
                .filter(activity -> activity != null && (activity.getStatus() == ActivityStatus.VALIDEE_DEPARTEMENT
                    || activity.getStatus() == ActivityStatus.VALIDEE_FINALE))
                .count();
        }
        return total;
    }

    private boolean isPfeSupervisionType(SupervisionType supervisionType) {
        if (supervisionType == null) {
            return false;
        }

        return supervisionType.name().startsWith("PFE");
    }

    private SupervisionType normalizeSupervisionType(SupervisionType supervisionType) {
        if (supervisionType == null) {
            return SupervisionType.PFE_ENCADREMENT_ACADEMIQUE;
        }

        return switch (supervisionType) {
            case PFE, THESE -> SupervisionType.PFE_ENCADREMENT_ACADEMIQUE;
            case MEMOIRE, STAGE -> SupervisionType.PI;
            default -> supervisionType;
        };
    }

    private boolean isAcademicSupervision(SupervisionActivity activity) {
        if (activity == null) {
            return false;
        }

        return normalizeSupervisionType(activity.getSupervisionType()) == SupervisionType.PFE_ENCADREMENT_ACADEMIQUE;
    }

    private boolean isJurySupervision(SupervisionActivity activity) {
        if (activity == null) {
            return false;
        }

        SupervisionType type = normalizeSupervisionType(activity.getSupervisionType());
        return type == SupervisionType.PFE_RAPPORTEUR || type == SupervisionType.PFE_PRESIDENT_JURY;
    }

    private boolean isCourseDeclaration(TeachingActivity activity) {
        return activity != null && activity.getPartnershipDeclarationType() == null;
    }

    private long countPartnershipActivities(List<TeachingActivity> teachings) {
        return teachings.stream()
            .filter(activity -> activity != null && activity.getPartnershipDeclarationType() != null)
            .count();
    }

    private TeacherType resolveTeacherType(User user) {
        if (user == null) {
            return null;
        }
        return user.effectiveTeacherType();
    }

    private Set<Long> getColleagueTeacherIds(Long currentUserId) {
        return userRepository.findByRoleInAndIsActiveTrue(List.of(RoleType.ENSEIGNANT))
            .stream()
            .map(User::getId)
            .filter(id -> !Objects.equals(id, currentUserId))
            .collect(Collectors.toSet());
    }

    private long countActivitiesByTeacherIds(List<? extends Activity> activities, Set<Long> teacherIds) {
        if (teacherIds == null || teacherIds.isEmpty()) {
            return 0;
        }

        return activities.stream()
            .filter(activity -> activity != null
                && activity.getUser() != null
                && activity.getUser().getId() != null
                && teacherIds.contains(activity.getUser().getId()))
            .count();
    }

    private long countPartnershipActivitiesByTeacherIds(List<TeachingActivity> activities, Set<Long> teacherIds) {
        if (teacherIds == null || teacherIds.isEmpty()) {
            return 0;
        }

        return activities.stream()
            .filter(activity -> activity != null
                && activity.getPartnershipDeclarationType() != null
                && activity.getUser() != null
                && activity.getUser().getId() != null
                && teacherIds.contains(activity.getUser().getId()))
            .count();
    }

    private SemesterCounts calculateTaughtGroupsBySemester(List<TeachingActivity> teachings) {
        Set<String> s1Groups = new LinkedHashSet<>();
        Set<String> s2Groups = new LinkedHashSet<>();

        for (TeachingActivity activity : teachings) {
            if (!isCourseDeclaration(activity) || activity.getSemester() == null) {
                continue;
            }

            String groupKey = normalizeKey(activity.getProgramName()) + "|" + normalizeKey(activity.getClassName());
            if (activity.getSemester() == SemesterType.S1) {
                s1Groups.add(groupKey);
            } else if (activity.getSemester() == SemesterType.S2) {
                s2Groups.add(groupKey);
            } else if (activity.getSemester() == SemesterType.ANNUEL) {
                s1Groups.add(groupKey);
                s2Groups.add(groupKey);
            }
        }

        return new SemesterCounts(s1Groups.size(), s2Groups.size());
    }

    private SemesterCounts calculateSurveillancesBySemester(List<ExamSurveillanceActivity> surveillances) {
        long s1Count = 0;
        long s2Count = 0;

        for (ExamSurveillanceActivity activity : surveillances) {
            if (activity == null || activity.getSemester() == null) {
                continue;
            }

            if (activity.getSemester() == SemesterType.S1) {
                s1Count += 1;
            } else if (activity.getSemester() == SemesterType.S2) {
                s2Count += 1;
            } else if (activity.getSemester() == SemesterType.ANNUEL) {
                s1Count += 1;
                s2Count += 1;
            }
        }

        return new SemesterCounts(s1Count, s2Count);
    }

    private List<AcademicYearPerformanceSnapshot> buildYearlyPerformanceHistory(Long userId, String currentPeriodLabel) {
        List<TeachingActivity> allTeachings = safeList(
            () -> getTeachingsForUser(userId, null),
            "history-teachings-for-user"
        );
        List<SupervisionActivity> allSupervisions = safeList(
            () -> getSupervisionsForUser(userId, null),
            "history-supervisions-for-user"
        );
        List<ResearchActivity> allResearches = safeList(
            () -> getResearchesForUser(userId, null),
            "history-researches-for-user"
        );
        List<EventActivity> allEvents = safeList(
            () -> getEventsForUser(userId, null),
            "history-events-for-user"
        );
        List<ExamSurveillanceActivity> allSurveillances = safeList(
            () -> getExamSurveillancesForUser(userId, null),
            "history-surveillances-for-user"
        );
        List<ResponsibilityActivity> allResponsibilities = safeList(
            () -> getResponsibilitiesForUser(userId, null),
            "history-responsibilities-for-user"
        );

        Set<String> periods = new LinkedHashSet<>();
        appendAcademicYears(periods, allTeachings);
        appendAcademicYears(periods, allSupervisions);
        appendAcademicYears(periods, allResearches);
        appendAcademicYears(periods, allEvents);
        appendAcademicYears(periods, allSurveillances);
        appendAcademicYears(periods, allResponsibilities);

        if (periods.isEmpty() && StringUtils.hasText(currentPeriodLabel)) {
            periods.add(currentPeriodLabel);
        }

        if (StringUtils.hasText(currentPeriodLabel)) {
            periods.add(currentPeriodLabel);
        }

        List<String> orderedPeriods = periods.stream()
            .sorted(Comparator.comparingInt(this::periodSortKey).reversed().thenComparing(Comparator.reverseOrder()))
            .toList();

        List<AcademicYearPerformanceSnapshot> snapshots = new ArrayList<>();

        for (String period : orderedPeriods) {
            List<TeachingActivity> periodTeachings = allTeachings.stream()
                .filter(activity -> matchesActivityPeriod(activity, period))
                .toList();
            List<SupervisionActivity> periodSupervisions = allSupervisions.stream()
                .filter(activity -> matchesActivityPeriod(activity, period))
                .toList();
            List<ResearchActivity> periodResearches = allResearches.stream()
                .filter(activity -> matchesActivityPeriod(activity, period))
                .toList();
            List<EventActivity> periodEvents = allEvents.stream()
                .filter(activity -> matchesActivityPeriod(activity, period))
                .toList();
            List<ExamSurveillanceActivity> periodSurveillances = allSurveillances.stream()
                .filter(activity -> matchesActivityPeriod(activity, period))
                .toList();
            List<ResponsibilityActivity> periodResponsibilities = allResponsibilities.stream()
                .filter(activity -> matchesActivityPeriod(activity, period))
                .toList();

            long partnershipCount = countPartnershipActivities(periodTeachings);
            long teachingCount = periodTeachings.size();
            long supervisionCount = periodSupervisions.size();
            long researchCount = periodResearches.size();
            long eventCount = periodEvents.size();
            long surveillanceCount = periodSurveillances.size();
            long responsibilityCount = periodResponsibilities.size();
            long totalActivities = teachingCount + supervisionCount + researchCount + eventCount + surveillanceCount + responsibilityCount;

            BigDecimal teachingPoints = periodTeachings.stream()
                .map(this::calculateDeclaredPointsSafely)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

            BigDecimal generalScore = scaled(teachingPoints.add(BigDecimal.valueOf(totalActivities)));

            snapshots.add(new AcademicYearPerformanceSnapshot(
                period,
                totalActivities,
                teachingCount,
                supervisionCount,
                researchCount,
                eventCount,
                surveillanceCount,
                responsibilityCount,
                partnershipCount,
                scaled(teachingPoints),
                generalScore
            ));
        }

        return snapshots;
    }

    private GeneralScoreRange calculateGeneralScoreRange(List<AcademicYearPerformanceSnapshot> snapshots) {
        if (snapshots == null || snapshots.isEmpty()) {
            return new GeneralScoreRange(zero(), zero(), zero());
        }

        List<BigDecimal> scores = snapshots.stream()
            .map(AcademicYearPerformanceSnapshot::generalScore)
            .map(this::scaled)
            .toList();

        BigDecimal max = scores.stream().reduce(BigDecimal.ZERO, BigDecimal::max);
        BigDecimal min = scores.stream().reduce(max, BigDecimal::min);
        BigDecimal sum = scores.stream().reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal average = scaled(sum.divide(BigDecimal.valueOf(scores.size()), 2, RoundingMode.HALF_UP));

        return new GeneralScoreRange(max, average, min);
    }

    private boolean matchesActivityPeriod(Activity activity, String periodLabel) {
        return activity != null && Objects.equals(activity.getAcademicYear(), periodLabel);
    }

    private void appendAcademicYears(Set<String> target, List<? extends Activity> activities) {
        for (Activity activity : activities) {
            if (activity == null) {
                continue;
            }

            if (StringUtils.hasText(activity.getAcademicYear())) {
                target.add(activity.getAcademicYear().trim());
            }
        }
    }

    private int periodSortKey(String periodLabel) {
        if (!StringUtils.hasText(periodLabel)) {
            return Integer.MIN_VALUE;
        }

        String trimmed = periodLabel.trim();
        int separatorIndex = trimmed.indexOf('-');
        String firstToken = separatorIndex > 0 ? trimmed.substring(0, separatorIndex).trim() : trimmed;

        try {
            return Integer.parseInt(firstToken);
        } catch (NumberFormatException exception) {
            return Integer.MIN_VALUE;
        }
    }

    private String normalizeKey(String value) {
        return StringUtils.hasText(value) ? value.trim().toLowerCase() : "";
    }

    private String resolvePeriodLabel(String requestedPeriodLabel) {
        if (StringUtils.hasText(requestedPeriodLabel)) {
            return requestedPeriodLabel.trim();
        }

        LocalDate now = LocalDate.now();
        int year = now.getYear();
        if (now.getMonthValue() >= 8) {
            return year + "-" + (year + 1);
        }

        return (year - 1) + "-" + year;
    }

    private TeacherPointsComparisonStats buildTeacherPointsComparison(String periodLabel) {
        List<User> teachers = userRepository.findByRoleInAndIsActiveTrue(List.of(RoleType.ENSEIGNANT))
            .stream()
            .filter(user -> user.effectiveTeacherType() != TeacherType.VACATAIRE)
            .toList();
        if (teachers.isEmpty()) {
            return new TeacherPointsComparisonStats(zero(), zero(), zero(), 0);
        }

        Set<Long> teacherIds = teachers.stream()
            .map(User::getId)
            .collect(Collectors.toSet());

        Map<Long, BigDecimal> totalsByTeacher = new LinkedHashMap<>();
        for (User teacher : teachers) {
            totalsByTeacher.put(teacher.getId(), BigDecimal.ZERO);
        }

        for (TeachingActivity activity : getTeachings(periodLabel)) {
            if (activity == null || activity.getUser() == null || activity.getUser().getId() == null) {
                continue;
            }
            Long teacherId = activity.getUser().getId();
            if (!teacherIds.contains(teacherId)) {
                continue;
            }

            totalsByTeacher.computeIfPresent(
                teacherId,
                (ignored, current) -> current.add(calculateDeclaredPointsSafely(activity))
            );
        }

        List<BigDecimal> totals = totalsByTeacher.values().stream()
            .map(this::scaled)
            .toList();

        BigDecimal max = totals.stream().reduce(BigDecimal.ZERO, BigDecimal::max);
        BigDecimal min = totals.stream().reduce(max, BigDecimal::min);
        BigDecimal sum = totals.stream().reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal average = totals.isEmpty()
            ? zero()
            : scaled(sum.divide(BigDecimal.valueOf(totals.size()), 2, RoundingMode.HALF_UP));

        return new TeacherPointsComparisonStats(max, average, min, totals.size());
    }

    private BigDecimal scaled(BigDecimal value) {
        return nullSafe(value).setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal zero() {
        return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal nullSafe(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value;
    }

    private BigDecimal calculateDeclaredPointsSafely(TeachingActivity activity) {
        try {
            return nullSafe(teachingPerformanceCalculator.calculateDeclaredTotalPoints(activity));
        } catch (RuntimeException exception) {
            return zero();
        }
    }

    private BigDecimal calculateApprovedPointsSafely(TeachingActivity activity) {
        try {
            return nullSafe(teachingPerformanceCalculator.calculateApprovedTotalPoints(activity));
        } catch (RuntimeException exception) {
            return zero();
        }
    }

    private <T> List<T> safeList(Supplier<List<T>> supplier, String context) {
        try {
            List<T> value = supplier.get();
            return value == null ? List.of() : value;
        } catch (RuntimeException exception) {
            log.warn("Dashboard fallback activated for {}: {}", context, exception.getMessage());
            return List.of();
        }
    }

    private TeacherPointsComparisonStats safeTeacherPointsComparison(String periodLabel) {
        try {
            return buildTeacherPointsComparison(periodLabel);
        } catch (RuntimeException exception) {
            log.warn("Dashboard fallback activated for teacher-points-comparison: {}", exception.getMessage());
            return new TeacherPointsComparisonStats(zero(), zero(), zero(), 0);
        }
    }

    private record TeacherPointsComparisonStats(
        BigDecimal maxPoints,
        BigDecimal averagePoints,
        BigDecimal minPoints,
        long teacherCount
    ) {
    }

    private record SemesterCounts(long s1Count, long s2Count) {
    }

    private record GeneralScoreRange(
        BigDecimal max,
        BigDecimal average,
        BigDecimal min
    ) {
    }
}
