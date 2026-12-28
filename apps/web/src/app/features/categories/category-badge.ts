import { Component, computed, input } from '@angular/core';
import { discOf } from '../../core/ui/disc';
import { Icon } from '../../core/ui/icon';
import type { IconName } from '../../core/ui/tabler-icons.generated';

/** What the badge needs of a category: also a draft that is not saved yet. */
export interface CategoryLook {
  icon: IconName;
  color: string;
  iconColor: string;
}

/**
 * A category's mark: its icon on a disc of its color (`discOf`). Decorative: the category name
 * always goes next to it.
 */
@Component({
  selector: 'app-category-badge',
  imports: [Icon],
  host: {
    'aria-hidden': 'true',
    '[class]': 'size()',
    '[style.background-color]': 'disc().background',
    '[style.color]': 'disc().color',
  },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      font-size: 17px;
      vertical-align: middle;
    }

    /* Inside a table row or a list line, where 28 px would make the row taller. */
    :host(.xs) {
      width: 20px;
      height: 20px;
      font-size: 13px;
    }

    :host(.md) {
      width: 32px;
      height: 32px;
      font-size: 19px;
    }

    /* As tall as a two-line heading (a title and a small line under it). */
    :host(.xl) {
      width: 44px;
      height: 44px;
      font-size: 26px;
    }

    :host(.lg) {
      width: 56px;
      height: 56px;
      font-size: 32px;
    }
  `,
  template: `<app-icon [name]="look().icon" />`,
})
export class CategoryBadge {
  readonly look = input.required<CategoryLook>();
  readonly size = input<'xs' | 'sm' | 'md' | 'xl' | 'lg'>('sm');

  protected readonly disc = computed(() => discOf(this.look().color, this.look().iconColor));
}
