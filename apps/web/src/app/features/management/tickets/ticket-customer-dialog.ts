import { Component, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { TicketCustomer } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { InfoTip } from '../../../core/ui/info-tip';

const EMPTY: TicketCustomer = { name: '', taxId: '', address: '' };

/**
 * Asks for the customer of a ticket when they want an invoice: name, tax id and address, the three
 * things that turn the receipt into a qualified simplified invoice. It only collects and checks
 * them: the host saves (a new sale in Ventas, an existing ticket in Tickets) and reports back
 * through `saving` and `error`.
 */
@Component({
  selector: 'app-ticket-customer-dialog',
  imports: [DialogModule, FormsModule, InfoTip],
  styles: `
    form {
      display: grid;
      gap: var(--space-4);
    }

    /* No wider than its text: hovering it shows the info tip, hovering the field does not. */
    .label-row {
      display: flex;
      align-self: flex-start;
      align-items: center;
      gap: var(--space-1);
    }

    .remove {
      margin-right: auto;
    }
  `,
  template: `
    <p-dialog
      header="Datos para la factura"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(480px, 94vw)' }"
    >
      <form id="ticket-customer-form" novalidate (submit)="submit($event)">
        <p class="muted">
          Con estos datos el ticket vale como factura simplificada a nombre del cliente, con el IVA
          desglosado.
        </p>
        <label class="field">
          <span class="label-row">Nombre o razón social</span>
          <input
            id="ticket-customer-name"
            class="input"
            type="text"
            name="name"
            autocomplete="off"
            maxlength="120"
            [attr.aria-invalid]="invalid() === 'name' ? 'true' : null"
            [ngModel]="draft().name"
            (ngModelChange)="patch('name', $event)"
          />
        </label>
        <label class="field">
          <span class="label-row">
            NIF / CIF
            <app-info-tip
              class="start"
              label="NIF o CIF"
              text="El número de identificación fiscal del cliente: el DNI con su letra para una persona o el CIF de una empresa."
            />
          </span>
          <input
            id="ticket-customer-taxId"
            class="input"
            type="text"
            name="taxId"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            maxlength="32"
            [attr.aria-invalid]="invalid() === 'taxId' ? 'true' : null"
            [ngModel]="draft().taxId"
            (ngModelChange)="patch('taxId', $event)"
          />
        </label>
        <label class="field">
          <span class="label-row">Domicilio</span>
          <input
            id="ticket-customer-address"
            class="input"
            type="text"
            name="address"
            autocomplete="off"
            maxlength="200"
            placeholder="Calle, número, código postal y localidad"
            [attr.aria-invalid]="invalid() === 'address' ? 'true' : null"
            [ngModel]="draft().address"
            (ngModelChange)="patch('address', $event)"
          />
        </label>
      </form>

      <ng-template #footer>
        <div class="dialog-foot">
          @if (message() || error(); as text) {
            <p class="alert" role="alert">{{ text }}</p>
          }
          @if (removable()) {
            <button
              type="button"
              class="btn ghost remove"
              [disabled]="saving()"
              (click)="removed.emit()"
            >
              Quitar datos
            </button>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="submit"
            form="ticket-customer-form"
            class="btn primary"
            [disabled]="saving()"
          >
            {{ confirmLabel() }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class TicketCustomerDialog {
  readonly open = input(false);
  /** The customer the ticket already has, to edit; `null` starts empty. */
  readonly customer = input<TicketCustomer | null>(null);
  readonly confirmLabel = input('Guardar');
  /** Shows "Quitar datos": the ticket has a customer that can be taken off. */
  readonly removable = input(false);
  /** The host is saving: the buttons wait. */
  readonly saving = input(false);
  /** What went wrong when the host saved. */
  readonly error = input('');

  readonly confirmed = output<TicketCustomer>();
  readonly removed = output<void>();
  readonly closed = output<void>();

  protected readonly draft = signal<TicketCustomer>(EMPTY);
  protected readonly invalid = signal<keyof TicketCustomer | null>(null);
  protected readonly message = signal('');

  constructor() {
    // Every opening starts from the ticket's customer.
    effect(() => {
      if (!this.open()) return;
      this.draft.set(this.customer() ?? EMPTY);
      this.invalid.set(null);
      this.message.set('');
    });
  }

  protected patch(key: keyof TicketCustomer, value: string): void {
    this.draft.update((draft) => ({ ...draft, [key]: value ?? '' }));
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const draft = this.draft();
    const customer: TicketCustomer = {
      name: draft.name.trim(),
      taxId: draft.taxId.trim().toUpperCase(),
      address: draft.address.trim(),
    };
    const missing = (['name', 'taxId', 'address'] as const).find((key) => !customer[key]);
    if (missing) {
      this.invalid.set(missing);
      this.message.set(MISSING[missing]);
      document.getElementById(`ticket-customer-${missing}`)?.focus();
      return;
    }
    this.invalid.set(null);
    this.message.set('');
    this.confirmed.emit(customer);
  }
}

const MISSING: Record<keyof TicketCustomer, string> = {
  name: 'Escribe el nombre o la razón social del cliente',
  taxId: 'Escribe el NIF o CIF del cliente',
  address: 'Escribe el domicilio del cliente',
};
