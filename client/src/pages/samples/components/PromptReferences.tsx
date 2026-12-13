import { useState } from 'react';
import { Copy, CornerDownLeft } from 'lucide-react';
import { toast } from 'sonner';
import ActionButton from '@/pages/samples/components/ActionButton';
import { Button } from '@/components/ui/button';
import { PROMPT_EXAMPLES, REDESIGN_KINDS, type PromptExample, type RedesignKind } from '@/pages/samples/lib/redesign-prompt';

export default function PromptReferences({ kind, disabled, onApply }: {
  kind: RedesignKind;
  disabled: boolean;
  onApply: (example: PromptExample) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const examples = kind === 'custom' ? PROMPT_EXAMPLES : PROMPT_EXAMPLES.filter((example) => example.kind === kind);
  const visible = expanded ? examples : examples.slice(0, 3);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('提示词已复制');
    } catch {
      toast.error('暂时无法复制，请选中文字复制，或点击「填入」使用');
    }
  };
  return (
    <aside aria-label="提示词参考" className="min-w-0 rounded-xl border bg-card p-4 shadow-xs md:p-5">
      <h2 className="text-sm font-semibold">提示词参考</h2>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">直接填入再改颜色、位置或大小，也可以复制使用。</p>
      <div className="mt-4 space-y-3 xl:max-h-[36rem] xl:overflow-y-auto">
        {visible.map((example) => (
          <div key={example.id} className="rounded-lg border bg-background p-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold">{example.title}</h3>
              <span className="text-xs text-muted-foreground">{REDESIGN_KINDS.find((item) => item.value === example.kind)?.label}</span>
              {example.needsReference ? <span className="text-xs text-primary">需上传参考图</span> : null}
            </div>
            <p className="mt-2 select-text text-xs leading-relaxed text-foreground/85">{example.text}</p>
            <div className="mt-3 flex gap-2">
              <ActionButton type="button" size="sm" variant="secondary" icon={<CornerDownLeft className="size-3.5" />} disabled={disabled} onClick={() => onApply(example)} aria-label={`填入：${example.title}`}>填入</ActionButton>
              <ActionButton type="button" size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copy(example.text)} aria-label={`复制：${example.title}`}>复制</ActionButton>
            </div>
          </div>
        ))}
      </div>
      {examples.length > 3 ? <Button type="button" variant="ghost" size="sm" className="mt-3 w-full" onClick={() => setExpanded(!expanded)}><span>{expanded ? '收起更多参考' : `查看全部 ${examples.length} 条参考`}</span></Button> : null}
    </aside>
  );
}
