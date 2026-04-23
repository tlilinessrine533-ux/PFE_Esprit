package com.esprit.academicplatform.dashboard;

import com.esprit.academicplatform.activity.ResearchActivity;
import com.esprit.academicplatform.activity.ResearchActivityRepository;
import com.esprit.academicplatform.activity.SupervisionActivity;
import com.esprit.academicplatform.activity.SupervisionActivityRepository;
import com.esprit.academicplatform.activity.TeachingActivity;
import com.esprit.academicplatform.activity.TeachingPerformanceCalculator;
import com.esprit.academicplatform.activity.TeachingActivityRepository;
import com.esprit.academicplatform.common.enums.ActivityStatus;
import com.esprit.academicplatform.common.enums.PublicationType;
import com.esprit.academicplatform.common.enums.RoleType;
import com.esprit.academicplatform.common.enums.StatutEncadrement;
import com.esprit.academicplatform.common.enums.SupervisionType;
import com.esprit.academicplatform.common.enums.TeacherType;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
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
    private final ReportRepository reportRepository;

    @Transactional(readOnly = true)
    public PersonalDashboardResponse getPersonalDashboard(String currentUserEmail, String periodLabel) {
        User currentUser = findCurrentUser(currentUserEmail);

        if (currentUser.getRole() != RoleType.ENSEIGNANT && currentUser.getRole() != RoleType.CHEF_DEPARTEMENT) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Accès réservé au tableau de bord personnel");
        }

        List<TeachingActivity> teachings = safeList(
            () -> getTeachingsForUser(currentUser.getId(), periodLabel),
            "teachings-for-user"
        );
        List<SupervisionActivity> supervisions = safeList(
            () -> getSupervisionsForUser(currentUser.getId(), periodLabel),
            "supervisions-for-user"
        );
        List<ResearchActivity> researches = safeList(
            () -> getResearchesForUser(currentUser.getId(), periodLabel),
            "researches-for-user"
        );
        List<Report> reports = safeList(
            () -> reportRepository.findByGeneratedByIdOrTargetUserIdOrderByGeneratedAtDesc(currentUser.getId(), currentUser.getId())
                .stream()
                .filter(report -> matchesPeriod(report.getPeriodLabel(), periodLabel))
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
        TeacherPointsComparisonStats teacherPointsComparison = safeTeacherPointsComparison(periodLabel);

        long totalSubmittedActivities = countSubmitted(teachings, supervisions, researches);
        long totalValidatedActivities = countValidated(teachings, supervisions, researches);
        long totalRejectedActivities = countRejected(teachings, supervisions, researches);

        return new PersonalDashboardResponse(
            periodLabel,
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
            reports.size()
        );
    }

    @Transactional(readOnly = true)
    public DepartmentDashboardResponse getDepartmentDashboard(String currentUserEmail, String periodLabel, Long departmentId) {
        User currentUser = findCurrentUser(currentUserEmail);

        if (currentUser.getRole() != RoleType.CHEF_DEPARTEMENT) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Accès réservé au tableau de bord départemental");
        }

        Department department = resolveDepartmentForDashboard(currentUser, departmentId);
        Long resolvedDepartmentId = department.getId();

        List<User> departmentUsers = userRepository.findAll()
            .stream()
            .filter(user -> user.getDepartment() != null && resolvedDepartmentId.equals(user.getDepartment().getId()))
            .toList();

        List<TeachingActivity> teachings = safeList(
            () -> getTeachingsForDepartment(resolvedDepartmentId, periodLabel),
            "teachings-for-department"
        );
        List<SupervisionActivity> supervisions = safeList(
            () -> getSupervisionsForDepartment(resolvedDepartmentId, periodLabel),
            "supervisions-for-department"
        );
        List<ResearchActivity> researches = safeList(
            () -> getResearchesForDepartment(resolvedDepartmentId, periodLabel),
            "researches-for-department"
        );
        List<Report> reports = safeList(
            () -> reportRepository.findAllByOrderByGeneratedAtDesc()
                .stream()
                .filter(report -> matchesPeriod(report.getPeriodLabel(), periodLabel))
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
            periodLabel,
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
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Accès réservé au tableau de bord global");
        }

        List<User> users = userRepository.findAll();
        List<TeachingActivity> teachings = safeList(
            () -> getTeachings(periodLabel),
            "teachings-global"
        );
        List<SupervisionActivity> supervisions = safeList(
            () -> getSupervisions(periodLabel),
            "supervisions-global"
        );
        List<ResearchActivity> researches = safeList(
            () -> getResearches(periodLabel),
            "researches-global"
        );
        List<Report> reports = safeList(
            () -> reportRepository.findAllByOrderByGeneratedAtDesc()
                .stream()
                .filter(report -> matchesPeriod(report.getPeriodLabel(), periodLabel))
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
            periodLabel,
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
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Utilisateur non authentifié"));
    }

    private Department resolveDepartmentForDashboard(User currentUser, Long departmentId) {
        if (currentUser.getRole() != RoleType.CHEF_DEPARTEMENT) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Accès réservé au tableau de bord départemental");
        }

        if (currentUser.getDepartment() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Aucun département associé à ce chef");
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

    private boolean matchesPeriod(String reportPeriod, String requestedPeriod) {
        if (!StringUtils.hasText(requestedPeriod)) {
            return true;
        }
        return requestedPeriod.equals(reportPeriod);
    }

    private long countSubmitted(List<TeachingActivity> teachings, List<SupervisionActivity> supervisions, List<ResearchActivity> researches) {
        return countStatus(teachings, ActivityStatus.SOUMISE)
            + countStatus(supervisions, ActivityStatus.SOUMISE)
            + countStatus(researches, ActivityStatus.SOUMISE);
    }

    private long countValidated(List<TeachingActivity> teachings, List<SupervisionActivity> supervisions, List<ResearchActivity> researches) {
        return countValidatedStatus(teachings)
            + countValidatedStatus(supervisions)
            + countValidatedStatus(researches);
    }

    private long countRejected(List<TeachingActivity> teachings, List<SupervisionActivity> supervisions, List<ResearchActivity> researches) {
        return countStatus(teachings, ActivityStatus.REJETEE)
            + countStatus(supervisions, ActivityStatus.REJETEE)
            + countStatus(researches, ActivityStatus.REJETEE);
    }

    private long countValidatedStatus(List<? extends com.esprit.academicplatform.activity.Activity> activities) {
        return activities.stream()
            .filter(activity -> activity != null && (activity.getStatus() == ActivityStatus.VALIDEE_DEPARTEMENT
                || activity.getStatus() == ActivityStatus.VALIDEE_FINALE))
            .count();
    }

    private long countStatus(List<? extends com.esprit.academicplatform.activity.Activity> activities, ActivityStatus status) {
        return activities.stream()
            .filter(activity -> activity != null && activity.getStatus() == status)
            .count();
    }

    private boolean isPfeSupervisionType(SupervisionType supervisionType) {
        if (supervisionType == null) {
            return false;
        }

        return supervisionType.name().startsWith("PFE");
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
            .collect(java.util.stream.Collectors.toSet());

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
}
