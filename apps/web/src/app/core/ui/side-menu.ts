import { Component, input, model } from '@angular/core';
import { Icon } from './icon';
import type { IconName } from './tabler-icons.generated';

/** One entry of the menu. */
export interface SideMenuSection<Id extends string = string> {
  id: Id;
  label: string;
  icon: IconName;
  /** Destructive section: its entry is drawn in the danger tone. */
  danger?: boolean;
  /** A rule above it sets it apart from the entries before (in a column, not on a phone). */
  divider?: boolean;
}

/**
 * The sections of a screen or a dialog, in a column at the left of the one on screen; on a phone
 * they flow in rows above it. The host names it with `aria-label` and, as the element itself is the
 * flex box, says there what it does otherwise (gap, weight, how it wraps). `--entry-gap`,
 * `--entry-pad`, `--entry-bg`, `--entry-icon` and `--entry-icon-display` reach inside the entries.
 */
@Component({
  selector: 'app-side-menu',
  imports: [Icon],
  host: { role: 'navigation' },
  styles: `
    @use './breakpoints' as bp;

    :host {
      display: flex;
      flex-direction: column;
      gap: 2px;
      align-self: start;

      @include bp.below(tablet) {
        flex-flow: row wrap;
      }
    }

    button {
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--entry-gap, var(--space-3));
      min-height: var(--control-height);
      padding: 0 var(--entry-pad, var(--space-4));
      border: 0;
      border-radius: var(--radius-pill);
      background: var(--entry-bg, transparent);
      text-align: left;
      cursor: pointer;

      &:hover {
        background: var(--control);
      }

      &.danger {
        color: var(--danger);
      }

      &[aria-current] {
        background: var(--accent);
        color: var(--on-accent);
        font-weight: 600;
      }

      &:not([aria-current]) app-icon {
        color: var(--entry-icon, inherit);
      }
    }

    app-icon {
      display: var(--entry-icon-display, block);
      flex: none;
      font-size: 18px;
    }

    hr {
      width: 100%;
      margin: var(--space-3) 0;
      border: 0;
      border-top: 1px solid var(--line);

      @include bp.below(tablet) {
        display: none;
      }
    }
  `,
  template: `
    @for (section of sections(); track section.id) {
      @if (section.divider) {
        <hr />
      }
      <button
        type="button"
        [class.danger]="section.danger"
        [attr.aria-current]="section.id === active() ? 'true' : null"
        [attr.data-section]="section.id"
        (click)="active.set(section.id)"
      >
        <app-icon [name]="section.icon" />
        {{ section.label }}
      </button>
    }
  `,
})
export class SideMenu<Id extends string = string> {
  readonly sections = input.required<readonly SideMenuSection<Id>[]>();
  /** Id of the section on screen. */
  readonly active = model.required<Id>();
}
