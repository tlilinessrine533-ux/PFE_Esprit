import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ChartData } from 'chart.js';
import { forkJoin } from 'rxjs';
import { PersonalDashboardResponse } from '../../core/models/dashboard.models';
import {
  CreateExamSurveillanceActivityPayload,
  ExamSurveillanceActivityResponse,
  ExamSurveillanceSummaryResponse,
  SurveillanceSessionDay
} from '../../core/models/exam-surveillance.models';
import { SemesterType } from '../../core/models/shared.models';
import { AuthService } from '../../core/services/auth.service';
import { DashboardService } from '../../core/services/dashboard.service';
import { ExamSurveillanceService } from '../../core/services/exam-surveillance.service';
import { UiToastService } from '../../core/services/ui-toast.service';
import { WorkflowService } from '../../core/services/workflow.service';
import { extractErrorMessage } from '../../core/utils/http-error.util';
import { scrollElementIntoViewOnNextFrame } from '../../core/utils/scroll.util';
import { ChartPanelComponent } from '../../shared/chart-panel.component';

@Component({
  selector: 'app-exam-surveillance-page',
  imports: [ReactiveFormsModule, DecimalPipe, ChartPanelComponent],
  templateUrl: './exam-surveillance-page.component.html',
  styleUrl: './exam-surveillance-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ExamSurveillancePageComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly examSurveillanceService = inject(ExamSurveillanceService);
  private readonly dashboardService = inject(DashboardService);
  private readonly authService = inject(AuthService);
  private readonly toastService = inject(UiToastService);
  private readonly workflowService = inject(WorkflowService);

  readonly activities = signal<ExamSurveillanceActivityResponse[]>([]);
  readonly summary = signal<ExamSurveillanceSummaryResponse | null>(null);
  readonly dashboardInsights = signal<PersonalDashboardResponse | null>(null);
  readonly dashboardInsightsLoading = signal(false);
  readonly dashboardInsightsError = signal('');
  readonly dashboardPeriodLabel = signal(this.defaultAcademicYear());
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');
  readonly sessionNameOptions: string[] = [
    'Session Principale',
    'Session de Rattrapage'
  ];
  readonly semesterOptions: SemesterType[] = ['S1', 'S2', 'ANNUEL'];
  readonly sessionDayOptions: SurveillanceSessionDay[] = ['LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI'];
  readonly semesterFilters = ['ALL', 'S1', 'S2', 'ANNUEL'] as const;
  readonly currentUserId = computed(() => this.authService.user()?.id ?? null);
  readonly currentRole = this.authService.role;
  readonly isCreatePage = this.route.snapshot.data['mode'] === 'create';
  readonly canCreate = computed(() => this.authService.hasAnyRole('ENSEIGNANT', 'SUPER_ADMIN'));
  readonly searchTerm = signal('');
  readonly semesterFilter = signal<(typeof this.semesterFilters)[number]>('ALL');
  readonly collapsedHistorySize = 2;
  readonly showFullHistory = signal(false);
  readonly selectedActivity = signal<ExamSurveillanceActivityResponse | null>(null);
  readonly editingActivityId = signal<number | null>(null);
  readonly detailSection = viewChild<ElementRef<HTMLElement>>('detailSection');
  readonly filteredActivities = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const semester = this.semesterFilter();

    return this.activities()
      .filter((activity) => {
        const matchesSemester = semester === 'ALL' || activity.semester === semester;
        const matchesTerm =
          term.length === 0 ||
          activity.sessionName.toLowerCase().includes(term) ||
          activity.teacherName.toLowerCase().includes(term) ||
          activity.academicYear.toLowerCase().includes(term);

        return matchesSemester && matchesTerm;
      })
      .sort((first, second) => this.compareActivitiesByRecency(first, second));
  });
  readonly displayedActivities = computed(() => {
    const filtered = this.filteredActivities();
    if (this.showFullHistory() || filtered.length <= this.collapsedHistorySize) {
      return filtered;
    }

    return filtered.slice(0, this.collapsedHistorySize);
  });
  readonly hasHistoryToggle = computed(() => this.filteredActivities().length > this.collapsedHistorySize);
  readonly historyToggleLabel = computed(() =>
    this.showFullHistory() ? "Masquer l'historique" : "Afficher tout l'historique"
  );
  readonly visiblePoints = computed(() =>
    this.displayedActivities().reduce((total, activity) => total + Number(activity.sessionPoints), 0)
  );
  readonly visibleAnnualCount = computed(
    () => this.displayedActivities().filter((activity) => activity.semester === 'ANNUEL').length
  );
  readonly surveillanceExpectedTotal = computed(
    () =>
      (this.dashboardInsights()?.taughtGroupsSemesterS1 ?? 0)
      + (this.dashboardInsights()?.taughtGroupsSemesterS2 ?? 0)
  );
  readonly surveillanceActualTotal = computed(
    () =>
      (this.dashboardInsights()?.surveillancesSemesterS1 ?? 0)
      + (this.dashboardInsights()?.surveillancesSemesterS2 ?? 0)
  );
  readonly surveillanceGaugePercent = computed(() => {
    const expected = this.surveillanceExpectedTotal();
    const actual = this.surveillanceActualTotal();
    if (expected <= 0) {
      return actual > 0 ? 100 : 0;
    }
    return Math.max(0, Math.min(100, Math.round((actual / expected) * 100)));
  });
  readonly surveillanceBalanceGap = computed(() => this.dashboardInsights()?.surveillanceBalanceGap ?? 0);
  readonly surveillanceDashboardNote = computed(() => {
    const expected = this.surveillanceExpectedTotal();
    const actual = this.surveillanceActualTotal();
    const gap = this.surveillanceBalanceGap();

    if (expected === 0 && actual === 0) {
      return 'Aucune charge de groupe detectee pour la periode active.';
    }
    if (gap === 0) {
      return 'Equilibre atteint entre groupes enseignes et surveillances.';
    }
    return `Desequilibre detecte: ecart cumule de ${gap} surveillance(s).`;
  });
  readonly surveillanceGaugeChartData = computed<ChartData<'doughnut'>>(() => {
    const expected = this.surveillanceExpectedTotal();
    const actual = this.surveillanceActualTotal();

    if (expected <= 0) {
      return {
        labels: ['Surveillances realisees'],
        datasets: [{ data: [Math.max(actual, 0)], backgroundColor: ['#dc2626'], borderWidth: 0 }]
      };
    }

    const cappedActual = Math.min(actual, expected);
    return {
      labels: ['Realise', 'Restant'],
      datasets: [
        {
          data: [cappedActual, Math.max(expected - cappedActual, 0)],
          backgroundColor: ['#dc2626', 'rgba(148, 163, 184, 0.28)'],
          borderWidth: 0
        }
      ]
    };
  });
  readonly surveillanceSemesterChartData = computed<ChartData<'bar'>>(() => {
    const insights = this.dashboardInsights();
    return {
      labels: ['Semestre S1', 'Semestre S2'],
      datasets: [
        {
          label: 'Groupes enseignes',
          data: [insights?.taughtGroupsSemesterS1 ?? 0, insights?.taughtGroupsSemesterS2 ?? 0],
          backgroundColor: '#1d4ed8',
          borderRadius: 8
        },
        {
          label: 'Surveillances realisees',
          data: [insights?.surveillancesSemesterS1 ?? 0, insights?.surveillancesSemesterS2 ?? 0],
          backgroundColor: '#dc2626',
          borderRadius: 8
        }
      ]
    };
  });
  readonly surveillanceComparisonChartData = computed<ChartData<'bar'>>(() => {
    const insights = this.dashboardInsights();
    return {
      labels: ['Mes surveillances', 'Surveillances collegues'],
      datasets: [
        {
          label: 'Declarations',
          data: [insights?.totalExamSurveillanceActivities ?? 0, insights?.colleagueExamSurveillanceActivitiesCount ?? 0],
          backgroundColor: ['#dc2626', '#1d4ed8'],
          borderRadius: 10,
          maxBarThickness: 56
        }
      ]
    };
  });
  readonly surveillanceTrendChartData = computed<ChartData<'line'>>(() => {
    const insights = this.dashboardInsights();
    const sorted = [...(insights?.yearlyPerformance ?? [])].sort((left, right) =>
      this.compareAcademicYears(left.periodLabel, right.periodLabel)
    );

    return {
      labels: sorted.map((entry) => entry.periodLabel),
      datasets: [
        {
          label: 'Surveillances',
          data: sorted.map((entry) => Number(entry.totalExamSurveillanceActivities ?? 0)),
          borderColor: '#0f766e',
          backgroundColor: 'rgba(15, 118, 110, 0.18)',
          fill: true,
          tension: 0.3,
          pointRadius: 3
        }
      ]
    };
  });

  readonly createForm = this.formBuilder.nonNullable.group({
    sessionName: [this.sessionNameOptions[0], [Validators.required]],
    semester: ['S1' as SemesterType, [Validators.required]],
    sessionDay: ['LUNDI' as SurveillanceSessionDay, [Validators.required]],
    academicYear: ['2025-2026', [Validators.required]]
  });

  readonly editForm = this.formBuilder.nonNullable.group({
    sessionName: [this.sessionNameOptions[0], [Validators.required]],
    semester: ['S1' as SemesterType, [Validators.required]],
    sessionDay: ['LUNDI' as SurveillanceSessionDay, [Validators.required]],
    academicYear: ['', [Validators.required]]
  });

  constructor() {
    if (!this.isCreatePage) {
      this.loadData();
    }
  }

  loadData() {
    this.loading.set(true);
    this.errorMessage.set('');

    forkJoin({
      activities: this.examSurveillanceService.getExamSurveillanceActivities(),
      summary: this.examSurveillanceService.getSummary()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ activities, summary }) => {
          this.activities.set(activities);
          this.summary.set(summary);
          this.refreshDashboardInsights(activities);
          const currentSelectedId = this.selectedActivity()?.id;
          const nextSelected = activities.find((activity) => activity.id === currentSelectedId) ?? null;
          this.selectedActivity.set(nextSelected);

          if (nextSelected && this.editingActivityId() === nextSelected.id) {
            this.patchEditForm(nextSelected);
          }

          if (!nextSelected) {
            this.editingActivityId.set(null);
          }

          this.loading.set(false);
        },
        error: (error) => {
          this.loading.set(false);
          this.errorMessage.set(extractErrorMessage(error, 'Impossible de charger les surveillances.'));
        }
      });
  }

  createExamSurveillance() {
    if (!this.canCreate()) {
      this.errorMessage.set('Vous ne pouvez pas ajouter une surveillance depuis ce compte.');
      return;
    }

    if (this.createForm.invalid || this.saving()) {
      this.createForm.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');

    const rawValue = this.createForm.getRawValue();
    const points = this.pointsForDay(rawValue.sessionDay);
    const payload: CreateExamSurveillanceActivityPayload = {
      sessionName: rawValue.sessionName.trim(),
      semester: rawValue.semester,
      sessionDay: rawValue.sessionDay,
      hoursCount: points,
      academicYear: rawValue.academicYear.trim()
    };

    this.examSurveillanceService
      .createExamSurveillanceActivity(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.toastService.success('Surveillance ajoutee', 'La surveillance a ete creee avec succes.');
          this.router.navigateByUrl('/exam-surveillance');
        },
        error: (error) => {
          this.saving.set(false);
          this.errorMessage.set(extractErrorMessage(error, 'Creation de la surveillance impossible.'));
        }
      });
  }

  canManage(activity: ExamSurveillanceActivityResponse) {
    const currentRole = this.currentRole();
    if (currentRole === 'ADMINISTRATION' || currentRole === 'SUPER_ADMIN') {
      return true;
    }

    const currentUserId = this.currentUserId();
    return (
      currentUserId === activity.userId &&
      (activity.status === 'BROUILLON' || activity.status === 'A_CORRIGER')
    );
  }

  canSubmit(activity: ExamSurveillanceActivityResponse) {
    const currentUserId = this.currentUserId();
    return (
      this.authService.hasAnyRole('ENSEIGNANT') &&
      currentUserId === activity.userId &&
      (activity.status === 'BROUILLON' || activity.status === 'A_CORRIGER')
    );
  }

  submitActivity(activity: ExamSurveillanceActivityResponse) {
    if (!this.canSubmit(activity)) {
      this.errorMessage.set('Vous ne pouvez pas soumettre cette surveillance.');
      return;
    }

    this.workflowService
      .submitActivity(activity.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.successMessage.set(`L'activite ${activity.sessionName} a ete soumise.`);
          this.loadData();
        },
        error: (error) => {
          this.errorMessage.set(extractErrorMessage(error, 'Soumission de la surveillance impossible.'));
        }
      });
  }

  deleteExamSurveillance(activity: ExamSurveillanceActivityResponse) {
    if (!this.canManage(activity)) {
      this.errorMessage.set('Vous ne pouvez pas supprimer cette surveillance.');
      return;
    }

    if (!confirm(`Supprimer la surveillance ${activity.sessionName} ?`)) {
      return;
    }

    this.examSurveillanceService
      .deleteExamSurveillanceActivity(activity.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.successMessage.set('Surveillance supprimee avec succes.');
          this.loadData();
        },
        error: (error) => {
          this.errorMessage.set(extractErrorMessage(error, 'Suppression de la surveillance impossible.'));
        }
      });
  }

  selectActivity(activity: ExamSurveillanceActivityResponse) {
    const alreadySelected = this.selectedActivity()?.id === activity.id;
    if (alreadySelected && this.editingActivityId() !== activity.id) {
      this.selectedActivity.set(null);
      return;
    }

    this.selectedActivity.set(activity);
    if (this.editingActivityId() === activity.id) {
      this.patchEditForm(activity);
    }
    this.scrollToDetailSection();
  }

  startEditing(activity: ExamSurveillanceActivityResponse) {
    if (!this.canManage(activity)) {
      this.errorMessage.set('Vous ne pouvez pas modifier cette surveillance.');
      return;
    }

    this.selectedActivity.set(activity);
    this.editingActivityId.set(activity.id);
    this.patchEditForm(activity);
    this.errorMessage.set('');
    this.successMessage.set('');
    this.scrollToDetailSection();
  }

  cancelEditing() {
    this.editingActivityId.set(null);
  }

  goToCreatePage() {
    this.router.navigateByUrl('/exam-surveillance/new');
  }

  goToListPage() {
    this.router.navigateByUrl('/exam-surveillance');
  }

  saveEdit() {
    const activity = this.selectedActivity();
    if (!activity || this.editingActivityId() !== activity.id) {
      return;
    }

    if (this.editForm.invalid || this.saving()) {
      this.editForm.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');

    const rawValue = this.editForm.getRawValue();
    const points = this.pointsForDay(rawValue.sessionDay);
    const payload: CreateExamSurveillanceActivityPayload = {
      sessionName: rawValue.sessionName.trim(),
      semester: rawValue.semester,
      sessionDay: rawValue.sessionDay,
      hoursCount: points,
      academicYear: rawValue.academicYear.trim()
    };

    this.examSurveillanceService
      .updateExamSurveillanceActivity(activity.id, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.editingActivityId.set(null);
          this.successMessage.set('Surveillance modifiee avec succes.');
          this.loadData();
        },
        error: (error) => {
          this.saving.set(false);
          this.errorMessage.set(extractErrorMessage(error, 'Modification de la surveillance impossible.'));
        }
      });
  }

  updateSearchTerm(value: string) {
    this.searchTerm.set(value);
  }

  updateSemesterFilter(value: string) {
    if (this.semesterFilters.includes(value as (typeof this.semesterFilters)[number])) {
      this.semesterFilter.set(value as (typeof this.semesterFilters)[number]);
    }
  }

  toggleHistoryVisibility() {
    if (!this.hasHistoryToggle()) {
      return;
    }

    this.showFullHistory.update((value) => !value);
  }

  isKnownSessionName(value: string) {
    return this.sessionNameOptions.includes(value);
  }

  pointsForDay(sessionDay: SurveillanceSessionDay | null | undefined) {
    return sessionDay === 'SAMEDI' ? 2 : 1;
  }

  private compareActivitiesByRecency(first: ExamSurveillanceActivityResponse, second: ExamSurveillanceActivityResponse) {
    const createdAtDifference = this.parseDateValue(second.createdAt) - this.parseDateValue(first.createdAt);
    if (createdAtDifference !== 0) {
      return createdAtDifference;
    }

    const updatedAtDifference = this.parseDateValue(second.updatedAt) - this.parseDateValue(first.updatedAt);
    if (updatedAtDifference !== 0) {
      return updatedAtDifference;
    }

    return second.id - first.id;
  }

  private parseDateValue(value: string) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  private refreshDashboardInsights(activities: ExamSurveillanceActivityResponse[]) {
    const periodLabel = this.resolveDashboardPeriodLabel(activities.map((activity) => activity.academicYear));
    this.dashboardPeriodLabel.set(periodLabel);
    this.dashboardInsightsLoading.set(true);
    this.dashboardInsightsError.set('');

    this.dashboardService
      .getPersonal(periodLabel)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (personalDashboard) => {
          this.dashboardInsights.set(personalDashboard);
          this.dashboardInsightsLoading.set(false);
        },
        error: () => {
          this.dashboardInsights.set(null);
          this.dashboardInsightsLoading.set(false);
          this.dashboardInsightsError.set("Le dashboard surveillance n'a pas pu etre charge.");
        }
      });
  }

  private resolveDashboardPeriodLabel(periodCandidates: Array<string | null | undefined>) {
    for (const candidate of periodCandidates) {
      if (typeof candidate === 'string' && candidate.trim().length > 0) {
        return candidate.trim();
      }
    }
    return this.defaultAcademicYear();
  }

  private compareAcademicYears(left: string, right: string) {
    const leftValue = this.academicYearSortKey(left);
    const rightValue = this.academicYearSortKey(right);
    if (leftValue !== rightValue) {
      return leftValue - rightValue;
    }
    return left.localeCompare(right);
  }

  private academicYearSortKey(value: string) {
    const [firstToken] = value.split('-');
    const parsed = Number.parseInt(firstToken ?? '', 10);
    return Number.isFinite(parsed) ? parsed : Number.MIN_SAFE_INTEGER;
  }

  private defaultAcademicYear() {
    const today = new Date();
    const year = today.getFullYear();
    const startsNewAcademicYear = today.getMonth() + 1 >= 8;
    return startsNewAcademicYear ? `${year}-${year + 1}` : `${year - 1}-${year}`;
  }

  private scrollToDetailSection() {
    scrollElementIntoViewOnNextFrame(() => this.detailSection()?.nativeElement);
  }

  private patchEditForm(activity: ExamSurveillanceActivityResponse) {
    this.editForm.patchValue({
      sessionName: activity.sessionName,
      semester: activity.semester,
      sessionDay: activity.sessionDay,
      academicYear: activity.academicYear
    });
  }
}
