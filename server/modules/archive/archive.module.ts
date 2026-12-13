import { Module } from '@nestjs/common';
import { ArchiveController } from './archive.controller';
import { ArchiveService } from './archive.service';
import { CapturesModule } from '../captures/captures.module';
import { ArchiveCollaborationService } from './archive-collaboration.service';
import { ArchiveMinutesService } from './archive-minutes.service';
import { ArchiveMinutesAutomationTasks } from './archive-minutes.automation';

@Module({
  imports: [CapturesModule],
  controllers: [ArchiveController],
  providers: [ArchiveService, ArchiveCollaborationService, ArchiveMinutesService, ArchiveMinutesAutomationTasks],
  exports: [ArchiveService, ArchiveMinutesService],
})
export class ArchiveModule {}
