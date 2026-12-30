import type { ComponentFixture } from '@angular/core/testing';

/** What the specs need of `app-card-modal`, wherever in the page it is drawn. */

/** The modal on top, or the last one with `title` in its name or its heading. */
export function modal(title = ''): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>('app-card-modal :is([role=dialog], .panel)')]
      .filter(
        (panel) =>
          panel.getAttribute('aria-label')?.includes(title) ||
          panel.querySelector('h2')?.textContent?.includes(title),
      )
      .at(-1) ?? null
  );
}

/** The button of its foot (or its bar) that saves or goes ahead. */
export function modalSave(title = ''): HTMLButtonElement {
  return modal(title)!.querySelector<HTMLButtonElement>(
    'footer .btn:is(.primary, .danger:not(.ghost)), .sheet-bar .btn.primary',
  )!;
}

/** The question of losing what is written, over the modal on top. */
export const lossQuestion = () => document.querySelector<HTMLElement>('app-card-modal .ask-card');

/** Waits for what is closing to be out of sight. */
export async function gone(fixture: ComponentFixture<unknown>): Promise<void> {
  await new Promise((done) => setTimeout(done, 320));
  await fixture.whenStable();
}
