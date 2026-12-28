import { Component, computed, input } from '@angular/core';
import { Icon } from '../icon';
import type { TableColumn, TableModel } from './table-model';

const ICONS = { asc: 'sort-ascending', desc: 'sort-descending' } as const;

/**
 * The label of a column that sorts, with the mark of its order: what the headers of `app-data-table`
 * have, for a list drawn by its own screen too. The `aria-sort` goes on its `th`
 * (`table.ariaSort(column)`).
 */
@Component({
  selector: 'app-sort-button',
  imports: [Icon],
  styles: `
    :host {
      display: contents;
    }

    .sort {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      max-width: 100%;
      height: 28px;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;

      app-icon {
        flex: none;
        color: var(--faint);
        font-size: 14px;
        --icon-stroke: 2.25;
      }

      &:hover,
      &.on {
        color: var(--text);
      }

      &.on {
        font-weight: 600;

        app-icon {
          color: var(--accent-text);
        }
      }

      &:focus-visible {
        border-radius: var(--radius-xs);
        outline-offset: -2px;
      }
    }

    .sort-label {
      overflow: hidden;
      text-overflow: ellipsis;
    }
  `,
  template: `
    <button
      type="button"
      class="sort"
      [class.on]="direction()"
      (click)="table().toggleSort(column().id)"
    >
      <span class="sort-label">{{ column().label }}</span>
      <app-icon [name]="icon()" />
    </button>
  `,
})
export class SortButton<Row> {
  readonly table = input.required<TableModel<Row>>();
  readonly column = input.required<TableColumn<Row>>();

  protected readonly direction = computed(() => this.table().directionOf(this.column()));
  protected readonly icon = computed(() => {
    const direction = this.direction();
    return direction ? ICONS[direction] : 'arrows-sort';
  });
}
