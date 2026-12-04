import { ConflictException, Injectable } from '@nestjs/common';
import { emailLayout, paragraph } from '@/infra/external/email/email-templates';
import { EmailService } from '@/modules/email/application/email.service';
import { PlatformCommunicationService } from '@/modules/platform-communication/infra/platform-communication.service';
import type {
  PlatformCommunicationPatch,
  PlatformCommunicationSettings,
} from '@/modules/platform-communication/platform-communication.types';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import {
  BROADCAST_MAX_RECIPIENTS,
  PlatformBroadcastRecipientsReadRepository,
  type BroadcastSegment,
} from '../infra/read/platform-broadcast-recipients.read-repository';
import type { PlatformAdminActor } from '../platform-admin.guard';

export type BroadcastPreview = {
  recipients: number;
  /** More than BROADCAST_MAX_RECIPIENTS: the send is refused. */
  tooMany: boolean;
};

/** The text the admin wrote, one paragraph per blank-line-separated block. */
export function broadcastEmail(subject: string, body: string) {
  const blocks = body
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(paragraph);
  return emailLayout(subject, blocks);
}

/**
 * Admin → Comunicação: the banner and maintenance mode (stored by PlatformCommunicationService) and
 * the e-mail to a group. Every change and every send goes to the platform audit trail.
 */
@Injectable()
export class PlatformCommunicationAdminService {
  constructor(
    private readonly communication: PlatformCommunicationService,
    private readonly recipients: PlatformBroadcastRecipientsReadRepository,
    private readonly email: EmailService,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  settings(): PlatformCommunicationSettings {
    return this.communication.current();
  }

  async save(
    actor: PlatformAdminActor,
    patch: PlatformCommunicationPatch,
  ): Promise<PlatformCommunicationSettings> {
    const saved = await this.communication.save(patch, actor.email);
    await this.audit.insert({
      actorUserId: actor.authUserId,
      actorEmail: actor.email,
      action: 'communication_changed',
      payload: {
        ...(patch.banner
          ? {
              banner: {
                message: patch.banner.message,
                level: patch.banner.level,
                until: patch.banner.until?.toISOString() ?? null,
              },
            }
          : {}),
        ...(patch.maintenance ? { maintenance: patch.maintenance } : {}),
      },
      success: true,
      ipHash: actor.ipHash,
    });
    return saved;
  }

  async preview(segment: BroadcastSegment): Promise<BroadcastPreview> {
    const list = await this.recipients.list(segment, new Date());
    return {
      recipients: Math.min(list.length, BROADCAST_MAX_RECIPIENTS),
      tooMany: list.length > BROADCAST_MAX_RECIPIENTS,
    };
  }

  /**
   * Sends only when the group still has the size the admin saw in the preview, so a click never
   * reaches more people than confirmed.
   */
  async send(
    actor: PlatformAdminActor,
    input: {
      segment: BroadcastSegment;
      subject: string;
      body: string;
      expectedRecipients: number;
    },
  ): Promise<{ sent: number }> {
    const list = await this.recipients.list(input.segment, new Date());
    if (list.length > BROADCAST_MAX_RECIPIENTS)
      throw new ConflictException({
        code: 'BROADCAST_TOO_MANY_RECIPIENTS',
        message: `A send reaches at most ${BROADCAST_MAX_RECIPIENTS} addresses.`,
      });
    if (list.length !== input.expectedRecipients)
      throw new ConflictException({
        code: 'BROADCAST_RECIPIENTS_CHANGED',
        message:
          'The group changed since the preview. Check the number again before sending.',
      });
    const rendered = broadcastEmail(input.subject, input.body);
    for (const to of list) await this.email.enqueueNotice(to, rendered);
    await this.audit.insert({
      actorUserId: actor.authUserId,
      actorEmail: actor.email,
      action: 'broadcast_sent',
      reason: input.subject,
      payload: { segment: input.segment, recipients: list.length },
      success: true,
      ipHash: actor.ipHash,
    });
    return { sent: list.length };
  }
}
