import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import type { CaptureItem, MessageChange } from '@shared/api.interface';

export function CaptureSource({ item, onClose }: { item: CaptureItem; onClose: () => void }) {
  const [showChanges, setShowChanges] = useState(false);
  return <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader><DialogTitle>{item.conversationName} · 聊天记录</DialogTitle>
        <DialogDescription>累计收录 {item.messageCount} 条文本。本次新增 {item.newCount} 条、修改 {item.editedCount} 条。</DialogDescription></DialogHeader>
      <div className="flex gap-2"><Button variant={showChanges ? 'outline' : 'default'} onClick={() => setShowChanges(false)}>聊天原文</Button>
        <Button variant={showChanges ? 'default' : 'outline'} onClick={() => setShowChanges(true)}>本次变化</Button></div>
      {showChanges ? <div className="space-y-3 text-sm leading-7">
        {!item.changes.length && <p className="py-4 text-slate-500">本次没有新的文本变化，或仅调整了分析和回复偏好。</p>}
        {item.changes.map((change: MessageChange) => <div key={change.id} className="rounded-lg border border-slate-200 p-4">
          <p className="mb-1 text-xs text-slate-500">{change.kind === 'added' ? '新增收录' : '内容修改'} · {change.metadata}</p>
          {change.previousText && <p className="text-slate-400 line-through">{change.previousText}</p>}
          <p className="whitespace-pre-wrap">{change.text}</p></div>)}
      </div> : <pre className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-5 font-sans text-sm leading-8 text-slate-700">{item.rawText}</pre>}
    </DialogContent>
  </Dialog>;
}
