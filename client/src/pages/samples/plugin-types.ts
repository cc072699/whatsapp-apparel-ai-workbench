// ---- plugin:sample_clothing_ai_revision_1 ----
// ============================================================
// 插件 sample_clothing_ai_revision_1 (样衣 AI 智能改款) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type SampleClothingAiRevisionOneInput = {
  /** 原始样衣图片（必填） */
  original_clothing_image: string[];
  /** 参考图案/Logo（可选） */
  reference_pattern?: string[];
  /** 具体改款要求，例如：将颜色改为红色、将胸前图案替换为参考Logo等 */
  modification_requirements: string;
  /** 按底图选择最接近的插件支持画幅比例 */
  output_ratio?: '1:1' | '4:3' | '3:4' | '16:9' | '9:16' | '3:2' | '2:3';
};

/**
 * const input: SampleClothingAiRevisionOneInput = { original_clothing_image, reference_pattern, modification_requirements };
 * capabilityClient.load('sample_clothing_ai_revision_1').call<SampleClothingAiRevisionOneOutput>('imageToImage', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { images } = result;
 * 返回值形如：
 *   {"images":["示例文本"]}
 */
export type SampleClothingAiRevisionOneOutput = {
  images: string[];
};
// ---- end:sample_clothing_ai_revision_1 ----

// ---- plugin:sample_clothing_search_parse_1 ----
// ============================================================
// 插件 sample_clothing_search_parse_1 (样衣智能搜索解析) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type SampleClothingSearchParseOneInput = {
  /** 用户输入的自然语言样衣搜索文本 */
  search_text: string;
};

/**
 * const input: SampleClothingSearchParseOneInput = { search_text };
 * capabilityClient.load('sample_clothing_search_parse_1').call<SampleClothingSearchParseOneOutput>('textToJson', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { color, collar, sleeve, ... } = result;
 * 返回值形如：
 *   {"color":[],"collar":[],"sleeve":[],"fabric":[],"craft":[],"keywords":[],"category":[]}
 */
export type SampleClothingSearchParseOneOutput = {
  /** 颜色筛选候选，相近色归一：深藏青→藏蓝色、深蓝色；藏青→藏蓝色；天蓝→天蓝色、浅蓝色，items schema: string(颜色名称) */
  color: unknown[];
  /** 领型筛选候选，items schema: string(领型名称) */
  collar: unknown[];
  /** 袖型筛选候选，items schema: string(袖型名称) */
  sleeve: unknown[];
  /** 面料筛选候选，items schema: string(面料名称) */
  fabric: unknown[];
  /** 工艺筛选候选，同义词归一：胸前图案/胸前印花→印花；绣花→刺绣，items schema: string(工艺名称) */
  craft: unknown[];
  /** 其他关键词，如简约、商务、宽松等风格词，items schema: string(关键词内容) */
  keywords: unknown[];
  /** 品类筛选候选，同义词归一：T-shirt/T恤衫→T恤、帽衫→连帽卫衣，items schema: string(品类名称) */
  category: unknown[];
};
// ---- end:sample_clothing_search_parse_1 ----

// ---- plugin:clothing_tag_recognition_agent_1 ----
// ============================================================
// 插件 clothing_tag_recognition_agent_1 (样衣标签识别 Agent) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type ClothingTagRecognitionAgentOneInput = {
  /** 服装样衣照片 */
  clothing_image: string[];
};

/**
 * const input: ClothingTagRecognitionAgentOneInput = { clothing_image };
 * capabilityClient.load('clothing_tag_recognition_agent_1').call<ClothingTagRecognitionAgentOneOutput>('imageToJson', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { category, craft, description, ... } = result;
 * 返回值形如：
 *   {"category":"示例文本","craft":"示例文本","description":"示例文本","pendingConfirm":"示例文本","color":"示例文本","collar":"示例文本","sleeve":"示例文本","fabric":"示例文本"}
 */
export type ClothingTagRecognitionAgentOneOutput = {
  /** 品类，优先从词库选择：T恤、Polo衫、衬衫、卫衣、连帽卫衣、针织衫、毛衣、背心、夹克、风衣、棉服、羽绒服、马甲、连衣裙、半身裙、长裤、短裤、牛仔裤、运动服、其他 */
  category: string;
  /** 工艺细节，优先从词库选择：印花、丝网印花、数码印花、热转印、刺绣、贴布绣、拼接、撞色、压褶、褶皱、扎染、渐变染色、水洗、做旧、磨破、绗缝、烫钻、贴布、口袋装饰、拉链装饰、罗纹拼接、其他；可识别多项，多项之间用逗号分隔 */
  craft: string;
  /** 款式描述，一段简洁中文，体现款式、颜色、版型和主要可见设计特征，不得编造品牌或材料参数 */
  description: string;
  /** 待人工确认项，无法确定的字段名，逗号分隔，没有则为空字符串 */
  pendingConfirm: string;
  /** 颜色，优先从词库选择：黑色、白色、米白色、灰色、浅灰色、深灰色、藏蓝色、深蓝色、浅蓝色、天蓝色、绿色、军绿色、墨绿色、卡其色、米色、棕色、咖啡色、红色、酒红色、粉色、黄色、橙色、紫色、多色、其他 */
  color: string;
  /** 领型，优先从词库选择：圆领、V领、翻领、立领、半高领、高领、连帽、方领、衬衫领、亨利领、一字领、无领、其他 */
  collar: string;
  /** 袖型，优先从词库选择：短袖、五分袖、七分袖、长袖、无袖、插肩袖、落肩袖、泡泡袖、灯笼袖、其他 */
  sleeve: string;
  /** 面料，优先从词库选择：纯棉、棉混纺、涤纶、锦纶、亚麻、羊毛、针织面料、梭织面料、牛仔布、卫衣布、抓绒、雪纺、真丝、其他、待确认；仅凭照片无法确定面料成分时必须返回"待确认"，不得编造 */
  fabric: string;
};
// ---- end:clothing_tag_recognition_agent_1 ----

// ---- plugin:feishu_bitable_ai_modification_record_1 ----
// ============================================================
// 插件 feishu_bitable_ai_modification_record_1 (AI 改款记录数据表操作) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type FeishuBitableAiModificationRecordOneAggregatequeryInput = {
  sort?: {
    fieldName: string;
    desc?: boolean;
  }[];
  filter?: {
    conjunction?: string;
    conditions?: {
      fieldName: string;
      operator: string;
      value?: string[];
    }[];
  };
  expandArrayDimension?: boolean;
  dimensions?: string[];
  measures?: {
    fieldName: string;
    aggregation: string;
    alias?: string;
  }[];
  pageToken?: string;
  pageSize?: number;
};

/**
 * const input: FeishuBitableAiModificationRecordOneAggregatequeryInput = { sort, filter, expandArrayDimension, ... };
 * capabilityClient.load('feishu_bitable_ai_modification_record_1').call<FeishuBitableAiModificationRecordOneAggregatequeryOutput>('aggregateQuery', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { pageToken, result, hasMore } = result;
 * 返回值形如：
 *   {"pageToken":"示例文本","result":[{}],"hasMore":false}
 */
export type FeishuBitableAiModificationRecordOneAggregatequeryOutput = {
  pageToken?: string;
  result: {

  }[];
  hasMore: boolean;
};

export type FeishuBitableAiModificationRecordOneBatchaddrecordsInput = {
  records: {
    record: {
      '关联样衣编号'?: string;
      '修改要求'?: string;
      '参考图案'?: string[];
      '生成效果图'?: string[];
      '创建时间'?: number;
      '方案编号'?: string;
    };
  }[];
};

/**
 * const input: FeishuBitableAiModificationRecordOneBatchaddrecordsInput = { records };
 * capabilityClient.load('feishu_bitable_ai_modification_record_1').call<FeishuBitableAiModificationRecordOneBatchaddrecordsOutput>('batchAddRecords', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { records } = result;
 * 返回值形如：
 *   {"records":[{"id":"示例文本"}]}
 */
export type FeishuBitableAiModificationRecordOneBatchaddrecordsOutput = {
  records: {
    id: string;
  }[];
};

export type FeishuBitableAiModificationRecordOneBatchupdaterecordsInput = {
  records: {
    id: string;
    record: {
      '修改要求'?: string;
      '参考图案'?: string[];
      '生成效果图'?: string[];
      '创建时间'?: number;
      '方案编号'?: string;
      '关联样衣编号'?: string;
    };
  }[];
};

/**
 * const input: FeishuBitableAiModificationRecordOneBatchupdaterecordsInput = { records };
 * capabilityClient.load('feishu_bitable_ai_modification_record_1').call<FeishuBitableAiModificationRecordOneBatchupdaterecordsOutput>('batchUpdateRecords', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { records } = result;
 * 返回值形如：
 *   {"records":[{"id":"示例文本"}]}
 */
export type FeishuBitableAiModificationRecordOneBatchupdaterecordsOutput = {
  records: {
    id: string;
  }[];
};

export type FeishuBitableAiModificationRecordOneDeleterecordsInput = {
  recordIDs: string[];
};

/**
 * const input: FeishuBitableAiModificationRecordOneDeleterecordsInput = { recordIDs };
 * capabilityClient.load('feishu_bitable_ai_modification_record_1').call<FeishuBitableAiModificationRecordOneDeleterecordsOutput>('deleteRecords', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { success } = result;
 * 返回值形如：
 *   {"success":false}
 */
export type FeishuBitableAiModificationRecordOneDeleterecordsOutput = {
  success: boolean;
};

export type FeishuBitableAiModificationRecordOneGetrecordInput = {
  recordID: string;
};

/**
 * const input: FeishuBitableAiModificationRecordOneGetrecordInput = { recordID };
 * capabilityClient.load('feishu_bitable_ai_modification_record_1').call<FeishuBitableAiModificationRecordOneGetrecordOutput>('getRecord', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { id, record } = result;
 * 返回值形如：
 *   {"id":"示例文本","record":{"方案编号":{"text":"示例文本"},"关联样衣编号":null,"修改要求":null,"参考图案":[{"name":"示例文本","size":0,"tmpUrl":"示例文本","type":"示例文本"}],"生成效果图":[null],"创建时间":0}}
 */
export type FeishuBitableAiModificationRecordOneGetrecordOutput = {
  id: string;
  record?: {
    '方案编号'?: {
      text: string;
    };
    '关联样衣编号'?: unknown;
    '修改要求'?: unknown;
    '参考图案'?: {
      name: string;
      size: number;
      tmpUrl: string;
      type: string;
    }[];
    '生成效果图'?: unknown[];
    '创建时间'?: number;
  };
};

export type FeishuBitableAiModificationRecordOneSearchrecordsInput = {
  pageToken?: string;
  pageSize?: number;
  fieldNames?: string[];
  sort?: {
    fieldName: string;
    desc?: boolean;
  }[];
  filter?: {
    conjunction?: string;
    conditions?: {
      value?: string[];
      fieldName: string;
      operator: string;
    }[];
  };
};

/**
 * const input: FeishuBitableAiModificationRecordOneSearchrecordsInput = { pageToken, pageSize, fieldNames, ... };
 * capabilityClient.load('feishu_bitable_ai_modification_record_1').call<FeishuBitableAiModificationRecordOneSearchrecordsOutput>('searchRecords', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { hasMore, pageToken, total, ... } = result;
 * 返回值形如：
 *   {"hasMore":false,"pageToken":"示例文本","total":0,"records":[{"id":"示例文本","record":{"方案编号":{},"关联样衣编号":null,"修改要求":null,"参考图案":[],"生成效果图":[],"创建时间":0}}]}
 */
export type FeishuBitableAiModificationRecordOneSearchrecordsOutput = {
  hasMore: boolean;
  pageToken?: string;
  total?: number;
  records: {
    id: string;
    record: {
      '方案编号'?: {
        text: string;
      };
      '关联样衣编号'?: unknown;
      '修改要求'?: unknown;
      '参考图案'?: {
        type: string;
        name: string;
        size: number;
        tmpUrl: string;
      }[];
      '生成效果图'?: unknown[];
      '创建时间'?: number;
    };
  }[];
};
// ---- end:feishu_bitable_ai_modification_record_1 ----

// ---- plugin:sample_clothing_material_library_1 ----
// ============================================================
// 插件 sample_clothing_material_library_1 (样衣素材库数据表) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type SampleClothingMaterialLibraryOneAggregatequeryInput = {
  expandArrayDimension?: boolean;
  dimensions?: string[];
  measures?: {
    fieldName: string;
    aggregation: string;
    alias?: string;
  }[];
  pageToken?: string;
  pageSize?: number;
  sort?: {
    fieldName: string;
    desc?: boolean;
  }[];
  filter?: {
    conditions?: {
      fieldName: string;
      operator: string;
      value?: string[];
    }[];
    conjunction?: string;
  };
};

/**
 * const input: SampleClothingMaterialLibraryOneAggregatequeryInput = { expandArrayDimension, dimensions, measures, ... };
 * capabilityClient.load('sample_clothing_material_library_1').call<SampleClothingMaterialLibraryOneAggregatequeryOutput>('aggregateQuery', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { result, hasMore, pageToken } = result;
 * 返回值形如：
 *   {"result":[{}],"hasMore":false,"pageToken":"示例文本"}
 */
export type SampleClothingMaterialLibraryOneAggregatequeryOutput = {
  result: {

  }[];
  hasMore: boolean;
  pageToken?: string;
};

export type SampleClothingMaterialLibraryOneBatchaddrecordsInput = {
  records: {
    record: {
      '品类'?: string;
      '款式描述'?: string;
      '创建时间'?: number;
      '样衣编号'?: string;
      '样衣图片'?: string[];
      '颜色'?: string;
      '领型'?: string;
      '袖型'?: string;
      '面料'?: string;
      '工艺细节'?: string;
    };
  }[];
};

/**
 * const input: SampleClothingMaterialLibraryOneBatchaddrecordsInput = { records };
 * capabilityClient.load('sample_clothing_material_library_1').call<SampleClothingMaterialLibraryOneBatchaddrecordsOutput>('batchAddRecords', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { records } = result;
 * 返回值形如：
 *   {"records":[{"id":"示例文本"}]}
 */
export type SampleClothingMaterialLibraryOneBatchaddrecordsOutput = {
  records: {
    id: string;
  }[];
};

export type SampleClothingMaterialLibraryOneBatchupdaterecordsInput = {
  records: {
    id: string;
    record: {
      '品类'?: string;
      '颜色'?: string;
      '袖型'?: string;
      '工艺细节'?: string;
      '款式描述'?: string;
      '样衣编号'?: string;
      '样衣图片'?: string[];
      '领型'?: string;
      '面料'?: string;
      '创建时间'?: number;
    };
  }[];
};

/**
 * const input: SampleClothingMaterialLibraryOneBatchupdaterecordsInput = { records };
 * capabilityClient.load('sample_clothing_material_library_1').call<SampleClothingMaterialLibraryOneBatchupdaterecordsOutput>('batchUpdateRecords', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { records } = result;
 * 返回值形如：
 *   {"records":[{"id":"示例文本"}]}
 */
export type SampleClothingMaterialLibraryOneBatchupdaterecordsOutput = {
  records: {
    id: string;
  }[];
};

export type SampleClothingMaterialLibraryOneDeleterecordsInput = {
  recordIDs: string[];
};

/**
 * const input: SampleClothingMaterialLibraryOneDeleterecordsInput = { recordIDs };
 * capabilityClient.load('sample_clothing_material_library_1').call<SampleClothingMaterialLibraryOneDeleterecordsOutput>('deleteRecords', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { success } = result;
 * 返回值形如：
 *   {"success":false}
 */
export type SampleClothingMaterialLibraryOneDeleterecordsOutput = {
  success: boolean;
};

export type SampleClothingMaterialLibraryOneGetrecordInput = {
  recordID: string;
};

/**
 * const input: SampleClothingMaterialLibraryOneGetrecordInput = { recordID };
 * capabilityClient.load('sample_clothing_material_library_1').call<SampleClothingMaterialLibraryOneGetrecordOutput>('getRecord', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { id, record } = result;
 * 返回值形如：
 *   {"id":"示例文本","record":{"样衣图片":[{"tmpUrl":"示例文本","type":"示例文本","name":"示例文本","size":0}],"面料":null,"颜色":null,"领型":null,"袖型":null,"工艺细节":null,"款式描述":null,"创建时间":0,"样衣编号":{"text":"示例文本"},"品类":null}}
 */
export type SampleClothingMaterialLibraryOneGetrecordOutput = {
  id: string;
  record?: {
    '样衣图片'?: {
      tmpUrl: string;
      type: string;
      name: string;
      size: number;
    }[];
    '面料'?: unknown;
    '颜色'?: unknown;
    '领型'?: unknown;
    '袖型'?: unknown;
    '工艺细节'?: unknown;
    '款式描述'?: unknown;
    '创建时间'?: number;
    '样衣编号'?: {
      text: string;
    };
    '品类'?: unknown;
  };
};

export type SampleClothingMaterialLibraryOneSearchrecordsInput = {
  pageToken?: string;
  pageSize?: number;
  fieldNames?: string[];
  sort?: {
    fieldName: string;
    desc?: boolean;
  }[];
  filter?: {
    conjunction?: string;
    conditions?: {
      value?: string[];
      fieldName: string;
      operator: string;
    }[];
  };
};

/**
 * const input: SampleClothingMaterialLibraryOneSearchrecordsInput = { pageToken, pageSize, fieldNames, ... };
 * capabilityClient.load('sample_clothing_material_library_1').call<SampleClothingMaterialLibraryOneSearchrecordsOutput>('searchRecords', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { hasMore, pageToken, total, ... } = result;
 * 返回值形如：
 *   {"hasMore":false,"pageToken":"示例文本","total":0,"records":[{"id":"示例文本","record":{"工艺细节":null,"款式描述":null,"领型":null,"袖型":null,"品类":null,"颜色":null,"面料":null,"创建时间":0,"样衣编号":{},"样衣图片":[]}}]}
 */
export type SampleClothingMaterialLibraryOneSearchrecordsOutput = {
  hasMore: boolean;
  pageToken?: string;
  total?: number;
  records: {
    id: string;
    record: {
      '工艺细节'?: unknown;
      '款式描述'?: unknown;
      '领型'?: unknown;
      '袖型'?: unknown;
      '品类'?: unknown;
      '颜色'?: unknown;
      '面料'?: unknown;
      '创建时间'?: number;
      '样衣编号'?: {
        text: string;
      };
      '样衣图片'?: {
        type: string;
        name: string;
        size: number;
        tmpUrl: string;
      }[];
    };
  }[];
};
// ---- end:sample_clothing_material_library_1 ----

// ---- plugin:sample_clothing_image_matting_1 ----
// ============================================================
// 插件 sample_clothing_image_matting_1 (样衣图片抠图) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type SampleClothingImageMattingOneInput = {
  /** 抠图类型：background(去背景)、custom(自定义消除指定区域) */
  matting_type?: string[];
  /** 自定义抠图要求，描述需要消除的具体区域内容 */
  custom_requirement?: string;
  /** 需要处理的样衣图片URL */
  image_url: string[];
};

/**
 * const input: SampleClothingImageMattingOneInput = { matting_type, custom_requirement, image_url };
 * capabilityClient.load('sample_clothing_image_matting_1').call<SampleClothingImageMattingOneOutput>('imageMatting', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { images } = result;
 * 返回值形如：
 *   {"images":["示例文本"]}
 */
export type SampleClothingImageMattingOneOutput = {
  images: string[];
};
// ---- end:sample_clothing_image_matting_1 ----
