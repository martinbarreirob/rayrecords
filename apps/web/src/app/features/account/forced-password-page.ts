import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthStore } from '../../core/auth/auth.store';
import { firstAllowedUrl } from '../../core/nav/areas';
import { NoticeService } from '../../core/ui/notice.service';
import { shownName } from '../../core/user-name';
import { PasswordChangeForm } from './password-change-form';

/**
 * The password an admin set (or the one of a reset) must be changed before anything else: this
 * screen is all that opens until then (the guards and the shell see to it). After the change the
 * user goes to their first section.
 */
@Component({
  selector: 'app-forced-password-page',
  imports: [PasswordChangeForm],
  host: { class: 'page' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../auth/door';

    @include door.card;

    .wrap {
      display: flex;
      justify-content: center;
      padding-top: var(--space-6);

      @include bp.below(tablet) {
        padding-top: var(--space-3);
      }
    }

    p {
      margin: 0;
      color: var(--muted);
    }
  `,
  template: `
    <div class="wrap">
      <section class="card" aria-labelledby="forced-title">
        <h1 id="forced-title">Cambia tu contraseña</h1>
        <p>
          Hola, {{ name() }}. Un administrador te ha dado una contraseña temporal: elige una tuya
          para seguir. Escribe primero la que te dieron.
        </p>
        <app-password-change-form
          idPrefix="forced-password"
          submitLabel="Guardar y continuar"
          [username]="username()"
          (changed)="done()"
        />
      </section>
    </div>
  `,
})
export class ForcedPasswordPage {
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);

  protected readonly username = computed(() => this.auth.user()?.username ?? '');
  protected readonly name = computed(() => {
    const user = this.auth.user();
    return user ? shownName(user) : '';
  });

  protected done(): void {
    this.auth.user.update((user) => user && { ...user, mustChangePassword: false });
    this.notices.show('Contraseña cambiada.', 'check');
    void this.router.navigateByUrl(firstAllowedUrl(this.auth.user()));
  }
}
