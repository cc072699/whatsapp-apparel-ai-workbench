import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from '@/pages/samples/navigation';
import { toast } from 'sonner';
import { ArrowLeft, Check, Download, ImageOff, Info, Loader2, RefreshCw, Sparkles, PencilLine } from 'lucide-react';
import { logger } from '@lark-apaas/client-toolkit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Image } from '@/components/ui/image';
import { redesignClothingImage } from '@/pages/samples/services/ai';
import { fetchSampleById, saveRedesign } from '@/pages/samples/services/bitable';
import { downloadImage, generatePlanCode, getErrorMessage } from '@/pages/samples/lib/helpers';
import { cn } from '@/lib/utils';
import type { ISampleItem } from '@/pages/samples/types';
import UploadDropzone from '@/pages/samples/components/UploadDropzone';
import ImageLightbox from '@/pages/samples/components/ImageLightbox';
import { ErrorNotice } from '@/pages/samples/components/FeedbackStates';
import ActionButton from '@/pages/samples/components/ActionButton';
import PromptReferences from '@/pages/samples/components/PromptReferences';
import { REDESIGN_KINDS, revisionSaveRequirement, type RedesignKind, type ReferenceRole, type RevisionResult, type PromptExample } from '@/pages/samples/lib/redesign-prompt';

function CompareImage({
  label,
  url,
  loading,
  highlight,
  onClick,
}: {
  label: string;
  url: string;
  loading?: boolean;
  highlight?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="space-y-2">
      <span className={cn('text-xs font-medium', highlight ? 'text-primary' : 'text-muted-foreground')}>{label}</span>
      <button
        type="button"
        onClick={onClick}
        disabled={!url || loading}
        className={cn(
          'block w-full overflow-hidden rounded-xl border bg-card shadow-xs transition disabled:cursor-default',
          highlight && 'ring-2 ring-primary/25',
        )}
        aria-label={`放大查看${label}`}
      >
        <div className="relative aspect-square w-full">
          {loading ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-muted/40 text-muted-foreground">
              <Loader2 className="size-6 animate-spin text-primary" />
              <span className="text-xs">AI 正在生成，请稍候…</span>
            </div>
          ) : url ? (
            <Image src={url} alt={label} className="h-full w-full object-contain" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-muted text-xs text-muted-foreground">暂无图片</div>
          )}
        </div>
      </button>
    </div>
  );
}

export default function RedesignPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [sample, setSample] = useState<ISampleItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [requirement, setRequirement] = useState('');
  const [refFile, setRefFile] = useState<File | null>(null);
  const [kind, setKind] = useState<RedesignKind>('custom');
  const [referenceRole, setReferenceRole] = useState<ReferenceRole>('pattern');
  const [baseChoice, setBaseChoice] = useState<'original' | 'result'>('original');
  const [referenceTemplate, setReferenceTemplate] = useState('');
  const requirementRef = useRef<HTMLTextAreaElement>(null);

  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [result, setResult] = useState<RevisionResult | null>(null);
  const resultUrl = result?.url || '';

  const [saving, setSaving] = useState(false);
  const [savedSignature, setSavedSignature] = useState('');
  const [savedPlanCode, setSavedPlanCode] = useState('');
  const [saveError, setSaveError] = useState('');
  const saveInFlight = useRef(false);
  const saveAttempt = useRef<{ signature: string; code: string } | null>(null);
  const generateInFlight = useRef(false);

  const [lightboxUrl, setLightboxUrl] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const record = await fetchSampleById(id);
      setSample(record);
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('读取样衣失败:', message);
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyExample = (example: PromptExample) => {
    setRequirement(example.text);
    setKind(example.kind);
    setReferenceTemplate(example.needsReference ? example.text : '');
    if (example.referenceRole) setReferenceRole(example.referenceRole);
    requirementRef.current?.focus();
    toast.success('已填入参考提示词，可直接修改后生成');
  };

  const handleGenerate = async (repeat?: RevisionResult) => {
    if (!sample?.imageUrl || saveInFlight.current || generateInFlight.current) return;
    const instruction = repeat?.requirement ?? requirement.trim();
    if (!instruction) return;
    if (!repeat && !refFile && referenceTemplate === instruction) {
      setGenError('这条参考提示词需要参考图，请先上传 Logo 或色卡，或修改要求后再生成。');
      return;
    }
    const parent = baseChoice === 'result' ? result : null;
    const inputReferenceFile = repeat ? repeat.inputReferenceFile : refFile;
    const snapshot: Omit<RevisionResult, 'url'> = repeat ? { ...repeat } : {
      baseUrl: parent?.url || sample.imageUrl,
      requirement: instruction,
      kind,
      referenceRole,
      inputReferenceFile,
      referenceFile: refFile ?? parent?.referenceFile ?? null,
      steps: [...(parent?.steps ?? []), instruction],
    };
    generateInFlight.current = true;
    setGenerating(true);
    setGenError('');
    try {
      const url = await redesignClothingImage({
        originalUrl: snapshot.baseUrl,
        requirement: snapshot.requirement,
        referenceFile: inputReferenceFile,
        kind: snapshot.kind,
        referenceRole: snapshot.referenceRole,
      });
      setResult({ ...snapshot, url });
      setSavedSignature('');
      saveAttempt.current = null;
      setSaveError('');
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('AI 改款失败:', message);
      setGenError(message);
      return;
    } finally {
      generateInFlight.current = false;
      setGenerating(false);
    }
    logger.info('AI 改款生成成功，即将渲染效果图:', sample.code);
    toast.success('AI 改款生成完成');
  };

  const handleDownload = async () => {
    if (!resultUrl) return;
    const ext = /\.([a-zA-Z0-9]+)(?:\?|$)/.exec(resultUrl)?.[1] ?? 'png';
    await downloadImage(resultUrl, `${sample?.code ?? '样衣'}-AI改款.${ext}`);
    toast.success('已开始下载效果图');
  };

  const currentSignature = resultUrl;
  const canSave = !!resultUrl && currentSignature !== savedSignature;

  const handleSavePlan = async () => {
    if (!sample || !result || saveInFlight.current || generating || !canSave) return;
    saveInFlight.current = true;
    setSaving(true);
    setSaveError('');
    // A retry for this result keeps the same number, including after a lost response.
    if (saveAttempt.current?.signature !== currentSignature) {
      saveAttempt.current = { signature: currentSignature, code: generatePlanCode() };
    }
    const { code: planCode } = saveAttempt.current;
    try {
      await saveRedesign({
        planCode,
        sampleCode: sample.code,
        requirement: revisionSaveRequirement(result),
        referenceFile: result.referenceFile,
        resultUrl,
      });
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('改款方案保存未完成确认:', message);
      setSaveError(message);
      return;
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
    setSavedPlanCode(planCode);
    setSavedSignature(currentSignature);
    toast.success('改款方案已保存到多维表格「AI 改款记录」');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6 md:py-10">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="mt-4 h-9 w-64" />
          <div className="mt-6 grid gap-6 lg:grid-cols-2 lg:gap-8">
            <Skeleton className="aspect-square w-full rounded-xl" />
            <div className="space-y-4">
              <Skeleton className="h-28 rounded-lg" />
              <Skeleton className="h-28 rounded-lg" />
              <Skeleton className="h-11 w-44 rounded-lg" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !sample) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6 md:py-10">
          <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
            <ArrowLeft className="size-4" />
            返回样衣库
          </Button>
          <div className="mt-6">
            <ErrorNotice title="样衣读取失败" message={error || '未找到该样衣'} onRetry={() => void load()} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 md:py-10">
        <Button variant="ghost" size="sm" onClick={() => navigate(`/sample/${sample.id}`)}>
          <ArrowLeft className="size-4" />
          返回样衣详情
        </Button>
        <div className="mt-4">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight md:text-2xl">
            <Sparkles className="size-5 text-primary" />
            AI 智能改款
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            只写“哪里改成什么”，应用自动补充其余部分的保留要求。
          </p>
        </div>

        <div className="mt-5 flex items-center gap-4 rounded-xl border bg-card p-3.5 shadow-xs">
          <div className="size-14 shrink-0 overflow-hidden rounded-lg bg-muted">
            {sample.imageUrl ? (
              <Image src={sample.imageUrl} alt={sample.code || '样衣'} className="h-full w-full object-cover" />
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
        </div>

        {!sample.imageUrl ? (
          <div className="mt-6">
            <ErrorNotice title="无法进行 AI 改款" message="该样衣记录没有图片附件，请先在样衣库中补传图片。" />
          </div>
        ) : (
          <>
            <div className="mt-6 grid items-start gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.1fr)_minmax(0,1fr)]">
              <div className="space-y-2 self-start">
                <span className="text-xs font-medium text-muted-foreground">{baseChoice === 'result' && result ? '本次底图：当前效果图' : '本次底图：原始样衣'}</span>
                <button
                  type="button"
                  onClick={() => setLightboxUrl(baseChoice === 'result' && result ? resultUrl : sample.imageUrl)}
                  className="block w-full overflow-hidden rounded-xl border bg-card shadow-xs"
                  aria-label="放大查看本次底图"
                >
                  <div className="relative aspect-square w-full">
                    <Image src={baseChoice === 'result' && result ? resultUrl : sample.imageUrl} alt={sample.code || '样衣底图'} className="h-full w-full object-contain" />
                  </div>
                </button>
                <p className="text-xs leading-relaxed text-muted-foreground">点击图片可放大。生成不会覆盖原始样衣照片。</p>
              </div>

              <div className="min-w-0 space-y-5">
                {result ? (
                  <fieldset disabled={saving || generating} className="space-y-2">
                    <legend className="mb-2 text-sm font-medium">从哪张图开始改</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {([['original', '原始样衣'], ['result', '当前效果图']] as const).map(([value, label]) => (
                        <label key={value} className={cn('flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-xs', baseChoice === value && 'border-primary bg-primary/5')}>
                          <input type="radio" name="redesign-base" value={value} checked={baseChoice === value} onChange={() => setBaseChoice(value)} className="accent-primary" />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">{baseChoice === 'result' ? '接着当前效果修改，可填写“颜色再深一点”等要求。' : '每次从原图生成，请写出本次需要的完整修改。'}</p>
                  </fieldset>
                ) : null}
                <fieldset disabled={saving || generating}>
                  <legend className="mb-2 text-sm font-medium">想怎么改</legend>
                  <div className="flex flex-wrap gap-2">
                    {REDESIGN_KINDS.map((item) => (
                      <Button key={item.value} type="button" size="sm" variant={kind === item.value ? 'default' : 'outline'} aria-pressed={kind === item.value} onClick={() => setKind(item.value)}>
                        <span>{item.label}</span>
                      </Button>
                    ))}
                  </div>
                </fieldset>
                <div className="space-y-2">
                  <Label htmlFor="redesign-requirement" className="text-sm font-medium">
                    修改要求<span className="ml-0.5 text-destructive">*</span>
                  </Label>
                  <Textarea
                    id="redesign-requirement"
                    ref={requirementRef}
                    value={requirement}
                    onChange={(event) => { setRequirement(event.target.value); setReferenceTemplate(''); }}
                    rows={5}
                    placeholder={baseChoice === 'result' ? '例如：颜色再深一点，其他保持当前效果。' : '例如：衣服改为纯色深藏青。'}
                    className="bg-background"
                    disabled={saving || generating}
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">{REDESIGN_KINDS.find((item) => item.value === kind)?.hint} 涉及多种修改可选择「自由描述」。</p>
                </div>

                <div className="rounded-lg border border-primary/15 bg-primary/5 p-3 text-xs leading-relaxed text-foreground/80">
                  <p className="font-medium text-primary">保留规则已自动补充，无需反复填写</p>
                  <p className="mt-1">未要求修改的版型、领袖、面料、图案及拍摄场景尽量保留；明确要求修改的部分按你的描述处理。</p>
                </div>

                <fieldset disabled={saving || generating} className="space-y-3">
                  <UploadDropzone file={refFile} onFileChange={setRefFile} compact label="参考图 / Logo（可选）" />
                  {refFile ? (
                    <div className="space-y-2">
                      <Label htmlFor="reference-role">这张参考图用来参考什么</Label>
                      <select id="reference-role" value={referenceRole} onChange={(event) => setReferenceRole(event.target.value as ReferenceRole)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                        <option value="pattern">图案 / Logo</option>
                        <option value="color">颜色 / 色卡</option>
                        <option value="fabric">面料纹理</option>
                      </select>
                      <p className="text-xs text-muted-foreground">只参考选定内容，保留底图的服装和背景。颜色或纹理也需要在修改要求中说明。</p>
                    </div>
                  ) : null}
                </fieldset>

                <div className="flex gap-2.5 rounded-lg border border-info/30 bg-info/5 p-3.5 text-xs leading-relaxed text-foreground/80">
                  <Info className="mt-0.5 size-3.5 shrink-0 text-info" />
                  <span>
                    AI 会尽量参考上传的 Logo，但文字与图案细节可能出现偏差，正式使用前请人工检查；未点击「保存改款方案」前不会写入正式改款记录。
                  </span>
                </div>

                <div>
                  <ActionButton
                    size="lg"
                    onClick={() => void handleGenerate()}
                    busy={generating}
                    busyLabel="AI 生成中…"
                    icon={<Sparkles className="size-4" />}
                    disabled={saving || !requirement.trim()}
                    className="w-full sm:w-auto"
                  >
                    生成改款效果图
                  </ActionButton>
                </div>

                {genError ? (
                  <ErrorNotice
                    title="AI 改款生成失败"
                    message={genError}
                    hint="请根据错误提示调整后重试。已生成的上一张效果图会保留。"
                  />
                ) : null}
              </div>
              <div className="min-w-0 lg:col-span-2 xl:col-span-1">
                <PromptReferences kind={kind} disabled={saving || generating} onApply={applyExample} />
              </div>
            </div>

            {generating || resultUrl ? (
              <section className="mt-10">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-semibold">改款对比</h2>
                  {resultUrl && !generating ? (
                    <ActionButton variant="outline" size="sm" icon={<RefreshCw className="size-4" />} onClick={() => result && void handleGenerate(result)} disabled={generating || saving}>相同要求再生成</ActionButton>
                  ) : null}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-6">
                  <CompareImage
                    label="原始样衣"
                    url={sample.imageUrl}
                    onClick={() => setLightboxUrl(sample.imageUrl)}
                  />
                  <CompareImage
                    label={generating ? 'AI 生成中…' : 'AI 改款效果'}
                    url={resultUrl}
                    loading={generating}
                    highlight
                    onClick={() => setLightboxUrl(resultUrl)}
                  />
                </div>
                {result ? <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">生成要求：{revisionSaveRequirement(result)}</p> : null}
                {resultUrl && !generating ? (
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <ActionButton variant="outline" disabled={saving} icon={<PencilLine className="size-4" />} onClick={() => {
                      setBaseChoice('result');
                      setRequirement('');
                      setKind('custom');
                      setRefFile(null);
                      setReferenceTemplate('');
                      requirementRef.current?.focus();
                    }}>接着这张图微调</ActionButton>
                    <ActionButton variant="outline" icon={<Download className="size-4" />} onClick={() => void handleDownload()}>下载效果图</ActionButton>
                    <ActionButton onClick={() => void handleSavePlan()} busy={saving} busyLabel="正在保存…" icon={<Check className="size-4" />} disabled={!canSave}>
                      {savedSignature === currentSignature ? '已保存到多维表格' : '保存改款方案'}
                    </ActionButton>
                    {savedSignature === currentSignature && savedPlanCode ? (
                      <span className="text-xs text-muted-foreground">
                        方案编号 <span className="font-mono">{savedPlanCode}</span> 已写入「AI 改款记录」表，可在样衣详情的改款历史中查看
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {result ? <p className="mt-3 text-xs text-muted-foreground">保存的是这张效果图及其生成要求。修改输入后，请重新生成再保存新方案。</p> : null}
                {saveError ? <p role="alert" className="mt-3 text-sm text-destructive">{saveError}</p> : null}
              </section>
            ) : null}
          </>
        )}
      </div>
      <ImageLightbox open={lightboxUrl !== ''} url={lightboxUrl} title={sample.code || '图片预览'} onClose={() => setLightboxUrl('')} />
    </div>
  );
}
