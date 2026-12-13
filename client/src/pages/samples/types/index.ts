// EXPORTS: ISampleItem, ISampleFormValues, EMPTY_SAMPLE_FORM, IRecognitionResult, ISearchIntent, EMPTY_SEARCH_INTENT, IRedesignRecord, IScoredSample

/** 样衣素材库记录（来自多维表格「样衣素材库」） */
export interface ISampleItem {
  /** 多维表格记录 ID */
  id: string;
  /** 样衣编号 */
  code: string;
  /** 样衣图片临时访问地址（每次读取重新获取，不持久化） */
  imageUrl: string;
  /** 图片文件名 */
  imageName: string;
  /** 品类 */
  category: string;
  /** 颜色 */
  color: string;
  /** 领型 */
  collar: string;
  /** 袖型 */
  sleeve: string;
  /** 面料 */
  fabric: string;
  /** 工艺细节（逗号分隔文本） */
  craft: string;
  /** 款式描述 */
  description: string;
  /** 创建时间（毫秒时间戳） */
  createdAt: number;
}

/** 样衣表单值（上传审核 / 编辑共用） */
export interface ISampleFormValues {
  category: string;
  color: string;
  collar: string;
  sleeve: string;
  fabric: string;
  /** 工艺细节标签数组，入库时按逗号拼接为文本 */
  craft: string[];
  description: string;
}

export const EMPTY_SAMPLE_FORM: ISampleFormValues = {
  category: '',
  color: '',
  collar: '',
  sleeve: '',
  fabric: '',
  craft: [],
  description: '',
};

/** AI 样衣识别 Agent 的结构化输出 */
export interface IRecognitionResult {
  category: string;
  color: string;
  collar: string;
  sleeve: string;
  fabric: string;
  craft: string;
  description: string;
  /** 待人工确认项（逗号分隔字段名，可为空） */
  pendingConfirm: string;
}

/** 智能搜索解析结果（各维度筛选候选 + 关键词） */
export interface ISearchIntent {
  category: string[];
  color: string[];
  collar: string[];
  sleeve: string[];
  fabric: string[];
  craft: string[];
  keywords: string[];
}

export const EMPTY_SEARCH_INTENT: ISearchIntent = {
  category: [],
  color: [],
  collar: [],
  sleeve: [],
  fabric: [],
  craft: [],
  keywords: [],
};

/** AI 改款记录（来自多维表格「AI 改款记录」） */
export interface IRedesignRecord {
  id: string;
  /** 方案编号 */
  planCode: string;
  /** 关联样衣编号 */
  sampleCode: string;
  /** 修改要求 */
  requirement: string;
  /** 参考图案临时地址 */
  referenceUrl: string;
  /** 生成效果图临时地址 */
  resultUrl: string;
  createdAt: number;
}

/** 搜索打分结果 */
export interface IScoredSample {
  sample: ISampleItem;
  score: number;
  matchCount: number;
}
