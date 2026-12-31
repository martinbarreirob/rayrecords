import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  ITEM_TITLE_MAX,
  columnIcon,
  type BoardColumn,
  type ColumnIcon,
  type Extra,
  type Item,
  type List,
  type ListLabel,
  type UpdateItem,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { formatDate, formatDateTime } from '../../core/format';
import { RefreshBus } from '../../core/refresh';
import { COPY_FAILED, copyText } from '../../core/text-export';
import { CardModal } from '../../core/ui/card-modal';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { MarkdownEditor } from '../../core/ui/markdown-editor';
import { injectIsPhone } from '../../core/ui/viewport';
import { NoticeService } from '../../core/ui/notice.service';
import { DRAFT_ID, columnHue, createRequest, hueStyle } from './board-logic';
import { itemToText } from './export-logic';
import { labelDot, labelOptions } from './label-logic';
import { LabelPicker } from './label-picker';
import { PriorityIcon } from './priority-icon';
import { StatusIcon } from './status-icon';
import {
  LEGACY_PRIORITY_KEY,
  PRIORITIES,
  PRIORITY_LABELS,
  priorityOf,
  type Priority,
} from './priority-logic';

/**
 * A card of a board opened for editing, in one column: the title, under it its properties (when it
 * was created, state, priority, labels) with the buttons that copy and delete it, and then the
 * description, in the frame of `CardModal`. The title and the description are saved when they lose
 * the focus and when it closes. The description is Markdown, with a switch between its source and the
 * formatted text (see `MarkdownEditor`).
 *
 * It also writes a new card (a draft, see `draftCard`): the panel opens with the cursor in the
 * title, and the card is created as soon as it has one (Enter, leaving the field or closing). Until
 * then the state, the priority and the labels chosen are kept by whoever owns the draft, and a
 * draft closed without a title leaves nothing behind.
 */
@Component({
  selector: 'app-item-sidebar',
  imports: [CardModal, Dropdown, Icon, LabelPicker, MarkdownEditor, PriorityIcon, StatusIcon],
  host: { '(document:keydown.l)': 'openLabels($event)' },
  styles: `
    @use '../../core/ui/title-field' as *;
    @use '../../core/ui/breakpoints' as bp;

    app-card-modal {
      --modal-width: 960px;
      --modal-height: min(760px, 100%);
    }

    /*
     * The title, the properties and the mode switch of the description stay in sight: only the text
     * of the description scrolls (inside the editor). On a phone the whole card scrolls instead.
     */
    .content {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: var(--space-3);
      min-width: 0;
      min-height: 0;
      padding: 28px 28px var(--space-2);
    }

    .head {
      display: flex;
      flex: none;
      align-items: flex-start;
      gap: var(--space-3);
    }

    .title {
      @include title-field;

      display: block;
      margin: 0;
    }

    /* The scrollbar goes at the edge of the panel, away from the text. */
    .description {
      --editor-bleed: 28px;

      flex: 1 1 auto;
      min-height: 0;
    }

    /* Under the title: what the card is on the left, what can be done with it on the right. */
    .props {
      display: flex;
      flex: none;
      align-items: flex-start;
      gap: var(--space-2) var(--space-4);
      padding-bottom: var(--space-3);
      border-bottom: 1px solid var(--line);
    }

    .meta {
      display: flex;
      flex: 1 1 auto;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-2);
      min-width: 0;

      /* Many labels scroll in their place rather than push the description out. */
      @include bp.from(tablet) {
        max-height: 124px;
        overflow-y: auto;
      }
    }

    .created {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--control-height);
      margin-right: var(--space-1);
      color: var(--muted);
      font-size: var(--text-sm);
      white-space: nowrap;
    }

    .actions {
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--control-height);
    }

    /* The labels fill the space there is, one after another, and the "+" comes last. */
    .tags {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1);
    }

    .tags .tag-chip {
      min-height: 28px;
      padding-right: var(--space-1);
      font-size: var(--text-sm);
    }

    /* The chip is the shared .tag-chip; the button takes the place of its end. */
    .tag-chip button {
      display: inline-grid;
      place-items: center;
      width: 20px;
      height: 20px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: none;
      color: inherit;
      cursor: pointer;

      &:hover {
        background: var(--control-hover);
        color: var(--text);
      }
    }

    .no-priority {
      width: 1.2em;
      height: 1.2em;
      border: 1.5px dashed var(--line-strong);
      border-radius: 50%;
    }

    .choice {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      font-weight: 500;
    }

    .error {
      margin: 0 0 var(--space-3);
    }

    @include bp.below(tablet) {
      .content {
        padding: 0;
      }

      .description {
        min-height: 220px;
      }

      .error {
        margin-bottom: 0;
      }

      .props {
        flex-direction: column;
      }

      .actions {
        width: 100%;

        .btn {
          flex: 1 1 0;
        }
      }

      .title {
        min-height: var(--touch-target);
      }

      .tags {
        gap: var(--space-2) var(--space-1);
      }

      .tags .tag-chip {
        min-height: 32px;
      }

      /* As far as the next chip lets it. */
      .tag-chip button {
        --touch-target: 40px;
      }
    }
  `,
  template: `
    <app-card-modal
      [label]="name()"
      [heading]="phone() ? name() : ''"
      [guarded]="false"
      (closing)="commit()"
      (closed)="closed.emit()"
    >
      <div class="content" (mousedown)="releaseFocus($event)">
        <div class="head">
          <textarea
            #titleInput
            class="title"
            rows="1"
            autocomplete="off"
            [maxLength]="titleMax"
            [attr.data-autofocus]="draft() ? '' : null"
            aria-label="Título"
            [placeholder]="draft() ? 'Título de la tarjeta' : ''"
            [value]="title()"
            (input)="typeTitle(titleInput)"
            (keydown.enter)="descriptionInput.focus(); $event.preventDefault()"
            (blur)="commit(); titleInput.value = title()"
          ></textarea>
          @if (!phone()) {
            <button
              type="button"
              class="btn ghost icon sm close"
              aria-label="Cerrar"
              title="Cerrar (Esc)"
              (click)="modal().close()"
            >
              <app-icon name="x" />
            </button>
          }
        </div>

        <div class="props">
          <div class="meta" role="group" aria-label="Propiedades">
            @if (!draft()) {
              <span class="created" [title]="'Creada el ' + createdAt()">
                <app-icon name="calendar" />{{ createdOn() }}
              </span>
            }
            <app-dropdown label="Cambiar el estado">
              <span trigger [class]="'choice hue-' + state().hue" [style]="state().style">
                <app-status-icon [kind]="state().icon" />{{ state().label }}
              </span>
              <div panel class="dd-menu" role="listbox" aria-label="Estado">
                @for (column of columns(); track column.key; let i = $index) {
                  <button
                    type="button"
                    data-pick
                    role="option"
                    [class]="'dd-opt hue-' + hue(column, i)"
                    [style]="hueStyle(column.color)"
                    [attr.aria-selected]="item().column === column.key"
                    (click)="moveTo.emit(column.key)"
                  >
                    <app-status-icon [kind]="iconOf(column, i)" />{{ column.label }}
                  </button>
                }
              </div>
            </app-dropdown>
            <app-dropdown label="Cambiar la prioridad">
              <span trigger class="choice">
                @if (priority(); as value) {
                  <app-priority-icon [priority]="value" />
                } @else {
                  <span class="no-priority" aria-hidden="true"></span>
                }
                {{ priority() ? labels[priority()!] : 'Sin prioridad' }}
              </span>
              <div panel class="dd-menu" role="listbox" aria-label="Prioridad">
                @for (option of priorityOptions; track option.label) {
                  <button
                    type="button"
                    data-pick
                    role="option"
                    class="dd-opt"
                    [attr.aria-selected]="option.value === priority()"
                    (click)="setPriority(option.value)"
                  >
                    @if (option.value) {
                      <app-priority-icon [priority]="option.value" />
                    } @else {
                      <span class="no-priority" aria-hidden="true"></span>
                    }
                    {{ option.label }}
                  </button>
                }
              </div>
            </app-dropdown>
            <div class="tags" role="list" aria-label="Etiquetas">
              @for (tag of tags(); track tag) {
                <span class="tag-chip" role="listitem"
                  ><span [class]="dot(tag)"></span>{{ tag }}
                  <button
                    type="button"
                    class="tap"
                    [attr.aria-label]="'Quitar la etiqueta ' + tag"
                    (click)="toggleTag(tag)"
                  >
                    <app-icon name="x" />
                  </button>
                </span>
              }
              <app-label-picker
                [selected]="tags()"
                [options]="labelOptions()"
                (toggled)="toggleTag($event)"
                (saved)="saveLabel($event)"
              />
            </div>
          </div>
          <div class="actions">
            @if (list() && title().trim()) {
              <button
                type="button"
                class="btn sm"
                data-copy
                title="Copiar la tarjeta como texto"
                (click)="copy()"
              >
                <app-icon [name]="copied() ? 'check' : 'copy'" />
                {{ copied() ? 'Copiado' : 'Copiar' }}
              </button>
            }
            @if (!draft()) {
              <button type="button" class="btn sm danger" (click)="remove.emit()">
                <app-icon name="trash" />
                Eliminar
              </button>
            }
          </div>
        </div>

        <app-markdown-editor
          #descriptionInput
          class="description"
          label="Descripción"
          placeholder="Añade una descripción: detalles, enlaces, lo que haga falta…"
          [scrolls]="!phone()"
          [value]="text()"
          (valueChange)="text.set($event)"
          (blurred)="commit()"
        />

        @if (error(); as message) {
          <p class="alert error" role="alert">{{ message }}</p>
        }
      </div>
    </app-card-modal>
  `,
})
export class ItemSidebar {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly bus = inject(RefreshBus);

  readonly item = input.required<Item>();
  readonly columns = input<BoardColumn[]>([]);
  /** The list of the card; with it the card can be copied as text. */
  readonly list = input<List>();
  /** The labels the cards of the list carry, kept with a colour or not. */
  readonly usedTags = input<readonly string[]>([]);

  readonly moveTo = output<string>();
  readonly remove = output<void>();
  readonly closed = output<void>();
  /** The draft changed (labels, priority) before it was saved. */
  readonly draftChange = output<Item>();
  /** The draft has a title and is now a card. */
  readonly created = output<Item>();

  /** The card is being written and does not exist yet. */
  protected readonly draft = computed(() => this.item().id === DRAFT_ID);

  protected readonly name = computed(() => (this.draft() ? 'Nueva tarjeta' : 'Editar tarjeta'));

  protected readonly phone = injectIsPhone();
  protected readonly title = signal('');
  protected readonly text = signal('');
  protected readonly error = signal('');
  /** The card was just copied: the button says so until the card or what is typed changes. */
  protected readonly copied = linkedSignal({
    source: () => [this.item(), this.title(), this.text()],
    computation: () => false,
  });
  protected readonly titleMax = ITEM_TITLE_MAX;
  /** Changes of the labels on their way to the API. */
  private savingTags = 0;
  /** The labels of the card, as they are being changed: a reload halfway does not undo them. */
  protected readonly tags = linkedSignal<Item, string[]>({
    source: () => this.item(),
    computation: (item, previous) =>
      previous && this.savingTags > 0 && previous.source.id === item.id
        ? previous.value
        : item.tags,
  });
  /** What the menu of labels offers: the ones kept in the list and any other its cards use. */
  protected readonly labelOptions = computed(() =>
    labelOptions(this.list()?.labels, [...this.usedTags(), ...this.tags()]),
  );
  protected readonly dot = (tag: string) => labelDot(this.list()?.labels, tag);
  protected readonly modal = viewChild.required(CardModal);
  private readonly labelPicker = viewChild(LabelPicker);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly priority = computed(() => priorityOf(this.item()));
  protected readonly createdOn = computed(() => formatDate(this.item().createdAt));
  protected readonly createdAt = computed(() => formatDateTime(this.item().createdAt));
  protected readonly labels = PRIORITY_LABELS;
  protected readonly priorityOptions: { value: Priority | null; label: string }[] = [
    { value: null, label: 'Sin prioridad' },
    ...PRIORITIES.map((value) => ({ value, label: PRIORITY_LABELS[value] })),
  ];
  protected readonly state = computed(() => {
    const index = this.columns().findIndex((column) => column.key === this.item().column);
    const column = this.columns()[index];
    return {
      label: column?.label ?? 'Sin estado',
      hue: column ? this.hue(column, index) : 'blue',
      style: column ? hueStyle(column.color) : null,
      icon: column ? this.iconOf(column, index) : ('todo' as ColumnIcon),
    };
  });

  /** The card the fields were filled from: a change of card saves the previous one first. */
  private current: Item | null = null;
  /** The draft is on its way to the API: it is not sent twice. */
  private creating = false;
  private destroyed = false;

  constructor() {
    effect(() => {
      const item = this.item();
      untracked(() => this.show(item));
    });
    inject(DestroyRef).onDestroy(() => {
      this.commit();
      this.destroyed = true;
    });
  }

  /** Fills the fields from the card; the same card again (after a reload) leaves what is typed. */
  private show(item: Item): void {
    if (this.current?.id === item.id) {
      this.current = item;
      return;
    }
    this.commit();
    this.current = item;
    this.title.set(item.title);
    this.text.set(item.text ?? '');
    this.error.set('');
  }

  protected readonly hueStyle = hueStyle;

  protected hue(column: BoardColumn, index: number): string {
    return columnHue(column.label, index, column.color);
  }

  protected iconOf(column: BoardColumn, index: number): ColumnIcon {
    return columnIcon(column, index, this.columns().length);
  }

  protected setPriority(value: Priority | null): void {
    const legacy: Record<string, null> =
      LEGACY_PRIORITY_KEY in this.item().extra ? { [LEGACY_PRIORITY_KEY]: null } : {};
    this.patch(this.item().id, { extra: { priority: value, ...legacy } });
  }

  /** The title is one line that wraps: a line break pasted into it becomes a space. */
  protected typeTitle(field: HTMLTextAreaElement): void {
    if (/[\r\n]/.test(field.value)) {
      const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ');
      // The cursor stays after what was pasted, not at the end.
      const caret = oneLine(field.value.slice(0, field.selectionStart)).length;
      field.value = oneLine(field.value);
      field.setSelectionRange(caret, caret);
    }
    this.title.set(field.value);
  }

  /** Copies the card as Markdown, with the title and the description as they are being written. */
  protected copy(): void {
    const list = this.list();
    if (!list) return;
    const text = itemToText(list, {
      ...this.item(),
      title: this.title().trim(),
      text: this.text(),
    });
    void copyText(text).then((copied) => {
      this.copied.set(copied);
      if (!copied) this.error.set(COPY_FAILED);
    });
  }

  /** A press on empty space of the editor takes the focus out of the text being edited. */
  protected releaseFocus(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, button, .p-select, app-markdown-editor')) return;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Puts a label on the card, or takes it off if it has it. */
  protected toggleTag(tag: string): void {
    const tags = this.tags();
    this.setTags(tags.includes(tag) ? tags.filter((one) => one !== tag) : [...tags, tag]);
  }

  /** Keeps a label with its colour in the list and, when the card does not have it, puts it on. */
  protected saveLabel(label: ListLabel & { add: boolean }): void {
    const list = this.list();
    if (!list) return;
    const { name, color, add } = label;
    const id = this.item().id;
    this.api.saveListLabel(list.id, { name, color }).subscribe({
      next: () => {
        this.error.set('');
        this.bus.changed();
        // The card may have been changed for another meanwhile.
        if (add && this.item().id === id && !this.tags().includes(name)) this.toggleTag(name);
      },
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  /** The labels show at once; several in a row are saved each over the one before. */
  private setTags(tags: string[]): void {
    this.tags.set(tags);
    if (!this.draft()) this.savingTags++;
    this.patch(this.item().id, { tags });
  }

  /** «L» opens the labels, unless something is being typed. */
  protected openLabels(event: Event): void {
    const target = event.target as HTMLElement;
    if (target !== document.body && !this.host.nativeElement.contains(target)) return;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault();
    this.labelPicker()?.show();
  }

  /** Saves a change of the card and tells the other screens; `onSaved` runs when it went through. */
  private patch(id: string, update: UpdateItem, onSaved?: () => void): void {
    if (id === DRAFT_ID) {
      // Nothing to save yet: the choice travels with the draft and is sent when it is created.
      const item = this.item();
      const extra: Extra = { ...item.extra };
      for (const [key, value] of Object.entries(update.extra ?? {})) {
        if (value === null) delete extra[key];
        else extra[key] = value;
      }
      this.draftChange.emit({ ...item, tags: update.tags ?? item.tags, extra });
      return;
    }
    this.api.updateItem(id, update).subscribe({
      next: () => {
        if (update.tags) this.savingTags--;
        onSaved?.();
        this.error.set('');
        this.bus.changed();
      },
      error: (error: unknown) => {
        if (update.tags) {
          this.savingTags--;
          this.tags.set(this.item().tags);
        }
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  /** Saves the title and the description if they changed; an empty title goes back to the old one. */
  protected commit(): void {
    const item = this.current;
    if (!item) return;
    const title = this.title().trim();
    const text = this.text().trim();
    if (!title) {
      this.title.set(item.title);
      return;
    }
    if (item.id === DRAFT_ID) {
      this.create(item, title, text);
      return;
    }
    if (title === item.title && text === (item.text ?? '')) return;
    this.patch(item.id, { title, text: text || null }, () => {
      // The saved values are now the card's, so leaving it does not save them again.
      const saved: Item = { ...item, title };
      if (text) saved.text = text;
      else delete saved.text;
      this.current = saved;
    });
  }

  /** Turns the draft into a card, with everything chosen for it so far. */
  private create(draft: Item, title: string, text: string): void {
    if (this.creating) return;
    this.creating = true;
    this.api.createItem(createRequest(draft, title, text)).subscribe({
      next: (card) => {
        this.creating = false;
        this.error.set('');
        this.bus.changed();
        this.notices.done(`«${card.title}» añadido.`);
        if (this.destroyed) return;
        // Still on screen: the new card takes the place of the draft, so when the owner hands it
        // over it is the same card and what is typed stays.
        if (this.current?.id === DRAFT_ID) this.current = card;
        this.created.emit(card);
      },
      error: (error: unknown) => {
        this.creating = false;
        this.error.set(apiErrorMessage(error));
      },
    });
  }
}
