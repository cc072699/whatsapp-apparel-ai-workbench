import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UnauthorizedException,
} from '@nestjs/common';
import { NeedLogin } from '@lark-apaas/fullstack-nestjs-core';
import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { z } from 'zod';
import {
  ARCHIVE_EXPORT_FORMATS,
  archiveIngestInputSchema,
  type ArchiveExportFormat,
} from '@shared/api.interface';
import { ArchiveService } from './archive.service';
import { ArchiveCollaborationService } from './archive-collaboration.service';
import { ArchiveMinutesService } from './archive-minutes.service';

const conversationQuerySchema = z.object({
  q: z.string().trim().max(100).default(''),
});

const messageQuerySchema = z.object({
  q: z.string().trim().max(100).default(''),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  cursor: z.string().max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const exportQuerySchema = z.object({
  format: z.enum(ARCHIVE_EXPORT_FORMATS).default('csv'),
});

@Controller('api/archive')
@NeedLogin()
export class ArchiveController {
  constructor(
    private readonly archive: ArchiveService,
    private readonly collaboration: ArchiveCollaborationService,
    private readonly minutes: ArchiveMinutesService,
  ) {}

  @Get('collaboration/status')
  collaborationStatus(@Req() request: Request) {
    return this.collaboration.status(this.userId(request));
  }

  @Post('conversations/:id/sync-directory')
  async syncDirectory(@Req() request: Request, @Param('id', ParseUUIDPipe) id: string) {
    try {
      return await this.collaboration.sync(this.userId(request), id);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error instanceof Error ? error.message : '聊天目录同步失败');
    }
  }

  @Post('conversations/:id/document')
  async createDocument(@Req() request: Request, @Param('id', ParseUUIDPipe) id: string) {
    try {
      return await this.collaboration.createDocument(this.userId(request), id);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error instanceof Error ? error.message : '聊天文档生成失败');
    }
  }

  @Get('minutes')
  minutesList(@Req() request: Request) {
    return this.minutes.list(this.userId(request));
  }

  @Post('minutes/generate-all')
  minutesGenerateAll(@Req() request: Request) {
    return this.minutes.generateAll(this.userId(request));
  }

  @Get('minutes/:id')
  minutesDetail(@Req() request: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.minutes.get(this.userId(request), id);
  }

  @Post('minutes/:id/generate')
  minutesGenerate(@Req() request: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const force: boolean = Boolean((body as { force?: unknown } | undefined)?.force === true);
    return this.minutes.generate(this.userId(request), id, force);
  }

  private userId(request: Request): string {
    const id: string | undefined = request.userContext?.userId;
    if (!id || request.userContext.userType === '_anonymousUser') {
      throw new UnauthorizedException('请登录飞书');
    }
    return id;
  }

  @Post('ingest')
  ingest(@Req() request: Request, @Body() body: unknown) {
    const parsed = archiveIngestInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message || '聊天归档格式错误',
      );
    }
    return this.archive.append(this.userId(request), parsed.data);
  }

  @Get('summary')
  summary(@Req() request: Request) {
    return this.archive.summary(this.userId(request));
  }

  @Get('conversations')
  conversations(@Req() request: Request, @Query() query: unknown) {
    const parsed = conversationQuerySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException('联系人搜索条件有误');
    return this.archive.conversations(this.userId(request), parsed.data.q);
  }

  @Get('conversations/:id/messages')
  messages(
    @Req() request: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ) {
    const parsed = messageQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message || '聊天查询条件有误',
      );
    }
    return this.archive.messages(this.userId(request), id, {
      body: parsed.data.q || undefined,
      from: parsed.data.from,
      to: parsed.data.to,
      cursor: parsed.data.cursor,
      limit: parsed.data.limit,
    });
  }

  @Get('conversations/:id/export')
  async export(
    @Req() request: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const parsed = exportQuerySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException('导出格式仅支持 CSV 或 JSONL');
    const format: ArchiveExportFormat = parsed.data.format;
    const contentTypes: Record<ArchiveExportFormat, string> = {
      csv: 'text/csv; charset=utf-8',
      jsonl: 'application/x-ndjson; charset=utf-8',
    };
    response.setHeader('Content-Type', contentTypes[format]);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="wa-archive-${id}.${format}"`,
    );
    response.setHeader('Cache-Control', 'no-store');
    const lines = this.archive.exportLines(
      this.userId(request),
      id,
      format,
    );
    return new StreamableFile(Readable.from(lines));
  }
}
