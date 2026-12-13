import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Calculator, ClipboardCopy, FolderSync, Globe, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  BITABLE_SYNC_STATUS_LABELS,
  CUSTOMER_PRIORITIES,
  CUSTOMER_PRIORITY_LABELS,
  QUOTE_RECORD_STATUS_LABELS,
  TRADE_TERMS,
  type CaptureItem,
  type CustomerPriority,
  type CustomerRecord,
  type HistoricalQuote,
  type TradeTerm,
  type WorkspaceState,
} from '@shared/api.interface';
import { extractHeuristicCustomerProfile } from '@shared/sales-knowledge';

interface WorkbenchSideToolsProps {
  item: CaptureItem;
  workspace: WorkspaceState;
  extractingCustomer: boolean;
  savingCustomer: boolean;
  onExtractCustomer: (item: CaptureItem, existing?: CustomerRecord, syncToBitable?: boolean) => void;
  onUpsertCustomer: (customer: CustomerRecord, syncToBitable?: boolean) => void;
  onOpenModule: (moduleKey: 'customers' | 'quotes' | 'knowledge') => void;
  onInvestigateCustomer?: (customer: CustomerRecord) => void;
  onQuoteCustomer?: (customer: CustomerRecord) => void;
}

function formatDate(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

export const WorkbenchSideTools: React.FC<WorkbenchSideToolsProps> = ({
  item,
  workspace,
  extractingCustomer,
  savingCustomer,
  onExtractCustomer,
  onUpsertCustomer,
  onOpenModule,
  onInvestigateCustomer,
  onQuoteCustomer,
}) => {
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [notice, setNotice] = useState('');

  const existingCustomer: CustomerRecord | undefined = workspace.customers.find(
    (c) => c.conversationKey === item.conversationKey,
  );

  const [customerDraft, setCustomerDraft] = useState<CustomerRecord>(() =>
    existingCustomer ||
    extractHeuristicCustomerProfile(item.conversationKey, item.conversationName, [
      { id: 'raw', metadata: item.conversationName, text: item.rawText, direction: 'in' },
    ]),
  );

  useEffect(() => {
    const found = workspace.customers.find((c) => c.conversationKey === item.conversationKey);
    setCustomerDraft(
      found ||
        extractHeuristicCustomerProfile(item.conversationKey, item.conversationName, [
          { id: 'raw', metadata: item.conversationName, text: item.rawText, direction: 'in' },
        ]),
    );
    setNotice('');
  }, [item.conversationKey, item.rawText, workspace.customers]);

  const recentQuote: HistoricalQuote | undefined = [...workspace.historicalQuotes]
    .filter((quote) => quote.conversationKey === item.conversationKey)
    .sort((a, b) => Date.parse(b.quotedAt) - Date.parse(a.quotedAt))[0];

  const defaultNextAction = '确认目标价与贸易条款后，前往「商机与核价」生成正式报价';
  const nextActionValue = customerDraft.nextAction.includes('快速算价器')
    ? defaultNextAction
    : customerDraft.nextAction;

  const handleSaveCustomer = (syncToBitable: boolean): void => {
    onUpsertCustomer(
      {
        ...customerDraft,
        nextAction: nextActionValue,
        conversationKey: item.conversationKey,
        updatedAt: new Date().toISOString(),
      },
      syncToBitable,
    );
    setNotice(syncToBitable ? '已同步至飞书多维表' : '跟进信息已保存');
  };

  const handleCopyQuote = (): void => {
    if (!recentQuote) return;
    const text = recentQuote.quoteTextZh || recentQuote.quoteTextEn;
    if (!text) {
      setNotice('该报价没有可复制的报价话术');
      return;
    }
    void navigator.clipboard.writeText(text);
    setNotice('报价话术已复制');
  };

  return (
    <aside className="flex h-full flex-col gap-3 overflow-y-auto font-sans">
      {notice && (
        <div className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">
          {notice}
        </div>
      )}

      <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[13px] font-semibold text-slate-900">跟进与同步</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              customerDraft.bitableSyncStatus === 'synced'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            }`}
          >
            {BITABLE_SYNC_STATUS_LABELS[customerDraft.bitableSyncStatus]}
          </span>
        </div>

        <label className="mb-1 block text-[12px] text-slate-500">下一步动作</label>
        <Textarea
          rows={2}
          value={nextActionValue}
          onChange={(e) => setCustomerDraft({ ...customerDraft, nextAction: e.target.value })}
          placeholder="例如：确认目标价后安排色卡与样衣"
          className="min-h-16 resize-none border-slate-200 text-[13px] leading-5"
        />

        <div className="mt-2.5 flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={savingCustomer}
            onClick={() => handleSaveCustomer(false)}
            className="h-8 flex-1 text-[12px]"
          >
            保存
          </Button>
          <Button
            size="sm"
            disabled={savingCustomer}
            onClick={() => handleSaveCustomer(true)}
            className="h-8 flex-1 gap-1.5 bg-[#0a3a78] text-[12px] text-white hover:bg-[#082f63]"
          >
            {savingCustomer ? <Loader2 className="size-3.5 animate-spin" /> : <FolderSync className="size-3.5" />}
            同步多维表
          </Button>
        </div>

        {(onInvestigateCustomer || onQuoteCustomer) && (
          <div className="mt-2 flex gap-2 border-t border-slate-100 pt-2">
            {onInvestigateCustomer && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onInvestigateCustomer({ ...customerDraft, conversationKey: item.conversationKey })}
                className="h-7 flex-1 gap-1 text-[11px] text-slate-700"
              >
                <Globe className="size-3" />
                一键背调
              </Button>
            )}
            {onQuoteCustomer && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onQuoteCustomer({ ...customerDraft, conversationKey: item.conversationKey })}
                className="h-7 flex-1 gap-1 text-[11px] text-[#0a3a78]"
              >
                <Calculator className="size-3" />
                带参去核价
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[13px] font-semibold text-slate-900">最近报价</span>
          <button
            type="button"
            onClick={() => onOpenModule('quotes')}
            className="flex items-center gap-0.5 text-[12px] text-[#0a3a78] hover:underline"
          >
            去核价
            <ArrowUpRight className="size-3" />
          </button>
        </div>

        {recentQuote ? (
          <div className="space-y-2">
            <div className="text-[13px] font-medium text-slate-900">{recentQuote.productName}</div>
            <div className="grid grid-cols-2 gap-2 text-[12px] text-slate-500">
              <div>
                数量
                <div className="mt-0.5 font-mono text-[13px] text-slate-900">
                  {recentQuote.quantity.toLocaleString()} 件
                </div>
              </div>
              <div>
                单价
                <div className="mt-0.5 font-mono text-[13px] text-slate-900">
                  {recentQuote.currency} {recentQuote.unitPrice.toFixed(2)}
                </div>
              </div>
              <div>
                总额
                <div className="mt-0.5 font-mono text-[13px] text-slate-900">
                  {recentQuote.currency} {recentQuote.totalAmount.toLocaleString()}
                </div>
              </div>
              <div>
                状态
                <div className="mt-0.5 text-[13px] text-slate-900">
                  {QUOTE_RECORD_STATUS_LABELS[recentQuote.status]} · {formatDate(recentQuote.quotedAt)}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-md bg-slate-50 px-3 py-4 text-center text-[12px] text-slate-500">
            暂无报价记录
          </div>
        )}

        {recentQuote && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleCopyQuote}
            className="mt-3 h-8 w-full gap-1.5 text-[12px]"
          >
            <ClipboardCopy className="size-3.5" />
            复制报价话术
          </Button>
        )}
      </div>

      <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs">
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex w-full items-center justify-between text-[13px] font-medium text-slate-700 hover:text-slate-900"
        >
          <span>编辑客户资料</span>
          <span className="text-[11px] text-slate-400">{showAdvanced ? '收起' : '展开'}</span>
        </button>

        {showAdvanced && (
          <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
            <div>
              <label className="mb-1 block text-[12px] text-slate-500">公司名称</label>
              <Input
                value={customerDraft.company}
                onChange={(e) => setCustomerDraft({ ...customerDraft, company: e.target.value })}
                className="h-8 text-[13px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[12px] text-slate-500">国家/地区</label>
                <Input
                  value={customerDraft.country}
                  onChange={(e) => setCustomerDraft({ ...customerDraft, country: e.target.value })}
                  className="h-8 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] text-slate-500">优先级</label>
                <select
                  value={customerDraft.priority}
                  onChange={(e) =>
                    setCustomerDraft({ ...customerDraft, priority: e.target.value as CustomerPriority })
                  }
                  className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-[13px] text-slate-800"
                >
                  {CUSTOMER_PRIORITIES.map((priority) => (
                    <option key={priority} value={priority}>
                      {CUSTOMER_PRIORITY_LABELS[priority]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-slate-500">品类需求</label>
              <Input
                value={customerDraft.category}
                onChange={(e) => setCustomerDraft({ ...customerDraft, category: e.target.value })}
                className="h-8 text-[13px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[12px] text-slate-500">意向数量</label>
                <Input
                  type="number"
                  min={0}
                  value={customerDraft.targetQty}
                  onChange={(e) =>
                    setCustomerDraft({ ...customerDraft, targetQty: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="h-8 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] text-slate-500">目标价</label>
                <Input
                  value={customerDraft.targetPrice}
                  onChange={(e) => setCustomerDraft({ ...customerDraft, targetPrice: e.target.value })}
                  className="h-8 text-[13px]"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-slate-500">贸易条款</label>
              <select
                value={customerDraft.tradeTerm}
                onChange={(e) =>
                  setCustomerDraft({ ...customerDraft, tradeTerm: e.target.value as TradeTerm })
                }
                className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-[13px] text-slate-800"
              >
                {TRADE_TERMS.map((term) => (
                  <option key={term} value={term}>
                    {term}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-slate-500">规格备忘</label>
              <Textarea
                rows={2}
                value={customerDraft.specSummary}
                onChange={(e) => setCustomerDraft({ ...customerDraft, specSummary: e.target.value })}
                className="resize-none text-[13px] leading-5"
              />
            </div>

            <Button
              size="sm"
              variant="outline"
              disabled={extractingCustomer}
              onClick={() => onExtractCustomer(item, existingCustomer, false)}
              className="h-8 w-full text-[12px]"
            >
              {extractingCustomer ? <Loader2 className="size-3.5 animate-spin" /> : null}
              从聊天重新提取
            </Button>
          </div>
        )}
      </div>
    </aside>
  );
};
