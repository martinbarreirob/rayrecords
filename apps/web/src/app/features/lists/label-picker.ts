import {
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { LabelColor, ListLabel } from '@rayrecords/shared';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { prefersNativePickers } from '../../core/ui/native-pickers';
import {
  LABEL_COLOR_CHOICES,
  LABEL_MAX,
  newLabel,
  searchBy,
  type LabelOption,
} from './label-logic';

/** A row of the menu: what the arrows go through and Enter presses. */
type Row =
  | { kind: 'label'; option: LabelOption }
  | { kind: 'create'; name: string }
  | { kind: 'color'; color: LabelColor; label: string };

/**
 * The «+» of the labels of a card and its menu, as in Linear: a field to search on top and under it
 * the labels of the list, the ones the card has first, each ticked on and off without closing.
 * What is typed and does not exist can be created: the menu then asks for its colour, and picking
 * it creates the label and puts it on the card. The swatch at the end of a row changes the colour
 * of that label in the whole list. Arrows, Enter and Escape work from the field.
 */
@Component({
  selector: 'app-label-picker',
  imports: [Dropdown, Icon],
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/surface';

    :host {
      display: inline-flex;
    }

    :host ::ng-deep .add-label {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: var(--control);
      color: inherit;
      font-size: 16px;
      cursor: pointer;

      &:hover,
      &[aria-expanded='true'] {
        background: var(--control-hover);
      }

      @include bp.below(tablet) {
        width: 36px;
        height: 36px;
      }
    }

    .menu {
      width: min(280px, calc(100vw - 28px));
    }

    /* The field stays while the options scroll under it, up to the edge of the menu. */
    .search {
      position: sticky;
      top: 0;
      z-index: 1;
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-1) var(--menu-pad);
      background: linear-gradient(var(--line), var(--line)) bottom /
        calc(100% - 2 * var(--menu-pad)) 1px no-repeat var(--menu);
    }

    .search input {
      flex: 1 1 auto;
      min-width: 0;
      min-height: var(--control-height);
      padding: 0;
      border: 0;
      outline: 0;
      background: transparent;
      color: var(--text);
      font: inherit;

      &::placeholder {
        color: var(--muted);
      }
    }

    .options {
      padding: var(--menu-gap);
    }

    .heading {
      padding: var(--space-2) var(--option-pad) var(--space-1);
      color: var(--muted);
      font-size: var(--text-sm);
      font-weight: 500;

      &.ruled {
        @include surface.group;
      }
    }

    .row {
      @include surface.option;

      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-height: var(--menu-row-height);
      padding: 0 6px 0 var(--option-pad);
      cursor: pointer;

      &.active {
        @include surface.option-on;
      }
    }

    .name {
      flex: 1 1 auto;
      min-width: 0;
    }

    .quoted {
      color: var(--muted);
    }

    /* The tick box: always there on the labels the card has, on the row pointed at in the rest. */
    .box {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border: 1.75px solid var(--line-strong);
      border-radius: 6px;
      color: transparent;
      font-size: 14px;
      --icon-stroke: 3;
      visibility: hidden;
    }

    .row.active .box,
    .row[aria-selected='true'] .box {
      visibility: visible;
    }

    .row[aria-selected='true'] .box {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--on-accent);
    }

    .recolor {
      display: inline-grid;
      flex: none;
      place-items: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: none;
      color: var(--muted);
      font-size: 18px;
      visibility: hidden;
      cursor: pointer;

      &:hover {
        background: var(--control-press);
        color: var(--text);
      }
    }

    .row.active .recolor {
      visibility: visible;
    }

    .none {
      padding: var(--space-2) var(--option-pad);
      color: var(--muted);
    }

    @include bp.below(tablet) {
      .search input {
        min-height: var(--touch-target);
        font-size: max(16px, var(--text-base));
      }

      .search .kbd {
        display: none;
      }

      /* No pointer to find them with. */
      .box,
      .recolor {
        visibility: visible;
      }
    }
  `,
  template: `
    <app-dropdown label="Añadir etiqueta" buttonClass="add-label" (opened)="start()">
      <app-icon trigger name="plus" />
      <!-- The focus stays in the field whatever is pressed. -->
      <div panel class="menu" (mousedown)="keepFocus($event)">
        <div class="search">
          <input
            #field
            type="text"
            role="combobox"
            autocomplete="off"
            aria-expanded="true"
            aria-controls="label-options"
            [attr.aria-activedescendant]="rows().length ? 'label-option-' + active() : null"
            [maxLength]="labelMax"
            [attr.aria-label]="placeholder()"
            [placeholder]="placeholder()"
            [value]="query()"
            (input)="search(field.value)"
            (keydown)="key($event)"
          />
          @if (!coloring()) {
            <kbd class="kbd" aria-hidden="true">L</kbd>
          }
        </div>

        <div
          #list
          id="label-options"
          class="options"
          role="listbox"
          [attr.aria-label]="placeholder()"
        >
          @for (row of rows(); track $index; let i = $index) {
            @if (i === othersAt()) {
              <p class="heading" [class.ruled]="i > 0" role="presentation">Etiquetas de la lista</p>
            }
            <div
              class="row"
              role="option"
              [id]="'label-option-' + i"
              [class.active]="i === active()"
              [attr.aria-selected]="row.kind === 'label' && selected().includes(row.option.name)"
              (click)="press(row)"
            >
              @switch (row.kind) {
                @case ('label') {
                  <span class="box"><app-icon name="check" /></span>
                  <span [class]="'label-dot label-' + row.option.color"></span>
                  <span class="name truncate">{{ row.option.name }}</span>
                  <button
                    type="button"
                    class="recolor"
                    tabindex="-1"
                    title="Cambiar el color"
                    [attr.aria-label]="'Cambiar el color de ' + row.option.name"
                    (click)="recolor(row.option.name, $event)"
                  >
                    <app-icon name="palette" />
                  </button>
                }
                @case ('create') {
                  <app-icon name="plus" />
                  <span class="name truncate"
                    >Crear etiqueta: <span class="quoted">«{{ row.name }}»</span></span
                  >
                }
                @case ('color') {
                  <span [class]="'label-dot label-' + row.color"></span>
                  <span class="name truncate">{{ row.label }}</span>
                }
              }
            </div>
          } @empty {
            <p class="none">
              {{ coloring() ? 'Ningún color coincide' : 'Escribe para crear la primera etiqueta' }}
            </p>
          }
        </div>
      </div>
    </app-dropdown>
  `,
})
export class LabelPicker {
  /** The labels the card has. */
  readonly selected = input<readonly string[]>([]);
  /** Every label of the list, by name. */
  readonly options = input<readonly LabelOption[]>([]);

  /** A label to put on the card or to take off it. */
  readonly toggled = output<string>();
  /** A label got its colour; `add` when it is new and goes on the card too. */
  readonly saved = output<ListLabel & { add: boolean }>();

  protected readonly labelMax = LABEL_MAX;
  protected readonly query = signal('');
  protected readonly active = signal(0);
  /** The label whose colour is being picked; `null` while labels are. */
  protected readonly coloring = signal<{ name: string; add: boolean } | null>(null);
  /** The labels the card had on opening: they go first and do not move as they are ticked. */
  private readonly first = signal<readonly string[]>([]);

  private readonly dropdown = viewChild.required(Dropdown);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  /**
   * The row under the mouse is the active one. Not a listener of the template: that one checks the
   * card again at every move, and here only a change of row does.
   */
  private readonly follow = effect((onCleanup) => {
    const list = this.list()?.nativeElement;
    if (!list) return;
    const move = (event: MouseEvent) => {
      const row = (event.target as Element).closest('[role="option"]');
      const index = row ? [...list.querySelectorAll('[role="option"]')].indexOf(row) : -1;
      if (index >= 0) this.active.set(index);
    };
    list.addEventListener('mousemove', move, { passive: true });
    onCleanup(() => list.removeEventListener('mousemove', move));
  });

  protected readonly placeholder = computed(() => {
    const coloring = this.coloring();
    return coloring ? `Color para «${coloring.name}»` : 'Buscar o crear etiquetas…';
  });

  private readonly found = computed(() => {
    const found = searchBy(this.options(), this.query(), (option) => option.name);
    const first = this.first();
    return {
      first: found.filter((option) => first.includes(option.name)),
      others: found.filter((option) => !first.includes(option.name)),
    };
  });

  protected readonly rows = computed<Row[]>(() => {
    if (this.coloring()) {
      return searchBy(LABEL_COLOR_CHOICES, this.query(), (choice) => choice.label).map(
        (choice) => ({ kind: 'color', ...choice }),
      );
    }
    const { first, others } = this.found();
    const name = newLabel(this.query(), this.options());
    return [
      ...[...first, ...others].map((option): Row => ({ kind: 'label', option })),
      ...(name ? [{ kind: 'create', name } as const] : []),
    ];
  });

  /** The row the heading of the labels the card did not have goes over; -1 for none. */
  protected readonly othersAt = computed(() => {
    const { first, others } = this.found();
    return !this.coloring() && others.length ? first.length : -1;
  });

  /** Opens the menu (the shortcut of the card). */
  show(): void {
    this.dropdown().show();
  }

  protected start(): void {
    this.first.set([...this.selected()]);
    this.toLabels();
    // On touch the keyboard would cover the options. The menu is hidden until it has its place.
    if (!prefersNativePickers()) setTimeout(() => this.field()?.nativeElement.focus());
  }

  protected search(text: string): void {
    this.query.set(text);
    this.active.set(0);
  }

  protected press(row: Row): void {
    if (row.kind === 'label') {
      this.toggled.emit(row.option.name);
    } else if (row.kind === 'create') {
      this.toColor(row.name, true);
    } else {
      const { name, add } = this.coloring()!;
      this.saved.emit({ name, color: row.color, add });
      if (add) this.finish();
      else this.toLabels();
    }
  }

  protected recolor(name: string, event: Event): void {
    event.stopPropagation();
    this.toColor(name, false);
  }

  protected key(event: KeyboardEvent): void {
    const count = this.rows().length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!count) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.active.update((active) => (active + step + count) % count);
      const row = this.field()
        ?.nativeElement.closest('.menu')
        ?.querySelector(`#label-option-${this.active()}`);
      row?.scrollIntoView?.({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const row = this.rows()[this.active()];
      if (row) this.press(row);
    } else if (event.key === 'Escape') {
      // One step back: from the colours to the labels, and from these out of the menu.
      event.stopPropagation();
      if (this.coloring()) this.toLabels();
      else this.finish();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      this.finish();
    }
  }

  protected keepFocus(event: Event): void {
    if (event.target !== this.field()?.nativeElement) event.preventDefault();
  }

  private toLabels(): void {
    this.coloring.set(null);
    this.search('');
  }

  private toColor(name: string, add: boolean): void {
    this.coloring.set({ name, add });
    this.search('');
  }

  private finish(): void {
    this.dropdown().close();
    this.dropdown().focus();
  }
}
