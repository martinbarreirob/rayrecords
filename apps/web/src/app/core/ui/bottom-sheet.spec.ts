import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { BottomSheet, type SheetState } from './bottom-sheet';

@Component({
  imports: [BottomSheet],
  template: `
    <app-bottom-sheet
      label="Producto"
      bare
      [(state)]="state"
      [collapsible]="collapsible()"
      [guarded]="guarded()"
      (refused)="refused = refused + 1"
    >
      <div sheetPeek>
        <button type="button" class="act" (click)="pressed = pressed + 1">Editar</button>
      </div>
      <header class="sheet-bar"><h2>Editar</h2></header>
      <div class="content"><input class="input" /></div>
    </app-bottom-sheet>
  `,
})
class Host {
  readonly state = signal<SheetState>('peek');
  readonly collapsible = signal(true);
  readonly guarded = signal(false);
  refused = 0;
  pressed = 0;
}

describe('BottomSheet', () => {
  let fixture: ComponentFixture<Host>;
  const q = <T extends HTMLElement = HTMLElement>(css: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(css)!;
  const state = () => fixture.componentInstance.state();

  /** jsdom has neither layout nor pointer events: a sheet of 800 with a summary of 500. */
  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    Object.defineProperty(q('.sheet'), 'offsetHeight', { value: 800, configurable: true });
  });

  const point = (type: string, target: EventTarget, y: number, at: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientY: y, button: 0 });
    Object.defineProperties(event, {
      isPrimary: { value: true },
      pointerType: { value: 'touch' },
      timeStamp: { value: at },
    });
    target.dispatchEvent(event);
    fixture.detectChanges();
  };

  /** Presses `on` and moves the finger `by` pixels in `ms`, then waits before letting go. */
  const drag = (on: HTMLElement, by: number, ms: number, wait = 200) => {
    point('pointerdown', on, 400, 1000);
    point('pointermove', window, 400 + by / 2, 1000 + ms / 2);
    point('pointermove', window, 400 + by, 1000 + ms);
    point('pointerup', window, 400 + by, 1000 + ms + wait);
  };

  it('fades the summary into the body as it is pulled up, from a button too', () => {
    const button = q('.act');
    point('pointerdown', button, 400, 1000);
    point('pointermove', window, 100, 1400);
    expect(q('.sheet').classList).toContain('is-dragging');
    expect(Number(q('.peek').style.opacity)).toBeLessThan(1);
    point('pointerup', window, 100, 1700);
    // The click that ends the drag is not a press on the button.
    button.click();
    expect(fixture.componentInstance.pressed).toBe(0);
    expect(state()).toBe('expanded');
    expect(q('.peek').hasAttribute('inert')).toBe(true);
    expect(q('.body').hasAttribute('inert')).toBe(false);
    expect(q('.body').style.opacity).toBe('1');
  });

  it('changes state with a short flick, and not with a short slow drag', () => {
    drag(q('.toggle'), -40, 400);
    expect(state()).toBe('peek');
    expect(q('.peek').style.opacity).toBe('1');
    drag(q('.toggle'), -40, 30, 5);
    expect(state()).toBe('expanded');
  });

  it('is dragged by the bar of its body, never by its fields', () => {
    fixture.componentInstance.state.set('expanded');
    fixture.detectChanges();
    drag(q('.content .input'), 300, 300);
    expect(state()).toBe('expanded');
    drag(q('.sheet-bar'), 300, 300);
    expect(state()).toBe('peek');
  });

  it('without a summary, a drag down closes it', () => {
    fixture.componentInstance.collapsible.set(false);
    fixture.componentInstance.state.set('expanded');
    fixture.detectChanges();
    expect(q('.peek')).toBeNull();
    drag(q('.toggle'), 500, 300);
    expect(state()).toBe('closed');
  });

  it('neither folds nor closes while something would be lost', async () => {
    fixture.componentInstance.state.set('expanded');
    fixture.componentInstance.guarded.set(true);
    await fixture.whenStable();
    q('.toggle').click();
    q('.sheet').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(state()).toBe('expanded');
    expect(fixture.componentInstance.refused).toBe(2);
  });
});
