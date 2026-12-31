import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import {
  MORNING,
  isAhead,
  openingHours,
  rangesProblem,
  setStaffDay,
  setStaffWeekday,
  weekdayIndex,
  workingHours,
  type Appointment,
  type AppointmentStaff,
  type Now,
  type TimeRange,
} from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { dayHoursLabel, outsideHours } from './agenda-logic';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { injectDelayedSave } from './delayed-save';
import { hoursLabel } from '../../core/day-labels';
import { StaffAvatar } from './staff-avatar';
import { TimeRanges } from './time-ranges';

/**
 * Who comes on a day and at what hours, inside the panel of that day (`app-day-hours`), which says
 * whether a change is for that day only or for every week. It saves by itself, always from what there
 * was when it opened, so changing one's mind about which of the two leaves no trace.
 */
@Component({
  selector: 'app-day-staff',
  imports: [Icon, StaffAvatar, TimeRanges],
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/surface';

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    li + li {
      border-top: 1px solid var(--line);
    }

    .row {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      gap: var(--space-3);
      min-height: 52px;
    }

    .who {
      flex: 1 1 auto;
      min-width: 0;
      line-height: 18px;

      strong,
      small {
        display: block;
      }

      strong {
        font-weight: 500;
      }

      small {
        color: var(--muted);
        font-size: var(--text-sm);
      }
    }

    app-time-ranges {
      margin: 0 0 var(--space-3) 40px;
    }

    .alert {
      margin: 0 0 var(--space-3);
      font-size: var(--text-sm);
      line-height: 18px;
    }

    /* A phone: a block with a row for each, and the hours of one are rows of it too. */
    @include bp.below(tablet) {
      ul {
        @include surface.form-block(var(--space-4));
      }

      .row {
        min-height: 60px;
      }

      .who strong {
        font-size: var(--text-lg);
      }

      app-time-ranges {
        margin: 0 calc(-1 * var(--space-4));
        background: none;
      }
    }
  `,
  template: `
    <ul>
      @for (row of rows(); track row.person.id) {
        <li>
          <div class="row">
            <app-staff-avatar [person]="row.person" />
            <span class="who">
              <strong class="truncate">{{ row.person.name }}</strong>
              <small class="num truncate">{{ row.hours }}</small>
            </span>
            @if (row.ranges.length > 0) {
              <button
                type="button"
                class="btn ghost icon sm"
                [attr.aria-label]="'Cambiar las horas de ' + row.person.name"
                [attr.aria-expanded]="editing() === row.person.id"
                (click)="editing.set(editing() === row.person.id ? '' : row.person.id)"
              >
                <app-icon name="pencil" />
              </button>
            }
            <input
              type="checkbox"
              role="switch"
              [attr.aria-label]="'Viene ' + row.person.name"
              [checked]="row.ranges.length > 0"
              (change)="toggle(row.person, $any($event.target).checked)"
            />
          </div>
          @if (editing() === row.person.id && row.ranges.length > 0) {
            <app-time-ranges
              [idPrefix]="'staff-' + row.person.id"
              [startOpen]="true"
              [ranges]="row.ranges"
              (rangesChange)="change(row.person.id, $event)"
            />
          }
          @if (row.problem) {
            <p class="alert" role="alert">{{ row.problem }}</p>
          } @else if (row.warning) {
            <p class="alert warning" role="status">{{ row.warning }}</p>
          }
        </li>
      }
    </ul>
  `,
})
export class DayStaff {
  private readonly store = inject(AppointmentSettingsStore);

  readonly day = input.required<string>();
  /** The appointments of the day. */
  readonly items = input.required<readonly Appointment[]>();
  readonly now = input.required<Now>();
  /** Every week, and not only this day. */
  readonly everyWeek = input(false);

  /** The people as they were when it opened, and the hours given to them since. */
  private readonly before = this.store.value().staff;
  private readonly edits = signal<Readonly<Record<string, TimeRange[]>>>({});
  protected readonly editing = signal('');
  private readonly saving = injectDelayedSave(() => this.save());

  protected readonly rows = computed(() => {
    const settings = this.store.value();
    const day = this.day();
    const ahead = this.items().filter((a) => isAhead(a, this.now()));
    return this.store.people().map((person) => {
      const edited = this.edits()[person.id];
      const ranges = edited ?? workingHours(settings, day, person);
      const own = ahead.filter((a) => a.staffId === person.id);
      const out = outsideHours(own, ranges).length;
      return {
        person,
        ranges,
        hours: edited
          ? edited.length > 0
            ? hoursLabel(edited)
            : 'No viene'
          : dayHoursLabel(settings, day, person),
        problem: rangesProblem(ranges),
        warning:
          out > 0 ? `Tiene ${out === 1 ? 'una cita' : `${out} citas`} fuera de esas horas.` : '',
      };
    });
  });

  constructor() {
    let first = true;
    effect(() => {
      this.everyWeek();
      if (first) first = false;
      else untracked(() => this.save());
    });
  }

  protected change(id: string, ranges: TimeRange[]): void {
    this.edits.update((edits) => ({ ...edits, [id]: ranges }));
    this.saving.later();
  }

  /** Comes at their usual hours, or at those of the business when that day they had none. */
  protected toggle(person: AppointmentStaff, comes: boolean): void {
    if (!comes) return this.change(person.id, []);
    const usual = person.week?.[weekdayIndex(this.day())] ?? [];
    const business = openingHours(this.store.value(), this.day());
    const [ranges] = [usual, business, [MORNING]].filter((r) => r.length > 0);
    this.change(person.id, [...ranges!]);
  }

  private save(): void {
    this.saving.forget();
    const edits = Object.entries(this.edits()).filter(([, ranges]) => !rangesProblem(ranges));
    if (edits.length === 0) return;
    const day = this.day();
    const set = this.everyWeek() ? setStaffWeekday : setStaffDay;
    this.store.save((settings) => ({
      staff: settings.staff.map((person) => {
        const ranges = edits.find(([id]) => id === person.id)?.[1];
        const before = this.before.find((p) => p.id === person.id);
        if (!ranges || !before) return person;
        const { week, exceptions } = set(settings, before, day, ranges);
        return { ...person, week, exceptions };
      }),
    }));
  }
}
