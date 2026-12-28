import { Component, input, model, output } from '@angular/core';
import { DialogModule } from 'primeng/dialog';
import { SideMenu, type SideMenuSection } from './side-menu';

/**
 * A dialog with a menu on the left and the selected section on the right. The host projects the
 * section itself (`@switch` on `active`) and, optionally, the footer with `[dialogFooter]` (a
 * single element that lays itself out).
 * On a phone it fills the screen and the menu becomes a strip of tabs above the section.
 * While `locked` the dialog does not close with a click outside or Escape.
 */
@Component({
  selector: 'app-side-menu-dialog',
  imports: [DialogModule, SideMenu],
  styles: `
    @use './breakpoints' as bp;

    .split {
      display: grid;
      grid-template-columns: 190px minmax(0, 1fr);
      gap: var(--space-5);
      align-items: start;
      min-height: 320px;
    }

    .section {
      min-width: 0;
      padding-left: var(--space-5);
      border-left: 1px solid var(--line);
    }

    @include bp.below(tablet) {
      .split {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-4);
        min-height: 0;
      }

      /* In one row if they fit, or else in two: none is left out of sight. */
      app-side-menu {
        --entry-gap: 6px;
        --entry-pad: 10px;

        gap: var(--space-1);
        white-space: nowrap;
      }

      .section {
        padding-left: 0;
        border-left: 0;
      }

      :host ::ng-deep .side-menu-dialog .input,
      :host ::ng-deep .side-menu-dialog .btn {
        font-size: max(16px, var(--text-base));
      }
    }
  `,
  template: `
    <p-dialog
      [header]="header()"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [closeOnEscape]="!locked()"
      [dismissableMask]="!locked()"
      [style]="{ width: 'min(760px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
      styleClass="side-menu-dialog fill-phone"
    >
      <div class="split">
        <app-side-menu aria-label="Secciones" [sections]="sections()" [(active)]="active" />
        <div class="section">
          <ng-content />
        </div>
      </div>

      @if (hasFooter()) {
        <ng-template #footer>
          <ng-content select="[dialogFooter]" />
        </ng-template>
      }
    </p-dialog>
  `,
})
export class SideMenuDialog<Id extends string = string> {
  readonly header = input.required<string>();
  readonly open = input(false);
  readonly sections = input.required<readonly SideMenuSection<Id>[]>();
  /** Id of the section on screen. */
  readonly active = model.required<Id>();
  /** No closing by a click outside or Escape (unsaved changes). */
  readonly locked = input(false);
  /** The host projects a `[dialogFooter]`. */
  readonly hasFooter = input(false);

  /** The dialog asked to close (the X, Escape or a click outside). */
  readonly closed = output<void>();
}
