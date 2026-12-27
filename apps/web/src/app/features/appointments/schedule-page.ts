import { Component, computed, inject } from '@angular/core';
import {
  DEFAULT_TIME_ZONE,
  SLOT_MINUTES_OPTIONS,
  WEEKDAY_LABELS,
  addDays,
  todayIn,
  type AppointmentRules,
  type ScheduleException,
  type TimeRange,
} from '@rayrecords/shared';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { SettingsDraft } from './settings-draft';
import { TimeRanges } from './time-ranges';

const HOURS = [
  { minutes: 0, label: 'Sin límite' },
  { minutes: 30, label: '30 minutos antes' },
  { minutes: 60, label: '1 hora antes' },
  { minutes: 120, label: '2 horas antes' },
  { minutes: 180, label: '3 horas antes' },
  { minutes: 360, label: '6 horas antes' },
  { minutes: 720, label: '12 horas antes' },
  { minutes: 1440, label: '1 día antes' },
  { minutes: 2880, label: '2 días antes' },
];

/** «Horario»: the usual week, the days that differ and the rules of online booking. */
@Component({
  selector: 'app-schedule-page',
  imports: [DateField, Icon, PageHeader, TimeRanges],
  providers: [SettingsDraft],
  host: { class: 'page' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    .blocks {
      display: flex;
      flex-direction: column;
      gap: var(--space-5);
      max-width: 52rem;
    }

    h2 {
      margin: 0 0 var(--space-2);
      font-size: var(--text-lg);
    }

    .hint {
      margin: 0 0 var(--space-3);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .day {
      display: grid;
      grid-template-columns: 7rem minmax(0, 1fr);
      gap: var(--space-2) var(--space-4);
      padding: var(--space-3) 0;

      & + .day {
        border-top: 1px solid var(--line-soft);
      }
    }

    .day-label {
      padding-top: var(--space-2);
      font-weight: 500;
    }

    .week {
      padding-block: var(--space-1);
    }

    .exception {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 11rem)) minmax(0, 1fr) auto;
      align-items: end;
      gap: var(--space-3);
      margin-bottom: var(--space-3);
    }

    .wide {
      grid-column: 1 / -1;
    }

    .rules {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-4);
    }

    .check {
      display: flex;
      align-items: flex-start;
      gap: var(--space-2);
      font-size: var(--text-sm);
    }

    .check small {
      display: block;
      color: var(--muted);
      font-size: var(--text-xs);
    }

    .alert {
      margin: var(--space-2) 0 0;
    }

    @include bp.below(tablet) {
      .day {
        grid-template-columns: minmax(0, 1fr);
      }

      .exception {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .label {
        grid-column: 1 / -1;
      }

      .rules {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
  template: `
    <app-page-header title="Horario" eyebrow="Citas" [hideEyebrowOnMobile]="true">
      @if (draft.dirty()) {
        <button type="button" class="btn ghost" (click)="draft.discard()">Descartar</button>
      }
      <button
        type="button"
        class="btn primary"
        [disabled]="!draft.dirty() || draft.saving() || draft.problems().length > 0"
        (click)="draft.save()"
      >
        <app-icon name="device-floppy" /> {{ draft.saving() ? 'Guardando…' : 'Guardar' }}
      </button>
    </app-page-header>

    @if (draft.error()) {
      <p class="alert" role="alert">{{ draft.error() }}</p>
    }

    @if (draft.loading()) {
      <div class="empty" role="status">Cargando horario…</div>
    } @else if (!draft.failed()) {
      <div class="blocks">
        <section aria-labelledby="week-title">
          <h2 id="week-title">Semana habitual</h2>
          <p class="hint">Las citas que ya están dadas no cambian si cambias el horario.</p>
          <div class="card week">
            @for (label of weekdays; track label; let i = $index) {
              <div class="day" role="group" [attr.aria-label]="label">
                <span class="day-label">{{ label }}</span>
                <div>
                  <app-time-ranges
                    [idPrefix]="'week-' + i"
                    [ranges]="draft.value().week[i]!"
                    (rangesChange)="setDay(i, $event)"
                  />
                  @if (draft.problemAt('week.' + i); as problem) {
                    <p class="alert warning" role="alert">{{ problem }}</p>
                  }
                </div>
              </div>
            }
          </div>
        </section>

        <section aria-labelledby="exceptions-title">
          <h2 id="exceptions-title">Vacaciones, festivos y días especiales</h2>
          <p class="hint">
            Esos días valen estas horas en vez de las habituales. Sin horas, está cerrado.
          </p>
          @for (e of draft.value().exceptions; track $index; let i = $index) {
            <div class="card exception" role="group" [attr.aria-label]="e.label || 'Excepción'">
              <div class="field">
                <label [for]="'exception-from-' + i">Desde</label>
                <app-date-field
                  [inputId]="'exception-from-' + i"
                  [value]="e.from"
                  (valueChange)="setFrom(i, $event)"
                />
              </div>
              <div class="field">
                <label [for]="'exception-to-' + i">Hasta</label>
                <app-date-field
                  [inputId]="'exception-to-' + i"
                  [value]="e.to"
                  (valueChange)="$event && setException(i, { to: $event })"
                />
              </div>
              <label class="field label">
                <span>Motivo (solo lo ves tú)</span>
                <input
                  class="input"
                  maxlength="60"
                  placeholder="Vacaciones"
                  [value]="e.label"
                  (input)="setException(i, { label: $any($event.target).value })"
                />
              </label>
              <button
                type="button"
                class="btn ghost icon danger"
                [attr.aria-label]="'Quitar ' + (e.label || 'la excepción')"
                (click)="removeException(i)"
              >
                <app-icon name="trash" />
              </button>
              <div class="wide">
                <app-time-ranges
                  [idPrefix]="'exception-' + i"
                  [ranges]="e.ranges"
                  (rangesChange)="setException(i, { ranges: $event })"
                />
                @if (draft.problemAt('exceptions.' + i); as problem) {
                  <p class="alert warning" role="alert">{{ problem }}</p>
                }
              </div>
            </div>
          }
          <button type="button" class="btn" (click)="addException()">
            <app-icon name="plus" /> Añadir días
          </button>
        </section>

        <section aria-labelledby="rules-title">
          <h2 id="rules-title">Reglas de la reserva online</h2>
          <div class="card rules">
            <label class="field">
              <span>Ofrecer una hora cada</span>
              <select
                class="select"
                (change)="setRule({ slotMinutes: $any(+$any($event.target).value) })"
              >
                @for (n of slotOptions; track n) {
                  <option [value]="n" [selected]="n === rules().slotMinutes">{{ n }} min</option>
                }
              </select>
            </label>
            <label class="field">
              <span>Días por delante que se pueden reservar</span>
              <input
                class="input"
                type="number"
                min="1"
                max="365"
                [value]="rules().maxDaysAhead"
                (change)="setNumber('maxDaysAhead', $any($event.target), 365)"
              />
            </label>
            <label class="field">
              <span>Reservar como tarde</span>
              <select
                class="select"
                (change)="setRule({ minNoticeMinutes: +$any($event.target).value })"
              >
                @for (h of notice(rules().minNoticeMinutes); track h.minutes) {
                  <option [value]="h.minutes" [selected]="h.minutes === rules().minNoticeMinutes">
                    {{ h.label }}
                  </option>
                }
              </select>
            </label>
            <label class="field">
              <span>Cancelar online como tarde</span>
              <select
                class="select"
                (change)="setRule({ cancelNoticeMinutes: +$any($event.target).value })"
              >
                @for (h of notice(rules().cancelNoticeMinutes); track h.minutes) {
                  <option
                    [value]="h.minutes"
                    [selected]="h.minutes === rules().cancelNoticeMinutes"
                  >
                    {{ h.label }}
                  </option>
                }
              </select>
            </label>
            <label class="field">
              <span>Citas pendientes por cliente</span>
              <input
                class="input"
                type="number"
                min="1"
                max="20"
                [value]="rules().maxActivePerClient"
                (change)="setNumber('maxActivePerClient', $any($event.target), 20)"
              />
            </label>
            <label class="check">
              <input
                type="checkbox"
                [checked]="rules().autoConfirm"
                (change)="setRule({ autoConfirm: $any($event.target).checked })"
              />
              <span
                >Confirmar las reservas automáticamente
                <small>Si no, la hora queda guardada hasta que la confirmes en la agenda.</small>
              </span>
            </label>
          </div>
        </section>
      </div>
    }
  `,
})
export class SchedulePage {
  protected readonly draft = inject(SettingsDraft);
  protected readonly weekdays = WEEKDAY_LABELS;
  protected readonly slotOptions = SLOT_MINUTES_OPTIONS;
  protected readonly rules = computed(() => this.draft.value().rules);

  /** The usual choices, and the stored one when it is none of them. */
  protected notice(current: number): { minutes: number; label: string }[] {
    if (HOURS.some((h) => h.minutes === current)) return HOURS;
    return [...HOURS, { minutes: current, label: `${current} minutos antes` }];
  }

  protected setDay(index: number, ranges: TimeRange[]): void {
    this.draft.patch({
      week: this.draft.value().week.map((day, i) => (i === index ? ranges : day)),
    });
  }

  protected setException(index: number, patch: Partial<ScheduleException>): void {
    this.draft.patch({
      exceptions: this.draft
        .value()
        .exceptions.map((e, i) => (i === index ? { ...e, ...patch } : e)),
    });
  }

  /** A first day after the last one takes the last one with it. */
  protected setFrom(index: number, from: string): void {
    if (!from) return;
    const { to } = this.draft.value().exceptions[index]!;
    this.setException(index, { from, to: to < from ? from : to });
  }

  /** The day after the last exception, so the new one never lands on another. */
  protected addException(): void {
    const { exceptions } = this.draft.value();
    const last = exceptions.map((e) => e.to).reduce((a, b) => (a > b ? a : b), '');
    const today = todayIn(DEFAULT_TIME_ZONE);
    const day = last >= today ? addDays(last, 1) : today;
    this.draft.patch({
      exceptions: [...exceptions, { from: day, to: day, ranges: [], label: '' }],
    });
  }

  protected removeException(index: number): void {
    this.draft.patch({
      exceptions: this.draft.value().exceptions.filter((_, i) => i !== index),
    });
  }

  protected setRule(patch: Partial<AppointmentRules>): void {
    this.draft.patch({ rules: { ...this.rules(), ...patch } });
  }

  /** A whole number from 1 to `max`; anything else goes back to the one there was. */
  protected setNumber(
    key: 'maxDaysAhead' | 'maxActivePerClient',
    field: HTMLInputElement,
    max: number,
  ): void {
    const n = Math.round(Number(field.value));
    if (field.value.trim() !== '' && n >= 1 && n <= max) this.setRule({ [key]: n });
    else field.value = String(this.rules()[key]);
  }
}
