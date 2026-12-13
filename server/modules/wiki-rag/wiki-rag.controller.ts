import { BadRequestException, Body, Controller, Delete, Get, Inject, Param, Post } from '@nestjs/common';
import { NeedLogin } from '@lark-apaas/fullstack-nestjs-core';
import { z } from 'zod';
import { WikiRagService } from './wiki-rag.service';

@Controller('api/wiki-rag')
@NeedLogin()
export class WikiRagController {
  constructor(@Inject(WikiRagService) private readonly service: WikiRagService) {}

  @Get('status')
  status() {
    return this.service.getStatus();
  }

  @Get('spaces')
  async spaces() {
    return { spaces: await this.service.listFeishuSpaces() };
  }

  @Post('sync')
  async sync(@Body() body: unknown) {
    const parsed = z
      .object({
        spaceId: z.string().optional(),
        chunkSize: z.number().int().min(200).max(1500).optional(),
      })
      .safeParse(body || {});
    if (!parsed.success) throw new BadRequestException('同步参数无效');
    return this.service.syncFromFeishuWiki(parsed.data);
  }

  @Post('documents')
  addDocument(@Body() body: unknown) {
    const parsed = z
      .object({
        title: z.string().min(1).max(200),
        content: z.string().min(10).max(80_000),
        url: z.string().max(500).optional(),
        chunkSize: z.number().int().min(200).max(1500).optional(),
      })
      .safeParse(body || {});
    if (!parsed.success) throw new BadRequestException('文档标题和正文不能为空（正文至少10字）');
    return this.service.addManualDocument(parsed.data);
  }

  @Delete('documents/:id')
  removeDocument(@Param('id') id: string) {
    return this.service.deleteDocument(id);
  }

  @Post('search')
  search(@Body() body: unknown) {
    const parsed = z
      .object({
        query: z.string().min(1).max(500),
        topK: z.number().int().min(1).max(15).optional(),
      })
      .safeParse(body || {});
    if (!parsed.success) throw new BadRequestException('请输入检索问题');
    const hits = this.service.search(parsed.data.query, parsed.data.topK || 5);
    return { query: parsed.data.query, hits };
  }
}
