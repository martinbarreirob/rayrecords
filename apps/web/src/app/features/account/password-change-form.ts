import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { checklistPasses, passwordChecklist } from './account-logic';
import { PasswordChecklist, PasswordInput } from './password-fields';

/** Text for a refused change: the wrong current password is the usual one. */
export function passwordChangeError(error: unknown): string {
  if (apiErrorCode(error) === 'invalid_password') return 'La contraseña actual no es correcta.';
  if (error instanceof HttpErrorResponse && error.status === 429) {
    return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  }
  return apiErrorMessage(error, 'No se pudo cambiar la contraseña. Inténtalo de nuevo.');
}

/**
 * Changes the own password: the current one, the new one and its confirmation, with the rules
 * ticked while typing. The button waits until every rule is met. On success the boxes empty and
 * `changed` is emitted; the server keeps this session and closes the others.
 */
@Component({
  selector: 'app-password-change-form',
  imports: [PasswordInput, PasswordChecklist],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    form {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      max-width: 28rem;
    }

    .alert {
      margin: 0;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }

    @include bp.below(tablet) {
      form {
        max-width: none;
      }

      .actions .btn {
        flex: 1 1 auto;
      }
    }
  `,
  template: `
    <form novalidate [attr.aria-label]="'Cambiar la contraseña'" (submit)="submit($event)">
      <app-password-input
        label="Contraseña actual"
        [inputId]="idPrefix() + '-current'"
        name="currentPassword"
        autocomplete="current-password"
        [(value)]="current"
      />
      <app-password-input
        label="Contraseña nueva"
        [inputId]="idPrefix() + '-new'"
        name="newPassword"
        [describedBy]="idPrefix() + '-rules'"
        [(value)]="next"
      />
      <app-password-input
        label="Repite la contraseña nueva"
        [inputId]="idPrefix() + '-confirm'"
        name="confirmPassword"
        [invalid]="confirm().length > 0 && confirm() !== next()"
        [(value)]="confirm"
      />
      <app-password-checklist [listId]="idPrefix() + '-rules'" [checks]="checks()" />
      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
      <div class="actions">
        <button type="submit" class="btn primary" [disabled]="!ready() || busy()">
          {{ busy() ? 'Guardando…' : submitLabel() }}
        </button>
      </div>
    </form>
  `,
})
export class PasswordChangeForm {
  private readonly api = inject(ApiClient);

  /** The account's username: the new password must not contain it. */
  readonly username = input.required<string>();
  readonly submitLabel = input('Cambiar contraseña');
  readonly idPrefix = input('password');
  readonly changed = output<void>();

  protected readonly current = signal('');
  protected readonly next = signal('');
  protected readonly confirm = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected readonly checks = computed(() =>
    passwordChecklist(this.next(), this.confirm(), {
      username: this.username(),
      ...(this.current() && { currentPassword: this.current() }),
    }),
  );
  protected readonly ready = computed(
    () => this.current().length > 0 && checklistPasses(this.checks()),
  );

  protected submit(event: Event): void {
    event.preventDefault();
    if (!this.ready() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api
      .changePassword({ currentPassword: this.current(), newPassword: this.next() })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.current.set('');
          this.next.set('');
          this.confirm.set('');
          this.changed.emit();
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.error.set(passwordChangeError(error));
        },
      });
  }
}
