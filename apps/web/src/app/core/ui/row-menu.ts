import { Component, signal, viewChild } from '@angular/core';
import type { MenuItem } from 'primeng/api';
import { Menu } from 'primeng/menu';
import { Icon } from './icon';

/**
 * The options menu of the rows of a list: a single one for all of them, filled when it opens. The
 * `icon` of an option is a name of `app-icon`; `styleClass: 'menu-danger'` marks a destructive one.
 */
@Component({
  selector: 'app-row-menu',
  imports: [Icon, Menu],
  template: `
    <p-menu [model]="items()" [popup]="true" appendTo="body">
      <ng-template #item let-item>
        <a class="p-menu-item-link" role="menuitem" tabindex="-1">
          <app-icon class="p-menu-item-icon" [name]="$any(item.icon)" />
          <span class="p-menu-item-label">{{ item.label }}</span>
        </a>
      </ng-template>
    </p-menu>
  `,
})
export class RowMenu {
  private readonly menu = viewChild.required(Menu);
  protected readonly items = signal<MenuItem[]>([]);

  /** Opens under the button of the row that was pressed; the same button closes it. */
  toggle(event: Event, items: MenuItem[]): void {
    this.items.set(items);
    this.menu().toggle(event);
  }
}
