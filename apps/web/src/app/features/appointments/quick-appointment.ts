import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import {
  addDays,
  doesService,
  slugify,
  stayAt,
  toMinutes,
  workingHours,
  type Appointment,
  type AppointmentClient,
  type AppointmentStaff,
  type Now,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { durationLabel, relativeDayWord, weekDayLabel } from '../../core/day-labels';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { TimeField } from '../../core/ui/time-field';
import {
  STAFF_STATE_LABELS,
  busyStays,
  clientProblem,
  dayAgendas,
  fitLabel,
  nextTimes,
  staffState,
  whenProblem,
  type StaffState,
} from './agenda-logic';
import type { NewAppointment } from './appointment-dialog';
import { injectAppointmentSaver } from './appointment-saver';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { StaffAvatar } from './staff-avatar';

/** How far ahead the next free times are looked for. */
const AHEAD_DAYS = 14;

/** Services shown before «Más», and clients suggested for what is being typed. */
const SHOWN = 5;
const SUGGESTED = 4;

/** Where the agenda was pressed. */
export interface Spot {
  date: string;
  time: string;
  /** Whose agenda it was, in a team. */
  staffId?: string;
}

/** The time a new appointment takes, and whose. */
export type SpotStay = Pick<Spot, 'time' | 'staffId'> & { minutes: number };

/**
 * A new appointment with what is asked at the counter: when, which service, with whom in a team, and
 * who for. At a `slot` of the agenda it starts with the time that was pressed; without one it offers
 * the next free times. Over another appointment the API refuses once and the button becomes «Guardar
 * igualmente». The rest (email, notes, another length, a block) is in the whole dialog, «Más opciones».
 */
@Component({
  selector: 'app-quick-appointment',
  imports: [DateField, Icon, StaffAvatar, TimeField],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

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

    .pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-2) var(--space-3);

      > .fit {
        align-self: end;
        /* On the line of the field next to it. */
        padding-bottom: 10px;
        line-height: 18px;
      }

      > .wide {
        grid-column: 1 / -1;
        padding: 0;
      }
    }

    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .people {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      max-height: 200px;
      overflow-y: auto;

      button {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        min-width: 0;
        min-height: 44px;
        padding: 0 14px 0 var(--space-2);
        border: 0;
        border-radius: var(--radius-pill);
        background: var(--control);
        color: inherit;
        font: inherit;
        font-weight: 500;
        cursor: pointer;

        &:hover {
          background: var(--control-hover);
        }

        &[aria-pressed='true'] {
          background: var(--tint);
          color: var(--tint-text);
        }
      }

      .names {
        display: grid;
        min-width: 0;
        line-height: 18px;
        text-align: left;
      }

      small {
        font-size: var(--text-xs);
        font-weight: 400;
        line-height: 15px;
      }

      button:not([aria-pressed='true']) small,
      .taken {
        color: var(--muted);
      }
    }

    .clients {
      grid-column: 1 / -1;
      display: grid;
      margin: 0 calc(-1 * var(--space-2));

      button {
        display: flex;
        justify-content: space-between;
        gap: var(--space-3);
        min-height: 40px;
        padding: 0 var(--space-3);
        align-items: center;
        border: 0;
        border-radius: var(--radius-pill);
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;

        &:hover,
        &:focus-visible {
          background: var(--control);
        }
      }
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

    @include bp.below(tablet) {
      .client {
        grid-template-columns: 1fr;
      }

      .foot {
        flex-direction: column-reverse;
        align-items: stretch;

        .primary {
          min-height: 50px;
        }
      }

      .more {
        margin: 0;
      }
    }
  `,
  template: `
    <form novalidate (submit)="submit($event)">
      <div class="pair">
        <div class="field">
          <label for="quick-time">Hora</label>
          <app-time-field
            inputId="quick-time"
            [required]="true"
            [value]="when().time"
            (valueChange)="move({ time: $event })"
          />
        </div>
        @if (!pinned()) {
          <div class="field">
            <label for="quick-date">Día</label>
            <app-date-field
              inputId="quick-date"
              [required]="true"
              [value]="when().date"
              (valueChange)="move({ date: $event })"
            />
          </div>
        }
        @if (fit()) {
          <p class="muted fit" [class.wide]="!pinned()" role="status">{{ fit() }}</p>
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
                [attr.aria-pressed]="t.date === when().date && t.time === when().time"
                (click)="chosen.set(t)"
              >
                {{ dayWord(t.date) }} {{ t.time }}
              </button>
            } @empty {
              <span class="muted" role="status">{{
                upcoming() === null ? 'Buscando huecos…' : 'No hay ninguno en dos semanas.'
              }}</span>
            }
          </div>
        </div>
      }

      <div>
        <span class="label" id="quick-service">Servicio</span>
        <div class="chips" role="group" aria-labelledby="quick-service">
          @for (s of shownServices(); track s.id) {
            <button
              type="button"
              class="chip"
              [class]="'hue-' + s.color"
              [attr.aria-pressed]="s.id === service()?.id"
              (click)="serviceId.set(s.id)"
            >
              @if (!store.team()) {
                <span class="hue-dot" aria-hidden="true"></span>
              }
              {{ s.name }} <small>{{ duration(s.minutes) }}</small>
            </button>
          }
          @if (services().length > shownServices().length) {
            <button type="button" class="chip" (click)="allServices.set(true)">
              Más <app-icon name="chevron-down" />
            </button>
          }
        </div>
      </div>

      @if (store.team()) {
        <div>
          <span class="label" id="quick-staff">Con quién</span>
          <div class="people" role="group" aria-labelledby="quick-staff">
            @for (p of people(); track p.person.id) {
              <button
                type="button"
                [class.taken]="p.state !== 'free'"
                [attr.aria-pressed]="p.person.id === staffId()"
                (click)="picked.set(p.person.id)"
              >
                <app-staff-avatar [person]="p.person" />
                <span class="names">
                  <span class="truncate">{{ p.person.name }}</span>
                  <small>{{ states[p.state] }}</small>
                </span>
              </button>
            }
          </div>
        </div>
      }

      <div class="pair client">
        <label class="field">
          <span>Nombre</span>
          <input
            id="quick-name"
            class="input"
            maxlength="80"
            autocomplete="off"
            [attr.data-autofocus]="pinned() ? '' : null"
            [attr.placeholder]="knowsClients ? 'Escribe o elige un cliente' : null"
            [value]="name()"
            (focus)="readClients()"
            (input)="name.set($any($event.target).value); known.set(false)"
          />
        </label>
        @if (suggested().length > 0) {
          <div class="clients" role="group" aria-label="Clientes">
            @for (c of suggested(); track c.id) {
              <button type="button" (click)="pickClient(c)">
                <span class="truncate">{{ c.name }}</span>
                <span class="muted num">{{ c.phone }}</span>
              </button>
            }
          </div>
        }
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
      }

      <div class="foot">
        <button type="button" class="btn ghost more" (click)="more.emit(draft())">
          Más opciones
        </button>
        <button type="submit" class="btn primary" [disabled]="saving()">
          {{ clash() ? 'Guardar igualmente' : 'Añadir cita' }}
        </button>
      </div>
    </form>
  `,
})
export class QuickAppointment {
  private readonly api = inject(ApiClient);
  protected readonly store = inject(AppointmentSettingsStore);
  protected readonly knowsClients = inject(AuthStore).can('appointments.clients');

  /** Where the agenda was pressed. */
  readonly slot = input<Spot | null>(null);
  /** Whose agenda is on screen, when it is that of one of a team. */
  readonly person = input('');
  /** It is drawn on the grid, so its day is not asked. */
  readonly pinned = input(false);
  /** The appointments on screen, and the days they are of. */
  readonly items = input<readonly Appointment[]>([]);
  readonly days = input<readonly string[]>([]);
  readonly now = input.required<Now>();

  /** The day it was added to. */
  readonly saved = output<string>();
  /** What was filled in, to go on in the whole dialog. */
  readonly more = output<NewAppointment>();
  /** When it is, how long it takes and with whom, for the agenda to draw it. */
  readonly stayChange = output<SpotStay>();

  protected readonly duration = durationLabel;
  protected readonly states: Readonly<Record<StaffState, string>> = STAFF_STATE_LABELS;
  protected readonly services = computed(() => this.store.value().services);
  protected readonly allServices = signal(false);
  protected readonly shownServices = computed(() => {
    const all = this.services();
    // One more than what is shown is drawn too: «Más» would take its place.
    return this.allServices() || all.length <= SHOWN + 1 ? all : all.slice(0, SHOWN);
  });
  protected readonly serviceId = signal('');
  protected readonly picked = signal('');
  /** Whoever was picked, or whose column or agenda it is. */
  private readonly wanted = computed(() => this.picked() || this.slot()?.staffId || this.person());
  protected readonly service = computed(() => {
    const services = this.services();
    const chosen = services.find((s) => s.id === this.serviceId());
    if (chosen) return chosen;
    // At somebody's column or agenda, something they do.
    const person = this.store.personOf(this.slot()?.staffId || this.person());
    return (person && services.find((s) => doesService(person, s.id))) ?? services[0];
  });
  protected readonly minutes = computed(() => this.service()?.minutes ?? 30);
  /** Whether somebody of the team does it. */
  private readonly able = computed(() => {
    const id = this.service()?.id;
    return (person: AppointmentStaff) => id !== undefined && doesService(person, id);
  });

  /** The appointments of the next days, or `null` until they are read. */
  protected readonly upcoming = signal<readonly Appointment[] | null>(null);
  protected readonly next = computed(() => {
    const items = this.upcoming();
    if (!items) return [];
    const [able, wanted] = [this.able(), this.wanted()];
    const { date } = untracked(this.now);
    return nextTimes({
      settings: this.store.value(),
      people: this.store.people(),
      can: (person) => able(person) && (!wanted || person.id === wanted),
      items,
      minutes: this.minutes(),
      now: new Date(),
      days: Array.from({ length: AHEAD_DAYS }, (_, i) => addDays(date, i)),
    });
  });
  /** The day and time once somebody picks or types them; until then, where it was pressed or the next free time. */
  protected readonly chosen = signal<{ date: string; time: string } | null>(null);
  protected readonly when = computed(
    () => this.chosen() ?? this.slot() ?? this.next()[0] ?? { date: this.now().date, time: '' },
  );
  private readonly date = computed(() => this.when().date);
  private readonly time = computed(() => this.when().time);

  /** The appointments of a day that nothing else has read. */
  private readonly other = signal<{ date: string; items: readonly Appointment[] } | null>(null);
  /** Those of the day chosen, or `null` until they are known. */
  private readonly around = computed(() => {
    const date = this.date();
    const read = this.days().includes(date)
      ? this.items()
      : this.inAhead(date)
        ? this.upcoming()
        : this.other()?.date === date
          ? this.other()!.items
          : null;
    return read?.filter((a) => a.date === date) ?? null;
  });

  /** Everybody, and how they are for this appointment. */
  protected readonly people = computed(() => {
    const date = this.date();
    const stay = stayAt(this.time() || '00:00', this.minutes());
    const able = this.able();
    return dayAgendas({
      settings: this.store.value(),
      people: this.store.people(),
      whole: false,
      items: this.around() ?? [],
      day: date,
    }).flatMap((agenda) => {
      const { person } = agenda;
      return person ? [{ person, state: staffState(agenda, able(person), stay) }] : [];
    });
  });
  /** Whoever is wanted; else the first with that time free. */
  protected readonly staffId = computed(() => {
    const people = this.people();
    if (this.wanted()) return this.wanted();
    return (people.find((p) => p.state === 'free') ?? people[0])?.person.id ?? '';
  });

  protected readonly name = signal('');
  protected readonly phone = signal('');
  /** The client was picked, and not only typed. */
  protected readonly known = signal(false);
  private readonly clients = signal<readonly AppointmentClient[]>([]);
  private clientsRead = false;
  protected readonly suggested = computed(() => {
    const text = slugify(this.name());
    if (this.known() || text.length < 2) return [];
    return this.clients()
      .filter((c) => slugify(c.name).includes(text))
      .slice(0, SUGGESTED);
  });

  protected readonly tried = signal(false);
  private readonly saver = injectAppointmentSaver<string>({ saved: (day) => this.saved.emit(day) });
  protected readonly saving = this.saver.saving.asReadonly();
  protected readonly error = this.saver.error;
  protected readonly clash = this.saver.clash;

  protected readonly fit = computed(() => {
    const around = this.around();
    const time = this.time();
    if (!time || !around) return '';
    const person = this.store.personOf(this.staffId());
    const ranges = workingHours(this.store.value(), this.date(), person);
    const items = person ? around.filter((a) => a.staffId === person.id) : around;
    return fitLabel(ranges, busyStays(items), toMinutes(time), this.minutes());
  });
  protected readonly problem = computed(() => {
    if (!this.service()) return 'Antes hace falta un servicio';
    return whenProblem(this.date(), this.time()) || clientProblem(this.name(), this.phone());
  });
  protected readonly draft = computed<NewAppointment>(() => ({
    ...this.when(),
    ...(this.store.team() && { staffId: this.staffId() }),
    ...(this.service() && { serviceId: this.service()!.id, minutes: this.minutes() }),
    name: this.name(),
    phone: this.phone(),
  }));

  constructor() {
    // A field left empty for a moment draws nothing new.
    effect(() => {
      const time = this.time();
      const staffId = this.staffId();
      const stay = { time, minutes: this.minutes(), ...(staffId && { staffId }) };
      if (time) untracked(() => this.stayChange.emit(stay));
    });
    // Another time, service or person is another question.
    effect(() => {
      this.date();
      this.time();
      this.minutes();
      this.staffId();
      untracked(() => {
        this.clash.set(false);
        this.error.set('');
      });
    });
    effect((onCleanup) => {
      if (this.slot()) return;
      const { date } = untracked(this.now);
      const request = this.api
        .appointments({ from: date, to: addDays(date, AHEAD_DAYS - 1) })
        .subscribe({
          next: (items) => this.upcoming.set(items),
          error: (error: unknown) => this.error.set(apiErrorMessage(error)),
        });
      onCleanup(() => request.unsubscribe());
    });
    // A day further away, or gone, is read to say whether there is room in it.
    effect((onCleanup) => {
      const date = this.date();
      if (!date || this.days().includes(date) || this.inAhead(date)) return;
      const request = this.api.appointments({ from: date, to: date }).subscribe({
        next: (items) => this.other.set({ date, items }),
        // The API says it when it is saved.
        error: () => undefined,
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  /** Whether a day is among those read for the next free times. */
  private inAhead(date: string): boolean {
    const { date: today } = this.now();
    return !this.slot() && date >= today && date < addDays(today, AHEAD_DAYS);
  }

  /** «Hoy», «Mañana» or «Jue 7». */
  protected dayWord(date: string): string {
    return relativeDayWord(date, this.now().date) || weekDayLabel(date);
  }

  protected move(patch: { date?: string; time?: string }): void {
    this.chosen.set({ date: this.date(), time: this.time(), ...patch });
  }

  /** The clients, to suggest them: read once, when the name is about to be written. */
  protected readClients(): void {
    if (this.clientsRead || !this.knowsClients) return;
    this.clientsRead = true;
    this.api.appointmentClients().subscribe({
      next: (clients) => this.clients.set(clients),
      // It is only a help: the name can be typed.
      error: () => undefined,
    });
  }

  protected pickClient(client: AppointmentClient): void {
    this.name.set(client.name);
    this.phone.set(client.phone ?? '');
    this.known.set(true);
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.tried.set(true);
    if (this.problem() || this.saving()) return;
    const date = this.date();
    const name = this.name().trim();
    const phone = this.phone().trim();
    this.saver.run(
      this.api.createAppointment({
        kind: 'appointment',
        ...(this.store.team() && { staffId: this.staffId() }),
        date,
        time: this.time(),
        serviceId: this.service()!.id,
        name,
        ...(phone && { phone }),
        force: this.clash(),
      }),
      `Cita de ${name} añadida.`,
      date,
    );
  }
}
