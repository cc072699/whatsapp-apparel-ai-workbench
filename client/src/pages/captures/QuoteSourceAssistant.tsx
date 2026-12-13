import React, { useEffect, useRef, useState } from 'react';
import { FileText, Loader2, Sparkles, Upload, X } from 'lucide-react';
import { capabilityClient } from '@lark-apaas/client-toolkit';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { collectCapabilityText } from '@/utils/capability-stream';
import { QUOTE_REFERENCES, QUOTE_REFERENCE_URL, parseQuoteImport, readQuoteTextFile,
  type QuoteImportResult } from '@shared/quote-import';
import type { QuoteRule } from '@shared/api.interface';
import { UniversalLink } from '@lark-apaas/client-toolkit/components/UniversalLink';

interface Props {
  rule: QuoteRule | null;
  onPrepared: (result: QuoteImportResult, text: string, sourceName: string) => void;
  onBusy: (busy: boolean) => void;
}

export function QuoteSourceAssistant({ rule, onPrepared, onBusy }: Props) {
  const [text, setText] = useState(rule?.sourceText || '');
  const [sourceName, setSourceName] = useState(rule?.sourceName || '手动输入');
  const [referenceIds, setReferenceIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [expanded, setExpanded] = useState(!rule?.sourceText);
  const control = useRef<AbortController | null>(null);
  const upload = useRef<HTMLInputElement | null>(null);
  useEffect(() => () => { control.current?.abort(); }, []);
  const references = QUOTE_REFERENCES.filter(item => referenceIds.includes(item.id));
  const source = [text.trim(), ...references.map(item => `[${item.kind}] ${item.label}\n${item.text}\n来源：${QUOTE_REFERENCE_URL}`)]
    .filter(Boolean).join('\n\n');
  const analyze = async (): Promise<void> => {
    if (!source.trim() || source.length > 24000) { setError('请提供24000字以内的报价资料'); return; }
    const abort = new AbortController(); control.current = abort;
    setBusy(true); onBusy(true); setError(''); setProgress(0);
    try {
      // Hydrated schema: quote-rule-import / textGenerate / stream;
      // input.required = sourceText:string, output = content:string (incremental). Client preview, save via workspace CRUD.
      const stream = capabilityClient.load('quote-rule-import').callStream('textGenerate', { sourceText: source });
      const raw = await collectCapabilityText(stream, 'content', abort.signal,
        value => setProgress(value.length), 90000, 16000, 30000);
      if (!abort.signal.aborted) {
        onPrepared(parseQuoteImport(raw, !text.trim() && references.length > 0), source,
          references.length ? `${sourceName} · 已选历史参考` : sourceName);
        setExpanded(false);
      }
    } catch (reason) {
      if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : 'AI整理失败，可重试或手动填写');
    } finally {
      if (!abort.signal.aborted) { setBusy(false); onBusy(false); }
    }
  };
  const cancel = (): void => { control.current?.abort(); setBusy(false); onBusy(false); };
  return <section className="rounded-xl border border-blue-100 bg-white p-5">
    <div className="flex items-start justify-between gap-3">
      <div><h3 className="flex items-center gap-2 font-semibold text-slate-900"><Sparkles className="size-4 text-blue-600" />用资料快速填写</h3>
        <p className="mt-1.5 text-sm text-slate-500">选一些参考，或提供自己的报价资料，AI帮你整理成可修改的草稿。</p></div>
      <div className="flex shrink-0 items-center gap-2">
        {expanded && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => upload.current?.click()}><Upload className="size-4" />上传文字资料</Button>}
        {rule && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setExpanded(value => !value)}>{expanded ? '收起' : '展开资料'}</Button>}
      </div>
      <input ref={upload} hidden type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv"
        aria-label="上传报价文字资料" disabled={busy} onChange={async event => {
          const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
          try { const content = await readQuoteTextFile(file); setText(content); setSourceName(file.name); setError(''); }
          catch (reason) { setError(reason instanceof Error ? reason.message : '文件读取失败'); }
        }} />
    </div>
    <div hidden={!expanded}>
    <div className="my-4 flex flex-wrap items-center gap-2">
      <select aria-label="选择历史参考" disabled={busy} value="" className="h-9 max-w-full rounded-md border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700"
        onChange={event => { const id = event.target.value; if (id && !referenceIds.includes(id)) setReferenceIds(current => [...current, id]); }}>
        <option value="">选择历史参考（可选）</option>
        <optgroup label="历史款式">{QUOTE_REFERENCES.filter(item => item.kind === '历史款式').map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</optgroup>
        <optgroup label="历史采购参考 · 非对外报价">{QUOTE_REFERENCES.filter(item => item.kind === '历史采购参考').map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</optgroup>
      </select>
      {references.map(item => <Button key={item.id} type="button" size="sm" variant="secondary" disabled={busy}
        aria-label={`移除参考${item.label}`} onClick={() => setReferenceIds(current => current.filter(id => id !== item.id))}>{item.label}<X className="size-3" /></Button>)}
    </div>
    <Textarea aria-label="报价原始资料" disabled={busy} rows={5} maxLength={24000} value={text}
      onChange={event => setText(event.target.value)} className="min-h-[120px] resize-y bg-slate-50/60 text-sm leading-6"
      placeholder="粘贴现有报价单、产品介绍或公司报价要求。可以用自己的话写，已知多少写多少。" />
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <p className="flex items-center gap-1.5 text-xs text-slate-400"><FileText className="size-3.5" />{sourceName === '手动输入' ? '支持 TXT / Markdown / CSV，也可直接粘贴文字' : sourceName}</p>
      <div className="flex items-center gap-2">{busy && <Button type="button" size="sm" variant="ghost" onClick={cancel}>取消</Button>}
        <Button type="button" disabled={busy || !source.trim()} onClick={() => void analyze()} className="bg-blue-600 text-white hover:bg-blue-700">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}{busy ? '正在整理…' : rule ? 'AI补充当前草稿' : 'AI生成报价草稿'}
        </Button></div>
    </div>
    {busy && <p role="status" className="mt-3 text-sm text-blue-600">正在提取产品、价格和交易条件{progress ? '，已收到分析内容' : ''}…</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    {references.length > 0 && <details className="mt-3 text-xs text-slate-500"><summary className="cursor-pointer">查看已选参考的来源与适用范围</summary>
      {references.map(item => <p key={item.id} className="mt-2 leading-5">{item.text}</p>)}
      <UniversalLink to={QUOTE_REFERENCE_URL} target="_blank" rel="noreferrer" className="mt-2 inline-block text-blue-600">查看历史资料来源</UniversalLink>
    </details>}
    </div>
  </section>;
}
