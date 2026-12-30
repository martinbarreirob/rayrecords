import { Component, input, model, output } from '@angular/core';
import { SideMenu, type SideMenuSection } from './side-menu';
import { CardModal } from './card-modal';

/**
 * A dialog with a menu on the left and the selected section on the right. The host projects the
 * section itself (`@switch` on `active`) and says what saves it. On a phone it is a sheet and the menu
 * becomes a strip of tabs above the section. While `locked` (unsaved changes) it asks before closing.
 */
@Component({
  selector: 'app-side-menu-dialog',
  imports: [CardModal, SideMenu],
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
    }
  `,
  template: `
    <app-card-modal
      [heading]="header()"
      [open]="open()"
      [width]="760"
      [guarded]="locked()"
      [error]="error()"
      [saveLabel]="saveLabel()"
      [saveDisabled]="saveDisabled()"
      [cancelLabel]="locked() ? 'Cancelar' : 'Cerrar'"
      (confirmed)="confirmed.emit()"
      (closed)="closed.emit()"
    >
      <div class="split">
        <app-side-menu aria-label="Secciones" [sections]="sections()" [(active)]="active" />
        <div class="section">
          <ng-content />
        </div>
      </div>
    </app-card-modal>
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
  /** The button that saves, as in `app-card-modal`. */
  readonly saveLabel = input('');
  readonly saveDisabled = input(false);
  readonly error = input('');
  readonly confirmed = output<void>();

  /** The dialog asked to close (the X, Escape or a click outside). */
  readonly closed = output<void>();
}
