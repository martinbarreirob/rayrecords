import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import {
  clearDays,
  openMinutes,
  type ScheduleException,
  type TimeRange,
  MORNING,
} from '@rayrecords/shared';
import { durationLabel, hoursLabel, spanLabel } from '../../core/day-labels';
import { WEEKDAY_HEADS } from '../../core/month-grid';
import { CardModal } from '../../core/ui/card-modal';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { TimeRanges } from './time-ranges';
import {
  closedLabel,
  groupWeek,
  groupsProblem,
  toggleDay,
  weekOf,
  weekTotal,
  type WeekGroup,
} from './week-groups';

/**
 * «¿Cuándo trabajas?»: the usual week by groups of days with the same hours, and the days that are
 * different from it. It opens by itself the first time, already filled in with the most common one.
 */
@Component({
  selector: 'app-week-hours',
  imports: [CardModal, Icon, TimeRanges],
  styles: `
    @use '../../core/ui/surface';
    @use '../../core/ui/breakpoints' as bp;

    app-card-modal {
      --modal-width: 600px;
    }

    .intro {
      margin-bottom: var(--space-4);
      color: var(--muted);
      line-height: 20px;
    }

    .group {
      @include surface.inset;

      display: grid;
      gap: 14px;
      margin-bottom: var(--space-2);
    }

    .days {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .day {
      display: grid;
      place-items: center;
      flex: none;
      width: 40px;
      height: 40px;
      border: 0;
      border-radius: 50%;
      background: var(--control);
      color: var(--text);
      font: inherit;
      font-weight: 500;
      cursor: pointer;

      &:hover {
        background: var(--control-hover);
      }

      &[aria-pressed='true'] {
        background: var(--accent);
        color: var(--on-accent);
        font-weight: 700;
      }
    }

    .total {
      margin-left: auto;
      color: var(--muted);
      font-size: var(--text-sm);
      white-space: nowrap;
    }

    .add {
      margin-left: calc(-1 * var(--space-2));
    }

    h3 {
      margin: var(--space-5) 0 var(--space-1);
      font-size: var(--text-lg);
      font-weight: 600;
    }

    .different {
      @include surface.rule-between;

      margin: 0;
      padding: 0;
      list-style: none;

      li {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        min-height: 52px;
      }

      span:first-child {
        flex: 1 1 auto;
        min-width: 0;
      }
    }

    @include bp.below(tablet) {
      .days {
        justify-content: space-between;
      }

      .total {
        display: none;
      }
    }
  `,
  template: `
    <app-card-modal
      [heading]="first() ? '¿Cuándo trabajas?' : 'Horario habitual'"
      label="Horario habitual"
      (closed)="closed.emit()"
    >
      <p class="intro">
        {{
          first()
            ? 'Lo hemos rellenado con lo más habitual. Corrige lo que no encaje: podrás cambiarlo cuando quieras.'
            : 'Las citas que ya están dadas no cambian.'
        }}
      </p>
      @for (group of groups(); track $index; let i = $index) {
        <div class="group" role="group" [attr.aria-label]="'Horario ' + (i + 1)">
          <div class="days">
            @for (weekday of weekdays; track weekday.long; let d = $index) {
              <button
                type="button"
                class="day"
                [attr.aria-label]="weekday.long"
                [title]="weekday.long"
                [attr.aria-pressed]="group.days.includes(d)"
                (click)="toggle(i, d)"
              >
                {{ weekday.short }}
              </button>
            }
            <span class="total">{{ hoursOf(group) }}</span>
          </div>
          <app-time-ranges
            [idPrefix]="'group-' + i"
            [ranges]="group.ranges"
            (rangesChange)="setRanges(i, $event)"
          />
        </div>
      }
      <button type="button" class="btn ghost add" (click)="add()">
        <app-icon name="plus" /> Otras horas para otros días
      </button>

      @if (different().length > 0) {
        <h3>Días distintos</h3>
        <ul class="different">
          @for (e of different(); track e.from) {
            <li>
              <span
                >{{ span(e.from, e.to) }}<br /><span class="muted">{{
                  e.label || (e.ranges.length > 0 ? 'Otro horario' : 'Cerrado')
                }}</span></span
              >
              <span class="muted num">{{ e.ranges.length > 0 ? hours(e.ranges) : 'Cerrado' }}</span>
              <button
                type="button"
                class="btn ghost icon sm"
                [attr.aria-label]="'Volver al horario habitual: ' + span(e.from, e.to)"
                title="Volver al horario habitual"
                (click)="remove(e)"
              >
                <app-icon name="x" />
              </button>
            </li>
          }
        </ul>
      }

      <div foot class="dialog-foot wide">
        @if (problem() || store.error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
        <span class="sum"
          >{{ closedDays() ? closedDays() + ' · ' : ''
          }}<strong>{{ total() }} a la semana</strong></span
        >
        <button
          type="button"
          class="btn primary"
          [disabled]="problem() !== null || store.saving()"
          (click)="save()"
        >
          {{ first() ? 'Empezar' : 'Guardar' }}
        </button>
      </div>
    </app-card-modal>
  `,
})
export class WeekHours {
  protected readonly store = inject(AppointmentSettingsStore);
  private readonly notices = inject(NoticeService);
  private readonly modal = viewChild.required(CardModal);

  /** Today: the different days already gone are not listed. */
  readonly today = input.required<string>();
  readonly closed = output<void>();

  protected readonly weekdays = WEEKDAY_HEADS;
  protected readonly span = spanLabel;
  protected readonly hours = hoursLabel;

  private readonly before = this.store.value();
  protected readonly first = signal(!this.before.scheduled);
  protected readonly groups = signal<WeekGroup[]>(groupWeek(this.before.week));
  /** The different days that go back to the usual hours. */
  private readonly removed = signal<readonly ScheduleException[]>([]);

  protected readonly different = computed(() =>
    this.before.exceptions
      .filter((e) => e.to >= this.today() && !this.removed().includes(e))
      .sort((a, b) => a.from.localeCompare(b.from)),
  );
  private readonly week = computed(() => weekOf(this.groups()));
  protected readonly closedDays = computed(() => closedLabel(this.week()));
  protected readonly total = computed(() => weekTotal(this.week()));
  protected readonly problem = computed(() => groupsProblem(this.groups()));

  protected hoursOf(group: WeekGroup): string {
    return durationLabel(group.days.length * openMinutes(group.ranges));
  }

  protected toggle(index: number, day: number): void {
    this.groups.update((groups) => toggleDay(groups, index, day));
  }

  protected setRanges(index: number, ranges: TimeRange[]): void {
    this.groups.update((groups) => groups.map((g, i) => (i === index ? { ...g, ranges } : g)));
  }

  /** For the days still closed, to be corrected; with none left, the user picks which to move. */
  protected add(): void {
    const closed = this.week().flatMap((ranges, day) => (ranges.length === 0 ? [day] : []));
    this.groups.update((groups) => [...groups, { days: closed.slice(0, 1), ranges: [MORNING] }]);
  }

  protected remove(exception: ScheduleException): void {
    this.removed.update((removed) => [...removed, exception]);
  }

  protected save(): void {
    const week = this.week();
    const removed = this.removed();
    this.store.save(
      ({ exceptions }) => ({
        week,
        ...(removed.length > 0 && {
          exceptions: removed.reduce((left, e) => clearDays(left, e.from, e.to), exceptions),
        }),
      }),
      () => {
        this.notices.done('Horario guardado.');
        this.modal().close();
      },
    );
  }
}
