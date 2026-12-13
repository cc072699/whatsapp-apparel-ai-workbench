import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { captureHistory } from '@/api/captures';
import { Button } from '@/components/ui/button';
import { Markdown } from '@/components/ui/markdown';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { CAPTURE_STATUS_LABELS, SCENARIO_LABELS, type CaptureItem } from '@shared/api.interface';
import { retryTransientQuery } from '@/utils/api-error';

export function CaptureHistory({ item, onClose }: { item: CaptureItem; onClose: () => void }) {
  const query = useQuery({ queryKey: ['capture-history', item.id], queryFn: () => captureHistory(item.id), retry: retryTransientQuery });
  const [selectedId, setSelectedId] = useState(item.id);
  const selected: CaptureItem | undefined = query.data?.items.find((entry: CaptureItem) => entry.id === selectedId);
  return <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader><DialogTitle>{item.conversationName} · 版本记录</DialogTitle>
        <DialogDescription>最近 30 个版本。旧版快照保留，主列表只展示客户最新状态。</DialogDescription></DialogHeader>
      {query.error && <p role="alert" className="text-sm text-red-700">{query.error.message}</p>}
      <div className="flex flex-wrap gap-2">{query.data?.items.map((entry: CaptureItem) =>
        <Button key={entry.id} variant={selectedId === entry.id ? 'default' : 'outline'}
          onClick={() => setSelectedId(entry.id)}>
          {entry.revision ? `V${entry.revision}` : '旧版'} · {new Date(entry.capturedAt).toLocaleString('zh-CN')}
        </Button>)}</div>
      {selected && <div className="space-y-4 text-sm">
        <p className="text-slate-500">{SCENARIO_LABELS[selected.scenario]} · {CAPTURE_STATUS_LABELS[selected.status]}
          {' · '}新增收录 {selected.newCount} · 修改 {selected.editedCount} · 累计 {selected.messageCount}</p>
        <Markdown>{selected.summary || selected.errorMessage || '此版本没有完成的分析结果'}</Markdown>
        {selected.replyText && <div className="rounded-lg bg-blue-50 p-4"><p className="mb-2 font-medium">当时的建议回复</p>
          <p className="whitespace-pre-wrap leading-7">{selected.replyText}</p></div>}
        <details><summary className="cursor-pointer font-medium">查看该版本原文</summary>
          <pre className="mt-3 whitespace-pre-wrap break-words font-sans leading-7">{selected.rawText}</pre></details>
      </div>}
    </DialogContent>
  </Dialog>;
}
