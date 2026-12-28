import { Component, HostListener, inject, input, output } from '@angular/core';
import { PaletteService } from '../palette/palette.service';
import { Icon } from './icon';
import type { IconName } from './tabler-icons.generated';

/**
 * The "add something" button of a screen. All of them look the same and show Alt+N (Option+N on
 * a Mac). Ctrl+N is also accepted, but a browser tab opens a new window with it and the page
 * never sees it (Ctrl+N, T and W are reserved; Ctrl+K is not, which is why that one can be
 * taken over). The key is matched by its physical position (`code`), because Option+N on a Mac
 * types a dead-key character.
 *
 * With `iconOnMobile` the phone shows just a plus sign, for headers with little room. With
 * `fillOnMobile` the phone shows the plus sign and the text and the button takes all the width its
 * container leaves (alone in a header row, or next to a flexible sibling). `icon` shows an icon on
 * every screen, left of the text: the plus sign, or another when the action is not "add" (a
 * magnifier for a button that opens a search).
 */
@Component({
  selector: 'app-add-button',
  host: { '[class.fill]': 'fillOnMobile()', '[class.with-icon]': '!!icon()' },
  imports: [Icon],
  styles: `
    .glyph {
      display: none;
    }

    :host(.with-icon) .glyph {
      display: inline;
    }

    :host(.fill) .btn {
      width: 100%;
    }

    /* A touch screen has no keyboard to press it with, and a small window no room to say it. */
    @media (width <= 1023px) {
      .kbd {
        display: none;
      }
    }

    @media (width <= 767px) {
      .btn {
        min-height: var(--touch-target);
      }

      .icon-only {
        width: var(--touch-target);
        padding: 0;
      }

      .icon-only .glyph,
      :host(.fill) .glyph {
        display: inline;
      }

      :host(.fill) {
        flex: 1 1 0;
        min-width: 0;
      }

      .icon-only .text {
        display: none;
      }
    }
  `,
  template: `
    <button
      type="button"
      class="btn primary"
      [class.icon-only]="iconOnMobile()"
      [attr.aria-label]="iconOnMobile() ? label() : null"
      aria-keyshortcuts="Control+N Alt+N"
      (click)="pressed.emit()"
    >
      <app-icon [name]="icon() ?? 'plus'" class="glyph" />
      <span class="text">{{ label() }}</span>
      &ngsp;
      <span class="kbd" aria-hidden="true">Alt N</span>
    </button>
  `,
})
export class AddButton {
  private readonly palette = inject(PaletteService);

  readonly label = input.required<string>();
  readonly iconOnMobile = input(false);
  /** On a phone: plus sign plus text, stretched to the free width of the row. */
  readonly fillOnMobile = input(false);
  /** An icon on every screen, left of the text (without it the plus sign is only for a phone). */
  readonly icon = input<IconName>();
  /** Emitted by a click and by the keyboard shortcut. */
  readonly pressed = output();

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.shiftKey || event.code !== 'KeyN') return;
    // Ctrl+N (Cmd+N) is the advertised shortcut; Alt+N is the one that always reaches the page.
    const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey;
    const alt = event.altKey && !event.ctrlKey && !event.metaKey;
    if (!ctrl && !alt) return;
    if (this.palette.isOpen()) return;
    event.preventDefault();
    if (!event.repeat) this.pressed.emit();
  }
}
