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
import type { Item, List, UpdateList } from '@rayrecords/shared';
import type { Observable } from 'rxjs';
import { apiErrorMessage } from '../../core/api/errors';
import { Icon } from '../../core/ui/icon';
import { SideMenuDialog } from '../../core/ui/side-menu-dialog';
import { ColumnEditor } from './column-editor';
import {
  buildColumns,
  buildFieldDefs,
  newColumn,
  newField,
  type DraftColumn,
  type DraftField,
  type DraftRow,
} from './create-logic';
import { aliasError, cleanAlias } from './lists-logic';
import { ListsStore } from './lists.store';
import {
  LIST_ICONS,
  MAX_COLUMNS,
  MAX_FIELDS,
  cardsPerColumn,
  columnDeleteBlock,
  columnsToDrafts,
  deleteWarning,
  fieldsToDrafts,
  settingsProblem,
  settingsSections,
  type SettingsSectionId,
} from './settings-logic';

/**
 * Settings of a list, in a dialog with a menu on the left. General: name, icon and the capture
 * alias (the shortcut typed in the palette). Columns (boards and tables only): rename, colour or
 * kind, options, order, add, delete; existing columns keep their key, so nothing stored is lost: a
 * deleted table column only hides its data, and a board column that still holds cards cannot be
 * deleted. Danger zone: archive (reversible) and delete for good, which asks first and says how
 * many items go with the list. General and Columns share one Save; a click outside does not close
 * the dialog while there are unsaved changes.
 */
@Component({
  selector: 'app-list-settings',
  imports: [SideMenuDialog, ColumnEditor, Icon],
  styles: `
    @use '../../core/ui/surface';

    .form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    h3 {
      font-size: var(--text-lg);
      font-weight: 600;
    }

    .icons {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
      gap: var(--space-1);
    }

    .icon-choice {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      aspect-ratio: 1;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--muted);
      font-size: 20px;
      cursor: pointer;

      &:hover {
        background: var(--control);
        color: var(--text);
      }

      &[aria-pressed='true'] {
        background: var(--tint);
        color: var(--tint-text);
      }
    }

    .zone {
      @include surface.inset;

      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .zone-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
  `,
  template: `
    <app-side-menu-dialog
      header="Configurar la lista"
      [open]="open()"
      [sections]="sections()"
      [(active)]="active"
      [locked]="dirty()"
      [hasFooter]="true"
      (closed)="cancel()"
    >
      @switch (active()) {
        @case ('general') {
          <form class="form" novalidate (submit)="save($event)">
            <label class="field">
              <span>Nombre de la lista</span>
              <input
                #nameInput
                class="input"
                type="text"
                autocomplete="off"
                required
                maxlength="80"
                [value]="name()"
                (input)="name.set(nameInput.value)"
              />
            </label>

            <label class="field">
              <span>Atajo de captura rápida (opcional)</span>
              <input
                #aliasInput
                class="input alias"
                type="text"
                autocomplete="off"
                autocapitalize="none"
                maxlength="20"
                placeholder="Sin espacios, p. ej. libro"
                [attr.aria-invalid]="aliasProblem() ? 'true' : null"
                [value]="alias()"
                (input)="alias.set(aliasInput.value)"
              />
              @if (aliasProblem(); as problem) {
                <span class="field-error">{{ problem }}</span>
              } @else {
                <span class="hint">
                  En la paleta, escribe «{{ aliasExample() }}: título» para añadir un elemento a
                  esta lista.
                </span>
              }
            </label>

            <fieldset>
              <legend>Icono</legend>
              <div class="icons">
                <button
                  type="button"
                  class="icon-choice"
                  aria-label="Sin icono"
                  title="Sin icono"
                  [attr.aria-pressed]="icon() === ''"
                  (click)="icon.set('')"
                >
                  <app-icon name="minus" />
                </button>
                @for (choice of icons; track choice) {
                  <button
                    type="button"
                    class="icon-choice"
                    [attr.aria-label]="'Icono ' + choice"
                    [title]="choice"
                    [attr.aria-pressed]="icon() === choice"
                    (click)="icon.set(choice)"
                  >
                    <app-icon [name]="choice" />
                  </button>
                }
              </div>
            </fieldset>
          </form>
        }

        @case ('columns') {
          <div class="form">
            @if (list().board) {
              <app-column-editor
                mode="board"
                [rows]="columns()"
                [max]="maxColumns"
                [deleteBlock]="deleteBlock"
                (rowsChange)="setColumns($event)"
                (add)="addColumn()"
              />
              <p class="hint">
                Arrastra el asa para cambiar el orden. Una columna con tarjetas no se puede borrar:
                muévelas antes a otra.
              </p>
            } @else {
              <app-column-editor
                mode="table"
                removeHint="Quitar la columna (sus datos se conservan, solo se ocultan)"
                [rows]="fields()"
                [max]="maxFields"
                (rowsChange)="setFields($event)"
                (add)="addField()"
              />
              <p class="hint">
                Arrastra el asa para cambiar el orden. Quitar una columna solo la oculta: sus datos
                siguen guardados en cada fila.
              </p>
            }
          </div>
        }

        @case ('danger') {
          <div class="form">
            <section class="zone">
              <h3>Archivar la lista</h3>
              <p>
                Deja de aparecer en las listas y su atajo de captura deja de funcionar. Los
                elementos se conservan y puedes recuperarla desde las listas archivadas.
              </p>
              <div class="zone-actions">
                <button type="button" class="btn archive" [disabled]="busy()" (click)="archive()">
                  Archivar lista
                </button>
              </div>
            </section>

            <section class="zone">
              <h3>Eliminar la lista</h3>
              <p class="warning">{{ warning() }}</p>
              <div class="zone-actions">
                @if (confirmingDelete()) {
                  <button
                    type="button"
                    class="btn danger confirm-delete"
                    [disabled]="busy()"
                    (click)="remove()"
                  >
                    Sí, eliminar para siempre
                  </button>
                  <button
                    type="button"
                    class="btn"
                    [disabled]="busy()"
                    (click)="confirmingDelete.set(false)"
                  >
                    No, conservarla
                  </button>
                } @else {
                  <button
                    type="button"
                    class="btn danger ask-delete"
                    (click)="confirmingDelete.set(true)"
                  >
                    Eliminar lista…
                  </button>
                }
              </div>
            </section>
          </div>
        }
      }

      <div dialogFooter class="dialog-foot">
        @if (error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
        <span class="spacer"></span>
        <button type="button" class="btn" (click)="cancel()">
          {{ dirty() ? 'Cancelar' : 'Cerrar' }}
        </button>
        <button
          type="button"
          class="btn primary save"
          [disabled]="!!problem() || !dirty() || saving()"
          [title]="problem() ?? ''"
          (click)="save($event)"
        >
          Guardar
        </button>
      </div>
    </app-side-menu-dialog>
  `,
})
export class ListSettings {
  private readonly store = inject(ListsStore);

  readonly list = input.required<List>();
  /** The dialog is shown; the drafts are rebuilt from the list each time it opens. */
  readonly open = input(false);
  /** The list's cards, to know which board columns still hold some; `null` while not known. */
  readonly items = input<Item[] | null>(null);

  /** Closed without saving. */
  readonly closed = output<void>();
  /** Saved: the list as the API returned it. */
  readonly saved = output<List>();
  /** The list was archived from the danger zone. */
  readonly archived = output<List>();
  /** The list was deleted from the danger zone. */
  readonly removed = output<List>();

  protected readonly maxColumns = MAX_COLUMNS;
  protected readonly maxFields = MAX_FIELDS;
  protected readonly icons = LIST_ICONS;

  protected readonly active = signal<SettingsSectionId>('general');
  protected readonly sections = computed(() => settingsSections(this.list()));

  protected readonly name = signal('');
  protected readonly alias = signal('');
  /** The icon name as it will be saved; `''` is no icon. */
  protected readonly icon = signal('');
  protected readonly columns = signal<DraftColumn[]>([]);
  protected readonly fields = signal<DraftField[]>([]);
  protected readonly error = signal('');
  protected readonly saving = signal(false);
  /** An archive or delete request is on its way. */
  protected readonly busy = signal(false);
  protected readonly confirmingDelete = signal(false);

  private nextId = 1;
  /** Every key the list had when the dialog opened: new columns never reuse one. */
  private reserved: string[] = [];

  protected readonly rows = computed(() => (this.list().board ? this.columns() : this.fields()));
  private readonly rowKind = computed(() => {
    const list = this.list();
    if (list.board) return 'column';
    return list.fieldDefs.length > 0 ? 'field' : 'none';
  });

  protected readonly aliasProblem = computed(() => aliasError(cleanAlias(this.alias())));
  protected readonly aliasExample = computed(() => cleanAlias(this.alias()) || 'alias');

  protected readonly problem = computed(
    () => settingsProblem(this.name(), this.rows(), this.rowKind()) ?? this.aliasProblem(),
  );

  protected readonly warning = computed(() => {
    const items = this.items();
    return deleteWarning(items ? items.length : null);
  });

  /** Anything different from what is saved. */
  protected readonly dirty = computed(() => {
    const list = this.list();
    if (this.name().trim() !== list.name) return true;
    if (cleanAlias(this.alias()) !== (list.captureAlias ?? '')) return true;
    if (this.icon() !== (list.icon ?? '')) return true;
    const board = list.board;
    if (board) {
      const now = this.columns().map((c) => [
        c.key ?? null,
        c.label.trim(),
        c.color ?? null,
        c.icon ?? null,
      ]);
      const before = board.columns.map((c) => [c.key, c.label, c.color ?? null, c.icon ?? null]);
      return JSON.stringify(now) !== JSON.stringify(before);
    }
    const now = this.fields().map((f) => [
      f.key ?? null,
      f.label.trim(),
      f.type,
      f.type === 'select' ? f.options : [],
    ]);
    const before = list.fieldDefs.map((f) => [
      f.key,
      f.label,
      f.type,
      f.type === 'select' ? (f.options ?? []) : [],
    ]);
    return JSON.stringify(now) !== JSON.stringify(before);
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => this.reset());
    });
  }

  private reset(): void {
    const list = this.list();
    this.active.set('general');
    this.name.set(list.name);
    this.alias.set(list.captureAlias ?? '');
    this.icon.set(list.icon ?? '');
    this.error.set('');
    this.saving.set(false);
    this.busy.set(false);
    this.confirmingDelete.set(false);
    this.reserved = [
      ...list.fieldDefs.map((f) => f.key),
      ...(list.board?.columns.map((c) => c.key) ?? []),
    ];
    this.nextId = 1;
    this.columns.set(columnsToDrafts(list.board?.columns ?? [], this.nextId));
    this.nextId += this.columns().length;
    this.fields.set(fieldsToDrafts(list.fieldDefs, this.nextId));
    this.nextId += this.fields().length;
  }

  /** Why each board column cannot be deleted (cards in a deleted column would be orphaned). */
  private readonly blocks = computed(() => {
    // The API does not check cards when columns change, so count them here.
    const counts = cardsPerColumn(this.items() ?? []);
    const columns = this.columns();
    return new Map(columns.map((c) => [c.id, columnDeleteBlock(c, counts, columns.length)]));
  });

  /** While the cards are not known, no column can be deleted (the API does not check them). */
  protected readonly deleteBlock = (column: DraftColumn): string | null =>
    this.items() ? (this.blocks().get(column.id) ?? null) : 'Comprobando las tarjetas…';

  protected cancel(): void {
    this.closed.emit();
  }

  // Rows: the editor changes them, the dialog only adds new ones

  protected setFields(rows: DraftRow[]): void {
    this.fields.set(rows as DraftField[]);
  }

  protected setColumns(rows: DraftRow[]): void {
    this.columns.set(rows as DraftColumn[]);
  }

  protected addField(): void {
    this.fields.update((all) => [...all, newField(this.nextId++)]);
  }

  protected addColumn(): void {
    this.columns.update((all) => [...all, newColumn(this.nextId++, all)]);
  }

  // Saving

  protected save(event: Event): void {
    event.preventDefault();
    if (this.problem() || !this.dirty() || this.saving()) return;
    const list = this.list();
    const name = this.name().trim();
    const alias = cleanAlias(this.alias());
    // `fieldDefs` is always sent for tables and boards: the API's edit schema clears it when absent.
    const input: UpdateList = {
      name,
      ...(alias !== (list.captureAlias ?? '') && { captureAlias: alias || null }),
      ...(this.icon() !== (list.icon ?? '') && { icon: this.icon() }),
      ...(list.board
        ? {
            fieldDefs: list.fieldDefs,
            board: { columns: buildColumns(this.columns(), this.reserved) },
          }
        : list.fieldDefs.length > 0
          ? { fieldDefs: buildFieldDefs(this.fields(), this.reserved) }
          : {}),
    };
    this.saving.set(true);
    this.error.set('');
    this.store.update(list, input).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.saved.emit(saved);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(error));
        // The only error that belongs to a section is the alias in use.
        if (input.captureAlias) this.active.set('general');
      },
    });
  }

  // Danger zone

  protected archive(): void {
    this.act(this.store.archive(this.list()), (list) => this.archived.emit(list));
  }

  protected remove(): void {
    const list = this.list();
    this.act(this.store.remove(list), () => this.removed.emit(list));
  }

  private act<T>(request: Observable<T>, done: (value: T) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    request.subscribe({
      next: (value) => {
        this.busy.set(false);
        done(value);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }
}
