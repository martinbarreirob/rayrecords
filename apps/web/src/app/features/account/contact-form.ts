import { Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CONTACT_LIMITS, type ContactDraft, type ContactField } from './account-logic';

/**
 * The contact fields of an account (name to show, email, phone and postal address), as floating
 * label boxes. It only edits the draft: the screen that hosts it decides when to save. Shared by
 * «Mi cuenta» and the user page of the administration.
 */
@Component({
  selector: 'app-contact-form',
  imports: [FormsModule],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    :host,
    fieldset {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-3);
    }

    .wide {
      grid-column: 1 / -1;
    }

    @include bp.below(tablet) {
      :host,
      fieldset {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
  template: `
    <label class="float-field wide">
      <input
        class="input"
        [id]="idPrefix() + '-displayName'"
        name="displayName"
        autocomplete="name"
        placeholder="Ana García"
        [attr.maxlength]="limits.displayName"
        [attr.aria-invalid]="invalid() === 'displayName' ? 'true' : null"
        [attr.aria-describedby]="invalid() === 'displayName' ? errorId() : null"
        [ngModelOptions]="{ standalone: true }"
        [ngModel]="draft().displayName"
        (ngModelChange)="patch('displayName', $event)"
      />
      <span class="float-label">Nombre visible</span>
    </label>
    <label class="float-field">
      <input
        class="input"
        [id]="idPrefix() + '-email'"
        name="email"
        type="email"
        inputmode="email"
        autocomplete="email"
        autocapitalize="none"
        spellcheck="false"
        placeholder="ana@ejemplo.es"
        [attr.maxlength]="limits.email"
        [attr.aria-invalid]="invalid() === 'email' ? 'true' : null"
        [attr.aria-describedby]="invalid() === 'email' ? errorId() : null"
        [ngModelOptions]="{ standalone: true }"
        [ngModel]="draft().email"
        (ngModelChange)="patch('email', $event)"
      />
      <span class="float-label">Correo electrónico</span>
    </label>
    <label class="float-field">
      <input
        class="input"
        [id]="idPrefix() + '-phone'"
        name="phone"
        type="tel"
        inputmode="tel"
        autocomplete="tel"
        placeholder="600 123 456"
        [attr.maxlength]="limits.phone"
        [attr.aria-invalid]="invalid() === 'phone' ? 'true' : null"
        [attr.aria-describedby]="invalid() === 'phone' ? errorId() : null"
        [ngModelOptions]="{ standalone: true }"
        [ngModel]="draft().phone"
        (ngModelChange)="patch('phone', $event)"
      />
      <span class="float-label">Teléfono</span>
    </label>

    <fieldset class="wide">
      <legend>Dirección postal (opcional)</legend>
      <label class="float-field wide">
        <input
          class="input"
          [id]="idPrefix() + '-line1'"
          name="line1"
          autocomplete="address-line1"
          placeholder="Calle Mayor 12"
          [attr.maxlength]="limits.line1"
          [attr.aria-invalid]="invalid() === 'line1' ? 'true' : null"
          [attr.aria-describedby]="invalid() === 'line1' ? errorId() : null"
          [ngModelOptions]="{ standalone: true }"
          [ngModel]="draft().line1"
          (ngModelChange)="patch('line1', $event)"
        />
        <span class="float-label">Dirección</span>
      </label>
      <label class="float-field wide">
        <input
          class="input"
          [id]="idPrefix() + '-line2'"
          name="line2"
          autocomplete="address-line2"
          placeholder="2.º B"
          [attr.maxlength]="limits.line2"
          [ngModelOptions]="{ standalone: true }"
          [ngModel]="draft().line2"
          (ngModelChange)="patch('line2', $event)"
        />
        <span class="float-label">Piso, puerta… (opcional)</span>
      </label>
      <label class="float-field">
        <input
          class="input"
          [id]="idPrefix() + '-postalCode'"
          name="postalCode"
          autocomplete="postal-code"
          inputmode="numeric"
          placeholder="28013"
          [attr.maxlength]="limits.postalCode"
          [attr.aria-invalid]="invalid() === 'postalCode' ? 'true' : null"
          [attr.aria-describedby]="invalid() === 'postalCode' ? errorId() : null"
          [ngModelOptions]="{ standalone: true }"
          [ngModel]="draft().postalCode"
          (ngModelChange)="patch('postalCode', $event)"
        />
        <span class="float-label">Código postal</span>
      </label>
      <label class="float-field">
        <input
          class="input"
          [id]="idPrefix() + '-city'"
          name="city"
          autocomplete="address-level2"
          placeholder="Madrid"
          [attr.maxlength]="limits.city"
          [attr.aria-invalid]="invalid() === 'city' ? 'true' : null"
          [attr.aria-describedby]="invalid() === 'city' ? errorId() : null"
          [ngModelOptions]="{ standalone: true }"
          [ngModel]="draft().city"
          (ngModelChange)="patch('city', $event)"
        />
        <span class="float-label">Ciudad</span>
      </label>
      <label class="float-field">
        <input
          class="input"
          [id]="idPrefix() + '-province'"
          name="province"
          autocomplete="address-level1"
          placeholder="Madrid"
          [attr.maxlength]="limits.province"
          [ngModelOptions]="{ standalone: true }"
          [ngModel]="draft().province"
          (ngModelChange)="patch('province', $event)"
        />
        <span class="float-label">Provincia (opcional)</span>
      </label>
      <label class="float-field">
        <input
          class="input"
          [id]="idPrefix() + '-country'"
          name="country"
          autocomplete="country-name"
          placeholder="España"
          [attr.maxlength]="limits.country"
          [attr.aria-invalid]="invalid() === 'country' ? 'true' : null"
          [attr.aria-describedby]="invalid() === 'country' ? errorId() : null"
          [ngModelOptions]="{ standalone: true }"
          [ngModel]="draft().country"
          (ngModelChange)="patch('country', $event)"
        />
        <span class="float-label">País</span>
      </label>
    </fieldset>
  `,
})
export class ContactForm {
  readonly draft = model.required<ContactDraft>();
  /** The field the last check failed on, marked in red. */
  readonly invalid = input<ContactField | null>(null);
  /** Id of the message about the invalid field, read out with it. */
  readonly errorId = input<string | null>(null);
  /** Keeps the ids unique when two forms could share a page. */
  readonly idPrefix = input('contact');

  protected readonly limits = CONTACT_LIMITS;

  protected patch(field: ContactField, value: string | null): void {
    this.draft.update((draft) => ({ ...draft, [field]: value ?? '' }));
  }
}
