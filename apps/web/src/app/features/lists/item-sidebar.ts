import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  afterNextRender,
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
import { BottomSheet, type SheetState } from '../../core/ui/bottom-sheet';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { MarkdownEditor } from '../../core/ui/markdown-editor';
import { ScrollFade } from '../../core/ui/scroll-fade';
import { ScrollMore } from '../../core/ui/scroll-more';
import { injectIsPhone } from '../../core/ui/viewport';
import { NoticeService } from '../../core/ui/notice.service';
import { DRAFT_ID, columnHue, createRequest, hueStyle } from './board-logic';
import { itemToText } from './export-logic';
import { labelDot, labelOptions } from './label-logic';
import { LabelPicker } from './label-picker';
import { PriorityIcon } from './priority-icon';
import { StatusIcon, columnIcon } from './status-icon';
import {
  LEGACY_PRIORITY_KEY,
  PRIORITIES,
  PRIORITY_LABELS,
  priorityOf,
  type Priority,
} from './priority-logic';

/** What Tab stops at inside the modal. */
const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select, a[href], [tabindex]:not([tabindex="-1"])';

/**
 * A card of a board opened for editing, in one column: the title, under it its properties (when it
 * was created, state, priority, labels) with the buttons that copy and delete it, and then the
 * description, with air under it and three dots to go down while there is more. On a desktop it is a modal in the middle of the screen,
 * which closes with its X button, Escape or a click outside; on a phone it is a sheet that rises
 * from the bottom. The title and the description are saved when they lose the
 * focus and when it closes. The description is Markdown, with a switch between its source and
 * the formatted text (see `MarkdownEditor`).
 *
 * It also writes a new card (a draft, see `draftCard`): the panel opens with the cursor in the
 * title, and the card is created as soon as it has one (Enter, leaving the field or closing). Until
 * then the state, the priority and the labels chosen are kept by whoever owns the draft, and a
 * draft closed without a title leaves nothing behind.
 */
@Component({
  selector: 'app-item-sidebar',
  imports: [
    NgTemplateOutlet,
    Dropdown,
    BottomSheet,
    Icon,
    LabelPicker,
    MarkdownEditor,
    PriorityIcon,
    ScrollFade,
    ScrollMore,
    StatusIcon,
  ],
  host: {
    '(document:keydown.escape)': 'escape($event)',
    '(document:keydown.l)': 'openLabels($event)',
  },
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/modal';

    /* The whole screen dims behind the card, which sits in the middle of it. */
    .backdrop {
      @include modal.backdrop(var(--z-overlay));
      align-items: center;
      padding: var(--space-6);
      animation: fade-in 0.18s ease-out;

      &.leaving {
        animation: fade-out 0.16s ease-in forwards;
        pointer-events: none;
      }
    }

    .panel {
      @include modal.panel(960px);
      height: min(760px, 100%);
      overflow: hidden;
      outline: 0;
      animation: pop-in 0.2s cubic-bezier(0.2, 0, 0, 1);

      &.leaving {
        animation: pop-out 0.16s ease-in forwards;
      }

      /*
       * The title, the properties and the mode switch of the description stay in sight: only the
       * text of the description scrolls (inside the editor), over the strip with the three dots.
       */
      .content {
        flex: 1 1 auto;
        min-height: 0;
        padding: var(--space-5) var(--space-5) var(--space-2);
        overflow: hidden;
      }

      /* Many labels scroll in their place rather than push the description out. */
      .meta {
        max-height: 124px;
        overflow-y: auto;
      }

      /* The scrollbar goes at the edge of the panel, away from the text. */
      .description {
        --editor-bleed: var(--space-5);

        flex: 1 1 auto;
        min-height: 0;
      }

      .error {
        margin-bottom: var(--space-3);
      }
    }

    @keyframes pop-in {
      from {
        transform: scale(0.97);
        opacity: 0;
      }
    }

    @keyframes pop-out {
      to {
        transform: scale(0.97);
        opacity: 0;
      }
    }

    @keyframes fade-in {
      from {
        opacity: 0;
      }
    }

    @keyframes fade-out {
      to {
        opacity: 0;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .panel,
      .backdrop {
        animation: none;
      }
    }

    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-width: 0;
    }

    .head {
      display: flex;
      flex: none;
      align-items: flex-start;
      gap: var(--space-3);
    }

    /*
     * No header over it: the title of the card is the first thing of the sheet. The sheet has a
     * maximum height, so the whole card (title, properties, description) scrolls here.
     */
    .sheet-body {
      min-height: 0;
      scroll-padding-block: var(--space-6);
      padding: 0 var(--space-4);
      overflow-y: auto;
      overscroll-behavior: contain;
      /* The line being written is never dimmed. */
      mask-image: none;
    }

    .sheet-more {
      padding-block: var(--space-1) calc(var(--space-2) + env(safe-area-inset-bottom, 0px));
    }

    /* A long title wraps and grows down, never sideways. */
    .title {
      display: block;
      flex: 1 1 auto;
      min-width: 0;
      margin: 0;
      padding: var(--space-1) 0;
      border: 0;
      outline: 0;
      background: transparent;
      color: var(--text);
      font: inherit;
      font-size: var(--text-xl);
      font-weight: 600;
      line-height: 1.3;
      letter-spacing: -0.01em;
      resize: none;
      overflow: hidden;
      overflow-wrap: anywhere;
      field-sizing: content;
    }

    .description {
      flex: 1 0 auto;
      min-height: 220px;
    }

    /* Under the title: what the card is on the left, what can be done with it on the right. */
    .props {
      display: flex;
      flex: none;
      align-items: flex-start;
      gap: var(--space-2) var(--space-4);
      padding-bottom: var(--space-3);
      border-bottom: 1px solid var(--line-soft);
      color: color-mix(in srgb, var(--text) 72%, var(--muted));
    }

    .meta {
      display: flex;
      flex: 1 1 auto;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-2);
      min-width: 0;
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
      padding: 1px var(--space-1) 1px var(--space-2);
      color: inherit;
      font-size: var(--text-xs);
    }

    /* The chip is the shared .tag-chip; the button takes the place of its end. */
    .tag-chip button {
      display: inline-flex;
      padding: 1px;
      border: 0;
      border-radius: 3px;
      background: none;
      color: inherit;
      opacity: 0.6;
      cursor: pointer;

      &:hover {
        opacity: 1;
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
      font-size: var(--text-sm);
    }

    .error {
      margin: 0;
    }

    @include bp.below(tablet) {
      .props {
        flex-direction: column;
      }

      .actions {
        width: 100%;

        .btn {
          flex: 1 1 0;
          min-height: var(--touch-target);
        }
      }

      .title {
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    <ng-template #content>
      <div class="content" (mousedown)="releaseFocus($event)">
        <div class="head">
          <textarea
            #titleInput
            class="title"
            rows="1"
            autocomplete="off"
            [maxLength]="titleMax"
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
              class="btn ghost icon close"
              aria-label="Cerrar"
              title="Cerrar (Esc)"
              (click)="close($event)"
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
    </ng-template>

    @if (phone()) {
      <app-bottom-sheet
        [label]="draft() ? 'Nueva tarjeta' : 'Editar tarjeta'"
        [collapsible]="false"
        bare
        [(state)]="sheet"
      >
        <div class="sheet-body" appScrollFade #fade="scrollFade">
          <ng-container *ngTemplateOutlet="content" />
        </div>
        <app-scroll-more class="sheet-more" [of]="fade" />
      </app-bottom-sheet>
    } @else {
      <div
        class="backdrop"
        [class.leaving]="leaving()"
        (mousedown)="pressBackdrop($event)"
        (click)="clickBackdrop($event)"
      >
        <div
          #panel
          class="panel"
          role="dialog"
          aria-modal="true"
          tabindex="-1"
          (keydown.tab)="keepTab($event)"
          (keydown.shift.tab)="keepTab($event)"
          [class.leaving]="leaving()"
          [attr.aria-label]="draft() ? 'Nueva tarjeta' : 'Editar tarjeta'"
        >
          <ng-container *ngTemplateOutlet="content" />
        </div>
      </div>
    }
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

  protected readonly phone = injectIsPhone();
  protected readonly sheet = signal<SheetState>('expanded');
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
  /** The panel is sliding out: it tells its owner once it is gone. */
  protected readonly leaving = signal(false);
  private leaveTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly labelPicker = viewChild(LabelPicker);
  private readonly titleField = viewChild<ElementRef<HTMLTextAreaElement>>('titleInput');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The press that ends in a click on the backdrop started on it too (not a selection dragged out). */
  private pressedOutside = false;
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
    // The sheet closes with a drag, its backdrop or Escape: the panel's close is the same.
    effect(() => {
      if (this.sheet() === 'closed') untracked(() => this.closed.emit());
    });
    // A new card starts with the cursor in its title.
    effect(() => {
      const field = this.titleField()?.nativeElement;
      if (field && this.draft()) untracked(() => field.focus());
    });
    // The modal takes the focus (a new card gives it to its title instead), so Escape and the
    // keyboard act on it; on closing it goes back to where it was, usually the card.
    const opener = typeof document === 'undefined' ? null : document.activeElement;
    afterNextRender(() => {
      if (!this.draft()) this.panel()?.nativeElement.focus({ preventScroll: true });
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.leaveTimer);
      this.commit();
      this.destroyed = true;
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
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

  /**
   * Escape closes it with the focus in it, or lost to the page when what had it went away (a
   * removed label); a menu or field inside that uses the key stops it first.
   */
  protected escape(event: Event): void {
    const target = event.target as Node;
    if (target === document.body || this.host.nativeElement.contains(target)) this.close(event);
  }

  /** Tab goes round the modal and never reaches the board behind it. */
  protected keepTab(event: Event): void {
    const panel = this.panel()?.nativeElement;
    if (!panel) return;
    const stops = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (element) => !element.closest('[hidden]'),
    );
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return;
    const back = (event as KeyboardEvent).shiftKey;
    const active = document.activeElement;
    if (back && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!back && active === last) {
      event.preventDefault();
      first.focus();
    }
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

  /**
   * A press on empty space of the editor takes the focus out of the text being edited; on a desktop
   * it goes to the modal itself, so Escape still closes it.
   */
  protected releaseFocus(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, button, .p-select, app-markdown-editor')) return;
    const panel = this.panel()?.nativeElement;
    if (panel) {
      panel.focus();
    } else {
      (document.activeElement as HTMLElement | null)?.blur();
    }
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

  /*
   * Methods, not expressions in the template: Angular cancels an event whose listener returns
   * false, and a cancelled press never puts the cursor in a field nor opens a link of the modal.
   */
  protected pressBackdrop(event: Event): void {
    this.pressedOutside = event.target === event.currentTarget;
  }

  protected clickBackdrop(event: Event): void {
    if (this.pressedOutside && event.target === event.currentTarget) this.close(event);
  }

  protected close(event: Event): void {
    event.stopPropagation();
    this.commit();
    this.dismiss();
  }

  /** Fades out (on a desktop, unless motion is reduced) and then says it is closed. */
  private dismiss(): void {
    if (this.leaving()) return;
    const still =
      this.phone() ||
      (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (still) {
      this.closed.emit();
      return;
    }
    this.leaving.set(true);
    this.leaveTimer = setTimeout(() => this.closed.emit(), 160);
  }
}
