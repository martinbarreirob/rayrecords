import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import {
  sectionsProblem,
  type AdminUpdateUser,
  type AdminUserDetail,
  type SectionId,
  type UserRole,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { takenField } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { NoticeService } from '../../core/ui/notice.service';
import { ROLE_LABELS } from '../../core/user-name';
import {
  contactChanges,
  contactDraftOf,
  hasChanges,
  type ContactDraft,
  type ContactField,
} from '../account/account-logic';
import { ContactForm } from '../account/contact-form';
import { CardEdit, CardRead, EditCard } from './edit-card';
import { Pending } from './pending';
import { ServiceCards } from './service-cards';
import { addressLines, protectedReason, sameSections } from './users-logic';

/**
 * The Perfil tab of the user page. «Rol y servicios» comes first and is always ready to change: what
 * is chosen waits for «Guardar», and «Cancelar» goes back to what is stored. «Datos de contacto» is
 * read as text and edited in place. Saving one card never touches what is being changed in the other.
 */
@Component({
  selector: 'app-user-profile-tab',
  imports: [EditCard, CardRead, CardEdit, ContactForm, ServiceCards],
  styleUrl: './user-tab.scss',
  styles: `
    .address {
      display: flex;
      flex-direction: column;
    }

    /* The role shares the width of the services under it. */
    #user-role {
      display: flex;

      button {
        flex: 1 1 0;
      }
    }
  `,
  template: `
    <div class="two">
      <form
        class="card"
        novalidate
        aria-labelledby="user-access"
        (submit)="$event.preventDefault(); saveAccess()"
      >
        <h2 id="user-access">Rol y servicios</h2>
        <div id="user-role" class="segmented" role="group" aria-label="Rol">
          @for (option of roles; track option) {
            <button
              type="button"
              [attr.aria-pressed]="role() === option"
              [disabled]="option === 'user' && user().role === 'admin' && !!guard()"
              (click)="role.set(option)"
            >
              {{ roleLabels[option] }}
            </button>
          }
        </div>
        @if (user().role === 'admin' && guard(); as reason) {
          <p class="hint demote-reason">No se puede quitar el rol de administrador. {{ reason }}</p>
        }
        <app-service-cards
          idPrefix="user-service"
          [admin]="role() === 'admin'"
          [(sections)]="sections"
          [invalid]="sectionsInvalid()"
          [describedBy]="sectionsInvalid() ? 'user-access-error' : null"
        />
        @if (access.error(); as message) {
          <p id="user-access-error" class="alert" role="alert">{{ message }}</p>
        }
        <div class="actions">
          <button
            type="button"
            class="btn cancel-access"
            [disabled]="access.busy() || !accessDirty()"
            (click)="resetAccess()"
          >
            Cancelar
          </button>
          <button
            type="submit"
            class="btn primary save-access"
            [disabled]="access.busy() || !accessDirty()"
          >
            Guardar
          </button>
        </div>
      </form>

      <app-edit-card
        #contactCard
        heading="Datos de contacto"
        cardId="user-profile"
        name="profile"
        focus="#user-displayName"
        [canSave]="!contact.busy() && profileDirty()"
        [error]="contact.error()"
        (opened)="openProfile()"
        (saved)="saveProfile(contactCard)"
      >
        <ng-template cardEdit>
          <app-contact-form
            idPrefix="user"
            errorId="user-profile-error"
            [(draft)]="draft"
            [invalid]="invalid()"
          />
        </ng-template>
        <ng-template cardRead>
          <dl class="fields profile-fields">
            <div class="wide">
              <dt>Nombre visible</dt>
              <dd [class.empty]="!user().displayName">{{ user().displayName || '—' }}</dd>
            </div>
            <div>
              <dt>Correo electrónico</dt>
              <dd [class.empty]="!user().email">{{ user().email || '—' }}</dd>
            </div>
            <div>
              <dt>Teléfono</dt>
              <dd [class.empty]="!user().phone">{{ user().phone || '—' }}</dd>
            </div>
            <div class="wide">
              <dt>Dirección postal</dt>
              <dd class="address" [class.empty]="!address().length">
                @for (line of address(); track $index) {
                  <span>{{ line }}</span>
                } @empty {
                  —
                }
              </dd>
            </div>
          </dl>
        </ng-template>
      </app-edit-card>
    </div>
  `,
})
export class UserProfileTab {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly notices = inject(NoticeService);

  readonly user = input.required<AdminUserDetail>();
  /** The user as the server has it after a saved change. */
  readonly changed = output<AdminUserDetail>();

  protected readonly roles: readonly UserRole[] = ['user', 'admin'];
  protected readonly roleLabels = ROLE_LABELS;

  protected readonly contact = new Pending();
  protected readonly access = new Pending();

  protected readonly draft = signal<ContactDraft>(contactDraftOf(null));
  protected readonly invalid = signal<ContactField | null>(null);
  /** What is stored, told apart by its value: a new copy of the same user keeps what is chosen. */
  private readonly storedRole = computed(() => this.user().role);
  private readonly storedSections = computed(() => this.user().sections, { equal: sameSections });
  protected readonly role = linkedSignal<UserRole>(() => this.storedRole());
  protected readonly sections = linkedSignal<SectionId[]>(() => [...this.storedSections()]);

  protected readonly address = computed(() => addressLines(this.user().address));
  /** Why this account cannot be demoted, or `null`. */
  protected readonly guard = computed(() =>
    protectedReason(this.user(), this.auth.user()?.id ?? ''),
  );

  protected readonly profileDirty = computed(() => {
    const result = contactChanges(this.user(), this.draft());
    return result.error !== undefined || hasChanges(result.changes);
  });
  protected readonly accessDirty = computed(
    () =>
      this.role() !== this.storedRole() || !sameSections(this.sections(), this.storedSections()),
  );
  /** The access card was refused for leaving a user with nothing: the cards show it. */
  protected readonly sectionsInvalid = computed(
    () => !!this.access.error() && sectionsProblem(this.role(), this.sections()) !== null,
  );

  protected openProfile(): void {
    this.draft.set(contactDraftOf(this.user()));
    this.invalid.set(null);
    this.contact.error.set('');
  }

  protected resetAccess(): void {
    this.role.set(this.storedRole());
    this.sections.set([...this.storedSections()]);
    this.access.error.set('');
  }

  protected saveProfile(card: EditCard): void {
    const { changes, error } = contactChanges(this.user(), this.draft());
    this.invalid.set(error?.field ?? null);
    if (error) {
      this.contact.error.set(error.message);
      return;
    }
    if (!hasChanges(changes)) {
      card.close();
      return;
    }
    this.save(
      this.contact,
      changes,
      'Perfil guardado.',
      () => card.close(),
      (failure) => {
        if (takenField(failure) === 'email') this.invalid.set('email');
      },
    );
  }

  protected saveAccess(): void {
    if (!this.accessDirty()) return;
    const role = this.role();
    if (sectionsProblem(role, this.sections())) {
      this.access.error.set('Marca al menos una sección.');
      return;
    }
    const changes: AdminUpdateUser = {
      ...(role !== this.user().role && { role }),
      sections: this.sections(),
    };
    this.save(this.access, changes, 'Rol y servicios guardados.');
  }

  private save(
    pending: Pending,
    changes: AdminUpdateUser,
    done: string,
    after?: () => void,
    failed?: (error: unknown) => void,
  ): void {
    pending.run(
      this.api.updateUser(this.user().id, changes),
      'No se pudo guardar.',
      (updated) => {
        this.changed.emit(updated);
        this.notices.show(done, 'check');
        after?.();
      },
      failed,
    );
  }
}
