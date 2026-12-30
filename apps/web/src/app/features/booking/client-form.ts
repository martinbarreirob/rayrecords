import { Component, computed, input, model, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  EMAIL_MAX_LENGTH,
  PHONE_MAX_LENGTH,
  isEmail,
  isPhone,
  type PublicBookingPage,
} from '@rayrecords/shared';

/** What the client types; `website` is the trap, which only a robot fills in. */
export interface Contact {
  name: string;
  phone: string;
  email: string;
  website: string;
}

export const NO_CONTACT: Contact = { name: '', phone: '', email: '', website: '' };

/** Who the appointment is for. While it is sent, its button becomes the disc of the page that follows. */
@Component({
  selector: 'app-client-form',
  imports: [RouterLink],
  styles: `
    @use './booking' as booking;

    @include booking.texts;

    form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    /* Under 16px a phone zooms the page in when the field takes the focus. */
    .input {
      font-size: 16px;
    }

    .field,
    .muted {
      transition: opacity var(--motion-slow);
    }

    .sending :is(.field, .muted) {
      opacity: 0.35;
    }

    .field-error {
      animation: rise-in var(--motion) var(--ease);
      --from-y: -4px;
    }

    .trap {
      position: absolute;
      left: -9999px;
    }

    .main-action {
      @include booking.press;

      align-self: center;
      overflow: hidden;
      transition:
        transform var(--motion-slow) var(--ease-glide),
        width var(--motion-glide) var(--ease-glide),
        padding var(--motion-glide) var(--ease-glide),
        background-color var(--motion-fast);
    }

    .sending .main-action {
      width: 56px;
      padding: 0;
    }

    .spinner {
      width: 24px;
      height: 24px;
      border: 3px solid color-mix(in srgb, currentcolor 35%, transparent);
      border-top-color: currentcolor;
      border-radius: 50%;
      animation:
        fade-in var(--motion-slow) var(--ease),
        turn 0.7s linear infinite;
    }
  `,
  template: `
    @let page = business();
    @let typed = contact();
    <form class="card" novalidate [class.sending]="sending()" (submit)="submit($event)">
      @for (field of fields; track field.key) {
        <label class="field">
          <span>{{ field.label }}</span>
          <input
            class="input"
            [id]="'booking-' + field.key"
            [type]="field.type"
            [name]="field.autocomplete"
            [attr.autocomplete]="field.autocomplete"
            [attr.maxlength]="field.max"
            [attr.aria-describedby]="'booking-' + field.key + '-problem'"
            [attr.aria-invalid]="tried() && problems()[field.key] !== ''"
            [value]="typed[field.key]"
            (input)="type(field.key, $event)"
          />
          <span [id]="'booking-' + field.key + '-problem'">
            @if (tried() && problems()[field.key]; as problem) {
              <span class="field-error">{{ problem }}</span>
            }
          </span>
        </label>
      }
      <!-- Out of sight and of the keyboard: only a robot fills it in. -->
      <label class="trap" aria-hidden="true"
        >Web
        <input
          name="website"
          tabindex="-1"
          autocomplete="off"
          [value]="typed.website"
          (input)="type('website', $event)"
        />
      </label>
      @if (error()) {
        <p class="alert" role="alert">{{ error() }}</p>
      }
      <button
        type="submit"
        class="btn primary main-action"
        [class.seal]="sending()"
        [attr.aria-disabled]="sending()"
      >
        @if (sending()) {
          <span class="spinner" role="status" aria-label="Reservando…"></span>
        } @else {
          {{ page.autoConfirm ? 'Reservar cita' : 'Pedir cita' }}
        }
      </button>
      @if (!page.autoConfirm) {
        <p class="muted">Te guardamos la hora y te avisamos por email cuando la confirmemos.</p>
      }
      <p class="muted">
        {{ page.name }} usará estos datos solo para gestionar tu cita.
        <!-- In another tab: what is chosen and typed only lives in this one. -->
        <a [routerLink]="privacyPath()" target="_blank">Qué se hace con tus datos</a>
      </p>
    </form>
  `,
})
export class ClientForm {
  readonly business = input.required<Pick<PublicBookingPage, 'name' | 'autoConfirm'>>();
  readonly privacyPath = input.required<string>();
  readonly sending = input(false);
  readonly error = input('');
  /** It outlives the form, so going back to change the time loses nothing. */
  readonly contact = model.required<Contact>();
  readonly send = output<void>();

  protected readonly fields = [
    { key: 'name', label: 'Nombre', type: 'text', autocomplete: 'name', max: 80 },
    { key: 'phone', label: 'Teléfono', type: 'tel', autocomplete: 'tel', max: PHONE_MAX_LENGTH },
    {
      key: 'email',
      label: 'Email (te enviamos ahí la cita y el enlace para cancelarla)',
      type: 'email',
      autocomplete: 'email',
      max: EMAIL_MAX_LENGTH,
    },
  ] as const;
  protected readonly tried = signal(false);
  protected readonly problems = computed(() => {
    const { name, phone, email } = this.contact();
    return {
      name: name.trim() ? '' : 'Escribe tu nombre',
      phone: isPhone(phone.trim()) ? '' : 'Escribe un teléfono válido',
      email: isEmail(email.trim()) ? '' : 'Escribe un email válido',
    };
  });

  protected type(key: keyof Contact, event: Event): void {
    const { value } = event.target as HTMLInputElement;
    this.contact.update((contact) => ({ ...contact, [key]: value }));
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.tried.set(true);
    if (!this.sending() && Object.values(this.problems()).every((p) => !p)) this.send.emit();
  }
}
