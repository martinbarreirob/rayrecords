import { Component, computed, input } from '@angular/core';
import { type Disc, discOf } from '../../../core/ui/disc';
import { Icon } from '../../../core/ui/icon';
import {
  DEFAULT_MANUFACTURER_COLOR,
  DEFAULT_MANUFACTURER_TEXT_COLOR,
  manufacturerInitials,
} from '@rayrecords/shared';

/**
 * A manufacturer in short: its initials on its own colored disc ("Bijusol" is BI); with no name,
 * a dash on a plain one for "Sin proveedor". The name next to it is what screen readers read,
 * so the disc itself is hidden from them. It is round like `<app-category-badge>`.
 */
@Component({
  selector: 'app-supplier-avatar',
  imports: [Icon],
  host: {
    'aria-hidden': 'true',
    '[class]': "'size-' + size()",
    '[style.background]': 'disc().background',
    '[style.color]': 'disc().color',
  },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      font-weight: 700;
      letter-spacing: 0.02em;
      line-height: 1;
      user-select: none;
    }

    /* Next to a name in a field or a list line, where a bigger one would make it taller. */
    :host(.size-xs) {
      width: 20px;
      height: 20px;
      font-size: var(--text-2xs);
    }

    :host(.size-sm) {
      width: 32px;
      height: 32px;
      font-size: var(--text-xs);
    }

    :host(.size-md) {
      width: 40px;
      height: 40px;
      font-size: var(--text-sm);
    }

    :host(.size-lg) {
      width: 56px;
      height: 56px;
      font-size: var(--text-xl);
    }
  `,
  template: `
    @if (name() === null) {
      <app-icon name="minus" />
    } @else {
      {{ initials() }}
    }
  `,
})
export class SupplierAvatar {
  /** `null` for a purchase bought from nobody in particular. */
  readonly name = input.required<string | null>();
  readonly color = input<string | undefined>();
  readonly textColor = input<string | undefined>();
  readonly size = input<'xs' | 'sm' | 'md' | 'lg'>('md');

  protected readonly initials = computed(() => manufacturerInitials(this.name() ?? ''));
  protected readonly disc = computed<Disc>(() =>
    this.name() === null
      ? { background: 'var(--control)', color: 'var(--muted)' }
      : discOf(
          this.color() ?? DEFAULT_MANUFACTURER_COLOR,
          this.textColor() ?? DEFAULT_MANUFACTURER_TEXT_COLOR,
        ),
  );
}
