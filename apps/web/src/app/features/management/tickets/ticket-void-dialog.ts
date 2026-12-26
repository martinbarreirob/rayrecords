import { Component, computed, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MAX_VOID_NOTE_LENGTH,
  VOID_REASONS,
  VOID_REASON_LABELS,
  documentNumberLabel,
  rectificationNumbersNamed,
  ticketNumbersNamed,
  type TicketSeries,
  type VoidReason,
  type VoidTicket,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';

/**
 * Confirms that a ticket is voided: it shows the ticket's number and asks for it to be typed again,
 * so a ticket is never voided by a slip of the finger, and asks why (a test, a duplicate, a
 * customer who did not buy, or another reason written out). It only collects the confirmation: the
 * host voids it and reports back through `saving` and `error`.
 */
@Component({
  selector: 'app-ticket-void-dialog',
  imports: [DialogModule, FormsModule],
  styles: `
    @use './void-dialog' as vd;

    @include vd.void-dialog;

    .input {
      font-variant-numeric: tabular-nums;
    }

    /* The four reasons, two by two: each a box with its radio, the one picked outlined. */
    .reasons {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2);
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;

      legend {
        margin-bottom: var(--space-1);
        padding: 0;
        color: var(--muted);
      }
    }

    .reason {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--control-height);
      padding: var(--space-1) var(--space-3);
      border: 1px solid var(--line);
      border-radius: var(--radius-control);
      background: var(--surface);
      font-size: var(--text-sm);
      cursor: pointer;

      &:has(input:checked) {
        border-color: var(--text);
        background: var(--surface-2);
        font-weight: 500;
      }

      input {
        flex: none;
        margin: 0;
        accent-color: var(--accent);
      }
    }

    @media (width <= 380px) {
      .reasons {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
  template: `
    <p-dialog
      header="Anular ticket"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(440px, 94vw)' }"
    >
      <form id="ticket-void-form" novalidate (submit)="submit($event)">
        <div class="code">
          <span class="muted">{{ series() ? 'Factura rectificativa' : 'Ticket n.º' }}</span>
          <strong>{{ label() }}</strong>
        </div>
        <p class="hint">
          Anular es para un ticket que no debió existir; si la venta fue real pero tiene un error,
          rectifícala. El ticket seguirá en la lista marcado como anulado, pero no contará en los
          totales. Sus unidades vuelven al stock y, si se pagó con un vale, el vale recupera ese
          importe. Los cheques regalo que vendió dejan de funcionar.
          @if (series()) {
            Lo que quitó del ticket original vuelve a contar en él. Una rectificativa anulada no se
            reabre: si hace falta, se hace otra.
          } @else if (cashClose() === null) {
            Se puede reabrir después.
          }
        </p>
        @if (cashClose(); as close) {
          <p class="alert warning closed-note" role="note">
            Está en el cierre n.º {{ close }}: el cierre no cambia; la anulación se verá en su
            detalle.
          </p>
        }
        <fieldset class="reasons">
          <legend>Motivo de la anulación</legend>
          @for (option of reasons; track option) {
            <label class="reason">
              <input
                type="radio"
                name="reason"
                [value]="option"
                [checked]="reason() === option"
                (change)="reason.set(option)"
              />
              {{ reasonLabels[option] }}
            </label>
          }
        </fieldset>
        @if (reason() === 'other') {
          <label class="field">
            <span>Escribe el motivo</span>
            <input
              id="ticket-void-note"
              class="input"
              type="text"
              name="note"
              autocomplete="off"
              required
              [attr.maxlength]="noteMax"
              placeholder="Por qué se anula"
              [ngModel]="note()"
              (ngModelChange)="note.set($event ?? '')"
            />
          </label>
        }
        <label class="field">
          <span>Escribe el número del ticket para confirmarlo</span>
          <input
            id="ticket-void-number"
            class="input"
            type="text"
            name="number"
            [attr.inputmode]="series() ? 'text' : 'numeric'"
            autocomplete="off"
            spellcheck="false"
            maxlength="12"
            [placeholder]="label()"
            [ngModel]="typed()"
            (ngModelChange)="typed.set($event ?? '')"
          />
        </label>
      </form>

      <ng-template #footer>
        <div class="foot">
          @if (error(); as text) {
            <p class="alert" role="alert">{{ text }}</p>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="submit"
            form="ticket-void-form"
            class="btn danger"
            [disabled]="!ready() || saving()"
          >
            {{ saving() ? 'Anulando…' : 'Anular ticket' }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class TicketVoidDialog {
  readonly open = input(false);
  /** The number of the ticket to void. */
  readonly number = input.required<number>();
  /** Its series: `R` for a rectifying invoice, whose number is typed as «R-3» or «3». */
  readonly series = input<TicketSeries | null>(null);
  /**
   * The cash close that took it in, if any: voiding it leaves that close as it was counted, and
   * the ticket cannot be reopened afterwards.
   */
  readonly cashClose = input<number | null>(null);
  /** The host is voiding it: the button waits. */
  readonly saving = input(false);
  /** What went wrong when the host voided it. */
  readonly error = input('');

  readonly confirmed = output<VoidTicket>();
  readonly closed = output<void>();

  protected readonly reasons = VOID_REASONS;
  protected readonly reasonLabels = VOID_REASON_LABELS;
  protected readonly noteMax = MAX_VOID_NOTE_LENGTH;

  protected readonly typed = signal('');
  protected readonly reason = signal<VoidReason | null>(null);
  protected readonly note = signal('');
  protected readonly label = computed(() =>
    documentNumberLabel({ number: this.number(), series: this.series() }),
  );
  /** «51», «000051» and «2027-51» all name the 51 of 2027; «R-3», «R3» or «3», the R-2027-000003. */
  protected readonly matches = computed(() => {
    const typed = this.typed();
    const named = [
      ...ticketNumbersNamed(typed),
      ...(this.series() ? rectificationNumbersNamed(typed) : []),
    ];
    return named.includes(this.number());
  });
  /** The number typed again, a reason picked and, for «Otro motivo», its words. */
  protected readonly ready = computed(
    () =>
      this.matches() &&
      this.reason() !== null &&
      (this.reason() !== 'other' || this.note().trim() !== ''),
  );

  constructor() {
    // Every opening starts empty: the number is typed again and the reason picked each time.
    effect(() => {
      if (!this.open()) return;
      this.typed.set('');
      this.reason.set(null);
      this.note.set('');
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const reason = this.reason();
    if (!this.ready() || !reason || this.saving()) return;
    this.confirmed.emit({
      number: this.number(),
      reason,
      ...(reason === 'other' && { note: this.note().trim() }),
    });
  }
}
