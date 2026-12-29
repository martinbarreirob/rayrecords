import { Component, computed, input } from '@angular/core';
import type { AppointmentStaff } from '@rayrecords/shared';
import { initialsOf } from '../../core/user-name';

/** Somebody of the team, as a disc of their colour with their initials. `--avatar` is its size. */
@Component({
  selector: 'app-staff-avatar',
  host: { '[class]': "'hue-' + (person()?.color ?? 'grey')", 'aria-hidden': 'true' },
  styles: `
    :host {
      display: grid;
      place-items: center;
      flex: none;
      width: var(--avatar, 28px);
      height: var(--avatar, 28px);
      border-radius: 50%;
      background: var(--hue-text);
      color: var(--hue-soft);
      font-size: calc(var(--avatar, 28px) * 0.38);
      font-weight: 700;
      line-height: 1;
      letter-spacing: 0;
    }
  `,
  template: '{{ initials() }}',
})
export class StaffAvatar {
  readonly person = input.required<Pick<AppointmentStaff, 'name' | 'color'> | null | undefined>();
  protected readonly initials = computed(() => initialsOf(this.person()?.name ?? ''));
}
