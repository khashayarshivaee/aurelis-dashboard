import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, effect, inject, signal, untracked } from '@angular/core';

import { AuthService } from '../../auth/auth.service';

import { InboxService, type Eligibility, type Message, type Receipt } from './inbox.service';

interface Draft {
  text: string;
  file?: File;
  error?: string;
  receipt?: Receipt;
  progress?: number;
}
const explanations = {
  closed: 'Reply window closed. Wait for a new customer message.',
  unknown: 'Unable to verify reply eligibility. Sync this conversation.',
  participant: 'Unable to verify the customer.',
  permission: 'Messaging permission unavailable.',
  connection: 'Instagram connection unavailable. Check Settings.',
};
const issues: Record<string, string> = {
  rate_limited: 'Please wait before retrying.',
  permission_denied: 'Instagram did not allow this reply.',
  token_rejected: 'Check Instagram access in Settings.',
  upload: 'Attachment upload failed.',
  eligibility: 'Sync to check the reply window.',
  rejected: 'Instagram rejected this message.',
};

export function invalidText(text: string, max: number): boolean {
  return !/[^\s\p{Z}\p{C}]/u.test(text) || new TextEncoder().encode(text.trim()).length > max;
}

// Owned by the inbox page. Each request captures the original conversation, draft and connection.
export class Replies {
  private api = inject(InboxService);
  private auth = inject(AuthService);
  private destroy = inject(DestroyRef);
  private generation = '';
  private drafts = signal<Record<number, Draft>>({});
  private accepted = signal<Record<number, Message[]>>({});
  private notices = signal<Record<number, Receipt[]>>({});
  private windows = signal<Record<number, Eligibility>>({});
  private clock = signal(Date.now());
  readonly submitted = signal<{ id: number } | null>(null);

  constructor(private onSent: (id: number, message: Message) => void) {
    const owner = this.auth.user()?.id;
    effect(() => {
      const user = this.auth.user();
      if (!user || user.id !== owner || user.role !== 'administrator') untracked(() => this.clear());
    });
    const timer = setInterval(() => this.clock.set(Date.now()), 1000);
    this.destroy.onDestroy(() => {
      clearInterval(timer);
      this.clear();
    });
  }
  private clear() {
    this.generation = '';
    this.drafts.set({});
    this.windows.set({});
    this.accepted.set({});
    this.notices.set({});
  }
  draft(id: number): Draft {
    return this.drafts()[id] ?? { text: '' };
  }
  eligibility(id: number): Eligibility | undefined {
    return this.windows()[id];
  }
  reason(id: number): string {
    const e = this.eligibility(id);
    if (!e?.can_reply) return explanations[e?.reply_disabled_reason ?? 'unknown'];
    return !e.reply_window_expires_at || !(Date.parse(e.reply_window_expires_at) > this.clock())
      ? explanations.closed
      : '';
  }
  busy(id: number): boolean {
    return ['pending', 'sending'].includes(this.draft(id).receipt?.status ?? '');
  }
  private put(id: number, draft: Draft) {
    this.drafts.update((rows) => ({ ...rows, [id]: draft }));
  }
  edit(id: number, text: string, file?: File, error?: string): void {
    if (!this.busy(id)) this.put(id, { text, file, error });
  }
  messages(id: number): Message[] {
    return this.accepted()[id] ?? [];
  }
  unresolved(id: number): Receipt[] {
    return this.notices()[id] ?? [];
  }
  restore(id: number, e: Eligibility | undefined, receipts: Receipt[], messages: Message[]): void {
    if (!e) {
      this.clear();
      return;
    }
    if (this.generation && this.generation !== e.generation) this.clear();
    this.generation = e.generation;
    this.windows.update((rows) => ({ ...rows, [id]: e }));
    this.clock.set(Date.now());
    const draft = this.draft(id);
    const match = receipts.find((r) => r.client_id === draft.receipt?.client_id);
    if (match && (!this.busy(id) || match.status === 'sent')) {
      if (match.status === 'sent') this.put(id, { text: '' });
      else if (match.status === 'failed') this.put(id, { ...draft, receipt: match, error: issues[match.reason ?? ''] });
    }
    this.notices.update((rows) => ({
      ...rows,
      [id]: receipts.filter((r) => r.status !== 'sent' && r.client_id !== draft.receipt?.client_id),
    }));
    this.accepted.update((rows) => ({
      ...rows,
      [id]: this.messages(id).filter((m) => !messages.some((n) => n.id === m.id)),
    }));
  }
  async submit(id: number, retry = false): Promise<void> {
    const draft = this.draft(id);
    const e = this.eligibility(id);
    const previous = draft.receipt;
    if (
      !e ||
      this.reason(id) ||
      this.busy(id) ||
      (!draft.file && invalidText(draft.text, e.max_text_length)) ||
      (previous && (!retry || previous.status !== 'failed'))
    )
      return;
    const client_id = previous?.client_id ?? crypto.randomUUID();
    const receipt: Receipt = {
      client_id,
      status: 'sending',
      attempt: (previous?.attempt ?? 0) + 1,
      created_at: new Date().toISOString(),
    };
    const body = new FormData();
    body.set('generation', e.generation);
    body.set('client_id', client_id);
    if (previous?.attempt) body.set('retry_attempt', String(previous.attempt));
    if (draft.file) body.set('attachment', draft.file, 'upload');
    else body.set('text', draft.text.trim());
    this.put(id, { ...draft, receipt, error: undefined });
    this.submitted.set({ id });
    const current = () => !this.destroy.destroyed && this.draft(id).receipt === receipt;
    try {
      const result = await this.api.send(id, body, (progress) => {
        if (current()) this.put(id, { ...this.draft(id), progress });
      });
      if (!current()) return;
      if (result.connection_changed) {
        this.clear();
        return;
      }
      if (result.client_id !== client_id) throw new Error();
      if (result.status === 'sent' && result.message_id) {
        const message: Message = {
          id: result.message_id,
          direction: 'outgoing',
          sent_at: result.created_at,
          body: draft.text.trim() || null,
          content_kind: draft.file ? 'attachment' : 'text',
          attachments: [],
        };
        this.accepted.update((rows) => ({ ...rows, [id]: [...(rows[id] ?? []), message] }));
        this.put(id, { text: '' });
        this.onSent(id, message);
      } else if (result.status === 'failed') {
        if (result.reason === 'token_rejected') {
          this.windows.update((rows) =>
            Object.fromEntries(
              Object.entries(rows).map(([key, value]) => [
                key,
                { ...value, can_reply: false, reply_disabled_reason: 'connection' as const },
              ]),
            ),
          );
        }
        this.put(id, { ...draft, receipt: result, error: issues[result.reason ?? ''] ?? 'Message not sent.' });
      } else throw new Error();
    } catch (error) {
      if (!current()) return;
      if (error instanceof HttpErrorResponse && error.status === 401) {
        this.clear();
      } else if (error instanceof HttpErrorResponse && error.status === 409) {
        const eligibility = error.error?.data?.eligibility;
        if (!eligibility || eligibility.generation !== e.generation) {
          this.clear();
          return;
        }
        this.windows.update((rows) => ({ ...rows, [id]: eligibility }));
        this.put(id, { ...draft, error: 'Message not sent.' });
      } else if (error instanceof HttpErrorResponse && [403, 413, 419, 422, 429].includes(error.status)) {
        this.put(id, {
          ...draft,
          receipt: { ...receipt, status: 'failed', attempt: previous?.attempt ?? 0 },
          error: error.status === 429 ? issues['rate_limited'] : 'Check your access, message or attachment.',
        });
      } else {
        this.put(id, {
          ...draft,
          receipt: { ...receipt, status: 'unknown' },
          error: 'Sync and verify in Instagram before sending again.',
        });
      }
    }
  }
}
