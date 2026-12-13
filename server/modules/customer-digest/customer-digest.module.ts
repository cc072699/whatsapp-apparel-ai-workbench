import { Module } from '@nestjs/common';
import { CustomerDigestAutomationTasks } from './customer-digest.automation';
import { CustomerDigestService } from './customer-digest.service';

@Module({
  providers: [CustomerDigestService, CustomerDigestAutomationTasks],
  exports: [CustomerDigestService],
})
export class CustomerDigestModule {}
