import { BadRequestException, Body, Controller, Inject, Post } from '@nestjs/common';
import { FileService, NeedLogin } from '@lark-apaas/fullstack-nestjs-core';
import { z } from 'zod';

@Controller('api/samples')
@NeedLogin()
export class SamplesController {
  constructor(@Inject(FileService) private readonly files: FileService) {}

  @Post('image-url')
  async imageUrl(@Body() body: unknown) {
    const parsed = z.object({ url: z.string().max(4000) }).safeParse(body);
    if (!parsed.success) throw new BadRequestException('图片地址无效');
    let pathname: string;
    try { pathname = new URL(parsed.data.url, 'https://local.invalid').pathname; }
    catch { throw new BadRequestException('图片地址无效'); }
    const match = /^\/(?:spark\/)?app\/(app_[\w]+)\/runtime\/api\/v1\/storage\/object\/([^/]+)\/(.+)$/.exec(pathname);
    if (!match || match[1] !== 'app_17hehnq30t9') throw new BadRequestException('仅支持本应用生成的图片');
    let bucket: string;
    let file: string;
    try { bucket = decodeURIComponent(match[2]); file = decodeURIComponent(match[3]); }
    catch { throw new BadRequestException('图片路径无效'); }
    if (bucket.includes('/') || file.split('/').includes('..')) throw new BadRequestException('图片路径无效');
    const url = await this.files.from(bucket).createSignedUrl(file, 3600);
    if (!url) throw new BadRequestException('图片签名失败，请重试');
    return { url };
  }
}
