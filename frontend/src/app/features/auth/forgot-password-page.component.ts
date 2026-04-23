import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { extractErrorMessage } from '../../core/utils/http-error.util';

const ESPRIT_EMAIL_PATTERN = /^[^\s@]+@esprit\.tn$/i;
const STRONG_PASSWORD_PATTERN = /^(?=.*[^A-Za-z0-9])(?=\S+$).{8,}$/;
const VERIFICATION_CODE_PATTERN = /^\d{6}$/;

function matchingFieldsValidator(firstControlName: string, secondControlName: string, errorKey: string) {
  return (control: AbstractControl): ValidationErrors | null => {
    const firstValue = control.get(firstControlName)?.value;
    const secondValue = control.get(secondControlName)?.value;

    if (!firstValue || !secondValue || firstValue === secondValue) {
      return null;
    }

    return { [errorKey]: true };
  };
}

@Component({
  selector: 'app-forgot-password-page',
  imports: [ReactiveFormsModule],
  templateUrl: './forgot-password-page.component.html',
  styleUrl: './forgot-password-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ForgotPasswordPageComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly recoveryStep = signal<'request' | 'confirm'>('request');
  readonly recoverySubmitting = signal(false);
  readonly recoveryErrorMessage = signal('');
  readonly recoverySuccessMessage = signal('');

  readonly resetRequestForm = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.pattern(ESPRIT_EMAIL_PATTERN)]]
  });

  readonly resetConfirmForm = this.formBuilder.nonNullable.group(
    {
      email: ['', [Validators.required, Validators.email, Validators.pattern(ESPRIT_EMAIL_PATTERN)]],
      code: ['', [Validators.required, Validators.pattern(VERIFICATION_CODE_PATTERN)]],
      newPassword: ['', [Validators.required, Validators.minLength(8), Validators.pattern(STRONG_PASSWORD_PATTERN)]],
      confirmPassword: ['', [Validators.required, Validators.minLength(8), Validators.pattern(STRONG_PASSWORD_PATTERN)]]
    },
    { validators: matchingFieldsValidator('newPassword', 'confirmPassword', 'passwordMismatch') }
  );

  constructor() {
    const email = this.route.snapshot.queryParamMap.get('email')?.trim() ?? '';
    if (email) {
      this.resetRequestForm.controls.email.setValue(email);
      this.resetConfirmForm.controls.email.setValue(email);
    }
  }

  requestPasswordReset() {
    if (this.resetRequestForm.invalid || this.recoverySubmitting()) {
      this.resetRequestForm.markAllAsTouched();
      return;
    }

    const email = this.resetRequestForm.controls.email.value.trim();

    this.recoverySubmitting.set(true);
    this.recoveryErrorMessage.set('');
    this.recoverySuccessMessage.set('');

    this.authService
      .requestPasswordReset({ email })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.recoverySubmitting.set(false);
          this.recoveryStep.set('confirm');
          this.recoverySuccessMessage.set(`${response.message} Saisissez le code recu et choisissez un nouveau mot de passe.`);
          this.resetConfirmForm.patchValue({
            email,
            code: '',
            newPassword: '',
            confirmPassword: ''
          });
        },
        error: (error: unknown) => {
          this.recoverySubmitting.set(false);
          this.recoveryErrorMessage.set(
            extractErrorMessage(error, "La demande de reinitialisation n'a pas pu etre envoyee.")
          );
        }
      });
  }

  confirmPasswordReset() {
    if (this.resetConfirmForm.invalid || this.recoverySubmitting()) {
      this.resetConfirmForm.markAllAsTouched();
      return;
    }

    const formValue = this.resetConfirmForm.getRawValue();

    this.recoverySubmitting.set(true);
    this.recoveryErrorMessage.set('');
    this.recoverySuccessMessage.set('');

    this.authService
      .confirmPasswordReset({
        email: formValue.email.trim(),
        code: formValue.code.trim(),
        newPassword: formValue.newPassword
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.recoverySubmitting.set(false);
          this.recoverySuccessMessage.set('Mot de passe reinitialise. Connexion automatique en cours...');
          void this.router.navigateByUrl(this.authService.defaultRoute());
        },
        error: (error: unknown) => {
          this.recoverySubmitting.set(false);
          this.recoveryErrorMessage.set(
            extractErrorMessage(error, "La verification du code a echoue. Verifiez le code et recommencez.")
          );
        }
      });
  }

  goBackToPasswordResetRequest() {
    const email = this.resetConfirmForm.controls.email.value.trim();
    this.recoveryStep.set('request');
    this.recoveryErrorMessage.set('');
    this.recoverySuccessMessage.set('');
    this.resetRequestForm.controls.email.setValue(email);
  }

  hasPasswordResetMismatch() {
    return (
      this.resetConfirmForm.hasError('passwordMismatch') &&
      (this.resetConfirmForm.controls.newPassword.touched || this.resetConfirmForm.controls.confirmPassword.touched)
    );
  }

  goBackToLogin() {
    void this.router.navigate(['/login'], {
      queryParams: this.resetRequestForm.controls.email.value.trim()
        ? { email: this.resetRequestForm.controls.email.value.trim() }
        : undefined
    });
  }
}
