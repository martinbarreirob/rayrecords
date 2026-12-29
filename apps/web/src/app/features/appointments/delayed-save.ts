import { DestroyRef, inject } from '@angular/core';

/** How long after the last change something that saves by itself is saved. */
const SAVE_MS = 400;

export interface DelayedSave {
  /** Saves a moment after the last call. */
  later: () => void;
  /** Whatever was waiting is not saved. */
  forget: () => void;
}

/** For what saves by itself as it changes. Closed with a change still waiting, it is saved then. */
export function injectDelayedSave(save: () => void): DelayedSave {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const forget = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const run = () => {
    forget();
    save();
  };
  inject(DestroyRef).onDestroy(() => timer !== undefined && run());
  return {
    forget,
    later: () => {
      forget();
      timer = setTimeout(run, SAVE_MS);
    },
  };
}
