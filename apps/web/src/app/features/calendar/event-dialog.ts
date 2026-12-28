import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { CalendarEntry } from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { CardModal } from '../../core/ui/card-modal';
import { DateField } from '../../core/ui/date-field';
import { TimeField } from '../../core/ui/time-field';
import { NoticeService } from '../../core/ui/notice.service';

/**
 * Creates an event of the calendar or edits one: its title, date and time. A modal, and on a phone a
 * sheet from the bottom. With no `event` it
 * creates (the date starts at `defaultDate`). It saves and closes on its own, and notifies
 * with `saved` (the date, so the screen can show the day where the event ended up).
 */
@Component({
  selector: 'app-event-dialog',
  imports: [CardModal, DateField, TimeField],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    app-card-modal {
      --modal-width: 480px;
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-4);
    }

    .wide {
      grid-column: 1 / -1;
    }

    @include bp.below(tablet) {
      .dialog-foot .btn {
        flex: 1 1 0;
      }
    }
  `,
  template: `
    @if (open()) {
      <app-card-modal
        #modal
        short
        [heading]="event() ? 'Editar evento' : 'Nuevo evento'"
        [label]="event() ? 'Editar evento' : 'Nuevo evento'"
        [guarded]="dirty()"
        (closed)="closed.emit()"
      >
        <form id="event-form" class="grid" novalidate (submit)="save($event)">
          <label class="field wide">
            <span>Título</span>
            <input
              #titleInput
              data-autofocus
              class="input"
              type="text"
              name="title"
              autocomplete="off"
              placeholder="Qué hay que hacer"
              maxlength="300"
              required
              [value]="title()"
              (input)="title.set(titleInput.value)"
            />
          </label>
          <div class="field">
            <label for="event-date">Fecha</label>
            <app-date-field inputId="event-date" [required]="true" [(value)]="date" />
          </div>
          <div class="field">
            <label for="event-time">Hora (opcional)</label>
            <app-time-field inputId="event-time" [(value)]="time" />
          </div>
        </form>

        <div foot class="dialog-foot">
          @if (error(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
          <button type="button" class="btn" (click)="modal.close()">Cancelar</button>
          <button
            type="submit"
            form="event-form"
            class="btn primary"
            [disabled]="saving() || !title().trim() || !date()"
          >
            {{ event() ? 'Guardar' : 'Añadir' }}
          </button>
        </div>
      </app-card-modal>
    }
  `,
})
export class EventDialog {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);

  readonly open = input(false);
  /** The event being edited; `null` creates a new one. */
  readonly event = input<Pick<CalendarEntry, 'id' | 'title' | 'dueDate' | 'time'> | null>(null);
  /** The date a new event starts on. */
  readonly defaultDate = input('');

  readonly saved = output<string>();
  readonly closed = output<void>();

  private readonly modal = viewChild(CardModal);
  protected readonly title = signal('');
  protected readonly date = signal('');
  protected readonly time = signal('');
  protected readonly error = signal('');
  protected readonly saving = signal(false);
  private readonly initial = signal('');

  protected readonly dirty = computed(
    () => JSON.stringify([this.title(), this.date(), this.time()]) !== this.initial(),
  );

  constructor() {
    // Each time it opens, the fields start from the event.
    effect(() => {
      if (!this.open()) return;
      const event = this.event();
      const values = [
        event?.title ?? '',
        event?.dueDate ?? this.defaultDate(),
        event?.time ?? '',
      ] as const;
      this.title.set(values[0]);
      this.date.set(values[1]);
      this.time.set(values[2]);
      this.initial.set(JSON.stringify(values));
      this.error.set('');
      this.saving.set(false);
    });
  }

  protected save(event: Event): void {
    event.preventDefault();
    const target = this.event();
    const title = this.title().trim();
    const date = this.date();
    if (!title || !date || this.saving()) return;
    this.saving.set(true);
    const time = this.time();
    const request = target
      ? this.api.updateEvent(target.id, { title, date, time: time || null })
      : this.api.createEvent({ title, date, ...(time && { time }) });
    request.subscribe({
      next: () => {
        // It stays as saving while it leaves, so a second Enter does not save again.
        this.notices.done(`Evento «${title}» ${target ? 'guardado' : 'creado'}.`);
        this.modal()?.close();
        this.saved.emit(date);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }
}
