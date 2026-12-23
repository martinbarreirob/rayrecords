import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CATEGORY_COLOR_PAIRS,
  DEFAULT_MANUFACTURER_COLOR,
  DEFAULT_MANUFACTURER_TEXT_COLOR,
  manufacturerInitials,
  type Manufacturer,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { Icon } from '../../../core/ui/icon';
import { prefersNativePickers } from '../../../core/ui/native-pickers';
import { NoticeService } from '../../../core/ui/notice.service';
import { SupplierAvatar } from './supplier-avatar';
import {
  EMPTY_MANUFACTURER_DRAFT,
  MANUFACTURER_LIMITS,
  manufacturerDraftOf,
  readManufacturerDraft,
  toCreateManufacturer,
  toUpdateManufacturer,
  type ManufacturerDraft,
  type ManufacturerField,
} from './manufacturers-logic';

type ColorPair = (typeof CATEGORY_COLOR_PAIRS)[number];

/**
 * Creates a manufacturer (a "proveedor" for the user) or edits an existing one. It saves by itself
 * and notifies with `saved`, so any screen can open it: the manufacturers page and the supplier
 * picker of the purchases do. Its colour pair and initials are how the manufacturer shows
 * elsewhere. On a phone it fills the screen; with unsaved changes a click outside does not close it.
 */
@Component({
  selector: 'app-manufacturer-dialog',
  imports: [DialogModule, FormsModule, Icon, SupplierAvatar],
  styles: `
    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-3) var(--space-4);
    }

    .wide {
      grid-column: 1 / -1;
    }

    /* The initials next to the name, as the manufacturer will be shown. */
    .identity {
      display: flex;
      align-items: flex-end;
      gap: var(--space-4);
    }

    .identity .name {
      flex: 1 1 0;
      min-width: 0;
    }

    .identity .input {
      min-height: 44px;
      font-size: var(--text-lg);
      font-weight: 600;
    }

    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }

    legend {
      margin-bottom: var(--space-2);
      padding: 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }

    /* The pairs and the "own colors" button share one row that shrinks with the dialog. */
    .pairs {
      display: grid;
      grid-template-columns: repeat(11, minmax(0, 1fr));
      gap: var(--space-2);
    }

    .pair {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      aspect-ratio: 1;
      max-width: 36px;
      padding: 0;
      border: 1px solid color-mix(in srgb, var(--text) 12%, transparent);
      border-radius: var(--radius-md);
      font-size: var(--text-xs);
      font-weight: 700;
      cursor: pointer;

      &[aria-pressed='true'] {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
    }

    .custom-toggle {
      border-style: dashed;
      border-color: var(--line-strong);
      background: transparent;
      color: var(--muted);
      font-size: 16px;

      &:hover,
      &[aria-expanded='true'] {
        color: var(--text);
      }
    }

    .custom {
      display: flex;
      gap: var(--space-4);
      margin-top: var(--space-3);
      color: var(--muted);
      font-size: var(--text-sm);

      &[hidden] {
        display: none;
      }

      label {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        cursor: pointer;
      }

      input {
        width: 30px;
        height: 30px;
        padding: 0;
        border: 0;
        background: none;
        cursor: pointer;
      }
    }

    .hint {
      margin: var(--space-2) 0 0;
      font-size: var(--text-xs);
    }

    .input[aria-invalid='true'],
    .textarea[aria-invalid='true'] {
      border-color: var(--danger);
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: var(--space-2);
      width: 100%;
    }

    .foot .alert {
      flex: 1 1 100%;
      margin: 0;
    }

    @media (width <= 767px) {
      /* Not under :host: appended to the body the dialog is no longer inside this component. */
      ::ng-deep .manufacturer-dialog {
        height: 100dvh;
        max-height: 100dvh;
        border-radius: 0;
      }

      .grid {
        grid-template-columns: 1fr;
      }

      .pairs {
        gap: var(--space-1);
      }

      .grid .input,
      .foot .btn {
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    <p-dialog
      [header]="manufacturer() ? 'Editar proveedor' : 'Nuevo proveedor'"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      (onShow)="focusName()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="!dirty()"
      [style]="{ width: 'min(560px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
      [appendTo]="appendTo()"
      styleClass="manufacturer-dialog"
    >
      <form [id]="formId" class="grid" novalidate (submit)="save($event)">
        <div class="identity wide">
          <app-supplier-avatar
            size="lg"
            [name]="previewName()"
            [color]="color()"
            [textColor]="textColor()"
          />
          <label class="field name">
            <span>Nombre</span>
            <input
              [id]="fieldId('name')"
              class="input"
              type="text"
              name="name"
              autocomplete="off"
              required
              [attr.maxlength]="limits.name"
              [attr.aria-invalid]="invalid() === 'name' ? 'true' : null"
              [ngModel]="draft().name"
              (ngModelChange)="patch('name', $event)"
            />
          </label>
        </div>

        <fieldset class="wide colors">
          <legend>Color</legend>
          <div class="pairs">
            @for (pair of pairs; track pair.color) {
              <button
                type="button"
                class="pair"
                [style.background-color]="pair.color"
                [style.color]="pair.iconColor"
                [attr.aria-label]="'Combinación ' + ($index + 1)"
                [attr.aria-pressed]="isPair(pair)"
                (click)="pickPair(pair)"
              >
                {{ initials() }}
              </button>
            }
            <button
              type="button"
              class="pair custom-toggle"
              aria-label="Colores propios"
              title="Colores propios"
              aria-controls="manufacturer-custom-colors"
              [attr.aria-expanded]="customOpen()"
              [attr.aria-pressed]="isCustom()"
              (click)="customOpen.set(!customOpen())"
            >
              <app-icon name="palette" />
            </button>
          </div>
          <div id="manufacturer-custom-colors" class="custom" [hidden]="!customOpen()">
            <label>
              <input #bg type="color" [value]="color()" (input)="color.set(bg.value)" />
              Fondo
            </label>
            <label>
              <input #fg type="color" [value]="textColor()" (input)="textColor.set(fg.value)" />
              Letras
            </label>
          </div>
          <p class="hint muted">
            Se muestra con sus siglas: las iniciales de las dos primeras palabras, o las dos
            primeras letras si el nombre es una sola palabra.
          </p>
        </fieldset>

        <label class="field">
          <span>Persona de contacto</span>
          <input
            [id]="fieldId('contact')"
            class="input"
            type="text"
            name="contact"
            autocomplete="off"
            placeholder="Opcional"
            [attr.maxlength]="limits.contact"
            [attr.aria-invalid]="invalid() === 'contact' ? 'true' : null"
            [ngModel]="draft().contact"
            (ngModelChange)="patch('contact', $event)"
          />
        </label>

        <label class="field">
          <span>Teléfono</span>
          <input
            [id]="fieldId('phone')"
            class="input"
            type="tel"
            name="phone"
            inputmode="tel"
            autocomplete="off"
            placeholder="Opcional"
            [attr.maxlength]="limits.phone"
            [attr.aria-invalid]="invalid() === 'phone' ? 'true' : null"
            [ngModel]="draft().phone"
            (ngModelChange)="patch('phone', $event)"
          />
        </label>

        <label class="field">
          <span>Email</span>
          <input
            [id]="fieldId('email')"
            class="input"
            type="email"
            name="email"
            inputmode="email"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            placeholder="Opcional"
            [attr.maxlength]="limits.email"
            [attr.aria-invalid]="invalid() === 'email' ? 'true' : null"
            [ngModel]="draft().email"
            (ngModelChange)="patch('email', $event)"
          />
        </label>

        <label class="field">
          <span>NIF/CIF</span>
          <input
            [id]="fieldId('taxId')"
            class="input"
            type="text"
            name="taxId"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            placeholder="Opcional"
            [attr.maxlength]="limits.taxId"
            [attr.aria-invalid]="invalid() === 'taxId' ? 'true' : null"
            [ngModel]="draft().taxId"
            (ngModelChange)="patch('taxId', $event)"
          />
        </label>

        <label class="field wide">
          <span>Notas</span>
          <textarea
            [id]="fieldId('notes')"
            class="textarea"
            name="notes"
            rows="3"
            [attr.maxlength]="limits.notes"
            [attr.aria-invalid]="invalid() === 'notes' ? 'true' : null"
            [ngModel]="draft().notes"
            (ngModelChange)="patch('notes', $event)"
          ></textarea>
        </label>
      </form>

      <ng-template #footer>
        <div class="foot">
          @if (error(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button type="submit" class="btn primary" [attr.form]="formId" [disabled]="saving()">
            {{ manufacturer() ? 'Guardar' : 'Añadir proveedor' }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class ManufacturerDialog {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);

  readonly open = input(false);
  /** Manufacturer to edit; `null` creates a new one. */
  readonly manufacturer = input<Manufacturer | null>(null);
  /** `body` when it opens from inside another dialog or a sheet, which would clip or misplace it. */
  readonly appendTo = input<'body'>();

  /** The manufacturer as the server left it, created or edited. */
  readonly saved = output<Manufacturer>();
  readonly closed = output<void>();

  protected readonly formId = 'manufacturer-form';
  protected readonly limits = MANUFACTURER_LIMITS;
  protected readonly pairs = CATEGORY_COLOR_PAIRS;

  protected readonly draft = signal<ManufacturerDraft>(EMPTY_MANUFACTURER_DRAFT);
  protected readonly color = signal(DEFAULT_MANUFACTURER_COLOR);
  protected readonly textColor = signal(DEFAULT_MANUFACTURER_TEXT_COLOR);
  protected readonly customOpen = signal(false);
  protected readonly error = signal('');
  protected readonly invalid = signal<ManufacturerField | null>(null);
  protected readonly saving = signal(false);
  /** Draft and colors as they were when the dialog opened. */
  private readonly initial = signal('');
  private readonly snapshot = computed(() =>
    JSON.stringify([this.draft(), this.color(), this.textColor()]),
  );
  protected readonly dirty = computed(() => this.snapshot() !== this.initial());
  /** What the squares show while the name is still empty. */
  protected readonly previewName = computed(() => this.draft().name.trim() || 'Aa');
  protected readonly initials = computed(() => manufacturerInitials(this.previewName()));
  /** The colors on screen are not one of the suggested pairs. */
  protected readonly isCustom = computed(() => !this.pairs.some((pair) => this.isPair(pair)));

  constructor() {
    // Every opening starts over from the manufacturer given.
    effect(() => {
      if (!this.open()) return;
      const manufacturer = this.manufacturer();
      untracked(() => {
        this.draft.set(manufacturer ? manufacturerDraftOf(manufacturer) : EMPTY_MANUFACTURER_DRAFT);
        this.color.set(manufacturer?.color ?? DEFAULT_MANUFACTURER_COLOR);
        this.textColor.set(manufacturer?.textColor ?? DEFAULT_MANUFACTURER_TEXT_COLOR);
        this.customOpen.set(this.isCustom());
        this.initial.set(this.snapshot());
        this.error.set('');
        this.invalid.set(null);
        this.saving.set(false);
      });
    });
  }

  protected isPair(pair: ColorPair): boolean {
    return pair.color === this.color() && pair.iconColor === this.textColor();
  }

  protected pickPair(pair: ColorPair): void {
    this.color.set(pair.color);
    this.textColor.set(pair.iconColor);
  }

  protected fieldId(field: ManufacturerField): string {
    return `manufacturer-${field}`;
  }

  /** Focus goes to the name, except on touch: the keyboard would cover the form. */
  protected focusName(): void {
    if (!prefersNativePickers()) this.focus('name');
  }

  private focus(field: ManufacturerField): void {
    document.getElementById(this.fieldId(field))?.focus();
  }

  protected patch(field: ManufacturerField, value: string | null): void {
    this.draft.update((draft) => ({ ...draft, [field]: value ?? '' }));
  }

  protected save(event: Event): void {
    event.preventDefault();
    // A form inside another dialog's form must not submit that one too.
    event.stopPropagation();
    if (this.saving()) return;
    const result = readManufacturerDraft(this.draft());
    if (!result.ok) {
      this.error.set(result.message);
      this.invalid.set(result.field);
      this.focus(result.field);
      return;
    }
    this.error.set('');
    this.invalid.set(null);
    this.saving.set(true);
    const manufacturer = this.manufacturer();
    const look = { color: this.color(), textColor: this.textColor() };
    const request = manufacturer
      ? this.api.updateManufacturer(manufacturer.id, {
          ...toUpdateManufacturer(result.values),
          ...look,
        })
      : this.api.createManufacturer({ ...toCreateManufacturer(result.values), ...look });
    request.subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.notices.done(`Proveedor «${saved.name}» ${manufacturer ? 'guardado' : 'creado'}.`);
        this.saved.emit(saved);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }
}
