import { HttpModule } from '@nestjs/axios';
import { KnowledgeDocumentService } from './knowledge-document.service';
import { Module } from '@nestjs/common';
import { CapturesController } from './captures.controller';
import { CapturesService } from './captures.service';
import { BitableService } from './bitable.service';
import { WikiRagModule } from '../wiki-rag/wiki-rag.module';

@Module({
  imports: [HttpModule, WikiRagModule],
  controllers: [CapturesController],
  providers: [CapturesService, KnowledgeDocumentService, BitableService],
  exports: [CapturesService, BitableService],
})
export class CapturesModule {}
