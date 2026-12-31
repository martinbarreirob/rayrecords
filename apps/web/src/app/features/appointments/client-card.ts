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
import { RouterLink } from '@angular/router';
import {
  APPOINTMENT_STATUS_LABELS,
  DEFAULT_TIME_ZONE,
  todayIn,
  type Appointment,
  type AppointmentClient,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { formatCents, telHref } from '../../core/format';
import { CardModal } from '../../core/ui/card-modal';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { visitLabel } from './clients-logic';

/** Appointments of the history shown before asking for all of them. */
const LATEST = 10;

/**
 * The record of a client: how to reach them, what they have come for and what the business notes
 * down. Their data can be erased here, when they ask for it.
 */
@Component({
  selector: 'app-client-card',
  imports: [CardModal, Icon, RouterLink],
  styles: `
    @use '../../core/ui/surface';

    app-card-modal {
      --modal-width: 560px;
    }

    .contact {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin-bottom: var(--space-4);
    }

    .btn > span {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .field-rows {
      margin: var(--space-4) 0;
    }

    .all {
      margin-left: calc(-1 * var(--space-4));
    }

    h3 {
      font-size: var(--text-lg);
      font-weight: 600;
    }

    .history {
      @include surface.rule-between;

      margin: var(--space-1) 0 0;
      padding: 0;
      list-style: none;
    }

    .visit {
      display: grid;
      grid-template-columns: 100px minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--space-3);
      min-height: 48px;
      color: inherit;
    }

    a.visit:hover {
      text-decoration: underline;
    }

    .what {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
  template: `
    @let c = client();
    <app-card-modal
      #modal
      [heading]="c.name"
      [label]="'Ficha de ' + c.name"
      [guarded]="note().trim() !== c.note"
      [error]="error()"
      saveLabel="Guardar"
      [saveDisabled]="saving() || note().trim() === c.note"
      [cancelLabel]="note().trim() === c.note ? 'Cerrar' : 'Cancelar'"
      (confirmed)="save()"
      (closed)="closed.emit()"
    >
      <div class="contact">
        @if (c.phone) {
          <a class="btn" [href]="tel(c.phone)"><app-icon name="phone" /> {{ c.phone }}</a>
        }
        @if (c.email) {
          <a class="btn" [href]="'mailto:' + c.email" [title]="c.email"
            ><app-icon name="mail" /> <span>{{ c.email }}</span></a
          >
        }
      </div>

      <dl class="stat-strip wrap-phone">
        <div>
          <dt>Visitas</dt>
          <dd>{{ c.visits }}</dd>
        </div>
        <div>
          <dt>No vino</dt>
          <dd>{{ c.missed }}</dd>
        </div>
        <div>
          <dt>Canceladas</dt>
          <dd>{{ c.cancelled }}</dd>
        </div>
        <div>
          <dt>Gastado</dt>
          <dd>{{ money(c.spentCents) }}</dd>
        </div>
      </dl>

      <div class="field-rows">
        <label class="field">
          <span>Notas (solo las ves tú)</span>
          <textarea
            id="client-note"
            class="textarea"
            rows="3"
            maxlength="1000"
            placeholder="Lo que conviene recordar: su tinte, cómo le gusta el corte…"
            [value]="note()"
            (input)="note.set($any($event.target).value)"
          ></textarea>
        </label>
      </div>

      <h3 id="client-history">Sus citas</h3>
      @if (history(); as visits) {
        <ul class="history" aria-labelledby="client-history">
          @for (visit of whole() ? visits : visits.slice(0, latest); track visit.id) {
            <li>
              <a
                class="visit"
                [routerLink]="auth.link('/citas/agenda')"
                [queryParams]="{ dia: visit.date }"
              >
                <span class="num muted">{{ day(visit.date) }}</span>
                <span class="what">{{ visit.serviceName }}</span>
                <span
                  class="badge"
                  [class.success]="visit.status === 'done'"
                  [class.danger]="visit.status === 'no_show'"
                  [class.warning]="visit.status === 'pending'"
                  >{{ labels[visit.status] }}</span
                >
              </a>
            </li>
          }
        </ul>
        @if (!whole() && visits.length > latest) {
          <button type="button" class="btn ghost all" (click)="whole.set(true)">
            Ver todas ({{ visits.length }})
          </button>
        }
      } @else if (!error()) {
        <p class="muted" role="status">Cargando sus citas…</p>
      }

      <button foot type="button" class="btn ghost danger start" (click)="erasing.set(true)">
        <app-icon name="trash" /> Borrar sus datos
      </button>
    </app-card-modal>

    @if (erasing()) {
      <app-card-modal
        #question
        role="alertdialog"
        short
        detached
        [width]="440"
        heading="¿Borrar sus datos?"
        saveLabel="Borrar"
        saveTone="danger"
        [saveDisabled]="saving()"
        (confirmed)="erase()"
        (closed)="erasing.set(false)"
      >
        <p class="muted">Se borran su nombre, su contacto y tus notas. No se puede deshacer.</p>
      </app-card-modal>
    }
  `,
})
export class ClientCard {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  protected readonly auth = inject(AuthStore);
  private readonly modal = viewChild.required<CardModal>('modal');
  private readonly question = viewChild<CardModal>('question');

  readonly client = input.required<AppointmentClient>();
  /** Its note, once saved. */
  readonly noted = output<string>();
  readonly erased = output<void>();
  readonly closed = output<void>();

  protected readonly labels = APPOINTMENT_STATUS_LABELS;
  protected readonly money = formatCents;
  protected readonly tel = telHref;
  private readonly today = todayIn(DEFAULT_TIME_ZONE);

  protected readonly history = signal<Appointment[] | null>(null);
  protected readonly latest = LATEST;
  /** All of the history, and not only the latest. */
  protected readonly whole = signal(false);
  protected readonly note = signal('');
  protected readonly saving = signal(false);
  protected readonly erasing = signal(false);
  protected readonly error = signal('');
  private readonly id = computed(() => this.client().id);

  constructor() {
    effect(() => this.note.set(this.client().note));
    effect((onCleanup) => {
      const request = this.api.appointmentClient(this.id()).subscribe({
        next: (visits) => this.history.set(visits),
        error: (error: unknown) => this.error.set(apiErrorMessage(error)),
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  protected day(date: string): string {
    return visitLabel(date, this.today);
  }

  protected save(): void {
    this.saving.set(true);
    this.error.set('');
    this.api.saveClientNote(this.id(), this.note()).subscribe({
      next: (note) => {
        this.saving.set(false);
        this.notices.done('Nota guardada.');
        this.noted.emit(note);
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  protected erase(): void {
    this.saving.set(true);
    this.error.set('');
    this.api.eraseClient(this.id()).subscribe({
      next: () => {
        this.question()?.close();
        this.notices.done('Datos borrados. Sus citas quedan sin nombre.');
        this.erased.emit();
        this.modal().close();
      },
      error: (error: unknown) => {
        this.erasing.set(false);
        this.fail(error);
      },
    });
  }

  private fail(error: unknown): void {
    this.saving.set(false);
    this.error.set(apiErrorMessage(error));
  }
}
