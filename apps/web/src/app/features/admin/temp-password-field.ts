import { Component, computed, input, model } from '@angular/core';
import { checkPasswordRules, passwordProblems } from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { PasswordChecklist } from '../account/password-fields';
import { generatePassword } from './users-logic';

/** Whether `password` meets every rule for `username` (what «Asignar» and «Crear» wait for). */
export function temporaryPasswordOk(password: string, username: string): boolean {
  return passwordProblems(password, { username }).length === 0;
}

/**
 * A temporary password typed by an admin, or generated with «Generar», with the rules it must meet
 * ticked live under it. The admin types it once, so there is no confirmation. Used on the user page
 * (Seguridad) and in «Nuevo usuario».
 */
@Component({
  selector: 'app-temp-password-field',
  imports: [Icon, PasswordChecklist],
  styles: `
    /* Its rows take part in the layout around it, as if they were written there. */
    :host {
      display: contents;
    }

    .password-row {
      display: flex;
      gap: var(--space-2);
    }

    .password-row .input {
      flex: 1 1 auto;
      min-width: 0;
    }

    @media (width <= 767px) {
      .password-row {
        flex-direction: column;
      }
    }
  `,
  template: `
    <div class="password-row">
      <label class="sr-only" [for]="inputId()">Contraseña temporal</label>
      <input
        #box
        class="input"
        name="temporaryPassword"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        [id]="inputId()"
        [attr.aria-describedby]="describedBy()"
        [attr.aria-invalid]="invalid() ? 'true' : null"
        [value]="value()"
        (input)="value.set(box.value)"
      />
      <button type="button" class="btn generate" (click)="generate()">
        <app-icon name="refresh" />
        Generar
      </button>
    </div>
    <app-password-checklist [listId]="rulesId()" [checks]="checks()" />
  `,
})
export class TempPasswordField {
  readonly inputId = input.required<string>();
  readonly rulesId = input.required<string>();
  /** The account's username: the password must not contain it. */
  readonly username = input.required<string>();
  /** The form refused it: the field is marked and points to `errorId` too. */
  readonly invalid = input(false);
  readonly errorId = input('');
  readonly value = model('');

  protected readonly checks = computed(() =>
    checkPasswordRules(this.value(), { username: this.username() }),
  );
  protected readonly describedBy = computed(() =>
    this.invalid() && this.errorId() ? `${this.rulesId()} ${this.errorId()}` : this.rulesId(),
  );

  protected generate(): void {
    this.value.set(generatePassword(this.username()));
  }
}
