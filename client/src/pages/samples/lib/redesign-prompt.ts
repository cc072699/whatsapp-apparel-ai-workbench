export type RedesignKind = 'custom' | 'color' | 'pattern' | 'structure' | 'fabric';
export type ReferenceRole = 'pattern' | 'color' | 'fabric';

export const REDESIGN_KINDS: { value: RedesignKind; label: string; hint: string }[] = [
  { value: 'custom', label: '自由描述', hint: '写清楚“哪里、改成什么”即可，例如：衣服改成深藏青色。' },
  { value: 'color', label: '只改颜色', hint: '填写目标颜色；应用会补充面料、图案和版型保留要求。' },
  { value: 'pattern', label: '图案 / Logo', hint: '说明位置、大小和替换方式；使用客户 Logo 时请上传原图。' },
  { value: 'structure', label: '领口 / 袖子', hint: '明确需要改变的结构，例如：长袖改为短袖，其余保持。' },
  { value: 'fabric', label: '面料质感', hint: '说明想要的可见纹理；效果图不能证明实际面料成分。' },
];

export interface PromptExample {
  id: string;
  title: string;
  kind: RedesignKind;
  text: string;
  needsReference?: boolean;
  referenceRole?: ReferenceRole;
}

export const PROMPT_EXAMPLES: PromptExample[] = [
  { id: 'navy', title: '整件换色', kind: 'color', text: '将衣服面料改为均匀纯色深藏青，保留原有面料纹理、胸前图案和所有结构。' },
  { id: 'gray', title: '纯色浅灰，不变麻灰', kind: 'color', text: '将衣服面料改为均匀纯色浅灰，不要麻灰或混色纱，保留原有织纹与褶皱。' },
  { id: 'logo', title: '替换客户 Logo', kind: 'pattern', needsReference: true, referenceRole: 'pattern', text: '将胸前现有图案替换为我上传的 Logo，位置和占用面积与原图案相近，保持 Logo 的比例与配色。' },
  { id: 'contrast', title: '领口局部撞色', kind: 'color', text: '仅将领口面料改为藏蓝色，衣身、袖子和图案颜色保持原样。' },
  { id: 'clean', title: '去掉胸前图案', kind: 'pattern', text: '去掉胸前印花，用周围相同颜色和织纹的面料自然补全，保留原有褶皱和光影。' },
  { id: 'sleeve', title: '长袖改短袖', kind: 'structure', text: '仅将长袖改为上臂中部长度的短袖，保留肩线、衣身版型、领口、面料颜色和胸前图案。' },
  { id: 'fabric', title: '更换面料质感', kind: 'fabric', text: '仅将衣服表面改为细密平整的针织质感，保留原有颜色、图案、服装轮廓及领口袖口结构。' },
  { id: 'reference-color', title: '按色卡换色', kind: 'color', needsReference: true, referenceRole: 'color', text: '将衣服面料改为我上传的色卡主色，仅参考颜色，保留原面料纹理、所有图案和版型。' },
];

const KIND_RULES: Record<RedesignKind, string> = {
  custom: '只改变要求中明确指定的属性；未指定的版型、领袖、面料、颜色和图案均保留。明确要求改动的属性不受保留规则限制。',
  color: '仅修改指定区域的面料颜色，保留织纹、厚薄、褶皱、图案和结构；未要求时不新增麻灰、混色纱或材质纹理。',
  pattern: '仅编辑指定图案区域，保留衣服颜色、织纹、结构和褶皱；去除图案时以周边面料自然补全，新增图案贴合透视和光影。',
  structure: '仅修改要求中指定的服装结构，保留其余轮廓、接缝、面料、颜色和图案，不额外改变身形或服装风格。',
  fabric: '仅修改指定区域的可见面料质感，保留服装轮廓、领袖结构、颜色和图案，不额外添加装饰或重设计。',
};
const REFERENCE_RULES: Record<ReferenceRole, string> = {
  pattern: '图2仅提供图案/Logo，保留其比例与配色，不借用图2的服装、背景、材质或构图，不改写文字。',
  color: '图2仅提供目标颜色，不复制其中的图案、服装结构、材质或背景。',
  fabric: '图2仅提供可见面料纹理，不复制其中的服装结构、颜色、图案或背景。',
};

/** This complete prompt is passed through the capability unchanged, without a second rule wrapper. */
export function buildRedesignPrompt({ requirement, kind = 'custom', hasReference = false, referenceRole = 'pattern' }: {
  requirement: string;
  kind?: RedesignKind;
  hasReference?: boolean;
  referenceRole?: ReferenceRole;
}): string {
  if (!requirement.trim()) throw new Error('请先填写修改要求');
  return [
    '图1是唯一服装底图，直接编辑这张照片。',
    `修改要求：${requirement.trim()}`,
    KIND_RULES[kind],
    '保留拍摄角度、背景、主体位置和光影；在目标画幅内完整保留服装，不裁切、不添加装饰。仅输出一张真实商品摄影效果图。',
    hasReference ? REFERENCE_RULES[referenceRole] : '',
  ].filter(Boolean).join('\n');
}

export interface RevisionResult {
  url: string;
  baseUrl: string;
  requirement: string;
  kind: RedesignKind;
  referenceRole: ReferenceRole;
  referenceFile: File | null;
  inputReferenceFile: File | null;
  steps: string[];
}

/** Save the instructions that produced this image, even if the draft changes afterwards. */
export function revisionSaveRequirement(result: RevisionResult): string {
  if (result.steps.length === 1) return result.steps[0];
  return result.steps.map((step, index) => `第${index + 1}次修改：${step}`).join('\n');
}
