import { Logger } from '@nestjs/common';
import { Automation, BindTrigger } from '@lark-apaas/fullstack-nestjs-core';
import { CustomerDigestService } from './customer-digest.service';

@Automation()
export class CustomerDigestAutomationTasks {
  private readonly logger = new Logger(CustomerDigestAutomationTasks.name);

  constructor(private readonly digest: CustomerDigestService) {}

  @BindTrigger('customer_digest_morning')
  async sendMorningDigest(): Promise<void> {
    this.logger.log('开始推送 09:00 客户跟进总结');
    const summary = await this.digest.runSlot('morning');
    this.logger.log(`09:00 客户跟进总结推送结束：已发 ${summary.sent}，失败 ${summary.failed}，跳过 ${summary.skipped}`);
  }

  @BindTrigger('customer_digest_evening')
  async sendEveningDigest(): Promise<void> {
    this.logger.log('开始推送 18:00 客户跟进总结');
    const summary = await this.digest.runSlot('evening');
    this.logger.log(`18:00 客户跟进总结推送结束：已发 ${summary.sent}，失败 ${summary.failed}，跳过 ${summary.skipped}`);
  }
}
