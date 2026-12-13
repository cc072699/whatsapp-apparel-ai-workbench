import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { CapturesService } from '../captures/captures.service';
import { BitableService } from '../captures/bitable.service';
import { ArchiveService } from './archive.service';
import type { WorkspaceState } from '@shared/api.interface';

const DIRECTORY_FIELDS = [
  ['归档标识', 1], ['联系人', 1], ['账号', 1], ['归属用户', 1],
  ['会话类型', 1], ['消息数', 2], ['首条消息时间', 5],
  ['最近消息时间', 5], ['最近归档时间', 5], ['同步时间', 5],
  ['聊天文档', 1],
] as const;

interface DirectoryTable {
  table_id: string;
  name: string;
}

@Injectable()
export class ArchiveCollaborationService {
  private readonly tableTasks = new Map<string, Promise<string>>();
  private readonly operations = new Map<string, Promise<unknown>>();

  constructor(
    private readonly archive: ArchiveService,
    private readonly captures: CapturesService,
    private readonly bitable: BitableService,
  ) {}

  async status(userId: string) {
    const workspace = await this.captures.getWorkspace(userId);
    const connection = this.bitable.status(workspace);
    return {
      directoryReady: connection.configured,
      documentReady: connection.configured,
      baseUrl: connection.baseUrl,
      directoryUrl: process.env.FEISHU_BASE_ARCHIVE_TABLE_ID
        ? `${connection.baseUrl.split('?')[0]}?table=${encodeURIComponent(process.env.FEISHU_BASE_ARCHIVE_TABLE_ID)}`
        : connection.baseUrl,
    };
  }

  private async exclusive<T>(key: string, action: () => Promise<T>): Promise<T> {
    if (this.operations.has(key)) throw new Error('该联系人的协同操作正在执行，请稍后再试');
    const task = Promise.resolve().then(action);
    this.operations.set(key, task);
    try {
      return await task;
    } finally {
      this.operations.delete(key);
    }
  }

  private directoryTable(workspace: WorkspaceState): Promise<string> {
    const token = this.bitable.resolveConfig(workspace).appToken;
    const current = this.tableTasks.get(token);
    if (current) return current;
    const task = this.ensureDirectoryTable(workspace).catch((error: unknown) => {
      this.tableTasks.delete(token);
      throw error;
    });
    this.tableTasks.set(token, task);
    return task;
  }

  private async ensureDirectoryTable(workspace: WorkspaceState): Promise<string> {
    const token = this.bitable.resolveConfig(workspace).appToken;
    const path = `/open-apis/bitable/v1/apps/${encodeURIComponent(token)}/tables`;
    let cursor = '';
    let tableId = '';
    do {
      const result = await this.bitable.request<{
        items?: DirectoryTable[]; has_more?: boolean; page_token?: string;
      }>(workspace, `${path}?page_size=100${cursor ? `&page_token=${encodeURIComponent(cursor)}` : ''}`, { method: 'GET' });
      tableId = result.items?.find((table) => table.name === '聊天目录')?.table_id || '';
      if (tableId || !result.has_more) break;
      if (!result.page_token || result.page_token === cursor) throw new Error('无法完整读取 Base 数据表列表');
      cursor = result.page_token;
    } while (cursor);
    if (!tableId) {
      const created = await this.bitable.request<{ table_id?: string }>(workspace, path, {
        method: 'POST',
        body: JSON.stringify({ table: {
          name: '聊天目录', default_view_name: '全部聊天目录',
          fields: DIRECTORY_FIELDS.map(([field_name, type]) => ({ field_name, type })),
        } }),
      });
      if (!created.table_id) throw new Error('创建聊天目录未返回数据表标识');
      tableId = created.table_id;
    }
    const schema = await this.bitable.request<{ items?: Array<{ field_name: string; type: number }> }>(
      workspace, `${path}/${encodeURIComponent(tableId)}/fields?page_size=100`, { method: 'GET' },
    );
    for (const [name, type] of DIRECTORY_FIELDS) {
      if (!schema.items?.some((field) => field.field_name === name && field.type === type)) {
        throw new Error(`聊天目录字段不匹配：${name}，请管理员检查现有子表`);
      }
    }
    return tableId;
  }

  private async syncRow(userId: string, id: string, workspace: WorkspaceState, documentUrl?: string) {
    const conversation = await this.archive.conversation(userId, id);
    const tableId = await this.directoryTable(workspace);
    const uniqueId = createHash('sha256').update(`${userId}:${id}`).digest('hex');
    const fields: Record<string, unknown> = {
      '归档标识': uniqueId,
      '联系人': conversation.displayName,
      '账号': conversation.accountLabel,
      '归属用户': userId,
      '会话类型': conversation.isGroup ? '群聊' : '联系人',
      '消息数': conversation.messageCount,
      '首条消息时间': conversation.firstMessageAt.getTime(),
      '最近消息时间': conversation.lastMessageAt.getTime(),
      '最近归档时间': conversation.lastSyncAt.getTime(),
      '同步时间': Date.now(),
    };
    if (documentUrl) fields['聊天文档'] = documentUrl;
    const recordId = await this.bitable.syncDirectoryRecord(workspace, tableId, uniqueId, fields);
    return { recordId, tableId };
  }

  sync(userId: string, id: string) {
    return this.exclusive(`${userId}:${id}`, async () => {
      await this.archive.conversation(userId, id);
      const workspace = await this.captures.getWorkspace(userId);
      return this.syncRow(userId, id, workspace);
    });
  }

  createDocument(userId: string, id: string) {
    return this.exclusive(`${userId}:${id}`, async () => {
      const conversation = await this.archive.conversation(userId, id);
      const folderToken = (process.env.FEISHU_ARCHIVE_FOLDER_TOKEN || '').trim();
      const workspace = await this.captures.getWorkspace(userId);
      const rawBaseUrl = this.bitable.status(workspace).baseUrl || 'https://feishu.cn';
      const origin = rawBaseUrl.startsWith('http') ? new URL(rawBaseUrl).origin : 'https://feishu.cn';
      const exportedAt = new Date().toISOString();
      const paragraphs = [
        `联系人：${conversation.displayName}；账号：${conversation.accountLabel}`,
        `导出时间：${exportedAt}。本文件是已归档消息的快照，不含媒体原件。`,
      ];
      for await (const line of this.archive.exportLines(userId, id, 'jsonl')) {
        const message = JSON.parse(line) as { sentAt: string; direction: string; messageType: string; body: string };
        const sender = message.direction === 'out' ? '我方' : message.direction === 'in' ? conversation.displayName : '方向未知';
        paragraphs.push(`${message.sentAt} · ${sender} · ${message.messageType}`);
        const characters = Array.from(message.body || '（无文本）');
        for (let offset = 0; offset < characters.length; offset += 1500) {
          paragraphs.push(characters.slice(offset, offset + 1500).join(''));
        }
        if (paragraphs.length > 2000) throw new Error('聊天内容超出单篇文档导出上限，请使用 CSV / JSONL 导出完整记录');
      }
      const docPayload: Record<string, unknown> = {
        title: `${conversation.displayName} · 聊天档案 · ${exportedAt.slice(0, 10)}`,
      };
      if (folderToken) docPayload.folder_token = folderToken;
      const created = await this.bitable.request<{ document?: { document_id?: string } }>(
        workspace, '/open-apis/docx/v1/documents', {
          method: 'POST', body: JSON.stringify(docPayload),
        },
      );
      const documentId = created.document?.document_id;
      if (!documentId) throw new Error('飞书未返回文档标识');
      const url = `${origin}/docx/${encodeURIComponent(documentId)}`;
      try {
        for (let offset = 0; offset < paragraphs.length; offset += 50) {
          await this.bitable.request(workspace,
            `/open-apis/docx/v1/documents/${documentId}/blocks/${documentId}/children`, {
              method: 'POST', body: JSON.stringify({ children: paragraphs.slice(offset, offset + 50).map((content) => ({
                block_type: 2, text: { elements: [{ text_run: { content } }] },
              })) }),
            });
        }
      } catch {
        return { url, complete: false, directorySynced: false, message: '文档写入中断，内容不完整；请使用 CSV / JSONL 保留完整记录。' };
      }
      try {
        await this.syncRow(userId, id, workspace, url);
        return { url, complete: true, directorySynced: true, message: '聊天文档已生成，链接已更新到聊天目录' };
      } catch {
        return { url, complete: true, directorySynced: false, message: '聊天文档已生成，但目录同步失败，请保留文档链接' };
      }
    });
  }
}
