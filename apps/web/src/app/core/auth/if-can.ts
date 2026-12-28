import { Directive, TemplateRef, ViewContainerRef, effect, inject, input } from '@angular/core';
import { AuthStore } from './auth.store';

/**
 * Draws its element only for who may open the address it leads to: a link from one screen to
 * another is not offered to a user who would be sent back. `*appIfCan="'/gestion/stock'"`.
 */
@Directive({ selector: '[appIfCan]' })
export class IfCan {
  readonly appIfCan = input.required<string>();

  constructor() {
    const auth = inject(AuthStore);
    const template = inject(TemplateRef);
    const container = inject(ViewContainerRef);
    let shown = false;
    effect(() => {
      const can = auth.link(this.appIfCan()) !== null;
      if (can === shown) return;
      shown = can;
      if (can) container.createEmbeddedView(template);
      else container.clear();
    });
  }
}
