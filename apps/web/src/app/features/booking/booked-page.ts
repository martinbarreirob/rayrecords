import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  APPOINTMENT_STATUS_LABELS,
  LIVE_APPOINTMENT_STATUSES,
  bookingPath,
  type PublicAppointment,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { bookedUrl } from '../../core/api/http-api-client';
import { durationLabel, longDayLabel } from '../../core/day-labels';
import { formatCents, formatDateTime, telHref } from '../../core/format';
import { Icon } from '../../core/ui/icon';

/** A client's own appointment, by the private link of their email: its data and how to cancel it. */
@Component({
  selector: 'app-booked-page',
  imports: [Icon, RouterLink],
  styles: `
    @use './booking' as booking;

    @include booking.frame;

    .btn {
      @include booking.press;
    }

    .booked {
      @include booking.entrance;

      display: flex;
      flex-direction: column;
      gap: var(--space-4);

      > .btn {
        margin-top: var(--space-2);
      }

      /* It comes from the button, whole. */
      > .seal {
        animation: none;
      }
    }

    /* The button that booked it lands here, and then the tick draws itself. */
    .seal {
      position: relative;
      display: grid;
      place-items: center;
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: var(--accent);
      color: var(--on-accent);

      svg {
        width: 32px;
        height: 32px;
        fill: none;
        stroke: currentcolor;
        stroke-width: 2.5;
        stroke-linecap: round;
        stroke-linejoin: round;
        stroke-dasharray: 1;
        animation: draw 0.4s var(--ease) var(--motion-glide) backwards;
      }

      &::before {
        content: '';
        position: absolute;
        z-index: -1;
        inset: 0;
        border-radius: inherit;
        background: var(--accent);
        opacity: 0;
        animation: ring 0.7s ease-out var(--motion-glide) backwards;
      }
    }

    .card {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    /* A row for each: the hairline is drawn by both cells, so it runs from side to side. */
    dl {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      margin: calc(-1 * var(--space-2)) 0 0;
    }

    dt,
    dd {
      margin: 0;
      padding: 14px 0;
      border-bottom: 1px solid var(--line);
    }

    dt {
      padding-right: var(--space-5);
      color: var(--muted);
    }

    dd {
      font-weight: 500;
      text-align: right;

      &::first-letter {
        text-transform: uppercase;
      }
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);

      .btn {
        flex: 1 1 auto;
      }
    }
  `,
  template: `
    <div class="booking">
      @switch (state()) {
        @case ('loading') {
          <p class="muted" role="status">Cargando tu cita…</p>
        }
        @case ('missing') {
          <h1>No encontramos esta cita</h1>
          <p>Comprueba que has abierto el enlace entero del email.</p>
        }
        @case ('failed') {
          <h1>No se ha podido abrir</h1>
          <p>Revisa tu conexión y vuelve a cargar la página.</p>
        }
        @case ('ready') {
          @let a = appointment()!;
          <div class="booked">
            @if (nueva() && upcoming()) {
              <span class="seal" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path pathLength="1" d="M5 12l5 5l10 -10" /></svg>
              </span>
            }
            <h1 role="status">{{ heading() }}</h1>
            @if (nueva() && a.status !== 'cancelled') {
              <p>
                Te hemos enviado un email con estos datos. Guarda esta página o el email por si
                necesitas cancelarla.
              </p>
            }
            <section class="card" aria-label="Datos de la cita">
              <dl>
                <dt>Día</dt>
                <dd>{{ longDay(a.date) }}</dd>
                <dt>Hora</dt>
                <dd class="num">{{ a.time }} ({{ duration(a.minutes) }})</dd>
                <dt>Servicio</dt>
                <dd>
                  {{ a.serviceName
                  }}{{ a.priceCents !== undefined ? ' · ' + price(a.priceCents) : '' }}
                </dd>
                @if (a.staffName) {
                  <dt>Con</dt>
                  <dd>{{ a.staffName }}</dd>
                }
                <dt>Dónde</dt>
                <dd>{{ a.businessName }}{{ a.address ? ', ' + a.address : '' }}</dd>
                <dt>A nombre de</dt>
                <dd>{{ a.name }}</dd>
              </dl>
              @if (error()) {
                <p class="alert" role="alert">{{ error() }}</p>
              }
              <div class="actions">
                @if (upcoming()) {
                  <a class="btn" [href]="calendarUrl()" download="cita.ics">
                    <app-icon name="calendar-plus" /> Añadir al calendario
                  </a>
                }
                @if (a.phone) {
                  <a class="btn" [href]="tel(a.phone)"> <app-icon name="phone" /> Llamar </a>
                }
                @if (a.canCancel && !confirming()) {
                  <button type="button" class="btn ghost danger" (click)="confirming.set(true)">
                    Cancelar la cita
                  </button>
                }
              </div>
              @if (confirming()) {
                <div role="group" aria-label="Confirmar la cancelación">
                  <p>¿Seguro que quieres cancelarla? La hora quedará libre para otra persona.</p>
                  <div class="actions" style="margin-top: var(--space-3)">
                    <button type="button" class="btn" (click)="confirming.set(false)">
                      No, mantenerla
                    </button>
                    <button
                      type="button"
                      class="btn danger"
                      [disabled]="cancelling()"
                      (click)="cancel()"
                    >
                      {{ cancelling() ? 'Cancelando…' : 'Sí, cancelar' }}
                    </button>
                  </div>
                </div>
              } @else if (a.canCancel) {
                <p class="muted">Puedes cancelarla aquí hasta el {{ until() }}.</p>
              } @else if (upcoming()) {
                <p class="muted">Ya no se puede cancelar online: llama al negocio.</p>
              }
            </section>
            <a class="btn main-action" [routerLink]="pagePath()">Pedir otra cita</a>
          </div>
        }
      }
      <p class="foot">Reservas con RayRecords</p>
    </div>
  `,
})
export class BookedPage {
  private readonly api = inject(ApiClient);

  readonly slug = input.required<string>();
  protected readonly pagePath = computed(() => bookingPath(this.slug()));
  readonly token = input.required<string>();
  /** Set right after booking. */
  readonly nueva = input<string>();

  protected readonly duration = durationLabel;
  protected readonly price = formatCents;
  protected readonly tel = telHref;
  protected readonly longDay = longDayLabel;

  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  protected readonly appointment = signal<PublicAppointment | null>(null);
  protected readonly confirming = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly error = signal('');

  protected readonly heading = computed(() => {
    switch (this.appointment()?.status) {
      case 'confirmed':
        return 'Tu cita está confirmada';
      case 'pending':
        return 'Tu cita está por confirmar';
      case 'cancelled':
        return 'Esta cita está cancelada';
      default:
        return `Tu cita: ${APPOINTMENT_STATUS_LABELS[this.appointment()!.status].toLowerCase()}`;
    }
  });
  protected readonly upcoming = computed(() => {
    const status = this.appointment()?.status;
    return status !== undefined && LIVE_APPOINTMENT_STATUSES.includes(status);
  });
  protected readonly until = computed(() => formatDateTime(this.appointment()?.cancelUntil));
  protected readonly calendarUrl = computed(
    () => `${bookedUrl(this.slug(), this.token())}/calendar.ics`,
  );

  constructor() {
    // Just booked: the form hands it over, so the page is whole from the first moment.
    const info = inject(Router).currentNavigation()?.extras.info as
      { appointment?: PublicAppointment } | undefined;
    let booked = info?.appointment;
    effect(() => {
      const [slug, token] = [this.slug(), this.token()];
      untracked(() => {
        if (booked) {
          this.appointment.set(booked);
          this.state.set('ready');
        } else this.load(slug, token);
        booked = undefined;
      });
    });
  }

  private load(slug: string, token: string): void {
    this.state.set('loading');
    this.api.bookedAppointment(slug, token).subscribe({
      next: (appointment) => {
        this.appointment.set(appointment);
        this.state.set('ready');
      },
      error: (error: unknown) => {
        const code = apiErrorCode(error);
        // A link cut short does not even look like one.
        this.state.set(code === 'not_found' || code === 'validation_error' ? 'missing' : 'failed');
      },
    });
  }

  protected cancel(): void {
    if (this.cancelling()) return;
    this.cancelling.set(true);
    this.error.set('');
    this.api.cancelBooked(this.slug(), this.token()).subscribe({
      next: (appointment) => {
        this.cancelling.set(false);
        this.confirming.set(false);
        this.appointment.set(appointment);
      },
      error: (error: unknown) => {
        this.cancelling.set(false);
        this.confirming.set(false);
        this.error.set(apiErrorMessage(error, 'No se ha podido cancelar'));
      },
    });
  }
}
