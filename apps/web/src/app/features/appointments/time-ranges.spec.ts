import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { TimeRange } from '@rayrecords/shared';
import { TimeRanges } from './time-ranges';

@Component({
  imports: [TimeRanges],
  template: `<app-time-ranges
    idPrefix="t"
    [ranges]="ranges()"
    [startOpen]="startOpen"
    (rangesChange)="ranges.set($event)"
  />`,
})
class Host {
  readonly ranges = signal<TimeRange[]>([
    { start: '10:00', end: '14:00' },
    { start: '16:00', end: '20:30' },
  ]);
  startOpen = false;
}

describe('TimeRanges', () => {
  function open(set: (host: Host) => void = () => undefined) {
    const fixture = TestBed.createComponent(Host);
    set(fixture.componentInstance);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => [...el.querySelectorAll<HTMLElement>(selector)];
    const press = (target: HTMLElement | undefined) => {
      target!.click();
      fixture.detectChanges();
    };
    return { all, press, ranges: () => fixture.componentInstance.ranges() };
  }

  it('says the hours of each stretch, and its times only once pressed, one at a time', () => {
    const { all, press } = open();
    expect(all('.row strong').map((e) => e.textContent)).toEqual(['10:00–14:00', '16:00–20:30']);
    expect(all('.row small').map((e) => e.textContent)).toEqual(['4 h', '4 h 30 min']);
    expect(all('input')).toHaveLength(0);

    press(all('.row')[0]);
    expect(all('input').map((e) => e.id)).toEqual(['t-start-0', 't-end-0']);
    press(all('.row')[1]);
    expect(all('input').map((e) => e.id)).toEqual(['t-start-1', 't-end-1']);
    press(all('.row')[1]);
    expect(all('input')).toHaveLength(0);
  });

  it('a stretch that is added is open to be changed, and one can be taken out', () => {
    const { all, press, ranges } = open((h) => h.ranges.set([{ start: '09:00', end: '12:00' }]));
    press(all('.row')[0]);
    expect(all('.remove')).toHaveLength(0);

    press(all('.add')[0]);
    expect(ranges()).toEqual([
      { start: '09:00', end: '12:00' },
      { start: '14:00', end: '18:00' },
    ]);
    expect(all('input').map((e) => e.id)).toEqual(['t-start-1', 't-end-1']);

    press(all('.remove')[0]);
    expect(ranges()).toEqual([{ start: '09:00', end: '12:00' }]);
    expect(all('input')).toHaveLength(0);
  });

  it('one more goes where there is room for it, before the first if need be', () => {
    const added = (...hours: [string, string][]) => {
      const { all, press, ranges } = open((h) =>
        h.ranges.set(hours.map(([start, end]) => ({ start, end }))),
      );
      press(all('.add')[0]);
      const at = +all('input')[0]!.id.slice(-1);
      return `${ranges()[at]!.start}-${ranges()[at]!.end}`;
    };
    expect(added()).toBe('10:00-14:00');
    expect(added(['10:00', '14:00'])).toBe('16:00-20:00');
    // The morning is free.
    expect(added(['16:00', '20:00'])).toBe('10:00-14:00');
    expect(added(['10:00', '14:00'], ['16:00', '20:00'])).toBe('22:00-23:55');
    // Nothing is left after them.
    expect(added(['16:00', '20:00'], ['22:00', '23:55'])).toBe('10:00-14:00');
  });

  it('offers no more where there is no room for them', () => {
    const { all } = open((h) => h.ranges.set([{ start: '00:00', end: '23:55' }]));
    expect(all('.add')).toHaveLength(0);
  });

  it('starts open where its hours were already read, unless there are several to pick from', () => {
    const one = open((h) => {
      h.startOpen = true;
      h.ranges.set([{ start: '09:00', end: '12:00' }]);
    });
    expect(one.all('input')).toHaveLength(2);
    expect(open((h) => (h.startOpen = true)).all('input')).toHaveLength(0);
  });
});
