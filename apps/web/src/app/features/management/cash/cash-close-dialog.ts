import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DIFFERENCE_NOTE_THRESHOLD_CENTS,
  cashTotals,
  closeFigures,
  salesCents,
  ticketCashCents,
  documentNumberLabel,
  type CurrentCash,
  type Ticket,
} from '@rayrecords/shared';
import { CardModal } from '../../../core/ui/card-modal';
import { centsToField, eurosToCents, formatCents } from '../../../core/format';
import { Icon } from '../../../core/ui/icon';
import { NumericInput } from '../../../core/ui/numeric-input';
import { CashBalance } from './cash-balance';
import { keepPresets } from './cash-logic';
import { CashOpeningField } from './cash-opening-field';
import { CashTicketCells } from './cash-ticket-cells';

/**
 * What the confirmation hands back: what stays in the drawer, the note of the close and the open
 * tickets left out of it, for the next one.
 */
export interface CashCloseChoice {
  keptCents: number;
  note: string;
  exclude: string[];
}

/**
 * «Cerrar caja»: the confirmation of a close. It lists the tickets it takes in (one can be left
 * for the next close by unticking it), shows what should be in the drawer against what was
 * counted (with the float it started from, which can be set here when it was not what the last
 * close left), asks how much stays for the next day and works out what goes to the bank. Without a
 * count, or with one made before later sales or movements, it sends to count first, and a
 * difference over the threshold needs its reason. With the last close reopened, it is that close
 * that is closed again.
 */
@Component({
  selector: 'app-cash-close-dialog',
  imports: [
    CardModal,
    FormsModule,
    Icon,
    NumericInput,
    CashBalance,
    CashTicketCells,
    CashOpeningField,
  ],
  styleUrl: './cash-dialogs.scss',
  template: `
    <app-card-modal
      [heading]="reopened() ? 'Volver a cerrar el cierre n.º ' + reopened() : 'Cerrar caja'"
      [open]="open()"
      [width]="520"
      [saveLabel]="
        busy() ? 'Cerrando…' : reopened() ? 'Volver a cerrar e imprimir' : 'Cerrar e imprimir'
      "
      [saveDisabled]="!canClose()"
      saveWide
      saveIcon="lock"
      (confirmed)="confirm()"
      (closed)="closed.emit()"
    >
      @if (cash(); as c) {
        <div class="close-body">
          <p class="lead">
            Se {{ closing() === 1 ? 'cierra' : 'cierran' }} {{ closing() }}
            {{ closing() === 1 ? 'ticket' : 'tickets' }} ({{ money(sold()) }}) y su forma de pago ya
            no podrá cambiar.
            @if (left().length) {
              {{ left().length }} {{ left().length === 1 ? 'pasa' : 'pasan' }} al siguiente cierre.
            }
          </p>

          @if (tickets(); as list) {
            @if (list.length) {
              <section class="close-tickets" aria-labelledby="close-tickets-title">
                <header class="close-tickets-head">
                  <span id="close-tickets-title">
                    Tickets del cierre
                    <span class="muted num">({{ closing() }} de {{ list.length }})</span>
                  </span>
                  @if (left().length) {
                    <button type="button" class="link" (click)="includeAll()">Incluir todos</button>
                  }
                </header>
                <ul class="close-tickets-list">
                  @for (ticket of list; track ticket.id) {
                    @let out = excluded().has(ticket.id);
                    <li [class.out]="out">
                      <label>
                        <input
                          type="checkbox"
                          [checked]="!out"
                          [attr.aria-label]="
                            (ticket.series
                              ? 'Incluir la rectificativa '
                              : 'Incluir el ticket n.º ') +
                            numberLabel(ticket) +
                            ' en el cierre'
                          "
                          (change)="toggle(ticket.id, $any($event.target).checked)"
                        />
                        <app-cash-ticket-cells
                          [ticket]="ticket"
                          [out]="out"
                          [hidePayOnPhone]="true"
                        />
                      </label>
                    </li>
                  }
                </ul>
                <p class="hint">
                  @if (left().length) {
                    Los desmarcados pasan al siguiente cierre. Su efectivo,
                    {{ money(deferredCents()) }}, se queda en la caja.
                  } @else {
                    Desmarca un ticket para dejarlo para el siguiente cierre.
                  }
                </p>
              </section>
            }
          } @else {
            <p class="hint" role="status">Cargando los tickets del cierre…</p>
          }

          <app-cash-opening-field
            inputId="cash-close-opening"
            [opening]="c.openingCents"
            [carried]="c.lastClose ? c.carriedCents : null"
            (openingChange)="openingChange.emit($event)"
          />

          @if (countedCents() === null) {
            <dl class="sum-list">
              <div class="single">
                <dt>Debería haber en caja</dt>
                <dd class="num">{{ money(c.expectedCents) }}</dd>
              </div>
            </dl>
            <div class="alert warning with-action">
              <span>
                @if (countStale()) {
                  Ha habido ventas o movimientos desde el recuento: vuelve a contar.
                } @else {
                  Todavía no has contado el efectivo.
                }
              </span>
              <button type="button" class="btn sm" (click)="countRequested.emit()">
                <app-icon name="coins" />
                Contar ahora
              </button>
            </div>
          } @else {
            <app-cash-balance [expected]="c.expectedCents" [counted]="countedCents()!">
              <button countedNote type="button" class="link" (click)="countRequested.emit()">
                Volver a contar
              </button>
            </app-cash-balance>

            <div class="keep field-rows">
              <div class="field">
                <label for="cash-kept">Se deja en caja</label>
                <input
                  id="cash-kept"
                  class="input num big"
                  appNumeric="decimal"
                  inputmode="decimal"
                  autocomplete="off"
                  [attr.aria-invalid]="!keptValid() || null"
                  [ngModel]="keptText()"
                  (ngModelChange)="keptText.set($event)"
                />
                <div class="presets">
                  @for (preset of presets(); track preset.label) {
                    <button
                      type="button"
                      class="btn sm"
                      (click)="keptText.set(field(preset.cents))"
                    >
                      {{ preset.label }}
                    </button>
                  }
                </div>
              </div>
              <div class="field">
                <span>Al banco</span>
                <output class="bank num" for="cash-kept">
                  {{ keptValid() ? money(figures().withdrawnCents) : '—' }}
                </output>
                <span class="hint">Sale en el Z, para apuntarlo en el sobre.</span>
              </div>
            </div>
            @if (!keptValid()) {
              <p class="hint danger" role="alert">No se puede dejar más de lo contado.</p>
            } @else if (!figures().deferredCovered) {
              <p class="hint danger" role="alert">
                Deja al menos {{ money(deferredCents()) }}: es el efectivo de los tickets que pasan
                al siguiente cierre.
              </p>
            }

            <div class="field-rows">
              <label class="field">
                <span>
                  @if (figures().noteNeeded) {
                    Motivo del descuadre (obligatorio por encima de {{ money(threshold) }})
                  } @else {
                    Nota
                  }
                </span>
                <textarea
                  class="textarea"
                  rows="2"
                  maxlength="500"
                  [placeholder]="
                    figures().noteNeeded
                      ? 'Un cambio mal dado, un cobro repetido…'
                      : 'Un descuadre explicado, una incidencia…'
                  "
                  [ngModel]="note()"
                  (ngModelChange)="note.set($event)"
                ></textarea>
              </label>
            </div>
          }

          @if (error(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
        </div>
      }
    </app-card-modal>
  `,
})
export class CashCloseDialog {
  readonly open = input(false);
  readonly cash = input<CurrentCash | null>(null);
  /** The count taken as good; `null` while the drawer has not been counted. */
  readonly countedCents = input<number | null>(null);
  /** There is a saved count, but the drawer should hold something else now: it is counted again. */
  readonly countStale = input(false);
  readonly busy = input(false);
  readonly error = input('');
  /** The tickets still open, which the close takes in; `null` while they load. */
  readonly tickets = input<Ticket[] | null>(null);
  readonly confirmed = output<CashCloseChoice>();
  /** «Contar ahora» / «Volver a contar»: the page opens the count and comes back here. */
  readonly countRequested = output<void>();
  /** The float was changed: the page works out what the drawer should hold with it. */
  readonly openingChange = output<number>();
  readonly closed = output<void>();

  protected readonly money = formatCents;
  protected readonly field = centsToField;
  protected readonly threshold = DIFFERENCE_NOTE_THRESHOLD_CENTS;
  protected readonly numberLabel = documentNumberLabel;
  /** The number of the reopened close this one saves again, if any. */
  protected readonly reopened = computed(() => this.cash()?.reopened?.number ?? null);

  /** The period of the till; a new one (after a close, or the first opening) resets the fields. */
  private readonly period = computed(() => this.cash(), {
    equal: (a, b) => (a?.lastClose?.number ?? 0) === (b?.lastClose?.number ?? 0) && !a === !b,
  });
  /** What stays in the drawer, as typed: the float of the period until it is changed. */
  protected readonly keptText = linkedSignal(() => centsToField(this.period()?.openingCents ?? 0));
  /** Going to count and back keeps what was typed; a new period starts with no note. */
  protected readonly note = linkedSignal({ source: this.period, computation: () => '' });
  /** The open tickets unticked: they wait for the next close. A new period starts with none. */
  protected readonly excluded = linkedSignal({
    source: this.period,
    computation: () => new Set<string>(),
  });

  /**
   * The open tickets split into those the close takes in and those left for the next one, with the
   * cash of the latter: still in the drawer, so what stays must cover it.
   */
  private readonly split = computed(() => {
    const excluded = this.excluded();
    const included: Ticket[] = [];
    const left: Ticket[] = [];
    let deferredCents = 0;
    for (const ticket of this.tickets() ?? []) {
      if (excluded.has(ticket.id)) {
        left.push(ticket);
        deferredCents += ticketCashCents(ticket);
      } else {
        included.push(ticket);
      }
    }
    return { included, left, deferredCents };
  });
  protected readonly left = computed(() => this.split().left);
  protected readonly deferredCents = computed(() => this.split().deferredCents);
  /** What the close adds up: the ticked tickets, or the whole period until they load. */
  private readonly totals = computed(() =>
    this.tickets() ? cashTotals(this.split().included) : (this.cash()?.totals ?? null),
  );
  protected readonly closing = computed(() => this.totals()?.tickets ?? 0);

  protected readonly sold = computed(() => {
    const totals = this.totals();
    return totals ? salesCents(totals) : 0;
  });
  protected readonly presets = computed(() => keepPresets(this.cash()?.openingCents ?? 0));
  protected readonly kept = computed(() => {
    const cents = eurosToCents(this.keptText() || '0');
    return cents !== null && cents >= 0 ? cents : null;
  });
  /** The arithmetic of the close: difference, what goes to the bank and what it requires. */
  protected readonly figures = computed(() =>
    closeFigures({
      expectedCents: this.cash()?.expectedCents ?? 0,
      countedCents: this.countedCents() ?? 0,
      keptCents: this.kept() ?? 0,
      deferredCents: this.deferredCents(),
    }),
  );
  protected readonly keptValid = computed(() => this.kept() !== null && this.figures().keptValid);
  protected readonly canClose = computed(
    () =>
      !this.busy() &&
      !!this.cash() &&
      this.countedCents() !== null &&
      this.keptValid() &&
      this.figures().deferredCovered &&
      (!this.figures().noteNeeded || !!this.note().trim()),
  );

  protected toggle(id: string, included: boolean): void {
    this.excluded.update((excluded) => {
      const next = new Set(excluded);
      if (included) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected includeAll(): void {
    this.excluded.set(new Set());
  }

  protected confirm(): void {
    const kept = this.kept();
    if (!this.canClose() || kept === null) return;
    this.confirmed.emit({
      keptCents: kept,
      note: this.note().trim(),
      exclude: this.left().map((ticket) => ticket.id),
    });
  }
}
