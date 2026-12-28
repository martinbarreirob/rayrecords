import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { bookingPath, type BookingPrivacy } from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode } from '../../core/api/errors';
import { monthsLabel } from '../../core/day-labels';

/** What the business does with the data of whoever books: who answers for them and for how long. */
@Component({
  selector: 'app-privacy-page',
  imports: [RouterLink],
  styles: `
    @use './booking' as booking;

    @include booking.frame;

    .card {
      display: grid;
      gap: var(--space-4);
    }

    h2 {
      margin-bottom: var(--space-1);
      font-size: var(--text-lg);
      font-weight: 600;
    }

    p {
      line-height: 22px;
    }
  `,
  template: `
    <div class="booking">
      @switch (state()) {
        @case ('loading') {
          <p class="muted" role="status">Cargando…</p>
        }
        @case ('missing') {
          <h1>No encontramos esta página</h1>
          <p>Comprueba que la dirección está bien escrita.</p>
        }
        @case ('failed') {
          <h1>No se ha podido abrir</h1>
          <p>Revisa tu conexión y vuelve a cargar la página.</p>
        }
        @case ('ready') {
          @let b = notice()!;
          <h1>Qué se hace con tus datos</h1>
          <div class="card">
            <section>
              <h2>Quién los guarda</h2>
              <p>{{ holder() }}</p>
            </section>
            <section>
              <h2>Para qué</h2>
              <p>
                Tu nombre, teléfono y email sirven solo para gestionar tu cita: reservarla,
                confirmarla, recordártela y avisarte si cambia. Hacen falta para poder dártela, y
                esa es la base legal para usarlos. No se usan para publicidad.
              </p>
            </section>
            <section>
              <h2>Quién más los trata</h2>
              <p>
                RayRecords, donde el negocio lleva su agenda, y el servicio que envía los emails,
                por encargo del negocio. No se ceden a nadie más, salvo que una ley obligue.
              </p>
            </section>
            <section>
              <h2>Hasta cuándo</h2>
              <p>
                {{ keep() }} después de cada cita, tus datos se borran de ella. Puedes pedir que se
                borren antes.
              </p>
            </section>
            <section>
              <h2>Tus derechos</h2>
              <p>
                Puedes pedir a {{ b.businessName }} ver tus datos, corregirlos, borrarlos,
                llevártelos o que se limite su uso{{ b.phone ? ', en el ' + b.phone : '' }} o
                respondiendo al email de tu cita. Si crees que no se han tratado bien, puedes
                reclamar ante la Agencia Española de Protección de Datos (aepd.es).
              </p>
            </section>
          </div>
          <a class="btn main-action" [routerLink]="pagePath()">Volver a {{ b.businessName }}</a>
        }
      }
      <p class="foot">Reservas con RayRecords</p>
    </div>
  `,
})
export class PrivacyPage {
  private readonly api = inject(ApiClient);

  readonly slug = input.required<string>();
  protected readonly pagePath = computed(() => bookingPath(this.slug()));
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  protected readonly notice = signal<BookingPrivacy | null>(null);

  protected readonly holder = computed(() => {
    const b = this.notice()!;
    const who =
      b.legalName && b.legalName !== b.businessName
        ? `${b.legalName} (${b.businessName})`
        : b.businessName;
    return [who, b.taxId && `NIF ${b.taxId}`, b.address, b.phone].filter(Boolean).join(' · ');
  });
  protected readonly keep = computed(() => monthsLabel(this.notice()!.keepMonths));

  constructor() {
    effect((onCleanup) => {
      this.state.set('loading');
      const request = this.api.bookingPrivacy(this.slug()).subscribe({
        next: (notice) => {
          this.notice.set(notice);
          this.state.set('ready');
        },
        error: (error: unknown) =>
          this.state.set(apiErrorCode(error) === 'not_found' ? 'missing' : 'failed'),
      });
      onCleanup(() => request.unsubscribe());
    });
  }
}
