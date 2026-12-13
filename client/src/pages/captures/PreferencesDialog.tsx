import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { SALES_SCENARIOS, SCENARIO_LABELS, INDUSTRY_PROFILES, INDUSTRY_LABELS,
  REPLY_STYLES, REPLY_STYLE_LABELS, REPLY_LANGUAGES, REPLY_LANGUAGE_LABELS,
  type AnalysisRequest, type CaptureItem } from '@shared/api.interface';
import { KNOWLEDGE_SOURCES } from '@shared/sales-knowledge';
import { UniversalLink } from '@lark-apaas/client-toolkit/components/UniversalLink';

export function PreferencesDialog({ item, busy, onApply, onClose }: {
  item: CaptureItem; busy: boolean; onApply: (preferences: AnalysisRequest) => void; onClose: () => void;
}) {
  const [preferences, setPreferences] = useState<AnalysisRequest>({ scenario: item.scenario,
    industryProfile: item.industryProfile, replyStyle: item.replyStyle, replyLanguage: item.replyLanguage });
  return <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>分析与回复偏好</DialogTitle>
        <DialogDescription>按客户保存。新消息会沿用这些偏好，自动分析并拟写回复。</DialogDescription></DialogHeader>
      <div className="space-y-5 py-2">
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">回复风格</legend>
          <div className="flex flex-wrap gap-2">{REPLY_STYLES.map(value => <Button key={value}
            variant={preferences.replyStyle === value ? 'default' : 'outline'} aria-pressed={preferences.replyStyle === value}
            onClick={() => setPreferences({ ...preferences, replyStyle: value })}>{REPLY_STYLE_LABELS[value]}</Button>)}</div></fieldset>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">回复语言</legend>
          <div className="flex flex-wrap gap-2">{REPLY_LANGUAGES.map(value => <Button key={value}
            variant={preferences.replyLanguage === value ? 'default' : 'outline'} aria-pressed={preferences.replyLanguage === value}
            onClick={() => setPreferences({ ...preferences, replyLanguage: value })}>{REPLY_LANGUAGE_LABELS[value]}</Button>)}</div></fieldset>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">当前洽谈重点</legend>
          <div className="flex flex-wrap gap-2">{SALES_SCENARIOS.map(value => <Button key={value}
            variant={preferences.scenario === value ? 'default' : 'outline'} aria-pressed={preferences.scenario === value}
            onClick={() => setPreferences({ ...preferences, scenario: value })}>{SCENARIO_LABELS[value]}</Button>)}</div></fieldset>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">辅助知识</legend>
          <div className="flex flex-wrap gap-2">{INDUSTRY_PROFILES.map(value => <Button key={value}
            variant={preferences.industryProfile === value ? 'default' : 'outline'} aria-pressed={preferences.industryProfile === value}
            onClick={() => setPreferences({ ...preferences, industryProfile: value })}>{INDUSTRY_LABELS[value]}</Button>)}</div>
          <p className="text-xs leading-6 text-slate-500">自动匹配会在服装相关问题中使用产品知识。起订量、价格、交期仍以企业已确认的信息为准。</p></fieldset>
        <details className="rounded-lg bg-slate-50 p-3 text-xs leading-6 text-slate-500">
          <summary className="cursor-pointer">服装知识参考资料</summary>
          <p className="mt-2">核对面料规格、缩水与色牢度、起球、打样和大货、报价与交付条件，不套用通用MOQ或工期。</p>
          {KNOWLEDGE_SOURCES.map(source => <UniversalLink key={source.url} to={source.url} target="_blank" rel="noreferrer"
            className="block text-blue-700 hover:underline">{source.title}</UniversalLink>)}
        </details>
      </div>
      <Button disabled={busy} onClick={() => onApply(preferences)}>{busy ? '正在应用…' : '应用并生成'}</Button>
    </DialogContent>
  </Dialog>;
}
