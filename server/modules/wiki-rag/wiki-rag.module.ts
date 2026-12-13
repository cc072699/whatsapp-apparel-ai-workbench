import { Module } from '@nestjs/common';
import { WikiRagController } from './wiki-rag.controller';
import { WikiRagService } from './wiki-rag.service';

@Module({
  controllers: [WikiRagController],
  providers: [WikiRagService],
  exports: [WikiRagService],
})
export class WikiRagModule {}
