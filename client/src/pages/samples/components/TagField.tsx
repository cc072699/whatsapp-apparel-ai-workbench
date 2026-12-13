import { useId, useMemo, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface TagFieldProps {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  hint?: string;
}

/**
 * 标签字段：输入框 + 可搜索推荐词下拉。
 * 支持点击快捷选择，也支持自由输入任何文本（不强制选预设）。
 */
export default function TagField({ label, value, options, onChange, hint }: TagFieldProps) {
  const id = useId();
  const [open, setOpen] = useState(false);

  const suggestions = useMemo(() => {
    const keyword = value.trim();
    const list = keyword ? options.filter((option) => option.includes(keyword)) : options;
    return list.slice(0, 12);
  }, [value, options]);

  const isCustom = value.trim() !== '' && !options.includes(value.trim());

  return (
    <div className="relative space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </div>
      <div className="relative">
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          placeholder="点击选择推荐或自由输入"
          className="bg-background pr-8"
          autoComplete="off"
        />
        <ChevronDown
          className={cn('pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground transition-transform', open && 'rotate-180')}
        />
      </div>
      {isCustom ? (
        <p className="text-xs text-muted-foreground">自定义标签，将按原文保存</p>
      ) : null}
      {open && suggestions.length > 0 ? (
        <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border bg-popover p-1.5 shadow-lg">
          <p className="px-2 pb-1 pt-0.5 text-xs text-muted-foreground">推荐标签（可自由输入其他值）</p>
          {suggestions.map((option) => (
            <button
              key={option}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(option);
                setOpen(false);
              }}
              className={cn(
                'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent',
                value.trim() === option ? 'bg-accent text-accent-foreground' : 'text-foreground',
              )}
            >
              <span className="truncate">{option}</span>
              {value.trim() === option ? <Check className="size-3.5 shrink-0 text-primary" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface TagListFieldProps {
  label: string;
  values: string[];
  options: string[];
  onChange: (values: string[]) => void;
  hint?: string;
}

/** 工艺细节等可多选标签字段：chips + 推荐词 + 自由输入，入库时按逗号拼接为文本 */
export function TagListField({ label, values, options, onChange, hint }: TagListFieldProps) {
  const inputId = useId();
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);

  const suggestions = useMemo(() => {
    const keyword = draft.trim();
    const remaining = options.filter((option) => !values.includes(option));
    const list = keyword ? remaining.filter((option) => option.includes(keyword)) : remaining;
    return list.slice(0, 12);
  }, [draft, values, options]);

  const commitDraft = () => {
    const text = draft.trim();
    if (!text) return;
    if (!values.includes(text)) {
      onChange([...values, text]);
    }
    setDraft('');
  };

  const removeTag = (tag: string) => {
    onChange(values.filter((item) => item !== tag));
  };

  const addTag = (tag: string) => {
    if (!values.includes(tag)) {
      onChange([...values, tag]);
    }
    setDraft('');
    setOpen(false);
  };

  return (
    <div className="relative space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={inputId} className="text-sm font-medium">
          {label}
        </Label>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </div>
      {values.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {values.map((tag) => (
            <span key={tag} className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary">
              <span className="truncate">{tag}</span>
              <button
                type="button"
                onClick={() => removeTag(tag)}
                className="shrink-0 rounded-full p-0.5 transition-colors hover:bg-primary/20"
                aria-label={`移除 ${tag}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="relative">
        <Input
          id={inputId}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              commitDraft();
            }
          }}
          placeholder="输入后按回车添加，可自由输入"
          className="bg-background"
          autoComplete="off"
        />
      </div>
      {open && suggestions.length > 0 ? (
        <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border bg-popover p-1.5 shadow-lg">
          <p className="px-2 pb-1 pt-0.5 text-xs text-muted-foreground">推荐工艺标签（可多选，也可自由输入）</p>
          {suggestions.map((option) => (
            <button
              key={option}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => addTag(option)}
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-accent"
            >
              <span className="truncate">{option}</span>
              <span className="shrink-0 text-xs text-muted-foreground">添加</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
