import { BadRequestException, Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { NeedLogin } from '@lark-apaas/fullstack-nestjs-core';
import { z } from 'zod';
import { DueDiligenceService } from './due-diligence.service';

const runSchema = z.object({
  companyName: z.string().max(200).optional(),
  website: z.string().max(300).optional(),
  email: z.string().max(200).optional(),
  phone: z.string().max(60).optional(),
  countryHint: z.string().max(80).optional(),
  contextNotes: z.string().max(1500).optional(),
  conversationKey: z.string().max(200).optional(),
});

@Controller('api/due-diligence')
@NeedLogin()
export class DueDiligenceController {
  constructor(@Inject(DueDiligenceService) private readonly service: DueDiligenceService) {}

  @Get('history')
  history() {
    return { items: this.service.listHistory() };
  }

  @Post('run')
  async run(@Body() body: unknown) {
    const parsed = runSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException('背调输入参数无效');
    }
    const { companyName, website, email, phone } = parsed.data;
    if (!companyName?.trim() && !website?.trim() && !email?.trim() && !phone?.trim()) {
      throw new BadRequestException('请至少输入公司/品牌名、官网域名、邮箱或国际手机号中的一项');
    }
    return this.service.run(parsed.data);
  }
}
