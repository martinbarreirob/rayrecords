import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import type { AppointmentStaff } from '@rayrecords/shared';
import { joinSpanish } from '../../core/day-labels';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { ColorDiscs } from './color-discs';
import { StaffHours } from './staff-hours';
import { WeekChart } from './week-chart';
import { restLabel, weekTotal } from './week-groups';

let forms = 0;

/**
 * Somebody of the team: what they are called, what they do and when. The same form fills their card
 * while it is edited and the modal of a new one (`isNew`): it keeps what is typed until it is saved.
 */
@Component({
  selector: 'app-staff-form',
  imports: [ColorDiscs, Dropdown, Icon, StaffHours, WeekChart],
  styles: `
    :host {
      display: flex;
      flex-direction: column;
    }

    form {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: 14px;
    }

    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .written {
      display: flex;
      gap: var(--space-2);

      .input {
        flex: 1 1 auto;
        min-width: 0;
      }
    }

    .dd-opt small {
      margin-left: auto;
      color: var(--muted);
      font-size: var(--text-sm);
    }

    app-week-chart {
      margin-top: var(--space-1);
    }

    .total,
    .switch {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      min-height: var(--control-height-sm);
    }

    .switch {
      padding-top: 14px;
      border-top: 1px solid var(--line);
      cursor: pointer;
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      margin-top: auto;
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }

    .alert,
    .note {
      margin: 0;
    }

    .note {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
  template: `
    <form
      novalidate
      [attr.aria-label]="isNew() ? 'Nueva persona' : 'Editar a ' + person().name"
      (submit)="submit($event)"
      (keydown.escape)="escape($event)"
    >
      <label class="field">
        <span>Nombre</span>
        <input
          class="input"
          maxlength="60"
          autocomplete="off"
          data-autofocus
          [id]="id + '-name'"
          [value]="fields().name"
          (input)="patch({ name: $any($event.target).value })"
        />
      </label>
      <div class="field">
        <span>Puesto</span>
        @if (writing()) {
          <div class="written">
            <input
              class="input"
              maxlength="40"
              autocomplete="off"
              placeholder="Escribe el puesto"
              aria-label="Nuevo puesto"
              [id]="id + '-position'"
              [value]="fields().position"
              (input)="patch({ position: $any($event.target).value })"
            />
            <button
              type="button"
              class="btn ghost icon"
              aria-label="Elegir uno de los que hay"
              (click)="writing.set(false); patch({ position: person().position })"
            >
              <app-icon name="x" />
            </button>
          </div>
        } @else {
          <app-dropdown block label="Puesto">
            <span trigger class="truncate">{{ fields().position || 'Sin puesto' }}</span>
            <div panel class="dd-menu" role="menu">
              @for (p of positions(); track p.name) {
                <button
                  type="button"
                  class="dd-opt"
                  role="menuitemradio"
                  data-pick
                  [attr.aria-checked]="p.name === fields().position"
                  (click)="patch({ position: p.name })"
                >
                  {{ p.name || 'Sin puesto' }}
                  @if (p.who) {
                    <small class="truncate">{{ p.who }}</small>
                  }
                </button>
              }
              <button type="button" class="dd-opt" role="menuitem" data-pick (click)="write()">
                <app-icon name="plus" /> Nuevo puesto
              </button>
            </div>
          </app-dropdown>
        }
      </div>
      <div class="field">
        <span [id]="id + '-color'">Color en la agenda</span>
        <app-color-discs
          [labelledBy]="id + '-color'"
          [value]="fields().color"
          (valueChange)="patch({ color: $event })"
        />
      </div>
      @if (services().length > 0) {
        <div class="field">
          <span [id]="id + '-services'">Qué servicios hace</span>
          <div class="chips" role="group" [attr.aria-labelledby]="id + '-services'">
            <button
              type="button"
              class="chip"
              [attr.aria-pressed]="fields().serviceIds === null"
              (click)="patch({ serviceIds: fields().serviceIds === null ? [] : null })"
            >
              Todos
            </button>
            @for (s of services(); track s.id) {
              <button
                type="button"
                class="chip"
                [attr.aria-pressed]="fields().serviceIds?.includes(s.id) ?? false"
                (click)="toggleService(s.id)"
              >
                {{ s.name }}
              </button>
            }
          </div>
        </div>
      }
      <div class="field">
        <span [id]="id + '-hours'">Horario</span>
        <div class="segmented fill" role="group" [attr.aria-labelledby]="id + '-hours'">
          <button
            type="button"
            [attr.aria-pressed]="fields().week === null"
            (click)="patch({ week: null })"
          >
            El del negocio
          </button>
          <button type="button" [attr.aria-pressed]="fields().week !== null" (click)="ownWeek()">
            Propio
          </button>
        </div>
      </div>
      <app-week-chart [week]="week()" [color]="fields().color" />
      <div class="total">
        <span
          ><strong class="num">{{ total() }} a la semana</strong>
          @if (rest(); as text) {
            <br /><span class="note">{{ text }}</span>
          }
        </span>
        <button type="button" class="btn sm" (click)="hours.set(true)">Cambiar</button>
      </div>
      <label class="switch">
        Reserva online
        <input
          type="checkbox"
          role="switch"
          [checked]="fields().online"
          (change)="patch({ online: $any($event.target).checked })"
        />
      </label>
      @if (note(); as text) {
        <p class="note">{{ text }}</p>
      }
      @if (tried() && problem()) {
        <p class="alert" role="alert">{{ problem() }}</p>
      }
      <div class="foot">
        @if (isNew()) {
          <span class="spacer"></span>
          <button type="button" class="btn" (click)="cancelled.emit()">Cancelar</button>
          <button type="submit" class="btn primary">Añadir</button>
        } @else {
          <button type="button" class="btn danger" (click)="removed.emit()">
            <app-icon name="trash" /> Borrar
          </button>
          <span class="spacer"></span>
          <button type="submit" class="btn primary">Listo</button>
        }
      </div>
    </form>

    @if (hours()) {
      <app-staff-hours
        [person]="fields()"
        (saved)="patch({ week: $event.week, exceptions: $event.exceptions })"
        (closed)="hours.set(false)"
      />
    }
  `,
})
export class StaffForm {
  private readonly store = inject(AppointmentSettingsStore);

  readonly person = input.required<AppointmentStaff>();
  readonly isNew = input(false);
  /** Something to know before saving. */
  readonly note = input('');
  readonly saved = output<AppointmentStaff>();
  readonly removed = output<void>();
  readonly cancelled = output<void>();

  protected readonly id = `staff-${forms++}`;
  protected readonly fields = linkedSignal(() => this.person());
  protected readonly writing = signal(false);
  protected readonly hours = signal(false);
  protected readonly tried = signal(false);

  protected readonly services = computed(() => this.store.value().services);
  protected readonly week = computed(() => this.fields().week ?? this.store.value().week);
  protected readonly total = computed(() => weekTotal(this.week()));
  protected readonly rest = computed(() => restLabel(this.week()));
  /** None, and those there are with who has each. */
  protected readonly positions = computed(() => {
    const names = new Map<string, string[]>([['', []]]);
    for (const p of this.store.value().staff) {
      if (p.position) names.set(p.position, [...(names.get(p.position) ?? []), p.name]);
    }
    return [...names].map(([name, who]) => ({ name, who: joinSpanish(who) }));
  });
  protected readonly problem = computed(() => {
    const { name, serviceIds } = this.fields();
    if (!name.trim()) return 'Escribe su nombre';
    return serviceIds?.length === 0 && this.services().length > 0
      ? 'Elige al menos un servicio'
      : '';
  });

  protected patch(patch: Partial<AppointmentStaff>): void {
    this.fields.update((f) => ({ ...f, ...patch }));
  }

  /** From «Todos», the first one pressed is the only one. */
  protected toggleService(id: string): void {
    const chosen = this.fields().serviceIds ?? [];
    this.patch({
      serviceIds: chosen.includes(id) ? chosen.filter((s) => s !== id) : [...chosen, id],
    });
  }

  protected write(): void {
    this.patch({ position: '' });
    this.writing.set(true);
    setTimeout(() => document.getElementById(`${this.id}-position`)?.focus());
  }

  /** Starts from the hours of the business, to be changed. */
  protected ownWeek(): void {
    if (this.fields().week) return;
    this.patch({ week: structuredClone(this.store.value().week) });
    this.hours.set(true);
  }

  /** Leaves the card as it was; the modal of a new one closes by itself. */
  protected escape(event: Event): void {
    if (this.isNew()) return;
    event.stopPropagation();
    this.cancelled.emit();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.tried.set(true);
    if (this.problem()) return;
    const fields = this.fields();
    this.saved.emit({ ...fields, name: fields.name.trim(), position: fields.position.trim() });
  }
}
