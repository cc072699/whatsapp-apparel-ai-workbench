import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from '@/pages/samples/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Download,
  Eraser,
  Expand,
  ImageIcon,
  ImageOff,
  Info,
  Loader2,
  Maximize2,
  RefreshCw,
  Sparkles,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import { logger } from '@lark-apaas/client-toolkit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Slider } from '@/components/ui/slider';
import { Card, CardContent } from '@/components/ui/card';
import { Image } from '@/components/ui/image';
import { fetchSampleById } from '@/pages/samples/services/bitable';
import { mattingImage, outpaintImage, redesignClothingImage, upscaleImage } from '@/pages/samples/services/ai';
import { downloadImage, getErrorMessage, isRuntimeUnavailableError } from '@/pages/samples/lib/helpers';
import { cn } from '@/lib/utils';
import type { ISampleItem } from '@/pages/samples/types';
import ImageLightbox from '@/pages/samples/components/ImageLightbox';
import { ErrorNotice, RuntimeUnavailableNotice } from '@/pages/samples/components/FeedbackStates';

type EditorTool = 'redesign' | 'bgremove' | 'erase' | 'outpaint' | 'upscale';

const OUTPAINT_RATIOS = [
  { value: '16:9', label: '16:9 横屏' },
  { value: '9:16', label: '9:16 竖屏' },
  { value: '4:3', label: '4:3 标准' },
  { value: '3:4', label: '3:4 竖幅' },
  { value: '1:1', label: '1:1 方形' },
];

const OUTPAINT_DIRECTIONS = [
  { value: 'all', label: '四周扩展' },
  { value: 'top', label: '向上' },
  { value: 'bottom', label: '向下' },
  { value: 'left', label: '向左' },
  { value: 'right', label: '向右' },
] as const;

const UPSCALE_PRESETS = [
  { value: 'light', label: '轻度', desc: '保留原始质感' },
  { value: 'medium', label: '中等', desc: '明显提升清晰度' },
  { value: 'strong', label: '强力', desc: '极致细节还原' },
];

const EXAMPLE_REDESIGN_PROMPTS = [
  '将这件衣服改为深藏青色，保持原有领型、版型和拍摄角度不变',
  '把面料质感改为细腻针织，颜色换成米白色，整体风格简约',
  '保留版型不变，在左胸口加一个精致的刺绣小 Logo',
  '整体换成卡其色工装风格，增加口袋装饰细节',
];

const EXAMPLE_ERASE_PROMPTS = [
  '去除背景中的衣架和挂绳',
  '消除衣服上的褶皱痕迹',
  '去掉背景中的模特，只保留衣服',
  '去除衣服上的水印和文字',
];

function ToolButton({
  value,
  icon: Icon,
  label,
  active,
  onClick,
}: {
  value: EditorTool;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-1 flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-medium transition-all',
        active
          ? 'border-primary/40 bg-primary/8 text-primary shadow-xs'
          : 'border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground',
      )}
      aria-pressed={active}
    >
      <Icon className={cn('size-4.5', active ? 'text-primary' : '')} />
      {label}
    </button>
  );
}

export default function ImageEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toolParam = (searchParams.get('tool') as EditorTool) || 'redesign';

  const [sample, setSample] = useState<ISampleItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [tool, setTool] = useState<EditorTool>(toolParam);
  const [workingImageUrl, setWorkingImageUrl] = useState('');

  // 通用结果态
  const [processing, setProcessing] = useState(false);
  const [resultUrl, setResultUrl] = useState('');
  const [error, setError] = useState('');
  const [historyStack, setHistoryStack] = useState<string[]>([]);

  // 引用生成
  const [redesignPrompt, setRedesignPrompt] = useState('');

  // 消除
  const [erasePrompt, setErasePrompt] = useState('');

  // 扩图
  const [outpaintRatio, setOutpaintRatio] = useState('16:9');
  const [outpaintDirection, setOutpaintDirection] =
    useState<(typeof OUTPAINT_DIRECTIONS)[number]['value']>('all');
  const [outpaintDesc, setOutpaintDesc] = useState('');

  // 变清晰
  const [upscaleStrength, setUpscaleStrength] = useState<'light' | 'medium' | 'strong'>('medium');

  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadError('');
    try {
      const record = await fetchSampleById(id);
      setSample(record);
      setWorkingImageUrl(record.imageUrl || '');
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('读取样衣失败:', message);
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToolChange = (next: EditorTool) => {
    setTool(next);
    setError('');
    setResultUrl('');
  };

  const currentBaseImage = resultUrl || workingImageUrl;

  const startProcessing = () => {
    setProcessing(true);
    setError('');
  };

  const finishProcessing = (url: string) => {
    // 将上一张结果压入历史栈（支持撤销）
    if (resultUrl) {
      setHistoryStack((prev) => [...prev, resultUrl]);
    }
    setResultUrl(url);
    setProcessing(false);
  };

  const failProcessing = (err: unknown) => {
    const message = getErrorMessage(err);
    logger.error(`图片编辑(${tool})失败:`, message);
    setError(message);
    setProcessing(false);
  };

  // ---------- 各工具的处理函数 ----------

  const handleRedesign = async () => {
    if (!currentBaseImage || !redesignPrompt.trim()) return;
    startProcessing();
    try {
      const url = await redesignClothingImage({
        originalUrl: currentBaseImage,
        requirement: redesignPrompt.trim(),
      });
      finishProcessing(url);
      toast.success('引用生成完成');
    } catch (err) {
      failProcessing(err);
    }
  };

  const handleBgRemove = async () => {
    if (!currentBaseImage) return;
    startProcessing();
    try {
      const url = await mattingImage(currentBaseImage, 'background');
      finishProcessing(url);
      toast.success('背景已去除');
    } catch (err) {
      failProcessing(err);
    }
  };

  const handleErase = async () => {
    if (!currentBaseImage || !erasePrompt.trim()) return;
    startProcessing();
    try {
      const url = await mattingImage(currentBaseImage, 'custom', erasePrompt.trim());
      finishProcessing(url);
      toast.success('内容消除完成');
    } catch (err) {
      failProcessing(err);
    }
  };

  const handleOutpaint = async () => {
    if (!currentBaseImage) return;
    startProcessing();
    try {
      const url = await outpaintImage({
        originalUrl: currentBaseImage,
        direction: outpaintDirection,
        ratio: outpaintRatio,
        description: outpaintDesc.trim(),
      });
      finishProcessing(url);
      toast.success('扩图完成');
    } catch (err) {
      failProcessing(err);
    }
  };

  const handleUpscale = async () => {
    if (!currentBaseImage) return;
    startProcessing();
    try {
      const url = await upscaleImage({
        originalUrl: currentBaseImage,
        strength: upscaleStrength,
      });
      finishProcessing(url);
      toast.success('图片增强完成');
    } catch (err) {
      failProcessing(err);
    }
  };

  const handleUseAsBase = () => {
    if (!resultUrl) return;
    setWorkingImageUrl(resultUrl);
    setResultUrl('');
    setHistoryStack([]);
    toast.success('已将当前结果设为新的底图，可继续编辑');
  };

  const handleReset = () => {
    setResultUrl('');
    setHistoryStack([]);
    setError('');
  };

  const handleUndo = () => {
    if (historyStack.length === 0) return;
    const prev = historyStack[historyStack.length - 1];
    setHistoryStack((h) => h.slice(0, -1));
    setResultUrl(prev);
  };

  const handleDownload = async () => {
    if (!resultUrl) return;
    const ext = /\.([a-zA-Z0-9]+)(?:\?|$)/.exec(resultUrl)?.[1] ?? 'png';
    const toolLabel: Record<EditorTool, string> = {
      redesign: '引用生成',
      bgremove: '去背景',
      erase: '消除',
      outpaint: '扩图',
      upscale: '变清晰',
    };
    await downloadImage(resultUrl, `${sample?.code ?? '样衣'}-${toolLabel[tool]}.${ext}`);
    toast.success('已开始下载');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 md:py-10">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="mt-4 h-9 w-64" />
          <div className="mt-6 grid gap-6 lg:grid-cols-5">
            <Skeleton className="aspect-[3/4] w-full rounded-xl lg:col-span-3" />
            <Skeleton className="h-64 rounded-xl lg:col-span-2" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !sample) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 md:py-10">
          <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
            <ArrowLeft className="size-4" />
            返回样衣库
          </Button>
          <div className="mt-6">
            <ErrorNotice title="样衣读取失败" message={loadError || '未找到该样衣'} onRetry={() => void load()} />
          </div>
        </div>
      </div>
    );
  }

  const runtimeUnavailable = error && isRuntimeUnavailableError(error);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 md:py-10">
        {/* 顶部返回 + 标题 */}
        <Button variant="ghost" size="sm" onClick={() => navigate(`/sample/${sample.id}`)}>
          <ArrowLeft className="size-4" />
          返回样衣详情
        </Button>
        <div className="mt-4">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight md:text-2xl">
            <Wand2 className="size-5 text-primary" />
            AI 图片编辑器
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            基于当前样衣进行多种 AI 图片编辑：改款换色、去背景、消除瑕疵、扩图补全、画质增强
          </p>
        </div>

        {/* 样衣信息条 */}
        <div className="mt-5 flex items-center gap-4 rounded-xl border bg-card p-3.5 shadow-xs">
          <div className="size-14 shrink-0 overflow-hidden rounded-lg bg-muted">
            {workingImageUrl ? (
              <Image src={workingImageUrl} alt={sample.code || '样衣'} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <ImageOff className="size-5" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{sample.code || '未编号'}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {sample.category ? <Badge variant="secondary">{sample.category}</Badge> : null}
              {sample.color ? <span className="text-sm text-foreground/80">{sample.color}</span> : null}
              {sample.fabric ? <span className="text-xs text-muted-foreground">· {sample.fabric}</span> : null}
            </div>
          </div>
          {resultUrl && (
            <Badge variant="outline" className="shrink-0">
              已编辑 · 可叠加
            </Badge>
          )}
        </div>

        {!workingImageUrl ? (
          <div className="mt-6">
            <ErrorNotice title="无法进行图片编辑" message="该样衣记录没有图片附件，请先在样衣库中补传图片。" />
          </div>
        ) : (
          <div className="mt-6 grid gap-6 lg:grid-cols-5">
            {/* 左侧：编辑画布区 */}
            <div className="lg:col-span-3">
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <div className="flex items-center justify-between border-b bg-muted/30 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <ImageIcon className="size-4 text-muted-foreground" />
                      <span className="text-sm font-medium">编辑画布</span>
                      {resultUrl && (
                        <Badge variant="outline" className="ml-2 text-[10px]">
                          已生成新图
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={handleUndo}
                        disabled={!historyStack.length || processing}
                        aria-label="撤销"
                      >
                        <RefreshCw className="size-4 -scale-x-100" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={handleReset}
                        disabled={!resultUrl || processing}
                        aria-label="重置"
                      >
                        <RefreshCw className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => {
                          setLightboxUrl(resultUrl || workingImageUrl);
                          setLightboxOpen(true);
                        }}
                        aria-label="放大查看"
                      >
                        <Maximize2 className="size-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="relative flex min-h-[360px] items-center justify-center bg-[radial-gradient(circle,#e5e7eb_1px,transparent_1px)] bg-[length:20px_20px] p-4 md:min-h-[480px] md:p-8">
                    {processing ? (
                      <div className="flex flex-col items-center gap-3 text-muted-foreground">
                        <Loader2 className="size-8 animate-spin text-primary" />
                        <span className="text-sm">AI 处理中，请稍候…</span>
                      </div>
                    ) : resultUrl ? (
                      <div className="group relative max-h-[70vh] w-full max-w-full overflow-hidden rounded-lg">
                        <Image
                          src={resultUrl}
                          alt="编辑结果"
                          className="mx-auto max-h-[70vh] w-auto max-w-full object-contain shadow-md"
                        />
                        <button
                          type="button"
                          onClick={handleUseAsBase}
                          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-foreground/80 px-3 py-1.5 text-xs font-medium text-background opacity-0 backdrop-blur transition-opacity group-hover:opacity-100"
                        >
                          设为底图继续编辑
                        </button>
                      </div>
                    ) : (
                      <div className="max-h-[70vh] w-full max-w-full overflow-hidden rounded-lg">
                        <Image
                          src={workingImageUrl}
                          alt="原始样衣"
                          className="mx-auto max-h-[70vh] w-auto max-w-full object-contain"
                        />
                      </div>
                    )}
                  </div>

                  {/* 底部操作栏 */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/20 px-4 py-3">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {resultUrl ? (
                        <>
                          <span className="inline-flex size-2 rounded-full bg-success" />
                          已生成新图，可继续叠加编辑或下载
                        </>
                      ) : (
                        <>
                          <span className="inline-flex size-2 rounded-full bg-muted-foreground/40" />
                          未编辑 · 选择右侧工具开始
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={handleDownload} disabled={!resultUrl || processing}>
                        <Download className="size-4" />
                        下载
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* 错误提示 */}
              {runtimeUnavailable && (
                <div className="mt-4">
                  <RuntimeUnavailableNotice />
                </div>
              )}
              {error && !runtimeUnavailable && (
                <div className="mt-4">
                  <ErrorNotice
                    title="编辑失败"
                    message={error}
                    onRetry={
                      tool === 'redesign'
                        ? handleRedesign
                        : tool === 'bgremove'
                          ? handleBgRemove
                          : tool === 'erase'
                            ? handleErase
                            : tool === 'outpaint'
                              ? handleOutpaint
                              : handleUpscale
                    }
                  />
                </div>
              )}
            </div>

            {/* 右侧：工具面板 */}
            <div className="lg:col-span-2">
              <div className="sticky top-24 space-y-4">
                {/* 工具选择 */}
                <div className="grid grid-cols-5 gap-1.5">
                  <ToolButton
                    value="redesign"
                    icon={Sparkles}
                    label="引用生成"
                    active={tool === 'redesign'}
                    onClick={() => handleToolChange('redesign')}
                  />
                  <ToolButton
                    value="bgremove"
                    icon={ImageIcon}
                    label="去背景"
                    active={tool === 'bgremove'}
                    onClick={() => handleToolChange('bgremove')}
                  />
                  <ToolButton
                    value="erase"
                    icon={Eraser}
                    label="消除"
                    active={tool === 'erase'}
                    onClick={() => handleToolChange('erase')}
                  />
                  <ToolButton
                    value="outpaint"
                    icon={Expand}
                    label="扩图"
                    active={tool === 'outpaint'}
                    onClick={() => handleToolChange('outpaint')}
                  />
                  <ToolButton
                    value="upscale"
                    icon={ZoomIn}
                    label="变清晰"
                    active={tool === 'upscale'}
                    onClick={() => handleToolChange('upscale')}
                  />
                </div>

                {/* 引用生成面板 */}
                {tool === 'redesign' && (
                  <Card>
                    <CardContent className="space-y-4 p-5">
                      <div>
                        <h3 className="text-sm font-semibold">引用生成（图生图编辑）</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          基于当前样衣图片，用自然语言描述修改要求，AI 直接编辑图片本身
                        </p>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-sm font-medium">
                          修改要求<span className="ml-0.5 text-destructive">*</span>
                        </Label>
                        <Textarea
                          value={redesignPrompt}
                          onChange={(e) => setRedesignPrompt(e.target.value)}
                          rows={5}
                          placeholder="例如：将这件衣服改为红色，保持版型、领型和拍摄角度不变，面料换成纯棉质感"
                          className="bg-background"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">快速试试：</p>
                        <div className="flex flex-wrap gap-1.5">
                          {EXAMPLE_REDESIGN_PROMPTS.map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => setRedesignPrompt(p)}
                              className="max-w-full truncate rounded-full border border-border bg-background px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                            >
                              {p.slice(0, 18)}…
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex gap-2 rounded-lg border border-info/30 bg-info/5 p-3 text-xs leading-relaxed text-foreground/80">
                        <Info className="mt-0.5 size-3.5 shrink-0 text-info" />
                        <span>编辑输出基于原图变化而非全新生成，尽量明确描述「保留什么 + 修改什么」效果更佳。</span>
                      </div>

                      <Button
                        size="lg"
                        className="w-full"
                        onClick={handleRedesign}
                        disabled={processing || !redesignPrompt.trim()}
                      >
                        {processing ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            生成中...
                          </>
                        ) : (
                          <>
                            <Sparkles className="size-4" />
                            生成
                          </>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* 去背景面板 */}
                {tool === 'bgremove' && (
                  <Card>
                    <CardContent className="space-y-4 p-5">
                      <div>
                        <h3 className="text-sm font-semibold">去背景</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          去除原背景并保留服装主体，结果可能为纯色背景，请核对后使用
                        </p>
                      </div>

                      <div className="rounded-lg border bg-muted/30 p-4 text-center text-xs text-muted-foreground">
                        <ImageIcon className="mx-auto size-8 text-muted-foreground/60" />
                        <p className="mt-2">点击下方按钮，AI 将自动识别主体并去除背景</p>
                      </div>

                      <div className="flex gap-2 rounded-lg border border-info/30 bg-info/5 p-3 text-xs leading-relaxed text-foreground/80">
                        <Info className="mt-0.5 size-3.5 shrink-0 text-info" />
                        <span>适用于商品主图制作、设计稿合成等场景。主体边缘越清晰效果越好。</span>
                      </div>

                      <Button size="lg" className="w-full" onClick={handleBgRemove} disabled={processing}>
                        {processing ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            处理中...
                          </>
                        ) : (
                          <>
                            <Eraser className="size-4" />
                            一键去背景
                          </>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* 消除面板 */}
                {tool === 'erase' && (
                  <Card>
                    <CardContent className="space-y-4 p-5">
                      <div>
                        <h3 className="text-sm font-semibold">消除</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          描述想要消除的内容，AI 智能去除并修复背景
                        </p>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-sm font-medium">
                          消除内容描述<span className="ml-0.5 text-destructive">*</span>
                        </Label>
                        <Textarea
                          value={erasePrompt}
                          onChange={(e) => setErasePrompt(e.target.value)}
                          rows={3}
                          placeholder="例如：去除背景中的衣架、消除衣服上的褶皱、去掉模特"
                          className="bg-background"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">快速试试：</p>
                        <div className="flex flex-wrap gap-1.5">
                          {EXAMPLE_ERASE_PROMPTS.map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => setErasePrompt(p)}
                              className="max-w-full truncate rounded-full border border-border bg-background px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                            >
                              {p.slice(0, 16)}…
                            </button>
                          ))}
                        </div>
                      </div>

                      <Button size="lg" className="w-full" onClick={handleErase} disabled={processing || !erasePrompt.trim()}>
                        {processing ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            消除中...
                          </>
                        ) : (
                          <>
                            <Eraser className="size-4" />
                            消除内容
                          </>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* 扩图面板 */}
                {tool === 'outpaint' && (
                  <Card>
                    <CardContent className="space-y-4 p-5">
                      <div>
                        <h3 className="text-sm font-semibold">扩图</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          扩展图片画布并智能补全内容，支持多种比例和方向
                        </p>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-sm font-medium">目标比例</Label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {OUTPAINT_RATIOS.map((r) => (
                            <button
                              key={r.value}
                              type="button"
                              onClick={() => setOutpaintRatio(r.value)}
                              className={cn(
                                'rounded-md border px-2 py-1.5 text-xs font-medium transition-colors',
                                outpaintRatio === r.value
                                  ? 'border-primary bg-primary/8 text-primary'
                                  : 'border-border bg-background text-muted-foreground hover:border-primary/30 hover:text-foreground',
                              )}
                            >
                              {r.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-sm font-medium">扩展方向</Label>
                        <div className="flex flex-wrap gap-1.5">
                          {OUTPAINT_DIRECTIONS.map((d) => (
                            <button
                              key={d.value}
                              type="button"
                              onClick={() => setOutpaintDirection(d.value)}
                              className={cn(
                                'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                                outpaintDirection === d.value
                                  ? 'border-primary bg-primary/8 text-primary'
                                  : 'border-border bg-background text-muted-foreground hover:border-primary/30 hover:text-foreground',
                              )}
                            >
                              {d.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-sm font-medium">扩展内容描述（可选）</Label>
                        <Input
                          value={outpaintDesc}
                          onChange={(e) => setOutpaintDesc(e.target.value)}
                          placeholder="例如：纯色浅灰背景、工作室环境"
                          className="bg-background"
                        />
                      </div>

                      <Button size="lg" className="w-full" onClick={handleOutpaint} disabled={processing}>
                        {processing ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            扩图中...
                          </>
                        ) : (
                          <>
                            <Expand className="size-4" />
                            生成扩图
                          </>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* 变清晰面板 */}
                {tool === 'upscale' && (
                  <Card>
                    <CardContent className="space-y-4 p-5">
                      <div>
                        <h3 className="text-sm font-semibold">变清晰</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          超分辨率增强，提升图片清晰度和细节表现力
                        </p>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-sm font-medium">增强强度</Label>
                        <RadioGroup
                          value={upscaleStrength}
                          onValueChange={(v) => setUpscaleStrength(v as 'light' | 'medium' | 'strong')}
                          className="grid grid-cols-3 gap-2"
                        >
                          {UPSCALE_PRESETS.map((p) => (
                            <div key={p.value}>
                              <RadioGroupItem value={p.value} id={`upscale-${p.value}`} className="peer sr-only" />
                              <label
                                htmlFor={`upscale-${p.value}`}
                                className={cn(
                                  'flex cursor-pointer flex-col items-center gap-1 rounded-md border px-2 py-2.5 text-xs transition-colors peer-data-[state=checked]:border-primary peer-data-[state=checked]:bg-primary/8 peer-data-[state=checked]:text-primary',
                                )}
                              >
                                <span className="font-medium">{p.label}</span>
                                <span className="text-[10px] text-muted-foreground">{p.desc}</span>
                              </label>
                            </div>
                          ))}
                        </RadioGroup>
                      </div>

                      <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                        <p className="font-medium text-foreground/80">效果说明</p>
                        <p className="mt-1 leading-relaxed">
                          AI 将增强图片锐度、去除模糊和噪点、提升细节表现力。保持原始构图和颜色不变，仅提升画质。
                        </p>
                      </div>

                      <Button size="lg" className="w-full" onClick={handleUpscale} disabled={processing}>
                        {processing ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            增强中...
                          </>
                        ) : (
                          <>
                            <ZoomIn className="size-4" />
                            开始增强
                          </>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <ImageLightbox open={lightboxOpen} url={lightboxUrl} onClose={() => setLightboxOpen(false)} />
    </div>
  );
}
