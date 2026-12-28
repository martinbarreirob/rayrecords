import { Component, computed, input, output } from '@angular/core';
import type { Extra, FieldDef, Item, List } from '@rayrecords/shared';
import { labelDot } from './label-logic';
import { FormsModule } from '@angular/forms';
import { CheckboxModule } from 'primeng/checkbox';
import { TableModule } from 'primeng/table';
import { formatField } from './field-format';
import { shortDate, todayLocal } from './board-logic';
import { FitViewport } from '../../core/ui/fit-viewport';
import { Icon } from '../../core/ui/icon';
import { RowMenu } from '../../core/ui/row-menu';
import { injectStacked } from '../../core/ui/viewport';

/** Room the title and the buttons of a row need, and the least of each of the other columns. */
const TITLE_WIDTH = 240;
const COLUMN_WIDTH = 86;

/**
 * List view: one row per item, one column per field of the list. `p-table` is used for column
 * sorting (`aria-sort` and keyboard already handled) and for scrolling inside its box: the table
 * never grows past the window, its rows scroll under a header that stays in place. Where the columns
 * do not fit, the fields go in a line under the title. Editing happens in the shared dialog
 * (`app-item-dialog`).
 */
@Component({
  selector: 'app-list-table',
  imports: [Icon, TableModule, CheckboxModule, FormsModule, RowMenu],
  hostDirectives: [FitViewport],
  host: { '[class.stacked]': 'stacked()' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/fit-viewport';

    :host {
      display: block;
    }

    .wrap {
      @include fit-viewport.capped(180px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: 0 0 var(--radius-container) var(--radius-container);
    }

    /* The labels stay while the rows scroll under them. */
    :host ::ng-deep .p-datatable-thead > tr > th {
      background: var(--bg);
    }

    /* Done: struck-through text; everything coloured (labels, link) turns neutral grey. */
    .done .title,
    .done td:not(.actions) {
      color: var(--muted);
    }

    .done .title {
      text-decoration: line-through;
    }

    .done .label-dot {
      --label: var(--label-grey);
    }

    .done .link-icon {
      color: var(--muted);
    }

    /* The table shrinks with its box and the rows scroll inside it. */
    p-table,
    :host ::ng-deep .p-datatable {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }

    :host ::ng-deep .p-datatable-table-container {
      min-height: 0;
      overscroll-behavior: contain;
    }

    .check-col {
      width: 44px;
    }

    .check {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      cursor: pointer;
    }

    .title {
      padding: 0;
      border: 0;
      background: none;
      color: var(--text);
      font-weight: 500;
      text-align: left;
      cursor: pointer;

      &:hover {
        color: var(--accent-text);
      }
    }

    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
    }

    .actions {
      white-space: nowrap;
      text-align: right;
    }

    .overdue {
      color: var(--danger);
    }

    /* Row data under the title: only where the extra columns do not fit. */
    .mmeta {
      display: none;
    }

    .empty-row {
      color: var(--muted);
      text-align: center;
    }

    :host(.stacked) {
      .col-opt {
        display: none;
      }

      .mmeta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-1) var(--space-2);
        margin-top: var(--space-1);
        color: var(--muted);
        font-size: var(--text-sm);
      }
    }

    @include bp.below(tablet) {
      .check {
        width: var(--touch-target);
        height: var(--touch-target);
      }

      .actions .btn {
        min-width: var(--touch-target);
        min-height: var(--touch-target);
      }

      /* A touch target taller than its line, without making the row taller. */
      .title {
        padding-block: 10px;
        margin-block: -10px;
      }

      :host ::ng-deep .p-datatable-tbody > tr > td {
        padding-block: calc(var(--space-3) + var(--pad-top))
          calc(var(--space-3) + var(--pad-bottom));
      }
    }
  `,
  template: `
    <div class="wrap">
      <p-table [value]="items()" [rowHover]="canHover" [scrollable]="true">
        <ng-template #header>
          <tr>
            <th class="check-col"><span class="sr-only">Hecho</span></th>
            <th pSortableColumn="title">Título <p-sorticon field="title" /></th>
            @for (field of list().fieldDefs; track field.key) {
              <th
                class="col-opt"
                [pSortableColumn]="'extra.' + field.key"
                [class.num]="field.type === 'number' || field.type === 'money'"
              >
                {{ field.label }} <p-sorticon [field]="'extra.' + field.key" />
              </th>
            }
            <th class="col-opt" pSortableColumn="dueDate">Fecha <p-sorticon field="dueDate" /></th>
            <th class="col-opt">Etiquetas</th>
            <th><span class="sr-only">Acciones</span></th>
          </tr>
        </ng-template>

        <ng-template #body let-item>
          <tr [class.done]="item.doneAt">
            <td class="check-col">
              <label class="check">
                <p-checkbox
                  [binary]="true"
                  [ariaLabel]="'Hecho: ' + item.title"
                  [ngModel]="!!item.doneAt"
                  (onChange)="toggle.emit({ item, done: $event.checked })"
                />
              </label>
            </td>
            <td>
              <button type="button" class="title" (click)="edit.emit(item)">
                {{ item.title }}
              </button>
              @if (item.url) {
                <a
                  class="link-icon"
                  [href]="item.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  [attr.aria-label]="'Abrir el enlace de ' + item.title"
                  [title]="item.url"
                >
                  <app-icon name="external-link" />
                </a>
              }
              <span class="mmeta">
                @if (item.dueDate) {
                  <span [class.overdue]="!item.doneAt && item.dueDate < today">
                    {{ date(item.dueDate) }}
                  </span>
                }
                @for (field of list().fieldDefs; track field.key) {
                  @if (show(field, item.extra); as value) {
                    <span>{{ value }}</span>
                  }
                }
                @for (tag of item.tags; track tag) {
                  <span class="tag-chip"><span [class]="dot(tag)"></span>{{ tag }}</span>
                }
              </span>
            </td>
            @for (field of list().fieldDefs; track field.key) {
              <td class="col-opt" [class.num]="field.type === 'number' || field.type === 'money'">
                @if (field.type === 'select' && show(field, item.extra); as value) {
                  <span [class]="'tag-chip'">{{ value }}</span>
                } @else {
                  {{ show(field, item.extra) }}
                }
              </td>
            }
            <td
              class="col-opt"
              [class.overdue]="!item.doneAt && item.dueDate && item.dueDate < today"
            >
              {{ item.dueDate ? date(item.dueDate) : '' }}
            </td>
            <td class="col-opt">
              <span class="tags">
                @for (tag of item.tags; track tag) {
                  <span class="tag-chip"><span [class]="dot(tag)"></span>{{ tag }}</span>
                }
              </span>
            </td>
            <td class="actions">
              <button
                type="button"
                class="btn ghost sm icon"
                aria-haspopup="menu"
                [attr.aria-label]="'Opciones: ' + item.title"
                (click)="openMenu($event, item, menu)"
              >
                <app-icon name="dots" />
              </button>
            </td>
          </tr>
        </ng-template>

        <ng-template #emptymessage>
          <tr>
            <td [attr.colspan]="list().fieldDefs.length + 5" class="empty-row">
              No hay elementos que mostrar.
            </td>
          </tr>
        </ng-template>
      </p-table>
    </div>

    <app-row-menu #menu />
  `,
})
export class ListTable {
  readonly list = input.required<List>();
  protected readonly dot = (tag: string) => labelDot(this.list().labels, tag);
  readonly items = input.required<Item[]>();

  readonly edit = output<Item>();
  readonly remove = output<Item>();
  readonly toggle = output<{ item: Item; done: boolean }>();

  /** Only the title has a column, with the date, the fields and the labels under it. */
  protected readonly stacked = injectStacked(
    () => TITLE_WIDTH + (this.list().fieldDefs.length + 2) * COLUMN_WIDTH,
  );

  protected readonly today = todayLocal();
  /** Row highlight only on devices with a cursor: on touch, `:hover` would stick. */
  protected readonly canHover =
    typeof matchMedia !== 'function' || !!matchMedia('(hover: hover)')?.matches;

  protected openMenu(event: Event, item: Item, menu: RowMenu): void {
    menu.toggle(event, [
      { label: 'Editar', icon: 'pencil', command: () => this.edit.emit(item) },
      {
        label: 'Borrar',
        icon: 'trash',
        styleClass: 'menu-danger',
        command: () => this.remove.emit(item),
      },
    ]);
  }

  protected show(def: FieldDef, extra: Extra): string {
    return formatField(def, extra[def.key]);
  }

  protected readonly date = shortDate;
}
