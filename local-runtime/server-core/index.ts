import fs from 'node:fs';
import path from 'node:path';
import {
  Body,
  Controller,
  DynamicModule,
  Get,
  Global,
  Injectable,
  Module,
  Param,
  Post,
  Res,
  SetMetadata,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import { callLlmOnce, getLlmConfig, isLlmConfigured, streamLlmText } from './llm-gateway';
import { initLocalPostgresDb, type LocalDrizzleDb } from './pglite-db';

declare global {
  namespace Express {
    interface Request {
      user?: {
        userId: string;
        id: string;
        openId: string;
        name: string;
        enName: string;
        email: string;
        avatarUrl: string;
      };
      userContext?: {
        userId: string;
        id: string;
        openId: string;
        name: string;
        email: string;
        [key: string]: any;
      };
      __platform_data__?: Record<string, unknown>;
    }
  }
}

export const DRIZZLE_DATABASE = Symbol('DRIZZLE_DATABASE');
export type PostgresJsDatabase = LocalDrizzleDb;

export const NeedLogin = (): MethodDecorator & ClassDecorator =>
  SetMetadata('local:need_login', true) as MethodDecorator & ClassDecorator;

export const Automation = (_options?: unknown): ClassDecorator => () => {};
export const BindTrigger = (_options?: unknown): MethodDecorator => () => {};

const LOCAL_USER = {
  userId: process.env.LOCAL_USER_ID || 'local-owner',
  id: process.env.LOCAL_USER_ID || 'local-owner',
  openId: process.env.LOCAL_USER_ID || 'local-owner',
  name: process.env.LOCAL_USER_NAME || '本地外贸业务员',
  enName: 'Local Sales',
  email: process.env.LOCAL_USER_EMAIL || '',
  avatarUrl: '',
};

@Injectable()
export class FileService {
  private readonly baseDir = path.resolve(process.cwd(), 'data', 'uploads');

  constructor() {
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  from(bucket: string) {
    const bucketDir = path.join(this.baseDir, bucket.replace(/[^a-zA-Z0-9_-]/g, '_'));
    fs.mkdirSync(bucketDir, { recursive: true });
    return {
      upload: async (filePath: string, data: Buffer | Uint8Array | string) => {
        const safePath = filePath.replace(/^\/+/, '').replace(/\.\./g, '');
        const full = path.join(bucketDir, safePath);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, data);
        return { data: { path: safePath }, error: null };
      },
      createSignedUrl: async (filePath: string, _expiresIn = 3600) => {
        const safePath = filePath.replace(/^\/+/, '').replace(/\.\./g, '');
        return `/api/local-files/${encodeURIComponent(bucket)}/${safePath
          .split('/')
          .map(encodeURIComponent)
          .join('/')}`;
      },
    };
  }
}

function readCapabilityPrompt(capabilityId: string): {
  pluginKey: string;
  systemPrompt: string;
  templatePrompt: string;
  jsonFieldsSpec: string;
  outputField: 'summary' | 'content' | 'json';
} {
  const file = path.resolve(process.cwd(), 'server', 'capabilities', `${capabilityId}.json`);
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      pluginKey?: string;
      input?: { systemPrompt?: string; prompt?: string };
      config?: { systemPrompt?: string; prompt?: string };
      formValue?: {
        prompt?: string;
        systemPrompt?: string;
        jsonStructure?: Array<{ name?: string; paramType?: string; paramDescription?: string }>;
      };
    };
    const pluginKey = raw.pluginKey || '';
    const templatePrompt = raw.formValue?.prompt || '';
    const jsonFieldsSpec = Array.isArray(raw.formValue?.jsonStructure) && raw.formValue!.jsonStructure.length
      ? '必须严格输出包含以下字段的 JSON 对象（禁止输出 Markdown 代码块）：\n' +
        raw.formValue!.jsonStructure
          .map((f) => `- "${f.name}" (${f.paramType || 'String'}): ${f.paramDescription || ''}`)
          .join('\n')
      : '';
    const systemPrompt =
      raw.input?.systemPrompt ||
      raw.config?.systemPrompt ||
      raw.formValue?.systemPrompt ||
      raw.input?.prompt ||
      '你是外贸服装 OEM/ODM 资深业务与跟单助手，请严格基于用户输入事实作答，绝不编造未提及信息。';
    const outputField =
      pluginKey.includes('summary')
        ? 'summary'
        : pluginKey.includes('json')
          ? 'json'
          : 'content';
    return { pluginKey, systemPrompt, templatePrompt, jsonFieldsSpec, outputField };
  } catch {
    return {
      pluginKey: '@official-plugins/ai-text-generate',
      systemPrompt: '你是外贸服装 OEM/ODM 资深业务与跟单助手，请严格基于用户输入事实作答。',
      templatePrompt: '',
      jsonFieldsSpec: '',
      outputField: 'content',
    };
  }
}

function buildUserPromptFromInput(input: Record<string, unknown>, templatePrompt = ''): string {
  if (templatePrompt) {
    return templatePrompt.replace(/\{\{\s*input\.([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
      const val = input[key];
      if (typeof val === 'string') return val;
      if (Array.isArray(val)) {
        return val
          .map((v) => (v && typeof v === 'object' && 'name' in (v as any) ? `[图片文件: ${(v as any).name}]` : String(v)))
          .join(', ');
      }
      return val == null ? '' : JSON.stringify(val);
    });
  }
  if (typeof input.prompt === 'string' && input.prompt.trim()) return input.prompt;
  if (typeof input.content === 'string' && input.content.trim()) return input.content;
  if (typeof input.query === 'string' && input.query.trim()) return input.query;
  if (typeof input.search_text === 'string' && input.search_text.trim()) return input.search_text;
  if (typeof input.text === 'string' && input.text.trim()) return input.text;
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (Array.isArray(v)) {
      sanitized[k] = v.map((item) =>
        item && typeof item === 'object' && '__localFile' in (item as any)
          ? { fileName: (item as any).name, mimeType: (item as any).type }
          : item,
      );
    } else {
      sanitized[k] = v;
    }
  }
  return JSON.stringify(sanitized, null, 2);
}

function extractFirstImageDataUrl(input: Record<string, unknown>): { dataUrl?: string; fileName?: string } {
  for (const v of Object.values(input)) {
    if (Array.isArray(v)) {
      for (const item of v) {
        if (item && typeof item === 'object' && typeof (item as any).dataUrl === 'string') {
          return { dataUrl: (item as any).dataUrl, fileName: String((item as any).name || '') };
        }
      }
    }
  }
  return {};
}

function parseJsonClean(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : { value: parsed };
}

/** 真实公开网页抓取（用于客户背调 / 联网检索补充真实网页上下文） */
async function fetchPublicContextIfUrl(text: string): Promise<string> {
  const urlMatch = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (!urlMatch) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(urlMatch[0], {
      headers: { 'User-Agent': 'WhatsAppSalesWorkbench/1.0' },
      signal: controller.signal,
    });
    if (!res.ok) return `\n[官网实测抓取 ${urlMatch[0]} 返回 HTTP ${res.status}]`;
    const html = (await res.text()).slice(0, 45_000);
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
    const clean = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 2200);
    return `\n\n[官网真实抓取结果 ${urlMatch[0]}]\n标题: ${title}\n正文摘录: ${clean}`;
  } catch (err) {
    return `\n[官网抓取未联通 ${urlMatch[0]}: ${err instanceof Error ? err.message : String(err)}]`;
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class CapabilityService {
  private readonly samplesStorePath = path.resolve(process.cwd(), 'data', 'samples-store.json');
  private readonly redesignsStorePath = path.resolve(process.cwd(), 'data', 'redesigns-store.json');
  private readonly uploadsDir = path.resolve(process.cwd(), 'data', 'uploads', 'samples');

  private storePathFor(capabilityId: string): string {
    return capabilityId === 'feishu_bitable_ai_modification_record_1'
      ? this.redesignsStorePath
      : this.samplesStorePath;
  }

  private readRecords(capabilityId: string): Array<{ id: string; record: Record<string, unknown> }> {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.storePathFor(capabilityId), 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeRecords(
    capabilityId: string,
    rows: Array<{ id: string; record: Record<string, unknown> }>,
  ): void {
    const file = this.storePathFor(capabilityId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(rows, null, 2));
  }

  private persistLocalFiles(fields: Record<string, unknown>): Record<string, unknown> {
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (Array.isArray(v)) {
        out[k] = v.map((item) => {
          if (item && typeof item === 'object' && '__localFile' in (item as Record<string, unknown>)) {
            const f = item as { name?: string; type?: string; size?: number; dataUrl?: string };
            const rawName = String(f.name || `sample_${Date.now()}.png`).replace(/[^a-zA-Z0-9._-]/g, '_');
            const fileName = `${Date.now()}_${rawName}`;
            const dataUrl = String(f.dataUrl || '');
            const comma = dataUrl.indexOf(',');
            const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
            if (base64) {
              fs.writeFileSync(path.join(this.uploadsDir, fileName), Buffer.from(base64, 'base64'));
            }
            const url = `/api/local-files/samples/${encodeURIComponent(fileName)}`;
            return { url, tmpUrl: url, name: rawName, type: f.type || 'image/png', size: f.size || 0 };
          }
          return item;
        });
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  private handleLocalBitable(
    capabilityId: string,
    action: string,
    input: Record<string, unknown>,
  ): Record<string, unknown> {
    const rows = this.readRecords(capabilityId);
    const act = action.toLowerCase();

    if (act === 'getrecord') {
      const targetId = String(input.recordID || input.recordId || input.id || '');
      const found = rows.find((r) => r.id === targetId);
      return found ? { id: found.id, record: found.record } : {};
    }

    if (act === 'batchaddrecords') {
      const incoming = Array.isArray(input.records)
        ? (input.records as Array<{ record?: Record<string, unknown> }>)
        : [];
      const created: Array<{ id: string; record: Record<string, unknown> }> = [];
      for (const item of incoming) {
        const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const savedFields = this.persistLocalFiles(item.record || {});
        const row = { id, record: savedFields };
        rows.unshift(row);
        created.push(row);
      }
      this.writeRecords(capabilityId, rows);
      return { records: created };
    }

    if (act === 'batchupdaterecords') {
      const incoming = Array.isArray(input.records)
        ? (input.records as Array<{ id?: string; record?: Record<string, unknown> }>)
        : [];
      const updated: Array<{ id: string; record: Record<string, unknown> }> = [];
      for (const item of incoming) {
        const idx = rows.findIndex((r) => r.id === item.id);
        if (idx >= 0) {
          rows[idx] = {
            id: rows[idx].id,
            record: { ...rows[idx].record, ...this.persistLocalFiles(item.record || {}) },
          };
          updated.push(rows[idx]);
        }
      }
      this.writeRecords(capabilityId, rows);
      return { records: updated };
    }

    let filtered = [...rows];
    const filter = input.filter as {
      conditions?: Array<{ fieldName?: string; operator?: string; value?: unknown[] }>;
    } | undefined;
    if (filter?.conditions?.length) {
      for (const cond of filter.conditions) {
        if (!cond.fieldName || !cond.value?.length) continue;
        const expected = String(cond.value[0]);
        filtered = filtered.filter((r) => {
          const val = r.record[cond.fieldName!];
          const text =
            typeof val === 'string'
              ? val
              : val && typeof val === 'object' && 'text' in (val as Record<string, unknown>)
                ? String((val as { text?: unknown }).text || '')
                : String(val ?? '');
          return cond.operator === 'is' ? text === expected : text.includes(expected);
        });
      }
    }

    filtered.sort((a, b) => Number(b.record['创建时间'] || 0) - Number(a.record['创建时间'] || 0));
    return { records: filtered, hasMore: false, total: filtered.length };
  }

  private async loadSourceImageBytes(rawSource: unknown): Promise<{ buf: Buffer; mime: string; name: string } | null> {
    if (!rawSource) return null;
    if (typeof rawSource === 'object' && '__localFile' in (rawSource as Record<string, unknown>)) {
      const f = rawSource as { dataUrl?: string; name?: string; type?: string };
      const dataUrl = String(f.dataUrl || '');
      const comma = dataUrl.indexOf(',');
      if (comma >= 0) {
        return {
          buf: Buffer.from(dataUrl.slice(comma + 1), 'base64'),
          mime: f.type || 'image/png',
          name: f.name || 'sample.png',
        };
      }
      return null;
    }
    if (typeof rawSource !== 'string') return null;
    const src = rawSource.trim();
    if (/^data:([^;]+);base64,(.+)$/i.test(src)) {
      const m = /^data:([^;]+);base64,(.+)$/i.exec(src)!;
      return { buf: Buffer.from(m[2], 'base64'), mime: m[1], name: 'sample.png' };
    }
    const localIdx = src.indexOf('/api/local-files/');
    if (localIdx >= 0) {
      const rel = decodeURIComponent(src.slice(localIdx + '/api/local-files/'.length))
        .replace(/^\/+/, '')
        .replace(/\.\./g, '');
      const fullPath = path.resolve(process.cwd(), 'data', 'uploads', rel);
      if (fs.existsSync(fullPath)) {
        const ext = path.extname(fullPath).toLowerCase();
        const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
        return { buf: fs.readFileSync(fullPath), mime, name: path.basename(fullPath) };
      }
    }
    if (/^https?:\/\//i.test(src)) {
      const res = await fetch(src, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return null;
      const ab = await res.arrayBuffer();
      const mime = res.headers.get('content-type') || 'image/png';
      return { buf: Buffer.from(ab), mime, name: 'sample.png' };
    }
    return null;
  }

  private async executeSampleImageCapability(
    capabilityId: string,
    input: Record<string, unknown>,
  ): Promise<{ images: string[] }> {
    const imageApiKey = (process.env.IMAGE_API_KEY || '').trim();
    const imageBaseUrl = (process.env.IMAGE_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const imageModel = (process.env.IMAGE_MODEL || 'gpt-image-1').trim();

    if (!imageApiKey) {
      const err = new Error(
        '尚未配置样衣图片模型（IMAGE_API_KEY）。当前大模型网关仅提供文本/识图能力，不包含图生图模型；请前往左侧「模型与配置 → 样衣图片模型」配置 OpenAI gpt-image-1 / SiliconFlow FLUX / 豆包 Seedream 等生图接口后即可使用 AI 改款与抠图。',
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 400;
      err.code = 'IMAGE_MODEL_NOT_CONFIGURED';
      throw err;
    }

    const rawImages = Array.isArray(input.images)
      ? input.images
      : Array.isArray(input.image_url)
        ? input.image_url
        : [];
    const loadedSource = await this.loadSourceImageBytes(rawImages[0]);

    let prompt = '';
    if (capabilityId === 'sample_clothing_image_matting_1') {
      const mType = Array.isArray(input.matting_type) ? String(input.matting_type[0] || 'background') : 'background';
      const customReq = typeof input.custom_requirement === 'string' ? input.custom_requirement.trim() : '';
      prompt =
        mType === 'custom' && customReq
          ? `Edit this garment photograph cleanly: ${customReq}. Preserve garment texture and studio quality.`
          : 'Remove the background cleanly and isolate the garment on a pure transparent/solid white studio background with crisp edges.';
    } else {
      prompt = String(input.modification_requirements || '').trim() || 'Refine garment studio photo cleanly';
    }

    let resData: { data?: Array<{ b64_json?: string; url?: string }> } | null = null;
    let lastErr = '';

    if (loadedSource) {
      try {
        const form = new FormData();
        form.append('model', imageModel);
        form.append('prompt', prompt);
        form.append(
          'image',
          new Blob([new Uint8Array(loadedSource.buf)], { type: loadedSource.mime }),
          loadedSource.name,
        );
        const editRes = await fetch(`${imageBaseUrl}/images/edits`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${imageApiKey}` },
          body: form,
          signal: AbortSignal.timeout(60_000),
        });
        if (editRes.ok) {
          resData = (await editRes.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
        } else {
          const txt = await editRes.text().catch(() => '');
          lastErr = `edits HTTP ${editRes.status}: ${txt.slice(0, 180)}`;
          if (![400, 404, 405].includes(editRes.status)) {
            throw new Error(lastErr);
          }
        }
      } catch (err) {
        if (!lastErr) lastErr = err instanceof Error ? err.message : String(err);
      }
    }

    if (!resData?.data?.length) {
      const genRes = await fetch(`${imageBaseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${imageApiKey}`,
        },
        body: JSON.stringify({ model: imageModel, prompt }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!genRes.ok) {
        const txt = await genRes.text().catch(() => '');
        throw new Error(`图片模型调用失败 (${genRes.status}): ${txt.slice(0, 200) || lastErr}`);
      }
      resData = (await genRes.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    }

    const first = resData?.data?.[0];
    if (!first) {
      throw new Error('图片模型未返回生成结果');
    }

    fs.mkdirSync(this.uploadsDir, { recursive: true });
    const fileName = `ai_rev_${Date.now()}.png`;
    const outPath = path.join(this.uploadsDir, fileName);

    if (first.b64_json) {
      fs.writeFileSync(outPath, Buffer.from(first.b64_json, 'base64'));
    } else if (first.url) {
      const imgResp = await fetch(first.url, { signal: AbortSignal.timeout(30_000) });
      if (!imgResp.ok) throw new Error(`下载生成图片失败: HTTP ${imgResp.status}`);
      fs.writeFileSync(outPath, Buffer.from(await imgResp.arrayBuffer()));
    } else {
      throw new Error('图片模型返回数据中缺少 b64_json 或 url');
    }

    return { images: [`/api/local-files/samples/${encodeURIComponent(fileName)}`] };
  }

  async call(capabilityId: string, input: Record<string, unknown> = {}): Promise<any> {
    return this.load(capabilityId).call(input);
  }

  load(capabilityId: string) {
    return {
      call: async (
        actionOrInput: string | Record<string, unknown> = {},
        maybeInput?: Record<string, unknown>,
      ): Promise<any> => {
        const rawInput: Record<string, unknown> =
          typeof actionOrInput === 'string' ? maybeInput || {} : actionOrInput || {};
        const action =
          typeof actionOrInput === 'string'
            ? actionOrInput
            : typeof rawInput.__action === 'string'
              ? rawInput.__action
              : '';
        const input = { ...rawInput };
        delete input.__action;

        // 1. 飞书通知类 capability
        if (capabilityId === 'customer_digest_notify') {
          const webhook = (process.env.FEISHU_WEBHOOK_URL || '').trim();
          if (!webhook) {
            return { ok: true, mode: 'dry_run', message: '未配置 FEISHU_WEBHOOK_URL，已跳过外部推送' };
          }
          const res = await fetch(webhook, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              msg_type: 'text',
              content: { text: String(input.content || input.text || JSON.stringify(input)) },
            }),
          });
          return { ok: res.ok, status: res.status };
        }

        // 2. 样衣库本地存储替代 feishu-bitable
        if (
          capabilityId === 'sample_clothing_material_library_1' ||
          capabilityId === 'feishu_bitable_ai_modification_record_1'
        ) {
          return this.handleLocalBitable(capabilityId, action || 'searchRecords', input);
        }

        // 2.5 样衣库图片生成与抠图专用图片模型网关（独立于文本大模型网关）
        if (
          capabilityId === 'sample_clothing_ai_revision_1' ||
          capabilityId === 'sample_clothing_image_matting_1'
        ) {
          return this.executeSampleImageCapability(capabilityId, input);
        }

        // 3. 大模型文本/总结/JSON/背调/样衣识图与智能搜索能力
        const meta = readCapabilityPrompt(capabilityId);
        let userPrompt = buildUserPromptFromInput(input, meta.templatePrompt);

        if (capabilityId === 'sales-web-search') {
          const webCtx = await fetchPublicContextIfUrl(userPrompt);
          userPrompt += webCtx;
        }

        if (meta.outputField === 'json') {
          const img = extractFirstImageDataUrl(input);
          if (img.fileName) {
            userPrompt += `\n\n[上传样衣文件名线索: ${img.fileName}]`;
          }
          const sys = [meta.systemPrompt, meta.jsonFieldsSpec, '请只输出合法的 JSON 对象，不要附加任何多余解释。']
            .filter(Boolean)
            .join('\n\n');
          const content = await callLlmOnce({
            systemPrompt: sys,
            userPrompt,
            tier: img.dataUrl ? 'strong' : 'fast',
            jsonMode: true,
            imageDataUrl: img.dataUrl,
          });
          try {
            const parsedObj = parseJsonClean(content);
            return { ...parsedObj, output: parsedObj, raw: content };
          } catch {
            return { output: {}, raw: content };
          }
        }

        // 流式返回 AsyncIterable（兼容 collectCapabilityText 与后端 ArchiveMinutesService）
        const field = meta.outputField;
        const tier = capabilityId === 'sales-web-search' || capabilityId === 'chat-archive-minutes' ? 'strong' : 'fast';
        const sysPrompt =
          typeof input.systemPrompt === 'string' && input.systemPrompt.trim()
            ? input.systemPrompt
            : meta.systemPrompt;
        const boundedPrompt =
          userPrompt.length > 7500
            ? `${userPrompt.slice(0, 2200)}\n\n...[较早历史消息已折叠以加速实时研判]...\n\n${userPrompt.slice(-5000)}`
            : userPrompt;

        async function* gen() {
          for await (const chunk of streamLlmText({ systemPrompt: sysPrompt, userPrompt: boundedPrompt, tier })) {
            yield { [field]: chunk };
          }
        }
        return gen();
      },
    };
  }
}

@Controller('api/local-capabilities')
export class LocalCapabilitiesController {
  constructor(private readonly capabilityService: CapabilityService) {}

  @Get('status')
  status() {
    const cfg = getLlmConfig();
    return {
      llmConfigured: isLlmConfigured(),
      baseUrl: cfg.baseUrl,
      fastModel: cfg.fastModel,
      strongModel: cfg.strongModel,
      imageModelConfigured: Boolean((process.env.IMAGE_API_KEY || '').trim()),
      imageBaseUrl: (process.env.IMAGE_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      imageModel: (process.env.IMAGE_MODEL || 'gpt-image-1').trim(),
      firecrawlConfigured: Boolean((process.env.FIRECRAWL_API_KEY || '').trim()),
      jinaConfigured: Boolean((process.env.JINA_API_KEY || '').trim()),
      tavilyConfigured: Boolean((process.env.TAVILY_API_KEY || '').trim()),
      feishuWebhookConfigured: Boolean((process.env.FEISHU_WEBHOOK_URL || '').trim()),
    };
  }

  @Get('health')
  health() {
    const cfg = getLlmConfig();
    let ragDocs = 0;
    let ragChunks = 0;
    try {
      const ragRaw = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'data', 'wiki-rag-index.json'), 'utf8'),
      );
      ragDocs = Array.isArray(ragRaw.documents) ? ragRaw.documents.length : 0;
      ragChunks = Array.isArray(ragRaw.chunks) ? ragRaw.chunks.length : 0;
    } catch {
      // ignore
    }
    let sampleCount = 0;
    try {
      const spRaw = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'data', 'samples-store.json'), 'utf8'),
      );
      sampleCount = Array.isArray(spRaw) ? spRaw.length : 0;
    } catch {
      // ignore
    }
    return {
      ok: true,
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      database: 'PGlite Embedded PostgreSQL (data/pgdata)',
      llmConfigured: isLlmConfigured(),
      fastModel: cfg.fastModel,
      strongModel: cfg.strongModel,
      imageModelConfigured: Boolean((process.env.IMAGE_API_KEY || '').trim()),
      imageBaseUrl: (process.env.IMAGE_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      imageModel: (process.env.IMAGE_MODEL || 'gpt-image-1').trim(),
      ragDocs,
      ragChunks,
      sampleCount,
      feishuBitableBound: Boolean((process.env.FEISHU_BASE_APP_TOKEN || '').trim()),
    };
  }

  @Post('test-webhook')
  async testWebhook() {
    const res = await this.capabilityService.load('customer_digest_notify').call({
      text: `【汇黎外贸销售协同工作台】本地生产节点联调通知 · ${new Date().toLocaleString('zh-CN')}`,
    });
    return res;
  }

  @Post('config')
  updateConfig(
    @Body()
    body: {
      llmApiKey?: string;
      llmBaseUrl?: string;
      llmFastModel?: string;
      llmStrongModel?: string;
      imageApiKey?: string;
      imageBaseUrl?: string;
      imageModel?: string;
      firecrawlApiKey?: string;
      jinaApiKey?: string;
      tavilyApiKey?: string;
      feishuWebhookUrl?: string;
    },
  ) {
    const updates: Record<string, string> = {};
    if (body.llmApiKey !== undefined && body.llmApiKey.trim()) {
      process.env.LLM_API_KEY = body.llmApiKey.trim();
      updates.LLM_API_KEY = process.env.LLM_API_KEY;
    }
    if (body.llmBaseUrl !== undefined && body.llmBaseUrl.trim()) {
      process.env.LLM_BASE_URL = body.llmBaseUrl.trim();
      updates.LLM_BASE_URL = process.env.LLM_BASE_URL;
    }
    if (body.llmFastModel !== undefined && body.llmFastModel.trim()) {
      process.env.LLM_FAST_MODEL = body.llmFastModel.trim();
      updates.LLM_FAST_MODEL = process.env.LLM_FAST_MODEL;
    }
    if (body.llmStrongModel !== undefined && body.llmStrongModel.trim()) {
      process.env.LLM_STRONG_MODEL = body.llmStrongModel.trim();
      updates.LLM_STRONG_MODEL = process.env.LLM_STRONG_MODEL;
    }
    if (body.imageApiKey !== undefined && body.imageApiKey.trim()) {
      process.env.IMAGE_API_KEY = body.imageApiKey.trim();
      updates.IMAGE_API_KEY = process.env.IMAGE_API_KEY;
    }
    if (body.imageBaseUrl !== undefined && body.imageBaseUrl.trim()) {
      process.env.IMAGE_BASE_URL = body.imageBaseUrl.trim().replace(/\/+$/, '');
      updates.IMAGE_BASE_URL = process.env.IMAGE_BASE_URL;
    }
    if (body.imageModel !== undefined && body.imageModel.trim()) {
      process.env.IMAGE_MODEL = body.imageModel.trim();
      updates.IMAGE_MODEL = process.env.IMAGE_MODEL;
    }
    if (body.firecrawlApiKey !== undefined && body.firecrawlApiKey.trim()) {
      process.env.FIRECRAWL_API_KEY = body.firecrawlApiKey.trim();
      updates.FIRECRAWL_API_KEY = process.env.FIRECRAWL_API_KEY;
    }
    if (body.jinaApiKey !== undefined && body.jinaApiKey.trim()) {
      process.env.JINA_API_KEY = body.jinaApiKey.trim();
      updates.JINA_API_KEY = process.env.JINA_API_KEY;
    }
    if (body.tavilyApiKey !== undefined && body.tavilyApiKey.trim()) {
      process.env.TAVILY_API_KEY = body.tavilyApiKey.trim();
      updates.TAVILY_API_KEY = process.env.TAVILY_API_KEY;
    }
    if (body.feishuWebhookUrl !== undefined && body.feishuWebhookUrl.trim()) {
      process.env.FEISHU_WEBHOOK_URL = body.feishuWebhookUrl.trim();
      updates.FEISHU_WEBHOOK_URL = process.env.FEISHU_WEBHOOK_URL;
    }

    // 同步持久化到本地 .env，重启不丢失
    if (Object.keys(updates).length > 0) {
      const envPath = path.resolve(process.cwd(), '.env');
      let lines = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : [];
      for (const [k, v] of Object.entries(updates)) {
        const idx = lines.findIndex((l) => l.startsWith(`${k}=`));
        if (idx >= 0) lines[idx] = `${k}=${v}`;
        else lines.push(`${k}=${v}`);
      }
      fs.writeFileSync(envPath, lines.join('\n'));
    }

    return this.status();
  }

  @Post(':id/call')
  async callCapability(
    @Param('id') id: string,
    @Body() input: Record<string, unknown>,
    @Res() res: Response,
  ) {
    try {
      const result = await this.capabilityService.load(id).call(input || {});
      if (
        result &&
        typeof result === 'object' &&
        Symbol.asyncIterator in result &&
        typeof (result as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
      ) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        res.write(': connected\n\n');
        for await (const chunk of result as AsyncIterable<unknown>) {
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const statusCode =
        err && typeof err === 'object' && 'statusCode' in err && typeof (err as any).statusCode === 'number'
          ? (err as any).statusCode
          : 500;
      const errCode =
        err && typeof err === 'object' && 'code' in err && typeof (err as any).code === 'string'
          ? (err as any).code
          : undefined;
      if (!res.headersSent) {
        res.status(statusCode).json({ ...(errCode ? { code: errCode } : {}), message, error: message });
      } else {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  }
}

@Global()
@Module({})
export class PlatformModule {
  static forRoot(): DynamicModule {
    return {
      module: PlatformModule,
      controllers: [LocalCapabilitiesController],
      providers: [
        {
          provide: DRIZZLE_DATABASE,
          useFactory: async () => initLocalPostgresDb(),
        },
        CapabilityService,
        FileService,
      ],
      exports: [DRIZZLE_DATABASE, CapabilityService, FileService],
    };
  }
}

export async function configureApp(
  app: NestExpressApplication,
  _options?: { disableSwagger?: boolean },
): Promise<void> {
  app.enableCors({ origin: true, credentials: true });
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  // 注入本地用户上下文，让原版所有 @NeedLogin() 与 req.userContext / req.user / req.__platform_data__ 无缝生效
  app.use((req: Request, _res: Response, next: NextFunction) => {
    req.user = LOCAL_USER;
    req.userContext = {
      ...LOCAL_USER,
      user_id: LOCAL_USER.userId,
    };
    req.__platform_data__ = {
      user: LOCAL_USER,
      env: 'local',
      appName: 'WhatsApp 销售协同工作台（本地版）',
    };
    next();
  });

  // 托管本地上传的样衣图片
  const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  app.use('/api/local-files', express.static(uploadsDir));

  // 托管编译后的前端静态资源
  const clientDist = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false }));
  }
}
