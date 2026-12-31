import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DateField } from './date-field';
import { TimeField } from './time-field';

@Component({
  imports: [DateField, TimeField],
  template: `
    <app-date-field inputId="d" [(value)]="date" />
    <app-time-field inputId="t" [(value)]="time" />
  `,
})
class Host {
  readonly date = signal('2026-11-04');
  readonly time = signal('');
}

function type(input: HTMLInputElement, text: string): void {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('app-time-field (desktop)', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let input: HTMLInputElement;

  const rerender = async (): Promise<void> => {
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    input = fixture.nativeElement.querySelector('#t') as HTMLInputElement;
  });

  it('a full time is saved as typed and normalized on blur', async () => {
    type(input, '0930');
    expect(host.time()).toBe('09:30');
    expect(input.value).toBe('0930');
    input.dispatchEvent(new Event('blur'));
    await rerender();
    expect(input.value).toBe('09:30');
  });

  it('three digits (930) are interpreted on blur', async () => {
    type(input, '930');
    expect(host.time()).toBe('');
    input.dispatchEvent(new Event('blur'));
    await rerender();
    expect(host.time()).toBe('09:30');
    expect(input.value).toBe('09:30');
  });

  it('a partial time is completed on blur', async () => {
    type(input, '9');
    expect(host.time()).toBe('');
    input.dispatchEvent(new Event('blur'));
    await rerender();
    expect(host.time()).toBe('09:00');
    expect(input.value).toBe('09:00');
  });

  it('an impossible time is flagged and, on blur, goes back to the last valid value', async () => {
    type(input, '08:15');
    type(input, '25:70');
    await rerender();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(host.time()).toBe('08:15');
    input.dispatchEvent(new Event('blur'));
    await rerender();
    expect(input.value).toBe('08:15');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('disallowed characters are rejected', () => {
    type(input, '1a2');
    expect(input.value).toBe('12');
  });

  it('arrows start at 09:00, add and subtract 15 minutes, and Shift one hour', async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(host.time()).toBe('09:00');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(host.time()).toBe('09:15');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(host.time()).toBe('08:45');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true }));
    expect(host.time()).toBe('09:45');
    await rerender();
    expect(input.value).toBe('09:45');
  });

  it('clearing the text leaves the time empty and an outside value is shown', async () => {
    type(input, '10:00');
    type(input, '');
    expect(host.time()).toBe('');
    host.time.set('17:30');
    await rerender();
    expect(input.value).toBe('17:30');
  });

  it('Enter saves what was typed before the form submits', () => {
    type(input, '7');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(host.time()).toBe('07:00');
  });
});

describe('the wheel of app-time-field', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const rerender = async (): Promise<void> => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const input = () => fixture.nativeElement.querySelector('#t') as HTMLInputElement;
  const wheel = () => fixture.nativeElement.querySelector('app-time-wheel') as HTMLElement | null;
  const button = (name: string) =>
    [...fixture.nativeElement.querySelectorAll('.rr-time-wheel button')].find(
      (b) => b.textContent.trim() === name,
    ) as HTMLButtonElement | undefined;
  const list = (name: string) => wheel()!.querySelector(`[aria-label="${name}"]`)!;
  const chosen = () =>
    [...wheel()!.querySelectorAll('[aria-selected="true"]')].map((o) => o.textContent.trim());
  const pick = async (name: string, text: string) => {
    const option = [...list(name).querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent.trim() === text,
    );
    option!.click();
    await rerender();
  };
  const open = async (time = '') => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    host.time.set(time);
    fixture.detectChanges();
    await rerender();
    input().click();
    await rerender();
  };

  afterEach(() => vi.unstubAllGlobals());

  it('opens at the time of the field, and a press on a row chooses it', async () => {
    await open('10:30');
    expect(chosen()).toEqual(['10', '30']);
    await pick('Hora', '16');
    await pick('Minutos', '45');
    expect(host.time()).toBe('16:45');
    expect(input().value).toBe('16:45');
    button('Listo')!.click();
    await rerender();
    expect(wheel()).toBeNull();
  });

  it('is turned with the arrows and goes round', async () => {
    await open('23:55');
    const down = () =>
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    list('Hora').dispatchEvent(down());
    await rerender();
    expect(host.time()).toBe('00:55');
    list('Minutos').dispatchEvent(down());
    await rerender();
    expect(host.time()).toBe('00:00');
  });

  it('keeps a time that is off its steps', async () => {
    await open('10:07');
    expect(chosen()).toEqual(['10', '07']);
    await pick('Hora', '11');
    expect(host.time()).toBe('11:07');
  });

  it('says nothing of an empty field until it is accepted, and empties it again', async () => {
    await open();
    expect(host.time()).toBe('');
    expect(button('Borrar')).toBeUndefined();
    button('Listo')!.click();
    await rerender();
    expect(host.time()).toBe('09:00');
    input().click();
    await rerender();
    button('Borrar')!.click();
    await rerender();
    expect(host.time()).toBe('');
    expect(wheel()).toBeNull();
  });

  it('Enter on «Borrar» is not taken by the wheel', async () => {
    await open('10:30');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    button('Borrar')!.dispatchEvent(enter);
    await rerender();
    expect(enter.defaultPrevented).toBe(false);
    expect(wheel()).not.toBeNull();
    list('Hora').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await rerender();
    expect(wheel()).toBeNull();
    expect(host.time()).toBe('10:30');
  });

  it('«Listo» takes what is being typed, however short', async () => {
    await open('16:00');
    input().value = '17';
    input().dispatchEvent(new Event('input'));
    await rerender();
    button('Listo')!.click();
    await rerender();
    expect(host.time()).toBe('17:00');
  });

  it('closed while it still turns, it keeps the rows it is on', async () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
    const flick = (name: string, rows: number) => {
      list(name).dispatchEvent(new Event('pointerdown', { bubbles: true }));
      list(name).scrollTop += rows * 40;
    };
    await open('16:00');
    list('Hora').scrollTop = 40 * (24 + 16);
    list('Minutos').scrollTop = 0;
    flick('Hora', 2);
    button('Listo')!.click();
    await rerender();
    expect(host.time()).toBe('18:00');

    input().click();
    await rerender();
    list('Hora').scrollTop = 40 * (24 + 18);
    list('Minutos').scrollTop = 0;
    flick('Minutos', 3);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await rerender();
    expect(wheel()).toBeNull();
    expect(host.time()).toBe('18:15');
    height.mockRestore();
  });

  it('Escape closes it and goes no further; a press outside closes it too', async () => {
    await open('10:30');
    const heard = vi.fn();
    document.addEventListener('keydown', heard);
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.removeEventListener('keydown', heard);
    await rerender();
    expect(wheel()).toBeNull();
    expect(heard).not.toHaveBeenCalled();
    input().click();
    await rerender();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await rerender();
    expect(wheel()).toBeNull();
  });

  it('with a finger the field is not written in, and the date is that of the system', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('coarse'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    await open('10:30');
    expect(input().readOnly).toBe(true);
    expect(wheel()).not.toBeNull();
    const date = fixture.nativeElement.querySelector('.rr-date-native') as HTMLElement;
    expect(date.textContent.trim()).toBe('04/11/2026');
    type(date.querySelector('input')!, '2026-12-05');
    await rerender();
    expect(host.date()).toBe('2026-12-05');
    expect(date.textContent.trim()).toBe('05/12/2026');
  });
});

describe('app-date-field (desktop)', () => {
  it('shows the date as dd/mm/aaaa', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('#d') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('04/11/2026');
  });

  it('a hand-typed date arrives as YYYY-MM-DD and clearing it leaves the value empty', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    const input = fixture.nativeElement.querySelector('#d') as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '5' }));
    type(input, '05/12/2026');
    expect(fixture.componentInstance.date()).toBe('2026-12-05');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace' }));
    type(input, '');
    expect(fixture.componentInstance.date()).toBe('');
  });
});
