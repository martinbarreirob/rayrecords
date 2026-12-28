import { Component, computed, input } from '@angular/core';
import { Dropdown } from '../dropdown';
import { Icon } from '../icon';
import type { TableModel } from './table-model';

/**
 * The button of a toolbar that chooses which columns of a main table are shown, and puts its order,
 * columns and widths back as they were. The menu stays open while columns are ticked. On a phone
 * the rows are not made of columns, so there is no button.
 */
@Component({
  selector: 'app-table-columns',
  imports: [Dropdown, Icon],
  styles: `
    @use '../breakpoints' as bp;

    :host {
      display: inline-flex;
    }

    .check {
      margin-left: auto;
      color: var(--accent-text);
      --icon-stroke: 2.25;
    }

    [aria-checked='false'] .check {
      visibility: hidden;
    }

    @include bp.below(tablet) {
      :host {
        display: none;
      }
    }
  `,
  template: `
    <app-dropdown label="Columnas" buttonClass="btn icon" align="end">
      <app-icon trigger name="columns-3" />
      <div panel class="dd-menu" role="menu" aria-label="Columnas">
        @for (column of choices(); track column.id) {
          <button
            type="button"
            class="dd-opt"
            role="menuitemcheckbox"
            [attr.aria-checked]="table().isVisible(column.id)"
            [disabled]="!table().canToggle(column.id)"
            (click)="table().toggleColumn(column.id)"
          >
            {{ column.label }}
            <app-icon class="check" name="check" />
          </button>
        }
        <button
          type="button"
          class="dd-opt dd-group"
          role="menuitem"
          data-pick
          [disabled]="!table().customised()"
          (click)="table().reset()"
        >
          Restablecer
        </button>
      </div>
    </app-dropdown>
  `,
})
export class TableColumns<Row> {
  readonly table = input.required<TableModel<Row>>();

  protected readonly choices = computed(() =>
    this.table().columns.filter(({ hideable }) => hideable !== false),
  );
}
