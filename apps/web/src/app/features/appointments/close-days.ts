import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  MAX_RANGE_DAYS,
  addDays,
  daysBetween,
  isAhead,
  type Appointment,
  type Now,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { dayTitle, joinSpanish, shortDayLabel, spanLabel } from '../../core/day-labels';
import { CardModal } from '../../core/ui/card-modal';
import { MonthCalendar } from '../../core/ui/month-calendar';
import { NoticeService } from '../../core/ui/notice.service';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { countLabel } from '../../core/format';

const REASONS = ['Vacaciones', 'Festivo', 'Médico', 'Otro'];

/** How many appointments are listed before saying how many more there are. */
const LISTED = 6;

/**
 * Closes days: one the agenda already knows (`day`), or a stretch picked on a calendar. When they
 * have appointments still to come it asks, every time, whether to cancel them.
 */
@Component({
  selector: 'app-close-days',
  imports: [CardModal, MonthCalendar],
  styles: `
    @use '../../core/ui/surface';

    app-card-modal {
      --modal-width: 520px;
    }

    .reasons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin: var(--space-4) 0;
    }

    .info {
      display: flex;
      align-items: baseline;
      gap: var(--space-2);
      min-height: 20px;
      margin-top: var(--space-4);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .items {
      @include surface.inset(0 var(--space-4));
      @include surface.rule-between;

      margin: var(--space-4) 0;
      list-style: none;

      li {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        min-height: 48px;
      }

      strong {
        flex: 1 1 auto;
        min-width: 0;
        font-weight: 500;
      }

      .muted {
        flex: none;
        font-size: var(--text-sm);
      }
    }

    .when {
      flex: none;
      font-weight: 600;
    }
  `,
  template: `
    <app-card-modal
      [heading]="title()"
      [error]="error() || store.error()"
      [back]="asking() && !day()"
      freeBack
      (backed)="asking.set(false)"
      [saveLabel]="saveLabel()"
      saveWide
      [saveDisabled]="!to() || tooLong() || items() === null || store.saving()"
      [cancelLabel]="deciding() ? '' : 'Cancelar'"
      (confirmed)="go()"
      (closed)="closed.emit()"
    >
      @if (day() && affected().length === 0) {
        <p class="muted" role="status">
          {{ items() ? 'No hay citas ese día.' : error() ? '' : 'Mirando si hay citas…' }}
        </p>
      } @else if (asking()) {
        <p class="muted">{{ question() }}</p>
        <ul class="items">
          @for (a of affected().slice(0, listed); track a.id) {
            <li>
              <span class="when num"
                >{{ from() === to() ? '' : shortDay(a.date) + ' ' }}{{ a.time }}</span
              >
              <strong class="truncate">{{ a.name }}</strong>
              <span class="muted">{{
                a.email ? 'Con email' : a.phone ? 'Solo teléfono' : 'Sin contacto'
              }}</span>
            </li>
          }
          @if (affected().length > listed) {
            <li class="muted">y {{ affected().length - listed }} más</li>
          }
        </ul>
        @if (toCall(); as text) {
          <p class="muted">{{ text }}</p>
        }
      } @else {
        <app-month-calendar
          [month]="month()"
          [from]="now().date"
          [to]="furthest()"
          [value]="from()"
          [until]="to()"
          (picked)="pick($event)"
          (monthChange)="month.set($event)"
        />
        <div class="reasons" role="group" aria-label="Motivo">
          @for (r of reasons; track r) {
            <button
              type="button"
              class="chip"
              [attr.aria-pressed]="r === reason()"
              (click)="reason.set(r)"
            >
              {{ r }}
            </button>
          }
        </div>
        @if (reason() === 'Otro') {
          <label class="field">
            <span>Motivo (solo lo ves tú)</span>
            <input
              id="close-reason"
              class="input"
              maxlength="60"
              [value]="other()"
              (input)="other.set($any($event.target).value)"
            />
          </label>
        }
        <p class="info" role="status">
          @if (!to()) {
            {{
              from()
                ? 'Pulsa el último día, o el mismo para cerrar solo uno.'
                : 'Pulsa el primer día.'
            }}
          } @else if (tooLong()) {
            Como mucho, {{ mostDays }} días de una vez.
          } @else if (items() === null) {
            Mirando si hay citas…
          } @else {
            <span
              class="state-dot"
              [class]="affected().length > 0 ? 'warning' : 'success'"
              aria-hidden="true"
            ></span>
            {{
              affected().length === 0
                ? 'No hay citas esos días. En tu página no se podrán reservar.'
                : count(affected().length) + ' esos días. Te preguntaremos qué hacer con ellas.'
            }}
          }
        </p>
      }

      @if (deciding()) {
        <button foot type="button" class="btn" [disabled]="store.saving()" (click)="apply(false)">
          Cerrar y mantener
          {{ affected().length === 1 ? 'la cita' : 'las ' + affected().length + ' citas' }}
        </button>
      } @else if (to()) {
        <span foot class="sum">{{ span(from(), to()) }}</span>
      }
    </app-card-modal>
  `,
})
export class CloseDays {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  protected readonly store = inject(AppointmentSettingsStore);
  private readonly modal = viewChild.required(CardModal);

  /** The day to close, already chosen; without it, the user picks one or several. */
  readonly day = input('');
  readonly now = input.required<Now>();
  /** The days are closed; `true` when appointments were cancelled too. */
  readonly done = output<boolean>();
  readonly closed = output<void>();

  protected readonly reasons = REASONS;
  protected readonly listed = LISTED;
  /** The most days closed at once: what the agenda reads in one request. */
  protected readonly mostDays = MAX_RANGE_DAYS;
  protected readonly span = spanLabel;
  protected readonly shortDay = shortDayLabel;

  protected readonly month = linkedSignal(() =>
    (this.day() || untracked(this.now).date).slice(0, 7),
  );
  protected readonly from = linkedSignal(() => this.day());
  protected readonly to = linkedSignal(() => this.day());
  protected readonly reason = signal('Vacaciones');
  protected readonly other = signal('');
  /** The appointments of those days, or `null` until they are read. */
  protected readonly items = signal<readonly Appointment[] | null>(null);
  protected readonly asking = linkedSignal(() => this.day() !== '');
  protected readonly error = signal('');

  protected readonly furthest = computed(() => addDays(this.now().date, 730));
  protected readonly length = computed(() => daysBetween(this.from(), this.to()));
  protected readonly tooLong = computed(() => this.to() !== '' && this.length() > MAX_RANGE_DAYS);
  protected readonly affected = computed(() =>
    (this.items() ?? []).filter((a) => isAhead(a, this.now())),
  );
  protected readonly title = computed(() => {
    if (this.day()) return `Cerrar el ${dayTitle(this.day()).toLowerCase()}`;
    return this.asking() ? 'Hay citas esos días' : 'Cerrar varios días';
  });
  protected readonly question = computed(() => {
    const n = this.affected().length;
    const when = this.from() === this.to() ? 'ese día' : 'esos días';
    return `Tienes ${this.count(n)} ${when}. ¿Qué hacemos con ${n === 1 ? 'ella' : 'ellas'}?`;
  });
  protected readonly cancelLabel = computed(() => {
    const all = this.affected();
    const what = all.length === 1 ? 'ancelarla' : 'ancelarlas';
    return all.some((a) => a.email) ? `C${what} y avisar por email` : `Cerrar y c${what}`;
  });
  /** There are appointments, and what to do with them is asked. */
  protected readonly deciding = computed(() => this.asking() && this.affected().length > 0);
  protected readonly saveLabel = computed(() => {
    if (this.deciding()) return this.cancelLabel();
    return !this.to() || this.length() === 1 ? 'Cerrar el día' : `Cerrar ${this.length()} días`;
  });
  /** Who gets no email, so somebody has to tell them. */
  protected readonly toCall = computed(() => {
    // Once each, however many appointments they have.
    const names = [
      ...new Set(
        this.affected()
          .filter((a) => !a.email)
          .map((a) => a.name),
      ),
    ];
    if (names.length === 0) return '';
    if (names.length > 3)
      return `A ${names.length} personas tendrás que llamarlas: no dejaron email.`;
    return names.length === 1
      ? `A ${names[0]} tendrás que llamarle: no dejó email.`
      : `A ${joinSpanish(names)} tendrás que llamarles: no dejaron email.`;
  });

  constructor() {
    effect((onCleanup) => {
      const from = this.from();
      const to = this.to();
      this.items.set(null);
      if (!to || untracked(this.tooLong)) return;
      const request = this.api.appointments({ from, to }).subscribe({
        next: (items) => this.items.set(items),
        error: (error: unknown) => this.error.set(apiErrorMessage(error)),
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  protected count(n: number): string {
    return countLabel(n, 'cita', 'citas');
  }

  /** The first press is one end and the second the other; a third starts again. */
  protected pick(date: string): void {
    this.error.set('');
    if (!this.from() || this.to()) {
      this.from.set(date);
      this.to.set('');
    } else if (date < this.from()) {
      this.to.set(this.from());
      this.from.set(date);
    } else this.to.set(date);
  }

  protected go(): void {
    if (this.affected().length > 0 && !this.asking()) this.asking.set(true);
    else this.apply(this.deciding());
  }

  protected apply(cancel: boolean): void {
    const reason = this.reason() === 'Otro' ? this.other().trim() : this.reason();
    const days = { from: this.from(), to: this.to(), label: this.day() ? '' : reason };
    const said = `Cerrado: ${spanLabel(days.from, days.to).toLowerCase()}.`;
    this.store.closeDays({ ...days, cancel }, (cancelled) => {
      this.notices.done(cancel ? `${said} ${this.count(cancelled.length)} sin efecto.` : said);
      this.done.emit(cancel);
      this.modal().close();
    });
  }
}
