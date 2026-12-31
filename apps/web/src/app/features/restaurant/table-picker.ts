import { Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { tableSetKey } from '@rayrecords/shared';
import { SelectModule } from 'primeng/select';
import { tableChoiceLabel, type TableChoice } from './reservations-logic';
import { prefersNativePickers } from '../../core/ui/native-pickers';

/**
 * Picks the table (or tables pushed together) of a reservation by hand, without dragging: each
 * option says its covers and whether it is free at that time. «Sin mesa» leaves it to the planner.
 * The API still checks the choice (a busy table or a party out of its covers is explained there).
 */
@Component({
  selector: 'app-table-picker',
  host: { class: 'is-pick' },
  imports: [FormsModule, SelectModule],
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    p-select {
      width: 100%;
    }
  `,
  template: `
    <p-select
      [options]="options()"
      optionLabel="label"
      optionValue="value"
      [ngModel]="selected()"
      (ngModelChange)="pick($event)"
      [ngModelOptions]="{ standalone: true }"
      [ariaLabelledBy]="labelledBy()"
      [filter]="options().length > 8"
      [autofocusFilter]="focusSearch"
      filterBy="label"
      appendTo="body"
      styleClass="w-full"
    />
  `,
})
export class TablePicker {
  protected readonly focusSearch = !prefersNativePickers();

  readonly choices = input.required<readonly TableChoice[]>();
  /** The tables chosen now (empty: none). */
  readonly value = input<readonly string[]>([]);
  /** Id of the label that names the field. */
  readonly labelledBy = input.required<string>();
  /** The text of the «no table» option. */
  readonly noneLabel = input('Sin mesa: la da el planificador');

  readonly valueChange = output<string[]>();

  protected readonly selected = computed(() =>
    this.value().length ? tableSetKey(this.value()) : '',
  );

  protected readonly options = computed(() => {
    const choices = this.choices();
    const current = this.selected();
    const options = [
      { value: '', label: this.noneLabel() },
      ...choices.map((c) => ({ value: c.key, label: tableChoiceLabel(c) })),
    ];
    // Tables no longer offered (a combination turned off) still show while chosen.
    if (current && !choices.some((c) => c.key === current)) {
      options.push({ value: current, label: `Mesa ${current}` });
    }
    return options;
  });

  protected pick(key: string | null): void {
    if (!key) {
      this.valueChange.emit([]);
      return;
    }
    const choice = this.choices().find((c) => c.key === key);
    this.valueChange.emit(choice ? [...choice.tableIds] : [...this.value()]);
  }
}
