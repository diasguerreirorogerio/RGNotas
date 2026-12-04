import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { IS_SELF_HOSTED, type DeploymentMode } from '@/shared/deployment-mode';
import { blockedDeploymentMode } from '@/shared/deployment-mode-env';
import { PaymentSettingsRepository } from '../domain/payment-settings';

const CHECK_MS = 30_000;
/** If the graceful shutdown hangs, leave anyway: the container restarts the process. */
const FORCE_EXIT_MS = 20_000;

/**
 * The instance mode decides which modules load, so it only changes on a fresh start. This watches
 * the mode saved in Admin → Cobrança and, when it differs from the one this process started with,
 * shuts the process down cleanly; Docker (`restart: unless-stopped`) starts it again in the new
 * mode. Every API replica and worker does the same within 30 seconds.
 */
@Injectable()
export class DeploymentModeWatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeploymentModeWatcher.name);
  private timer: NodeJS.Timeout | null = null;
  private restarting = false;

  constructor(
    private readonly settings: PaymentSettingsRepository,
    /** Tests replace the exit. */
    private readonly stop: () => void = () => {
      process.kill(process.pid, 'SIGTERM');
      setTimeout(() => process.exit(0), FORCE_EXIT_MS);
    },
    readonly bootMode: DeploymentMode = IS_SELF_HOSTED
      ? 'self_hosted'
      : 'cloud',
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.check(), CHECK_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Right after the admin saves a new mode: restart this process without waiting 30 s. */
  checkSoon(delayMs = 1500): void {
    if (process.env.NODE_ENV === 'test') return;
    setTimeout(() => void this.check(), delayMs).unref?.();
  }

  /** True when this process is restarting into the saved mode. */
  async check(): Promise<boolean> {
    if (this.restarting) return true;
    let saved: DeploymentMode | null;
    try {
      saved = (await this.settings.load()).deploymentMode;
    } catch {
      return false;
    }
    if (!saved || saved === this.bootMode) return false;
    // Startup refused the saved mode (this .env cannot run it): restarting would only loop.
    if (blockedDeploymentMode()?.mode === saved) return false;
    this.restarting = true;
    this.logger.warn({
      event: 'deployment_mode_restart',
      from: this.bootMode,
      to: saved,
    });
    this.stop();
    return true;
  }
}
