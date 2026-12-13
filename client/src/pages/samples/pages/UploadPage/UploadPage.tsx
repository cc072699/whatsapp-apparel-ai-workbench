import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@/pages/samples/navigation';
import { toast } from 'sonner';
import { Check, PenLine, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react';
import { logger } from '@lark-apaas/client-toolkit';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Image } from '@/components/ui/image';
import { TAG_LIBRARY } from '@/pages/samples/data/tag-library';
import { recognizeClothingTags } from '@/pages/samples/services/ai';
import { createSample } from '@/pages/samples/services/bitable';
import { formatFileSize, generateSampleCode, getErrorMessage, splitCraftText } from '@/pages/samples/lib/helpers';
import { cn } from '@/lib/utils';
import { EMPTY_SAMPLE_FORM, type ISampleFormValues } from '@/pages/samples/types';
import TagField, { TagListField } from '@/pages/samples/components/TagField';
import UploadDropzone from '@/pages/samples/components/UploadDropzone';
import ActionButton from '@/pages/samples/components/ActionButton';

type UploadMode = 'ai' | 'manual';
type DirtyMap = Partial<Record<keyof ISampleFormValues, boolean>>;

const MODES: Array<{ key: UploadMode; title: string; desc: string; icon: typeof Sparkles; badge?: string }> = [
  { key: 'ai', title: 'AI 智能识别', desc: '上传后自动识别标签，人工核对修改后入库', icon: Sparkles, badge: '推荐' },
  { key: 'manual', title: '手动录入', desc: '自己选择或填写标签，适合已明确款式信息', icon: PenLine },
];

function StepIndicator({ step, mode }: { step: number; mode: UploadMode }) {
  const steps = ['上传图片', mode === 'ai' ? 'AI 识别' : '手动录入', '审核入库'];
  return (
    <div className="flex items-center gap-2">
      {steps.map((label, index) => {
        const position = index + 1;
        const isDone = position < step;
        const isCurrent = position === step;
        return (
          <div key={label} className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold transition-all',
                isCurrent ? 'bg-primary text-primary-foreground ring-4 ring-primary/15' : isDone ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              {isDone ? <Check className="size-3.5" /> : position}
            </span>
            <span className={cn('truncate text-xs font-medium', isCurrent ? 'text-foreground' : 'text-muted-foreground')}>{label}</span>
            {index < steps.length - 1 ? <span className="h-px flex-1 bg-border" /> : null}
          </div>
        );
      })}
    </div>
  );
}

export default function UploadPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<UploadMode>('ai');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [file, setFile] = useState<File | null>(null);
  const [objectUrl, setObjectUrl] = useState('');

  const [recognizing, setRecognizing] = useState(false);
  const [recogError, setRecogError] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState('');

  const [form, setForm] = useState<ISampleFormValues>(EMPTY_SAMPLE_FORM);
  const [dirty, setDirty] = useState<DirtyMap>({});

  const [previewCode, setPreviewCode] = useState('');
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!file) {
      setObjectUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (step === 3 && !previewCode) {
      setPreviewCode(generateSampleCode());
    }
  }, [step, previewCode]);

  const setField = <K extends keyof ISampleFormValues>(key: K, value: ISampleFormValues[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty((prev) => ({ ...prev, [key]: true }));
  };

  /** AI 识别：已手动修改的字段不被静默覆盖 */
  const runRecognition = async (target: File) => {
    setRecognizing(true);
    setRecogError('');
    try {
      const result = await recognizeClothingTags(target);
      setForm((prev) => ({
        category: dirty.category ? prev.category : result.category,
        color: dirty.color ? prev.color : result.color,
        collar: dirty.collar ? prev.collar : result.collar,
        sleeve: dirty.sleeve ? prev.sleeve : result.sleeve,
        fabric: dirty.fabric ? prev.fabric : result.fabric,
        craft: dirty.craft && prev.craft.length > 0 ? prev.craft : splitCraftText(result.craft),
        description: dirty.description ? prev.description : result.description,
      }));
      setPendingConfirm(result.pendingConfirm);
      setStep(3);
      toast.success('AI 识别完成，请核对标签');
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('AI 识别失败:', message);
      setRecogError(message);
    } finally {
      setRecognizing(false);
    }
  };

  const handleNext = () => {
    if (!file) return;
    if (mode === 'ai') {
      setStep(2);
      void runRecognition(file);
    } else {
      setStep(3);
    }
  };

  const handleSave = async () => {
    if (saveInFlight.current) return;
    if (!file) {
      toast.error('请先上传样衣图片');
      setStep(1);
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    setSaveError('');
    const code = previewCode || generateSampleCode();
    setPreviewCode(code);
    try {
      await createSample({ code, form, file });
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('样衣保存未完成确认:', message);
      setSaveError(message);
      return;
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
    // UI failures after a confirmed write must not be reported as a failed database operation.
    logger.info('样衣入库已确认:', code);
    navigate('/');
    toast.success('入库成功，已保存到多维表格「样衣素材库」');
  };

  const stepOne = (
    <Card>
      <CardContent className="space-y-7 p-5 md:p-8">
        <div className="space-y-3">
          <h2 className="text-base font-semibold">选择录入方式</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {MODES.map((item) => {
              const Icon = item.icon;
              const active = mode === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setMode(item.key)}
                  className={cn(
                    'relative rounded-xl border p-4 text-left transition-colors',
                    active ? 'border-primary bg-primary/5' : 'border-border bg-card hover:border-primary/40',
                  )}
                >
                  {item.badge ? (
                    <span className="absolute right-3 top-3 rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
                      {item.badge}
                    </span>
                  ) : null}
                  <Icon className={cn('size-5', active ? 'text-primary' : 'text-muted-foreground')} />
                  <p className="mt-2.5 text-sm font-semibold">{item.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
        <div className="space-y-3">
          <h2 className="text-base font-semibold">上传样衣图片</h2>
          <UploadDropzone file={file} onFileChange={setFile} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ActionButton size="lg" disabled={!file} onClick={handleNext} icon={mode === 'ai' ? <Sparkles className="size-4" /> : <PenLine className="size-4" />}>
            {mode === 'ai' ? '开始 AI 识别' : '下一步，填写标签'}
          </ActionButton>
          <Button variant="ghost" size="lg" onClick={() => navigate('/')}>
            取消
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          支持电脑本地选图，手机可直接拍照或从相册选择；当前版本支持单件样衣上传。
        </p>
      </CardContent>
    </Card>
  );

  const stepTwo = recogError ? (
    <Card>
      <CardContent className="flex flex-col items-center gap-5 p-8 text-center md:p-12">
        <span className="grid size-14 place-items-center rounded-full bg-destructive/10 text-destructive">
          <TriangleAlert className="size-7" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold">AI 识别失败</h2>
          <p className="max-w-md break-all text-sm text-muted-foreground">{recogError}</p>
          <p className="text-xs text-muted-foreground">可以重试，或切换为手动录入</p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Button onClick={() => file && void runRecognition(file)}>
            <RefreshCw className="size-4" />
            重试识别
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setMode('manual');
              setRecogError('');
              setStep(3);
            }}
          >
            <PenLine className="size-4" />
            切换手动录入
          </Button>
        </div>
      </CardContent>
    </Card>
  ) : (
    <Card>
      <CardContent className="flex flex-col items-center gap-5 p-8 text-center md:p-12">
        <div className="relative">
          <span className="absolute inset-0 animate-ping rounded-full bg-primary/20" />
          <span className="relative grid size-16 place-items-center rounded-full bg-primary/10 text-primary">
            <Sparkles className="size-7" />
          </span>
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold">AI 正在识别样衣标签</h2>
          <p className="text-sm text-muted-foreground">识别品类、颜色、领型、袖型、面料与工艺细节，通常需要几秒到十几秒</p>
        </div>
        <div className="w-full max-w-sm space-y-2.5">
          {['品类 / 颜色', '领型 / 袖型', '面料 / 工艺细节', '款式描述'].map((label) => (
            <div key={label} className="flex items-center gap-3">
              <Skeleton className="h-4 w-24 shrink-0" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );

  const stepThree = (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-10">
      <div className="space-y-3 self-start lg:sticky lg:top-24">
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <div className="aspect-[3/4] w-full">
            {objectUrl ? <Image src={objectUrl} alt="样衣预览" className="h-full w-full object-cover" /> : null}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {file?.name}
          {file ? ` · ${formatFileSize(file.size)}` : ''}
        </p>
        <p className="text-xs text-muted-foreground">
          入库编号：<span className="font-mono">{previewCode || '—'}</span>（自动生成）
        </p>
      </div>
      <div className="space-y-5">
        {pendingConfirm ? (
          <div className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3.5 text-sm">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0">
              <p className="font-medium">AI 标记了待人工确认项：{pendingConfirm}</p>
              <p className="mt-1 text-xs text-muted-foreground">不确定的字段允许留空或保留「待确认」直接入库，无需为了提交而猜测。</p>
            </div>
          </div>
        ) : null}
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
          <TagField label="品类" value={form.category} options={TAG_LIBRARY.category} onChange={(value) => setField('category', value)} />
          <TagField label="颜色" value={form.color} options={TAG_LIBRARY.color} onChange={(value) => setField('color', value)} />
          <TagField label="领型" value={form.collar} options={TAG_LIBRARY.collar} onChange={(value) => setField('collar', value)} />
          <TagField label="袖型" value={form.sleeve} options={TAG_LIBRARY.sleeve} onChange={(value) => setField('sleeve', value)} />
        </div>
        <TagField
          label="面料"
          value={form.fabric}
          options={TAG_LIBRARY.fabric}
          onChange={(value) => setField('fabric', value)}
          hint="照片无法确定成分时会标注「待确认」"
        />
        <TagListField
          label="工艺细节"
          values={form.craft}
          options={TAG_LIBRARY.craft}
          onChange={(value) => setField('craft', value)}
          hint="可多选"
        />
        <div className="space-y-2">
          <Label className="text-sm font-medium">款式描述</Label>
          <Textarea
            value={form.description}
            onChange={(event) => setField('description', event.target.value)}
            rows={4}
            placeholder="一句话描述款式、颜色、版型和主要设计特征"
            className="bg-background"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <ActionButton onClick={() => void handleSave()} busy={saving} busyLabel="正在入库…" icon={<Check className="size-4" />}>
            确认入库
          </ActionButton>
          {mode === 'ai' ? (
            <Button variant="outline" onClick={() => file && void runRecognition(file)} disabled={recognizing || saving}>
              <RefreshCw className={cn('size-4', recognizing && 'animate-spin')} />
              重新识别
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => setStep(1)} disabled={saving}>
            返回上一步
          </Button>
        </div>
        {saveError ? <p role="alert" className="text-sm text-destructive">{saveError}</p> : null}
        <p className="text-xs text-muted-foreground">只有点击「确认入库」后才会写入多维表格「样衣素材库」，失败时会保留当前编辑内容。</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 md:px-6 md:py-12">
        <div className="mb-6 md:mb-8">
          <h1 className="text-xl font-bold tracking-tight md:text-2xl">上传样衣</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            上传图片 → {mode === 'ai' ? 'AI 识别' : '填写标签'} → 人工审核 → 确认入库
          </p>
        </div>
        <div className="mx-auto w-full max-w-3xl space-y-6">
          <StepIndicator step={step} mode={mode} />
          {step === 1 ? stepOne : step === 2 ? stepTwo : stepThree}
        </div>
      </div>
    </div>
  );
}
