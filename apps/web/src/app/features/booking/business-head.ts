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

/**
 * Who the client is booking with: its name, whether it opens today, its phone and where it is. A row
 * with round buttons over the page, or a column with everything written next to it (`aside`).
 */
@Component({
  selector: 'app-business-head',
  imports: [Icon],
  styles: `
    @use './booking' as booking;

    .btn {
      @include booking.press;
    }

    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
    }

    .logo {
      max-width: 64px;
      height: 48px;
      border-radius: var(--radius-md);
      object-fit: contain;
    }

    .who {
      flex: 1;
      min-width: 0;
    }

    h1 {
      font-size: 20px;
      line-height: 24px;
    }

    .today,
    .contact {
      color: var(--muted);
      font-size: var(--text-sm);
      line-height: 18px;
    }

    .state-dot {
      display: inline-block;
      margin-right: 2px;
    }

    .intro {
      flex-basis: 100%;
      line-height: 22px;
      white-space: pre-line;
    }

    .contact {
      display: flex;
      align-items: center;
      gap: var(--space-2);

      app-icon {
        font-size: 18px;
      }
    }

    a.contact {
      min-height: var(--touch-target);
    }

    /* On its own column, with everything written. */
    :host(.aside) {
      flex-direction: column;
      align-items: flex-start;

      .logo {
        max-width: 180px;
        height: 64px;
        margin-bottom: 6px;
      }

      h1 {
        margin-bottom: var(--space-1);
        font-size: var(--text-2xl);
        line-height: 34px;
      }

      .today,
      .contact {
        font-size: var(--text-base);
        line-height: 20px;
      }
    }
  `,
  host: { '[class.aside]': 'aside()' },
  template: `
    @let b = business();
    @if (b.logo) {
      <img class="logo" [src]="b.logo" alt="" />
    }
    <div class="who">
      <h1>{{ b.name }}</h1>
      @if (today(); as text) {
        <p class="today">
          <span class="state-dot" [class.success]="open()" aria-hidden="true"></span> {{ text }}
        </p>
      }
    </div>
    @if (!aside()) {
      @if (b.phone) {
        <a
          class="btn icon"
          [href]="tel(b.phone)"
          [title]="b.phone"
          [attr.aria-label]="'Llamar al ' + b.phone"
        >
          <app-icon name="phone" />
        </a>
      }
      @if (b.address) {
        <a
          class="btn icon"
          target="_blank"
          rel="noopener noreferrer"
          [href]="map()"
          [title]="b.address"
          [attr.aria-label]="'Cómo llegar: ' + b.address"
        >
          <app-icon name="map-pin" />
        </a>
      }
    }
    @if (b.intro) {
      <p class="intro">{{ b.intro }}</p>
    }
    @if (aside()) {
      @if (b.address) {
        <a class="contact" target="_blank" rel="noopener noreferrer" [href]="map()">
          <app-icon name="map-pin" /> {{ b.address }}
        </a>
      }
      @if (b.phone) {
        <a class="contact" [href]="tel(b.phone)"><app-icon name="phone" /> {{ b.phone }}</a>
      }
    }
  `,
})
export class BusinessHead {
  readonly business =
    input.required<
      Pick<PublicBookingPage, 'name' | 'intro' | 'address' | 'phone' | 'logo' | 'today'>
    >();

  /** At the side of the page, on a computer: with its address and its phone written. */
  readonly aside = input(false);

  protected readonly tel = telHref;
  protected readonly map = computed(
    () =>
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(this.business().address)}`,
  );
  private readonly now = wallTimeIn(DEFAULT_TIME_ZONE, new Date()).minutes;
  /** It is open, or still has to open today. */
  protected readonly open = computed(() =>
    (this.business().today ?? []).some((r) => toMinutes(r.end) > this.now),
  );
  protected readonly today = computed(() => {
    const { today } = this.business();
    if (!today) return '';
    // Each stretch whole in its line.
    if (this.open())
      return `Abierto hoy, ${hoursLabel(today, ' y ')}`.replace(/–/g, '\u2060–\u2060');
    return today.length > 0 ? 'Hoy ya ha cerrado' : 'Hoy está cerrado';
  });
}
