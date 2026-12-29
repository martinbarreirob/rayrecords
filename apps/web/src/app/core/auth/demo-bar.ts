import { Component, computed, effect, inject, signal } from '@angular/core';
import { Icon } from '../ui/icon';
import { AuthStore } from './auth.store';

const EVERY_MS = 10_000;

/**
 * The strip across the top of the window during a demo opened with a link: how long is left and the
 * way out. The server closes the session; once the time is up this only asks it, so a clock that is
 * wrong on this device neither cuts the visit short nor makes it longer.
 */
@Component({
  selector: 'app-demo-bar',
  imports: [Icon],
  styles: `
    @use './strip';
    @use '../ui/breakpoints' as bp;

    @include strip.strip;

    /* One line on a phone: what it is, how long is left and the way out. */
    @include bp.below(tablet) {
      .inner,
      .text {
        flex-wrap: nowrap;
      }

      .more,
      .text app-icon {
        display: none;
      }

      .back {
        flex: none;
      }
    }
  `,
  template: `
    <div class="inner">
      <span class="text">
        <app-icon name="clock" />
        <strong>Demostración</strong>
        <span class="more">Puedes probarlo todo: los datos son de ejemplo.</span>
        <span class="badge num">{{ left() }}</span>
      </span>
      <button type="button" class="btn sm back" [disabled]="leaving()" (click)="leave()">
        <app-icon name="logout" />
        Salir
      </button>
    </div>
  `,
})
export class DemoBar {
  private readonly auth = inject(AuthStore);

  private readonly now = signal(Date.now());
  private readonly minutes = computed(() => {
    const end = this.auth.demoEndsAt();
    return end ? Math.ceil((Date.parse(end) - this.now()) / 60_000) : 0;
  });
  protected readonly left = computed(() => {
    const minutes = this.minutes();
    if (minutes < 1) return 'Terminando…';
    return minutes === 1 ? 'Queda 1 minuto' : `Quedan ${minutes} minutos`;
  });
  protected readonly leaving = signal(false);

  constructor() {
    effect((onCleanup) => {
      const timer = setInterval(() => {
        this.now.set(Date.now());
        if (this.minutes() < 1) this.auth.recheck().subscribe();
      }, EVERY_MS);
      onCleanup(() => clearInterval(timer));
    });
  }

  protected leave(): void {
    this.leaving.set(true);
    this.auth.logout().subscribe();
  }
}
