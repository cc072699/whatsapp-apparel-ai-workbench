import { Injectable, Logger } from '@nestjs/common';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import {
  CUSTOMER_PRIORITY_LABELS,
  CUSTOMER_STAGE_LABELS,
  QUOTE_RECORD_STATUS_LABELS,
  type CustomerRecord,
  type HistoricalQuote,
  type WorkspaceState,
} from '@shared/api.interface';

const FEISHU_HOST = process.env.FEISHU_BASE_REGION === 'lark'
  ? 'https://open.larksuite.com'
  : 'https://open.feishu.cn';

const CUSTOMER_TABLE_FIELDS = {
  code: '客户编号',
  name: '客户名称',
  company: '公司/品牌',
  country: '国家/地区',
  contact: '联系方式',
  category: '询盘品类',
  spec: '规格要求',
  qty: '意向数量',
  price: '目标价',
  tradeTerm: '贸易条款',
  stage: '跟进阶段',
  priority: '优先级',
  coreDemand: '核心需求',
  missing: '待确认项',
  nextAction: '下一步动作',
  owner: '负责人',
  updatedAt: '最近更新',
  appId: '应用记录ID',
  syncedAt: '同步时间',
} as const;

const QUOTE_TABLE_FIELDS = {
  code: '报价单号',
  customerName: '客户名称',
  conversationKey: '客户标识',
  company: '公司/品牌',
  product: '产品/品类',
  spec: '规格明细',
  quantity: '数量',
  currency: '币种',
  unitPrice: '单价',
  totalAmount: '总金额',
  tradeTerm: '贸易条款',
  sampleFee: '打样费',
  leadTime: '交期（天）',
  paymentTerm: '付款方式',
  status: '报价状态',
  quotedAt: '报价时间',
  textZh: '中文话术',
  textEn: '英文话术',
  remarks: '备注',
  owner: '负责人',
  appId: '应用报价ID',
  syncedAt: '同步时间',
} as const;

export interface BitableErrorItem {
  id: string;
  name: string;
  message: string;
}

export interface BitableSyncResult {
  total: number;
  synced: number;
  failed: number;
  errors: BitableErrorItem[];
}

export interface BitableConnectionStatus {
  configured: boolean;
  customersReady: boolean;
  quotesReady: boolean;
  baseName: string;
  baseUrl: string;
  customerTableId: string;
  quoteTableId: string;
  lastSyncedAt: string;
  lastSyncError: string;
}

interface ResolvedConfig {
  configured: boolean;
  customersReady: boolean;
  quotesReady: boolean;
  appId: string;
  appSecret: string;
  appToken: string;
  customerTableId: string;
  quoteTableId: string;
  baseName: string;
  baseUrl: string;
  lastSyncedAt: string;
  lastSyncError: string;
}

interface FeishuResponse<T> {
  code: number;
  msg: string;
  data?: T;
  tenant_access_token?: string;
  expire?: number;
}

class BitableApiError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly status: number,
  ) {
    super(message);
    this.name = 'BitableApiError';
  }
}

@Injectable()
export class BitableService {
  private readonly logger = new Logger(BitableService.name);
  private tokenCache: { token: string; expiresAt: number; appId: string } | null = null;

  async request<T>(workspace: WorkspaceState, path: string, init: RequestInit): Promise<T> {
    const config = this.resolveConfig(workspace);
    if (!config.configured) throw new Error('多维表连接尚未配置');
    return this.api<T>(config, path, init);
  }

  async syncDirectoryRecord(
    workspace: WorkspaceState,
    tableId: string,
    uniqueId: string,
    fields: Record<string, unknown>,
  ): Promise<string> {
    return this.upsertRecord(this.resolveConfig(workspace), tableId, '归档标识', uniqueId, fields, '');
  }

  resolveConfig(workspace: WorkspaceState): ResolvedConfig {
    const config = workspace.bitableConfig;
    const appId = (process.env.FEISHU_BASE_APP_ID || '').trim();
    const appSecret = (process.env.FEISHU_BASE_APP_SECRET || '').trim();
    const appToken = (config.appToken || process.env.FEISHU_BASE_APP_TOKEN || '').trim();
    const customerTableId = (config.customerTableId || config.tableId || process.env.FEISHU_BASE_CUSTOMER_TABLE_ID || '').trim();
    const quoteTableId = (config.quoteTableId || process.env.FEISHU_BASE_QUOTE_TABLE_ID || '').trim();
    // 双通道：优先使用 App 凭证；未配置 AppSecret 时自动走本机 lark-cli 已登录身份 (--as user)
    const credentialsReady = true;
    const customersReady = Boolean(credentialsReady && appToken && customerTableId);
    const quotesReady = Boolean(credentialsReady && appToken && quoteTableId);
    return {
      configured: customersReady || quotesReady,
      customersReady,
      quotesReady,
      appId,
      appSecret,
      appToken,
      customerTableId,
      quoteTableId,
      baseName: config.baseName || '汇黎外贸服装 · 客户与 ERP 报价台账',
      baseUrl: config.bitableUrl || process.env.FEISHU_BASE_URL || (appToken ? `https://feishu.cn/base/${appToken}` : ''),
      lastSyncedAt: config.lastSyncedAt,
      lastSyncError: config.lastSyncError,
    };
  }

  /** 一键在飞书云空间创建并初始化标准「客户台账 + 报价单台账」多维表格 */
  async provisionNewBase(baseName = '汇黎外贸服装 · 客户与 ERP 报价台账'): Promise<{
    appToken: string;
    baseUrl: string;
    baseName: string;
    customerTableId: string;
    quoteTableId: string;
  }> {
    const dummyCfg: ResolvedConfig = {
      configured: true,
      customersReady: true,
      quotesReady: true,
      appId: (process.env.FEISHU_BASE_APP_ID || '').trim(),
      appSecret: (process.env.FEISHU_BASE_APP_SECRET || '').trim(),
      appToken: '',
      customerTableId: '',
      quoteTableId: '',
      baseName,
      baseUrl: '',
      lastSyncedAt: '',
      lastSyncError: '',
    };

    const appCreated = await this.api<{ app?: { app_token?: string; url?: string; default_table_id?: string } }>(
      dummyCfg,
      '/open-apis/bitable/v1/apps',
      {
        method: 'POST',
        body: JSON.stringify({ name: baseName, time_zone: 'Asia/Shanghai' }),
      },
    );
    const appToken = appCreated.app?.app_token;
    if (!appToken) throw new Error('飞书未返回新建多维表格 app_token，请确认本机 lark-cli 已登录');
    const baseUrl = appCreated.app?.url || `https://feishu.cn/base/${appToken}`;
    const defaultTableId = appCreated.app?.default_table_id || '';

    const customerSchema = [
      { field_name: CUSTOMER_TABLE_FIELDS.name, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.company, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.country, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.contact, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.category, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.spec, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.qty, type: 2 },
      { field_name: CUSTOMER_TABLE_FIELDS.price, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.tradeTerm, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.stage, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.priority, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.coreDemand, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.missing, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.nextAction, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.owner, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.code, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.appId, type: 1 },
      { field_name: CUSTOMER_TABLE_FIELDS.updatedAt, type: 5 },
      { field_name: CUSTOMER_TABLE_FIELDS.syncedAt, type: 5 },
    ];

    const quoteSchema = [
      { field_name: QUOTE_TABLE_FIELDS.code, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.customerName, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.company, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.product, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.spec, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.quantity, type: 2 },
      { field_name: QUOTE_TABLE_FIELDS.currency, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.unitPrice, type: 2 },
      { field_name: QUOTE_TABLE_FIELDS.totalAmount, type: 2 },
      { field_name: QUOTE_TABLE_FIELDS.tradeTerm, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.sampleFee, type: 2 },
      { field_name: QUOTE_TABLE_FIELDS.leadTime, type: 2 },
      { field_name: QUOTE_TABLE_FIELDS.paymentTerm, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.status, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.textZh, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.textEn, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.remarks, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.owner, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.conversationKey, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.appId, type: 1 },
      { field_name: QUOTE_TABLE_FIELDS.quotedAt, type: 5 },
      { field_name: QUOTE_TABLE_FIELDS.syncedAt, type: 5 },
    ];

    const customerTbl = await this.api<{ table_id?: string }>(
      dummyCfg,
      `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables`,
      {
        method: 'POST',
        body: JSON.stringify({
          table: { name: '客户台账', default_view_name: '全部外贸客户', fields: customerSchema },
        }),
      },
    );
    const quoteTbl = await this.api<{ table_id?: string }>(
      dummyCfg,
      `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables`,
      {
        method: 'POST',
        body: JSON.stringify({
          table: { name: '报价单台账', default_view_name: '全部正式报价单', fields: quoteSchema },
        }),
      },
    );

    if (!customerTbl.table_id || !quoteTbl.table_id) {
      throw new Error('多维表子表初始化失败');
    }

    // 清理空白默认表（若存在且非新建业务表）
    if (defaultTableId && defaultTableId !== customerTbl.table_id && defaultTableId !== quoteTbl.table_id) {
      await this.api(
        dummyCfg,
        `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables/${encodeURIComponent(defaultTableId)}`,
        { method: 'DELETE' },
      ).catch(() => undefined);
    }

    return {
      appToken,
      baseUrl: `${baseUrl.split('?')[0]}?table=${customerTbl.table_id}`,
      baseName,
      customerTableId: customerTbl.table_id,
      quoteTableId: quoteTbl.table_id,
    };
  }

  status(workspace: WorkspaceState): BitableConnectionStatus {
    const config = this.resolveConfig(workspace);
    return {
      configured: config.configured,
      customersReady: config.customersReady,
      quotesReady: config.quotesReady,
      baseName: config.baseName,
      baseUrl: config.baseUrl,
      customerTableId: config.customerTableId,
      quoteTableId: config.quoteTableId,
      lastSyncedAt: config.lastSyncedAt,
      lastSyncError: config.lastSyncError,
    };
  }

  async testConnection(workspace: WorkspaceState): Promise<{ ok: boolean; message: string }> {
    const config = this.resolveConfig(workspace);
    if (!config.customersReady) {
      return { ok: false, message: '多维表尚未完成绑定或服务端缺少应用凭证' };
    }
    try {
      await this.listFields(config, config.customerTableId);
      return { ok: true, message: `已连接「${config.baseName}」` };
    } catch (error) {
      return { ok: false, message: this.errorMessage(error) };
    }
  }

  async syncCustomers(
    workspace: WorkspaceState,
    customers: CustomerRecord[],
    ownerName: string,
  ): Promise<{ result: BitableSyncResult; updates: Map<string, string>; syncedAt: string }> {
    const config = this.resolveConfig(workspace);
    if (!config.customersReady) throw new Error('多维表尚未绑定客户台账或服务端缺少应用凭证');
    const syncedAt = new Date().toISOString();
    const updates = new Map<string, string>();
    const result: BitableSyncResult = { total: customers.length, synced: 0, failed: 0, errors: [] };
    for (const customer of customers) {
      try {
        const recordId = await this.upsertRecord(
          config,
          config.customerTableId,
          CUSTOMER_TABLE_FIELDS.appId,
          customer.id,
          this.customerFields(customer, ownerName, syncedAt),
          customer.bitableRecordId,
        );
        updates.set(customer.id, recordId);
        result.synced += 1;
      } catch (error) {
        result.failed += 1;
        result.errors.push({ id: customer.id, name: customer.customerName, message: this.errorMessage(error) });
        if (this.isFatalSyncError(error)) {
          result.failed = Math.max(result.failed, customers.length - result.synced);
          break;
        }
      }
    }
    return { result, updates, syncedAt };
  }

  async syncQuotes(
    workspace: WorkspaceState,
    quotes: HistoricalQuote[],
    ownerName: string,
  ): Promise<{ result: BitableSyncResult; updates: Map<string, string>; syncedAt: string }> {
    const config = this.resolveConfig(workspace);
    if (!config.quotesReady) throw new Error('多维表尚未绑定报价记录或服务端缺少应用凭证');
    const syncedAt = new Date().toISOString();
    const updates = new Map<string, string>();
    const result: BitableSyncResult = { total: quotes.length, synced: 0, failed: 0, errors: [] };
    for (const quote of quotes) {
      try {
        const recordId = await this.upsertRecord(
          config,
          config.quoteTableId,
          QUOTE_TABLE_FIELDS.appId,
          quote.id,
          this.quoteFields(quote, ownerName, syncedAt),
          quote.bitableRecordId,
        );
        updates.set(quote.id, recordId);
        result.synced += 1;
      } catch (error) {
        result.failed += 1;
        result.errors.push({ id: quote.id, name: quote.productName, message: this.errorMessage(error) });
        if (this.isFatalSyncError(error)) {
          result.failed = Math.max(result.failed, quotes.length - result.synced);
          break;
        }
      }
    }
    return { result, updates, syncedAt };
  }

  private customerFields(customer: CustomerRecord, ownerName: string, syncedAt: string): Record<string, unknown> {
    const fields: Record<string, unknown> = {
      [CUSTOMER_TABLE_FIELDS.code]: customer.id,
      [CUSTOMER_TABLE_FIELDS.name]: customer.customerName,
      [CUSTOMER_TABLE_FIELDS.appId]: customer.id,
      [CUSTOMER_TABLE_FIELDS.syncedAt]: Date.parse(syncedAt),
    };
    const optional: Record<string, unknown> = {
      [CUSTOMER_TABLE_FIELDS.company]: customer.company,
      [CUSTOMER_TABLE_FIELDS.country]: customer.country,
      [CUSTOMER_TABLE_FIELDS.contact]: customer.contactHandle,
      [CUSTOMER_TABLE_FIELDS.category]: customer.category,
      [CUSTOMER_TABLE_FIELDS.spec]: customer.specSummary,
      [CUSTOMER_TABLE_FIELDS.price]: customer.targetPrice,
      [CUSTOMER_TABLE_FIELDS.tradeTerm]: customer.tradeTerm,
      [CUSTOMER_TABLE_FIELDS.stage]: CUSTOMER_STAGE_LABELS[customer.stage],
      [CUSTOMER_TABLE_FIELDS.priority]: CUSTOMER_PRIORITY_LABELS[customer.priority],
      [CUSTOMER_TABLE_FIELDS.coreDemand]: customer.coreDemand,
      [CUSTOMER_TABLE_FIELDS.missing]: customer.missingPoints,
      [CUSTOMER_TABLE_FIELDS.nextAction]: customer.nextAction,
      [CUSTOMER_TABLE_FIELDS.owner]: ownerName,
    };
    if (customer.targetQty > 0) optional[CUSTOMER_TABLE_FIELDS.qty] = customer.targetQty;
    const updated = this.toTimestamp(customer.updatedAt);
    if (Number.isFinite(updated)) optional[CUSTOMER_TABLE_FIELDS.updatedAt] = updated;
    return { ...fields, ...this.withoutEmpty(optional) };
  }

  private quoteFields(quote: HistoricalQuote, ownerName: string, syncedAt: string): Record<string, unknown> {
    const fields: Record<string, unknown> = {
      [QUOTE_TABLE_FIELDS.code]: quote.id,
      [QUOTE_TABLE_FIELDS.appId]: quote.id,
      [QUOTE_TABLE_FIELDS.syncedAt]: Date.parse(syncedAt),
    };
    const optional: Record<string, unknown> = {
      [QUOTE_TABLE_FIELDS.customerName]: quote.customerName,
      [QUOTE_TABLE_FIELDS.conversationKey]: quote.conversationKey,
      [QUOTE_TABLE_FIELDS.company]: quote.company,
      [QUOTE_TABLE_FIELDS.product]: quote.productName,
      [QUOTE_TABLE_FIELDS.spec]: quote.specDetail,
      [QUOTE_TABLE_FIELDS.quantity]: quote.quantity,
      [QUOTE_TABLE_FIELDS.currency]: quote.currency,
      [QUOTE_TABLE_FIELDS.unitPrice]: quote.unitPrice,
      [QUOTE_TABLE_FIELDS.totalAmount]: quote.totalAmount,
      [QUOTE_TABLE_FIELDS.tradeTerm]: quote.tradeTerm,
      [QUOTE_TABLE_FIELDS.sampleFee]: quote.sampleFee,
      [QUOTE_TABLE_FIELDS.leadTime]: quote.leadTimeDays,
      [QUOTE_TABLE_FIELDS.paymentTerm]: quote.paymentTerm,
      [QUOTE_TABLE_FIELDS.status]: QUOTE_RECORD_STATUS_LABELS[quote.status],
      [QUOTE_TABLE_FIELDS.textZh]: quote.quoteTextZh,
      [QUOTE_TABLE_FIELDS.textEn]: quote.quoteTextEn,
      [QUOTE_TABLE_FIELDS.remarks]: quote.remarks,
      [QUOTE_TABLE_FIELDS.owner]: ownerName,
    };
    const quoted = this.toTimestamp(quote.quotedAt);
    if (Number.isFinite(quoted)) optional[QUOTE_TABLE_FIELDS.quotedAt] = quoted;
    return { ...fields, ...this.withoutEmpty(optional) };
  }

  private toTimestamp(value: string): number {
    const trimmed = value.trim();
    if (/^\d{4}\/\d{1,2}\/\d{1,2}[ T]\d{1,2}:\d{2}(:\d{2})?$/u.test(trimmed)) {
      return Date.parse(`${trimmed.replace(/\//g, '-').replace(' ', 'T')}+08:00`);
    }
    return Date.parse(trimmed);
  }

  private withoutEmpty(fields: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(fields).filter(([, value]) => !this.isEmptyValue(value)),
    );
  }

  private isEmptyValue(value: unknown): boolean {
    if (value === '' || value === null || value === undefined) return true;
    if (typeof value === 'number') return !Number.isFinite(value);
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed === '' || trimmed === '待确认' || trimmed === '待补充' || trimmed === '-' || trimmed === '—';
    }
    return false;
  }

  private async upsertRecord(
    config: ResolvedConfig,
    tableId: string,
    uniqueField: string,
    uniqueValue: string,
    fields: Record<string, unknown>,
    existingRecordId: string,
  ): Promise<string> {
    if (existingRecordId) {
      try {
        await this.updateRecord(config, tableId, existingRecordId, fields);
        return existingRecordId;
      } catch (error) {
        if (!this.isRecordMissing(error)) throw error;
        this.logger.warn(`记录 ${existingRecordId} 不存在，按唯一键查找或重建`);
      }
    }
    const found = await this.findRecordId(config, tableId, uniqueField, uniqueValue);
    if (found) {
      await this.updateRecord(config, tableId, found, fields);
      return found;
    }
    return this.createRecord(config, tableId, fields);
  }

  private async runLarkBaseCli(args: string[], jsonPayload?: unknown): Promise<any> {
    const larkBin = process.platform === 'win32' ? 'lark-cli.cmd' : 'lark-cli';
    let tmpJson = '';
    const finalArgs = [...args, '--as', 'user', '--format', 'json'];
    try {
      if (jsonPayload !== undefined) {
        tmpJson = path.join(
          os.tmpdir(),
          `lark_base_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.json`,
        );
        fs.writeFileSync(tmpJson, JSON.stringify(jsonPayload), 'utf8');
        finalArgs.push('--json', `@${tmpJson}`);
      }
      const { stdout } = await execFileAsync(larkBin, finalArgs, {
        timeout: 25_000,
        windowsHide: true,
        shell: process.platform === 'win32',
        maxBuffer: 15 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout);
      if (parsed?.ok === false) {
        throw new Error(parsed?.error?.message || 'lark-cli base 执行失败');
      }
      return parsed?.data ?? parsed;
    } finally {
      if (tmpJson) {
        try {
          fs.unlinkSync(tmpJson);
        } catch {
          // ignore
        }
      }
    }
  }

  private async updateRecord(
    config: ResolvedConfig,
    tableId: string,
    recordId: string,
    fields: Record<string, unknown>,
  ): Promise<void> {
    if (!config.appId || !config.appSecret) {
      await this.runLarkBaseCli(
        ['base', '+record-batch-update', '--base-token', config.appToken, '--table-id', tableId],
        { update_records: { [recordId]: fields } },
      );
      return;
    }
    await this.api(
      config,
      `/open-apis/bitable/v1/apps/${config.appToken}/tables/${tableId}/records/${recordId}`,
      { method: 'PUT', body: JSON.stringify({ fields }) },
    );
  }

  private async createRecord(
    config: ResolvedConfig,
    tableId: string,
    fields: Record<string, unknown>,
  ): Promise<string> {
    if (!config.appId || !config.appSecret) {
      const res = await this.runLarkBaseCli(
        ['base', '+record-batch-create', '--base-token', config.appToken, '--table-id', tableId],
        { create_records: [fields] },
      );
      const recordId =
        res?.record_id_list?.[0] ||
        res?.records?.[0]?.record_id ||
        res?.create_records?.[0]?.record_id;
      if (!recordId) throw new Error('多维表未返回记录 ID');
      return String(recordId);
    }
    const created = await this.api<{ record?: { record_id?: string } }>(
      config,
      `/open-apis/bitable/v1/apps/${config.appToken}/tables/${tableId}/records`,
      { method: 'POST', body: JSON.stringify({ fields }) },
    );
    const recordId = created.record?.record_id;
    if (!recordId) throw new Error('多维表未返回记录 ID');
    return recordId;
  }

  private isRecordMissing(error: unknown): boolean {
    if (error instanceof Error && /not found|不存在|1254041/i.test(error.message)) return true;
    return error instanceof BitableApiError && (error.code === 1254041 || error.status === 404);
  }

  private isFatalSyncError(error: unknown): boolean {
    if (!(error instanceof BitableApiError)) return false;
    return [99991672, 99991663, 99991661, 1254302, 1254303, 1254000].includes(error.code);
  }

  private async findRecordId(
    config: ResolvedConfig,
    tableId: string,
    uniqueField: string,
    uniqueValue: string,
  ): Promise<string> {
    if (!config.appId || !config.appSecret) {
      const res = await this.runLarkBaseCli([
        'base',
        '+record-list',
        '--base-token',
        config.appToken,
        '--table-id',
        tableId,
        '--limit',
        '100',
      ]);
      const colNames: string[] = Array.isArray(res?.fields) ? res.fields : [];
      const rows: unknown[][] = Array.isArray(res?.data) ? res.data : [];
      const ids: string[] = Array.isArray(res?.record_id_list) ? res.record_id_list : [];
      const colIdx = colNames.indexOf(uniqueField);
      if (colIdx >= 0) {
        for (let i = 0; i < rows.length; i++) {
          const cell = rows[i]?.[colIdx];
          if (String(cell ?? '').trim() === uniqueValue) {
            return ids[i] || '';
          }
        }
      }
      return '';
    }
    const response = await this.api<{ items?: Array<{ record_id?: string }> }>(
      config,
      `/open-apis/bitable/v1/apps/${config.appToken}/tables/${tableId}/records/search`,
      {
        method: 'POST',
        body: JSON.stringify({
          filter: {
            conjunction: 'and',
            conditions: [{ field_name: uniqueField, operator: 'is', value: [uniqueValue] }],
          },
          automatic_fields: false,
          page_size: 1,
        }),
      },
    );
    return response.items?.[0]?.record_id || '';
  }

  private async listFields(config: ResolvedConfig, tableId: string): Promise<unknown> {
    if (!config.appId || !config.appSecret) {
      return this.runLarkBaseCli([
        'base',
        '+field-list',
        '--base-token',
        config.appToken,
        '--table-id',
        tableId,
      ]);
    }
    return this.api(
      config,
      `/open-apis/bitable/v1/apps/${config.appToken}/tables/${tableId}/fields?page_size=1`,
      { method: 'GET' },
    );
  }

  private async tenantToken(config: ResolvedConfig): Promise<string> {
    if (this.tokenCache && this.tokenCache.appId === config.appId && Date.now() < this.tokenCache.expiresAt) {
      return this.tokenCache.token;
    }
    const response = await fetch(`${FEISHU_HOST}/open-apis/auth/v3/tenant_access_token/internal`, {
      signal: AbortSignal.timeout(15000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ app_id: config.appId, app_secret: config.appSecret }),
    });
    const payload = await response.json() as FeishuResponse<never>;
    if (payload.code !== 0 || !payload.tenant_access_token) {
      throw new Error(`获取应用令牌失败：${payload.msg || response.status}`);
    }
    this.tokenCache = {
      token: payload.tenant_access_token,
      expiresAt: Date.now() + Math.max(60, (payload.expire || 7200) - 300) * 1000,
      appId: config.appId,
    };
    return payload.tenant_access_token;
  }

  private async apiViaLarkCli<T>(urlPathWithQuery: string, init: RequestInit): Promise<T> {
    const method = (init.method || 'GET').toUpperCase();
    const [cleanPath, rawQuery = ''] = urlPathWithQuery.split('?');
    const args: string[] = ['api', method, cleanPath, '--as', 'user', '--format', 'json'];
    const tempFiles: string[] = [];

    try {
      if (rawQuery) {
        const paramsObj: Record<string, string> = {};
        for (const [k, v] of new URLSearchParams(rawQuery).entries()) {
          paramsObj[k] = v;
        }
        if (Object.keys(paramsObj).length > 0) {
          const pFile = path.join(os.tmpdir(), `lark_params_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.json`);
          fs.writeFileSync(pFile, JSON.stringify(paramsObj), 'utf8');
          tempFiles.push(pFile);
          args.push('--params', `@${pFile}`);
        }
      }

      if (typeof init.body === 'string' && init.body.trim()) {
        const bFile = path.join(os.tmpdir(), `lark_body_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.json`);
        fs.writeFileSync(bFile, init.body, 'utf8');
        tempFiles.push(bFile);
        args.push('--data', `@${bFile}`);
      }

      const larkBin = process.platform === 'win32' ? 'lark-cli.cmd' : 'lark-cli';
      const { stdout } = await execFileAsync(larkBin, args, {
        timeout: 25_000,
        windowsHide: true,
        shell: process.platform === 'win32',
        maxBuffer: 15 * 1024 * 1024,
      });

      const payload = JSON.parse(stdout) as FeishuResponse<T> & { ok?: boolean; error?: { code?: number; message?: string } };
      if (typeof payload.code === 'number') {
        if (payload.code === 0) return (payload.data ?? payload) as T;
        throw new BitableApiError(this.mapError(payload.code, payload.msg), payload.code, 400);
      }
      if (payload.ok === false) {
        const errCode = payload.error?.code ?? -1;
        throw new BitableApiError(this.mapError(errCode, payload.error?.message || 'lark-cli 调用失败'), errCode, 400);
      }
      return (payload.data ?? payload) as T;
    } catch (err) {
      if (err instanceof BitableApiError) throw err;
      const stderrText =
        err && typeof err === 'object' && 'stderr' in err && typeof (err as any).stderr === 'string'
          ? (err as any).stderr
          : '';
      const stdoutText =
        err && typeof err === 'object' && 'stdout' in err && typeof (err as any).stdout === 'string'
          ? (err as any).stdout
          : '';
      for (const raw of [stdoutText, stderrText]) {
        try {
          const j = JSON.parse(raw.trim());
          const c = Number(j?.code ?? j?.error?.code ?? -1);
          const m = String(j?.msg ?? j?.error?.message ?? '');
          if (c !== -1 || m) {
            throw new BitableApiError(this.mapError(c, m), c, 400);
          }
        } catch (inner) {
          if (inner instanceof BitableApiError) throw inner;
        }
      }
      throw new Error(`通过本机 lark-cli 访问飞书多维表失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      for (const f of tempFiles) {
        try {
          fs.unlinkSync(f);
        } catch {
          // ignore
        }
      }
    }
  }

  private async api<T>(config: ResolvedConfig, urlPath: string, init: RequestInit, attempt = 0): Promise<T> {
    if (!config.appId || !config.appSecret) {
      return this.apiViaLarkCli<T>(urlPath, init);
    }
    const token = await this.tenantToken(config);
    const response = await fetch(`${FEISHU_HOST}${urlPath}`, {
      ...init,
      signal: init.signal || AbortSignal.timeout(15000),
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {}),
      },
    });
    const payload = await response.json().catch(() => null) as FeishuResponse<T> | null;
    if (!payload) {
      throw new BitableApiError(`多维表接口返回异常（HTTP ${response.status}）`, -1, response.status);
    }
    if (payload.code === 0) return (payload.data ?? payload) as T;
    if ((payload.code === 1254291 || response.status === 429) && attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      return this.api<T>(config, urlPath, init, attempt + 1);
    }
    if (payload.code === 99991663 || payload.code === 99991661) {
      this.tokenCache = null;
      if (attempt < 1) return this.api<T>(config, urlPath, init, attempt + 1);
    }
    throw new BitableApiError(this.mapError(payload.code, payload.msg), payload.code, response.status);
  }

  private mapError(code: number, message: string): string {
    if (code === 99991672) return '应用缺少本次操作所需权限，请管理员核对多维表检索、建表、读写或文档创建编辑的应用身份权限';
    if (code === 99991663 || code === 99991661 || code === 99991668) return '应用访问令牌无效或已过期，请检查应用凭证';
    if (code === 1254302 || code === 1254303) return '应用尚未加入多维表协作者，请在多维表设置中授权';
    if (code === 1254000) return '多维表 App Token 无效，请重新绑定';
    if (code === 1254040) return '多维表数据表不存在，请重新绑定';
    if (code === 1254041) return '多维表记录不存在';
    if (code === 1254042) return '多维表字段不存在，请检查字段名称';
    if (code === 1254290 || code === 1254291 || code === 1254292) return '多维表请求过于频繁，请稍后重试';
    return message || `多维表接口返回错误（${code}）`;
  }

  private errorMessage(error: unknown): string {
    if (error instanceof Error) return error.message.slice(0, 300);
    return String(error).slice(0, 300);
  }
}
