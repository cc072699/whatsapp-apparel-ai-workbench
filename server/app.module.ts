import { APP_FILTER } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { PlatformModule } from '@lark-apaas/fullstack-nestjs-core';

import { GlobalExceptionFilter } from './common/filters/exception.filter';
import { ViewModule } from './modules/view/view.module';
import { CapturesModule } from './modules/captures/captures.module';
import { ArchiveModule } from './modules/archive/archive.module';
import { SamplesModule } from './modules/samples/samples.module';
import { CustomerDigestModule } from './modules/customer-digest/customer-digest.module';
import { DueDiligenceModule } from './modules/due-diligence/due-diligence.module';
import { WikiRagModule } from './modules/wiki-rag/wiki-rag.module';

@Module({
  imports: [
    // 平台 Module，提供平台能力
    PlatformModule.forRoot(),
    // ====== @route-section: business-modules START ======
    // Place all business modules here.Do NOT add fallback modules here.
    CapturesModule,
    ArchiveModule,
    SamplesModule,
    CustomerDigestModule,
    DueDiligenceModule,
    WikiRagModule,
    // ====== @route-section: business-modules END ======

    // ⚠️ @route-order: last
    // ViewModule is the fallback route module, must be registered last.
    ViewModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
