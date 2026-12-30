import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BottomSheet } from '../../../core/ui/bottom-sheet';
import {
  DEFAULT_TIME_ZONE,
  EMPTY_SHOP,
  PAYMENT_LABELS,
  buildReceipt,
  documentNumberLabel,
  exactDocumentText,
  exactNumberText,
  ticketPayment,
  rectificationNumbersNamed,
  ticketNumbersNamed,
  ticketNumberLabel,
  todayIn,
  voidBlock,
  rectifyBlock,
  type Ticket,
  type TicketCustomer,
  type VoidTicket,
  type Voucher,
  voucherHasCredit,
} from '@rayrecords/shared';
import type { Subscription } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { AuthStore } from '../../../core/auth/auth.store';
import { formatCents, formatDate, formatDateTime } from '../../../core/format';
import { PageHeader } from '../../../core/ui/page-header';
import { downloadText } from '../../../core/text-export';
import { DATA_TABLE } from '../../../core/ui/data-table/data-table';
import { TableColumns } from '../../../core/ui/data-table/table-columns';
import { createTable } from '../../../core/ui/data-table/table-model';
import { Dropdown } from '../../../core/ui/dropdown';
import { DateRangeFilter } from '../date-range-filter';
import { TicketCustomerDialog } from './ticket-customer-dialog';
import { TicketVoidDialog } from './ticket-void-dialog';
import { VoucherVoidDialog } from './voucher-void-dialog';
import { TicketVoucherDialog, type VoucherToApply } from './ticket-voucher-dialog';
import {
  ALL_DATES,
  EXPORT_LIMIT,
  LOOKUP_DELAY_MS,
  INVOICE_CHOICES,
  TICKETS_LIMIT,
  filterTickets,
  invoiceParam,
  isRangeActive,
  ticketLinesToCsv,
  ticketsFileName,
  ticketsToCsv,
  type InvoiceFilter,
  giftVouchersTotal,
  ticketsTotal,
  toTicketRows,
  unitsLabel,
  vatBreakdown,
  vatSummary,
  canExchange,
  countedTickets,
  exchangeDeadline,
  voidSummary,
  canReopenVoided,
  KIND_CHOICES,
  STATE_CHOICES,
  VOUCHER_CHOICES,
  VOUCHER_STATE_LABELS,
  filterVouchers,
  listEntries,
  paymentText,
  ticketStateBadge,
  rectificationBadge,
  ticketTitle,
  canApplyVoucher,
  toVoucherRows,
  type KindFilter,
  type ListEntry,
  type StateFilter,
  type VoucherFilter,
  type VoucherRow,
  type DateRange,
  type TicketRow,
} from './tickets-logic';
import { Icon } from '../../../core/ui/icon';
import { injectDetailSheet, injectIsPhone } from '../../../core/ui/viewport';
import { FilterMenu } from '../../../core/ui/filter-menu';
import { FitViewport } from '../../../core/ui/fit-viewport';
import { AddButton } from '../../../core/ui/add-button';
import { StockSearchService } from '../../../core/stock-search/stock-search.service';
import { TicketPrinter } from '../../../core/print/ticket-printer';
import { BusinessStore } from '../../../core/business/business.store';
import { NoticeService } from '../../../core/ui/notice.service';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from '../../../core/ui/confirm-dialog';
import { Router, RouterLink } from '@angular/router';
import { question } from '../../../core/ui/confirmations';

/**
 * The tickets generated in sales, newest first, with the chosen one opened next to the list as a
 * receipt. `?ticket=<id>` opens a specific one (the sales screen links here after a sale) and
 * `?cierre=<n>` shows the tickets of a cash close. The compensation vouchers are listed with them:
 * they are not sales and the cash close does not count them, but they are given at the till.
 */
@Component({
  selector: 'app-tickets-page',
  imports: [
    Icon,
    BottomSheet,
    NgTemplateOutlet,
    FormsModule,
    AddButton,
    PageHeader,
    DateRangeFilter,
    FilterMenu,
    FitViewport,
    RouterLink,
    ConfirmDialog,
    Dropdown,
    TicketCustomerDialog,
    TicketVoidDialog,
    TicketVoucherDialog,
    VoucherVoidDialog,
    DATA_TABLE,
    TableColumns,
  ],
  providers: [ConfirmationService],
  host: {
    class: 'page',
    '(document:keydown.escape)': 'onEscape()',
  },
  styleUrl: './tickets-page.scss',
  template: `
    <app-page-header
      title="Tickets"
      eyebrow="Gestión"
      [hideEyebrowOnMobile]="true"
      [stretchActions]="true"
    >
      <app-dropdown label="Exportar los tickets" buttonClass="btn icon-phone">
        <app-icon trigger name="download" />
        <span trigger class="label">{{ exporting() ? 'Exportando…' : 'Exportar' }}</span>
        <div panel class="dd-menu" role="menu" aria-label="Exportar">
          <p class="dd-note">Se exporta lo que dejan la búsqueda y los filtros.</p>
          <button
            type="button"
            data-pick
            role="menuitem"
            class="dd-opt"
            (click)="export('tickets')"
          >
            <app-icon name="file" /> Tickets (CSV)
          </button>
          <button type="button" data-pick role="menuitem" class="dd-opt" (click)="export('lineas')">
            <app-icon name="table" /> Líneas con IVA (CSV)
          </button>
        </div>
      </app-dropdown>
      <a class="btn icon-phone" routerLink="/gestion/tickets/formato" title="Formato de ticket">
        <app-icon name="settings" />
        <span class="label">Formato de ticket</span>
      </a>
      @if (canSell()) {
        <app-add-button label="Nueva venta" [fillOnMobile]="true" (pressed)="stockSearch.show()" />
      }
    </app-page-header>

    @if (error(); as message) {
      <p class="alert page-alert" role="alert">{{ message }}</p>
    }

    <div class="list-toolbar">
      <label class="search">
        <app-icon name="search" />
        <span class="sr-only">Buscar tickets</span>
        <input
          class="input"
          type="search"
          autocomplete="off"
          enterkeyhint="search"
          placeholder="Buscar por número, producto o vale…"
          [ngModel]="query()"
          (ngModelChange)="query.set($event ?? '')"
        />
      </label>
      <app-filter-menu [count]="filterCount()" (cleared)="clearFilters()">
        @defer (on idle) {
          <div class="field wide">
            <span id="tickets-filter-kind">Mostrar</span>
            <div class="segmented" role="group" aria-labelledby="tickets-filter-kind">
              @for (choice of kindChoices; track choice.id) {
                <button
                  type="button"
                  [attr.aria-pressed]="kind() === choice.id"
                  (click)="setKind(choice.id)"
                >
                  {{ choice.label }}
                </button>
              }
            </div>
          </div>
          <app-date-range-filter [(range)]="range" />
          @if (kind() !== 'vouchers') {
            <div class="field wide">
              <span id="tickets-filter-state">Estado</span>
              <div class="segmented" role="group" aria-labelledby="tickets-filter-state">
                @for (choice of stateChoices; track choice.id) {
                  <button
                    type="button"
                    [attr.aria-pressed]="state() === choice.id"
                    (click)="state.set(choice.id)"
                  >
                    {{ choice.label }}
                  </button>
                }
              </div>
            </div>
            <div class="field">
              <label for="tickets-close">Cierre n.º</label>
              <input
                id="tickets-close"
                class="input num"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                placeholder="Todos"
                [value]="closeNumber() ?? ''"
                (change)="setClose($any($event.target).value)"
                (keydown.enter)="setClose($any($event.target).value)"
              />
            </div>
          } @else {
            <div class="field wide">
              <span id="tickets-filter-voucher">Vales</span>
              <div class="segmented" role="group" aria-labelledby="tickets-filter-voucher">
                @for (choice of voucherChoices; track choice.id) {
                  <button
                    type="button"
                    [attr.aria-pressed]="voucherFilter() === choice.id"
                    (click)="voucherFilter.set(choice.id)"
                  >
                    {{ choice.label }}
                  </button>
                }
              </div>
            </div>
          }
          <div class="field wide" [hidden]="kind() === 'vouchers'">
            <span id="tickets-filter-invoice">Factura</span>
            <div class="segmented" role="group" aria-labelledby="tickets-filter-invoice">
              @for (choice of invoiceChoices; track choice.id) {
                <button
                  type="button"
                  [attr.aria-pressed]="invoice() === choice.id"
                  (click)="invoice.set(choice.id)"
                >
                  {{ choice.label }}
                </button>
              }
            </div>
          </div>
        }
      </app-filter-menu>
      <span class="spacer"></span>
      <span class="shown muted" aria-live="polite">{{ shownLabel() }}</span>
      <app-table-columns [table]="table" />
    </div>

    <div class="layout" appFitViewport>
      <section class="list" aria-label="Lista de tickets">
        <app-data-table
          label="Tickets"
          loadingText="Cargando tickets…"
          pressable
          [table]="table"
          [rows]="entries()"
          [loading]="loading()"
          [selected]="selectedEntry()?.id ?? null"
          (rowPress)="select($event)"
        >
          <ng-template [appCell]="table" column="number" let-entry>
            <button
              type="button"
              class="row-key"
              [attr.aria-pressed]="entry.id === selectedEntry()?.id"
              [attr.aria-label]="
                entry.kind === 'voucher'
                  ? 'Ver el vale ' + entry.voucher.code
                  : 'Ver ' + title(entry.ticket)
              "
            >
              {{ entryNumber(entry) }}
            </button>
          </ng-template>
          <ng-template [appCell]="table" column="when" let-entry>
            <span class="when">
              <span class="muted num">{{ entryWhen(entry) }}</span>
              <ng-container *ngTemplateOutlet="marks; context: { $implicit: entry }" />
            </span>
          </ng-template>
          <ng-template [appCell]="table" column="state" let-entry>
            <span class="states">
              <ng-container *ngTemplateOutlet="states; context: { $implicit: entry }" />
            </span>
          </ng-template>
          <ng-template [appCell]="table" column="units" let-entry>
            @if (entry.kind === 'ticket') {
              {{ entry.ticket.units }}
            } @else {
              <span class="muted">—</span>
            }
          </ng-template>
          <ng-template [appCell]="table" column="payment" let-entry>
            {{ (entry.kind === 'ticket' && paymentText(entry.ticket)) || '—' }}
          </ng-template>
          <ng-template [appCell]="table" column="customer" let-entry>
            @let customer = entry.kind === 'ticket' ? entry.ticket.customer : null;
            <span [title]="customer?.name ?? ''">{{ customer?.name ?? '—' }}</span>
          </ng-template>
          <ng-template [appCell]="table" column="total" let-entry>
            <ng-container *ngTemplateOutlet="amount; context: { $implicit: entry }" />
          </ng-template>

          <ng-template [appPhoneRow]="table" let-entry>
            <span class="ph">
              <span class="ph-name">
                <span class="ph-number">{{ entryNumber(entry) }}</span>
                <ng-container *ngTemplateOutlet="marks; context: { $implicit: entry }" />
              </span>
              <ng-container *ngTemplateOutlet="amount; context: { $implicit: entry }" />
              <span class="ph-more muted">{{ entryWhen(entry) }}</span>
              <span class="states">
                <ng-container *ngTemplateOutlet="states; context: { $implicit: entry }" />
              </span>
            </span>
          </ng-template>

          <ng-template appTableEmpty>
            @if (listed().length) {
              <p>Ningún ticket coincide con la búsqueda.</p>
              <button type="button" class="btn sm" (click)="query.set('')">Quitar búsqueda</button>
            } @else if (filterCount()) {
              <p>No hay nada con esos filtros.</p>
              <button type="button" class="btn sm" (click)="clearFilters()">Quitar filtros</button>
            } @else {
              <p>Todavía no hay tickets. Se crean en «Ventas» con el botón «Imprimir ticket».</p>
            }
          </ng-template>
        </app-data-table>
        @if (entries().length) {
          @if (capped()) {
            <p class="note muted">Se muestran los {{ limit }} tickets más recientes.</p>
          }
          <p class="note phone-only muted" aria-live="polite">{{ shownLabel() }}</p>
        }
      </section>

      @if (phone()) {
        <!-- Phone: the ticket is a bottom sheet; it closes with a tap outside or by dragging it down. -->
        @let ticket = selected();
        @let shownVoucher = selectedVoucher();
        <app-bottom-sheet
          [state]="sheetOpen() ? 'expanded' : 'closed'"
          (stateChange)="sheetOpen.set($event !== 'closed')"
          [collapsible]="false"
          [label]="ticket ? title(ticket) : shownVoucher ? voucherTitle(shownVoucher) : 'Ticket'"
        >
          <span sheetHeader class="sheet-title">
            @if (shownVoucher) {
              <span class="sheet-name">{{ voucherTitle(shownVoucher) }}</span>
              <span class="muted">{{ shownVoucher.when }}</span>
            }
            @if (ticket) {
              <span class="sheet-name">{{ title(ticket) }}</span>
              <span class="muted">{{ ticket.when }}</span>
              @if (ticket.voidedAt) {
                <span class="badge danger">Anulado</span>
              } @else if (deadline(); as limit) {
                <span class="deadline" [class.late]="limit.late">{{ limit.text }}</span>
              }
              @if (ticket.giftCode) {
                <span class="muted">
                  Código regalo <strong class="num">{{ ticket.giftCode }}</strong>
                </span>
              }
            }
          </span>
          @if (ticket) {
            <div class="detail-sheet">
              <ng-container *ngTemplateOutlet="lines; context: { $implicit: ticket }" />
            </div>
          } @else if (shownVoucher) {
            <div class="detail-sheet">
              <ng-container
                *ngTemplateOutlet="voucherDetail; context: { $implicit: shownVoucher }"
              />
            </div>
          }
        </app-bottom-sheet>
      } @else {
        <aside class="detail" aria-live="polite" aria-label="Ticket seleccionado">
          @if (selected(); as ticket) {
            <header class="detail-head">
              <span class="head-title">
                <h2>{{ title(ticket) }}</h2>
                <span class="muted num" title="Fecha de expedición">{{ ticket.when }}</span>
                @if (!ticket.voidedAt && deadline(); as limit) {
                  <span class="deadline" [class.late]="limit.late">{{ limit.text }}</span>
                }
              </span>
              <span class="head-side">
                @if (ticket.voidedAt) {
                  <span class="badge danger">Anulado</span>
                }
                @if (ticket.giftCode) {
                  <span class="gift-code">
                    <span class="muted">Código regalo</span>
                    <strong class="num">{{ ticket.giftCode }}</strong>
                  </span>
                }
              </span>
            </header>
            <ng-container *ngTemplateOutlet="lines; context: { $implicit: ticket }" />
          } @else if (selectedVoucher(); as voucher) {
            <header class="detail-head">
              <span class="head-title">
                <h2>{{ voucherTitle(voucher) }}</h2>
                <span class="muted num" title="Fecha de emisión">{{ voucher.when }}</span>
              </span>
            </header>
            <ng-container *ngTemplateOutlet="voucherDetail; context: { $implicit: voucher }" />
          } @else if (!loading()) {
            <p class="detail-empty muted">Elige un ticket de la lista para ver su detalle.</p>
          }
        </aside>
      }
    </div>

    <!-- What a row is, or carries, besides its number. -->
    <ng-template #marks let-entry>
      @if (entry.kind === 'voucher') {
        @if (entry.voucher.gift) {
          <span
            class="badge kind"
            title="Vendido por adelantado: cuenta como venta el día que se cobró"
          >
            Cheque
          </span>
        } @else {
          <span
            class="badge kind"
            title="Vale para el cliente: no es una venta ni cuenta en el cierre de caja"
          >
            Vale
          </span>
        }
      } @else {
        @let row = entry.ticket;
        @if (row.customer) {
          <span class="badge" [title]="'Factura a nombre de ' + row.customer.name">Factura</span>
        }
        @if (row.voucherIssued) {
          <span class="badge" [title]="'Vale ' + row.voucherIssued.code">Vale</span>
        }
        @if (row.giftVouchers?.length) {
          <span class="badge" title="Con este ticket se vendió un cheque regalo">Cheque</span>
        }
        @if (row.giftCode) {
          <span class="badge" [title]="'Ticket regalo ' + row.giftCode">Regalo</span>
        }
      }
    </ng-template>

    <ng-template #states let-entry>
      @if (entry.kind === 'voucher') {
        <span class="badge dot" [class.success]="entry.voucher.state === 'ok'">
          {{ stateLabel(entry.voucher) }}
        </span>
      } @else {
        @let badge = stateBadge(entry.ticket);
        <span
          class="badge dot"
          [class.danger]="badge.tone === 'danger'"
          [class.success]="badge.tone === 'success'"
          [title]="badge.title"
        >
          {{ badge.label }}
        </span>
        @if (rectification(entry.ticket); as tag) {
          <span class="badge" [title]="tag.title">{{ tag.label }}</span>
        }
      }
    </ng-template>

    <ng-template #amount let-entry>
      @if (entry.kind === 'voucher') {
        <span class="amount muted num" title="No suma en el total de los tickets">
          {{ money(entry.voucher.amountCents) }}
        </span>
      } @else {
        <span class="amount num" [class.struck]="entry.ticket.voidedAt">
          {{ money(entry.ticket.amountCents) }}
        </span>
      }
    </ng-template>

    <ng-template #actions let-ticket>
      @if (ticket.voidedAt) {
        <div class="alert voided-note" role="status">
          <app-icon name="alert-circle" />
          <span class="voided-text">
            {{ voidSummary(ticket) }}.
            @if (ticket.cashClose) {
              Sigue en el cierre n.º {{ ticket.cashClose }}, que no cambia: allí consta como anulado
              después del cierre. Si la venta fue real, haz un ticket nuevo.
            } @else {
              No cuenta en el cierre de caja ni en los totales.
            }
          </span>
          <!-- A voided rectification is not brought back (another one is made instead), nor one
               voided inside a cash close (that close is a day already counted). -->
          @if (canReopenVoided(ticket)) {
            <button
              type="button"
              class="btn sm"
              title="Deshace la anulación: el ticket vuelve a contar en la caja"
              [disabled]="busy()"
              (click)="confirmReopen(ticket)"
            >
              <app-icon name="repeat" />
              {{ reopenSaving() ? 'Reabriendo…' : 'Reabrir' }}
            </button>
          }
        </div>
      } @else {
        <!-- Always in sight: printing, which is what is asked for most, exchanging and voiding. The
             rest is in the menu, so that the lines of the ticket have the room. -->
        <div class="ticket-actions">
          <div class="print-actions">
            <button
              type="button"
              class="btn primary"
              [disabled]="busy()"
              (click)="printTicket(ticket)"
            >
              <app-icon name="printer" />
              Imprimir ticket
            </button>
            <app-dropdown label="Más acciones del ticket" buttonClass="btn icon" align="end">
              <app-icon trigger name="dots" />
              <div panel class="dd-menu" role="menu" aria-label="Más acciones del ticket">
                <span class="dd-title" role="presentation">Copias</span>
                <button
                  type="button"
                  class="dd-opt"
                  role="menuitem"
                  data-pick
                  [title]="
                    ticket.giftCode
                      ? 'Copia sin precios con el código ' + ticket.giftCode
                      : 'Crea el código y saca la copia sin precios'
                  "
                  [disabled]="busy() || !ticket.lines.length"
                  (click)="giftReceipt(ticket)"
                >
                  <app-icon name="gift" />
                  Ticket regalo
                </button>
                <button
                  type="button"
                  class="dd-opt"
                  role="menuitem"
                  data-pick
                  [title]="
                    ticket.customer
                      ? 'Factura a nombre de ' + ticket.customer.name + ': ver o editar los datos'
                      : 'Pide los datos del cliente y saca la copia'
                  "
                  [disabled]="busy()"
                  (click)="customerOpen.set(true)"
                >
                  <app-icon name="file-invoice" />
                  {{ ticket.customer ? 'Editar factura' : 'Factura' }}
                </button>
                <!-- How it was paid can be corrected until a cash close takes the ticket in: the method, or
                     a voucher that was not applied. -->
                @if ((detail()?.dueCents ?? 0) !== 0 && !ticket.cashClose) {
                  @let byCard = ticketPayment(ticket) === 'card';
                  <span class="dd-title" role="presentation">Cobro</span>
                  <button
                    type="button"
                    class="dd-opt"
                    role="menuitem"
                    data-pick
                    [disabled]="busy()"
                    (click)="switchPayment(ticket)"
                  >
                    <app-icon [name]="byCard ? 'cash' : 'credit-card'" />
                    Cambiar a {{ byCard ? 'efectivo' : 'tarjeta' }}
                  </button>
                  @if (voucherApplicable(ticket)) {
                    <button
                      type="button"
                      class="dd-opt"
                      role="menuitem"
                      data-pick
                      title="El cliente traía un vale que no se aplicó: paga parte de lo cobrado y se le devuelve"
                      [disabled]="busy()"
                      (click)="openVoucher()"
                    >
                      <app-icon name="ticket" />
                      Aplicar vale
                    </button>
                  }
                }
                <!-- A rectifying invoice is corrected through its original: no «Rectificar» on it. It is done
                     in Ventas, so it is only for who has it. -->
                @if (!ticket.series && canSell()) {
                  @let notRectifiable = rectifyBlock(ticket);
                  <span class="dd-title" role="presentation">Corregir</span>
                  <button
                    type="button"
                    class="dd-opt"
                    role="menuitem"
                    data-pick
                    [title]="
                      notRectifiable ??
                      'Factura rectificativa: abre Ventas con este ticket para quitar o añadir artículos, o corregir un precio. El ticket no cambia.'
                    "
                    [disabled]="!!notRectifiable || busy()"
                    (click)="rectify(ticket)"
                  >
                    <app-icon name="pencil" />
                    Rectificar
                  </button>
                }
              </div>
            </app-dropdown>
          </div>
          <div class="fix-actions">
            <!-- Exchanging is done in Ventas, so it is only for who has it; a rectifying invoice is
                 corrected through its original. -->
            @if (exchangeable(ticket) && !ticket.series && canSell()) {
              <a
                class="btn"
                title="Cambio o devolución: abre Ventas con este ticket"
                routerLink="/gestion/ventas"
                [queryParams]="{ cambio: exactNumber(ticket.number) }"
              >
                <app-icon name="arrows-exchange" />
                Cambio
              </a>
            }
            <!-- Voiding: red, so it is never taken for one of the others; it asks for the number. -->
            @let blocked = voidBlock(ticket);
            <button
              type="button"
              class="btn danger"
              [title]="
                blocked ?? 'Anula un ticket que no debió existir: deja de contar en los totales'
              "
              [disabled]="!!blocked || busy()"
              (click)="openVoid()"
            >
              <app-icon name="trash" />
              Anular
            </button>
          </div>
        </div>
      }
    </ng-template>

    <ng-template #lines let-ticket>
      @let receipt = detail();
      <ng-template #returnedLines>
        <ul class="lines">
          @for (line of receipt?.returns ?? []; track $index) {
            <li>
              <span class="line-qty num">{{ line.quantity }} ×</span>
              <span class="line-name">
                {{ line.name }}
                <small class="muted num">{{ money(line.unitPriceCents) }} / ud.</small>
              </span>
              <span class="line-total num">−{{ money(line.totalCents) }}</span>
            </li>
          }
        </ul>
      </ng-template>
      <!-- One scroll for everything above the total: the exchange and the voucher as cards, as in
           the cart of Ventas, then the lines sold. -->
      <div class="detail-body">
        @if (ticket.rectifies; as original) {
          <p class="ref-note muted">
            Rectifica al
            <button
              type="button"
              class="link"
              (click)="showTicket(original.ticketId, original.number)"
            >
              n.º {{ numberLabel(original.number) }}
            </button>
            del {{ dayLabel(original.createdAt) }}.
          </p>
        }
        @if (ticket.rectifiedBy?.length) {
          <p class="ref-note muted">
            Rectificado por
            @for (by of ticket.rectifiedBy; track by.ticketId; let last = $last) {
              <button
                type="button"
                class="link"
                (click)="showTicket(by.ticketId, by.number, by.series)"
              >
                {{ docLabel(by) }}</button
              >{{ last ? '.' : ',' }}
            }
          </p>
        }
        @if (receipt?.rectifies; as rectifies) {
          <section class="inset-card" aria-label="Se quita del ticket original">
            <header class="inset-card-head">
              <strong>Se quita del ticket n.º {{ numberLabel(rectifies.number) }}</strong>
              <span class="inset-card-meta muted">A lo que se cobró entonces</span>
            </header>
            @if (receipt?.returns?.length) {
              <ng-container [ngTemplateOutlet]="returnedLines" />
            } @else {
              <p class="muted">Nada: solo añade artículos.</p>
            }
          </section>
        }
        @if (receipt?.exchangeOf; as exchangeOf) {
          <section class="inset-card" aria-label="Devolución">
            <header class="inset-card-head">
              <strong>Devolución del ticket n.º {{ numberLabel(exchangeOf.number) }}</strong>
              <span class="inset-card-meta muted">Lo que el cliente devolvió en este cambio</span>
            </header>
            <ng-container [ngTemplateOutlet]="returnedLines" />
          </section>
        }
        @if (ticket.voucherIssued; as issued) {
          <section class="inset-card" aria-label="Vale emitido">
            <header class="inset-card-head">
              <strong>Vale {{ issued.code }}</strong>
              <span class="inset-card-meta muted">
                A favor del cliente por <span class="num">{{ money(issued.amountCents) }}</span>
              </span>
            </header>
            @if (issuedVoucher(); as voucher) {
              <div class="issued-voucher">
                <span class="badge dot" [class.success]="voucher.state === 'ok'">
                  {{ stateLabel(voucher) }}
                </span>
                <span class="muted">
                  Le quedan <span class="num">{{ money(voucher.balanceCents) }}</span>
                </span>
                @if (voidableVoucher(voucher)) {
                  <button type="button" class="link" (click)="openVoucherVoid(voucher)">
                    Anular vale
                  </button>
                }
              </div>
            }
          </section>
        }
        @if (ticket.voucherPaid; as paid) {
          <section class="inset-card" aria-label="Vale usado">
            <header class="inset-card-head">
              <strong>
                {{ paid.gift ? 'Cheque regalo' : 'Vale' }} {{ paid.code }}
                @if (paid.compensation) {
                  (generado sin cobrar)
                }
              </strong>
              <span class="inset-card-meta muted">
                le quedan <span class="num">{{ money(paid.balanceCents) }}</span>
              </span>
            </header>
            <dl class="inset-card-sums">
              <div>
                <dt>
                  {{ paid.gift ? 'Pagado con el cheque (ya contado)' : 'Pagado con el vale' }}
                </dt>
                <dd class="num">−{{ money(paid.amountCents) }}</dd>
              </div>
              <div>
                <dt>En caja</dt>
                <dd class="num">{{ money(receipt?.dueCents ?? 0) }}</dd>
              </div>
            </dl>
          </section>
        }
        <ul class="lines">
          @for (line of receipt?.lines ?? []; track $index) {
            <li>
              <span class="line-qty num">{{ line.quantity }} ×</span>
              <span class="line-name">
                {{ line.name }}
                @if (line.sku) {
                  <small class="muted">Ref. {{ line.sku }}</small>
                }
                <small class="muted num">
                  {{ money(line.unitPriceCents) }} / ud. · IVA {{ line.vatRate }} %:
                  {{ money(line.vatCents) }}
                </small>
              </span>
              <span class="line-total num">{{ money(line.totalCents) }}</span>
            </li>
          }
          @for (sold of receipt?.giftVouchers ?? []; track sold.code) {
            <li>
              <span class="line-qty num">1 ×</span>
              <span class="line-name">
                Cheque regalo
                <small class="muted"> {{ sold.code }} · el IVA se aplica al gastarlo </small>
              </span>
              <span class="line-total num">{{ money(sold.amountCents) }}</span>
            </li>
          }
        </ul>
      </div>
      <footer class="detail-foot">
        <div class="foot-total">
          <span class="muted num" [title]="vatBreakdown(receipt?.vat ?? [])">
            {{ units(ticket.units) }} · {{ vatSummary(receipt?.vat ?? []) }}
          </span>
          <span class="total">
            {{ ticket.series ? 'Diferencia' : 'Total' }}
            <strong class="num">{{ money(ticket.amountCents) }}</strong>
          </span>
        </div>
        <!-- How the till took it (or gave it back); the menu of the actions corrects it. -->
        @if ((receipt?.dueCents ?? 0) !== 0) {
          @let method = ticketPayment(ticket);
          <div class="row pay-row">
            <span class="row pay-method">
              <app-icon [name]="method === 'card' ? 'credit-card' : 'cash'" />
              @if ((receipt?.dueCents ?? 0) < 0) {
                Devuelto {{ method === 'card' ? 'a la tarjeta' : 'en efectivo' }}
              } @else {
                {{ paymentLabels[method] }}
              }
              @if (receipt?.payment?.givenCents; as given) {
                <span class="muted num">
                  · entregado {{ money(given) }}, cambio
                  {{ money(receipt?.payment?.changeCents ?? 0) }}
                </span>
              }
            </span>
            @if (ticket.cashClose) {
              <button
                type="button"
                class="badge closed"
                [title]="
                  'En el cierre de caja n.º ' +
                  ticket.cashClose +
                  ': su pago ya no cambia. Pulsa para ver los tickets de ese cierre'
                "
                (click)="setClose(ticket.cashClose)"
              >
                <app-icon name="lock" />
                Cierre n.º {{ ticket.cashClose }}
              </button>
            }
          </div>
        }
        <ng-container *ngTemplateOutlet="actions; context: { $implicit: ticket }" />
      </footer>
    </ng-template>

    <ng-template #voucherDetail let-voucher>
      <div class="detail-body">
        <p class="alert info voucher-note" role="note">
          @if (voucher.gift) {
            Cheque regalo cobrado con el
            <button
              type="button"
              class="link"
              (click)="showTicket(voucher.issuedBy.ticketId, voucher.issuedBy.number)"
            >
              ticket n.º {{ numberLabel(voucher.issuedBy.number) }}</button
            >. Es una venta de ese día, se gaste o no; su IVA va en el ticket que lo gasta. Si lo
            anulas aquí, el dinero cobrado no cambia; para deshacer la venta entera, anula el
            ticket.
          } @else {
            Vale generado sin cobrar nada: no es una venta y no cuenta en el cierre de caja. Lo que
            paga se suma aparte.
          }
        </p>
        <dl class="facts">
          <div>
            <dt>Importe</dt>
            <dd class="num">{{ money(voucher.amountCents) }}</dd>
          </div>
          <div>
            <dt>Le queda</dt>
            <dd class="num">{{ money(voucher.balanceCents) }}</dd>
          </div>
          <div>
            <dt>Estado</dt>
            <dd>{{ stateLabel(voucher) }}</dd>
          </div>
          <div>
            <dt>Caduca</dt>
            <dd>{{ voucher.expiresAt ? dateLabel(voucher.expiresAt) : 'Sin caducidad' }}</dd>
          </div>
          @if (voucher.voidedAt; as voidedAt) {
            <div class="wide">
              <dt>Anulado el</dt>
              <dd>{{ dateLabel(voidedAt) }}</dd>
            </div>
          }
          @if (voucher.compensation?.reason) {
            <div class="wide">
              <dt>Motivo</dt>
              <dd>{{ voucher.compensation?.reason }}</dd>
            </div>
          }
        </dl>
        @if (voucher.redemptions.length) {
          <h3 class="voucher-subtitle">Usado en</h3>
          <ul class="lines">
            @for (use of voucher.redemptions; track use.ticketId) {
              <li>
                <span class="line-name">
                  <button
                    type="button"
                    class="link"
                    (click)="showTicket(use.ticketId, use.number, use.series)"
                  >
                    {{ title(use) }}
                  </button>
                  <small class="muted">{{ dateLabel(use.createdAt) }}</small>
                </span>
                <span class="line-total num">−{{ money(use.amountCents) }}</span>
              </li>
            }
          </ul>
        } @else {
          <p class="muted">Todavía no se ha usado.</p>
        }
      </div>
      @if (voucher.state !== 'voided') {
        <footer class="detail-foot">
          <div class="ticket-actions">
            <button type="button" class="btn primary" (click)="printVoucher(voucher)">
              <app-icon name="printer" />
              {{ voucher.gift ? 'Imprimir cheque' : 'Imprimir vale' }}
            </button>
            @if (voidableVoucher(voucher)) {
              <button type="button" class="btn danger" (click)="openVoucherVoid(voucher)">
                {{ voucher.gift ? 'Anular cheque' : 'Anular vale' }}
              </button>
            }
          </div>
        </footer>
      }
    </ng-template>

    @defer (when asking(); prefetch on idle) {
      <app-ticket-customer-dialog
        [open]="customerOpen()"
        [customer]="selected()?.customer ?? null"
        [removable]="!!selected()?.customer"
        confirmLabel="Guardar e imprimir"
        [saving]="customerSaving()"
        [error]="customerError()"
        (confirmed)="saveCustomer($event)"
        (removed)="saveCustomer(null)"
        (closed)="customerOpen.set(false)"
      />
      @if (selected(); as ticket) {
        <app-ticket-void-dialog
          [open]="voidOpen()"
          [number]="ticket.number"
          [series]="ticket.series ?? null"
          [cashClose]="ticket.cashClose ?? null"
          [saving]="voidSaving()"
          [error]="voidError()"
          (confirmed)="voidTicket($event)"
          (closed)="voidOpen.set(false)"
        />
        <app-ticket-voucher-dialog
          [open]="voucherOpen()"
          [dueCents]="detail()?.dueCents ?? 0"
          [method]="ticketPayment(ticket)"
          [saving]="voucherSaving()"
          [error]="voucherError()"
          (applied)="applyVoucher($event)"
          (closed)="voucherOpen.set(false)"
        />
      }
      @if (voucherToVoid(); as voucher) {
        <app-voucher-void-dialog
          [open]="voucherVoidOpen()"
          [code]="voucher.code"
          [balanceCents]="voucher.balanceCents"
          [saving]="voucherVoidSaving()"
          [error]="voucherVoidError()"
          (confirmed)="voidVoucher($event)"
          (closed)="voucherVoidOpen.set(false)"
        />
      }
    }
    @defer (on idle) {
      <app-confirm-dialog />
    }
  `,
})
export class TicketsPage {
  protected readonly stockSearch = inject(StockSearchService);
  private readonly notices = inject(NoticeService);
  protected readonly printer = inject(TicketPrinter);
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly business = inject(BusinessStore);

  /** Query parameter: the ticket to open. */
  readonly ticket = input<string>();
  /** Query parameter: what to search for (the dashboard links here with a product's name). */
  readonly buscar = input<string>();
  /** Query parameter: the number of a cash close whose tickets to show (Caja links here). */
  readonly cierre = input<string>();
  private readonly router = inject(Router);

  protected readonly money = formatCents;
  protected readonly paymentLabels = PAYMENT_LABELS;
  protected readonly ticketPayment = ticketPayment;
  protected readonly units = unitsLabel;
  protected readonly vatSummary = vatSummary;
  protected readonly vatBreakdown = vatBreakdown;
  protected readonly exchangeable = canExchange;
  protected readonly voidBlock = voidBlock;
  protected readonly rectifyBlock = rectifyBlock;
  /** Selling, exchanging and rectifying are done in Ventas. */
  protected readonly canSell = computed(() => this.auth.can('management.sales'));
  protected readonly voucherApplicable = canApplyVoucher;
  protected readonly kindChoices = KIND_CHOICES;
  protected readonly stateChoices = STATE_CHOICES;
  protected readonly voucherChoices = VOUCHER_CHOICES;
  protected readonly dateLabel = formatDateTime;
  protected readonly stateLabel = (voucher: VoucherRow) => VOUCHER_STATE_LABELS[voucher.state];
  protected readonly kind = signal<KindFilter>('all');
  protected readonly state = signal<StateFilter>('all');
  /** Only the tickets of this cash close. */
  protected readonly closeNumber = signal<number | null>(null);
  protected readonly voucherFilter = signal<VoucherFilter>('all');
  protected readonly voidSummary = voidSummary;
  protected readonly canReopenVoided = canReopenVoided;
  protected readonly stateBadge = ticketStateBadge;
  protected readonly rectification = rectificationBadge;
  protected readonly numberLabel = ticketNumberLabel;
  protected readonly exactNumber = exactNumberText;
  /** «000051» or «R-000003». */
  protected readonly docLabel = documentNumberLabel;
  /** «Ticket n.º 000051» or «Rectificativa R-000003». */
  protected readonly title = ticketTitle;
  protected readonly paymentText = paymentText;
  protected readonly entryNumber = (entry: ListEntry) =>
    entry.kind === 'voucher' ? entry.voucher.code : documentNumberLabel(entry.ticket);
  protected readonly entryWhen = (entry: ListEntry) =>
    entry.kind === 'voucher' ? entry.voucher.when : entry.ticket.when;

  protected readonly table = createTable<ListEntry>({
    id: 'tickets',
    sort: { id: 'when', direction: 'desc' },
    resizable: true,
    columns: [
      {
        id: 'number',
        label: 'N.º',
        width: 142,
        minWidth: 110,
        hideable: false,
        descFirst: true,
        // With its year always: the numbers start over every January.
        sort: (entry) =>
          entry.kind === 'voucher' ? entry.voucher.code : exactDocumentText(entry.ticket),
      },
      {
        id: 'when',
        label: 'Fecha',
        width: 262,
        minWidth: 144,
        descFirst: true,
        sort: (entry) => Date.parse(entry.createdAt),
      },
      {
        id: 'state',
        label: 'Estado',
        width: 135,
        minWidth: 110,
        sort: (entry) =>
          entry.kind === 'voucher'
            ? VOUCHER_STATE_LABELS[entry.voucher.state]
            : ticketStateBadge(entry.ticket).label,
      },
      {
        id: 'units',
        label: 'Artículos',
        numeric: true,
        width: 105,
        minWidth: 88,
        sort: (entry) => (entry.kind === 'ticket' ? entry.ticket.units : null),
      },
      {
        id: 'payment',
        label: 'Cobro',
        width: 110,
        minWidth: 80,
        hidden: true,
        sort: (entry) => (entry.kind === 'ticket' ? paymentText(entry.ticket) : null),
      },
      {
        id: 'customer',
        label: 'Cliente',
        width: 160,
        minWidth: 90,
        hidden: true,
        sort: (entry) => (entry.kind === 'ticket' ? entry.ticket.customer?.name : null),
      },
      {
        id: 'total',
        label: 'Total',
        numeric: true,
        width: 112,
        minWidth: 92,
        sort: (entry) =>
          entry.kind === 'voucher' ? entry.voucher.amountCents : entry.ticket.amountCents,
      },
    ],
  });
  /** «6 dic 2026»: the day of a date, without the time. */
  protected readonly dayLabel = formatDate;
  protected readonly limit = TICKETS_LIMIT;
  protected readonly invoiceChoices = INVOICE_CHOICES;
  protected readonly invoice = signal<InvoiceFilter>('all');
  protected readonly exporting = signal(false);
  protected readonly customerOpen = signal(false);
  protected readonly customerSaving = signal(false);
  protected readonly giftSaving = signal(false);
  protected readonly paymentSaving = signal(false);
  protected readonly customerError = signal('');
  protected readonly voidOpen = signal(false);
  protected readonly voidSaving = signal(false);
  protected readonly voidError = signal('');
  protected readonly reopenSaving = signal(false);
  protected readonly voucherOpen = signal(false);
  protected readonly voucherSaving = signal(false);
  protected readonly voucherError = signal('');
  /** The voucher the void dialog is about, the dialog itself and how voiding it goes. */
  protected readonly voucherToVoid = signal<Voucher | null>(null);
  protected readonly voucherVoidOpen = signal(false);
  protected readonly voucherVoidSaving = signal(false);
  protected readonly voucherVoidError = signal('');
  /** Some dialog is open: the first time, they are made. */
  protected readonly asking = computed(
    () => this.customerOpen() || this.voidOpen() || this.voucherOpen() || this.voucherVoidOpen(),
  );
  /** The voucher the chosen exchange left, as it is now: the ticket only knows how it was issued. */
  private readonly issued = signal<Voucher | null>(null);
  private readonly confirmation = inject(ConfirmationService);

  private readonly tickets = signal<Ticket[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly query = signal('');
  private readonly today = todayIn(DEFAULT_TIME_ZONE);
  protected readonly range = signal<DateRange>(ALL_DATES);
  /** How many filters of the menu are on (the search box is not one of them). */
  protected readonly filterCount = computed(
    () =>
      Number(isRangeActive(this.range())) +
      Number(this.invoice() !== 'all') +
      Number(this.kind() !== 'all') +
      Number(this.state() !== 'all') +
      Number(this.closeNumber() !== null) +
      Number(this.kind() === 'vouchers' && this.voucherFilter() !== 'all'),
  );
  private request: Subscription | undefined;
  private voucherRequest: Subscription | undefined;
  private readonly vouchers = signal<Voucher[]>([]);
  /**
   * The vouchers are loaded unless a filter only tickets have (their state for the till, a close,
   * an invoice) is on, and listed unless only tickets are asked for: "what is shown" only filters
   * in memory, so switching it never asks the server again.
   */
  private readonly loadVouchers = computed(
    () => this.state() === 'all' && this.closeNumber() === null && this.invoice() === 'all',
  );
  protected readonly showVouchers = computed(
    () => this.kind() !== 'tickets' && this.loadVouchers(),
  );
  /** Ticket picked by hand; until then the one in the address, or the first listed, is shown. */
  private readonly pickedId = signal<string | null>(null);

  /**
   * A ticket found by its exact number on the server: the list holds only the newest ones, so an
   * old number typed in the search is asked for apart and shown with them.
   */
  private readonly lookedUp = signal<Ticket[]>([]);
  /**
   * The number typed in the search, of each year when it names none, that is not among the loaded
   * tickets: a plain ticket's, or a rectifying invoice's («R-3»).
   */
  private readonly missingNumber = computed<{ number: number[]; series?: 'R' } | null>(() => {
    const query = this.query();
    const rectifications = rectificationNumbersNamed(query);
    const named = rectifications.length ? rectifications : ticketNumbersNamed(query);
    const series = rectifications.length ? ('R' as const) : undefined;
    const loaded = this.tickets();
    const number = named.filter(
      (one) => !loaded.some((t) => t.number === one && t.series === series),
    );
    return number.length ? { number, ...(series && { series }) } : null;
  });
  private readonly ownRows = computed(() => toTicketRows(this.tickets()));
  protected readonly rows = computed(() => {
    const own = this.ownRows();
    const extra = this.lookedUp().filter((t) => !own.some((row) => row.id === t.id));
    return extra.length
      ? [...own, ...toTicketRows(extra)].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : own;
  });
  protected readonly visible = computed(() =>
    this.kind() === 'vouchers' ? [] : filterTickets(this.rows(), this.query()),
  );
  private readonly voucherRows = computed(() => toVoucherRows(this.vouchers(), Date.now()));
  protected readonly visibleVouchers = computed<VoucherRow[]>(() => {
    if (!this.showVouchers()) return [];
    const wanted = this.voucherFilter();
    const rows = this.voucherRows().filter(
      (row) => this.kind() !== 'vouchers' || wanted === 'all' || row.state === wanted,
    );
    return filterVouchers(rows, this.query());
  });
  /** What the table lists: the tickets and the vouchers that pass the filters, newest first. */
  protected readonly entries = computed(() => listEntries(this.visible(), this.visibleVouchers()));
  /** Everything loaded, before the search: to tell "nothing yet" from "nothing matches". */
  protected readonly listed = computed(() => {
    const vouchers = this.showVouchers() ? this.voucherRows() : [];
    return this.kind() === 'vouchers' ? vouchers : [...this.rows(), ...vouchers];
  });
  protected readonly capped = computed(() => this.tickets().length >= TICKETS_LIMIT);

  protected readonly selectedEntry = computed<ListEntry | undefined>(() => {
    const entries = this.entries();
    const wanted = this.pickedId() ?? this.ticket();
    return entries.find((entry) => entry.id === wanted) ?? this.table.first(entries);
  });
  protected readonly selected = computed<TicketRow | undefined>(() => {
    const entry = this.selectedEntry();
    return entry?.kind === 'ticket' ? entry.ticket : undefined;
  });
  protected readonly selectedVoucher = computed<VoucherRow | undefined>(() => {
    const entry = this.selectedEntry();
    return entry?.kind === 'voucher' ? entry.voucher : undefined;
  });

  private readonly issuedCode = computed(() => this.selected()?.voucherIssued?.code);
  protected readonly issuedVoucher = computed(() => {
    const voucher = this.issued();
    return voucher && voucher.code === this.issuedCode()
      ? toVoucherRows([voucher], Date.now())[0]
      : undefined;
  });

  /** The chosen ticket as a receipt: each line with its VAT, and the base and VAT of each rate. */
  protected readonly detail = computed(() => {
    const ticket = this.selected();
    return ticket ? buildReceipt(ticket, EMPTY_SHOP) : null;
  });

  protected readonly shownLabel = computed(() => {
    if (this.loading() && !this.entries().length) return '';
    const visible = this.visible();
    const vouchers = this.visibleVouchers().length;
    const voucherText = vouchers === 1 ? '1 vale' : `${vouchers} vales`;
    if (this.kind() === 'vouchers') return voucherText;
    const noun = visible.length === 1 ? 'ticket' : 'tickets';
    const sold = giftVouchersTotal(visible);
    const tickets =
      `${visible.length} ${noun} · ${formatCents(ticketsTotal(visible))}` +
      (sold ? ` (${formatCents(sold)} en cheques regalo)` : '');
    return vouchers ? `${tickets} · ${voucherText}` : tickets;
  });

  /** The last day the chosen ticket can be exchanged, with the period set in «Formato de ticket». */
  protected readonly deadline = computed(() => {
    const ticket = this.selected();
    return ticket ? exchangeDeadline(ticket, this.business.business().giftDays, Date.now()) : null;
  });

  /** A save is on its way: printing now would print the ticket as it was. */
  protected readonly busy = computed(
    () =>
      this.giftSaving() ||
      this.customerSaving() ||
      this.paymentSaving() ||
      this.voidSaving() ||
      this.voucherSaving() ||
      this.reopenSaving(),
  );

  /** Follows the window, so the sheet is dropped when it grows past a phone. */
  protected readonly phone = injectIsPhone();
  /** Phone only: the chosen ticket rises from the bottom edge as a sheet. */
  protected readonly sheetOpen = injectDetailSheet(this.phone, this.pickedId, this.entries);
  private deepLinkOpened = false;

  constructor() {
    // The exchange period comes with the business data.
    this.business.load();
    // An exact number not among the loaded tickets is looked up on the server.
    effect((onCleanup) => {
      const missing = this.missingNumber();
      untracked(() => {
        if (missing === null) {
          if (this.lookedUp().length) this.lookedUp.set([]);
          return;
        }
        const { number, series } = missing;
        const found = this.lookedUp().filter((t) => t.series === series);
        if (number.every((one) => found.some((t) => t.number === one))) return;
        let request: Subscription | undefined;
        const timer = setTimeout(() => {
          request = this.api.tickets({ number, ...(series && { series }), limit: 100 }).subscribe({
            next: (found) => this.lookedUp.set(found),
            error: () => this.lookedUp.set([]),
          });
        }, LOOKUP_DELAY_MS);
        onCleanup(() => {
          clearTimeout(timer);
          request?.unsubscribe();
        });
      });
    });
    // Without it (offline) the ticket still says what it issued.
    effect((onCleanup) => {
      const code = this.issuedCode();
      if (!code) return;
      const request = this.api.voucher(code).subscribe({
        next: (voucher) => this.issued.set(voucher),
        error: () => this.issued.set(null),
      });
      onCleanup(() => request.unsubscribe());
    });
    effect(() => {
      const search = this.buscar();
      if (search) untracked(() => this.query.set(search));
    });
    // Caja links here with a close: its tickets.
    effect(() => {
      const close = Number(this.cierre());
      if (!Number.isInteger(close) || close <= 0) return;
      untracked(() => this.setClose(close));
    });
    // The filters the server applies: any change of them asks again. After the close of the address,
    // so arriving with one asks once.
    effect(() => {
      this.range();
      this.invoice();
      this.state();
      this.closeNumber();
      untracked(() => this.load());
    });
    // A ticket named in the address (coming from a sale) opens its sheet once.
    effect(() => {
      if (!this.ticket() || !this.entries().length) return;
      untracked(() => {
        if (this.deepLinkOpened || !this.phone()) return;
        this.deepLinkOpened = true;
        this.sheetOpen.set(true);
      });
    });
  }

  /** The server filters by date, so the newest-200 cap applies inside the chosen days. */
  private load(): void {
    const { from, to } = this.range();
    this.request?.unsubscribe();
    this.loading.set(true);
    const close = this.closeNumber();
    const state = this.state();
    this.loadVoucherList();
    this.request = this.api
      .tickets({
        limit: TICKETS_LIMIT,
        ...(from && { from }),
        ...(to && { to }),
        ...invoiceParam(this.invoice()),
        ...(close !== null && { close }),
        ...(state !== 'all' && { state }),
      })
      .subscribe({
        next: (tickets) => {
          this.tickets.set(tickets);
          this.error.set('');
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(apiErrorMessage(error));
          this.loading.set(false);
        },
      });
  }

  /** The vouchers of the chosen days, while the filters let them show. */
  private loadVoucherList(): void {
    const { from, to } = this.range();
    this.voucherRequest?.unsubscribe();
    if (!this.loadVouchers()) {
      this.vouchers.set([]);
      return;
    }
    this.voucherRequest = this.api
      .vouchers({ kind: 'listed', ...(from && { from }), ...(to && { to }) })
      .subscribe({
        next: (vouchers) => this.vouchers.set(vouchers),
        error: (error: unknown) => this.error.set(apiErrorMessage(error)),
      });
  }

  /** Escape closes the sheet of a phone, unless the key was for the dialog over it. */
  protected onEscape(): void {
    if (!this.asking() && this.sheetOpen()) this.sheetOpen.set(false);
  }

  /** What is shown only filters in memory: nothing to ask the server. */
  protected setKind(value: KindFilter): void {
    if (value === this.kind()) return;
    this.kind.set(value);
    this.pickedId.set(null);
  }

  /** Only the tickets of one cash close; an empty or wrong number shows them all again. */
  protected setClose(value: string | number): void {
    const number = Number(String(value).trim().replace(/^#/, ''));
    const close = Number.isInteger(number) && number > 0 ? number : null;
    if (close === this.closeNumber()) return;
    this.closeNumber.set(close);
    if (close !== null && this.kind() === 'vouchers') this.kind.set('all');
  }

  protected clearFilters(): void {
    this.query.set('');
    this.kind.set('all');
    this.voucherFilter.set('all');
    this.invoice.set('all');
    this.state.set('all');
    this.closeNumber.set(null);
    this.range.set(ALL_DATES);
  }

  /**
   * Downloads what the filters and the search leave, as one row per ticket or one per line sold.
   * It asks the server again, for every ticket of the range and not just the newest on screen.
   */
  protected export(kind: 'tickets' | 'lineas'): void {
    if (this.exporting()) return;
    const range = this.range();
    this.exporting.set(true);
    this.api
      .tickets({
        limit: EXPORT_LIMIT,
        ...(range.from && { from: range.from }),
        ...(range.to && { to: range.to }),
        ...invoiceParam(this.invoice()),
      })
      .subscribe({
        next: (tickets) => {
          this.exporting.set(false);
          // Oldest first: the order of the numbers, the way a ledger reads.
          // A voided ticket counts for nothing, as in the cash close.
          const chosen = countedTickets(filterTickets(tickets, this.query())).reverse();
          const csv = kind === 'tickets' ? ticketsToCsv(chosen) : ticketLinesToCsv(chosen);
          // The mark at the start makes spreadsheets read the accents right.
          downloadText(ticketsFileName(kind, range, this.today), `\uFEFF${csv}`, 'text/csv');
          this.error.set('');
        },
        error: (error: unknown) => {
          this.exporting.set(false);
          this.error.set(apiErrorMessage(error));
        },
      });
  }

  /** Makes the chosen ticket out to a customer, or takes the customer off with `null`. */
  protected saveCustomer(customer: TicketCustomer | null): void {
    const ticket = this.selected();
    if (!ticket || this.customerSaving()) return;
    this.customerSaving.set(true);
    this.customerError.set('');
    this.api.updateTicket(ticket.id, { customer }).subscribe({
      next: (saved) => {
        this.customerSaving.set(false);
        this.customerOpen.set(false);
        this.pickedId.set(saved.id);
        this.replace(saved);
        this.notices.done(
          `Cliente ${saved.customer ? 'guardado en el' : 'quitado del'} ticket n.º ${documentNumberLabel(saved)}.`,
        );
        // The customer asked for the invoice: it comes out with their data at once.
        if (saved.customer) this.printer.print(saved, { reprint: true, only: 'customer' });
      },
      error: (error: unknown) => {
        this.customerSaving.set(false);
        this.customerError.set(apiErrorMessage(error));
      },
    });
  }

  /** Another copy of the ticket with prices: what "can you print me the ticket?" asks for. */
  protected printTicket(ticket: Ticket): void {
    this.printer.print(ticket, { reprint: true, only: 'customer' });
  }

  /** The gift receipt: made the first time, printed again with the same code after that. */
  protected giftReceipt(ticket: Ticket): void {
    if (ticket.giftCode) this.printer.print(ticket, { reprint: true, only: 'gift' });
    else this.makeGift(ticket);
  }

  /**
   * The customer decides afterwards that it is a gift: the ticket gets its code and its copy
   * without prices is printed. The code stays the same if it already had one.
   */
  protected makeGift(ticket: Ticket): void {
    if (this.giftSaving()) return;
    this.giftSaving.set(true);
    this.error.set('');
    this.api.updateTicket(ticket.id, { gift: true }).subscribe({
      next: (saved) => {
        this.giftSaving.set(false);
        this.replace(saved);
        this.notices.done(`Ticket regalo del n.º ${documentNumberLabel(saved)} creado.`);
        this.printer.print(saved, { reprint: true, only: 'gift' });
      },
      error: (error: unknown) => {
        this.giftSaving.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  /**
   * The cashier took it the other way (cash for card or card for cash): corrected while no cash
   * close has taken the ticket in. The server refuses it afterwards.
   */
  protected switchPayment(ticket: Ticket): void {
    if (this.paymentSaving() || ticket.cashClose) return;
    this.paymentSaving.set(true);
    this.error.set('');
    const payment = ticketPayment(ticket) === 'card' ? 'cash' : 'card';
    this.api.updateTicket(ticket.id, { payment }).subscribe({
      next: (saved) => {
        this.paymentSaving.set(false);
        this.replace(saved);
        this.notices.done(
          `Cobro del ticket n.º ${documentNumberLabel(saved)} cambiado a ${payment === 'card' ? 'tarjeta' : 'efectivo'}.`,
        );
      },
      error: (error: unknown) => {
        this.paymentSaving.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  protected openVoucher(): void {
    this.voucherError.set('');
    this.voucherOpen.set(true);
  }

  /**
   * A voucher the customer had pays part of what the chosen ticket charged: the ticket keeps its
   * number and lines, and the cashier gives back what the voucher paid. Caja's expected cash
   * follows from the ticket.
   */
  protected applyVoucher(voucher: VoucherToApply): void {
    const ticket = this.selected();
    if (!ticket || this.voucherSaving()) return;
    this.voucherSaving.set(true);
    this.voucherError.set('');
    this.api
      .updateTicket(ticket.id, {
        voucher: { code: voucher.code, ...(voucher.acceptExpired && { acceptExpired: true }) },
      })
      .subscribe({
        next: (saved) => {
          this.voucherSaving.set(false);
          this.voucherOpen.set(false);
          this.pickedId.set(saved.id);
          this.replace(saved);
          this.notices.done(
            `Vale ${voucher.code} aplicado al ticket n.º ${documentNumberLabel(saved)}.`,
          );
        },
        error: (error: unknown) => {
          this.voucherSaving.set(false);
          this.voucherError.set(apiErrorMessage(error));
        },
      });
  }

  /** There is something left on it to void, in date or not. */
  protected voidableVoucher(voucher: VoucherRow): boolean {
    return voucherHasCredit(voucher.state);
  }

  protected openVoucherVoid(voucher: Voucher): void {
    this.voucherToVoid.set(voucher);
    this.voucherVoidError.set('');
    this.voucherVoidOpen.set(true);
  }

  private putVoucher(voucher: Voucher): void {
    this.vouchers.update((list) => list.map((v) => (v.id === voucher.id ? voucher : v)));
    if (this.issued()?.id === voucher.id) this.issued.set(voucher);
  }

  protected voidVoucher(code: string): void {
    const voucher = this.voucherToVoid();
    if (!voucher || this.voucherVoidSaving()) return;
    this.voucherVoidSaving.set(true);
    this.voucherVoidError.set('');
    this.api.voidVoucher(voucher.id, code).subscribe({
      next: (saved) => {
        this.voucherVoidSaving.set(false);
        this.voucherVoidOpen.set(false);
        this.putVoucher(saved);
        this.notices.done(`Vale ${saved.code} anulado.`);
      },
      error: (error: unknown) => {
        this.voucherVoidSaving.set(false);
        this.voucherVoidError.set(apiErrorMessage(error));
        // It may have been spent or voided somewhere else: it shows as it is now.
        this.api.voucher(voucher.code).subscribe({
          next: (now) => this.putVoucher(now),
          error: () => undefined,
        });
      },
    });
  }

  protected openVoid(): void {
    this.voidError.set('');
    this.voidOpen.set(true);
  }

  protected voucherTitle(voucher: Voucher): string {
    return `${voucher.gift ? 'Cheque regalo' : 'Vale'} ${voucher.code}`;
  }

  /**
   * Voids the chosen ticket once its number was typed again and a reason picked: it stays in the
   * list, marked, and no longer counts in the totals (a close that took it in keeps its figures).
   */
  protected voidTicket(body: VoidTicket): void {
    const ticket = this.selected();
    if (!ticket || ticket.number !== body.number || this.voidSaving()) return;
    this.voidSaving.set(true);
    this.voidError.set('');
    this.api.voidTicket(ticket.id, body).subscribe({
      next: (saved) => {
        this.voidSaving.set(false);
        this.voidOpen.set(false);
        this.pickedId.set(saved.id);
        this.replaceWithVouchers(saved);
        this.notices.done(`Ticket n.º ${documentNumberLabel(saved)} anulado.`);
      },
      error: (error: unknown) => {
        this.voidSaving.set(false);
        this.voidError.set(apiErrorMessage(error));
      },
    });
  }

  /** Asks before undoing a void: the units leave the stock again and the ticket counts again. */
  protected confirmReopen(ticket: Ticket): void {
    this.confirmation.confirm(
      question({
        header: 'Reabrir ticket',
        message: `¿Reabrir el ticket n.º ${documentNumberLabel(ticket)}? Volverá a contar en el próximo cierre de caja y sus unidades saldrán otra vez del stock.`,
        acceptLabel: 'Reabrir',
        accept: () => this.reopen(ticket),
      }),
    );
  }

  protected reopen(ticket: Ticket): void {
    if (this.reopenSaving() || !ticket.voidedAt) return;
    this.reopenSaving.set(true);
    this.error.set('');
    this.api.reopenTicket(ticket.id).subscribe({
      next: (saved) => {
        this.reopenSaving.set(false);
        this.pickedId.set(saved.id);
        this.replaceWithVouchers(saved);
        this.notices.done(`Ticket n.º ${documentNumberLabel(saved)} reabierto.`);
      },
      error: (error: unknown) => {
        this.reopenSaving.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  /**
   * A ticket voided or reopened takes the place of its old copy; the gift vouchers it sold follow it,
   * so their list is read again.
   */
  private replaceWithVouchers(saved: Ticket): void {
    this.replace(saved);
    if (saved.giftVouchers?.length) this.loadVoucherList();
  }

  /** A ticket saved on the server takes the place of its old copy, loaded or looked up. */
  private replace(saved: Ticket): void {
    const swap = (tickets: Ticket[]) => tickets.map((t) => (t.id === saved.id ? saved : t));
    this.tickets.update(swap);
    this.lookedUp.update(swap);
  }

  protected select(entry: ListEntry): void {
    this.pickedId.set(entry.id);
    if (this.phone()) this.sheetOpen.set(true);
  }

  /**
   * Opens another ticket (the one a rectification corrects, its rectifications, one a voucher paid
   * for): it is searched by its number, which also looks it up when it is not among the loaded
   * ones.
   */
  protected showTicket(id: string, number: number, series?: Ticket['series']): void {
    if (this.kind() === 'vouchers') this.setKind('all');
    // With its year always: the same number of another year is another ticket.
    this.query.set(exactDocumentText({ number, series }));
    this.pickedId.set(id);
  }

  /**
   * «Rectificar»: Ventas opens with the ticket to correct; what is taken off and added there makes
   * a rectifying invoice of series R, and the ticket stays as it was.
   */
  protected rectify(ticket: Ticket): void {
    if (rectifyBlock(ticket) || this.busy()) return;
    void this.router.navigate(['/gestion/ventas'], {
      queryParams: { rectificar: exactNumberText(ticket.number) },
    });
  }

  protected printVoucher(voucher: Voucher): void {
    this.printer.printVoucher(voucher);
  }
}
