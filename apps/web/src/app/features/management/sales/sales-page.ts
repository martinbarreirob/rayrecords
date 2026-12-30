import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  MAX_GIFT_VOUCHERS,
  MAX_GIFT_VOUCHER_CENTS,
  documentNumberLabel,
  rectifyBlock,
  ticketDueCents,
  ticketNumberLabel,
  ticketNumbersNamed,
  unitsLeft,
  unitsOnSale,
  type Product,
  type ProductSales,
  type StockCategory,
  type Ticket,
  type CreateCompensationVoucher,
  type TicketCustomer,
  type AppointmentCharge,
} from '@rayrecords/shared';
import { TicketCustomerDialog } from '../tickets/ticket-customer-dialog';
import { BusinessStore } from '../../../core/business/business.store';
import { AmountDialog } from './amount-dialog';
import { GiftDialog } from './gift-dialog';
import { PaymentDialog, type PaymentChoice } from './payment-dialog';
import { CompensationVoucherDialog } from './compensation-voucher-dialog';
import { RedeemDialog } from './redeem-dialog';
import {
  exchangeBalance,
  isPastPeriod,
  returnPicks,
  returnedCents,
  ticketAgeDays,
  type AppliedVoucher,
  type ExchangeDraft,
  type ReturnChoice,
} from './exchange-logic';
import { forkJoin } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { IfCan } from '../../../core/auth/if-can';
import { apiErrorMessage } from '../../../core/api/errors';
import {
  centsToField,
  eurosToCents,
  formatCents,
  formatDate,
  formatSignedCents,
} from '../../../core/format';
import { NumericInput } from '../../../core/ui/numeric-input';
import { PageHeader } from '../../../core/ui/page-header';
import { trackPointerDrag } from '../../../core/ui/pointer-drag';
import { ScrollFade } from '../../../core/ui/scroll-fade';
import { FitViewport } from '../../../core/ui/fit-viewport';
import { CategoryBadge } from '../../categories/category-badge';
import { AllCategoryStore } from '../../categories/all-category';
import { UNCATEGORIZED_LOOK } from '../../categories/uncategorized';
import type { CategoryFilter } from '../stock/stock-logic';
import { AddButton } from '../../../core/ui/add-button';
import { StockSearchService } from '../../../core/stock-search/stock-search.service';
import { CartStore, type ParkedSale } from './cart.store';
import {
  FEW_TILES,
  backOnSale,
  bentoTiles,
  cartRows,
  cartTotal,
  pricedRows,
  stockWithReturns,
  categoryTabs,
  stepCategory,
  unitsByProduct,
  type CartRow,
} from './sales-logic';
import { Icon } from '../../../core/ui/icon';
import { Toast } from '../../../core/ui/toast';
import { closeOffPhone, injectIsPhone, prefersReducedMotion } from '../../../core/ui/viewport';
import { TicketPrinter } from '../../../core/print/ticket-printer';

/** Pixels the finger must travel before a press on the cart bar counts as a drag. */
const DRAG_SLOP = 6;
/** Pixels of drag that are enough to open or close the sheet. */
const DRAG_COMMIT = 60;

/** Cards drawn at once: a long catalogue is drawn as it is scrolled, so every category opens fast. */
const TILES_STEP = 60;
/** How far below the edge the next cards are drawn, so nobody sees them arrive. */
const TILES_AHEAD = '800px';

/** The amounts a gift voucher is usually sold for. */
const GIFT_VOUCHER_PRESETS = [10_00, 20_00, 30_00, 50_00, 100_00];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Point of sale in two columns. Left, three quarters: the products as a bento grid (the best
 * sellers on larger cards) under a category bar with arrows. Right: the cart, filled by dragging a
 * card onto it or with its "Añadir" button, and the button that turns it into a ticket. On a phone
 * the cards are all one size and the cart is a bottom sheet: a bar with the count and the total
 * that opens, by tap or drag, to the lines and the print button.
 */
@Component({
  selector: 'app-sales-page',
  imports: [
    IfCan,
    Toast,
    Icon,
    NumericInput,
    RouterLink,
    AddButton,
    PageHeader,
    ScrollFade,
    CategoryBadge,
    TicketCustomerDialog,
    RedeemDialog,
    GiftDialog,
    PaymentDialog,
    CompensationVoucherDialog,
    AmountDialog,
  ],
  hostDirectives: [FitViewport],
  host: { class: 'page', '(window:resize)': 'measureStrip()' },
  // The cart goes first: the phone rules for it are in the page file and must come later.
  styleUrls: ['./sales-cart.scss', './sales-page.scss'],
  template: `
    <app-page-header
      title="Ventas"
      eyebrow="Gestión"
      [hideEyebrowOnMobile]="true"
      [stretchActions]="true"
    >
      <button
        type="button"
        class="btn icon-phone"
        aria-label="Generar vale"
        title="Un vale para el cliente sin cobrar nada"
        (click)="openCompensation()"
      >
        <app-icon name="ticket" />
        <span class="label">Generar vale</span>
      </button>
      <button
        type="button"
        class="btn icon-phone"
        aria-label="Cheque regalo"
        [title]="giftVoucherBlock() || 'Vende un vale pagado por adelantado, para regalar'"
        [disabled]="!!giftVoucherBlock() || saving()"
        (click)="giftVoucherOpen.set(true)"
      >
        <app-icon name="gift" />
        <span class="label">Cheque regalo</span>
      </button>
      <app-add-button
        label="Buscar producto"
        icon="search"
        [fillOnMobile]="true"
        (pressed)="newSale()"
      />
    </app-page-header>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }
    <div class="layout">
      <section class="catalog" aria-label="Productos">
        <app-toast class="toast-region" [notice]="printed()" (closed)="closePrinted($event)">
          @if (printed(); as last) {
            @if (last.kind === 'ticket') {
              <span>
                @if (last.rectifies) {
                  Rectificativa {{ last.label }} de n.º {{ numberLabel(last.rectifies) }} ·
                  {{ signed(last.totalCents) }}
                } @else {
                  Ticket n.º {{ last.label }} impreso · {{ money(last.totalCents) }}
                }
                @if (last.voucherCode) {
                  · vale {{ last.voucherCode }}
                }
                @if (last.giftVoucherCodes; as codes) {
                  · {{ codes.includes(',') ? 'cheques regalo' : 'cheque regalo' }} {{ codes }}
                }
              </span>
              <a
                *appIfCan="'/gestion/tickets'"
                class="see-ticket"
                routerLink="/gestion/tickets"
                [queryParams]="{ ticket: last.id }"
              >
                Ver ticket
              </a>
            } @else {
              <span>Vale {{ last.code }} de {{ money(last.amountCents) }} creado</span>
            }
          }
        </app-toast>
        <nav class="categories" aria-label="Categorías">
          <div
            #strip
            class="cat-strip"
            appScrollFade="x"
            role="group"
            aria-label="Elegir categoría"
          >
            @for (tab of tabs(); track tab.id) {
              <button
                type="button"
                class="chip cat"
                [attr.data-cat]="tab.id"
                [attr.aria-pressed]="category() === tab.id"
                (click)="pick(tab.id)"
              >
                <app-category-badge size="md" [look]="tab.look ?? tab.category ?? uncategorized" />
                {{ tab.label }}
              </button>
            }
          </div>
          @if (stripOverflows()) {
            <button
              type="button"
              class="btn icon cat-arrow prev"
              aria-label="Categoría anterior"
              (click)="step(-1)"
            >
              <app-icon name="chevron-left" />
            </button>
            <button
              type="button"
              class="btn icon cat-arrow next"
              aria-label="Categoría siguiente"
              (click)="step(1)"
            >
              <app-icon name="chevron-right" />
            </button>
          }
        </nav>

        <div class="tiles" appScrollFade [attr.aria-busy]="loading()">
          @if (loading() && !products().length) {
            <p class="sr-only" role="status">Cargando productos…</p>
            <ul class="bento ghosts" aria-hidden="true">
              @for (size of ghostTiles; track $index) {
                <li class="skeleton ghost-tile" [class]="size"></li>
              }
            </ul>
          } @else if (cards().length) {
            <!-- A new list per category, so each switch plays the enter animation. -->
            @for (key of [category()]; track key) {
              <ul class="bento swap" [class.few]="few()" [attr.data-from]="from()">
                @for (card of cards(); track card.product.id) {
                  @let count = inCart().get(card.product.id) ?? 0;
                  @let free = card.units > count;
                  <li
                    class="tile"
                    [class.wide]="card.wide"
                    [class.out]="!card.units"
                    [class.dragging]="draggingId() === card.product.id"
                    [attr.draggable]="free ? 'true' : null"
                    (dragstart)="onDragStart($event, card.product)"
                    (dragend)="onDragEnd()"
                  >
                    <span class="tile-name">{{ card.product.name }}</span>
                    <span class="tile-info">
                      <span class="tile-stock">{{ card.stock }}</span>
                      @if (card.wide) {
                        <span class="badge bare">Más vendido</span>
                      }
                    </span>
                    <span class="tile-foot">
                      <span class="tile-price num">{{ card.price }}</span>
                      <span class="tile-add">
                        <button
                          type="button"
                          class="btn sm add"
                          title="Añadir al carrito"
                          [class.icon]="!card.roomy"
                          [attr.aria-label]="'Añadir ' + card.product.name + ' al carrito'"
                          [disabled]="!free"
                          (click)="add(card.product)"
                        >
                          <app-icon name="plus" />
                          @if (card.roomy) {
                            Añadir
                          }
                        </button>
                        @if (count) {
                          <span
                            class="badge success bare in-cart"
                            [title]="count + ' en el carrito'"
                          >
                            × {{ count }}
                          </span>
                        }
                      </span>
                    </span>
                  </li>
                }
                @if (tiles().length > drawn()) {
                  <li #more class="more" aria-hidden="true"></li>
                }
              </ul>
            }
          } @else if (!shelf().length) {
            <p class="empty">
              Todavía no hay productos. Añádelos en la sección «Stock» para poder venderlos.
            </p>
          } @else {
            <p class="empty">No hay productos en esta categoría.</p>
          }
        </div>
      </section>

      @if (phone() && sheetOpen()) {
        <div class="sheet-backdrop" aria-hidden="true" (click)="closeSheet()"></div>
      }
      <aside
        #sheet
        class="cart"
        aria-labelledby="cart-title"
        [class.sheet-open]="sheetOpen()"
        [class.drop-ready]="draggingId() !== null"
        [class.drop-over]="over()"
        (keydown.escape)="onEscape()"
        (dragover)="onDragOver($event)"
        (dragleave)="onDragLeave($event)"
        (drop)="onDrop($event)"
      >
        <header #head class="cart-head">
          <!-- Phone only: the always-visible bar of the bottom sheet. Tap or drag it up to open. -->
          <button
            #toggle
            type="button"
            class="sheet-toggle"
            aria-controls="cart-body"
            [attr.aria-expanded]="sheetOpen()"
            [attr.aria-label]="sheetOpen() ? 'Cerrar el carrito' : 'Abrir el carrito'"
            (click)="onToggleClick()"
            (pointerdown)="onGripDown($event)"
          >
            <span class="sheet-grip" aria-hidden="true"></span>
            <span class="sheet-summary">
              <app-icon name="shopping-cart" />
              <span class="sheet-title">{{ rectifying() ? 'Rectificativa' : 'Carrito' }}</span>
              <span class="sheet-count muted">{{ summary() }}</span>
            </span>
            <strong class="sheet-total num">{{ dueText() }}</strong>
          </button>
          <h2 id="cart-title">{{ rectifying() ? 'Rectificativa' : 'Carrito' }}</h2>
          @if (itemCount(); as count) {
            <span class="muted cart-count">
              {{ count }} {{ count === 1 ? 'unidad' : 'unidades' }}
            </span>
          }
          <button
            type="button"
            class="btn sm redeem"
            title="Un ticket, un ticket regalo o un vale que trae el cliente"
            [disabled]="saving()"
            (click)="openRedeem('')"
          >
            <app-icon name="ticket" />
            Canjear
          </button>
        </header>

        <div id="cart-body" class="cart-body" [attr.inert]="phone() && !sheetOpen() ? '' : null">
          <div class="cart-scroll" appScrollFade>
            @if (loaded(); as ticket) {
              <section
                class="inset-card"
                [class.rectify]="rectifying()"
                [attr.aria-label]="
                  rectifying() ? 'Ticket que se rectifica' : 'Ticket que trae el cliente'
                "
              >
                <header class="inset-card-head">
                  <strong>
                    {{ rectifying() ? 'Rectificar ticket' : 'Ticket' }} n.º
                    {{ numberLabel(ticket.number) }}
                  </strong>
                  <button
                    type="button"
                    class="btn ghost icon inset-card-close"
                    [attr.aria-label]="
                      rectifying() ? 'Cancelar la rectificación' : 'Quitar el ticket'
                    "
                    [title]="rectifying() ? 'Cancelar la rectificación' : 'Quitar el ticket'"
                    [disabled]="saving()"
                    (click)="dropTicket()"
                  >
                    <app-icon name="x" />
                  </button>
                  <span class="inset-card-meta muted">
                    {{ day(ticket.createdAt) }} · hace {{ ticketAge() }}
                    {{ ticketAge() === 1 ? 'día' : 'días' }}
                    @if (ticket.giftCode) {
                      · regalo {{ ticket.giftCode }}
                    }
                  </span>
                </header>
                @if (rectifying()) {
                  <p class="muted inset-card-note">
                    Se emite una factura rectificativa (serie R) por la diferencia; el ticket no
                    cambia. Quita lo que sobra y añade lo que faltaba o va a otro precio.
                  </p>
                } @else if (late()) {
                  <p class="alert warning inset-card-note" role="status">
                    Fuera de plazo: el cambio es de {{ periodDays() }} días. Puedes seguir si es un
                    caso especial.
                  </p>
                }
                <p class="muted">
                  {{
                    rectifying()
                      ? 'Marca lo que se quita del ticket.'
                      : 'Marca lo que devuelve el cliente.'
                  }}
                </p>
                <ul class="returns">
                  @for (line of ticket.lines; track line.productId) {
                    @let left = unitsLeft(line);
                    @let choice = choices()[line.productId];
                    <li class="return" [class.on]="!!choice" [class.done]="left === 0">
                      <input
                        type="checkbox"
                        [attr.aria-label]="(rectifying() ? 'Quitar ' : 'Devolver ') + line.name"
                        [disabled]="left === 0 || saving()"
                        [checked]="!!choice"
                        (change)="toggleReturn(line.productId, $any($event.target).checked)"
                      />
                      <span class="return-name">
                        {{ line.name }}
                        @if (left === 0) {
                          <span class="muted">· ya devuelto</span>
                        } @else if (left > 1) {
                          <span class="muted">× {{ left }}</span>
                        }
                      </span>
                      <span class="return-price num">
                        @if (choice) {
                          −{{ money(choice.quantity * line.unitPriceCents) }}
                        } @else {
                          {{ money(line.unitPriceCents) }}
                        }
                      </span>
                      @if (choice) {
                        <div class="return-options">
                          @if (left > 1) {
                            <span
                              class="stepper"
                              role="group"
                              [attr.aria-label]="'Unidades de ' + line.name + ' que devuelve'"
                            >
                              <button
                                type="button"
                                class="btn icon"
                                aria-label="Una unidad menos"
                                [disabled]="choice.quantity <= 1"
                                (click)="
                                  setReturnQuantity(line.productId, choice.quantity - 1, left)
                                "
                              >
                                <app-icon name="minus" />
                              </button>
                              <span class="num">{{ choice.quantity }}</span>
                              <button
                                type="button"
                                class="btn icon"
                                aria-label="Una unidad más"
                                [disabled]="choice.quantity >= left"
                                (click)="
                                  setReturnQuantity(line.productId, choice.quantity + 1, left)
                                "
                              >
                                <app-icon name="plus" />
                              </button>
                            </span>
                          }
                          <span
                            class="segmented sm"
                            role="group"
                            [attr.aria-label]="'Estado de ' + line.name"
                          >
                            <button
                              type="button"
                              [attr.aria-pressed]="choice.restock"
                              (click)="setRestock(line.productId, true)"
                            >
                              Reponer stock
                            </button>
                            <button
                              type="button"
                              [attr.aria-pressed]="!choice.restock"
                              (click)="setRestock(line.productId, false)"
                            >
                              Defectuoso
                            </button>
                          </span>
                          @if (product(line.productId); as same) {
                            <button
                              type="button"
                              class="link"
                              title="Añade al carrito otra unidad del mismo producto"
                              [disabled]="!canAdd(same)"
                              (click)="add(same)"
                            >
                              Otro igual
                            </button>
                          }
                        </div>
                      }
                    </li>
                  }
                </ul>
              </section>
            }

            @if (cart.appointment(); as appointment) {
              <section class="inset-card" aria-label="Cita que se cobra">
                <header class="inset-card-head">
                  <strong>Cita de {{ appointment.name }}</strong>
                  <button
                    type="button"
                    class="btn ghost icon inset-card-close"
                    aria-label="No cobrar la cita"
                    [disabled]="saving()"
                    (click)="cart.appointment.set(null)"
                  >
                    <app-icon name="x" />
                  </button>
                  <span class="inset-card-meta muted">
                    {{ appointment.serviceName }} · quedará como atendida
                  </span>
                </header>
              </section>
            }

            @if (voucher(); as applied) {
              <section class="inset-card" aria-label="Vale que trae el cliente">
                <header class="inset-card-head">
                  <strong>Vale {{ applied.code }}</strong>
                  <button
                    type="button"
                    class="btn ghost icon inset-card-close"
                    aria-label="Quitar el vale"
                    [disabled]="saving()"
                    (click)="voucher.set(null)"
                  >
                    <app-icon name="x" />
                  </button>
                  <span class="inset-card-meta muted">
                    saldo <span class="num">{{ money(applied.balanceCents) }}</span>
                    @if (applied.expiresAt) {
                      · {{ applied.acceptExpired ? 'caducó' : 'caduca' }} el
                      {{ day(applied.expiresAt) }}
                    }
                  </span>
                </header>
                @if (applied.acceptExpired) {
                  <p class="alert warning inset-card-note" role="status">
                    Vale caducado, aceptado como caso especial.
                  </p>
                }
                @if (!voucherUse()) {
                  <p class="muted inset-card-note">Se aplicará cuando haya algo que pagar.</p>
                }
              </section>
            }

            @if (rows().length || giftVouchers().length) {
              <ul class="lines">
                @for (row of rows(); track row.productId) {
                  <li class="line">
                    <div class="line-text">
                      <span class="line-name" [title]="row.name">{{ row.name }}</span>
                      @if (rectifying() || row.openPrice) {
                        <span class="line-unit line-price muted">
                          <input
                            #price
                            class="input num"
                            appNumeric="decimal"
                            inputmode="decimal"
                            autocomplete="off"
                            [attr.aria-label]="'Precio por unidad de ' + row.name"
                            [value]="field(row.unitPriceCents)"
                            (change)="typePrice(row, price)"
                            (keydown.enter)="price.blur()"
                          />
                          € / ud.
                        </span>
                      } @else {
                        <span class="line-unit muted num">
                          {{ money(row.unitPriceCents) }} / ud.
                          @if (row.quantity >= row.max) {
                            · máx. {{ row.max }}
                          }
                        </span>
                      }
                    </div>
                    <span
                      class="stepper"
                      role="group"
                      [attr.aria-label]="'Cantidad de ' + row.name"
                    >
                      <button
                        type="button"
                        class="btn icon"
                        aria-label="Una unidad menos"
                        [disabled]="row.quantity <= 1"
                        (click)="setQuantity(row, row.quantity - 1)"
                      >
                        <app-icon name="minus" />
                      </button>
                      <input
                        #qty
                        class="input num"
                        type="text"
                        inputmode="numeric"
                        autocomplete="off"
                        [attr.aria-label]="'Unidades de ' + row.name"
                        [value]="row.quantity"
                        (change)="typeQuantity(row, qty)"
                        (keydown.enter)="qty.blur()"
                      />
                      <button
                        type="button"
                        class="btn icon"
                        aria-label="Una unidad más"
                        [disabled]="row.quantity >= row.max"
                        (click)="setQuantity(row, row.quantity + 1)"
                      >
                        <app-icon name="plus" />
                      </button>
                    </span>
                    <span class="line-total num">{{ money(row.totalCents) }}</span>
                    <button
                      type="button"
                      class="btn ghost icon sm line-remove"
                      title="Quitar"
                      [attr.aria-label]="'Quitar ' + row.name + ' del carrito'"
                      (click)="cart.remove(row.productId)"
                    >
                      <app-icon name="trash" />
                    </button>
                  </li>
                }
                @for (cents of giftVouchers(); track $index) {
                  <li class="line">
                    <div class="line-text">
                      <span class="line-name">Cheque regalo</span>
                      <span class="line-unit muted">Se imprime con su código al cobrar</span>
                    </div>
                    <span class="line-total num">{{ money(cents) }}</span>
                    <button
                      type="button"
                      class="btn ghost icon sm line-remove"
                      title="Quitar"
                      [attr.aria-label]="'Quitar el cheque regalo de ' + money(cents)"
                      (click)="cart.removeGiftVoucher($index)"
                    >
                      <app-icon name="trash" />
                    </button>
                  </li>
                }
              </ul>
            } @else if (!loaded() && !voucher()) {
              <p class="cart-empty">
                <app-icon name="shopping-cart" />
                <span class="desk-only">Arrastra un producto aquí o pulsa «Añadir».</span>
                <span class="phone-only">Pulsa «+» en un producto para añadirlo.</span>
                <span>Si el cliente trae un ticket o un vale, pulsa «Canjear».</span>
              </p>
            }

            <div class="tail">
              @if (exchange() || voucherUse() || rectifying()) {
                <dl class="sum-list">
                  <div>
                    <dt>{{ rectifying() ? 'Se añade' : 'Nuevo' }}</dt>
                    <dd class="num">{{ money(total().totalCents) }}</dd>
                  </div>
                  @if (exchange()) {
                    <div>
                      <dt>{{ rectifying() ? 'Se quita' : 'Devuelto' }}</dt>
                      <dd class="num">−{{ money(returned()) }}</dd>
                    </div>
                  }
                  @if (voucherUse()) {
                    <div>
                      <dt>Vale {{ voucher()?.code }}</dt>
                      <dd class="num">−{{ money(voucherUse()) }}</dd>
                    </div>
                  }
                  @if (giftVouchersCents()) {
                    <div>
                      <dt>Cheques regalo</dt>
                      <dd class="num">{{ money(giftVouchersCents()) }}</dd>
                    </div>
                  }
                </dl>
              }
              @if (balance().owedCents && !rectifying()) {
                <p class="alert info" role="status">
                  Quedan <strong class="num">{{ money(balance().owedCents) }}</strong> a favor del
                  cliente: se imprimen en un vale.
                </p>
              }
              <div class="links">
                @if (hasSale()) {
                  <button type="button" class="link" [disabled]="saving()" (click)="clearCart()">
                    Vaciar carrito
                  </button>
                }
                @if (cart.parked()) {
                  <button type="button" class="link" [disabled]="saving()" (click)="unpark()">
                    Recuperar venta aparcada
                  </button>
                } @else if (hasSale()) {
                  <button type="button" class="link" [disabled]="saving()" (click)="park()">
                    Aparcar venta
                  </button>
                }
                <!-- Phone only: the bar of the sheet has no room for «Canjear». -->
                <button
                  type="button"
                  class="link redeem-link"
                  [disabled]="saving()"
                  (click)="openRedeem('')"
                >
                  Canjear ticket o vale
                </button>
              </div>
            </div>
          </div>

          <footer class="cart-foot">
            <div class="cart-total">
              <span>{{ totalLabel() }} · IVA incluido</span>
              <strong class="num">{{ dueText() }}</strong>
            </div>
            <button
              type="button"
              class="btn primary ticket"
              [disabled]="!canCheckout() || saving()"
              (click)="checkout()"
            >
              <app-icon name="printer" />
              {{ saving() ? 'Imprimiendo…' : printLabel() }}
            </button>
            <div class="opts">
              <!-- With the data saved it looks filled and carries a pencil: it opens them to see or edit. -->
              <button
                type="button"
                class="btn lg opt"
                [class.filled]="!!customer()"
                [title]="
                  customer()
                    ? 'Factura a nombre de ' + customer()!.name + ': ver o editar los datos'
                    : 'Ticket a nombre del cliente, como factura'
                "
                [disabled]="saving()"
                (click)="customerOpen.set(true)"
              >
                <app-icon name="file-invoice" />
                <span class="opt-label">
                  {{ customer() ? 'Factura · ' + firstName() : 'Factura' }}
                </span>
                @if (customer()) {
                  <app-icon class="edit-mark" name="pencil" />
                }
              </button>
              <button
                type="button"
                class="btn lg opt"
                title="Imprime además una copia sin precios para regalar"
                [attr.aria-pressed]="giftOn()"
                [disabled]="saving()"
                (click)="giftOpen.set(true)"
              >
                <app-icon name="gift" />
                <span class="opt-label">{{ giftOn() ? 'Regalo añadido' : 'Regalo' }}</span>
              </button>
            </div>
          </footer>
        </div>
      </aside>
    </div>

    <!-- Fetched once the till is on screen, made when the first of them opens. -->
    @defer (when asking(); prefetch on idle) {
      <app-redeem-dialog
        [open]="redeemOpen()"
        [lookup]="redeemLookup()"
        (ticketLoaded)="loadTicket($event)"
        (voucherLoaded)="loadVoucher($event)"
        (closed)="redeemOpen.set(false)"
      />

      <app-payment-dialog
        [open]="paymentOpen()"
        [dueCents]="abs(dueCents())"
        [refund]="dueCents() < 0"
        [busy]="saving()"
        (paid)="generateTicket($event)"
        (closed)="paymentOpen.set(false)"
      />

      <app-gift-dialog
        [open]="giftOpen()"
        [rows]="rows()"
        [on]="wantsGift()"
        (added)="setGift(true)"
        (removed)="setGift(false)"
        (closed)="giftOpen.set(false)"
      />

      <app-ticket-customer-dialog
        [open]="customerOpen()"
        [customer]="customer()"
        [removable]="!!customer()"
        (confirmed)="setCustomer($event)"
        (removed)="setCustomer(null)"
        (closed)="customerOpen.set(false)"
      />

      <app-compensation-voucher-dialog
        [open]="compensationOpen()"
        [saving]="compensationSaving()"
        [error]="compensationError()"
        (confirmed)="createCompensation($event)"
        (closed)="compensationOpen.set(false)"
      />

      <app-amount-dialog
        heading="Cheque regalo"
        hint="El cliente lo paga ahora y quien lo reciba lo gasta cuando quiera, de una vez o por partes. Se imprime con su código y su caducidad; el IVA se aplica al gastarlo."
        [open]="giftVoucherOpen()"
        [presets]="giftVoucherPresets"
        [maxCents]="maxGiftVoucherCents"
        (confirmed)="addGiftVoucher($event)"
        (closed)="giftVoucherOpen.set(false)"
      />

      <app-amount-dialog
        label="Precio por unidad (€)"
        hint="Este producto se vende al precio que escribas, con el IVA incluido."
        [heading]="cart.asking()?.name ?? ''"
        [open]="!!cart.asking()"
        [startCents]="cart.asking()?.priceCents ?? 0"
        (confirmed)="cart.addPriced($event)"
        (closed)="cart.asking.set(null)"
      />
    }
  `,
})
export class SalesPage {
  private readonly api = inject(ApiClient);
  private readonly printer = inject(TicketPrinter);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly cart = inject(CartStore);
  private readonly business = inject(BusinessStore);
  /** «Factura»: the ticket is made out to this customer. */
  protected readonly customer = this.cart.customer;
  protected readonly customerOpen = signal(false);
  /** «Regalo»: besides the ticket for the customer, a copy without prices is printed. */
  protected readonly wantsGift = this.cart.gift;
  protected readonly giftOpen = signal(false);
  /** «Cobrar»: how the customer pays what is due. */
  protected readonly paymentOpen = signal(false);
  /** The ticket the customer brought, loaded from «Canjear», and the lines ticked to give back. */
  protected readonly loaded = this.cart.ticket;
  protected readonly choices = this.cart.choices;
  protected readonly redeemOpen = signal(false);
  /** What «Canjear» looks up as it opens: the ticket Tickets sent here, or nothing. */
  protected readonly redeemLookup = signal('');
  /** Query parameter: the number of a ticket to exchange (the «Cambio» of Tickets links here). */
  readonly cambio = input<string>();
  /** Query parameter: the number of a ticket to rectify (the «Rectificar» of Tickets links here). */
  readonly rectificar = input<string>();
  /** The id of the appointment to charge, sent from the agenda. */
  readonly cita = input<string>();
  /** The loaded ticket is being rectified: the sale makes a rectifying invoice of it. */
  protected readonly rectifying = this.cart.rectifying;
  /** While rectifying: the unit prices the cashier corrected, by product. */
  private readonly prices = this.cart.prices;
  private readonly router = inject(Router);
  /** A voucher that pays (part of) the sale: as much as it costs, up to its balance. */
  protected readonly voucher = this.cart.voucher;
  protected readonly stockSearch = inject(StockSearchService);

  protected readonly money = formatCents;
  protected readonly day = formatDate;
  protected readonly signed = formatSignedCents;
  protected readonly field = centsToField;
  protected readonly abs = Math.abs;
  protected readonly numberLabel = ticketNumberLabel;
  protected readonly unitsLeft = unitsLeft;
  /** «Cheque regalo»: vouchers sold for money, each with its amount. */
  protected readonly giftVouchers = this.cart.giftVouchers;
  protected readonly giftVoucherOpen = signal(false);
  protected readonly giftVoucherPresets = GIFT_VOUCHER_PRESETS;
  protected readonly maxGiftVoucherCents = MAX_GIFT_VOUCHER_CENTS;
  protected readonly uncategorized = UNCATEGORIZED_LOOK;
  protected readonly ghostTiles = [
    'wide',
    'normal',
    'normal',
    'wide',
    'normal',
    'wide',
    'normal',
    'normal',
  ];

  // Data
  /** The stock as the server gave it. */
  private readonly stock = signal<Product[]>([]);
  /** What the till sells from: with the units given back to the shelf free to sell again. */
  protected readonly products = computed(() =>
    stockWithReturns(
      // A rectification corrects what was sold, also of a product that is off sale now.
      this.rectifying() ? this.stock().map(backOnSale) : this.stock(),
      this.exchange()?.returns ?? [],
    ),
  );
  /** What the cards offer: without the products that are off sale. */
  protected readonly shelf = computed(() => this.products().filter((product) => !product.inactive));
  private readonly categories = signal<StockCategory[]>([]);
  private readonly sales = signal<ProductSales[]>([]);
  protected readonly loading = signal(true);
  /** The appointment to charge, until the stock is there to ring it up. */
  private readonly toCharge = signal<AppointmentCharge | null>(null);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  /**
   * The last ticket printed, shown as a floating notice (`TOAST_MS`), until it is
   * closed or something else is sold. `totalCents` is what the till took; `voucherCode` the
   * voucher an exchange left, if any. A compensation voucher printed on its own gets the same
   * notice, with its code and amount.
   */
  protected readonly printed = signal<
    | {
        kind: 'ticket';
        id: string;
        number: number;
        totalCents: number;
        /** «000051» or «R-000003». */
        label: string;
        voucherCode?: string;
        /** The codes of the gift vouchers sold, «VL-7K3Q9X, VL-2M4N6P». */
        giftVoucherCodes?: string;
        /** A rectifying invoice: the number of the ticket it corrects. */
        rectifies?: number;
      }
    | { kind: 'voucher'; code: string; amountCents: number }
    | null
  >(null);
  /** Some dialog is open: the first time, they are made. */
  protected readonly asking = computed(
    () =>
      this.redeemOpen() ||
      this.paymentOpen() ||
      this.giftOpen() ||
      this.customerOpen() ||
      this.compensationOpen() ||
      this.giftVoucherOpen() ||
      !!this.cart.asking(),
  );
  /** The dialog that makes a compensation voucher, and how its creation is going. */
  protected readonly compensationOpen = signal(false);
  protected readonly compensationSaving = signal(false);
  protected readonly compensationError = signal('');

  protected readonly category = signal<CategoryFilter>('all');

  // Dragging a card onto the cart
  protected readonly draggingId = signal<string | null>(null);
  protected readonly over = signal(false);

  private readonly allCategory = inject(AllCategoryStore);
  protected readonly tabs = computed(() =>
    categoryTabs(this.categories(), this.shelf(), this.allCategory.look()),
  );
  protected readonly tiles = computed(() =>
    bentoTiles(this.shelf(), unitsByProduct(this.sales()), this.category()),
  );
  /** One or two products: they get the room of three columns instead of a lone small card. */
  protected readonly few = computed(() => this.tiles().length <= FEW_TILES);
  /** How many cards are on the page; each category starts over. */
  protected readonly drawn = linkedSignal({ source: this.category, computation: () => TILES_STEP });
  private readonly more = viewChild<ElementRef<HTMLElement>>('more');
  /** The cards as they are drawn. On a phone every one has the same size, whatever its sales. */
  protected readonly cards = computed(() => {
    const phone = this.phone();
    const few = this.few();
    return this.tiles()
      .slice(0, this.drawn())
      .map(({ product, size }) => {
        const units = unitsOnSale(product);
        const wide = !phone && size === 'wide';
        return {
          product,
          units,
          wide,
          /** Room for the word «Añadir». */
          roomy: wide || (few && !phone),
          stock: !units ? 'Agotado' : product.noStock ? '' : `${product.quantity} en stock`,
          price: product.openPrice ? 'Libre' : formatCents(product.priceCents),
        };
      });
  });
  protected readonly rows = computed(() =>
    pricedRows(
      cartRows(this.cart.lines(), this.products()),
      this.rectifying() ? this.prices() : {},
    ),
  );
  protected readonly total = computed(() => cartTotal(this.rows()));
  /** Units in the cart, by product. */
  protected readonly inCart = computed(
    () => new Map(this.rows().map((row) => [row.productId, row.quantity])),
  );
  /** What the gift vouchers cost: paid in the till, but outside the goods a voucher can pay. */
  protected readonly giftVouchersCents = computed(() =>
    this.giftVouchers().reduce((sum, cents) => sum + cents, 0),
  );
  /** Everything in the cart: units of products and gift vouchers. */
  protected readonly itemCount = computed(() => this.total().units + this.giftVouchers().length);
  /** Why a gift voucher cannot go in the cart now; empty when it can. */
  protected readonly giftVoucherBlock = computed(() => {
    if (this.loaded()) return 'Vende el cheque regalo en un ticket aparte del cambio';
    if (this.giftVouchers().length >= MAX_GIFT_VOUCHERS)
      return `Un ticket admite ${MAX_GIFT_VOUCHERS} cheques regalo como mucho`;
    return '';
  });
  /** The returns of the loaded ticket: none until a line is ticked. */
  protected readonly exchange = computed<ExchangeDraft | null>(() => {
    const ticket = this.loaded();
    if (!ticket) return null;
    const returns = returnPicks(ticket, this.choices());
    return returns.length ? { ticketId: ticket.id, ticketNumber: ticket.number, returns } : null;
  });
  protected readonly periodDays = computed(() => this.business.business().giftDays);
  protected readonly ticketAge = computed(() => {
    const ticket = this.loaded();
    return ticket ? ticketAgeDays(ticket, Date.now()) : 0;
  });
  protected readonly late = computed(() => {
    const ticket = this.loaded();
    return !!ticket && isPastPeriod(ticket, this.periodDays(), Date.now());
  });
  /** Something to clear or park: products, a loaded ticket, a voucher, invoice data or a gift. */
  protected readonly hasSale = computed(
    () =>
      this.rows().length > 0 ||
      this.giftVouchers().length > 0 ||
      !!this.loaded() ||
      !!this.voucher() ||
      !!this.customer() ||
      !!this.cart.appointment() ||
      this.wantsGift(),
  );
  /** The gift copy lists what is taken: with no products there is none to print. */
  protected readonly giftOn = computed(() => this.wantsGift() && this.rows().length > 0);
  protected readonly firstName = computed(() => this.customer()?.name.split(/\s+/)[0] ?? '');
  protected readonly returned = computed(() => returnedCents(this.exchange()?.returns ?? []));
  /** What is left to pay once the returns are taken off; the rest of them is owed to the customer. */
  protected readonly balance = computed(() =>
    exchangeBalance(this.total().totalCents, this.returned()),
  );
  /** What a rectification adds minus what it takes off: charged above zero, refunded below. */
  protected readonly difference = computed(() => this.total().totalCents - this.returned());
  protected readonly voucherUse = computed(() =>
    Math.min(
      this.voucher()?.balanceCents ?? 0,
      this.rectifying() ? Math.max(0, this.difference()) : this.balance().payCents,
    ),
  );
  /**
   * What the till takes: the new products, minus the returns, minus the voucher, plus the gift
   * vouchers. While rectifying
   * it may go below zero: what is given back to the customer.
   */
  protected readonly dueCents = computed(() =>
    this.rectifying()
      ? this.difference() - this.voucherUse()
      : this.balance().payCents - this.voucherUse() + this.giftVouchersCents(),
  );
  protected readonly dueText = computed(() =>
    this.rectifying() ? formatSignedCents(this.dueCents()) : formatCents(this.dueCents()),
  );
  protected readonly totalLabel = computed(() => {
    if (this.rectifying()) return 'Diferencia';
    return this.exchange() || this.voucherUse() ? 'A pagar' : 'Total';
  });
  /** Something to print: new products, gift vouchers, or lines given back (`exchange`). */
  protected readonly canCheckout = computed(
    () => this.rows().length > 0 || this.giftVouchers().length > 0 || !!this.exchange(),
  );
  protected readonly printLabel = computed(() => {
    if (this.rectifying()) {
      const due = this.dueCents();
      if (due > 0) return `Cobrar ${formatCents(due)}`;
      if (due < 0) return `Devolver ${formatCents(-due)}`;
      return 'Imprimir rectificativa';
    }
    if (this.balance().owedCents > 0) return 'Imprimir cambio y vale';
    if (this.exchange()) return 'Imprimir cambio';
    return 'Imprimir ticket';
  });

  /** The categories do not fit on the bar: only then are the arrows shown. */
  protected readonly stripOverflows = signal(false);
  /** Which way the last category change went (the arrows loop), so the new grid slides in from there. */
  protected readonly from = signal<'next' | 'prev' | null>(null);
  private readonly strip = viewChild<ElementRef<HTMLElement>>('strip');

  // Phone: the cart is a bottom sheet and every card has the same size.
  protected readonly phone = injectIsPhone();
  protected readonly sheetOpen = signal(false);
  protected readonly summary = computed(() => {
    const units = this.itemCount();
    return units ? `${units} ${units === 1 ? 'artículo' : 'artículos'}` : 'Vacío';
  });
  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');
  private readonly head = viewChild<ElementRef<HTMLElement>>('head');
  private readonly toggle = viewChild<ElementRef<HTMLElement>>('toggle');
  /** Stops following the finger that drags the sheet, while there is one. */
  private stopDrag: (() => void) | undefined;
  private swallowClick = false;

  constructor() {
    this.load();
    // What is printed here (receipts, compensation vouchers) carries the shop's data.
    this.business.load();
    // A ticket sent from Tickets opens the exchange with it looked up; the address forgets it, so a
    // reload or a later visit starts with an empty till.
    effect(() => {
      const number = this.cambio();
      if (!number) return;
      untracked(() => {
        this.openRedeem(number);
        void this.router.navigate([], {
          queryParams: { cambio: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      });
    });
    // A ticket sent from Tickets to rectify opens with it loaded; the address forgets it too.
    effect(() => {
      const number = this.rectificar();
      if (!number) return;
      untracked(() => {
        this.lookUpToRectify(number);
        void this.router.navigate([], {
          queryParams: { rectificar: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      });
    });
    // An appointment sent from the agenda to be charged; the address forgets it too.
    effect(() => {
      const id = this.cita();
      if (!id) return;
      untracked(() => {
        this.api.appointmentCharge(id).subscribe({
          next: (charge) => this.toCharge.set(charge),
          error: (error: unknown) => this.error.set(apiErrorMessage(error)),
        });
        void this.router.navigate([], {
          queryParams: { cita: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      });
    });
    effect(() => {
      const charge = this.toCharge();
      if (!charge || this.loading()) return;
      untracked(() => {
        this.toCharge.set(null);
        this.chargeAppointment(charge);
      });
    });
    closeOffPhone(this.phone, () => this.closeSheet());
    inject(DestroyRef).onDestroy(() => this.stopDrag?.());
    // The end of the drawn cards is near: the next ones.
    effect((onCleanup) => {
      const more = this.more()?.nativeElement;
      this.drawn();
      if (!more || typeof IntersectionObserver !== 'function') return;
      const options: IntersectionObserverInit & { scrollMargin: string } = {
        scrollMargin: TILES_AHEAD,
      };
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          this.drawn.update((drawn) => drawn + TILES_STEP);
      }, options);
      observer.observe(more);
      onCleanup(() => observer.disconnect());
    });
    afterRenderEffect(() => {
      this.tabs();
      this.measureStrip();
    });
  }

  /** Rings an appointment up as a new sale, at its price; the one on the till is parked meanwhile. */
  private chargeAppointment(charge: AppointmentCharge): void {
    const product = this.product(charge.productId);
    if (!product) {
      this.error.set(`Lo que «${charge.serviceName}» es en la caja ya no está en el stock`);
      return;
    }
    if (product.inactive) {
      this.error.set(
        `«${product.name}» está desactivado en el stock: actívalo para cobrar la cita`,
      );
      return;
    }
    if (this.hasSale()) {
      if (this.cart.parked()) {
        this.error.set('Termina la venta que hay en la caja antes de cobrar la cita');
        return;
      }
      this.park();
    }
    this.printed.set(null);
    this.cart.appointment.set(charge);
    this.cart.add(product);
    // A product with a price of its own keeps it; one with an open price takes the appointment's.
    if (this.cart.asking() && charge.priceCents) this.cart.addPriced(charge.priceCents);
  }

  protected openRedeem(lookup: string): void {
    this.redeemLookup.set(lookup);
    this.redeemOpen.set(true);
  }

  /** The product of a line of the loaded ticket, if it is still in the catalogue. */
  protected product(productId: string): Product | undefined {
    return this.products().find(({ id }) => id === productId);
  }

  /**
   * Compares what the categories take, from the first to the last, with the whole bar. Never with
   * the strip: it gets narrower when the arrows appear, and its `scrollWidth` is its own width when
   * everything fits, so the arrows would come and go each time this is measured.
   */
  protected measureStrip(): void {
    const strip = this.strip()?.nativeElement;
    const bar = strip?.parentElement;
    const first = strip?.firstElementChild as HTMLElement | null | undefined;
    const last = strip?.lastElementChild as HTMLElement | null | undefined;
    if (!bar || !first || !last) return;
    const needed = last.offsetLeft + last.offsetWidth - first.offsetLeft;
    this.stripOverflows.set(needed > bar.clientWidth);
  }

  private load(): void {
    this.loading.set(true);
    forkJoin({
      products: this.api.products(),
      categories: this.api.stockCategories(),
      sales: this.api.topProducts(),
    }).subscribe({
      next: ({ products, categories, sales }) => {
        this.stock.set(products);
        this.categories.set(categories);
        this.sales.set(sales);
        if (!this.tabs().some((tab) => tab.id === this.category())) this.category.set('all');
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error));
        this.loading.set(false);
      },
    });
  }

  // Categories

  protected pick(id: CategoryFilter, from: 'next' | 'prev' | null = null): void {
    this.from.set(from);
    this.category.set(id);
    // The chosen category may be outside the visible part of the strip: it glides to the middle.
    const chip = this.host.nativeElement.querySelector<HTMLElement>(`[data-cat="${id}"]`);
    chip?.scrollIntoView?.({
      inline: 'center',
      block: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  /** The arrows loop: after the last category comes the first, and before the first, the last. */
  protected step(delta: 1 | -1): void {
    this.pick(stepCategory(this.tabs(), this.category(), delta), delta > 0 ? 'next' : 'prev');
  }

  // Cart

  /** There is stock left beyond what the cart already holds. */
  protected canAdd(product: Product): boolean {
    return unitsOnSale(product) > (this.inCart().get(product.id) ?? 0);
  }

  /** Alt N: starts looking for what to sell. */
  protected newSale(): void {
    this.printed.set(null);
    this.dropTicket();
    this.voucher.set(null);
    this.stockSearch.show();
  }

  protected openCompensation(): void {
    this.compensationError.set('');
    this.compensationOpen.set(true);
  }

  /** Creates a compensation voucher and prints it on its own; an error stays in its dialog. */
  protected createCompensation(input: CreateCompensationVoucher): void {
    if (this.compensationSaving()) return;
    this.compensationSaving.set(true);
    this.compensationError.set('');
    this.api.createCompensationVoucher(input).subscribe({
      next: (voucher) => {
        this.compensationSaving.set(false);
        this.compensationOpen.set(false);
        this.printer.printVoucher(voucher);
        this.printed.set({ kind: 'voucher', code: voucher.code, amountCents: voucher.amountCents });
      },
      error: (error: unknown) => {
        this.compensationSaving.set(false);
        this.compensationError.set(apiErrorMessage(error));
      },
    });
  }

  /** The notice is gone; from its X, the focus goes to the chosen category, not to the page. */
  protected closePrinted(by: 'button' | 'time'): void {
    this.printed.set(null);
    if (by === 'button')
      this.strip()?.nativeElement.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }

  // Bottom sheet (phone)

  protected closeSheet(returnFocus = false): void {
    this.sheetOpen.set(false);
    if (returnFocus) this.toggle()?.nativeElement.focus();
  }

  protected onEscape(): void {
    if (this.phone() && this.sheetOpen()) this.closeSheet(true);
  }

  protected onToggleClick(): void {
    // A drag ends with a click on the same button: it has already been handled.
    if (this.swallowClick) return;
    this.sheetOpen.update((open) => !open);
  }

  /**
   * The sheet follows the finger between its two resting places: closed, with only the bar showing,
   * and open. It is measured once and moved straight on its element, so a drag draws nothing else.
   */
  protected onGripDown(event: PointerEvent): void {
    const sheet = this.sheet()?.nativeElement;
    if (!this.phone() || !sheet) return;
    const open = this.sheetOpen();
    const travel = Math.max(0, sheet.offsetHeight - (this.head()?.nativeElement.offsetHeight ?? 0));
    let dragging = false;
    let offset = 0;
    this.stopDrag?.();
    this.stopDrag = trackPointerDrag({
      move: ({ clientY }) => {
        const delta = clientY - event.clientY;
        if (!dragging && Math.abs(delta) < DRAG_SLOP) return;
        dragging = true;
        offset = open ? clamp(delta, 0, travel) : clamp(delta, -travel, 0);
        sheet.classList.add('sheet-dragging');
        sheet.style.translate = `0 ${offset}px`;
      },
      end: (commit) => {
        if (!dragging) return;
        // Pulled far enough: it goes to the other state; otherwise it springs back.
        if (commit && Math.abs(offset) > Math.min(DRAG_COMMIT, travel / 3))
          this.sheetOpen.set(!open);
        sheet.classList.remove('sheet-dragging');
        sheet.style.translate = '';
        // The click that follows the release comes before any timer.
        this.swallowClick = true;
        setTimeout(() => (this.swallowClick = false));
      },
    });
  }

  protected add(product: Product): void {
    if (!this.canAdd(product)) return;
    this.printed.set(null);
    this.cart.add(product);
  }

  protected setQuantity(row: CartRow, quantity: number): void {
    this.cart.setQuantity(row.productId, quantity, row.max);
  }

  protected typeQuantity(row: CartRow, input: HTMLInputElement): void {
    this.setQuantity(row, Number(input.value.trim()));
    // The typed text may have been corrected (letters, more than the stock) to the same number.
    input.value = String(this.inCart().get(row.productId) ?? 0);
  }

  // Drag and drop

  protected onDragStart(event: DragEvent, product: Product): void {
    if (!this.canAdd(product)) {
      event.preventDefault();
      return;
    }
    event.dataTransfer?.setData('text/plain', product.name);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
    this.draggingId.set(product.id);
  }

  protected onDragEnd(): void {
    this.draggingId.set(null);
    this.over.set(false);
  }

  protected onDragOver(event: DragEvent): void {
    if (this.draggingId() === null) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    this.over.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    const cart = event.currentTarget as HTMLElement;
    if (!cart.contains(event.relatedTarget as Node | null)) this.over.set(false);
  }

  protected onDrop(event: DragEvent): void {
    const product = this.products().find(({ id }) => id === this.draggingId());
    if (!product) return;
    event.preventDefault();
    this.add(product);
    this.onDragEnd();
  }

  // Ticket

  private lookUpToRectify(text: string): void {
    const number = ticketNumbersNamed(text);
    if (!number.length) return;
    this.api.lookUpTickets({ number }).subscribe({
      next: ([ticket, another]) => {
        if (!ticket) {
          this.error.set(`No hay ningún ticket con el número ${text}`);
          return;
        }
        // The same number of two years: correcting the wrong one would be worse than asking.
        if (another) {
          this.error.set(
            `Hay un ticket con el número ${text} en varios años: rectifícalo desde Tickets`,
          );
          return;
        }
        const blocked = rectifyBlock(ticket);
        if (blocked) this.error.set(blocked);
        else this.startRectify(ticket);
      },
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  /**
   * Loads a ticket to rectify: its lines to tick what comes off, and its invoice data and whether it
   * was a gift, which the rectifying invoice keeps. The cart starts empty.
   */
  protected startRectify(ticket: Ticket): void {
    this.clearCart();
    this.printed.set(null);
    this.error.set('');
    this.loaded.set(ticket);
    this.rectifying.set(true);
    this.customer.set(ticket.customer ?? null);
    this.wantsGift.set(!!ticket.giftCode);
  }

  protected addGiftVoucher(cents: number): void {
    this.printed.set(null);
    this.cart.addGiftVoucher(cents);
    this.giftVoucherOpen.set(false);
  }

  /**
   * The price typed for a line: the one of a product with an open price, or the one a rectification
   * corrects (the product's own price drops it). Nothing valid leaves it as it was.
   */
  protected typePrice(row: CartRow, input: HTMLInputElement): void {
    const cents = eurosToCents(input.value);
    const own = this.stock().find(({ id }) => id === row.productId)?.priceCents;
    if (row.openPrice) {
      if (cents !== null && cents > 0) this.cart.setPrice(row.productId, cents);
    } else if (cents !== null && cents >= 0) {
      this.prices.update((prices) => {
        const { [row.productId]: _old, ...rest } = prices;
        return cents === own ? rest : { ...rest, [row.productId]: cents };
      });
    }
    // The typed text may have been corrected (letters, a negative) to the same price.
    input.value = centsToField(
      this.rows().find(({ productId }) => productId === row.productId)?.unitPriceCents ?? 0,
    );
  }

  protected loadTicket(ticket: Ticket): void {
    if (this.rectifying()) {
      this.redeemOpen.set(false);
      this.error.set('Termina o cancela la rectificación antes de hacer un cambio');
      return;
    }
    if (this.giftVouchers().length) {
      this.redeemOpen.set(false);
      this.error.set('Cobra o quita el cheque regalo antes de hacer un cambio');
      return;
    }
    this.loaded.set(ticket);
    this.choices.set({});
    this.redeemOpen.set(false);
    this.printed.set(null);
    this.error.set('');
  }

  protected loadVoucher(applied: AppliedVoucher): void {
    this.voucher.set(applied);
    this.redeemOpen.set(false);
    this.printed.set(null);
    this.error.set('');
  }

  /** Drops the loaded ticket and, if it was being rectified, the rectification with it. */
  protected dropTicket(): void {
    this.loaded.set(null);
    this.choices.set({});
    this.rectifying.set(false);
    this.prices.set({});
  }

  /** A ticked line gives back one unit, back to the shelf; the cashier changes either. */
  protected toggleReturn(productId: string, on: boolean): void {
    this.choices.update((choices) => {
      const { [productId]: _removed, ...rest } = choices;
      return on ? { ...rest, [productId]: { quantity: 1, restock: true } } : rest;
    });
  }

  protected setReturnQuantity(productId: string, quantity: number, left: number): void {
    this.updateChoice(productId, { quantity: clamp(Math.trunc(quantity) || 1, 1, left) });
  }

  protected setRestock(productId: string, restock: boolean): void {
    this.updateChoice(productId, { restock });
  }

  private updateChoice(productId: string, changes: Partial<ReturnChoice>): void {
    this.choices.update((choices) =>
      choices[productId]
        ? { ...choices, [productId]: { ...choices[productId], ...changes } }
        : choices,
    );
  }

  protected setCustomer(customer: TicketCustomer | null): void {
    this.customer.set(customer);
    this.customerOpen.set(false);
  }

  protected setGift(on: boolean): void {
    this.wantsGift.set(on);
    this.giftOpen.set(false);
  }

  /** Empties the cart and drops everything that came with the sale. */
  protected clearCart(): void {
    this.dropTicket();
    this.voucher.set(null);
    this.customer.set(null);
    this.wantsGift.set(false);
    this.cart.clear();
  }

  /** «Aparcar venta»: sets the sale aside, whole, and leaves the till free for the next customer. */
  protected park(): void {
    if (!this.hasSale()) return;
    this.cart.parked.set(this.snapshot());
    this.clearCart();
  }

  /** Brings the parked sale back; the one on the till, if any, is parked in its place. */
  protected unpark(): void {
    const parked = this.cart.parked();
    if (!parked) return;
    this.cart.parked.set(this.hasSale() ? this.snapshot() : null);
    this.cart.lines.set(parked.lines);
    this.giftVouchers.set(parked.giftVouchers);
    this.loaded.set(parked.ticket);
    this.choices.set(parked.choices);
    this.voucher.set(parked.voucher);
    this.customer.set(parked.customer);
    this.wantsGift.set(parked.gift);
    this.rectifying.set(parked.rectifying);
    this.prices.set(parked.prices);
    this.cart.appointment.set(parked.appointment);
    this.printed.set(null);
  }

  private snapshot(): ParkedSale {
    return {
      lines: this.cart.lines(),
      giftVouchers: this.giftVouchers(),
      ticket: this.loaded(),
      choices: this.choices(),
      voucher: this.voucher(),
      customer: this.customer(),
      gift: this.wantsGift(),
      rectifying: this.rectifying(),
      prices: this.prices(),
      appointment: this.cart.appointment(),
    };
  }

  /**
   * The print button: with something to pay it asks how («Cobrar»); with nothing (a voucher or the
   * returns cover it all) the ticket is made at once.
   */
  protected checkout(): void {
    if (!this.canCheckout() || this.saving()) return;
    if (this.dueCents() !== 0) this.paymentOpen.set(true);
    else this.generateTicket();
  }

  protected generateTicket(choice?: PaymentChoice): void {
    const rows = this.rows();
    // An exchange may take nothing new (all of what is returned goes to a voucher), and a
    // rectification may only take lines off.
    if (!this.canCheckout() || this.saving()) return;
    this.error.set('');
    this.printed.set(null);
    const exchange = this.exchange();
    const customer = this.customer();
    const rectifying = this.rectifying();
    const prices = rectifying ? this.prices() : {};
    const giftVouchers = this.giftVouchers();
    const appointment = this.cart.appointment();
    // What comes back of the loaded ticket: the returns of an exchange, or what a rectification takes off.
    const given = exchange && {
      ticketId: exchange.ticketId,
      returns: exchange.returns.map(({ productId, quantity, restock }) => ({
        productId,
        quantity,
        restock,
      })),
    };
    // Only while it has something to pay: the cart may have shrunk since it was applied.
    const voucher = this.voucherUse() > 0 ? this.voucher() : null;
    this.saving.set(true);
    this.api
      .createTicket({
        lines: rows.map(({ productId, quantity, unitPriceCents, openPrice }) => ({
          productId,
          quantity,
          ...((openPrice || prices[productId] !== undefined) && { unitPriceCents }),
        })),
        ...(giftVouchers.length && {
          giftVouchers: giftVouchers.map((amountCents) => ({ amountCents })),
        }),
        ...(customer && { customer }),
        ...(appointment && { appointmentId: appointment.id }),
        // A gift receipt lists what is taken: none without new products.
        ...(this.wantsGift() && rows.length > 0 && { gift: true }),
        ...(given && !rectifying && { exchange: given }),
        // A rectification may take nothing off: it only adds, or only corrects prices.
        ...(rectifying && { rectify: given ?? { ticketId: this.loaded()!.id, returns: [] } }),
        ...(voucher && {
          voucher: {
            code: voucher.code,
            ...(voucher.acceptExpired && { acceptExpired: true }),
          },
        }),
        ...(choice && { payment: choice.method }),
        ...(choice?.givenCents !== undefined && { cashGivenCents: choice.givenCents }),
      })
      .subscribe({
        next: (ticket) => {
          this.saving.set(false);
          this.paymentOpen.set(false);
          this.clearCart();
          this.closeSheet();
          this.printer.print(ticket);
          this.printed.set({
            kind: 'ticket',
            id: ticket.id,
            number: ticket.number,
            label: documentNumberLabel(ticket),
            // A rectification says the difference, with its sign; a sale, what the till took.
            totalCents: ticket.rectifies ? ticket.totalCents : ticketDueCents(ticket),
            ...(ticket.voucherIssued && { voucherCode: ticket.voucherIssued.code }),
            ...(ticket.giftVouchers && {
              giftVoucherCodes: ticket.giftVouchers.map(({ code }) => code).join(', '),
            }),
            ...(ticket.rectifies && { rectifies: ticket.rectifies.number }),
          });
          // The units left in the stock changed.
          this.load();
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.paymentOpen.set(false);
          this.error.set(apiErrorMessage(error));
          // The stock may have changed under the cart: show what is really left.
          this.load();
        },
      });
  }
}
