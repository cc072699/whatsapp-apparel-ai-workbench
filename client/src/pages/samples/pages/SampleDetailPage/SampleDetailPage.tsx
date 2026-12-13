import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from '@/pages/samples/navigation';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { ArrowLeft, Check, History, ImageOff, PenLine, Sparkles, Wand2 } from 'lucide-react';
import { logger } from '@lark-apaas/client-toolkit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Image } from '@/components/ui/image';
import { TAG_LIBRARY } from '@/pages/samples/data/tag-library';
import { fetchRedesignsBySample, fetchSampleById, updateSample } from '@/pages/samples/services/bitable';
import { formatDate, formatDateTime, getErrorMessage, splitCraftText } from '@/pages/samples/lib/helpers';
import { EMPTY_SAMPLE_FORM, type IRedesignRecord, type ISampleFormValues, type ISampleItem } from '@/pages/samples/types';
import TagField, { TagListField } from '@/pages/samples/components/TagField';
import ImageLightbox from '@/pages/samples/components/ImageLightbox';
import { ErrorNotice } from '@/pages/samples/components/FeedbackStates';
import ActionButton from '@/pages/samples/components/ActionButton';

export default function SampleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [sample, setSample] = useState<ISampleItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ISampleFormValues>(EMPTY_SAMPLE_FORM);
  const [saving, setSaving] = useState(false);

  const [redesigns, setRedesigns] = useState<IRedesignRecord[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const record = await fetchSampleById(id);
      setSample(record);
      setForm({
        category: record.category,
        color: record.color,
        collar: record.collar,
        sleeve: record.sleeve,
        fabric: record.fabric,
        craft: splitCraftText(record.craft),
        description: record.description,
      });
      try {
        setHistoryError('');
        setRedesigns(await fetchRedesignsBySample(record.code));
      } catch (redesignErr) {
        logger.warn('读取改款记录失败:', getErrorMessage(redesignErr));
        setHistoryError('改款记录读取失败，请刷新重试');
        setRedesigns([]);
      }
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('读取样衣详情失败:', message);
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const crafts = useMemo(() => splitCraftText(sample?.craft ?? ''), [sample?.craft]);

  const resetFormFromSample = () => {
    if (!sample) return;
    setForm({
      category: sample.category,
      color: sample.color,
      collar: sample.collar,
      sleeve: sample.sleeve,
      fabric: sample.fabric,
      craft: splitCraftText(sample.craft),
      description: sample.description,
    });
  };

  const handleSave = async () => {
    if (!sample) return;
    setSaving(true);
    try {
      await updateSample(sample.id, form);
      logger.info('样衣标签更新成功，即将刷新详情:', sample.code);
      toast.success('样衣标签已更新（原记录已修改，未新增记录）');
      setEditing(false);
      await load();
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('更新样衣失败:', message);
      toast.error(`更新失败：${message}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6 md:py-10">
          <Skeleton className="h-8 w-28" />
          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-10">
            <Skeleton className="aspect-[3/4] w-full rounded-xl" />
            <div className="space-y-4">
              <Skeleton className="h-6 w-44" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Skeleton key={index} className="h-16 rounded-lg" />
                ))}
              </div>
              <Skeleton className="h-24 rounded-lg" />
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
            <ErrorNotice
              title="样衣详情读取失败"
              message={error || '未找到该样衣'}
              onRetry={() => void load()}
              hint="请确认该记录仍存在于多维表格「样衣素材库」中。"
            />
          </div>
        </div>
      </div>
    );
  }

  const editPanel = (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">编辑样衣标签</h2>
        <span className="text-xs text-muted-foreground">保存将更新原记录，不会重复新增</span>
      </div>
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <TagField label="品类" value={form.category} options={TAG_LIBRARY.category} onChange={(value) => setForm((prev) => ({ ...prev, category: value }))} />
        <TagField label="颜色" value={form.color} options={TAG_LIBRARY.color} onChange={(value) => setForm((prev) => ({ ...prev, color: value }))} />
        <TagField label="领型" value={form.collar} options={TAG_LIBRARY.collar} onChange={(value) => setForm((prev) => ({ ...prev, collar: value }))} />
        <TagField label="袖型" value={form.sleeve} options={TAG_LIBRARY.sleeve} onChange={(value) => setForm((prev) => ({ ...prev, sleeve: value }))} />
      </div>
      <TagField label="面料" value={form.fabric} options={TAG_LIBRARY.fabric} onChange={(value) => setForm((prev) => ({ ...prev, fabric: value }))} />
      <TagListField
        label="工艺细节"
        values={form.craft}
        options={TAG_LIBRARY.craft}
        onChange={(value) => setForm((prev) => ({ ...prev, craft: value }))}
        hint="可多选"
      />
      <div className="space-y-2">
        <Label className="text-sm font-medium">款式描述</Label>
        <Textarea
          value={form.description}
          onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
          rows={4}
          className="bg-background"
          placeholder="一句话描述款式、颜色、版型和主要设计特征"
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <ActionButton onClick={() => void handleSave()} busy={saving} busyLabel="正在保存…" icon={<Check className="size-4" />}>
          保存修改
        </ActionButton>
        <Button
          variant="ghost"
          onClick={() => {
            setEditing(false);
            resetFormFromSample();
          }}
          disabled={saving}
        >
          取消
        </Button>
      </div>
    </div>
  );

  const viewPanel = (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs text-muted-foreground">{sample.code || '未编号'}</span>
        <span className="text-xs text-muted-foreground">入库于 {formatDateTime(sample.createdAt)}</span>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {(
          [
            ['品类', sample.category],
            ['颜色', sample.color],
            ['领型', sample.collar],
            ['袖型', sample.sleeve],
            ['面料', sample.fabric],
          ] as Array<[string, string]>
        ).map(([label, value]) => (
          <div key={label} className="rounded-lg border bg-card p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 truncate text-sm font-medium" title={value}>
              {value || '—'}
            </dd>
          </div>
        ))}
      </dl>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">工艺细节</h3>
        {crafts.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {crafts.map((craft) => (
              <span key={craft} className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                {craft}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">—</p>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">款式描述</h3>
        <p className="whitespace-pre-line rounded-lg bg-muted/50 p-4 text-sm leading-relaxed text-foreground/90">
          {sample.description || '暂无描述'}
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6 md:py-10">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
            <ArrowLeft className="size-4" />
            返回样衣库
          </Button>
          {!editing ? (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <PenLine className="size-4" />
                编辑样衣
              </Button>
              <Button size="sm" onClick={() => navigate(`/redesign/${sample.id}`)} disabled={!sample.imageUrl}>
                <Sparkles className="size-4" />
                AI 智能改款
              </Button>
              <Button variant="secondary" size="sm" onClick={() => navigate(`/image-editor/${sample.id}`)} disabled={!sample.imageUrl}>
                <Wand2 className="size-4" />
                AI 图片编辑
              </Button>
            </div>
          ) : null}
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-10">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-3 self-start"
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(sample.imageUrl)}
              className="group block w-full overflow-hidden rounded-xl border bg-card shadow-xs disabled:cursor-default"
              disabled={!sample.imageUrl}
              aria-label="查看大图"
            >
              <div className="relative aspect-[3/4] w-full">
                {sample.imageUrl ? (
                  <Image src={sample.imageUrl} alt={sample.code || '样衣'} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
                    <ImageOff className="size-8" />
                    <span className="text-sm">暂无图片</span>
                  </div>
                )}
                {sample.imageUrl ? (
                  <span className="absolute inset-0 hidden items-center justify-center bg-black/0 text-sm text-white opacity-0 transition-all group-hover:bg-black/30 group-hover:opacity-100 md:flex">
                    点击查看大图
                  </span>
                ) : null}
              </div>
            </button>
            <p className="text-xs text-muted-foreground">{sample.imageName || '样衣图片'} · 点击图片可放大</p>
          </motion.div>
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          >
            {editing ? editPanel : viewPanel}
          </motion.div>
        </div>

        <section className="mt-10 md:mt-14">
          <div className="mb-4 flex items-center gap-2">
            <History className="size-4 text-muted-foreground" />
            <h2 className="text-base font-semibold">AI 改款历史</h2>
            <Badge variant="secondary">{redesigns.length}</Badge>
          </div>
          {redesigns.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card/50 px-6 py-10 text-center text-sm text-muted-foreground">
              暂无改款记录，点击右上角「AI 智能改款」开始第一次改款
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {redesigns.map((record) => (
                <button
                  key={record.id}
                  type="button"
                  onClick={() => setLightboxUrl(record.resultUrl)}
                  className="group overflow-hidden rounded-xl border bg-card text-left shadow-xs transition hover:shadow-md disabled:cursor-default"
                  disabled={!record.resultUrl}
                >
                  <div className="relative aspect-[4/3] w-full bg-muted">
                    {record.resultUrl ? (
                      <Image src={record.resultUrl} alt={record.planCode || '改款效果图'} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">无效果图</div>
                    )}
                  </div>
                  <div className="space-y-1.5 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{record.planCode || '未编号'}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{formatDate(record.createdAt)}</span>
                    </div>
                    <p className="line-clamp-2 min-w-0 text-xs leading-relaxed text-foreground/80">
                      {record.requirement || '（无修改要求）'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
      {historyError && <p role="alert" className="px-6 pb-4 text-sm text-red-700">{historyError}</p>}
      <ImageLightbox
        open={lightboxUrl !== ''}
        url={lightboxUrl}
        title={sample.code || '图片预览'}
        onClose={() => setLightboxUrl('')}
      />
    </div>
  );
}
