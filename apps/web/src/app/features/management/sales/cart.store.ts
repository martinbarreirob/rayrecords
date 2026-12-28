import { Injectable, signal } from '@angular/core';
import type { AppointmentCharge, Product, Ticket, TicketCustomer } from '@rayrecords/shared';
import type { AppliedVoucher, ReturnChoice } from './exchange-logic';
import { addToCart, removeLine, setLinePrice, setQuantity, type CartLine } from './sales-logic';

/** The appointment a sale charges, sent from the agenda. */
export type ChargedAppointment = Pick<AppointmentCharge, 'id' | 'name' | 'serviceName'>;

/** A sale set aside while another customer is served: everything the cart held. */
export interface ParkedSale {
  lines: CartLine[];
  giftVouchers: number[];
  ticket: Ticket | null;
  choices: Record<string, ReturnChoice>;
  voucher: AppliedVoucher | null;
  customer: TicketCustomer | null;
  gift: boolean;
  rectifying: boolean;
  prices: Record<string, number>;
  appointment: ChargedAppointment | null;
}

/**
 * The cart being filled. It lives outside the sales screen so that leaving to check the stock and
 * coming back does not empty it; a reload does.
 */
@Injectable({ providedIn: 'root' })
export class CartStore {
  readonly lines = signal<CartLine[]>([]);
  /** «Cheque regalo»: the amount of each one being sold; its code is made as the ticket is. */
  readonly giftVouchers = signal<number[]>([]);
  /**
   * A product with an open price waiting for it: Ventas asks for it and then adds the product
   * (`addPriced`), wherever it was picked from.
   */
  readonly asking = signal<Product | null>(null);
  // The rest of the sale lives here too, so leaving Ventas and coming back keeps all of it.
  /** The ticket the customer brought, loaded from «Canjear», and the lines ticked to give back. */
  readonly ticket = signal<Ticket | null>(null);
  readonly choices = signal<Record<string, ReturnChoice>>({});
  /** A voucher that pays (part of) the sale. */
  readonly voucher = signal<AppliedVoucher | null>(null);
  /** «Factura»: the ticket is made out to this customer. */
  readonly customer = signal<TicketCustomer | null>(null);
  /** «Regalo»: a copy without prices is printed too. */
  readonly gift = signal(false);
  /**
   * «Rectificar» in Tickets: the loaded ticket is not exchanged but corrected, and the sale makes a
   * rectifying invoice of it (series R).
   */
  readonly rectifying = signal(false);
  /** Only while rectifying: the unit prices the cashier corrected, by product. */
  readonly prices = signal<Record<string, number>>({});
  /** «Cobrar» in the agenda: the ticket is noted on this appointment. */
  readonly appointment = signal<ChargedAppointment | null>(null);
  /** «Aparcar venta»: one sale waiting while the next customer pays. */
  readonly parked = signal<ParkedSale | null>(null);

  /** Adds units of a product; one with an open price waits for it, unless it is in the cart already. */
  add(product: Product, amount = 1): void {
    if (product.openPrice && !this.lines().some((line) => line.productId === product.id)) {
      this.asking.set(product);
      return;
    }
    this.lines.update((lines) => addToCart(lines, product, amount));
  }

  /** Adds the product that was waiting for its price. */
  addPriced(unitPriceCents: number): void {
    const product = this.asking();
    if (product) this.lines.update((lines) => addToCart(lines, product, 1, unitPriceCents));
    this.asking.set(null);
  }

  setPrice(productId: string, unitPriceCents: number): void {
    this.lines.update((lines) => setLinePrice(lines, productId, unitPriceCents));
  }

  addGiftVoucher(amountCents: number): void {
    this.giftVouchers.update((amounts) => [...amounts, amountCents]);
  }

  removeGiftVoucher(index: number): void {
    this.giftVouchers.update((amounts) => amounts.filter((_, i) => i !== index));
  }

  setQuantity(productId: string, quantity: number, max: number): void {
    this.lines.update((lines) => setQuantity(lines, productId, quantity, max));
  }

  remove(productId: string): void {
    this.lines.update((lines) => removeLine(lines, productId));
  }

  clear(): void {
    this.lines.set([]);
    this.giftVouchers.set([]);
    this.appointment.set(null);
    this.asking.set(null);
  }
}
