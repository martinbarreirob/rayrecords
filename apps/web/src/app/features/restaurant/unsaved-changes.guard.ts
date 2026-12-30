import type { CanDeactivateFn } from '@angular/router';

/** A screen that can hold changes not yet saved (the floor plan editor). */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
  /** Asks whether they may be lost. */
  askToLeave(): Promise<boolean>;
}

/** Asks before leaving a screen with unsaved changes. Closing the tab is for `beforeunload`. */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (component) =>
  !component?.hasUnsavedChanges() || component.askToLeave();
