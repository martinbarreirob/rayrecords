import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import type { Manufacturer } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { Icon } from '../../../core/ui/icon';
import { prefersNativePickers } from '../../../core/ui/native-pickers';
import { ManufacturerDialog } from '../manufacturers/manufacturer-dialog';
import {
  NO_MANUFACTURER,
  filterManufacturers,
  purchasesLabel,
} from '../manufacturers/manufacturers-logic';
import { SupplierAvatar } from '../manufacturers/supplier-avatar';

/**
 * Picks who a purchase is bought from: before a new purchase starts and to change the one of an
 * open purchase. From here a manufacturer can also be created or edited without leaving it.
 */
@Component({
  selector: 'app-supplier-picker',
  imports: [DialogModule, Icon, SupplierAvatar, ManufacturerDialog],
  styles: `
    @use '../../../core/ui/breakpoints' as bp;

    .body {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    /* The rows reach a little past the search box, so that their text lines up with it. */
    .options {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-height: min(52vh, 420px);
      margin: 0 calc(-1 * var(--space-2));
      padding: 0;
      overflow-y: auto;
      list-style: none;
    }

    .options li {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      padding-right: var(--space-2);
      border-radius: var(--radius-md);

      &:hover {
        background: var(--row-hover);
      }

      &.chosen {
        background: var(--accent-soft);
      }
    }

    .choice {
      display: flex;
      flex: 1 1 0;
      align-items: center;
      gap: var(--space-3);
      min-width: 0;
      min-height: var(--row-height);
      padding: var(--space-2);
      border: 0;
      border-radius: var(--radius-md);
      background: transparent;
      text-align: left;
      cursor: pointer;

      &:focus-visible {
        outline-offset: -2px;
      }
    }

    .who {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }

    .name {
      font-weight: 500;
    }

    .count {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .check {
      flex: none;
      margin-left: auto;
      color: var(--accent-text);
      font-size: 18px;
    }

    /* As round and as big as the avatars under it. */
    .new-mark {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--control);
      color: var(--accent-text);
      font-size: 18px;
    }

    .none .name {
      color: var(--muted);
      font-weight: 400;
    }

    .nothing {
      padding: var(--space-3) var(--space-2);
      color: var(--muted);
    }

    @include bp.below(tablet) {
      .options {
        max-height: none;
      }
    }
  `,
  template: `
    <p-dialog
      [header]="header()"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      (onShow)="focusSearch()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="true"
      [closeOnEscape]="!editorOpen()"
      [style]="{ width: 'min(480px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
      styleClass="supplier-picker fill-phone"
    >
      <div class="body">
        <label class="search">
          <app-icon name="search" />
          <span class="sr-only">Buscar proveedor</span>
          <input
            id="supplier-picker-search"
            class="input"
            type="search"
            autocomplete="off"
            enterkeyhint="search"
            placeholder="Buscar proveedor"
            [value]="query()"
            (input)="query.set(search.value)"
            (keydown.enter)="pickFirst($event)"
            #search
          />
        </label>

        <ul class="options" aria-label="Proveedores">
          <li>
            <button type="button" class="choice" (click)="startCreate()">
              <span class="new-mark"><app-icon name="plus" /></span>
              <span class="name truncate">Nuevo proveedor</span>
            </button>
          </li>
          @for (manufacturer of shown(); track manufacturer.id) {
            @let chosen = manufacturer.id === choice();
            <li [class.chosen]="chosen">
              <button
                type="button"
                class="choice"
                [attr.aria-pressed]="chosen"
                (click)="choice.set(manufacturer.id)"
                (dblclick)="pick(manufacturer.id)"
              >
                <app-supplier-avatar
                  size="sm"
                  [name]="manufacturer.name"
                  [color]="manufacturer.color"
                  [textColor]="manufacturer.textColor"
                />
                <span class="who">
                  <span class="name truncate">{{ manufacturer.name }}</span>
                  <span class="count">{{ purchases(manufacturer.purchaseCount) }}</span>
                </span>
                @if (chosen) {
                  <app-icon class="check" name="check" />
                }
              </button>
              <button
                type="button"
                class="btn ghost icon sm edit"
                [attr.aria-label]="'Editar ' + manufacturer.name"
                [title]="'Editar ' + manufacturer.name"
                (click)="startEdit(manufacturer)"
              >
                <app-icon name="pencil" />
              </button>
            </li>
          } @empty {
            @if (query().trim()) {
              <li><p class="nothing">Ningún proveedor coincide con la búsqueda.</p></li>
            }
          }
          @if (!query().trim()) {
            <li class="none" [class.chosen]="choice() === null">
              <button
                type="button"
                class="choice"
                [attr.aria-pressed]="choice() === null"
                (click)="choice.set(null)"
                (dblclick)="pick(null)"
              >
                <app-supplier-avatar size="sm" [name]="null" />
                <span class="name truncate">{{ noProvider }}</span>
                @if (choice() === null) {
                  <app-icon class="check" name="check" />
                }
              </button>
            </li>
          }
        </ul>
      </div>

      <ng-template #footer>
        <div class="dialog-foot">
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button type="button" class="btn primary" (click)="pick(choice())">
            {{ confirmLabel() }}
          </button>
        </div>
      </ng-template>
    </p-dialog>

    <app-manufacturer-dialog
      appendTo="body"
      [open]="editorOpen()"
      [manufacturer]="editing()"
      (saved)="onSaved($event)"
      (closed)="editorOpen.set(false)"
    />
  `,
})
export class SupplierPicker {
  readonly open = input(false);
  readonly manufacturers = input.required<Manufacturer[]>();
  /** The manufacturer chosen when it opens; `null` is "Sin proveedor". */
  readonly selectedId = input<string | null>(null);
  readonly header = input('Proveedor de la compra');
  readonly confirmLabel = input('Usar este proveedor');

  /** The manufacturer picked, or `null` for none. */
  readonly picked = output<string | null>();
  readonly closed = output<void>();
  /** A manufacturer was created or edited from here: the host puts it in its own list. */
  readonly manufacturerSaved = output<Manufacturer>();

  protected readonly noProvider = NO_MANUFACTURER;
  protected readonly purchases = purchasesLabel;
  protected readonly query = signal('');
  protected readonly choice = signal<string | null>(null);
  protected readonly editorOpen = signal(false);
  protected readonly editing = signal<Manufacturer | null>(null);

  protected readonly shown = computed(() =>
    filterManufacturers(this.manufacturers(), this.query()),
  );

  constructor() {
    // Every opening starts from the manufacturer given and with the search empty.
    effect(() => {
      if (!this.open()) return;
      const selected = this.selectedId();
      untracked(() => {
        this.choice.set(selected);
        this.query.set('');
        this.editorOpen.set(false);
      });
    });
  }

  /** Focus goes to the search, except on touch: the keyboard would cover the list. */
  protected focusSearch(): void {
    if (!prefersNativePickers()) document.getElementById('supplier-picker-search')?.focus();
  }

  protected pick(id: string | null): void {
    this.picked.emit(id);
  }

  /** Enter in the search takes the first match. */
  protected pickFirst(event: Event): void {
    event.preventDefault();
    const [first] = this.shown();
    if (first && this.query().trim()) this.pick(first.id);
  }

  protected startCreate(): void {
    this.editing.set(null);
    this.editorOpen.set(true);
  }

  protected startEdit(manufacturer: Manufacturer): void {
    this.editing.set(manufacturer);
    this.editorOpen.set(true);
  }

  /** A new manufacturer is chosen at once; an edited one stays as it was in the choice. */
  protected onSaved(manufacturer: Manufacturer): void {
    const created = this.editing() === null;
    this.editorOpen.set(false);
    this.manufacturerSaved.emit(manufacturer);
    if (created) {
      this.query.set('');
      this.choice.set(manufacturer.id);
    }
  }
}
