import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { Editor } from '@tiptap/core';
import { ScrollFade } from './scroll-fade';
import { ScrollMore } from './scroll-more';

/** How the text is shown: formatted, or as its Markdown source to write it. */
type MarkdownMode = 'view' | 'edit';

/**
 * A text written as Markdown, with two modes chosen with a switch at its top right («Editar»
 * first, then «Vista», as in a code editor with its preview): «Editar» shows the Markdown source
 * in a plain field, every mark as it is typed, and «Vista» shows it formatted (headings, lists,
 * quotes, bold, code, links). What goes in and what comes out is the Markdown source, so it is
 * stored as plain text.
 *
 * It opens in «Vista» when there is text and in «Editar» when there is none; a double click on the
 * formatted text goes to «Editar», where the text stays at the height it was being read. The formatter (TipTap, read only) is heavy and only this
 * component needs it: it is downloaded the first time «Vista» is shown, so writing a new text
 * never waits for it. Until it arrives the text shows as it is stored.
 */
@Component({
  selector: 'app-markdown-editor',
  imports: [ScrollFade, ScrollMore],
  host: { '[class.grows]': '!scrolls()' },
  styles: `
    @use './breakpoints' as bp;

    :host {
      display: flex;
      flex-direction: column;
      min-width: 0;
      color: var(--text);
      line-height: 1.55;

      /* Under 16px iOS zooms the page when the text takes the focus. */
      @include bp.below(tablet) {
        font-size: max(16px, var(--text-base));
      }
    }

    .bar {
      display: flex;
      flex: none;
      justify-content: flex-end;
      margin-bottom: var(--space-2);
    }

    /*
     * The text under the switch: in a box of limited height it is the only thing that scrolls, so
     * the switch (and whatever is above the editor) stays in sight. The scrollbar has its place
     * reserved, so the text never changes width; a host with room at the right gives it in
     * --editor-bleed and the bar goes there, away from the text.
     */
    .body {
      --fade-gutter: var(--scrollbar-size);
      margin-right: calc(-1 * var(--editor-bleed, 0px));
      padding-right: max(0px, var(--editor-bleed, 0px) - var(--scrollbar-size));
      scrollbar-gutter: stable;
      scroll-padding-block: var(--space-6);
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    /*
     * Without a scroll of its own it grows with its text, and a swipe over it moves whatever
     * scrolls around it (a box that cannot scroll but contains the overscroll would swallow it).
     */
    :host(.grows) .body {
      margin-right: 0;
      padding-right: 0;
      overflow: visible;
      overscroll-behavior: auto;
    }

    /* The line being written is never dimmed. */
    .body.writing,
    :host(.grows) .body {
      mask-image: none;
    }

    /* A little air under the last line; the strip with the three dots under the box gives the rest. */
    .box,
    .source {
      padding-bottom: var(--space-2);
    }

    .box {
      position: relative;
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
    }

    .box[hidden] {
      display: none;
    }

    .box.blank::before {
      position: absolute;
      inset: 0 0 auto;
      color: var(--muted);
      content: attr(data-placeholder);
      pointer-events: none;
    }

    /* It grows with its text (never scrolls itself): the box around it scrolls. */
    .source {
      display: block;
      flex: 1 0 auto;
      width: 100%;
      margin: 0;
      padding-inline: 0;
      padding-top: 0;
      border: 0;
      outline: 0;
      background: transparent;
      font: inherit;
      resize: none;
      overflow: hidden;
      field-sizing: content;
      overflow-wrap: anywhere;

      /* A browser that cannot size it to its text scrolls it instead. */
      @supports not (field-sizing: content) {
        overflow: auto;
      }

      &::placeholder {
        color: var(--muted);
      }
    }

    .plain {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    :host ::ng-deep .ProseMirror {
      flex: 1 1 auto;
      outline: 0;
      overflow-wrap: anywhere;

      > * {
        margin: 0;
      }

      > * + * {
        margin-top: var(--space-2);
      }

      h1,
      h2,
      h3,
      h4 {
        font-weight: 600;
        line-height: 1.3;
        letter-spacing: -0.01em;
      }

      > h1,
      > h2,
      > h3 {
        margin-top: var(--space-4);

        &:first-child {
          margin-top: 0;
        }
      }

      h1 {
        font-size: var(--text-xl);
      }

      h2 {
        font-size: var(--text-lg);
      }

      h3,
      h4 {
        font-size: var(--text-base);
      }

      ul,
      ol {
        padding-left: var(--space-5);
      }

      li p {
        margin: 0;
      }

      li + li,
      li > ul,
      li > ol {
        margin-top: var(--space-1);
      }

      blockquote {
        padding-left: var(--space-3);
        border-left: 3px solid var(--line-strong);
        color: var(--muted);
      }

      code {
        padding: 1px var(--space-1);
        border-radius: var(--radius-sm);
        background: var(--surface-2);
        font-size: 0.92em;
      }

      pre {
        padding: var(--space-3);
        overflow-x: auto;
        border-radius: var(--radius-control);
        background: var(--surface-2);

        code {
          padding: 0;
          background: none;
        }
      }

      hr {
        border: 0;
        border-top: 1px solid var(--line);
      }

      a {
        color: inherit;
        text-decoration: underline;
        text-underline-offset: 2px;
        cursor: pointer;
      }
    }
  `,
  template: `
    <div class="bar">
      <div class="segmented sm" role="group" [attr.aria-label]="'Modo de ' + label().toLowerCase()">
        <button type="button" [attr.aria-pressed]="mode() === 'edit'" (click)="write()">
          Editar
        </button>
        <button type="button" [attr.aria-pressed]="mode() === 'view'" (click)="mode.set('view')">
          Vista
        </button>
      </div>
    </div>

    <div #body #fade="scrollFade" class="body" appScrollFade [class.writing]="mode() === 'edit'">
      @if (mode() === 'edit') {
        <textarea
          #source
          class="source"
          spellcheck="true"
          [attr.aria-label]="label()"
          [placeholder]="placeholder()"
          [value]="value()"
          (input)="typed(source)"
          (blur)="blurred.emit()"
        ></textarea>
      }

      <div
        #box
        class="box"
        [hidden]="mode() !== 'view'"
        [class.blank]="blank()"
        [attr.data-placeholder]="placeholder()"
        (dblclick)="write()"
        (click)="editIfBlank()"
      >
        @if (!ready()) {
          <p class="plain">{{ value() }}</p>
        }
      </div>
    </div>

    @if (scrolls()) {
      <app-scroll-more [of]="fade" />
    }
  `,
})
export class MarkdownEditor {
  /** The Markdown source. */
  readonly value = input('');
  readonly label = input.required<string>();
  readonly placeholder = input('');
  /**
   * The text scrolls inside the editor, so whatever is above it stays in sight; off, it grows with
   * its text and the page or panel around it scrolls instead.
   */
  readonly scrolls = input(true);

  /** The Markdown source after every change made by typing. */
  readonly valueChange = output<string>();
  readonly blurred = output<void>();

  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly source = viewChild<ElementRef<HTMLTextAreaElement>>('source');
  private readonly injector = inject(Injector);
  protected readonly ready = signal(false);
  protected readonly mode = signal<MarkdownMode>('edit');
  /** The formatted view has nothing to show: it shows the placeholder. */
  protected readonly blank = computed(() => !this.value().trim());

  private editor: Editor | null = null;
  /** The Markdown the formatted view holds: the same text is not parsed again. */
  private rendered: string | null = null;
  private loading = false;
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.editor?.destroy();
    });
    // A value that comes from outside (another card) opens in the mode that suits it; the echo of
    // what is being typed in the field leaves the mode as it is.
    effect(() => {
      const value = this.value();
      untracked(() => {
        if (value === this.source()?.nativeElement.value) return;
        this.mode.set(value.trim() ? 'view' : 'edit');
      });
    });
    // The formatter is downloaded the first time the view is shown, and fills it with the text.
    effect(() => {
      if (this.mode() !== 'view') return;
      if (!this.ready()) {
        untracked(() => void this.mount());
        return;
      }
      const value = this.value();
      untracked(() => this.render(value));
    });
  }

  /** Goes to «Editar» with the cursor at the end of the source, in sight. */
  focus(): void {
    this.startWriting((field) => this.revealEnd(field));
  }

  /** Goes to «Editar» ready to type, without moving the text from where it is being read. */
  protected write(): void {
    const body = this.body().nativeElement;
    const top = body.scrollTop;
    this.startWriting(() => (body.scrollTop = top));
  }

  private startWriting(place: (field: HTMLTextAreaElement) => void): void {
    this.mode.set('edit');
    afterNextRender(
      () => {
        const field = this.source()?.nativeElement;
        if (!field) return;
        field.focus({ preventScroll: true });
        field.setSelectionRange(field.value.length, field.value.length);
        place(field);
      },
      { injector: this.injector },
    );
  }

  protected typed(field: HTMLTextAreaElement): void {
    this.valueChange.emit(field.value);
    if (field.selectionEnd === field.value.length) this.revealEnd(field);
  }

  /**
   * Writing at the end keeps the air under the last line in sight: the browser alone scrolls only
   * until the line touches the edge. What scrolls is the editor or, when it grows, what is around.
   */
  private revealEnd(field: HTMLElement): void {
    for (let box = field.parentElement; box; box = box.parentElement) {
      if (box.scrollHeight <= box.clientHeight) continue;
      if (!/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
      const hidden = field.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
      if (hidden > 0) box.scrollTop += Math.ceil(hidden);
      return;
    }
  }

  /** A press on the empty view, which only shows the placeholder, starts writing. */
  protected editIfBlank(): void {
    if (this.blank()) this.focus();
  }

  private render(value: string): void {
    if (!this.editor || value === this.rendered) return;
    this.rendered = value;
    this.editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
  }

  private async mount(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    let modules;
    try {
      modules = await Promise.all([
        import('@tiptap/core'),
        import('@tiptap/starter-kit'),
        import('@tiptap/markdown'),
      ]);
    } catch {
      // It could not be downloaded (offline, a new deploy): the text stays as it is stored and
      // the next time «Vista» is shown it tries again.
      this.loading = false;
      return;
    }
    const [{ Editor }, { StarterKit }, { Markdown }] = modules;
    if (this.destroyed) return;
    this.editor = new Editor({
      element: this.box().nativeElement,
      editable: false,
      // Underline has no Markdown form.
      extensions: [StarterKit.configure({ underline: false }), Markdown],
      contentType: 'markdown',
      editorProps: {
        attributes: { role: 'document', 'aria-label': this.label() },
      },
    });
    this.ready.set(true);
  }
}
