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
import { injectIsPhone } from '../../core/ui/viewport';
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
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/surface';

    :host {
      display: flex;
      flex-direction: column;
    }

    form {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px var(--space-3);

      > .wide {
        grid-column: 1 / -1;
      }
    }

    .options {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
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

    @include bp.below(tablet) {
      .stepper {
        justify-content: flex-end;
        padding-right: var(--space-1);
        background: none;
        font-size: var(--text-lg);

        &:focus-within {
          outline: 0;
        }

        span {
          font-weight: 400;
        }
      }

      /* The other block of rows: its switches and what the till charges it as. */
      .options {
        @include surface.form-block;
        @include surface.rule-between(var(--space-4), var(--space-4));

        gap: 0;
      }

      .switches {
        margin-inline: var(--space-4);
        border-top: 0;

        label {
          min-height: var(--form-row);
          font-size: var(--text-lg);
        }
      }

      .options > .field-rows {
        --control: transparent;
      }
    }
  `,
  template: `
    <form id="service-form" class="field-rows" novalidate (submit)="submit($event)">
      <label class="field wide">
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
      <div class="field">
        <label [for]="id + '-minutes'">Duración</label>
        <div class="stepper" [class.is-pick]="phone()">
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
      <div class="field wide">
        <span [id]="id + '-color'">Color en la agenda</span>
        <app-color-discs
          [labelledBy]="id + '-color'"
          [value]="fields().color"
          (valueChange)="patch({ color: $event })"
        />
      </div>
      <div class="options wide">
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
          <div class="field-rows">
            <label class="field">
              <span>En la caja es</span>
              <select
                class="select"
                [id]="id + '-product'"
                (change)="patch({ productId: $any($event.target).value || undefined })"
              >
                <option value="" [selected]="!fields().productId">No se cobra</option>
                @for (product of products(); track product.id) {
                  <option [value]="product.id" [selected]="product.id === fields().productId">
                    {{ product.name }}
                  </option>
                }
              </select>
            </label>
          </div>
        }
      </div>
    </form>
  `,
})
export class ServiceForm {
  readonly service = input.required<AppointmentService>();
  /** What the till can charge it as; none, and the form does not ask. */
  readonly products = input<readonly Pick<Product, 'id' | 'name'>[]>([]);
  readonly saved = output<AppointmentService>();

  protected readonly phone = injectIsPhone();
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
