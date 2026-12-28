import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { addDays, openingHours, toMinutes, type Appointment, type Now } from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { durationLabel, relativeDayWord, weekDayLabel } from '../../core/day-labels';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { TimeField } from '../../core/ui/time-field';
import { busyStays, clientProblem, fitLabel, nextTimes, whenProblem } from './agenda-logic';
import type { NewAppointment } from './appointment-dialog';
import { AppointmentSettingsStore } from './appointment-settings.store';

/** How far ahead the next free times are looked for. */
const AHEAD_DAYS = 14;

/** Services shown before «Más». */
const SHOWN = 5;

/**
 * A new appointment with what is asked at the counter: the service, who and a phone. At a `slot` of
 * the agenda it goes beside it, in a popover; without one it offers the next free times. Over another
 * appointment the API refuses once and the button becomes «Guardar igualmente». The rest (email,
 * notes, another length, a block) is in the whole dialog, «Más opciones».
 */
@Component({
  selector: 'app-quick-appointment',
  imports: [DateField, Icon, TimeField],
  styles: `
    :host {
      display: block;
    }

    form {
      display: grid;
      gap: var(--space-4);
    }

    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);

      small {
        color: inherit;
        font-size: var(--text-sm);
        font-weight: 400;
      }
    }

    [aria-pressed='true'] > .hue-dot {
      box-shadow: 0 0 0 2px currentcolor;
    }

    .label {
      display: block;
      margin-bottom: var(--space-2);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .fields,
    .other {
      display: grid;
      gap: var(--space-3);
    }

    .other {
      grid-template-columns: 1fr 1fr;
      margin-top: var(--space-3);
    }

    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .alert {
      margin: 0;
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }

    .more {
      margin-left: calc(-1 * var(--space-2));
    }
  `,
  template: `
    <form novalidate (submit)="submit($event)">
      <div class="chips" role="group" aria-label="Servicio">
        @for (s of shownServices(); track s.id) {
          <button
            type="button"
            class="chip"
            [class]="'hue-' + s.color"
            [attr.aria-pressed]="s.id === service()?.id"
            (click)="serviceId.set(s.id)"
          >
            <span class="hue-dot" aria-hidden="true"></span>{{ s.name }}
            <small>{{ duration(s.minutes) }}</small>
          </button>
        }
        @if (services().length > shownServices().length) {
          <button type="button" class="chip" (click)="allServices.set(true)">
            Más <app-icon name="chevron-down" />
          </button>
        }
      </div>

      @if (!slot()) {
        <div>
          <span class="label" id="next-times">Próximos huecos de {{ duration(minutes()) }}</span>
          <div class="chips num" role="group" aria-labelledby="next-times">
            @for (t of next(); track t.date + t.time) {
              <button
                type="button"
                class="chip"
                [attr.aria-pressed]="
                  !otherTime() && t.date === when().date && t.time === when().time
                "
                (click)="pick(t)"
              >
                {{ dayWord(t.date) }} {{ t.time }}
              </button>
            } @empty {
              @if (upcoming() === null) {
                <span class="muted" role="status">Buscando huecos…</span>
              }
            }
            <button
              type="button"
              class="chip"
              [attr.aria-pressed]="otherTime()"
              (click)="otherTime.set(true)"
            >
              Otra hora
            </button>
          </div>
          @if (otherTime()) {
            <div class="other">
              <div class="field">
                <label for="quick-date">Día</label>
                <app-date-field
                  inputId="quick-date"
                  [required]="true"
                  [value]="when().date"
                  (valueChange)="move({ date: $event })"
                />
              </div>
              <div class="field">
                <label for="quick-time">Hora</label>
                <app-time-field
                  inputId="quick-time"
                  [value]="when().time"
                  (valueChange)="move({ time: $event })"
                />
              </div>
            </div>
          }
        </div>
      }

      <div class="fields">
        <label class="field">
          <span>Nombre</span>
          <input
            id="quick-name"
            class="input"
            maxlength="80"
            autocomplete="off"
            data-autofocus
            [value]="name()"
            (input)="name.set($any($event.target).value)"
          />
        </label>
        <label class="field">
          <span>Teléfono (opcional)</span>
          <input
            id="quick-phone"
            class="input"
            type="tel"
            maxlength="32"
            autocomplete="off"
            [value]="phone()"
            (input)="phone.set($any($event.target).value)"
          />
        </label>
      </div>

      @if (error() || (tried() && problem()); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      } @else if (fit()) {
        <p class="muted" role="status">{{ fit() }}</p>
      }

      <div class="foot">
        <button type="button" class="btn ghost more" (click)="more.emit(draft())">
          Más opciones
        </button>
        <button type="submit" class="btn primary" [disabled]="saving()">
          {{
            clash()
              ? 'Guardar igualmente'
              : slot() || !when().time
                ? 'Añadir cita'
                : 'Añadir a las ' + when().time
          }}
        </button>
      </div>
    </form>
  `,
})
export class QuickAppointment {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly destroyed = inject(DestroyRef);
  private readonly store = inject(AppointmentSettingsStore);

  /** Where the agenda was pressed. */
  readonly slot = input<{ date: string; time: string } | null>(null);
  /** The appointments on screen, to say whether it fits at the slot. */
  readonly items = input<readonly Appointment[]>([]);
  readonly now = input.required<Now>();

  /** The day it was added to. */
  readonly saved = output<string>();
  /** What was filled in, to go on in the whole dialog. */
  readonly more = output<NewAppointment>();
  /** How long it takes, for the agenda to draw it. */
  readonly minutesChange = output<number>();

  protected readonly duration = durationLabel;
  protected readonly services = computed(() => this.store.value().services);
  protected readonly allServices = signal(false);
  protected readonly shownServices = computed(() => {
    const all = this.services();
    // One more than what is shown is drawn too: «Más» would take its place.
    return this.allServices() || all.length <= SHOWN + 1 ? all : all.slice(0, SHOWN);
  });
  protected readonly serviceId = signal('');
  protected readonly service = computed(
    () => this.services().find((s) => s.id === this.serviceId()) ?? this.services()[0],
  );
  protected readonly minutes = computed(() => this.service()?.minutes ?? 30);

  /** The appointments of the next days, or `null` until they are read. */
  protected readonly upcoming = signal<readonly Appointment[] | null>(null);
  protected readonly next = computed(() => {
    const items = this.upcoming();
    if (!items) return [];
    const { date } = untracked(this.now);
    return nextTimes({
      settings: this.store.value(),
      items,
      minutes: this.minutes(),
      now: new Date(),
      days: Array.from({ length: AHEAD_DAYS }, (_, i) => addDays(date, i)),
    });
  });
  protected readonly otherTime = signal(false);
  private readonly picked = linkedSignal<{ date: string; time: string } | null>(
    () => this.next()[0] ?? null,
  );
  private readonly typed = signal<{ date?: string; time?: string }>({});
  protected readonly when = computed(() => {
    const slot = this.slot();
    if (slot) return slot;
    const at = this.picked() ?? { date: this.now().date, time: '' };
    return this.otherTime() ? { ...at, ...this.typed() } : at;
  });

  protected readonly name = signal('');
  protected readonly phone = signal('');
  protected readonly tried = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  /** The API found another appointment there: the next press goes over it. */
  protected readonly clash = signal(false);

  protected readonly fit = computed(() => {
    const { date, time } = this.when();
    if (!time || !date || (!this.slot() && !this.otherTime())) return '';
    const items = (this.slot() ? this.items() : (this.upcoming() ?? [])).filter(
      (a) => a.date === date,
    );
    const ranges = openingHours(this.store.value(), date);
    return fitLabel(ranges, busyStays(items), toMinutes(time), this.minutes());
  });
  protected readonly problem = computed(() => {
    const { date, time } = this.when();
    if (!this.service()) return 'Antes hace falta un servicio';
    return whenProblem(date, time) || clientProblem(this.name(), this.phone());
  });
  protected readonly draft = computed<NewAppointment>(() => ({
    ...this.when(),
    ...(this.service() && { serviceId: this.service()!.id, minutes: this.minutes() }),
    name: this.name(),
    phone: this.phone(),
  }));

  constructor() {
    effect(() => this.minutesChange.emit(this.minutes()));
    // Another time or service is another question.
    effect(() => {
      this.when();
      this.minutes();
      untracked(() => {
        this.clash.set(false);
        this.error.set('');
      });
    });
    effect(() => {
      if (this.slot()) return;
      const { date } = untracked(this.now);
      this.api
        .appointments({ from: date, to: addDays(date, AHEAD_DAYS - 1) })
        .pipe(takeUntilDestroyed(this.destroyed))
        .subscribe({
          next: (items) => this.upcoming.set(items),
          error: (error: unknown) => this.error.set(apiErrorMessage(error)),
        });
    });
  }

  /** «Hoy», «Mañana» or «Jue 7». */
  protected dayWord(date: string): string {
    return relativeDayWord(date, this.now().date) || weekDayLabel(date);
  }

  protected pick(time: { date: string; time: string }): void {
    this.otherTime.set(false);
    this.picked.set(time);
  }

  protected move(patch: { date?: string; time?: string }): void {
    this.typed.update((typed) => ({ ...typed, ...patch }));
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.tried.set(true);
    if (this.problem() || this.saving()) return;
    const { date, time } = this.when();
    const name = this.name().trim();
    const phone = this.phone().trim();
    this.saving.set(true);
    this.error.set('');
    this.api
      .createAppointment({
        kind: 'appointment',
        date,
        time,
        serviceId: this.service()!.id,
        name,
        ...(phone && { phone }),
        force: this.clash(),
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.notices.done(`Cita de ${name} añadida.`);
          this.saved.emit(date);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(apiErrorMessage(error));
          this.clash.set(apiErrorCode(error) === 'slot_busy');
        },
      });
  }
}
