import { Logger } from '@nestjs/common';
import { Automation, BindTrigger } from '@lark-apaas/fullstack-nestjs-core';
import { ArchiveMinutesService } from './archive-minutes.service';

@Automation()
export class ArchiveMinutesAutomationTasks {
  private readonly logger = new Logger(ArchiveMinutesAutomationTasks.name);

  constructor(private readonly minutes: ArchiveMinutesService) {}

  /** 每天 18:30 为当天有新消息的客户刷新智能纪要 */
  @BindTrigger('archive_minutes_daily')
  async refreshDaily(): Promise<void> {
    this.logger.log('开始刷新聊天记录智能纪要');
    const owners: string[] = await this.minutes.listOwners();
    let queued = 0;
    let skipped = 0;
    for (const owner of owners) {
      const result = await this.minutes.generateAll(owner);
      queued += result.queued;
      skipped += result.skipped;
    }
    this.logger.log(`聊天记录智能纪要已排队：${queued} 个会话，跳过 ${skipped} 个`);
  }
}
