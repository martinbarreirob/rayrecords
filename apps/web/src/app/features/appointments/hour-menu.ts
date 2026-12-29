import { Component, computed, input, output } from '@angular/core';
import { fromMinutes, type Appointment } from '@rayrecords/shared';
import { capital, dayParts } from '../../core/day-labels';
import { countLabel } from '../../core/format';
import { countAppointments, endTime, itemTitle, type HourCell } from './agenda-logic';
import { StaffAvatar } from './staff-avatar';

/**
 * An hour of the week of a team, opened: who starts in it, who goes on from before and who is free,
 * each with the button to write an appointment.
 */
@Component({
  selector: 'app-hour-menu',
  imports: [StaffAvatar],
  styles: `
    :host {
      display: block;
      width: 372px;
      padding: 20px 0 var(--space-3);
    }

    header {
      padding: 0 20px 10px;

      h2 {
        font-size: var(--text-lg);
        font-weight: 600;
      }
    }

    .muted,
    h3 {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    h3 {
      margin: 6px 20px 0;
      padding-top: 6px;
      border-top: 1px solid var(--line);
      font-weight: 500;
      line-height: 24px;
    }

    header + h3 {
      margin-top: 0;
    }

    ul {
      margin: 0;
      padding: 0 8px;
      list-style: none;
    }

    .row {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      width: 100%;
      min-height: 48px;
      padding: 4px 12px;
      border: 0;
      border-radius: 22px;
      background: none;
      color: inherit;
      font: inherit;
      line-height: 18px;
      text-align: left;
    }

    button.row {
      cursor: pointer;

      &:hover {
        background: var(--menu-hover);
      }
    }

    .at {
      flex: none;
      width: 44px;
      font-size: var(--text-sm);
      font-weight: 600;

      small {
        display: block;
        color: var(--muted);
        font-size: var(--text-xs);
        font-weight: 400;
      }
    }

    .who {
      flex: 1 1 auto;
      min-width: 0;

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
  `,
  template: `
    <header>
      <h2 class="num">{{ title() }}</h2>
      <p class="muted">{{ summary() }}</p>
    </header>
    @for (group of groups(); track group.name) {
      @if (group.name) {
        <h3>{{ group.name }}</h3>
      }
      <ul>
        @for (entry of group.entries; track entry.item.id) {
          <li>
            <button type="button" class="row" data-pick (click)="open.emit(entry.item)">
              <span class="at num"
                >{{ entry.item.time }}<small>{{ end(entry.item) }}</small></span
              >
              <span class="who">
                <strong class="truncate">{{ name(entry.item) }}</strong>
                <small class="truncate">{{ what(entry.item, entry.person?.name) }}</small>
              </span>
              <app-staff-avatar [person]="entry.person" />
            </button>
          </li>
        }
      </ul>
    }
    @if (cell().free.length > 0) {
      <h3>Libres</h3>
      <ul>
        @for (f of cell().free; track f.person.id) {
          <li class="row">
            <app-staff-avatar [person]="f.person" />
            <span class="who">
              <strong class="truncate">{{ f.person.name }}</strong>
              <small class="num">De {{ clock(f.from) }} a {{ clock(f.until) }}</small>
            </span>
            <button
              type="button"
              class="btn sm"
              data-pick
              [attr.aria-label]="'Dar cita con ' + f.person.name + ' a las ' + clock(f.from)"
              (click)="take.emit({ staffId: f.person.id, time: clock(f.from) })"
            >
              Dar cita
            </button>
          </li>
        }
      </ul>
    }
  `,
})
export class HourMenu {
  readonly day = input.required<string>();
  readonly cell = input.required<HourCell>();
  readonly open = output<Appointment>();
  readonly take = output<{ staffId: string; time: string }>();

  protected readonly clock = fromMinutes;
  protected readonly name = itemTitle;
  protected readonly end = endTime;

  protected readonly title = computed(() => {
    const { weekday, day } = dayParts(this.day());
    const { hour } = this.cell();
    return `${capital(weekday)} ${day}, ${fromMinutes(hour)} – ${fromMinutes(hour + 60)}`;
  });
  protected readonly summary = computed(() => {
    const { starting, going, free, past } = this.cell();
    const count = countAppointments([...starting, ...going].map(({ item }) => item));
    const people = countLabel(free.length, 'persona libre', 'personas libres');
    return [countLabel(count, 'cita', 'citas'), !past && (free.length > 0 ? people : 'Lleno')]
      .filter(Boolean)
      .join(' · ');
  });
  protected readonly groups = computed(() =>
    [
      { name: '', entries: this.cell().starting },
      { name: 'Siguen de antes', entries: this.cell().going },
    ].filter(({ entries }) => entries.length > 0),
  );

  protected what(item: Appointment, person: string | undefined): string {
    return [item.serviceName, person ?? item.staffName].filter(Boolean).join(' · ');
  }
}
