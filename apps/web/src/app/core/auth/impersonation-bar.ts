import { Component, computed, effect, inject, signal } from '@angular/core';
import { formatClock } from '../format';
import { Icon } from '../ui/icon';
import { shownName } from '../user-name';
import { AuthStore } from './auth.store';

/**
 * The strip across the top of the window while an admin views the app as another user: whose app it
 * is, whether changes are allowed, until when, and the way back. When its time runs out it ends the
 * view by itself, so the admin is not left on screens that the next request would refuse.
 */
@Component({
  selector: 'app-impersonation-bar',
  imports: [Icon],
  styles: `
    @use '../ui/breakpoints' as bp;

    :host {
      display: block;
      flex: none;
      background: var(--warning-soft);
      color: var(--text);
    }

    .inner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-3);
      padding: 6px 20px;
      font-size: var(--text-sm);
    }

    .text {
      display: inline-flex;
      flex: 1 1 auto;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-2);
      min-width: 0;
    }

    .text app-icon {
      color: var(--warning);
    }

    strong {
      overflow-wrap: anywhere;
    }

    .muted {
      color: var(--muted);
    }

    /* The template drops the space between elements. */
    .handle {
      margin-left: var(--space-1);
    }

    .badge {
      white-space: nowrap;
    }

    .back {
      flex: none;
    }

    @include bp.below(tablet) {
      .inner {
        padding: var(--space-2) var(--space-3);
      }

      .back {
        flex: 1 1 auto;
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    @if (auth.impersonation(); as view) {
      <div class="inner" role="status">
        <span class="text">
          <app-icon name="eye" />
          <span
            >Estás viendo la app como <strong>{{ name() }}</strong>
            <span class="muted handle">&#64;{{ auth.user()?.username }}</span></span
          >
          <span class="badge" [class.danger]="view.allowWrites">{{
            view.allowWrites ? 'Cambios permitidos' : 'Solo lectura'
          }}</span>
          <span class="muted">hasta las {{ until() }}</span>
        </span>
        <button type="button" class="btn sm back" [disabled]="leaving()" (click)="leave()">
          <app-icon name="arrow-back-up" />
          Volver a mi cuenta
        </button>
      </div>
    }
  `,
})
export class ImpersonationBar {
  protected readonly auth = inject(AuthStore);

  protected readonly leaving = signal(false);
  protected readonly name = computed(() => {
    const user = this.auth.user();
    return user ? shownName(user) : '';
  });
  protected readonly until = computed(() => {
    const view = this.auth.impersonation();
    return view ? formatClock(view.expiresAt) : '';
  });

  constructor() {
    // At its end the view closes by itself (the server ends it at that moment too).
    effect((onCleanup) => {
      const view = this.auth.impersonation();
      if (!view) return;
      const left = Math.max(0, Date.parse(view.expiresAt) - Date.now());
      const timer = setTimeout(() => this.leave(), left);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected leave(): void {
    if (this.leaving()) return;
    this.leaving.set(true);
    // A failure is told by the store; the button can be pressed again.
    this.auth.stopImpersonation().subscribe({ error: () => this.leaving.set(false) });
  }
}
