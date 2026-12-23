import { Injectable, signal } from '@angular/core';
import type { IconName } from './tabler-icons.generated';

/** A link after the text of a notice: following it closes the notice. */
export interface NoticeAction {
  label: string;
  url: string;
  queryParams?: Record<string, string>;
}

export interface Notice {
  text: string;
  icon: IconName;
  action?: NoticeAction;
}

/**
 * Notices shown by the shell in its toast, so they outlive the screen or dialog that raised them: an
 * action that went through (`done`), or something from outside any screen (the HTTP interceptor, a
 * guard). A new notice replaces the one on screen and starts its count again.
 */
@Injectable({ providedIn: 'root' })
export class NoticeService {
  readonly current = signal<Notice | null>(null);

  show(text: string, icon: IconName = 'info-circle', action?: NoticeAction): void {
    this.current.set({ text, icon, ...(action && { action }) });
  }

  /** Confirms an action that went through: «Vale VL-ABC123 anulado.» */
  done(text: string): void {
    this.show(text, 'check');
  }

  clear(): void {
    this.current.set(null);
  }
}
