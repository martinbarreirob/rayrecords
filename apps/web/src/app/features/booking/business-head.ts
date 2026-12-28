import { Component, computed, input } from '@angular/core';
import {
  DEFAULT_TIME_ZONE,
  toMinutes,
  wallTimeIn,
  type PublicBookingPage,
} from '@rayrecords/shared';
import { hoursLabel } from '../../core/day-labels';
import { telHref } from '../../core/format';
import { Icon } from '../../core/ui/icon';

/** Who the client is booking with: its name, where it is, its phone and whether it opens today. */
@Component({
  selector: 'app-business-head',
  imports: [Icon],
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    h1 {
      font-size: var(--text-2xl);
    }

    .logo {
      align-self: flex-start;
      max-width: 180px;
      max-height: 72px;
      margin-bottom: var(--space-2);
      border-radius: var(--radius-md);
    }

    .intro {
      line-height: 22px;
      white-space: pre-line;
    }

    .contact {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-4);
      color: var(--muted);

      span,
      a {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      /* Tall enough for a thumb without moving the line apart. */
      a {
        margin-block: -10px;
        color: inherit;
        padding-block: 10px;
      }
    }

    .today {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
  `,
  template: `
    @let b = business();
    @if (b.logo) {
      <img class="logo" [src]="b.logo" alt="" />
    }
    <h1>{{ b.name }}</h1>
    @if (b.intro) {
      <p class="intro">{{ b.intro }}</p>
    }
    @if (b.address || b.phone) {
      <div class="contact">
        @if (b.address) {
          <span><app-icon name="map-pin" /> {{ b.address }}</span>
        }
        @if (b.phone) {
          <a [href]="tel(b.phone)"><app-icon name="phone" /> {{ b.phone }}</a>
        }
      </div>
    }
    @if (today(); as text) {
      <p class="today">
        <span class="state-dot" [class.success]="open()" aria-hidden="true"></span>{{ text }}
      </p>
    }
  `,
})
export class BusinessHead {
  readonly business =
    input.required<
      Pick<PublicBookingPage, 'name' | 'intro' | 'address' | 'phone' | 'logo' | 'today'>
    >();

  protected readonly tel = telHref;
  private readonly now = wallTimeIn(DEFAULT_TIME_ZONE, new Date()).minutes;
  /** It is open, or still has to open today. */
  protected readonly open = computed(() =>
    (this.business().today ?? []).some((r) => toMinutes(r.end) > this.now),
  );
  protected readonly today = computed(() => {
    const { today } = this.business();
    if (!today) return '';
    if (this.open()) return `Abierto hoy, ${hoursLabel(today, ' y ')}`;
    return today.length > 0 ? 'Hoy ya ha cerrado' : 'Hoy está cerrado';
  });
}
