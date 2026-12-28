import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import {
  APPOINTMENT_COLORS,
  APPOINTMENT_COLOR_LABELS,
  APPOINTMENT_STEP_MINUTES,
  MAX_APPOINTMENT_MINUTES,
  MAX_SERVICE_CENTS,
  type AppointmentService,
  type Product,
} from '@rayrecords/shared';
import { eurosToCents } from '../../core/format';
import { Icon } from '../../core/ui/icon';
import { NumericInput } from '../../core/ui/numeric-input';
import { priceField } from './service-look';

const STEP = APPOINTMENT_STEP_MINUTES;

let forms = 0;

/**
 * The fields of a service. The same form fills its card while it is edited and the modal of a new
 * one (`isNew`): it keeps what is typed until it is saved whole.
 */
@Component({
  selector: 'app-service-form',
  imports: [Icon, NumericInput],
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

    .colors {
      display: flex;
      justify-content: space-between;
      max-width: 300px;
      padding: 2px;

      button {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: var(--hue-text);
        color: var(--hue-soft);
        cursor: pointer;

        &[aria-pressed='true'] {
          outline: 2px solid var(--text);
          outline-offset: 2px;
        }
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

    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      margin-top: auto;
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }

    .alert {
      margin: 0;
    }
  `,
  template: `
    <form
      novalidate
      [attr.aria-label]="isNew() ? 'Nuevo servicio' : 'Editar ' + service().name"
      (submit)="submit($event)"
      (keydown.escape)="escape($event)"
    >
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
      <div class="pair">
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
        <div class="colors" role="group" [attr.aria-labelledby]="id + '-color'">
          @for (color of colors; track color) {
            <button
              type="button"
              [class]="'hue-' + color"
              [attr.aria-label]="colorLabels[color]"
              [title]="colorLabels[color]"
              [attr.aria-pressed]="color === fields().color"
              (click)="patch({ color })"
            >
              @if (color === fields().color) {
                <app-icon name="check" />
              }
            </button>
          }
        </div>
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
      @if (tried() && problem()) {
        <p class="alert" role="alert">{{ problem() }}</p>
      }
      <div class="foot">
        @if (isNew()) {
          <span class="spacer"></span>
          <button type="button" class="btn" (click)="cancelled.emit()">Cancelar</button>
          <button type="submit" class="btn primary">Añadir servicio</button>
        } @else if (removing()) {
          <span>¿Borrar el servicio?</span>
          <span class="spacer"></span>
          <button type="button" class="btn" (click)="removing.set(false)">No</button>
          <button type="button" class="btn danger" (click)="removed.emit()">Sí, borrar</button>
        } @else {
          <button type="button" class="btn danger" (click)="removing.set(true)">
            <app-icon name="trash" /> Borrar
          </button>
          <span class="spacer"></span>
          <button type="submit" class="btn primary">Listo</button>
        }
      </div>
    </form>
  `,
})
export class ServiceForm {
  readonly service = input.required<AppointmentService>();
  readonly isNew = input(false);
  /** What the till can charge it as; none, and the form does not ask. */
  readonly products = input<readonly Pick<Product, 'id' | 'name'>[]>([]);
  /** Starts at the question of deleting it, for whoever asked for that in its menu. */
  readonly askRemove = input(false);
  readonly saved = output<AppointmentService>();
  readonly removed = output<void>();
  readonly cancelled = output<void>();

  protected readonly id = `service-${forms++}`;
  protected readonly colors = APPOINTMENT_COLORS;
  protected readonly colorLabels = APPOINTMENT_COLOR_LABELS;

  /** The price as it is being typed; the rest, as it will be saved. */
  protected readonly fields = linkedSignal(() => ({
    ...this.service(),
    price: priceField(this.service().priceCents),
  }));
  protected readonly removing = linkedSignal(() => this.askRemove());
  protected readonly tried = signal(false);

  protected readonly problem = computed(() => {
    const { name, minutes, price } = this.fields();
    if (!name.trim()) return 'Escribe el nombre del servicio';
    if (minutes < STEP || minutes > MAX_APPOINTMENT_MINUTES || minutes % STEP !== 0) {
      return `La duración va de ${STEP} en ${STEP} minutos, hasta ${MAX_APPOINTMENT_MINUTES}`;
    }
    const cents = eurosToCents(price);
    if (price && (cents === null || cents > MAX_SERVICE_CENTS)) return 'El precio no es válido';
    return '';
  });

  protected patch(patch: Partial<ReturnType<typeof this.fields>>): void {
    this.fields.update((f) => ({ ...f, ...patch }));
  }

  /** To the next step, whatever was typed. */
  protected step(by: number): void {
    const { minutes } = this.fields();
    const next =
      by > 0 ? Math.floor(minutes / STEP) * STEP + by : Math.ceil(minutes / STEP) * STEP + by;
    this.patch({ minutes: Math.min(MAX_APPOINTMENT_MINUTES, Math.max(STEP, next)) });
  }

  /** Leaves the card as it was; the modal of a new one closes by itself. */
  protected escape(event: Event): void {
    if (this.isNew()) return;
    event.stopPropagation();
    this.cancelled.emit();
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
