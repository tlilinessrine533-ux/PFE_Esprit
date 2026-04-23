import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ChartData } from 'chart.js';
import { forkJoin } from 'rxjs';
import { startWith } from 'rxjs/operators';
import { CreateUserPayload, UpdateUserPayload, UserResponse } from '../../core/models/auth.models';
import { Department, RoleType, TeacherType } from '../../core/models/shared.models';
import { AuthService } from '../../core/services/auth.service';
import { UiToastService } from '../../core/services/ui-toast.service';
import { UsersService } from '../../core/services/users.service';
import { extractErrorMessage } from '../../core/utils/http-error.util';
import { ChartPanelComponent } from '../../shared/chart-panel.component';

const ESPRIT_EMAIL_PATTERN = /^[^\s@]+@esprit\.tn$/i;
const STRONG_PASSWORD_PATTERN = /^(?=.*[^A-Za-z0-9])(?=\S+$).{8,}$/;

function passwordsMatchValidator(control: AbstractControl): ValidationErrors | null {
  const password = control.get('password')?.value;
  const confirmPassword = control.get('confirmPassword')?.value;

  if (!password || !confirmPassword || password === confirmPassword) {
    return null;
  }

  return { passwordMismatch: true };
}

@Component({
  selector: 'app-users-page',
  imports: [ReactiveFormsModule, DatePipe, ChartPanelComponent],
  templateUrl: './users-page.component.html',
  styleUrl: './users-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class UsersPageComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly usersService = inject(UsersService);
  private readonly authService = inject(AuthService);
  private readonly toastService = inject(UiToastService);

  readonly users = signal<UserResponse[]>([]);
  readonly availableDepartments = signal<Department[]>([]);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');
  readonly showCreateForm = signal(false);
  readonly showFullHistory = signal(false);
  readonly editingUserId = signal<number | null>(null);
  readonly currentUser = this.authService.user;
  readonly isSuperAdmin = computed(() => this.authService.hasAnyRole('SUPER_ADMIN'));
  readonly canManageUsers = computed(() => this.authService.hasAnyRole('SUPER_ADMIN'));
  readonly createFormToggleLabel = computed(() =>
    this.showCreateForm() ? 'Masquer le formulaire de creation' : 'Afficher le formulaire de creation'
  );
  readonly sortedUsers = computed(() =>
    [...this.users()].sort((first, second) => {
      const secondCreatedAt = Date.parse(second.createdAt);
      const firstCreatedAt = Date.parse(first.createdAt);

      if (!Number.isNaN(secondCreatedAt) && !Number.isNaN(firstCreatedAt) && secondCreatedAt !== firstCreatedAt) {
        return secondCreatedAt - firstCreatedAt;
      }

      const secondUpdatedAt = Date.parse(second.updatedAt);
      const firstUpdatedAt = Date.parse(first.updatedAt);
      if (!Number.isNaN(secondUpdatedAt) && !Number.isNaN(firstUpdatedAt) && secondUpdatedAt !== firstUpdatedAt) {
        return secondUpdatedAt - firstUpdatedAt;
      }

      return second.id - first.id;
    })
  );
  readonly hasHistoryToggle = computed(() => this.sortedUsers().length > 2);
  readonly displayedUsers = computed(() => (this.showFullHistory() ? this.sortedUsers() : this.sortedUsers().slice(0, 2)));
  readonly historyToggleLabel = computed(() =>
    this.showFullHistory() ? "Masquer l'historique complet" : "Afficher tout l'historique"
  );
  readonly roleDistributionChartData = computed<ChartData<'doughnut'>>(() => {
    const users = this.users();
    return {
      labels: ['Enseignants', 'Chef departement', 'Administration', 'Super admin'],
      datasets: [
        {
          data: [
            users.filter((user) => user.role === 'ENSEIGNANT').length,
            users.filter((user) => user.role === 'CHEF_DEPARTEMENT').length,
            users.filter((user) => user.role === 'ADMINISTRATION').length,
            users.filter((user) => user.role === 'SUPER_ADMIN').length
          ],
          backgroundColor: ['#2563eb', '#f59e0b', '#dc2626', '#7c3aed'],
          borderColor: ['rgba(37, 99, 235, 0.9)', 'rgba(245, 158, 11, 0.9)', 'rgba(220, 38, 38, 0.9)', 'rgba(124, 58, 237, 0.9)'],
          borderWidth: 1,
          hoverOffset: 10
        }
      ]
    };
  });
  readonly accountStatusChartData = computed<ChartData<'doughnut'>>(() => {
    const users = this.users();
    return {
      labels: ['Actifs', 'Inactifs'],
      datasets: [
        {
          data: [users.filter((user) => user.isActive).length, users.filter((user) => !user.isActive).length],
          backgroundColor: ['#22c55e', '#ef4444'],
          borderColor: ['rgba(34, 197, 94, 0.9)', 'rgba(239, 68, 68, 0.9)'],
          borderWidth: 1,
          hoverOffset: 10
        }
      ]
    };
  });
  readonly departmentUsersChartData = computed<ChartData<'bar'>>(() => {
    const buckets = new Map<string, number>();
    for (const user of this.users()) {
      const bucket = user.departmentName ?? 'Sans departement';
      buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
    }

    const sortedBuckets = Array.from(buckets.entries())
      .sort((left, right) => right[1] - left[1])
      .slice(0, 8);

    return {
      labels: sortedBuckets.map(([department]) => department),
      datasets: [
        {
          label: 'Utilisateurs',
          data: sortedBuckets.map(([, count]) => count),
          borderRadius: 10,
          maxBarThickness: 34,
          backgroundColor: '#dc2626'
        }
      ]
    };
  });
  readonly createForm = this.formBuilder.nonNullable.group(
    {
      firstName: ['', [Validators.required]],
      lastName: ['', [Validators.required]],
      email: ['', [Validators.required, Validators.email, Validators.pattern(ESPRIT_EMAIL_PATTERN)]],
      role: ['ENSEIGNANT' as RoleType, [Validators.required]],
      teacherType: ['PERMANENT' as TeacherType, [Validators.required]],
      departmentId: ['', [Validators.required]],
      password: ['', [Validators.required, Validators.minLength(8), Validators.pattern(STRONG_PASSWORD_PATTERN)]],
      confirmPassword: [
        '',
        [Validators.required, Validators.minLength(8), Validators.pattern(STRONG_PASSWORD_PATTERN)]
      ],
      isActive: [true]
    },
    { validators: passwordsMatchValidator }
  );
  readonly updateForm = this.formBuilder.nonNullable.group({
    firstName: ['', [Validators.required]],
    lastName: ['', [Validators.required]],
    email: ['', [Validators.required, Validators.email, Validators.pattern(ESPRIT_EMAIL_PATTERN)]],
    role: ['ENSEIGNANT' as RoleType, [Validators.required]],
    teacherType: ['PERMANENT' as TeacherType, [Validators.required]],
    departmentId: ['', [Validators.required]],
    isActive: [true]
  });
  readonly createRoleOptions = computed<ReadonlyArray<{ value: RoleType; label: string }>>(() => [
    { value: 'ENSEIGNANT', label: 'Enseignant' },
    { value: 'CHEF_DEPARTEMENT', label: 'Chef de departement' },
    { value: 'ADMINISTRATION', label: 'Administration' }
  ]);
  readonly teacherTypeOptions: ReadonlyArray<{ value: TeacherType; label: string }> = [
    { value: 'PERMANENT', label: 'Permanent' },
    { value: 'VACATAIRE', label: 'Vacataire' }
  ];
  readonly selectedRole = toSignal(
    this.createForm.controls.role.valueChanges.pipe(startWith(this.createForm.controls.role.value)),
    { initialValue: this.createForm.controls.role.value }
  );
  readonly selectedTeacherType = toSignal(
    this.createForm.controls.teacherType.valueChanges.pipe(startWith(this.createForm.controls.teacherType.value)),
    { initialValue: this.createForm.controls.teacherType.value }
  );
  readonly isTeacherRoleSelected = computed(() => this.selectedRole() === 'ENSEIGNANT');
  readonly selectedDepartmentId = toSignal(
    this.createForm.controls.departmentId.valueChanges.pipe(startWith(this.createForm.controls.departmentId.value)),
    { initialValue: this.createForm.controls.departmentId.value }
  );
  readonly selectedRoleDescription = computed(() => {
    return this.roleDescription(this.selectedRole());
  });
  readonly selectedUpdateRole = toSignal(
    this.updateForm.controls.role.valueChanges.pipe(startWith(this.updateForm.controls.role.value)),
    { initialValue: this.updateForm.controls.role.value }
  );
  readonly selectedUpdateTeacherType = toSignal(
    this.updateForm.controls.teacherType.valueChanges.pipe(startWith(this.updateForm.controls.teacherType.value)),
    { initialValue: this.updateForm.controls.teacherType.value }
  );
  readonly isUpdateTeacherRoleSelected = computed(() => this.selectedUpdateRole() === 'ENSEIGNANT');
  readonly selectedUpdateRoleDescription = computed(() => this.roleDescription(this.selectedUpdateRole()));
  readonly eligibleDepartments = computed(() => this.availableDepartments());
  readonly updateEligibleDepartments = computed(() => this.availableDepartments());
  readonly selectedDepartment = computed(() => {
    const rawDepartmentId = this.selectedDepartmentId();
    const departmentId = Number(rawDepartmentId);

    if (!rawDepartmentId || Number.isNaN(departmentId)) {
      return null;
    }

    return this.availableDepartments().find((department) => department.id === departmentId) ?? null;
  });
  readonly selectedDepartmentHead = computed(() => {
    const department = this.selectedDepartment();
    if (!department) {
      return null;
    }

    return this.activeDepartmentHead(department.id);
  });
  readonly editingUser = computed(() => {
    const editingUserId = this.editingUserId();
    if (editingUserId == null) {
      return null;
    }

    return this.users().find((user) => user.id === editingUserId) ?? null;
  });
  readonly selectedUpdateDepartmentId = toSignal(
    this.updateForm.controls.departmentId.valueChanges.pipe(startWith(this.updateForm.controls.departmentId.value)),
    { initialValue: this.updateForm.controls.departmentId.value }
  );
  readonly selectedUpdateDepartment = computed(() => {
    const rawDepartmentId = this.selectedUpdateDepartmentId();
    const departmentId = Number(rawDepartmentId);

    if (!rawDepartmentId || Number.isNaN(departmentId)) {
      return null;
    }

    return this.availableDepartments().find((department) => department.id === departmentId) ?? null;
  });
  readonly selectedUpdateDepartmentHead = computed(() => {
    const department = this.selectedUpdateDepartment();
    const editingUser = this.editingUser();
    if (!department) {
      return null;
    }

    return this.activeDepartmentHead(department.id, editingUser?.id ?? null);
  });
  readonly selectedDepartmentRoleWarning = computed(() => {
    const department = this.selectedDepartment();
    if (!department) {
      return '';
    }

    if (this.selectedRole() === 'ENSEIGNANT' && !this.departmentHasActiveHead(department.id)) {
      return "Ce departement n'a pas encore de chef actif. La creation d'un enseignant y restera bloquee tant qu'un chef de departement n'est pas cree.";
    }

    if (this.selectedRole() === 'CHEF_DEPARTEMENT' && this.departmentHasActiveHead(department.id)) {
      return 'Ce departement a deja un chef actif. Choisissez un autre departement pour creer un nouveau chef.';
    }

    return '';
  });
  readonly selectedUpdateDepartmentRoleWarning = computed(() => {
    const department = this.selectedUpdateDepartment();
    const editingUser = this.editingUser();
    if (!department || !editingUser) {
      return '';
    }

    if (this.selectedUpdateRole() === 'ENSEIGNANT' && !this.departmentHasActiveHead(department.id, editingUser.id)) {
      return "Ce departement n'a pas de chef actif en dehors de ce compte. Un enseignant doit etre rattache a un departement avec chef actif.";
    }

    if (this.selectedUpdateRole() === 'CHEF_DEPARTEMENT' && this.departmentHasActiveHead(department.id, editingUser.id)) {
      return 'Ce departement a deja un chef actif. Choisissez un autre departement ou laissez le chef actuel en poste.';
    }

    return '';
  });

  constructor() {
    this.loadData();
  }

  loadData() {
    this.loading.set(true);
    this.errorMessage.set('');

    forkJoin({
      users: this.usersService.getUsers(),
      departments: this.usersService.getDepartments()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ users, departments }) => {
          this.users.set(users);
          this.availableDepartments.set(departments);
          this.loading.set(false);
          if (users.length <= 2) {
            this.showFullHistory.set(false);
          }

          const currentDepartmentId = this.createForm.controls.departmentId.value;
          if (currentDepartmentId && !departments.some((department) => String(department.id) === currentDepartmentId)) {
            this.createForm.controls.departmentId.setValue('');
          }

          const updateDepartmentId = this.updateForm.controls.departmentId.value;
          if (updateDepartmentId && !departments.some((department) => String(department.id) === updateDepartmentId)) {
            this.updateForm.controls.departmentId.setValue('');
          }

          const editingUserId = this.editingUserId();
          if (editingUserId != null && !users.some((user) => user.id === editingUserId)) {
            this.cancelEditUser();
          }
        },
        error: (error: unknown) => {
          this.loading.set(false);
          const message = extractErrorMessage(error, 'Impossible de charger les utilisateurs.');
          this.errorMessage.set(message);
          this.toastService.error('Utilisateurs indisponibles', message);
        }
      });
  }

  createUser() {
    if (!this.canManageUsers()) {
      this.errorMessage.set('Seul le super-administrateur peut creer un utilisateur.');
      return;
    }

    if (this.createForm.invalid || this.saving()) {
      this.createForm.markAllAsTouched();
      const validationMessage = this.buildCreateFormValidationMessage();
      this.errorMessage.set(validationMessage);
      this.toastService.warning('Formulaire incomplet', validationMessage);
      return;
    }

    this.errorMessage.set('');
    this.successMessage.set('');

    const rawValue = this.createForm.getRawValue();
    const departmentId = Number(rawValue.departmentId);
    const selectedDepartment = this.availableDepartments().find((department) => department.id === departmentId) ?? null;

    if (!selectedDepartment) {
      this.errorMessage.set('Veuillez selectionner un departement valide.');
      return;
    }

    if (rawValue.role === 'ENSEIGNANT' && !this.departmentHasActiveHead(selectedDepartment.id)) {
      this.errorMessage.set(
        "Impossible de creer cet enseignant: le departement selectionne n'a pas encore de chef de departement actif."
      );
      return;
    }

    if (rawValue.role === 'CHEF_DEPARTEMENT' && this.departmentHasActiveHead(selectedDepartment.id)) {
      this.errorMessage.set('Ce departement a deja un chef de departement actif.');
      return;
    }

    this.saving.set(true);

    const payload: CreateUserPayload = {
      firstName: rawValue.firstName.trim(),
      lastName: rawValue.lastName.trim(),
      email: rawValue.email.trim(),
      password: rawValue.password,
      role: rawValue.role,
      teacherType: rawValue.role === 'ENSEIGNANT' ? rawValue.teacherType : null,
      departmentId: selectedDepartment.id,
      departmentName: null,
      isActive: rawValue.isActive
    };

    this.usersService
      .createUser(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.successMessage.set('Compte cree avec succes.');
          this.toastService.success('Compte cree', 'Le nouveau compte a ete ajoute avec succes.');
          this.createForm.reset({
            firstName: '',
            lastName: '',
            email: '',
            role: 'ENSEIGNANT',
            teacherType: 'PERMANENT',
            departmentId: '',
            password: '',
            confirmPassword: '',
            isActive: true
          });
          this.showCreateForm.set(false);
          this.loadData();
        },
        error: (error: unknown) => {
          this.saving.set(false);
          const message = extractErrorMessage(error, "Creation de l'utilisateur impossible.");
          this.errorMessage.set(message);
          this.toastService.error('Creation impossible', message);
        }
      });
  }

  toggleCreateForm() {
    if (!this.canManageUsers() || this.saving()) {
      return;
    }

    this.showCreateForm.update((value) => {
      const nextValue = !value;
      if (nextValue) {
        this.cancelEditUser();
      }
      return nextValue;
    });
  }

  toggleHistoryVisibility() {
    if (!this.hasHistoryToggle()) {
      return;
    }

    this.showFullHistory.update((value) => !value);
  }

  canEditUser(user: UserResponse) {
    return this.canManageUsers() && user.role !== 'SUPER_ADMIN' && this.currentUser()?.id !== user.id;
  }

  startEditUser(user: UserResponse) {
    if (!this.canEditUser(user) || this.saving()) {
      return;
    }

    if (this.editingUserId() === user.id) {
      this.cancelEditUser();
      return;
    }

    this.errorMessage.set('');
    this.successMessage.set('');
    this.showCreateForm.set(false);
    this.editingUserId.set(user.id);
    this.patchUpdateForm(user);
  }

  cancelEditUser() {
    this.editingUserId.set(null);
    this.updateForm.reset({
      firstName: '',
      lastName: '',
      email: '',
      role: 'ENSEIGNANT',
      teacherType: 'PERMANENT',
      departmentId: '',
      isActive: true
    });
  }

  updateUser() {
    const user = this.editingUser();
    if (!user) {
      this.errorMessage.set('Aucun utilisateur selectionne pour modification.');
      return;
    }

    if (!this.canManageUsers()) {
      this.errorMessage.set('Seul le super-administrateur peut modifier un utilisateur.');
      return;
    }

    if (this.updateForm.invalid || this.saving()) {
      this.updateForm.markAllAsTouched();
      const validationMessage = this.buildUpdateFormValidationMessage();
      this.errorMessage.set(validationMessage);
      this.toastService.warning('Formulaire incomplet', validationMessage);
      return;
    }

    this.errorMessage.set('');
    this.successMessage.set('');

    const rawValue = this.updateForm.getRawValue();
    const departmentId = Number(rawValue.departmentId);
    const selectedDepartment = this.availableDepartments().find((department) => department.id === departmentId) ?? null;

    if (!selectedDepartment) {
      this.errorMessage.set('Veuillez selectionner un departement valide.');
      return;
    }

    if (rawValue.role === 'ENSEIGNANT' && !this.departmentHasActiveHead(selectedDepartment.id, user.id)) {
      this.errorMessage.set(
        "Impossible de rattacher cet enseignant: le departement selectionne n'a pas de chef de departement actif."
      );
      return;
    }

    if (rawValue.role === 'CHEF_DEPARTEMENT' && this.departmentHasActiveHead(selectedDepartment.id, user.id)) {
      this.errorMessage.set('Ce departement a deja un chef de departement actif.');
      return;
    }

    this.saving.set(true);

    const payload: UpdateUserPayload = {
      firstName: rawValue.firstName.trim(),
      lastName: rawValue.lastName.trim(),
      email: rawValue.email.trim(),
      role: rawValue.role,
      teacherType: rawValue.role === 'ENSEIGNANT' ? rawValue.teacherType : null,
      departmentId: selectedDepartment.id,
      isActive: rawValue.isActive
    };

    this.usersService
      .updateUser(user.id, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.successMessage.set('Utilisateur modifie avec succes.');
          this.toastService.success('Utilisateur modifie', 'Les informations du compte ont ete mises a jour.');
          this.cancelEditUser();
          this.loadData();
        },
        error: (error: unknown) => {
          this.saving.set(false);
          const message = extractErrorMessage(error, 'Mise a jour utilisateur impossible.');
          this.errorMessage.set(message);
          this.toastService.error('Mise a jour impossible', message);
        }
      });
  }

  deleteUser(user: UserResponse) {
    if (!this.canManageUsers()) {
      this.errorMessage.set('Vous etes en mode lecture seule sur cette page.');
      return;
    }

    if (user.role === 'SUPER_ADMIN') {
      this.errorMessage.set('Ce compte est protege et ne peut pas etre supprime depuis cet espace.');
      return;
    }

    if (!confirm(`Supprimer l'utilisateur ${user.firstName} ${user.lastName} ?`)) {
      return;
    }

    this.errorMessage.set('');
    this.successMessage.set('');

    this.usersService
      .deleteUser(user.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.successMessage.set('Utilisateur supprime avec succes.');
          this.toastService.success('Utilisateur supprime', 'Le compte a ete retire avec succes.');
          this.loadData();
        },
        error: (error: unknown) => {
          const message = extractErrorMessage(error, 'Suppression utilisateur impossible.');
          this.errorMessage.set(message);
          this.toastService.error('Suppression impossible', message);
        }
      });
  }

  roleLabel(role: RoleType) {
    switch (role) {
      case 'ENSEIGNANT':
        return 'Enseignant';
      case 'CHEF_DEPARTEMENT':
        return 'Chef de departement';
      case 'ADMINISTRATION':
        return 'Administration';
      case 'SUPER_ADMIN':
        return 'Super administrateur';
    }
  }

  teacherTypeLabel(teacherType: TeacherType | null) {
    if (!teacherType) {
      return '-';
    }

    return teacherType === 'VACATAIRE' ? 'Vacataire' : 'Permanent';
  }

  hasUpdateDepartmentError() {
    return this.updateForm.controls.departmentId.invalid && this.updateForm.controls.departmentId.touched;
  }

  hasUpdateEmailError() {
    return this.updateForm.controls.email.invalid && this.updateForm.controls.email.touched;
  }

  hasUpdateFirstNameError() {
    return this.updateForm.controls.firstName.invalid && this.updateForm.controls.firstName.touched;
  }

  hasUpdateLastNameError() {
    return this.updateForm.controls.lastName.invalid && this.updateForm.controls.lastName.touched;
  }

  updateFormValidationMessage() {
    if (!this.updateForm.touched || !this.updateForm.invalid) {
      return '';
    }

    return this.buildUpdateFormValidationMessage();
  }

  hasCreateDepartmentError() {
    return this.createForm.controls.departmentId.invalid && this.createForm.controls.departmentId.touched;
  }

  hasCreateEmailError() {
    return this.createForm.controls.email.invalid && this.createForm.controls.email.touched;
  }

  hasCreateFirstNameError() {
    return this.createForm.controls.firstName.invalid && this.createForm.controls.firstName.touched;
  }

  hasCreateLastNameError() {
    return this.createForm.controls.lastName.invalid && this.createForm.controls.lastName.touched;
  }

  hasCreatePasswordStrengthError() {
    const passwordControl = this.createForm.controls.password;
    return passwordControl.invalid && passwordControl.touched;
  }

  hasCreateConfirmPasswordStrengthError() {
    const confirmPasswordControl = this.createForm.controls.confirmPassword;
    return confirmPasswordControl.invalid && confirmPasswordControl.touched;
  }

  hasCreatePasswordMismatch() {
    return (
      this.createForm.hasError('passwordMismatch') &&
      (this.createForm.controls.password.touched || this.createForm.controls.confirmPassword.touched)
    );
  }

  createFormValidationMessage() {
    if (!this.createForm.touched || !this.createForm.invalid) {
      return '';
    }

    return this.buildCreateFormValidationMessage();
  }

  departmentOptionLabel(department: Department) {
    return department.name;
  }

  private activeDepartmentHead(departmentId: number, excludedUserId: number | null = null) {
    return (
      this.users()
        .filter(
          (user) =>
            user.role === 'CHEF_DEPARTEMENT' &&
            user.isActive &&
            user.departmentId === departmentId &&
            (excludedUserId == null || user.id !== excludedUserId)
        )
        .sort((first, second) => first.id - second.id)[0] ?? null
    );
  }

  private departmentHasActiveHead(departmentId: number, excludedUserId: number | null = null) {
    return this.activeDepartmentHead(departmentId, excludedUserId) !== null;
  }

  private patchUpdateForm(user: UserResponse) {
    this.updateForm.reset({
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role === 'SUPER_ADMIN' ? 'ADMINISTRATION' : user.role,
      teacherType: user.teacherType ?? 'PERMANENT',
      departmentId: user.departmentId != null ? String(user.departmentId) : '',
      isActive: user.isActive
    });
  }

  private roleDescription(role: RoleType) {
    switch (role) {
      case 'ENSEIGNANT':
        return "Compte enseignant pour les declarations d'activites, la disponibilite et le suivi individuel.";
      case 'CHEF_DEPARTEMENT':
        return 'Compte chef de departement pour la validation departementale et le pilotage du departement.';
      case 'ADMINISTRATION':
        return "Compte administration pour le tableau de bord institutionnel, la validation finale, les primes de performance et les rapports institutionnels.";
      default:
        return 'Selectionnez le role qui correspond aux responsabilites du futur utilisateur.';
    }
  }

  private buildCreateFormValidationMessage() {
    const invalidFields: string[] = [];

    if (this.createForm.controls.firstName.invalid) {
      invalidFields.push('le prenom');
    }

    if (this.createForm.controls.lastName.invalid) {
      invalidFields.push('le nom');
    }

    if (this.createForm.controls.email.invalid) {
      invalidFields.push("l'email institutionnel");
    }

    if (this.createForm.controls.departmentId.invalid) {
      invalidFields.push('le departement');
    }

    if (this.createForm.controls.role.value === 'ENSEIGNANT' && this.createForm.controls.teacherType.invalid) {
      invalidFields.push("le type d'enseignant");
    }

    if (this.createForm.controls.password.invalid) {
      invalidFields.push('un mot de passe valide');
    }

    if (this.createForm.controls.confirmPassword.invalid) {
      invalidFields.push('la confirmation du mot de passe');
    }

    if (this.createForm.hasError('passwordMismatch')) {
      invalidFields.push('des mots de passe identiques');
    }

    if (invalidFields.length === 0) {
      return 'Veuillez corriger le formulaire avant de creer le compte.';
    }

    return `Veuillez verifier ${invalidFields.join(', ')} avant de creer le compte.`;
  }

  private buildUpdateFormValidationMessage() {
    const invalidFields: string[] = [];

    if (this.updateForm.controls.firstName.invalid) {
      invalidFields.push('le prenom');
    }

    if (this.updateForm.controls.lastName.invalid) {
      invalidFields.push('le nom');
    }

    if (this.updateForm.controls.email.invalid) {
      invalidFields.push("l'email institutionnel");
    }

    if (this.updateForm.controls.departmentId.invalid) {
      invalidFields.push('le departement');
    }

    if (this.updateForm.controls.role.value === 'ENSEIGNANT' && this.updateForm.controls.teacherType.invalid) {
      invalidFields.push("le type d'enseignant");
    }

    if (invalidFields.length === 0) {
      return 'Veuillez corriger le formulaire avant de modifier le compte.';
    }

    return `Veuillez verifier ${invalidFields.join(', ')} avant de modifier le compte.`;
  }
}
