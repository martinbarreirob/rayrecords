import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import {
  APPOINTMENT_STEP_MINUTES,
  MAX_APPOINTMENT_MINUTES,
  MAX_SERVICE_CENTS,
  type AppointmentService,
  type Product,
} from '@rayrecords/shared';
import { eurosToCents } from '../../core/format';
import { Icon } from '../../core/ui/icon';
import { NumericInput } from '../../core/ui/numeric-input';
import { ColorDiscs } from './color-discs';
import { priceField } from './service-look';

const STEP = APPOINTMENT_STEP_MINUTES;

let forms = 0;

/**
 * The fields of a service, new or not, for the modal that sends them (`service-form`). It keeps what
 * is typed until it is saved whole.
 */
@Component({
  selector: 'app-service-form',
  imports: [ColorDiscs, Icon, NumericInput],
  styles: `
    @use '../../core/ui/surface';

    :host {
      display: flex;
      flex-direction: column;
    }

    form {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: 14px;
    }

    .pair {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--space-3);
    }

    .stepper {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: var(--control-height);
      border-radius: var(--radius-control);
      background: var(--control);

      &:focus-within {
        outline: 2px solid var(--accent-text);
      }

      button {
        display: grid;
        place-items: center;
        flex: none;
        width: var(--control-height);
        height: var(--control-height);
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: none;
        color: inherit;
        cursor: pointer;

        &:hover {
          background: var(--control-hover);
        }
      }

      span {
        display: inline-flex;
        align-items: baseline;
        gap: 4px;
        font-weight: 600;
      }

      input {
        width: 3ch;
        padding: 0;
        border: 0;
        outline: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-variant-numeric: tabular-nums;
        text-align: right;
      }
    }

    .switches {
      @include surface.rule-between;

      border-top: 1px solid var(--line);

      label {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        min-height: 48px;
        cursor: pointer;
      }
    }

    .alert {
      margin: 0;
    }
  `,
  template: `
    <form id="service-form" class="field-rows" novalidate (submit)="submit($event)">
      <label class="field">
        <span>Nombre</span>
        <input
          class="input"
          maxlength="60"
          autocomplete="off"
          data-autofocus
          [id]="id + '-name'"
          [value]="fields().name"
          (input)="patch({ name: $any($event.target).value })"
        />
      </label>
      <div class="pair field-rows">
        <div class="field">
          <label [for]="id + '-minutes'">Duración</label>
          <div class="stepper">
            <button type="button" aria-label="Cinco minutos menos" (click)="step(-5)">
              <app-icon name="minus" />
            </button>
            <span
              ><input
                inputmode="numeric"
                maxlength="3"
                appNumeric="integer"
                aria-label="Duración en minutos"
                [id]="id + '-minutes'"
                [value]="fields().minutes || ''"
                (input)="patch({ minutes: +$any($event.target).value })"
              />
              min</span
            >
            <button type="button" aria-label="Cinco minutos más" (click)="step(5)">
              <app-icon name="plus" />
            </button>
          </div>
        </div>
        <label class="field">
          <span>Precio (€)</span>
          <input
            class="input num"
            inputmode="decimal"
            autocomplete="off"
            appNumeric="decimal"
            placeholder="Sin mostrar"
            [id]="id + '-price'"
            [value]="fields().price"
            (input)="patch({ price: $any($event.target).value })"
          />
        </label>
      </div>
      <div class="field">
        <span [id]="id + '-color'">Color en la agenda</span>
        <app-color-discs
          [labelledBy]="id + '-color'"
          [value]="fields().color"
          (valueChange)="patch({ color: $event })"
        />
      </div>
      <div class="switches">
        <label>
          El precio es «desde»
          <input
            type="checkbox"
            role="switch"
            [disabled]="!fields().price"
            [checked]="fields().fromPrice && !!fields().price"
            (change)="patch({ fromPrice: $any($event.target).checked })"
          />
        </label>
        <label>
          Reserva online
          <input
            type="checkbox"
            role="switch"
            [checked]="fields().online"
            (change)="patch({ online: $any($event.target).checked })"
          />
        </label>
      </div>
      @if (products().length > 0) {
        <label class="field">
          <span>En la caja es</span>
          <select
            class="select"
            [id]="id + '-product'"
            (change)="patch({ productId: $any($event.target).value || undefined })"
          >
            <option value="" [selected]="!fields().productId">No se cobra en la caja</option>
            @for (product of products(); track product.id) {
              <option [value]="product.id" [selected]="product.id === fields().productId">
                {{ product.name }}
              </option>
            }
          </select>
        </label>
      }
    </form>
  `,
})
export class ServiceForm {
  readonly service = input.required<AppointmentService>();
  /** What the till can charge it as; none, and the form does not ask. */
  readonly products = input<readonly Pick<Product, 'id' | 'name'>[]>([]);
  readonly saved = output<AppointmentService>();

  protected readonly id = `service-${forms++}`;

  /** The price as it is being typed; the rest, as it will be saved. */
  protected readonly fields = linkedSignal(() => ({
    ...this.service(),
    price: priceField(this.service().priceCents),
  }));
  /** Something was changed in it. */
  readonly dirty = signal(false);
  private readonly tried = signal(false);

  private readonly problem = computed(() => {
    const { name, minutes, price } = this.fields();
    if (!name.trim()) return 'Escribe el nombre del servicio';
    if (minutes < STEP || minutes > MAX_APPOINTMENT_MINUTES || minutes % STEP !== 0) {
      return `La duración va de ${STEP} en ${STEP} minutos, hasta ${MAX_APPOINTMENT_MINUTES}`;
    }
    const cents = eurosToCents(price);
    if (price && (cents === null || cents > MAX_SERVICE_CENTS)) return 'El precio no es válido';
    return '';
  });

  /** What is wrong with it, once it was tried to be saved. */
  readonly error = computed(() => (this.tried() ? this.problem() : ''));

  protected patch(patch: Partial<ReturnType<typeof this.fields>>): void {
    this.dirty.set(true);
    this.fields.update((f) => ({ ...f, ...patch }));
  }

  /** To the next step, whatever was typed. */
  protected step(by: number): void {
    const { minutes } = this.fields();
    const next =
      by > 0 ? Math.floor(minutes / STEP) * STEP + by : Math.ceil(minutes / STEP) * STEP + by;
    this.patch({ minutes: Math.min(MAX_APPOINTMENT_MINUTES, Math.max(STEP, next)) });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.tried.set(true);
    if (this.problem()) return;
    const { price, productId, ...service } = this.fields();
    const priceCents = eurosToCents(price);
    this.saved.emit({
      ...service,
      ...(productId && { productId }),
      name: service.name.trim(),
      priceCents,
      fromPrice: service.fromPrice && priceCents !== null,
    });
  }
}
