import { workspaceWithinLimit } from '@shared/knowledge-engine';
import { KnowledgeDocumentService } from './knowledge-document.service';
import { z } from 'zod';
import {
  BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req,
  UnauthorizedException,
} from '@nestjs/common';
import { NeedLogin } from '@lark-apaas/fullstack-nestjs-core';
import type { Request } from 'express';
import {
  analysisRequestSchema,
  captureInputSchema,
  customerRecordSchema,
  historicalQuoteSchema,
  saveReplyDraftSchema,
  searchRecordSchema,
  summaryUpdateSchema,
  workspaceStateSchema,
} from '@shared/api.interface';
import { CapturesService } from './captures.service';

@Controller('api/captures')
@NeedLogin()
export class CapturesController {
  constructor(private readonly captures: CapturesService, private readonly documents: KnowledgeDocumentService) {}

  private userId(req: Request): string {
    const id: string = req.userContext?.userId;
    if (!id || req.userContext.userType === '_anonymousUser') throw new UnauthorizedException('请登录飞书');
    return id;
  }

  private ownerName(req: Request): string {
    return req.userContext?.userName || req.userContext?.userId || '未命名成员';
  }

  @Get()
  list(@Req() req: Request) { return this.captures.list(this.userId(req)); }

  @Get('workspace')
  getWorkspace(@Req() req: Request) {
    return this.captures.getWorkspace(this.userId(req));
  }

  @Get('workspace/document-connection')
  documentConnection(@Req() req: Request) {
    return this.documents.status(this.userId(req));
  }

  @Post('workspace/document-snapshot')
  readDocument(@Req() req: Request, @Body() body: unknown) {
    const input = z.object({ url: z.string().max(500) }).safeParse(body);
    if (!input.success) throw new BadRequestException('请填写飞书文档地址');
    return this.documents.read(this.userId(req), input.data.url);
  }

  @Put('workspace')
  saveWorkspace(@Req() req: Request, @Body() body: unknown) {
    const parsed = workspaceStateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? '系统配置数据格式有误');
    }
    if (!workspaceWithinLimit(parsed.data)) throw new BadRequestException('工作区配置超过850KB，请缩短快照或分库整理');
    return this.captures.saveWorkspace(this.userId(req), parsed.data);
  }

  @Get('bitable/status')
  bitableStatus(@Req() req: Request) {
    return this.captures.bitableStatus(this.userId(req));
  }

  @Post('bitable/test')
  testBitable(@Req() req: Request) {
    return this.captures.testBitable(this.userId(req));
  }

  @Post('bitable/provision')
  provisionBitable(@Req() req: Request, @Body() body: unknown) {
    const parsed = z.object({ baseName: z.string().max(100).optional() }).safeParse(body ?? {});
    return this.captures.provisionBitable(
      this.userId(req),
      parsed.success ? parsed.data.baseName : undefined,
    );
  }

  @Get('backup/export')
  exportBackup(@Req() req: Request) {
    return this.captures.exportBackupSnapshot(this.userId(req));
  }

  @Post('bitable/sync/customers')
  syncCustomers(@Req() req: Request, @Body() body: unknown) {
    const parsed = z.object({ ids: z.array(z.string().max(120)).max(500).optional() }).safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('同步参数格式有误');
    return this.captures.syncCustomers(this.userId(req), this.ownerName(req), parsed.data.ids);
  }

  @Post('bitable/sync/quotes')
  syncQuotes(@Req() req: Request, @Body() body: unknown) {
    const parsed = z.object({ ids: z.array(z.string().max(120)).max(500).optional() }).safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('同步参数格式有误');
    return this.captures.syncQuotes(this.userId(req), this.ownerName(req), parsed.data.ids);
  }

  @Post('workspace/customers')
  upsertCustomer(
    @Req() req: Request,
    @Query('sync') sync: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = customerRecordSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? '客户档案格式有误');
    }
    return this.captures.upsertCustomer(
      this.userId(req),
      parsed.data,
      sync === '1' || sync === 'true',
      this.ownerName(req),
    );
  }

  @Post('workspace/quotes')
  saveQuoteRecord(@Req() req: Request, @Query('sync') sync: string | undefined, @Body() body: unknown) {
    const parsed = historicalQuoteSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? '报价记录格式有误');
    }
    return this.captures.saveQuoteRecord(
      this.userId(req),
      parsed.data,
      sync === '1' || sync === 'true',
      this.ownerName(req),
    );
  }

  @Post('workspace/searches')
  saveSearchRecord(@Req() req: Request, @Body() body: unknown) {
    const parsed = searchRecordSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? '检索记录格式有误');
    }
    return this.captures.saveSearchRecord(this.userId(req), parsed.data);
  }

  @Post()
  ingest(@Req() req: Request, @Body() body: unknown) {
    const parsed = captureInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? '消息格式错误');
    return this.captures.ingest(this.userId(req), parsed.data);
  }

  @Post(':id/claim')
  claim(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.captures.claim(this.userId(req), id);
  }

  @Post(':id/retry')
  retry(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.captures.retry(this.userId(req), id);
  }

  @Get(':id/history')
  history(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.captures.history(this.userId(req), id);
  }

  @Get(':id')
  get(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.captures.get(this.userId(req), id);
  }

  @Post(':id/analyze')
  analyze(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const parsed = analysisRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('请选择有效的沟通场景与回复偏好');
    return this.captures.analyze(this.userId(req), id, parsed.data);
  }

  @Patch(':id/draft')
  saveDraft(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const parsed = saveReplyDraftSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? '回复草稿格式有误');
    }
    return this.captures.saveDraft(this.userId(req), id, parsed.data);
  }

  @Patch(':id')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const parsed = summaryUpdateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? '总结格式错误');
    return this.captures.update(this.userId(req), id, parsed.data);
  }
}
