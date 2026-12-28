import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PeriodPicker } from './period-picker';

const WINDOW = 1000;
const GUTTER = 32;
const PANEL = 404;
const TRIGGER = 200;

describe('PeriodPicker', () => {
  beforeEach(() => {
    document.documentElement.style.setProperty('--page-gutter', `${GUTTER}px`);
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(WINDOW);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(PANEL);
  });

  afterEach(() => {
    document.documentElement.style.removeProperty('--page-gutter');
    vi.restoreAllMocks();
  });

  /** Opens the picker with its button at `left` and returns the panel. */
  async function openAt(left: number): Promise<HTMLElement> {
    const fixture: ComponentFixture<PeriodPicker> = TestBed.createComponent(PeriodPicker);
    fixture.componentRef.setInput('period', { from: '2026-12', to: '2026-12' });
    const host = fixture.nativeElement as HTMLElement;
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, 0, TRIGGER, 44));
    await fixture.whenStable();
    host.querySelector<HTMLButtonElement>('.pp-trigger')!.click();
    await fixture.whenStable();
    return host.querySelector<HTMLElement>('.pp-pop')!;
  }

  it('opens under the left edge of its button when it fits', async () => {
    expect((await openAt(100)).style.left).toBe('0px');
  });

  it('lines up with the right edge of its button when it would leave the page', async () => {
    expect((await openAt(700)).style.left).toBe(`${TRIGGER - PANEL}px`);
  });

  it('stays inside the left gutter when neither edge fits', async () => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(480);
    expect((await openAt(200)).style.left).toBe(`${GUTTER - 200}px`);
  });
});
