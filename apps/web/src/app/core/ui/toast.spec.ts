import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toast } from './toast';

@Component({
  imports: [Toast],
  template: `<app-toast [notice]="notice()" (closed)="close($event)">{{ notice() }}</app-toast>`,
})
class Host {
  readonly notice = signal<string | null>('Vale anulado.');
  readonly by = signal<string | null>(null);

  close(by: string): void {
    this.by.set(by);
    this.notice.set(null);
  }
}

describe('Toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const toast = (fixture.nativeElement as HTMLElement).querySelector('app-toast')!;
    const wait = (ms: number) => {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    };
    return { fixture, toast, wait };
  }

  it('goes away by itself after 8 seconds', () => {
    const { fixture, toast, wait } = setup();
    wait(7_999);
    expect(toast.textContent).toContain('Vale anulado.');
    wait(1);
    expect(toast.textContent?.trim()).toBe('');
    expect(fixture.componentInstance.by()).toBe('time');
  });

  it('closes with its X', () => {
    const { fixture, toast } = setup();
    toast.querySelector<HTMLButtonElement>('[aria-label="Cerrar aviso"]')!.click();
    fixture.detectChanges();
    expect(toast.textContent?.trim()).toBe('');
    expect(fixture.componentInstance.by()).toBe('button');
  });

  it('waits while the pointer is on it', () => {
    const { fixture, toast, wait } = setup();
    toast.dispatchEvent(new Event('mouseenter'));
    fixture.detectChanges();
    wait(20_000);
    expect(toast.textContent).toContain('Vale anulado.');
    toast.dispatchEvent(new Event('mouseleave'));
    fixture.detectChanges();
    wait(8_000);
    expect(toast.textContent?.trim()).toBe('');
  });
});
