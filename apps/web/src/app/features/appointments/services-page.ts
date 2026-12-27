import { Component, computed, inject } from '@angular/core';
import { SAMPLE_SALON_SERVICES, slugify, type AppointmentService } from '@rayrecords/shared';
import { centsToField, eurosToCents } from '../../core/format';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { SettingsDraft } from './settings-draft';

/** An id for a service that no other one has: its name, with a number when taken. */
export function newServiceId(name: string, services: readonly { id: string }[]): string {
  const base = slugify(name).slice(0, 50) || 'servicio';
  let id = base;
  for (let n = 2; services.some((s) => s.id === id); n++) id = `${base}-${n}`;
  return id;
}

/** «Servicios»: what the business does, how long it takes, its price and whether it is booked online. */
@Component({
  selector: 'app-appointment-services-page',
  imports: [Icon, PageHeader],
  providers: [SettingsDraft],
  host: { class: 'page' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    .list {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      max-width: 60rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .service {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 7rem 8rem auto auto auto;
      align-items: end;
      gap: var(--space-3) var(--space-4);
      padding: var(--space-3) var(--space-4);
    }

    .check {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--control-height);
      font-size: var(--text-sm);
      white-space: nowrap;
    }

    .hint {
      max-width: 60rem;
      margin: 0 0 var(--space-3);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .add {
      margin-top: var(--space-3);
    }

    .empty .btn {
      margin: var(--space-3) var(--space-1) 0;
    }

    @include bp.below(laptop) {
      .service {
        grid-template-columns: repeat(2, minmax(0, 1fr)) auto;
      }

      .name {
        grid-column: 1 / -1;
      }

      .price {
        grid-column: 2 / -1;
      }
    }
  `,
  template: `
    <app-page-header title="Servicios" eyebrow="Citas" [hideEyebrowOnMobile]="true">
      @if (draft.dirty()) {
        <button type="button" class="btn ghost" (click)="draft.discard()">Descartar</button>
      }
      <button
        type="button"
        class="btn primary"
        [disabled]="!draft.dirty() || draft.saving() || problem() !== ''"
        (click)="draft.save()"
      >
        <app-icon name="device-floppy" /> {{ draft.saving() ? 'Guardando…' : 'Guardar' }}
      </button>
    </app-page-header>

    @if (draft.error()) {
      <p class="alert" role="alert">{{ draft.error() }}</p>
    }
    @if (problem(); as message) {
      <p class="alert warning" role="status">{{ message }}</p>
    }

    @if (draft.loading()) {
      <div class="empty" role="status">Cargando servicios…</div>
    } @else if (!draft.failed()) {
      @if (services().length === 0) {
        <div class="empty">
          <p>Añade lo que ofreces: con su duración se calculan las horas libres.</p>
          <button type="button" class="btn primary" (click)="add()">
            <app-icon name="plus" /> Añadir servicio
          </button>
          <button type="button" class="btn" (click)="useSamples()">
            Empezar con ejemplos de peluquería
          </button>
        </div>
      } @else {
        <p class="hint">
          Los cambios valen para las citas nuevas; las que ya están dadas conservan su duración y su
          precio. Deja el precio vacío para no mostrarlo.
        </p>
        <ul class="list">
          @for (s of services(); track s.id; let i = $index) {
            <li class="card service">
              <label class="field name">
                <span>Nombre</span>
                <input
                  class="input"
                  maxlength="60"
                  [id]="'service-name-' + i"
                  [value]="s.name"
                  (input)="set(i, { name: $any($event.target).value })"
                />
              </label>
              <label class="field">
                <span>Minutos</span>
                <input
                  class="input"
                  type="number"
                  min="5"
                  max="480"
                  step="5"
                  [id]="'service-minutes-' + i"
                  [value]="s.minutes || ''"
                  (input)="set(i, { minutes: +$any($event.target).value })"
                />
              </label>
              <label class="field price">
                <span>Precio (€)</span>
                <input
                  class="input"
                  inputmode="decimal"
                  placeholder="Sin mostrar"
                  [id]="'service-price-' + i"
                  [value]="priceText(s)"
                  (change)="setPrice(i, $any($event.target))"
                />
              </label>
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="s.fromPrice"
                  [disabled]="s.priceCents === null"
                  (change)="set(i, { fromPrice: $any($event.target).checked })"
                />
                «Desde»
              </label>
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="s.online"
                  (change)="set(i, { online: $any($event.target).checked })"
                />
                Reserva online
              </label>
              <button
                type="button"
                class="btn ghost icon danger remove"
                [attr.aria-label]="'Quitar ' + (s.name || 'el servicio')"
                (click)="remove(i)"
              >
                <app-icon name="trash" />
              </button>
            </li>
          }
        </ul>
        <button type="button" class="btn add" (click)="add()">
          <app-icon name="plus" /> Añadir servicio
        </button>
      }
    }
  `,
})
export class ServicesPage {
  protected readonly draft = inject(SettingsDraft);
  protected readonly services = computed(() => this.draft.value().services);

  protected readonly problem = computed(() => {
    for (const s of this.services()) {
      if (!s.name.trim()) return 'Hay un servicio sin nombre.';
      if (s.minutes < 5 || s.minutes > 480 || s.minutes % 5 !== 0) {
        return `«${s.name}»: los minutos van de 5 en 5, hasta 480.`;
      }
    }
    return '';
  });

  protected priceText(service: AppointmentService): string {
    return service.priceCents === null ? '' : centsToField(service.priceCents);
  }

  protected set(index: number, patch: Partial<AppointmentService>): void {
    this.draft.patch({
      services: this.services().map((s, i) => (i === index ? { ...s, ...patch } : s)),
    });
  }

  /** Empty hides the price; what is not an amount goes back to the one there was. */
  protected setPrice(index: number, field: HTMLInputElement): void {
    const service = this.services()[index]!;
    const cents = eurosToCents(field.value);
    if (field.value.trim() === '') this.set(index, { priceCents: null, fromPrice: false });
    else if (cents !== null && cents >= 0 && cents <= 1_000_000) {
      this.set(index, { priceCents: cents });
      field.value = centsToField(cents);
    } else field.value = this.priceText(service);
  }

  protected add(): void {
    const services = this.services();
    this.draft.patch({
      services: [
        ...services,
        {
          id: newServiceId(`servicio-${services.length + 1}`, services),
          name: '',
          minutes: 30,
          priceCents: null,
          fromPrice: false,
          online: true,
        },
      ],
    });
  }

  protected useSamples(): void {
    this.draft.patch({ services: structuredClone(SAMPLE_SALON_SERVICES) });
  }

  protected remove(index: number): void {
    this.draft.patch({ services: this.services().filter((_, i) => i !== index) });
  }
}
