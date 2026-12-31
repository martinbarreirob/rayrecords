import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { tableSetKey, type Reservation } from '@rayrecords/shared';
import { partyLabel, type TableChoice } from './reservations-logic';
import { TablePicker } from './table-picker';
import { CardModal } from '../../core/ui/card-modal';

/**
 * «Asignar mesa»: gives a reservation a table (or tables pushed together) by hand from a list, the
 * keyboard and touch alternative to dragging it onto the plan. The page sends the change, so a busy
 * table or a party out of its covers is explained there as for a drop.
 */
@Component({
  selector: 'app-assign-table-dialog',
  imports: [CardModal, TablePicker],
  styles: `
    .muted {
      margin-bottom: var(--space-4);
    }
  `,
  template: `
    <app-card-modal
      [heading]="'Asignar mesa a ' + (reservation()?.name ?? '')"
      [open]="open()"
      [width]="480"
      saveLabel="Asignar"
      [saveDisabled]="!changed()"
      saveWide
      (confirmed)="assign.emit(tableIds())"
      (closed)="closed.emit()"
    >
      @if (reservation(); as r) {
        <p class="muted">{{ r.time }} · {{ party(r.partySize) }}</p>
        <div class="field-rows">
          <div class="field">
            <label id="assign-table">Mesa</label>
            <app-table-picker
              labelledBy="assign-table"
              noneLabel="Sin mesa: la asigna el planificador"
              [choices]="choices()"
              [value]="tableIds()"
              (valueChange)="tableIds.set($event)"
            />
            <span class="hint"
              >Una mesa elegida a mano queda fijada: el planificador no la mueve.</span
            >
          </div>
        </div>
      }
    </app-card-modal>
  `,
})
export class AssignTableDialog {
  readonly open = input(false);
  readonly reservation = input<Reservation | null>(null);
  readonly choices = input.required<readonly TableChoice[]>();

  readonly assign = output<string[]>();
  readonly closed = output<void>();

  protected readonly tableIds = signal<string[]>([]);
  protected readonly party = partyLabel;
  protected readonly changed = computed(
    () => tableSetKey(this.tableIds()) !== tableSetKey(this.reservation()?.tableIds ?? []),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const tables = this.reservation()?.tableIds ?? [];
      untracked(() => this.tableIds.set([...tables]));
    });
  }
}
