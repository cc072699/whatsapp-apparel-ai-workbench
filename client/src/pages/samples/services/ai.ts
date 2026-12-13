import { capabilityClient, logger } from '@lark-apaas/client-toolkit';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type { IRecognitionResult, ISearchIntent } from '@/pages/samples/types';
import { getGeneratedImageUrl } from '@/pages/samples/lib/image-result';
import { buildRedesignPrompt, type RedesignKind, type ReferenceRole } from '@/pages/samples/lib/redesign-prompt';
import { readImageRatio, OUTPUT_RATIOS } from '@/pages/samples/lib/image-ratio';

// 插件实例 ID（由妙搭插件实例创建，shared/capabilities 下有对应配置）
const RECOGNIZER_INSTANCE_ID = 'clothing_tag_recognition_agent_1';
const SEARCH_PARSE_INSTANCE_ID = 'sample_clothing_search_parse_1';
const REVISION_INSTANCE_ID = 'sample_clothing_ai_revision_1';
const MATTING_INSTANCE_ID = 'sample_clothing_image_matting_1';

async function execute<T>(pluginInstanceId: string, actionKey: string, input: Record<string, unknown>): Promise<T> {
  try { return await capabilityClient.load(pluginInstanceId).call<T>(actionKey, input); }
  catch (error) {
    logger.error('样衣 AI 调用失败', { pluginInstanceId, actionKey, outputMode: 'unary', inputKeys: Object.keys(input),
      error: error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, '[图片地址]') : '调用失败' });
    throw error;
  }
}

async function imageInput(image: string | File): Promise<string | File> {
  if (typeof image !== 'string') return image;
  if (image.startsWith('/')) {
    return `${window.location.origin}${image}`;
  }
  if (image.includes('/runtime/api/v1/storage/object/')) {
    return (await axiosForBackend.post<{ url: string }>('/api/samples/image-url', { url: image })).data.url;
  }
  if (!/^https?:\/\//.test(image)) throw new Error('图片地址不可用，请重新打开样衣');
  return image;
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Log structure only; signed image addresses must not be written to logs or errors. */
function extractImageUrl(res: unknown, context: string): string {
  const object = res && typeof res === 'object' ? res as Record<string, unknown> : null;
  logger.info(`${context}返回结构:`, JSON.stringify({
    imageCount: Array.isArray(object?.images) ? object.images.length : Array.isArray(res) ? res.length : 0,
  }));
  return getGeneratedImageUrl(res, window.location.origin, context);
}
function toTextArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim());
}

/**
 * AI 样衣识别：图片 → 结构化标签（品类/颜色/领型/袖型/面料/工艺细节/款式描述/待确认项）。
 * File 对象直接传给插件，由 SDK 自动上传。
 */
export async function recognizeClothingTags(file: File): Promise<IRecognitionResult> {
  const res = await execute<IRecognitionResult>(RECOGNIZER_INSTANCE_ID, 'imageToJson', {
    clothing_image: [file],
  });
  return {
    category: toText(res?.category),
    color: toText(res?.color),
    collar: toText(res?.collar),
    sleeve: toText(res?.sleeve),
    fabric: toText(res?.fabric),
    craft: toText(res?.craft),
    description: toText(res?.description),
    pendingConfirm: toText(res?.pendingConfirm),
  };
}

/**
 * 智能搜索解析：自然语言 → 各维度筛选候选（含同义词归一）。
 */
export async function parseSearchIntent(query: string): Promise<ISearchIntent> {
  const res = await execute<ISearchIntent>(SEARCH_PARSE_INSTANCE_ID, 'textToJson', {
    search_text: query,
  });
  return {
    category: toTextArray(res?.category),
    color: toTextArray(res?.color),
    collar: toTextArray(res?.collar),
    sleeve: toTextArray(res?.sleeve),
    fabric: toTextArray(res?.fabric),
    craft: toTextArray(res?.craft),
    keywords: toTextArray(res?.keywords),
  };
}

export interface IRedesignInput {
  /** 原始样衣图片地址（多维表格附件临时地址） */
  originalUrl: string;
  /** 用户修改要求 */
  requirement: string;
  /** 可选参考图 / Logo 文件 */
  referenceFile?: File | null;
  kind?: RedesignKind;
  referenceRole?: ReferenceRole;
}

/**
 * AI 智能改款：基于原始样衣图 + 修改要求（可选参考图）生成新效果图。
 * 在服务层统一补充改款规则；插件实例原样接收完整提示词，避免多层规则互相冲突。
 */
export async function redesignClothingImage({ originalUrl, requirement, referenceFile, kind, referenceRole }: IRedesignInput): Promise<string> {
  const prompt = buildRedesignPrompt({ requirement, kind, hasReference: !!referenceFile, referenceRole });
  const ratio = await readImageRatio(originalUrl);
  const payload: Record<string, unknown> = {
    images: [await imageInput(originalUrl), ...(referenceFile ? [referenceFile] : [])],
    modification_requirements: prompt,
    output_ratio: ratio,
  };
  const res = await execute<unknown>(REVISION_INSTANCE_ID, 'imageToImage', payload);
  return extractImageUrl(res, '图片编辑');
}

/**
 * AI 图片抠图：去背景 / 消除指定区域 / 去水印。
 * 输入为图片 URL 或 File 对象，返回处理后图片 URL。
 * @param image 图片 URL 或 File 对象
 * @param type 抠图类型：background=去背景，custom=自定义消除
 * @param customReq 自定义消除要求（type=custom 时必填）
 */
export async function mattingImage(
  image: string | File,
  type: 'background' | 'custom' = 'background',
  customReq = '',
): Promise<string> {
  const payload: Record<string, unknown> = {
    image_url: [await imageInput(image)],
    matting_type: [type],
  };
  if (type === 'custom' && customReq.trim()) {
    payload.custom_requirement = customReq.trim();
  }
  const res = await execute<unknown>(MATTING_INSTANCE_ID, 'imageMatting', payload);
  return extractImageUrl(res, '图片抠图');
}

/**
 * AI 图片扩图：向外扩展画布并智能补全内容。
 * 通过 ai-image-to-image 实现，prompt 内置扩图指令。
 * @param originalUrl 原始图片 URL
 * @param direction 扩展方向：all / top / bottom / left / right
 * @param ratio 目标比例，如 16:9 / 9:16 / 1:1 / 4:3 / 3:4
 * @param description 扩展内容描述（可选）
 */
export async function outpaintImage({
  originalUrl,
  direction = 'all',
  ratio = '16:9',
  description = '',
}: {
  originalUrl: string;
  direction?: 'all' | 'top' | 'bottom' | 'left' | 'right';
  ratio?: string;
  description?: string;
}): Promise<string> {
  if (!OUTPUT_RATIOS.some((value) => value === ratio)) throw new Error('请选择支持的图片比例');
  const directionText: Record<string, string> = {
    all: '向四周均匀扩展画布',
    top: '向上扩展画布',
    bottom: '向下扩展画布',
    left: '向左扩展画布',
    right: '向右扩展画布',
  };
  const prompt = [
    `${directionText[direction] || '向四周扩展画布'}，将图片比例调整为 ${ratio}。`,
    '严格保留原始图片中的所有主体内容和细节，主体位置保持不变。',
    '扩展出的空白区域需要智能补全，补全内容必须与原图的场景、光线、色调、透视、景深完美融合，看不出拼接痕迹。',
    description ? `补全内容参考：${description}` : '',
  ]
    .filter(Boolean)
    .join('');

  const payload: Record<string, unknown> = {
    images: [await imageInput(originalUrl)],
    modification_requirements: prompt,
    output_ratio: ratio,
  };
  const res = await execute<unknown>(REVISION_INSTANCE_ID, 'imageToImage', payload);
  return extractImageUrl(res, '图片扩图');
}

/**
 * AI 图片变清晰 / 超分辨率增强。
 * 通过 ai-image-to-image 实现，prompt 内置画质增强指令。
 * @param originalUrl 原始图片 URL
 * @param strength 增强强度：light / medium / strong
 */
export async function upscaleImage({
  originalUrl,
  strength = 'medium',
}: {
  originalUrl: string;
  strength?: 'light' | 'medium' | 'strong';
}): Promise<string> {
  const strengthMap: Record<string, string> = {
    light: '轻度增强，保留原始质感',
    medium: '中等增强，明显提升清晰度',
    strong: '强力增强，极致细节还原',
  };
  const prompt = [
    '对这张图片进行超分辨率增强和画质修复。',
    `增强强度：${strengthMap[strength] || strengthMap.medium}。`,
    '提升整体清晰度、锐度和细节表现力，去除模糊和噪点。',
    '保持原始构图、颜色、光影和内容完全不变，只提升画质。',
    '边缘自然，不产生过度锐化的伪影或颗粒感。',
  ].join('');

  const payload: Record<string, unknown> = {
    images: [await imageInput(originalUrl)],
    modification_requirements: prompt,
    output_ratio: await readImageRatio(originalUrl),
  };
  const res = await execute<unknown>(REVISION_INSTANCE_ID, 'imageToImage', payload);
  return extractImageUrl(res, '图片增强');
}
