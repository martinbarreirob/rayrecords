import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ScrollFade } from './scroll-fade';
import { ScrollMore } from './scroll-more';

@Component({
  imports: [ScrollFade, ScrollMore],
  template: '<div appScrollFade #fade="scrollFade"></div><app-scroll-more [of]="fade" />',
})
class Host {}

describe('ScrollMore', () => {
  /** jsdom has no layout: the scroll metrics are set by hand. */
  function setup(scrollHeight: number, clientHeight: number) {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const box = root.querySelector<HTMLElement>('div')!;
    Object.defineProperty(box, 'scrollHeight', { value: scrollHeight });
    Object.defineProperty(box, 'clientHeight', { value: clientHeight });
    const scrollTo = (top: number) => {
      box.scrollTop = top;
      box.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
    };
    box.scrollBy = vi.fn((options?: ScrollToOptions | number) =>
      scrollTo(box.scrollTop + (options as ScrollToOptions).top!),
    ) as typeof box.scrollBy;
    scrollTo(0);
    return { button: root.querySelector('button')!, box };
  }

  it('goes down most of what is in sight with each press, until the end', () => {
    const { button, box } = setup(700, 300);
    expect(button.disabled).toBe(false);
    button.click();
    expect(box.scrollTop).toBe(240);
    expect(button.disabled).toBe(false);
    button.click();
    expect(button.disabled).toBe(true);
  });

  it('is off when everything fits', () => {
    expect(setup(300, 300).button.disabled).toBe(true);
  });
});
