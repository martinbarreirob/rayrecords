import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DEMO_SESSION_MINUTES } from '@rayrecords/shared';
import { apiErrorCode } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { shownName } from '../../core/user-name';

type DemoState = 'entering' | 'signed-in' | 'ended' | 'refused' | 'failed';

/**
 * The public page of a demo link (`/demostracion?token=`): it enters by itself. Only somebody with an
 * account open in this browser is asked first, as they would be signed out of it. Without a link it is
 * where a demo ends.
 */
@Component({
  selector: 'app-demo-page',
  imports: [RouterLink],
  styles: `
    @use './door';

    @include door.page;
    @include door.card;

    p {
      margin: 0;
    }

    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
  template: `
    <div class="door">
      <p class="brand" aria-hidden="true">
        <img src="logo.svg" alt="" width="40" height="40" />RayRecords
      </p>

      <section class="card" aria-labelledby="demo-title">
        @switch (state()) {
          @case ('entering') {
            <h1 id="demo-title">Abriendo la demostración…</h1>
            <p class="muted" role="status">Un momento.</p>
          }
          @case ('signed-in') {
            <h1 id="demo-title">Ya tienes una sesión abierta</h1>
            <p>
              En este navegador estás como <strong>{{ name() }}</strong
              >. Para entrar en la demostración hay que cerrar esa sesión.
            </p>
            <button type="button" class="btn primary" (click)="enter()">
              Cerrarla y ver la demostración
            </button>
            <a class="btn" routerLink="/">Seguir en mi cuenta</a>
          }
          @case ('ended') {
            <h1 id="demo-title">La demostración ha terminado</h1>
            <p role="status">
              Gracias por probar RayRecords. Cada enlace da {{ minutes }} minutos: si quieres seguir
              mirando, pide otro a quien te lo envió.
            </p>
          }
          @case ('refused') {
            <h1 id="demo-title">El enlace ya no sirve</h1>
            <p role="alert">
              Puede que haya caducado o que sus {{ minutes }} minutos se hayan terminado. Pide otro
              a quien te lo envió.
            </p>
          }
          @case ('failed') {
            <h1 id="demo-title">No se ha podido entrar</h1>
            <p class="alert" role="alert">Revisa tu conexión y vuelve a intentarlo.</p>
            <button type="button" class="btn primary" (click)="enter()">Reintentar</button>
          }
        }
      </section>
    </div>
  `,
})
export class DemoPage {
  private readonly auth = inject(AuthStore);

  /** `?token=` from the address, bound by the router. */
  readonly token = input<string>();

  protected readonly minutes = DEMO_SESSION_MINUTES;
  protected readonly state = signal<DemoState>('entering');
  protected readonly name = computed(() => {
    const user = this.auth.user();
    return user ? shownName(user) : '';
  });

  constructor() {
    effect(() => {
      const token = this.token();
      untracked(() => {
        if (!token) return this.state.set('ended');
        this.auth.check().subscribe((signedIn) => {
          if (signedIn && !this.auth.demoEndsAt()) this.state.set('signed-in');
          else this.enter();
        });
      });
    });
  }

  protected enter(): void {
    const token = this.token();
    if (!token) return;
    this.state.set('entering');
    this.auth.openDemo(token).subscribe({
      error: (error: unknown) =>
        this.state.set(apiErrorCode(error) === 'demo_ended' ? 'refused' : 'failed'),
    });
  }
}
