import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { clearDays, type ScheduleException } from '@rayrecords/shared';
import { CardModal } from '../../core/ui/card-modal';
import { NoticeService } from '../../core/ui/notice.service';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { DifferentDays } from './different-days';
import { WeekEditor } from './week-editor';
import {
  closedLabel,
  groupWeek,
  groupsProblem,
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
  imports: [CardModal, DifferentDays, WeekEditor],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    app-card-modal {
      --modal-width: 600px;
    }

    .intro {
      margin-bottom: var(--space-4);
      color: var(--muted);
      line-height: 20px;

      @include bp.below(tablet) {
        padding-inline: var(--space-4);
      }
    }
  `,
  template: `
    <app-card-modal
      [heading]="first() ? '¿Cuándo trabajas?' : 'Horario habitual'"
      label="Horario habitual"
      [guarded]="dirty()"
      [error]="problem() || store.error()"
      [saveLabel]="first() ? 'Empezar' : 'Guardar'"
      [saveWide]="first()"
      [saveDisabled]="problem() !== null || store.saving() || (!first() && !dirty())"
      (confirmed)="save()"
      (closed)="closed.emit()"
    >
      <p class="intro">
        {{
          first()
            ? 'Lo hemos rellenado con lo más habitual. Corrige lo que no encaje: podrás cambiarlo cuando quieras.'
            : 'Las citas que ya están dadas no cambian.'
        }}
      </p>
      <app-week-editor [(groups)]="groups" />
      <app-different-days [exceptions]="left()" [today]="today()" (removed)="remove($event)" />

      <span foot class="sum"
        >{{ closedDays() ? closedDays() + ' · ' : ''
        }}<strong>{{ total() }} a la semana</strong></span
      >
    </app-card-modal>
  `,
})
export class WeekHours {
  protected readonly store = inject(AppointmentSettingsStore);
  private readonly notices = inject(NoticeService);
  private readonly modal = viewChild.required(CardModal);

  readonly today = input.required<string>();
  readonly closed = output<void>();

  private readonly before = this.store.value();
  protected readonly first = signal(!this.before.scheduled);
  protected readonly groups = signal<WeekGroup[]>(groupWeek(this.before.week));
  /** The different days that go back to the usual hours. */
  private readonly removed = signal<readonly ScheduleException[]>([]);

  protected readonly left = computed(() =>
    this.before.exceptions.filter((e) => !this.removed().includes(e)),
  );
  private readonly week = computed(() => weekOf(this.groups()));
  protected readonly closedDays = computed(() => closedLabel(this.week()));
  protected readonly total = computed(() => weekTotal(this.week()));
  protected readonly problem = computed(() => groupsProblem(this.groups()));

  protected readonly dirty = computed(
    () =>
      this.removed().length > 0 || JSON.stringify(this.week()) !== JSON.stringify(this.before.week),
  );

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
