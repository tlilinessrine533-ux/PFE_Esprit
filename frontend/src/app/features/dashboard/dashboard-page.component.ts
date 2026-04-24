import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ChartData } from 'chart.js';
import { forkJoin, of } from 'rxjs';
import {
  AcademicYearPerformanceSnapshot,
  DepartmentDashboardResponse,
  GlobalDashboardResponse,
  PersonalDashboardResponse
} from '../../core/models/dashboard.models';
import { ExamSurveillanceActivityResponse } from '../../core/models/exam-surveillance.models';
import { EventActivityResponse } from '../../core/models/event.models';
import { ResearchActivityResponse } from '../../core/models/research.models';
import { ActivityStatus } from '../../core/models/shared.models';
import { ResponsibilityActivityResponse } from '../../core/models/responsibility.models';
import { SupervisionActivityResponse } from '../../core/models/supervision.models';
import { TeachingActivityResponse } from '../../core/models/teaching.models';
import { AuthService } from '../../core/services/auth.service';
import { DashboardService } from '../../core/services/dashboard.service';
import { EventService } from '../../core/services/event.service';
import { ExamSurveillanceService } from '../../core/services/exam-surveillance.service';
import { ResearchService } from '../../core/services/research.service';
import { ResponsibilityService } from '../../core/services/responsibility.service';
import { SupervisionService } from '../../core/services/supervision.service';
import { TeachingService } from '../../core/services/teaching.service';
import { UiToastService } from '../../core/services/ui-toast.service';
import { extractErrorMessage } from '../../core/utils/http-error.util';
import { ChartPanelComponent } from '../../shared/chart-panel.component';

interface DashboardSummaryCard {
  label: string;
  value: string;
  note: string;
  icon: string;
  tone: 'brand' | 'ink' | 'soft' | 'accent';
  comparisonRows?: ScopeRow[];
  performanceGauge?: PerformanceGauge;
}

interface DashboardActionCard {
  label: string;
  path: string;
  hint: string;
  icon: string;
}

interface RecentActivityCard {
  id: string;
  title: string;
  description: string;
  typeLabel: string;
  shortCode: string;
  metric: string;
  statusLabel: string;
  dateLabel: string;
  updatedAt: string;
  path: string;
  tone: 'brand' | 'accent' | 'ink' | 'soft';
}

interface AdviceCard {
  title: string;
  message: string;
  tone: 'warning' | 'success' | 'info';
  path: string;
  actionLabel: string;
}

interface ScopeRow {
  label: string;
  value: string;
}

interface DashboardOverviewSection {
  title: string;
  description: string;
  rows: ScopeRow[];
}

interface DashboardOverviewAction {
  label: string;
  path: string;
}

interface PerformanceGauge {
  bandLabel: string;
  bandTone: 'starter' | 'steady' | 'strong' | 'leader';
  userPosition: number;
  averagePosition: number;
  minValue: string;
  averageValue: string;
  maxValue: string;
}

interface DashboardSnapshot {
  submitted: number;
  validated: number;
  rejected: number;
  reports: number;
  teaching: number;
  supervisions: number;
  research: number;
  pfe: number;
  points: number;
  hoursCompleted: number;
}

@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink, ChartPanelComponent],
  templateUrl: './dashboard-page.component.html',
  styleUrl: './dashboard-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardPageComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly dashboardService = inject(DashboardService);
  private readonly teachingService = inject(TeachingService);
  private readonly supervisionService = inject(SupervisionService);
  private readonly researchService = inject(ResearchService);
  private readonly eventService = inject(EventService);
  private readonly responsibilityService = inject(ResponsibilityService);
  private readonly examSurveillanceService = inject(ExamSurveillanceService);
  private readonly authService = inject(AuthService);
  private readonly toastService = inject(UiToastService);

  readonly periodLabel = signal('2025-2026');
  readonly showHistoryExplorer = signal(false);
  readonly selectedHistoryYear = signal<string | null>(null);
  readonly loading = signal(false);
  readonly errorMessage = signal('');
  readonly lastLoadedAt = signal<Date | null>(null);
  readonly personalDashboard = signal<PersonalDashboardResponse | null>(null);
  readonly departmentDashboard = signal<DepartmentDashboardResponse | null>(null);
  readonly globalDashboard = signal<GlobalDashboardResponse | null>(null);
  readonly recentActivities = signal<RecentActivityCard[]>([]);
  readonly showAllRecentActivities = signal(false);
  readonly activityTotals = signal({ total: 0, pending: 0, approved: 0 });
  readonly user = this.authService.user;
  readonly role = this.authService.role;
  readonly isAdministration = computed(() => this.authService.hasAnyRole('ADMINISTRATION'));
  readonly isDepartmentHead = computed(() => this.authService.hasAnyRole('CHEF_DEPARTEMENT'));
  readonly showRecentActivities = computed(() => !this.isAdministration());
  readonly canOpenHistoryExplorer = computed(
    () => !this.isAdministration() && !this.isDepartmentHead() && (this.availableAcademicYears().length > 0)
  );
  readonly showGeneralRankScale = computed(
    () => !this.isAdministration() && !this.isDepartmentHead() && this.personalDashboard() != null
  );
  readonly canViewPersonal = computed(() => this.authService.hasAnyRole('ENSEIGNANT'));
  readonly canViewDepartment = computed(() => this.isDepartmentHead());
  readonly canViewGlobal = computed(() => this.authService.hasAnyRole('ADMINISTRATION'));
  readonly availableAcademicYears = computed(() => this.personalDashboard()?.availableAcademicYears ?? []);
  readonly yearlyPerformanceHistory = computed<AcademicYearPerformanceSnapshot[]>(() =>
    [...(this.personalDashboard()?.yearlyPerformance ?? [])].sort((left, right) =>
      this.compareAcademicYears(left.periodLabel, right.periodLabel)
    )
  );
  readonly selectedYearSnapshot = computed<AcademicYearPerformanceSnapshot | null>(() => {
    const history = this.yearlyPerformanceHistory();
    if (history.length === 0) {
      return null;
    }

    const selectedYear = this.selectedHistoryYear() ?? this.periodLabel();
    return history.find((item) => item.periodLabel === selectedYear) ?? null;
  });
  readonly historyYears = computed(() => this.yearlyPerformanceHistory().map((entry) => entry.periodLabel));
  readonly generalRankCurrentScore = computed(() => this.personalDashboard()?.currentGeneralScore ?? 0);
  readonly generalRankMaxScore = computed(() => this.personalDashboard()?.historicalGeneralScoreMax ?? 0);
  readonly generalRankAverageScore = computed(() => this.personalDashboard()?.historicalGeneralScoreAverage ?? 0);
  readonly generalRankMinScore = computed(() => this.personalDashboard()?.historicalGeneralScoreMin ?? 0);
  readonly generalRankPositionPercent = computed(() => {
    const current = this.generalRankCurrentScore();
    const min = this.generalRankMinScore();
    const max = this.generalRankMaxScore();

    if (max <= min) {
      return 50;
    }

    const ratio = ((current - min) / (max - min)) * 100;
    return this.clampScalePercent(ratio);
  });
  readonly historyTeachingChartData = computed<ChartData<'line'>>(() =>
    this.buildHistoryLineChartData('Cours', (item) => item.totalTeachingActivities, '#1d4ed8', 'rgba(29, 78, 216, 0.2)')
  );
  readonly historySupervisionChartData = computed<ChartData<'line'>>(() =>
    this.buildHistoryLineChartData('Encadrement', (item) => item.totalSupervisions, '#ea580c', 'rgba(234, 88, 12, 0.2)')
  );
  readonly historyResearchChartData = computed<ChartData<'line'>>(() =>
    this.buildHistoryLineChartData('Recherche', (item) => item.totalResearchActivities, '#7c3aed', 'rgba(124, 58, 237, 0.2)')
  );
  readonly historyEventChartData = computed<ChartData<'line'>>(() =>
    this.buildHistoryLineChartData('Evenement', (item) => item.totalEventActivities, '#dc2626', 'rgba(220, 38, 38, 0.2)')
  );
  readonly historySurveillanceChartData = computed<ChartData<'line'>>(() =>
    this.buildHistoryLineChartData(
      'Surveillance',
      (item) => item.totalExamSurveillanceActivities,
      '#0f766e',
      'rgba(15, 118, 110, 0.2)'
    )
  );
  readonly historyResponsibilityChartData = computed<ChartData<'line'>>(() =>
    this.buildHistoryLineChartData(
      'Responsabilite',
      (item) => item.totalResponsibilityActivities,
      '#0369a1',
      'rgba(3, 105, 161, 0.2)'
    )
  );
  readonly historyPartnershipChartData = computed<ChartData<'line'>>(() =>
    this.buildHistoryLineChartData(
      'Partenariat',
      (item) => item.totalPartnershipActivities,
      '#be123c',
      'rgba(190, 18, 60, 0.2)'
    )
  );
  readonly historySelectedYearDistributionChartData = computed<ChartData<'bar'>>(() => {
    const snapshot = this.selectedYearSnapshot();

    return {
      labels: ['Cours', 'Encadrement', 'Recherche', 'Evenement', 'Surveillance', 'Responsabilite', 'Partenariat'],
      datasets: [
        {
          label: 'Declarations',
          data: snapshot
            ? [
                snapshot.totalTeachingActivities,
                snapshot.totalSupervisions,
                snapshot.totalResearchActivities,
                snapshot.totalEventActivities,
                snapshot.totalExamSurveillanceActivities,
                snapshot.totalResponsibilityActivities,
                snapshot.totalPartnershipActivities
              ]
            : [0, 0, 0, 0, 0, 0, 0],
          backgroundColor: ['#1d4ed8', '#ea580c', '#7c3aed', '#dc2626', '#0f766e', '#0369a1', '#be123c'],
          borderRadius: 8
        }
      ]
    };
  });
  readonly dashboardSnapshot = computed<DashboardSnapshot>(() => {
    if (this.isAdministration()) {
      const global = this.globalDashboard();
      return {
        submitted: global?.totalSubmittedActivities ?? 0,
        validated: global?.totalValidatedActivities ?? 0,
        rejected: global?.totalRejectedActivities ?? 0,
        reports: global?.totalGeneratedReports ?? 0,
        teaching: global?.totalTeachingActivities ?? 0,
        supervisions: global?.totalSupervisions ?? 0,
        research: global?.totalResearchActivities ?? 0,
        pfe: global?.totalPfe ?? 0,
        points: global?.totalTeachingPerformancePoints ?? 0,
        hoursCompleted: global?.totalCompletedHours ?? 0
      };
    }

    if (this.isDepartmentHead()) {
      const department = this.departmentDashboard();
      return {
        submitted: department?.totalSubmittedActivities ?? 0,
        validated: department?.totalValidatedActivities ?? 0,
        rejected: department?.totalRejectedActivities ?? 0,
        reports: department?.totalGeneratedReports ?? 0,
        teaching: department?.totalTeachingActivities ?? 0,
        supervisions: department?.totalSupervisions ?? 0,
        research: department?.totalResearchActivities ?? 0,
        pfe: department?.totalPfe ?? 0,
        points: department?.totalTeachingPerformancePoints ?? 0,
        hoursCompleted: department?.totalCompletedHours ?? 0
      };
    }

    const personal = this.personalDashboard();
    return {
      submitted: personal?.totalSubmittedActivities ?? 0,
      validated: personal?.totalValidatedActivities ?? 0,
      rejected: personal?.totalRejectedActivities ?? 0,
      reports: personal?.totalGeneratedReports ?? 0,
      teaching: personal?.totalTeachingActivities ?? 0,
      supervisions: personal?.totalSupervisions ?? 0,
      research: personal?.totalResearchActivities ?? 0,
      pfe: personal?.totalPfe ?? 0,
      points: personal?.totalTeachingPerformancePoints ?? 0,
      hoursCompleted: personal?.totalCompletedHours ?? 0
    };
  });
  readonly workflowChartTitle = computed(() => {
    if (this.isAdministration()) {
      return 'Workflow institutionnel';
    }

    if (this.isDepartmentHead()) {
      return 'Workflow departemental';
    }

    return 'Workflow personnel';
  });
  readonly productionChartTitle = computed(() => {
    if (this.isAdministration()) {
      return 'Production academique globale';
    }

    if (this.isDepartmentHead()) {
      return 'Production academique departementale';
    }

    return 'Production academique personnelle';
  });
  readonly workflowChartData = computed<ChartData<'doughnut'>>(() => {
    const snapshot = this.dashboardSnapshot();
    return {
      labels: ['Soumis', 'Valides', 'Rejetes'],
      datasets: [
        {
          data: [snapshot.submitted, snapshot.validated, snapshot.rejected],
          backgroundColor: ['#f59e0b', '#22c55e', '#ef4444'],
          borderColor: ['rgba(245, 158, 11, 0.92)', 'rgba(34, 197, 94, 0.92)', 'rgba(239, 68, 68, 0.92)'],
          borderWidth: 1,
          hoverOffset: 10
        }
      ]
    };
  });
  readonly productionChartData = computed<ChartData<'bar'>>(() => {
    const snapshot = this.dashboardSnapshot();
    return {
      labels: ['Enseignement', 'Encadrements', 'Recherche', 'PFE'],
      datasets: [
        {
          label: 'Volumes',
          data: [snapshot.teaching, snapshot.supervisions, snapshot.research, snapshot.pfe],
          borderRadius: 10,
          maxBarThickness: 34,
          backgroundColor: ['#dc2626', '#2563eb', '#10b981', '#f59e0b']
        }
      ]
    };
  });
  readonly performanceChartData = computed<ChartData<'line'>>(() => {
    const snapshot = this.dashboardSnapshot();
    return {
      labels: ['Points', 'Heures realisees', 'Dossiers valides', 'Rapports'],
      datasets: [
        {
          label: 'Performance',
          data: [snapshot.points, snapshot.hoursCompleted, snapshot.validated, snapshot.reports],
          borderColor: '#dc2626',
          backgroundColor: 'rgba(220, 38, 38, 0.2)',
          pointBackgroundColor: '#dc2626',
          pointBorderColor: '#ffffff',
          pointRadius: 4,
          fill: true,
          tension: 0.35
        }
      ]
    };
  });
  readonly benchmarkChartData = computed<ChartData<'radar'>>(() => {
    const personal = this.personalDashboard();
    return {
      labels: ['Min', 'Moyenne', 'Mes points', 'Max'],
      datasets: [
        {
          label: 'Comparaison faculte',
          data: [
            personal?.facultyTeachingPointsMin ?? 0,
            personal?.facultyTeachingPointsAverage ?? 0,
            personal?.totalTeachingPerformancePoints ?? 0,
            personal?.facultyTeachingPointsMax ?? 0
          ],
          borderColor: '#2563eb',
          backgroundColor: 'rgba(37, 99, 235, 0.2)',
          pointBackgroundColor: '#2563eb',
          pointBorderColor: '#ffffff',
          pointRadius: 3
        }
      ]
    };
  });
  readonly showBenchmarkChart = computed(() => !this.isAdministration() && !this.isDepartmentHead());
  readonly benchmarkRadarSubtitle = computed(() => {
    const personal = this.personalDashboard();
    const min = this.formatPoints(personal?.facultyTeachingPointsMin ?? 0);
    const average = this.formatPoints(personal?.facultyTeachingPointsAverage ?? 0);
    const mine = this.formatPoints(personal?.totalTeachingPerformancePoints ?? 0);
    const max = this.formatPoints(personal?.facultyTeachingPointsMax ?? 0);
    const comparisons = personal?.facultyTeacherComparisonCount ?? 0;

    return `Radar des points d'enseignement - Min ${min} pts | Moyenne ${average} pts | Mes points ${mine} pts | Max ${max} pts | ${comparisons} enseignant(s) compares`;
  });
  readonly lastUpdatedLabel = computed(() => {
    const value = this.lastLoadedAt();
    if (!value) {
      return '';
    }

    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }).format(value);
  });
  readonly liveInsight = computed(() => {
    if (this.loading()) {
      return 'Actualisation en cours des indicateurs.';
    }

    if (this.isAdministration()) {
      const global = this.globalDashboard();
      return `${global?.totalSubmittedActivities ?? 0} dossiers actuellement suivis au niveau institutionnel.`;
    }

    if (this.isDepartmentHead()) {
      const department = this.departmentDashboard();
      return `${department?.totalTeachers ?? 0} enseignant(s) dans le perimetre departemental visible.`;
    }

    const totals = this.activityTotals();
    return `${totals.total} activite(s) visibles dans votre espace cette annee.`;
  });

  readonly roleTitle = computed(() => {
    switch (this.role()) {
      case 'CHEF_DEPARTEMENT':
        return 'Pilotage departemental';
      case 'ADMINISTRATION':
        return 'Pilotage administratif';
      default:
        return 'Espace enseignant';
    }
  });

  readonly overviewTitle = computed(() => {
    switch (this.role()) {
      case 'CHEF_DEPARTEMENT':
        return 'Synthese departementale';
      case 'ADMINISTRATION':
        return 'Synthese institutionnelle';
      default:
        return 'Synthese annuelle';
    }
  });

  readonly overviewAction = computed<DashboardOverviewAction>(() => {
    switch (this.role()) {
      case 'CHEF_DEPARTEMENT':
        return { label: 'Ouvrir le workflow', path: '/workflow' };
      case 'ADMINISTRATION':
        return { label: 'Consulter les rapports', path: '/reports' };
      default:
        return { label: 'Voir mon rapport', path: '/reports' };
    }
  });
  readonly showAllOverviewSections = signal(false);

  readonly overviewSections = computed<DashboardOverviewSection[]>(() => {
    const personal = this.personalDashboard();
    const department = this.departmentDashboard();
    const global = this.globalDashboard();

    switch (this.role()) {
      case 'CHEF_DEPARTEMENT':
        return [
          {
            title: 'Perimetre departemental',
            description: 'Le cadre humain et organisationnel du departement sur la periode choisie.',
            rows: [
              { label: 'Departement', value: department?.departmentName ?? '-' },
              { label: 'Utilisateurs', value: `${department?.totalUsers ?? 0}` },
              { label: 'Enseignants', value: `${department?.totalTeachers ?? 0}` }
            ]
          },
          {
            title: 'Production academique',
            description: 'Les volumes pedagogiques et scientifiques consolides au niveau du departement.',
            rows: [
              { label: "Activites d'enseignement", value: `${department?.totalTeachingActivities ?? 0}` },
              { label: 'Encadrements', value: `${department?.totalSupervisions ?? 0}` },
              { label: 'PFE', value: `${department?.totalPfe ?? 0}` },
              { label: 'Recherches', value: `${department?.totalResearchActivities ?? 0}` },
              { label: 'Heures realisees', value: `${this.formatHours(department?.totalCompletedHours ?? 0)} h` },
              { label: 'Points enseignement', value: `${this.formatPoints(department?.totalTeachingPerformancePoints ?? 0)} pts` }
            ]
          },
          {
            title: 'Validation departementale',
            description: 'Le rythme de traitement des dossiers et la production des rapports associes.',
            rows: [
              { label: 'Dossiers soumis', value: `${department?.totalSubmittedActivities ?? 0}` },
              { label: 'Dossiers valides', value: `${department?.totalValidatedActivities ?? 0}` },
              { label: 'Dossiers rejetes', value: `${department?.totalRejectedActivities ?? 0}` },
              { label: 'Rapports generes', value: `${department?.totalGeneratedReports ?? 0}` }
            ]
          }
        ];
      case 'ADMINISTRATION':
        return [
          {
            title: 'Structure institutionnelle',
            description: 'Les reperes utiles pour lire le perimetre global de la plateforme.',
            rows: [
              { label: 'Departements', value: `${global?.totalDepartments ?? 0}` },
              { label: 'Utilisateurs', value: `${global?.totalUsers ?? 0}` },
              { label: 'Enseignants', value: `${global?.totalTeachers ?? 0}` }
            ]
          },
          {
            title: 'Production academique',
            description: 'Le volume consolide des activites pedagogiques et scientifiques sur la periode.',
            rows: [
              { label: "Activites d'enseignement", value: `${global?.totalTeachingActivities ?? 0}` },
              { label: 'Encadrements', value: `${global?.totalSupervisions ?? 0}` },
              { label: 'PFE', value: `${global?.totalPfe ?? 0}` },
              { label: 'Recherches', value: `${global?.totalResearchActivities ?? 0}` },
              { label: 'Heures consolidees', value: `${this.formatHours(global?.totalCompletedHours ?? 0)} h` },
              { label: 'Points enseignement', value: `${this.formatPoints(global?.totalTeachingPerformancePoints ?? 0)} pts` }
            ]
          },
          {
            title: 'Gouvernance',
            description: 'Les indicateurs a surveiller pour garder un workflow final fluide et exploitable.',
            rows: [
              { label: 'Dossiers soumis', value: `${global?.totalSubmittedActivities ?? 0}` },
              { label: 'Validations finales', value: `${global?.totalValidatedActivities ?? 0}` },
              { label: 'Dossiers rejetes', value: `${global?.totalRejectedActivities ?? 0}` },
              { label: 'Rapports generes', value: `${global?.totalGeneratedReports ?? 0}` }
            ]
          }
        ];
      default:
        return [
          {
            title: 'Charge pedagogique',
            description: 'Le suivi de votre charge horaire et du realise sur la periode academique.',
            rows: [
              { label: 'Heures planifiees', value: `${this.formatHours(personal?.totalPlannedHours ?? 0)} h` },
              { label: 'Heures realisees', value: `${this.formatHours(personal?.totalCompletedHours ?? 0)} h` },
              { label: 'Ecart horaire', value: `${this.formatHours(personal?.teachingHourGap ?? 0)} h` },
              { label: 'Points enseignement', value: `${this.formatPoints(personal?.totalTeachingPerformancePoints ?? 0)} pts` }
            ]
          },
          {
            title: 'Production academique',
            description: 'Le volume de vos activites declarees en enseignement, encadrement et recherche.',
            rows: [
              { label: 'Cours declares', value: `${personal?.totalTeachingActivities ?? 0}` },
              { label: 'Encadrements', value: `${personal?.totalSupervisions ?? 0}` },
              { label: 'PFE', value: `${personal?.totalPfe ?? 0}` },
              { label: 'Recherches', value: `${personal?.totalResearchActivities ?? 0}` }
            ]
          },
          {
            title: 'Comparatif ESPRIT',
            description: `Positionnement de vos points face aux ${personal?.facultyTeacherComparisonCount ?? 0} enseignant(s) actifs compares.`,
            rows: [
              { label: 'Mes points', value: `${this.formatPoints(personal?.totalTeachingPerformancePoints ?? 0)} pts` },
              { label: 'Max', value: `${this.formatPoints(personal?.facultyTeachingPointsMax ?? 0)} pts` },
              { label: 'Moyenne', value: `${this.formatPoints(personal?.facultyTeachingPointsAverage ?? 0)} pts` },
              { label: 'Min', value: `${this.formatPoints(personal?.facultyTeachingPointsMin ?? 0)} pts` }
            ]
          },
          {
            title: 'Validation et livrables',
            description: 'Le statut de vos dossiers et les principaux livrables deja disponibles.',
            rows: [
              { label: 'Dossiers soumis', value: `${personal?.totalSubmittedActivities ?? 0}` },
              { label: 'Activites validees', value: `${personal?.totalValidatedActivities ?? 0}` },
              { label: 'Activites rejetees', value: `${personal?.totalRejectedActivities ?? 0}` },
              { label: 'Articles indexes', value: `${personal?.totalIndexedResearch ?? 0}` },
              { label: 'Rapports generes', value: `${personal?.totalGeneratedReports ?? 0}` }
            ]
          }
        ];
    }
  });
  readonly shouldCollapseOverviewSections = computed(() => !this.isAdministration() && !this.isDepartmentHead());
  readonly visibleOverviewSections = computed(() =>
    this.shouldCollapseOverviewSections() && !this.showAllOverviewSections()
      ? this.overviewSections().slice(0, 2)
      : this.overviewSections()
  );
  readonly hasCollapsedOverviewSections = computed(
    () => this.shouldCollapseOverviewSections() && this.overviewSections().length > 2
  );
  readonly overviewToggleLabel = computed(() =>
    this.showAllOverviewSections() ? 'Masquer la synthese' : 'Consulter toute la synthese'
  );

  readonly recentActivitiesRoute = computed(() =>
    this.isAdministration() ? '/workflow' : '/teaching'
  );
  readonly visibleRecentActivities = computed(() =>
    this.showAllRecentActivities() ? this.recentActivities() : this.recentActivities().slice(0, 2)
  );
  readonly hasCollapsedRecentActivities = computed(() => this.recentActivities().length > 2);
  readonly recentActivitiesToggleLabel = computed(() =>
    this.showAllRecentActivities() ? 'Masquer la liste' : 'Consulter toutes les activites'
  );

  readonly quickActions = computed<DashboardActionCard[]>(() => {
    switch (this.role()) {
      case 'CHEF_DEPARTEMENT':
        return [
          { label: 'Traiter le workflow', path: '/workflow', hint: 'Valider les dossiers en attente.', icon: 'WF' },
          { label: 'Voir les activites', path: '/teaching', hint: 'Suivre les declarations du departement.', icon: 'AC' },
          { label: 'Consulter les rapports', path: '/reports', hint: 'Acceder aux rapports consolides.', icon: 'RP' }
        ];
      case 'ADMINISTRATION':
        return [
          { label: 'Validation finale', path: '/workflow', hint: 'Traiter les dossiers en attente.', icon: 'WF' },
          {
            label: 'Rapports institutionnels',
            path: '/reports',
            hint: 'Generer les rapports et suivre la performance.',
            icon: 'RP'
          },
          {
            label: 'Indicateurs de performance',
            path: '/dashboard',
            hint: 'Consulter les mesures globales consolidees.',
            icon: 'KP'
          }
        ];
      default:
        return [
          { label: 'Declarer un cours', path: '/teaching', hint: 'Saisir vos charges d enseignement.', icon: 'CR' },
          { label: 'Declarer un encadrement', path: '/supervision', hint: 'Ajouter vos PFE et jurys.', icon: 'EN' },
          { label: 'Rapport individuel', path: '/reports', hint: 'Exporter votre bilan annuel.', icon: 'RP' }
        ];
    }
  });

  readonly summaryCards = computed<DashboardSummaryCard[]>(() => {
    if (this.isAdministration()) {
      const global = this.globalDashboard();

      return [
        {
          label: 'Dossiers soumis',
          value: `${global?.totalSubmittedActivities ?? 0}`,
          note: `Annee universitaire ${this.periodLabel()}`,
          icon: 'DS',
          tone: 'brand'
        },
        {
          label: 'Validations finales',
          value: `${global?.totalValidatedActivities ?? 0}`,
          note: 'Dossiers deja confirmes',
          icon: 'VF',
          tone: 'accent'
        },
        {
          label: 'Points enseignement',
          value: `${this.formatPoints(global?.totalTeachingPerformancePoints ?? 0)} pts`,
          note: 'Points valides consolides',
          icon: 'HT',
          tone: 'ink'
        },
        {
          label: 'Rapports generes',
          value: `${global?.totalGeneratedReports ?? 0}`,
          note: 'Historique des livrables institutionnels',
          icon: 'RP',
          tone: 'soft'
        }
      ];
    }

    if (this.isDepartmentHead()) {
      const department = this.departmentDashboard();

      return [
        {
          label: 'Dossiers soumis',
          value: `${department?.totalSubmittedActivities ?? 0}`,
          note: `Annee universitaire ${this.periodLabel()}`,
          icon: 'DS',
          tone: 'brand'
        },
        {
          label: 'Activites validees',
          value: `${department?.totalValidatedActivities ?? 0}`,
          note: 'Validations departementales confirmees',
          icon: 'OK',
          tone: 'accent'
        },
        {
          label: 'Points enseignement',
          value: `${this.formatPoints(department?.totalTeachingPerformancePoints ?? 0)} pts`,
          note: 'Points valides du departement',
          icon: 'PT',
          tone: 'soft'
        },
        {
          label: 'Heures consolidees',
          value: `${this.formatHours(department?.totalCompletedHours ?? 0)}h`,
          note: 'Charge pedagogique du departement',
          icon: 'HT',
          tone: 'ink'
        }
      ];
    }

    const totals = this.activityTotals();

    return [
      {
        label: 'Total activites',
        value: `${totals.total}`,
        note: `Annee universitaire ${this.periodLabel()}`,
        icon: 'AT',
        tone: 'soft'
      },
      {
        label: 'En attente',
        value: `${totals.pending}`,
        note: 'Dossiers en validation',
        icon: 'VA',
        tone: 'brand'
      },
      {
        label: 'Approuvees',
        value: `${totals.approved}`,
        note: 'Activites deja traitees',
        icon: 'OK',
        tone: 'accent'
      },
      {
        label: 'Points enseignement',
        value: `${this.formatPoints(this.personalDashboard()?.totalTeachingPerformancePoints ?? 0)} pts`,
        note: '',
        icon: 'HT',
        tone: 'ink',
        performanceGauge: this.buildPerformanceGauge(this.personalDashboard())
      }
    ];
  });

  readonly adviceCard = computed<AdviceCard>(() => {
    if (this.isAdministration()) {
      return {
        title: 'Pilotage',
        message:
          'Suivez ici les indicateurs institutionnels, traitez la validation finale des dossiers et generez les rapports de performance.',
        tone: 'info',
        path: '/workflow',
        actionLabel: 'Ouvrir la validation finale'
      };
    }

    if (this.isDepartmentHead()) {
      const department = this.departmentDashboard();
      const pending = department?.totalSubmittedActivities ?? 0;

      if (pending > 0) {
        return {
          title: 'Priorite',
          message: `${pending} dossier(s) attendent encore une decision departementale. Traitez-les pour garder un workflow propre.`,
          tone: 'warning',
          path: '/workflow',
          actionLabel: 'Ouvrir la validation'
        };
      }

      return {
        title: 'Pilotage',
        message:
          'Le chef de departement suit ici les indicateurs de performance, consulte les activites des enseignants et genere les rapports departementaux.',
        tone: 'success',
        path: '/reports',
        actionLabel: 'Ouvrir les rapports'
      };
    }

    const totals = this.activityTotals();

    if (totals.pending > 0) {
      return {
        title: 'Conseil',
        message: `Vous avez ${totals.pending} dossier(s) encore en attente. Priorisez leur traitement pour garder un suivi propre.`,
        tone: 'warning',
        path: this.recentActivitiesRoute(),
        actionLabel: 'Ouvrir le suivi'
      };
    }

    if (totals.total === 0) {
      return {
        title: 'Conseil',
        message: 'Commencez par ajouter votre premiere activite pour alimenter le tableau de bord et les rapports.',
        tone: 'info',
        path: '/teaching',
        actionLabel: 'Ajouter une activite'
      };
    }

    return {
      title: 'Conseil',
      message: 'Le tableau de bord est bien alimente. Vous pouvez maintenant consolider vos rapports ou verifier les derniers dossiers.',
      tone: 'success',
      path: '/reports',
      actionLabel: 'Voir les rapports'
    };
  });

  readonly scopeRows = computed<ScopeRow[]>(() => {
    const personal = this.personalDashboard();
    const department = this.departmentDashboard();
    const global = this.globalDashboard();

    switch (this.role()) {
      case 'CHEF_DEPARTEMENT':
        if (!department) {
          return [];
        }
        return [
          { label: 'Departement', value: department.departmentName },
          { label: 'Enseignants', value: `${department.totalTeachers}` },
          { label: 'Points', value: `${this.formatPoints(department.totalTeachingPerformancePoints)} pts` }
        ];
      case 'ADMINISTRATION':
        if (!global) {
          return [];
        }
        return [
          { label: 'Departements', value: `${global.totalDepartments}` },
          { label: 'Utilisateurs', value: `${global.totalUsers}` },
          { label: 'Points', value: `${this.formatPoints(global.totalTeachingPerformancePoints)} pts` }
        ];
      default:
        if (!personal) {
          return [];
        }
        return [
          { label: 'Annee universitaire', value: personal.periodLabel },
          { label: 'Points', value: `${this.formatPoints(personal.totalTeachingPerformancePoints)} pts` },
          { label: 'Articles', value: `${personal.totalArticles}` }
        ];
    }
  });

  constructor() {
    this.loadDashboard();
  }

  loadDashboard() {
    this.loading.set(true);
    this.errorMessage.set('');

    forkJoin({
      personal: this.canViewPersonal() ? this.dashboardService.getPersonal(this.periodLabel()) : of(null),
      department: this.canViewDepartment() ? this.dashboardService.getDepartment(this.periodLabel()) : of(null),
      global: this.canViewGlobal() ? this.dashboardService.getGlobal(this.periodLabel()) : of(null),
      teachings: this.showRecentActivities() ? this.teachingService.getTeachingActivities() : of([] as TeachingActivityResponse[]),
      supervisions: this.showRecentActivities()
        ? this.supervisionService.getSupervisionActivities()
        : of([] as SupervisionActivityResponse[]),
      researches: this.showRecentActivities() ? this.researchService.getResearchActivities() : of([] as ResearchActivityResponse[]),
      events: this.showRecentActivities() ? this.eventService.getEventActivities() : of([] as EventActivityResponse[]),
      responsibilities: this.showRecentActivities()
        ? this.responsibilityService.getResponsibilityActivities()
        : of([] as ResponsibilityActivityResponse[]),
      surveillances: this.showRecentActivities()
        ? this.examSurveillanceService.getExamSurveillanceActivities()
        : of([] as ExamSurveillanceActivityResponse[])
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ personal, department, global, teachings, supervisions, researches, events, responsibilities, surveillances }) => {
          this.personalDashboard.set(personal);
          this.departmentDashboard.set(department);
          this.globalDashboard.set(global);
          this.showAllOverviewSections.set(false);
          this.lastLoadedAt.set(new Date());
          if (personal?.periodLabel) {
            this.periodLabel.set(personal.periodLabel);
            this.selectedHistoryYear.set(personal.periodLabel);
          }

          if (!this.showRecentActivities()) {
            this.recentActivities.set([]);
            this.showAllRecentActivities.set(false);
            this.activityTotals.set({ total: 0, pending: 0, approved: 0 });
            this.loading.set(false);
            return;
          }

          const allActivities = this.buildActivityFeed(
            teachings,
            supervisions,
            researches,
            events,
            responsibilities,
            surveillances
          );

          this.recentActivities.set(allActivities);
          this.showAllRecentActivities.set(false);
          this.activityTotals.set(this.buildActivityTotals(allActivities));
          this.loading.set(false);
        },
        error: (error) => {
          this.loading.set(false);
          const message = extractErrorMessage(error, "Le tableau de bord n'a pas pu etre charge.");
          this.errorMessage.set(message);
          this.toastService.error('Tableau de bord indisponible', message);
        }
      });
  }

  activityToneClass(tone: DashboardSummaryCard['tone']) {
    return `summary-${tone}`;
  }

  performanceBandClass(tone: PerformanceGauge['bandTone']) {
    return `performance-band-${tone}`;
  }

  adviceToneClass(tone: AdviceCard['tone']) {
    return `coach-${tone}`;
  }

  toggleRecentActivities() {
    if (!this.hasCollapsedRecentActivities()) {
      return;
    }

    this.showAllRecentActivities.update((value) => !value);
  }

  toggleOverviewSections() {
    if (!this.hasCollapsedOverviewSections()) {
      return;
    }

    this.showAllOverviewSections.update((value) => !value);
  }

  toggleHistoryExplorer() {
    if (!this.canOpenHistoryExplorer()) {
      return;
    }

    if (!this.showHistoryExplorer()) {
      const years = this.historyYears();
      const activePeriod = this.periodLabel();
      const defaultPeriod = years.includes(activePeriod) ? activePeriod : (years[years.length - 1] ?? null);
      this.selectedHistoryYear.set(defaultPeriod);
    }

    this.showHistoryExplorer.update((value) => !value);
  }

  closeHistoryExplorer() {
    this.showHistoryExplorer.set(false);
  }

  selectHistoryYear(periodLabel: string) {
    this.selectedHistoryYear.set(periodLabel);
  }

  openSelectedHistoryYear() {
    const selectedYear = this.selectedHistoryYear();
    if (!selectedYear) {
      return;
    }

    this.periodLabel.set(selectedYear);
    this.showHistoryExplorer.set(false);
    this.loadDashboard();
  }

  private buildActivityFeed(
    teachings: TeachingActivityResponse[],
    supervisions: SupervisionActivityResponse[],
    researches: ResearchActivityResponse[],
    events: EventActivityResponse[],
    responsibilities: ResponsibilityActivityResponse[],
    surveillances: ExamSurveillanceActivityResponse[]
  ) {
    const periodFiltered = [
      ...teachings.filter((activity) => this.matchesPeriod(activity.academicYear)).map((activity) => this.mapTeaching(activity)),
      ...supervisions.filter((activity) => this.matchesPeriod(activity.academicYear)).map((activity) => this.mapSupervision(activity)),
      ...researches.filter((activity) => this.matchesPeriod(activity.academicYear)).map((activity) => this.mapResearch(activity)),
      ...events.filter((activity) => this.matchesPeriod(activity.academicYear)).map((activity) => this.mapEvent(activity)),
      ...responsibilities
        .filter((activity) => this.matchesPeriod(activity.academicYear))
        .map((activity) => this.mapResponsibility(activity)),
      ...surveillances
        .filter((activity) => this.matchesPeriod(activity.academicYear))
        .map((activity) => this.mapSurveillance(activity))
    ];

    const fallback = [
      ...teachings.map((activity) => this.mapTeaching(activity)),
      ...supervisions.map((activity) => this.mapSupervision(activity)),
      ...researches.map((activity) => this.mapResearch(activity)),
      ...events.map((activity) => this.mapEvent(activity)),
      ...responsibilities.map((activity) => this.mapResponsibility(activity)),
      ...surveillances.map((activity) => this.mapSurveillance(activity))
    ];

    const source = periodFiltered.length > 0 ? periodFiltered : fallback;
    return source.sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());
  }

  private buildActivityTotals(recentActivities: RecentActivityCard[]) {
    const total = recentActivities.length;
    const pending = recentActivities.filter((activity) => activity.statusLabel === 'En attente').length;
    const approved = recentActivities.filter((activity) => activity.statusLabel === 'Approuvee').length;

    return { total, pending, approved };
  }

  private mapTeaching(activity: TeachingActivityResponse): RecentActivityCard {
    const partnershipLabel = activity.partnershipDeclarationType === 'PROFESSIONNELLE' ? 'Professionnelle' : 'Academique';
    const isPartnership = activity.partnershipDeclarationType != null;

    return {
      id: `teaching-${activity.id}`,
      title: activity.moduleName,
      description: isPartnership
        ? `Partenariat ${partnershipLabel} - ${activity.programName}`
        : `${activity.programName} - ${activity.className}`,
      typeLabel: isPartnership ? 'Partenariat' : 'Cours',
      shortCode: isPartnership ? 'PA' : 'CR',
      metric: `${this.formatPoints(activity.points.declaredTotalPoints)} pts`,
      statusLabel: this.statusLabel(activity.status),
      dateLabel: this.formatDateLabel(activity.updatedAt),
      updatedAt: activity.updatedAt,
      path: '/teaching',
      tone: 'brand'
    };
  }

  private mapSupervision(activity: SupervisionActivityResponse): RecentActivityCard {
    return {
      id: `supervision-${activity.id}`,
      title: activity.subjectTitle,
      description: `${activity.studentName} - ${this.supervisionTypeLabel(activity.supervisionType)}`,
      typeLabel: 'Encadrement',
      shortCode: 'EN',
      metric: `${this.formatPoints(this.supervisionActivityPoints(activity))} pts`,
      statusLabel: this.statusLabel(activity.status),
      dateLabel: this.formatDateLabel(activity.updatedAt),
      updatedAt: activity.updatedAt,
      path: '/supervision',
      tone: 'accent'
    };
  }

  private supervisionActivityPoints(activity: SupervisionActivityResponse) {
    if (activity.activityPoints != null) {
      return Number(activity.activityPoints);
    }

    const type = this.normalizeSupervisionType(activity.supervisionType);
    const quantity = Number(activity.quantityValue ?? 1);
    if (type === 'PFE_ENCADREMENT_ACADEMIQUE') {
      return 25;
    }
    if (type === 'PFE_RAPPORTEUR') {
      return 10;
    }
    if (type === 'PFE_PRESIDENT_JURY') {
      return 5;
    }
    if (type === 'SEMINAIRE' || type === 'PI') {
      return 10 * quantity;
    }
    if (type === 'APP0') {
      return 5;
    }
    if (type === 'COURS_SOUTIEN') {
      return 0.5 * quantity;
    }

    return 25;
  }

  private normalizeSupervisionType(type: SupervisionActivityResponse['supervisionType']) {
    switch (type) {
      case 'PFE':
      case 'THESE':
        return 'PFE_ENCADREMENT_ACADEMIQUE';
      case 'MEMOIRE':
      case 'STAGE':
        return 'PI';
      default:
        return type;
    }
  }

  private supervisionTypeLabel(type: SupervisionActivityResponse['supervisionType']) {
    const normalizedType = this.normalizeSupervisionType(type);
    switch (normalizedType) {
      case 'PFE_ENCADREMENT_ACADEMIQUE':
        return 'PFE academique';
      case 'PFE_RAPPORTEUR':
        return 'PFE rapporteur';
      case 'PFE_PRESIDENT_JURY':
        return 'PFE president jury';
      case 'SEMINAIRE':
        return 'Seminaire';
      case 'PI':
        return 'PI';
      case 'APP0':
        return 'APP0';
      case 'COURS_SOUTIEN':
        return 'Cours soutien';
      default:
        return normalizedType;
    }
  }

  private mapResearch(activity: ResearchActivityResponse): RecentActivityCard {
    return {
      id: `research-${activity.id}`,
      title: activity.title,
      description: `${this.researchTypeLabel(activity.publicationType)} - ${activity.venueName}`,
      typeLabel: 'Recherche',
      shortCode: 'RC',
      metric: `${this.formatPoints(this.researchActivityPoints(activity))} pts`,
      statusLabel: this.statusLabel(activity.status),
      dateLabel: this.formatDateLabel(activity.updatedAt),
      updatedAt: activity.updatedAt,
      path: '/research',
      tone: 'soft'
    };
  }

  private researchActivityPoints(activity: ResearchActivityResponse) {
    if (activity.activityPoints != null) {
      return Number(activity.activityPoints);
    }

    const normalizedType = this.normalizeResearchType(activity.publicationType);
    if (normalizedType === 'PROJET_DEVELOPPEMENT_UNITE_RECHERCHE') {
      return 50;
    }
    if (normalizedType === 'PROJET_RECHERCHE_ARTICLE_CONFERENCE') {
      return 120;
    }
    if (normalizedType === 'PRESENTATION_TRAVAIL') {
      return 10;
    }

    const rank = activity.publicationRank ?? (activity.publicationType === 'CONFERENCE' ? 'CONFERENCE' : 'Q3');
    const multiplier = (() => {
      switch (rank) {
        case 'Q1':
          return 2;
        case 'Q2':
          return 1.5;
        case 'Q4':
          return 0.75;
        case 'CONFERENCE':
          return 0.5;
        default:
          return 1;
      }
    })();

    return 50 * multiplier;
  }

  private normalizeResearchType(type: ResearchActivityResponse['publicationType']) {
    switch (type) {
      case 'ARTICLE':
      case 'CONFERENCE':
      case 'CHAPITRE_OUVRAGE':
        return 'PUBLICATION_ARTICLE';
      case 'COMMUNICATION':
        return 'PRESENTATION_TRAVAIL';
      case 'PROJET_RECHERCHE':
        return 'PROJET_RECHERCHE_ARTICLE_CONFERENCE';
      default:
        return type;
    }
  }

  private researchTypeLabel(type: ResearchActivityResponse['publicationType']) {
    const normalizedType = this.normalizeResearchType(type);
    switch (normalizedType) {
      case 'PROJET_DEVELOPPEMENT_UNITE_RECHERCHE':
        return 'Projet developpement';
      case 'PROJET_RECHERCHE_ARTICLE_CONFERENCE':
        return 'Projet recherche';
      case 'PUBLICATION_ARTICLE':
        return 'Publication';
      case 'PRESENTATION_TRAVAIL':
        return 'Presentation';
      default:
        return normalizedType;
    }
  }

  private mapEvent(activity: EventActivityResponse): RecentActivityCard {
    const typeLabel = this.eventTypeLabel(activity.eventType);
    const roleLabel = this.eventRoleLabel(activity.eventType, activity.organizationRole);
    return {
      id: `event-${activity.id}`,
      title: activity.title,
      description: `${typeLabel} - ${roleLabel}`,
      typeLabel: 'Evenement',
      shortCode: 'EV',
      metric: `${this.formatPoints(this.eventActivityPoints(activity))} pts`,
      statusLabel: this.statusLabel(activity.status),
      dateLabel: this.formatDateLabel(activity.updatedAt),
      updatedAt: activity.updatedAt,
      path: '/events',
      tone: 'ink'
    };
  }

  private eventActivityPoints(activity: EventActivityResponse) {
    if (activity.activityPoints != null) {
      return Number(activity.activityPoints);
    }

    if (this.normalizeEventType(activity.eventType) === 'SEMINAIRE') {
      const role = (activity.organizationRole ?? '').trim().toUpperCase();
      return role === 'ORGANISATION' || role === 'ORGANIZATION' ? 20 : 10;
    }

    return 10;
  }

  private eventTypeLabel(type: EventActivityResponse['eventType']) {
    const normalizedType = this.normalizeEventType(type);
    switch (normalizedType) {
      case 'SEMINAIRE':
        return 'Evenement scientifique';
      case 'COLLOQUE':
        return 'Activites de clubs';
      case 'WORKSHOP':
        return 'Hackaton';
      case 'JOURNEE_SCIENTIFIQUE':
        return "Activites de l'ecole";
      default:
        return normalizedType;
    }
  }

  private eventRoleLabel(type: EventActivityResponse['eventType'], role: string | null | undefined) {
    if (this.normalizeEventType(type) !== 'SEMINAIRE') {
      return '-';
    }

    const normalizedRole = (role ?? '').trim().toUpperCase();
    return normalizedRole === 'ORGANISATION' || normalizedRole === 'ORGANIZATION' ? 'Organisation' : 'Membre';
  }

  private normalizeEventType(type: EventActivityResponse['eventType']) {
    return type === 'AUTRE' ? 'JOURNEE_SCIENTIFIQUE' : type;
  }

  private mapResponsibility(activity: ResponsibilityActivityResponse): RecentActivityCard {
    return {
      id: `responsibility-${activity.id}`,
      title: this.responsibilityTypeLabel(activity.responsibilityType),
      description: `Mission academique - ${activity.academicYear}`,
      typeLabel: 'Responsabilite',
      shortCode: 'RS',
      metric: activity.endDate ? this.formatDateLabel(activity.endDate) : 'En cours',
      statusLabel: this.statusLabel(activity.status),
      dateLabel: this.formatDateLabel(activity.updatedAt),
      updatedAt: activity.updatedAt,
      path: '/responsibilities',
      tone: 'accent'
    };
  }

  private responsibilityTypeLabel(type: string) {
    switch (type) {
      case 'MAITRE_STAGE':
      case 'COORDINATEUR_MODULE':
      case 'RESPONSABLE_FILIERE':
        return 'Responsable de formation';
      case 'CHEF_DEPARTEMENT':
        return 'Responsable de departement';
      case 'AUTRE':
        return 'Direction';
      default:
        return type.replaceAll('_', ' ');
    }
  }

  private mapSurveillance(activity: ExamSurveillanceActivityResponse): RecentActivityCard {
    return {
      id: `surveillance-${activity.id}`,
      title: activity.sessionName,
      description: `Surveillance ${activity.semester} - ${activity.sessionDay}`,
      typeLabel: 'Surveillance',
      shortCode: 'SV',
      metric: `${this.formatPoints(activity.sessionPoints)} pts`,
      statusLabel: this.statusLabel(activity.status),
      dateLabel: this.formatDateLabel(activity.updatedAt),
      updatedAt: activity.updatedAt,
      path: '/exam-surveillance',
      tone: 'ink'
    };
  }

  private matchesPeriod(academicYear: string) {
    return academicYear === this.periodLabel().trim();
  }

  private formatHours(value: number) {
    return Number.isInteger(value) ? `${value}` : value.toFixed(1);
  }

  formatPoints(value: number) {
    return new Intl.NumberFormat('fr-FR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }).format(value);
  }

  private formatDateLabel(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }

    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(date);
  }

  private statusLabel(status: ActivityStatus) {
    switch (status) {
      case 'VALIDEE_DEPARTEMENT':
      case 'VALIDEE_FINALE':
        return 'Approuvee';
      case 'SOUMISE':
      case 'A_CORRIGER':
        return 'En attente';
      case 'REJETEE':
        return 'Rejetee';
      default:
        return 'Brouillon';
    }
  }

  private buildPerformanceGauge(personal: PersonalDashboardResponse | null): PerformanceGauge | undefined {
    if (!personal) {
      return undefined;
    }

    const score = personal.totalTeachingPerformancePoints ?? 0;
    const minimum = personal.facultyTeachingPointsMin ?? 0;
    const average = personal.facultyTeachingPointsAverage ?? 0;
    const maximum = personal.facultyTeachingPointsMax ?? 0;
    const comparisonCount = personal.facultyTeacherComparisonCount ?? 0;
    const range = maximum - minimum;

    const userPosition = range <= 0 ? 50 : this.clampPercentage(((score - minimum) / range) * 100);
    const averagePosition = range <= 0 ? 50 : this.clampPercentage(((average - minimum) / range) * 100);

    let bandLabel: PerformanceGauge['bandLabel'] = 'En progression';
    let bandTone: PerformanceGauge['bandTone'] = 'starter';

    if (comparisonCount <= 1) {
      bandLabel = 'Repere unique';
      bandTone = 'steady';
    } else if (score >= maximum && maximum > 0) {
      bandLabel = 'Top enseignant';
      bandTone = 'leader';
    } else if (score >= average && userPosition >= 68) {
      bandLabel = 'Tres bon rang';
      bandTone = 'strong';
    } else if (score >= average) {
      bandLabel = 'Au-dessus';
      bandTone = 'steady';
    } else if (userPosition <= 22) {
      bandLabel = 'A renforcer';
      bandTone = 'starter';
    } else {
      bandLabel = 'En progression';
      bandTone = 'steady';
    }

    return {
      bandLabel,
      bandTone,
      userPosition,
      averagePosition,
      minValue: `${this.formatPoints(minimum)} pts`,
      averageValue: `${this.formatPoints(average)} pts`,
      maxValue: `${this.formatPoints(maximum)} pts`
    };
  }

  private buildHistoryLineChartData(
    datasetLabel: string,
    valueSelector: (item: AcademicYearPerformanceSnapshot) => number,
    borderColor: string,
    backgroundColor: string
  ): ChartData<'line'> {
    const ordered = this.yearlyPerformanceHistory();
    return {
      labels: ordered.map((item) => item.periodLabel),
      datasets: [
        {
          label: datasetLabel,
          data: ordered.map((item) => Number(valueSelector(item) ?? 0)),
          borderColor,
          backgroundColor,
          fill: true,
          tension: 0.3,
          pointRadius: 3
        }
      ]
    };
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

  private clampPercentage(value: number) {
    return Math.min(94, Math.max(6, value));
  }

  private clampScalePercent(value: number) {
    return Math.min(96, Math.max(4, Math.round(value)));
  }
}

