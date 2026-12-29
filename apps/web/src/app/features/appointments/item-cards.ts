import { ElementRef, Injector, afterNextRender, inject } from '@angular/core';
import type { MenuItem } from 'primeng/api';

/** What Servicios and Personal share: cards that are edited in place and keep an order. */

/** The menu of the card at `index` of `count`; `extra` goes after «Editar». */
export function cardMenu(card: {
  index: number;
  count: number;
  edit: () => void;
  move: (to: number) => void;
  remove: () => void;
  extra?: MenuItem[];
}): MenuItem[] {
  const { index, count, edit, move, remove, extra = [] } = card;
  return [
    { label: 'Editar', icon: 'pencil', command: edit },
    ...extra,
    ...(index > 0
      ? [{ label: 'Mover antes', icon: 'arrow-back-up', command: () => move(index - 1) }]
      : []),
    ...(index < count - 1
      ? [{ label: 'Mover después', icon: 'arrow-forward-up', command: () => move(index + 1) }]
      : []),
    { separator: true },
    { label: 'Borrar', icon: 'trash', styleClass: 'menu-danger', command: remove },
  ];
}

/** Puts the focus on something of the page once it is drawn. */
export function injectFocus(): (selector: string) => void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const injector = inject(Injector);
  return (selector) =>
    afterNextRender(() => host.querySelector<HTMLElement>(selector)?.focus(), { injector });
}
