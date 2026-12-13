import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { validFeishuDocumentUrl } from '@shared/knowledge-engine';
import type {
  DocumentSnapshot,
  KnowledgeConnectionStatus,
} from '@shared/api.interface';

type Envelope<T> = {
  code?: number;
  data?: T;
  tenant_access_token?: string;
  expire?: number;
};
@Injectable()
export class KnowledgeDocumentService {
  private token = '';
  private tokenUntil = 0;
  constructor(private readonly http: HttpService) {}

  status(userId: string): KnowledgeConnectionStatus {
    const configured = Boolean(
      process.env.FEISHU_KNOWLEDGE_APP_ID &&
      process.env.FEISHU_KNOWLEDGE_APP_SECRET,
    );
    const users = (process.env.FEISHU_KNOWLEDGE_SYNC_USERS || '')
      .split(',')
      .map((value) => value.trim());
    const canSync = configured && users.includes(userId);
    return {
      configured,
      canSync,
      message: !configured
        ? '尚未配置飞书文档读取连接。可先粘贴原文导入；配置客户企业应用并授予目标文档阅读权限后，才能按链接同步。'
        : !canSync
          ? '当前账号未被授权执行文档同步，请联系本应用管理员配置同步成员。'
          : '使用企业应用身份读取已授权的文档；同步只保存快照，提要经人工确认后才用于回复。',
    };
  }
  private origin(): string {
    return process.env.FEISHU_KNOWLEDGE_REGION === 'lark'
      ? 'https://open.larksuite.com'
      : 'https://open.feishu.cn';
  }
  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenUntil) return this.token;
    try {
      const { data } = await this.http.axiosRef.post<Envelope<never>>(
        `${this.origin()}/open-apis/auth/v3/tenant_access_token/internal`,
        {
          app_id: process.env.FEISHU_KNOWLEDGE_APP_ID,
          app_secret: process.env.FEISHU_KNOWLEDGE_APP_SECRET,
        },
        { timeout: 8000, maxRedirects: 0 },
      );
      if (data.code !== 0 || !data.tenant_access_token)
        throw new Error('invalid-token');
      this.token = data.tenant_access_token;
      this.tokenUntil =
        Date.now() + Math.max(0, (data.expire || 0) - 120) * 1000;
      return this.token;
    } catch {
      throw new ServiceUnavailableException(
        '飞书连接认证失败，请管理员检查企业应用凭证；未保存同步结果。',
      );
    }
  }
  private async get<T>(path: string, token: string): Promise<T> {
    try {
      const { data } = await this.http.axiosRef.get<Envelope<T>>(
        `${this.origin()}/open-apis/${path}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 8000,
          maxRedirects: 0,
          maxContentLength: 2000000,
        },
      );
      if (data.code !== 0 || !data.data) throw new Error('unavailable');
      return data.data;
    } catch {
      throw new BadRequestException(
        '无法读取该飞书文档。请核对链接、应用的API权限及文档阅读权限；旧缓存保持不变。',
      );
    }
  }
  async read(userId: string, rawUrl: string): Promise<DocumentSnapshot> {
    const status = this.status(userId);
    if (!status.canSync) throw new ForbiddenException(status.message);
    if (!validFeishuDocumentUrl(rawUrl))
      throw new BadRequestException(
        '请输入带完整 token 的飞书 /wiki/ 或 /docx/ 文档链接',
      );
    const url = new URL(rawUrl);
    const regionIsLark = process.env.FEISHU_KNOWLEDGE_REGION === 'lark';
    if (url.hostname.endsWith('.larksuite.com') !== regionIsLark) {
      throw new BadRequestException(
        '文档所属的飞书/Lark区域与当前连接配置不同，请联系管理员核对',
      );
    }
    const token = await this.accessToken();
    const parts = url.pathname.split('/').filter(Boolean);
    let documentId = parts[1];
    if (parts[0] === 'wiki') {
      const data = await this.get<{
        node: { obj_type: string; obj_token: string };
      }>(
        `wiki/v2/spaces/get_node?token=${encodeURIComponent(documentId)}`,
        token,
      );
      if (data.node.obj_type !== 'docx') {
        throw new BadRequestException(
          '该知识库节点不是新版云文档；目前请使用 Docx 文档或粘贴导入文本。',
        );
      }
      documentId = data.node.obj_token;
    }
    const path = `docx/v1/documents/${encodeURIComponent(documentId)}`;
    const [meta, raw] = await Promise.all([
      this.get<{ document: { title: string; revision_id: number } }>(
        path,
        token,
      ),
      this.get<{ content: string }>(`${path}/raw_content`, token),
    ]);
    if (!raw.content?.trim())
      throw new BadRequestException('文档没有可用的纯文本，未更新缓存');
    if (raw.content.length > 60000)
      throw new BadRequestException(
        '文档超过单篇6万字上限，请按业务主题拆成多篇文档后同步',
      );
    return {
      title: meta.document.title,
      content: raw.content,
      url: rawUrl,
      version: String(meta.document.revision_id),
      syncedAt: new Date().toISOString(),
    };
  }
}
