import { Component, computed, inject, input, output } from '@angular/core';
import { fromMinutes, type Appointment } from '@rayrecords/shared';
import { countLabel } from '../../core/format';
import { Dropdown } from '../../core/ui/dropdown';
import { countAppointments, itemTitle, type HourCell } from './agenda-logic';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { HourMenu } from './hour-menu';

/** What it says besides its names, its count and its edges, and each name. In pixels, as below. */
const REST = 27;
const LINE = 15;

/**
 * An hour of the week of a team: how many appointments start in it, whose and what for, as many as
 * fit. Pressed, it opens to be read whole.
 */
@Component({
  selector: 'app-hour-cell',
  imports: [Dropdown, HourMenu],
  styles: `
    :host {
      position: absolute;
      inset-inline: 1px 0;
      z-index: 1;
    }

    .cell {
      width: 100%;
      height: 100%;
      padding: 2px;
      border: 0;
      background: none;
      color: var(--text);
      font: inherit;
      font-size: var(--text-xs);
      line-height: 15px;
      text-align: left;
      cursor: pointer;

      .lines {
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow: hidden;
        padding: 3px 9px;
        border-radius: 12px;
        background: var(--accent-soft);
      }

      &.is-full .lines {
        background: var(--surface-3);
      }

      &.past .lines {
        background: var(--surface-2);
      }

      &.void .lines {
        background: none;
      }

      &.past,
      &.void {
        color: var(--muted);
      }

      &.past i {
        opacity: 0.5;
      }

      &:hover .lines,
      &.on .lines {
        background: var(--tint);
      }

      &:is(.is-full, .past, .void):is(:hover, .on) .lines {
        background: var(--surface-4);
      }
    }

    .count {
      display: flex;
      flex: none;
      justify-content: space-between;
      gap: var(--space-2);
      min-height: 17px;
      margin-bottom: 1px;
      white-space: nowrap;

      strong {
        font-size: var(--text-sm);
        font-weight: 600;
        line-height: 17px;
      }
    }

    .one {
      display: flex;
      flex: none;
      align-items: center;
      gap: 5px;
      min-width: 0;

      i {
        flex: none;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--hue-text);
      }

      > span {
        flex: 1 1 auto;
        min-width: 0;
      }

      small {
        color: var(--muted);
        font-size: inherit;
      }

      b {
        flex: none;
        font-weight: 600;
      }
    }
  `,
  template: `
    <button
      #box
      type="button"
      [class]="'cell ' + state()"
      [class.on]="on()"
      [attr.aria-label]="label()"
      aria-haspopup="dialog"
      (click)="toggled.emit($event)"
    >
      <span class="lines">
        <span class="count">
          <strong class="num">{{ title() }}</strong>
          @if (cell().full && cell().starting.length > 0) {
            <span>Lleno</span>
          }
        </span>
        @for (entry of cell().starting.slice(0, lines()); track entry.item.id; let last = $last) {
          <span class="one">
            <i [class]="'hue-' + store.colorOf(entry.item)"></i>
            <span class="truncate"
              >{{ itemTitle(entry.item) }} <small>{{ entry.item.serviceName }}</small></span
            >
            @if (last && cell().starting.length > lines()) {
              <b class="num">+{{ cell().starting.length - lines() }}</b>
            }
          </span>
        }
      </span>
    </button>
    @if (on()) {
      <app-dropdown
        popup="dialog"
        popupLabel="Citas de esta hora"
        [anchor]="box"
        (closed)="closed.emit()"
      >
        <app-hour-menu
          panel
          [day]="day()"
          [cell]="cell()"
          (open)="open.emit($event)"
          (take)="take.emit($event)"
        />
      </app-dropdown>
    }
  `,
})
export class HourCellView {
  protected readonly store = inject(AppointmentSettingsStore);

  readonly day = input.required<string>();
  readonly cell = input.required<HourCell>();
  /** How tall it is drawn, in pixels. */
  readonly height = input.required<number>();
  /** Open, to be read whole. */
  readonly on = input(false);
  readonly toggled = output<MouseEvent>();
  readonly closed = output<void>();
  readonly open = output<Appointment>();
  readonly take = output<{ staffId: string; time: string }>();

  protected readonly itemTitle = itemTitle;
  /** How many appointments have room for their line. */
  protected readonly lines = computed(() => Math.max(0, Math.floor((this.height() - REST) / LINE)));

  protected readonly title = computed(() => {
    const { starting, going } = this.cell();
    if (starting.length > 0) {
      const count = countAppointments(starting.map(({ item }) => item));
      return count > 0 ? countLabel(count, 'cita', 'citas') : 'Ocupado';
    }
    const on = going.length;
    return on > 0 ? `${on === 1 ? 'Sigue' : 'Siguen'} ${countLabel(on, 'cita', 'citas')}` : '';
  });
  protected readonly state = computed(() => {
    const { past, full } = this.cell();
    return past ? 'past' : full ? 'is-full' : this.title() ? 'some' : 'void';
  });
  protected readonly label = computed(() => {
    const { hour, full } = this.cell();
    return `${fromMinutes(hour)}, ${this.title() || 'sin citas'}${full ? ', lleno' : ''}`;
  });
}
