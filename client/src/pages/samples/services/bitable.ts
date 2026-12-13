import { capabilityClient, logger } from '@lark-apaas/client-toolkit';
import type { IRedesignRecord, ISampleFormValues, ISampleItem } from '@/pages/samples/types';
import { joinCraftTags, urlToFile } from '@/pages/samples/lib/helpers';
import { getSaveReceipt, reconcileSave, runTrackedSave, type SaveKind } from '@/pages/samples/lib/save-receipt';
import type {
  FeishuBitableAiModificationRecordOneBatchaddrecordsOutput,
  FeishuBitableAiModificationRecordOneSearchrecordsOutput,
  SampleClothingMaterialLibraryOneBatchaddrecordsOutput,
  SampleClothingMaterialLibraryOneBatchupdaterecordsOutput,
  SampleClothingMaterialLibraryOneGetrecordOutput,
  SampleClothingMaterialLibraryOneSearchrecordsOutput,
} from '@/pages/samples/plugin-types';

// 多维表格插件实例 ID（表已由用户提前创建，应用不新建表、不造数据）
const SAMPLE_TABLE_ID = 'sample_clothing_material_library_1';
const REDESIGN_TABLE_ID = 'feishu_bitable_ai_modification_record_1';

interface RawRow {
  id?: string;
  record?: Record<string, unknown>;
}

/** Text 字段读取格式为 { text: string }，也可能为 null / 纯字符串 */
function readText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && 'text' in (value as Record<string, unknown>)) {
    const text = (value as { text?: unknown }).text;
    if (typeof text === 'string') return text;
  }
  return '';
}

/** 附件字段读取格式为 [{ tmpUrl, name, size, type }]，tmpUrl 为临时地址，每次读取重新获取 */
function readAttachment(value: unknown): { url: string; name: string } {
  if (!Array.isArray(value) || value.length === 0) return { url: '', name: '' };
  const first = value[0] as { tmpUrl?: unknown; url?: unknown; name?: unknown } | null;
  if (!first || typeof first !== 'object') return { url: '', name: '' };
  const url =
    typeof first.tmpUrl === 'string' ? first.tmpUrl : typeof first.url === 'string' ? first.url : '';
  const name = typeof first.name === 'string' ? first.name : '';
  return { url, name };
}

function readCreatedAt(value: unknown): number {
  return typeof value === 'number' && value > 0 ? value : 0;
}

function mapSampleRow(row: RawRow): ISampleItem {
  const record = row.record ?? {};
  const image = readAttachment(record['样衣图片']);
  return {
    id: row.id ?? '',
    code: readText(record['样衣编号']),
    imageUrl: image.url,
    imageName: image.name,
    category: readText(record['品类']),
    color: readText(record['颜色']),
    collar: readText(record['领型']),
    sleeve: readText(record['袖型']),
    fabric: readText(record['面料']),
    craft: readText(record['工艺细节']),
    description: readText(record['款式描述']),
    createdAt: readCreatedAt(record['创建时间']),
  };
}

function mapRedesignRow(row: RawRow): IRedesignRecord {
  const record = row.record ?? {};
  return {
    id: row.id ?? '',
    planCode: readText(record['方案编号']),
    sampleCode: readText(record['关联样衣编号']),
    requirement: readText(record['修改要求']),
    referenceUrl: readAttachment(record['参考图案']).url,
    resultUrl: readAttachment(record['生成效果图']).url,
    createdAt: readCreatedAt(record['创建时间']),
  };
}

/** 组装表单 → 多维表格 Text 字段（空值不写入，保留原值） */
function buildSampleFields(form: ISampleFormValues): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  const textEntries: Array<[string, string]> = [
    ['品类', form.category],
    ['颜色', form.color],
    ['领型', form.collar],
    ['袖型', form.sleeve],
    ['面料', form.fabric],
    ['款式描述', form.description],
  ];
  for (const [field, value] of textEntries) {
    fields[field] = value.trim();
  }
  const craft = joinCraftTags(form.craft);
  fields['工艺细节'] = craft;
  return fields;
}

/** 分页读取全部样衣记录（按创建时间倒序） */
export async function fetchSamples(): Promise<ISampleItem[]> {
  const executor = (capabilityClient as any).load(SAMPLE_TABLE_ID);
  const all: ISampleItem[] = [];
  let pageToken: string | undefined;
  const seen = new Set<string>();
  do {
    const input: Record<string, unknown> = {
      pageSize: 200,
      sort: [{ fieldName: '创建时间', desc: true }],
    };
    if (pageToken) input.pageToken = pageToken;
    const res = (await (executor as any).call(
      'searchRecords',
      input,
    )) as SampleClothingMaterialLibraryOneSearchrecordsOutput;
    if (!Array.isArray(res?.records)) throw new Error('样衣读取失败：未返回记录列表');
    const rows = res.records as RawRow[];
    all.push(...rows.map(mapSampleRow));
    pageToken = res?.hasMore && res?.pageToken ? res.pageToken : undefined;
    if (pageToken && seen.has(pageToken)) throw new Error('样衣分页异常，请刷新重试');
    if (pageToken) seen.add(pageToken);
  } while (pageToken);
  return all;
}

/** 按记录 ID 读取单条样衣 */
export async function fetchSampleById(recordId: string): Promise<ISampleItem> {
  const executor = (capabilityClient as any).load(SAMPLE_TABLE_ID);
  const res = (await (executor as any).call('getRecord', {
    recordID: recordId,
  })) as SampleClothingMaterialLibraryOneGetrecordOutput;
  if (!res?.record) {
    throw new Error('未找到该样衣记录，可能已被删除');
  }
  return mapSampleRow({ id: res.id ?? recordId, record: res.record });
}

export interface ICreateSamplePayload {
  code: string;
  form: ISampleFormValues;
  file: File;
}

/**
 * 确认入库：新增样衣记录（图片以 File 对象传入，SDK 自动上传为多维表格附件）。
 * 仅在用户点击「确认入库」后调用。
 */
export async function createSample({ code, form, file }: ICreateSamplePayload): Promise<string> {
  const executor = capabilityClient.load(SAMPLE_TABLE_ID);
  const record: Record<string, unknown> = buildSampleFields(form);
  record['样衣编号'] = code;
  record['创建时间'] = Date.now();
  record['样衣图片'] = [file];
  return runTrackedSave('sample', code, {
    lookup: () => findSavedRecord('sample', code),
    prepare: async () => record,
    write: async (fields) => {
      const res = await executor.call<SampleClothingMaterialLibraryOneBatchaddrecordsOutput>('batchAddRecords', {
        records: [{ record: fields }],
      });
      return res.records?.[0]?.id || '';
    },
  });
}

/** Exact text filters follow the installed official feishu-bitable contract. */
export async function findSavedRecord(kind: SaveKind, code: string): Promise<string | undefined> {
  const field = kind === 'sample' ? '样衣编号' : '方案编号';
  const executor = capabilityClient.load(kind === 'sample' ? SAMPLE_TABLE_ID : REDESIGN_TABLE_ID);
  const res = await executor.call<SampleClothingMaterialLibraryOneSearchrecordsOutput | FeishuBitableAiModificationRecordOneSearchrecordsOutput>('searchRecords', {
    pageSize: 2,
    fieldNames: [field],
    filter: { conjunction: 'and', conditions: [{ fieldName: field, operator: 'is', value: [code] }] },
  });
  // A malformed/denied read must not be treated as "no existing record".
  if (!Array.isArray(res?.records)) throw new Error('保存结果核对失败：多维表格未返回记录列表');
  return (res.records as RawRow[]).find((row) => readText(row.record?.[field]) === code)?.id;
}

export async function checkLastSave() {
  return reconcileSave(findSavedRecord);
}

export { getSaveReceipt };

/** 更新已有样衣的标签（更新原记录，不新增） */
export async function updateSample(recordId: string, form: ISampleFormValues): Promise<void> {
  const executor = (capabilityClient as any).load(SAMPLE_TABLE_ID);
  const record = buildSampleFields(form);
  const res = (await (executor as any).call('batchUpdateRecords', {
    records: [{ id: recordId, record }],
  })) as SampleClothingMaterialLibraryOneBatchupdaterecordsOutput;
  if (!res?.records?.length) {
    logger.warn('样衣更新未返回记录');
    throw new Error('标签保存结果未确认，请刷新后核对');
  }
}

/** 读取某样衣关联的全部改款记录 */
export async function fetchRedesignsBySample(sampleCode: string): Promise<IRedesignRecord[]> {
  if (!sampleCode) return [];
  const executor = (capabilityClient as any).load(REDESIGN_TABLE_ID);
  const records: IRedesignRecord[] = [];
  const seen = new Set<string>();
  let pageToken: string | undefined;
  do {
  const res = (await (executor as any).call('searchRecords', {
    ...(pageToken ? { pageToken } : {}),
    pageSize: 50,
    sort: [{ fieldName: '创建时间', desc: true }],
    filter: {
      conjunction: 'and',
      conditions: [{ fieldName: '关联样衣编号', operator: 'is', value: [sampleCode] }],
    },
  })) as FeishuBitableAiModificationRecordOneSearchrecordsOutput;
  if (!Array.isArray(res?.records)) throw new Error('改款记录读取失败：未返回记录列表');
  records.push(...(res.records as RawRow[]).map(mapRedesignRow));
  pageToken = res?.hasMore ? res.pageToken : undefined;
  if (pageToken && seen.has(pageToken)) throw new Error('改款记录分页异常，请重试');
  if (pageToken) seen.add(pageToken);
  } while (pageToken);
  return records;
}

export interface ISaveRedesignPayload {
  planCode: string;
  sampleCode: string;
  requirement: string;
  referenceFile: File | null;
  resultUrl: string;
}

/**
 * 保存改款方案到「AI 改款记录」表。
 * 效果图是应用运行时存储地址，多维表格插件服务端无整权无法直接下载（报 invalid file size: -1），
 * 因此先在浏览器侧（同源携带登录态）下载为 File，再连同参考图一起由 SDK 上传为附件。
 */
export async function saveRedesign({ planCode, sampleCode, requirement, referenceFile, resultUrl }: ISaveRedesignPayload): Promise<string> {
  const executor = capabilityClient.load(REDESIGN_TABLE_ID);
  return runTrackedSave('redesign', planCode, {
    lookup: () => findSavedRecord('redesign', planCode),
    prepare: async () => {
      const resultFile = await urlToFile(resultUrl, planCode);
      const record: Record<string, unknown> = {
        '方案编号': planCode,
        '关联样衣编号': sampleCode,
        '修改要求': requirement,
        '创建时间': Date.now(),
        '生成效果图': [resultFile],
      };
      if (referenceFile) record['参考图案'] = [referenceFile];
      return record;
    },
    write: async (record) => {
      const res = await executor.call<FeishuBitableAiModificationRecordOneBatchaddrecordsOutput>('batchAddRecords', {
        records: [{ record }],
      });
      return res.records?.[0]?.id || '';
    },
  });
}
