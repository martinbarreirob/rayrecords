import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountUp, settle } from './count-up';

@Component({
  imports: [CountUp],
  template: `<p [appCountUp]="value()" [format]="format"></p>`,
})
class Host {
  readonly value = signal(1000);
  readonly format = (value: number) => `${value} €`;
}

describe('CountUp', () => {
  /** What waits for the next frame, by its number: Angular asks for frames of its own too. */
  const frames = new Map<number, FrameRequestCallback>();
  let asked = 0;
  let reduced = false;

  beforeEach(() => {
    frames.clear();
    reduced = false;
    vi.stubGlobal('requestAnimationFrame', (step: FrameRequestCallback) => {
      frames.set(++asked, step);
      return asked;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  });
  afterEach(() => vi.unstubAllGlobals());

  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, shown: () => parseInt(element.textContent!, 10) };
  }
  const at = (ms: number) => {
    const steps = [...frames.values()];
    frames.clear();
    steps.forEach((step) => step(ms));
  };

  it('counts from zero, slower and slower, and stops on the figure', () => {
    const { shown } = setup();
    expect(shown()).toBe(0);
    const seen = [0, 200, 400, 600, 800].map((ms) => (at(ms), shown()));
    const steps = seen.slice(1).map((value, i) => value - seen[i]!);
    expect(steps.every((step) => step > 0)).toBe(true);
    expect(steps).toEqual([...steps].sort((a, b) => b - a));
    at(900);
    expect(shown()).toBe(1000);
  });

  it('goes on from the figure on screen when it changes, also down', () => {
    const { fixture, shown } = setup();
    at(0);
    at(900);
    fixture.componentInstance.value.set(400);
    fixture.detectChanges();
    expect(shown()).toBe(1000);
    at(2000);
    at(2300);
    expect(shown()).toBeLessThan(1000);
    expect(shown()).toBeGreaterThan(400);
    at(3800);
    expect(shown()).toBe(400);
  });

  it('writes the figure straight away for whoever asked for less motion', () => {
    reduced = true;
    const { shown } = setup();
    expect(shown()).toBe(1000);
  });

  it('settles between nothing and the whole', () => {
    expect(settle(0)).toBe(0);
    expect(settle(1)).toBe(1);
    expect(settle(0.33)).toBeCloseTo(0.8, 1);
  });
});
