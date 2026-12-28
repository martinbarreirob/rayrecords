import { Component, ElementRef, input, model, signal, viewChild } from '@angular/core';
import { Icon } from '../../core/ui/icon';
import type { PasswordCheck } from './account-logic';

/**
 * A password box with its label above and a button to show what was typed, as on the login
 * screen. Used by the account, the forced change, the reset link and the administration.
 */
@Component({
  selector: 'app-password-input',
  imports: [Icon],
  styles: `
    :host {
      display: block;
    }

    .pass {
      position: relative;
      display: block;
    }

    .pass .input {
      padding-right: var(--control-height);
    }

    .reveal {
      position: absolute;
      top: 0;
      right: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--control-height);
      height: 100%;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }

    .reveal:hover {
      color: var(--text);
    }
  `,
  template: `
    <label class="field">
      <span>{{ label() }}</span>
      <span class="pass">
        <input
          #box
          class="input"
          [id]="inputId()"
          [name]="name()"
          [type]="shown() ? 'text' : 'password'"
          [attr.autocomplete]="autocomplete()"
          autocapitalize="none"
          spellcheck="false"
          required
          [attr.enterkeyhint]="enterKeyHint() || null"
          [attr.aria-invalid]="invalid() ? 'true' : null"
          [attr.aria-describedby]="describedBy() || null"
          [value]="value()"
          (input)="value.set(box.value)"
        />
        <button
          type="button"
          class="reveal"
          [attr.aria-label]="shown() ? 'Ocultar la contraseña' : 'Mostrar la contraseña'"
          [attr.aria-pressed]="shown()"
          (click)="shown.set(!shown())"
        >
          <app-icon [name]="shown() ? 'eye-off' : 'eye'" />
        </button>
      </span>
    </label>
  `,
})
export class PasswordInput {
  readonly label = input.required<string>();
  readonly inputId = input.required<string>();
  readonly name = input('password');
  /** `current-password` for the one in use, `new-password` for a new one. */
  readonly autocomplete = input('new-password');
  /** What the Enter key of a phone's keyboard says. */
  readonly enterKeyHint = input('');
  readonly invalid = input(false);
  readonly describedBy = input('');
  readonly value = model('');
  /** The box itself, for whoever has to focus it or read what a password manager put in it. */
  readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  protected readonly shown = signal(false);
}

/**
 * The rules a new password must meet, ticked live while it is typed. The list is a polite live
 * region, so a screen reader hears when a rule becomes met.
 */
@Component({
  selector: 'app-password-checklist',
  imports: [Icon],
  styles: `
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: var(--text-sm);
    }

    li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      color: var(--muted);
    }

    li.ok {
      color: var(--success);
    }
  `,
  template: `
    <ul [id]="listId()" aria-live="polite" aria-label="Requisitos de la contraseña">
      @for (check of checks(); track check.id) {
        <li [class.ok]="check.ok">
          <app-icon [name]="check.ok ? 'check' : 'minus'" />
          <span>{{ check.label }}</span>
          <span class="sr-only">{{ check.ok ? '(cumplido)' : '(pendiente)' }}</span>
        </li>
      }
    </ul>
  `,
})
export class PasswordChecklist {
  readonly checks = input.required<readonly PasswordCheck[]>();
  readonly listId = input('password-rules');
}
