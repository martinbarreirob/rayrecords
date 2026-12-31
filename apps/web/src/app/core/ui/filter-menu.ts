import { NgTemplateOutlet } from '@angular/common';
import { Component, input, output, signal } from '@angular/core';
import { BottomSheet, type SheetState } from './bottom-sheet';
import { Dropdown } from './dropdown';
import { Icon } from './icon';
import { injectIsPhone } from './viewport';

/**
 * The «Filtros» button of a list, with how many are on, and the filters in a menu that floats under
 * it (a bottom sheet on a phone): opening them never moves the list. What changes in it applies at
 * once.
 *
 *   <app-filter-menu [count]="filterCount()" (cleared)="clearFilters()">
 *     <div class="field">…</div>
 *     <div class="field wide">…</div>
 *   </app-filter-menu>
 *
 * The fields go in two columns (global `.filter-fields`); a `wide` one takes a row of its own, under
 * a hairline.
 */
@Component({
  selector: 'app-filter-menu',
  imports: [NgTemplateOutlet, BottomSheet, Dropdown, Icon],
  styles: `
    @use './breakpoints' as bp;

    :host {
      display: inline-flex;
      flex: none;
    }

    .panel {
      /* As wide as its fields ask for. */
      width: max-content;
      max-width: calc(100vw - 16px);
    }

    .foot {
      display: flex;
      justify-content: flex-end;
      margin: 0 var(--card-pad);
      padding: var(--space-3) 0;
      border-top: 1px solid var(--line);
    }

    .body {
      overflow: hidden auto;
      overscroll-behavior: contain;
      padding-bottom: var(--foot-gap);

      .filter-fields,
      .foot {
        padding-bottom: 0;
      }

      .foot {
        margin-top: var(--card-pad);
      }
    }

    .count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      border-radius: var(--radius-pill);
      background: var(--accent);
      color: var(--on-accent);
      font-size: var(--text-xs);
      font-weight: 600;
    }

    .toggle {
      position: relative;

      .count {
        position: absolute;
        top: -4px;
        right: -4px;
      }
    }
  `,
  template: `
    <ng-template #fields>
      <div class="filter-fields field-rows"><ng-content /></div>
      @if (count()) {
        <div class="foot">
          <button type="button" class="btn" (click)="cleared.emit()">Quitar filtros</button>
        </div>
      }
    </ng-template>

    @if (phone()) {
      <button
        type="button"
        class="btn icon toggle"
        aria-haspopup="dialog"
        [attr.aria-label]="
          count() ? 'Filtros, ' + count() + (count() === 1 ? ' puesto' : ' puestos') : 'Filtros'
        "
        [attr.aria-expanded]="sheet() !== 'closed'"
        (click)="sheet.set('expanded')"
      >
        <app-icon name="adjustments-horizontal" />
        @if (count(); as count) {
          <span class="count" aria-hidden="true">{{ count }}</span>
        }
      </button>
      <app-bottom-sheet
        label="Filtros"
        heading="Filtros"
        bare
        [collapsible]="false"
        [(state)]="sheet"
      >
        <div class="body"><ng-container *ngTemplateOutlet="fields" /></div>
      </app-bottom-sheet>
    } @else {
      <app-dropdown buttonClass="btn" popup="dialog" popupLabel="Filtros">
        <ng-container trigger>
          <app-icon name="adjustments-horizontal" />
          Filtros
          @if (count(); as count) {
            <span class="count">{{ count }}</span>
          }
        </ng-container>
        <div panel class="panel"><ng-container *ngTemplateOutlet="fields" /></div>
      </app-dropdown>
    }
  `,
})
export class FilterMenu {
  /** How many filters are on. */
  readonly count = input(0);
  /** «Quitar filtros» was pressed. */
  readonly cleared = output<void>();

  protected readonly phone = injectIsPhone();
  protected readonly sheet = signal<SheetState>('closed');
}
