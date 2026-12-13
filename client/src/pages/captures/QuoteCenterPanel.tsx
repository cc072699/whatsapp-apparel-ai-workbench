import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  FolderSync,
  Plus,
  Printer,
  Save,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  QUOTE_RECORD_STATUSES,
  QUOTE_RECORD_STATUS_LABELS,
  type BitableConnectionStatus,
  type BitableSyncResult,
  type CustomerRecord,
  type HistoricalQuote,
  type QuoteRecordStatus,
  type QuoteRule,
  type TradeTerm,
  type WorkspaceState,
} from '@shared/api.interface';
import { ERP_PACKING_META, PRODUCTION_APPAREL_QUOTE_RULES } from '@shared/erp-quote-rules';
import { calculateQuickQuote, matchQuoteRule } from '@shared/quote-calculator';
import { QuoteRuleEditor } from './QuoteRuleEditor';
import { toast } from 'sonner';

interface Props {
  workspace: WorkspaceState;
  saving: boolean;
  onSaveWorkspace: (next: WorkspaceState) => Promise<WorkspaceState>;
  bitableStatus?: BitableConnectionStatus;
  bitableSyncing?: boolean;
  onSyncQuotes?: (ids?: string[]) => Promise<BitableSyncResult>;
  onSaveQuoteRecord: (quote: HistoricalQuote, syncToBitable?: boolean) => void;
  initialCustomer?: CustomerRecord | null;
}

type ErpTab = 'costing' | 'rules' | 'ledger';

const TRADE_TERMS: TradeTerm[] = ['EXW', 'FOB', 'CIF', 'DDP'];

export const QuoteCenterPanel: React.FC<Props> = ({
  workspace,
  saving,
  onSaveWorkspace,
  bitableStatus,
  bitableSyncing,
  onSyncQuotes,
  onSaveQuoteRecord,
  initialCustomer,
}) => {
  const [tab, setTab] = useState<ErpTab>('costing');

  const activeRules = useMemo(() => {
    const customLive = (workspace.quoteRules || []).filter((r) => !r.isDemo);
    return customLive.length >= PRODUCTION_APPAREL_QUOTE_RULES.length
      ? customLive
      : [
          ...customLive,
          ...PRODUCTION_APPAREL_QUOTE_RULES.filter((def) => !customLive.some((c) => c.id === def.id)),
        ];
  }, [workspace.quoteRules]);

  const [selectedRuleId, setSelectedRuleId] = useState<string>(activeRules[0]?.id || '');
  const [customerName, setCustomerName] = useState<string>('');
  const [companyName, setCompanyName] = useState<string>('');
  const [conversationKey, setConversationKey] = useState<string>('');
  const [quoteNo, setQuoteNo] = useState<string>(() => {
    const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `PI-${d}-${String((workspace.historicalQuotes?.length || 0) + 1).padStart(2, '0')}`;
  });
  const [quantity, setQuantity] = useState<number>(300);
  const [tradeTerm, setTradeTerm] = useState<TradeTerm>('FOB');
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [fxRate, setFxRate] = useState<number>(7.22);
  const [customFactoryCostCny, setCustomFactoryCostCny] = useState<string>('');
  const [exporterHeader, setExporterHeader] = useState<string>(
    'HUILI APPAREL OEM/ODM MANUFACTURING CO., LTD. · Shenzhen / Dongguan, China',
  );
  const [copied, setCopied] = useState<string>('');
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [editingRule, setEditingRule] = useState<QuoteRule | null>(null);

  // 接收来自销售工作台 / 客户台账的一键带参跳转
  useEffect(() => {
    if (!initialCustomer) return;
    setTab('costing');
    setCustomerName(initialCustomer.customerName || '');
    setCompanyName(
      initialCustomer.company && initialCustomer.company !== '待确认' ? initialCustomer.company : '',
    );
    setConversationKey(initialCustomer.conversationKey || '');
    if (initialCustomer.targetQty && initialCustomer.targetQty > 0) {
      setQuantity(initialCustomer.targetQty);
    }
    if (initialCustomer.tradeTerm) {
      setTradeTerm(initialCustomer.tradeTerm);
    }
    const matched = matchQuoteRule(
      activeRules,
      `${initialCustomer.category} ${initialCustomer.specSummary} ${initialCustomer.coreDemand}`,
      initialCustomer.category,
    );
    if (matched) {
      setSelectedRuleId(matched.id);
      setAddonIds([]);
    }
  }, [initialCustomer, activeRules]);

  const selectedRule = activeRules.find((r) => r.id === selectedRuleId) || activeRules[0];
  const packingMeta = selectedRule
    ? ERP_PACKING_META[selectedRule.categoryCode] || {
        hsCode: '6110.2000',
        unitWeightKg: 0.45,
        pcsPerCarton: 30,
        cartonCbm: 0.068,
        cartonSizeCm: '58×38×31',
        refFactoryCostCny: 55,
      }
    : null;

  // 切换规则时自动填入该款式的工贸标准底价，支持人工覆盖试算毛利
  useEffect(() => {
    if (packingMeta) {
      setCustomFactoryCostCny(String(packingMeta.refFactoryCostCny));
    }
  }, [selectedRule?.id]);

  const calc = useMemo(() => {
    if (!selectedRule) return null;
    return calculateQuickQuote(
      selectedRule,
      Number(quantity) || 0,
      tradeTerm,
      addonIds,
      customerName || companyName || 'Valued Buyer',
    );
  }, [selectedRule, quantity, tradeTerm, addonIds, customerName, companyName]);

  // 工贸成本与毛利率反推 + 出口装箱测算
  const marginAndPacking = useMemo(() => {
    if (!calc || !selectedRule || !packingMeta || calc.quantity <= 0) return null;
    const baseFactoryCny = Number(customFactoryCostCny) || packingMeta.refFactoryCostCny;
    // 工艺加项按 68% 成本系数折入工厂端成本
    const addonCostCny = calc.addonDelta * fxRate * 0.68;
    const unitCostCny = baseFactoryCny + addonCostCny;
    const exwOrFobRevenueCny = (calc.unitPrice - Math.max(0, calc.tradeDelta - 0.55)) * fxRate;
    const unitProfitCny = exwOrFobRevenueCny - unitCostCny;
    const grossMarginPct = exwOrFobRevenueCny > 0 ? (unitProfitCny / exwOrFobRevenueCny) * 100 : 0;
    const totalProfitCny = unitProfitCny * calc.quantity;

    const cartons = Math.max(1, Math.ceil(calc.quantity / packingMeta.pcsPerCarton));
    const netWeightKg = calc.quantity * packingMeta.unitWeightKg;
    const grossWeightKg = netWeightKg + cartons * 1.15;
    const totalCbm = cartons * packingMeta.cartonCbm;

    return {
      unitCostCny,
      unitProfitCny,
      totalProfitCny,
      grossMarginPct,
      lowMargin: grossMarginPct < 18,
      hsCode: packingMeta.hsCode,
      pcsPerCarton: packingMeta.pcsPerCarton,
      cartonSizeCm: packingMeta.cartonSizeCm,
      cartons,
      netWeightKg,
      grossWeightKg,
      totalCbm,
    };
  }, [calc, selectedRule, packingMeta, customFactoryCostCny, fxRate]);

  const tierMatrix = useMemo(() => {
    if (!selectedRule) return [];
    const tierMins = selectedRule.tiers.map((t) => t.minQty);
    const qtys = [...new Set([...tierMins, Number(quantity) || selectedRule.moq])].sort((a, b) => a - b);
    return qtys.map((q) =>
      calculateQuickQuote(selectedRule, q, tradeTerm, addonIds, customerName || 'Buyer'),
    );
  }, [selectedRule, quantity, tradeTerm, addonIds, customerName]);

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    toast.success('报价话术已复制到剪贴板');
    setTimeout(() => setCopied(''), 1500);
  };

  const handleSaveQuote = (syncToBitable = false) => {
    if (!calc || !calc.canQuote || !selectedRule) {
      toast.error('当前核算存在拦截项，无法生成正式报价单');
      return;
    }
    const code = quoteNo.trim() || `PI-${Date.now().toString().slice(-6)}`;
    const nowIso = new Date().toISOString();
    const specParts = [
      selectedRule.categoryCode,
      calc.selectedAddonLabels.length ? calc.selectedAddonLabels.join(' + ') : '基础大货标准工艺',
      marginAndPacking ? `预估 ${marginAndPacking.cartons} 箱 / ${marginAndPacking.totalCbm.toFixed(2)} CBM` : '',
    ].filter(Boolean);

    const record: HistoricalQuote = {
      id: code,
      conversationKey: conversationKey || '',
      customerName: customerName.trim() || companyName.trim() || '外贸询盘客户',
      company: companyName.trim(),
      ruleId: selectedRule.id,
      productName: selectedRule.name,
      specDetail: specParts.join(' · '),
      quantity: calc.quantity,
      currency: selectedRule.currency,
      unitPrice: calc.unitPrice,
      totalAmount: calc.totalAmount,
      tradeTerm,
      sampleFee: selectedRule.sampleFee ?? 0,
      leadTimeDays: calc.leadTimeDays ?? 20,
      paymentTerm: selectedRule.paymentTerm || '30% T/T deposit, 70% before shipment',
      status: 'sent',
      quoteTextZh: calc.quoteTextZh,
      quoteTextEn: calc.quoteTextEn,
      quotedAt: nowIso,
      remarks: `整单开版费 ${selectedRule.currency} ${calc.orderFee.toFixed(2)}${
        marginAndPacking ? ` · 核算毛利率 ${marginAndPacking.grossMarginPct.toFixed(1)}% · HS ${marginAndPacking.hsCode}` : ''
      }`,
      bitableSyncStatus: 'unsynced',
      bitableRecordId: '',
      lastSyncedAt: '',
      lastSyncError: '',
    };
    onSaveQuoteRecord(record, syncToBitable);
    const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    setQuoteNo(`PI-${d}-${String((workspace.historicalQuotes?.length || 0) + 2).padStart(2, '0')}`);
    toast.success(
      syncToBitable
        ? `报价单 ${code} 已归档并同步至飞书多维表`
        : `报价单 ${code} 已写入 ERP 报价单台账`,
    );
  };

  const handleUpdateQuoteStatus = async (quoteId: string, nextStatus: QuoteRecordStatus) => {
    const nextList = (workspace.historicalQuotes || []).map((q) =>
      q.id === quoteId
        ? {
            ...q,
            status: nextStatus,
            bitableSyncStatus: q.bitableSyncStatus === 'synced' ? ('updated' as const) : q.bitableSyncStatus,
          }
        : q,
    );
    await onSaveWorkspace({
      ...workspace,
      historicalQuotes: nextList,
      updatedAt: new Date().toISOString(),
    });
    toast.success(`报价单 ${quoteId} 状态已更新为「${QUOTE_RECORD_STATUS_LABELS[nextStatus]}」`);
  };

  const handleExportQuotesCsv = () => {
    const list = workspace.historicalQuotes || [];
    const headers = [
      '报价单号', '客户名称', '公司/品牌', '款式名称', '规格与装箱', '数量(pcs)',
      '币种', '单价', '总金额', '贸易条款', '样衣费', '交期(天)', '状态', '多维表同步', '报价时间', '备注',
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = list.map((q) =>
      [
        q.id, q.customerName, q.company, q.productName, q.specDetail, q.quantity,
        q.currency, q.unitPrice.toFixed(2), q.totalAmount.toFixed(2), q.tradeTerm,
        q.sampleFee, q.leadTimeDays, QUOTE_RECORD_STATUS_LABELS[q.status],
        q.bitableSyncStatus, q.quotedAt, q.remarks,
      ]
        .map(esc)
        .join(','),
    );
    const csv = `\uFEFF${headers.map(esc).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `erp-quotations-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`已导出 ${list.length} 条报价单 CSV`);
  };

  const handleSaveEditedRule = async (nextRule: QuoteRule) => {
    const exists = activeRules.some((r) => r.id === nextRule.id);
    const nextRules = exists
      ? activeRules.map((r) => (r.id === nextRule.id ? { ...nextRule, isDemo: false } : r))
      : [{ ...nextRule, isDemo: false }, ...activeRules];
    await onSaveWorkspace({
      ...workspace,
      knowledgeMode: 'enterprise',
      quoteRules: nextRules,
      updatedAt: new Date().toISOString(),
    });
    setSelectedRuleId(nextRule.id);
    setEditingRule(null);
    toast.success(`核价规则 [${nextRule.categoryCode}] 已保存生效`);
  };

  const handleInitProductionRules = async () => {
    await onSaveWorkspace({
      ...workspace,
      knowledgeMode: 'enterprise',
      quoteRules: PRODUCTION_APPAREL_QUOTE_RULES,
      updatedAt: new Date().toISOString(),
    });
    toast.success(`已将 ${PRODUCTION_APPAREL_QUOTE_RULES.length} 套标准外贸服装 ERP 核价主数据固化至数据库`);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#f4f6f9]">
      {/* ERP Compact Tab Bar */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-1">
          {[
            { id: 'costing', label: '1. ERP 核价与毛利测算' },
            { id: 'rules', label: `2. 核价规则主数据 (${activeRules.length})` },
            { id: 'ledger', label: `3. 报价单台账 (${(workspace.historicalQuotes || []).length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as ErpTab)}
              className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                tab === t.id
                  ? 'border-[#0a3a78] text-[#0a3a78]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span>结汇参考汇率 USD/CNY:</span>
          <Input
            type="number"
            step="0.01"
            value={fxRate}
            onChange={(e) => setFxRate(Number(e.target.value) || 7.2)}
            className="h-7 w-20 font-mono text-xs"
          />
        </div>
      </div>

      {/* TAB 1: ERP Costing Sheet */}
      {tab === 'costing' && selectedRule && calc && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden p-3 lg:grid-cols-12">
          {/* Left: Structured ERP Input Form */}
          <div className="flex flex-col gap-3 overflow-y-auto rounded border border-slate-200 bg-white p-4 text-xs lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-[13px] font-bold text-slate-900">报价单与成本核算参数</span>
              {conversationKey && (
                <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-[#0a3a78]">
                  已关联当前客户会话
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600">形式发票号 (PI No.)</label>
                <Input value={quoteNo} onChange={(e) => setQuoteNo(e.target.value)} className="h-8 font-mono text-xs" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">买方联系人</label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="联系人姓名"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">买方公司 / 品牌</label>
                <Input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="品牌或公司名"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">款式核价主数据 (BOM / Price List)</label>
              <select
                value={selectedRule.id}
                onChange={(e) => {
                  setSelectedRuleId(e.target.value);
                  setAddonIds([]);
                }}
                className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
              >
                {activeRules.map((r) => (
                  <option key={r.id} value={r.id}>
                    [{r.categoryCode}] {r.name} (MOQ {r.moq})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600">
                  订单数量 ({selectedRule.unit}) · MOQ {selectedRule.moq}
                </label>
                <Input
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">工贸底价 (CNY/件)</label>
                <Input
                  type="number"
                  step="0.5"
                  value={customFactoryCostCny}
                  onChange={(e) => setCustomFactoryCostCny(e.target.value)}
                  className="h-8 font-mono text-xs"
                  title="用于内部毛利率反推风控，不对外展示在客户 PI 中"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">贸易条款 (Incoterm)</label>
                <div className="grid grid-cols-4 gap-1">
                  {TRADE_TERMS.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => setTradeTerm(term)}
                      className={`h-8 rounded border font-mono text-[11px] font-semibold ${
                        tradeTerm === term
                          ? 'border-[#0a3a78] bg-[#0a3a78] text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Craft & One-time Setup Add-ons */}
            <div className="space-y-1.5 border-t border-slate-100 pt-2.5">
              <div className="font-semibold text-slate-700">工艺加价（按件）与开版/治具费（整单只收1次）</div>
              <div className="divide-y divide-slate-100 rounded border border-slate-200">
                {selectedRule.addons.map((addon) => {
                  const checked = addonIds.includes(addon.id);
                  return (
                    <label
                      key={addon.id}
                      className={`flex cursor-pointer items-center justify-between px-2.5 py-1.5 text-xs ${
                        checked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAddonIds((prev) =>
                              checked ? prev.filter((x) => x !== addon.id) : [...prev, addon.id],
                            )
                          }
                        />
                        <span className="font-medium text-slate-800">{addon.label}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] ${
                            addon.pricingBasis === 'perOrder'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {addon.pricingBasis === 'perOrder' ? '整单(1次)' : '单件'}
                        </span>
                      </span>
                      <span className="font-mono font-semibold text-slate-900">
                        +{selectedRule.currency} {(addon.priceDelta ?? 0).toFixed(2)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="mt-auto flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <Button
                size="sm"
                disabled={!calc.canQuote || saving}
                onClick={() => handleSaveQuote(false)}
                className="bg-[#0a3a78] text-white hover:bg-[#082f63]"
              >
                <Save className="mr-1.5 size-3.5" /> 写入报价单台账
              </Button>
              {bitableStatus?.quotesReady && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!calc.canQuote || saving || bitableSyncing}
                  onClick={() => handleSaveQuote(true)}
                >
                  <FolderSync className="mr-1.5 size-3.5" /> 写入并同步多维表
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={!calc.canQuote}
                onClick={() => void copyText('en', calc.quoteTextEn)}
              >
                {copied === 'en' ? (
                  <Check className="mr-1.5 size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="mr-1.5 size-3.5" />
                )}
                复制英文报价
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!calc.canQuote}
                onClick={() => void copyText('zh', calc.quoteTextZh)}
              >
                {copied === 'zh' ? (
                  <Check className="mr-1.5 size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="mr-1.5 size-3.5" />
                )}
                复制中文报价
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!calc.canQuote}
                onClick={() => setShowPrintModal(true)}
              >
                <Printer className="mr-1.5 size-3.5" /> 打印 Formal PI
              </Button>
            </div>
          </div>

          {/* Right: Rigorous ERP Breakdown Table + Margin & Packing + Tier Matrix */}
          <div className="flex flex-col gap-3 overflow-y-auto rounded border border-slate-200 bg-white p-4 text-xs lg:col-span-7">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-[13px] font-bold text-slate-900">ERP 核价明细与出口装箱测算（100% 确定性计算）</span>
              <span className="font-mono text-[11px] text-slate-500">
                {selectedRule.categoryCode} · HS {marginAndPacking?.hsCode} · {tradeTerm} · {selectedRule.currency}
              </span>
            </div>

            {!calc.canQuote ? (
              <div className="rounded border border-red-200 bg-red-50 p-3 text-red-800">
                <div className="font-bold">核价规则拦截（禁止对外发出报价）：</div>
                <ul className="mt-1 list-disc pl-4">
                  {calc.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <>
                <table className="w-full border-collapse border border-slate-200 text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-left text-slate-700">
                      <th className="border border-slate-200 px-3 py-1.5">核算项</th>
                      <th className="border border-slate-200 px-3 py-1.5">计费口径</th>
                      <th className="border border-slate-200 px-3 py-1.5 text-right">金额 ({selectedRule.currency})</th>
                      <th className="border border-slate-200 px-3 py-1.5 text-right">折合人民币 (CNY)</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    <tr>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">
                        阶梯基准单价 (≥{calc.matchedTierMinQty} {selectedRule.unit})
                      </td>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">按件</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">{calc.baseTierPrice.toFixed(2)}</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">
                        ¥{(calc.baseTierPrice * fxRate).toFixed(2)}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">单件工艺/辅料加价</td>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">按件</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">{calc.addonDelta.toFixed(2)}</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">
                        ¥{(calc.addonDelta * fxRate).toFixed(2)}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">贸易条款加价 ({tradeTerm})</td>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">按件</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">{calc.tradeDelta.toFixed(2)}</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">
                        ¥{(calc.tradeDelta * fxRate).toFixed(2)}
                      </td>
                    </tr>
                    {calc.surcharge > 0 && (
                      <tr className="bg-amber-50/60">
                        <td className="border border-slate-200 px-3 py-1.5 font-sans text-amber-900">
                          低于 MOQ 小单附加费
                        </td>
                        <td className="border border-slate-200 px-3 py-1.5 font-sans">按件</td>
                        <td className="border border-slate-200 px-3 py-1.5 text-right text-amber-900">
                          {calc.surcharge.toFixed(2)}
                        </td>
                        <td className="border border-slate-200 px-3 py-1.5 text-right text-amber-900">
                          ¥{(calc.surcharge * fxRate).toFixed(2)}
                        </td>
                      </tr>
                    )}
                    <tr className="bg-slate-50 font-semibold">
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">
                        货品结算单价 × {calc.quantity} {selectedRule.unit}
                      </td>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">
                        {calc.unitPrice.toFixed(2)} × {calc.quantity}
                      </td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">{calc.goodsAmount.toFixed(2)}</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">
                        ¥{(calc.goodsAmount * fxRate).toFixed(2)}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans">整单固定费（开版/制版/模具）</td>
                      <td className="border border-slate-200 px-3 py-1.5 font-sans text-amber-800">整单仅收 1 次</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">{calc.orderFee.toFixed(2)}</td>
                      <td className="border border-slate-200 px-3 py-1.5 text-right">
                        ¥{(calc.orderFee * fxRate).toFixed(2)}
                      </td>
                    </tr>
                    <tr className="bg-[#0a3a78] font-bold text-white">
                      <td className="border border-[#0a3a78] px-3 py-2 font-sans">报价总额 (GRAND TOTAL)</td>
                      <td className="border border-[#0a3a78] px-3 py-2 font-sans">
                        综合摊薄单价 {(calc.totalAmount / calc.quantity).toFixed(2)}/{selectedRule.unit}
                      </td>
                      <td className="border border-[#0a3a78] px-3 py-2 text-right">
                        {selectedRule.currency} {calc.totalAmount.toFixed(2)}
                      </td>
                      <td className="border border-[#0a3a78] px-3 py-2 text-right">
                        ¥{(calc.totalAmount * fxRate).toFixed(2)}
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* Internal Gross Margin & Export Packing Strip */}
                {marginAndPacking && (
                  <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                    <div
                      className={`rounded border px-2.5 py-2 ${
                        marginAndPacking.lowMargin
                          ? 'border-red-200 bg-red-50/70'
                          : 'border-slate-200 bg-slate-50/80'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>内部测算毛利率</span>
                        {marginAndPacking.lowMargin && <AlertTriangle className="size-3.5 text-red-600" />}
                      </div>
                      <div
                        className={`mt-0.5 font-mono text-sm font-bold ${
                          marginAndPacking.lowMargin ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {marginAndPacking.grossMarginPct.toFixed(1)}%
                      </div>
                      <div className="text-[10px] text-slate-500">
                        单件成本 ¥{marginAndPacking.unitCostCny.toFixed(1)}
                      </div>
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50/80 px-2.5 py-2">
                      <div className="text-[11px] text-slate-500">预估整单毛利额</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                        ¥{marginAndPacking.totalProfitCny.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        约 USD {(marginAndPacking.totalProfitCny / fxRate).toFixed(0)}
                      </div>
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50/80 px-2.5 py-2">
                      <div className="text-[11px] text-slate-500">出口装箱与毛重</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                        {marginAndPacking.cartons} 箱 · {marginAndPacking.grossWeightKg.toFixed(1)} kg
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {marginAndPacking.pcsPerCarton} 件/箱 ({marginAndPacking.cartonSizeCm}cm)
                      </div>
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50/80 px-2.5 py-2">
                      <div className="text-[11px] text-slate-500">海空运总体积 / HS编码</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                        {marginAndPacking.totalCbm.toFixed(2)} CBM
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">HS {marginAndPacking.hsCode}</div>
                    </div>
                  </div>
                )}

                {/* Multi-tier comparison */}
                <div>
                  <div className="mb-1.5 font-semibold text-slate-700">
                    阶梯数量报价对照表（同工艺 · {tradeTerm}）
                  </div>
                  <table className="w-full border-collapse border border-slate-200 font-mono text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-left font-sans text-slate-600">
                        <th className="border border-slate-200 px-2.5 py-1.5">数量</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-right">货品单价</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-right">整单费</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-right">报价总额</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-right">摊薄单价</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-right">大货交期</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tierMatrix.map((row) => (
                        <tr
                          key={row.quantity}
                          className={row.quantity === calc.quantity ? 'bg-blue-50 font-semibold' : ''}
                        >
                          <td className="border border-slate-200 px-2.5 py-1.5">{row.quantity} pcs</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right">
                            {row.canQuote ? `${selectedRule.currency} ${row.unitPrice.toFixed(2)}` : '低于MOQ拦截'}
                          </td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right">
                            {row.canQuote ? row.orderFee.toFixed(2) : '-'}
                          </td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right">
                            {row.canQuote ? `${selectedRule.currency} ${row.totalAmount.toFixed(2)}` : '-'}
                          </td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right">
                            {row.canQuote ? (row.totalAmount / row.quantity).toFixed(2) : '-'}
                          </td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right font-sans">
                            {row.leadTimeDays ? `${row.leadTimeDays} 天` : '待确认'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Standard Commercial Terms */}
                <div className="rounded border border-slate-200 bg-slate-50 p-2.5 text-[11px] leading-5 text-slate-700">
                  <div>
                    <strong>样衣条款：</strong>
                    {selectedRule.sampleFee === null
                      ? '待确认（未确认 ≠ 免费）'
                      : `${selectedRule.currency} ${selectedRule.sampleFee} · ${selectedRule.samplePolicy}`}
                    （打样周期 {selectedRule.sampleLeadDays ?? '待确认'} 天）
                  </div>
                  <div>
                    <strong>付款与交期：</strong>
                    {selectedRule.paymentTerm} ｜ 有效期 {selectedRule.validityDays} 天 ｜{' '}
                    {selectedRule.leadTimeNote}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ERP Master Quote Rules Table + Live Rule Editor */}
      {tab === 'rules' && (
        <div className="flex-1 overflow-y-auto p-3">
          {editingRule ? (
            <div className="rounded border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="text-[13px] font-bold text-slate-900">
                  编辑核价规则主数据 · [{editingRule.categoryCode}] {editingRule.name}
                </div>
                <Button size="sm" variant="ghost" onClick={() => setEditingRule(null)}>
                  返回列表
                </Button>
              </div>
              <QuoteRuleEditor
                rule={editingRule}
                saving={saving}
                onSave={(updated) => void handleSaveEditedRule(updated)}
                onCancel={() => setEditingRule(null)}
              />
            </div>
          ) : (
            <div className="rounded border border-slate-200 bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-bold text-slate-900">
                    核价规则主数据表（ERP Master Price List · {activeRules.length} 套）
                  </div>
                  <div className="text-xs text-slate-500">
                    所有阶梯价、起订量、整单开版费均受此主数据约束，同步供销售工作台 AI 与 WhatsApp 插件快速核价调用
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setEditingRule({
                        ...PRODUCTION_APPAREL_QUOTE_RULES[0],
                        id: `erp-custom-${Date.now()}`,
                        categoryCode: `OEM-NEW-${String(activeRules.length + 1).padStart(2, '0')}`,
                        name: '新增外贸服装定制款式规则',
                        isDemo: false,
                      })
                    }
                  >
                    <Plus className="mr-1.5 size-3.5" /> 新增款式规则
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void handleInitProductionRules()}
                  >
                    重置/补齐 16 套标准规则库
                  </Button>
                </div>
              </div>
              <table className="w-full border-collapse border border-slate-200 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-left text-slate-700">
                    <th className="border border-slate-200 px-3 py-2">BOM 编码</th>
                    <th className="border border-slate-200 px-3 py-2">款式规则名称</th>
                    <th className="border border-slate-200 px-3 py-2">MOQ / 低量策略</th>
                    <th className="border border-slate-200 px-3 py-2">
                      阶梯底价 ({activeRules[0]?.currency || 'USD'})
                    </th>
                    <th className="border border-slate-200 px-3 py-2">样衣费</th>
                    <th className="border border-slate-200 px-3 py-2 text-center">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRules.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-3 py-2 font-mono text-slate-700">
                        {r.categoryCode}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 font-semibold text-slate-900">
                        {r.name}
                      </td>
                      <td className="border border-slate-200 px-3 py-2">
                        {r.moq} {r.unit} (
                        {r.belowMoqPolicy === 'block'
                          ? '严禁低量'
                          : r.belowMoqPolicy === 'surcharge'
                            ? `+${r.belowMoqSurcharge}附加`
                            : '人工确认'}
                        )
                      </td>
                      <td className="border border-slate-200 px-3 py-2 font-mono">
                        {r.tiers.map((t) => `≥${t.minQty}:${t.unitPrice}`).join(' | ')}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 font-mono">
                        {r.sampleFee === null ? '待确认(≠免费)' : `${r.currency} ${r.sampleFee}`}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRuleId(r.id);
                              setTab('costing');
                            }}
                            className="text-xs font-medium text-[#0a3a78] hover:underline"
                          >
                            去试算
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRule(r)}
                            className="inline-flex items-center gap-0.5 text-xs text-slate-600 hover:text-slate-900"
                          >
                            <Edit3 className="size-3" /> 编辑
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ERP Quote Ledger */}
      {tab === 'ledger' && (
        <div className="flex-1 overflow-y-auto p-3">
          <div className="rounded border border-slate-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-bold text-slate-900">正式报价单台账（无演示假数据）</div>
                <div className="text-xs text-slate-500">
                  记录每一笔真实外贸报价单的状态流转，支持一键同步至飞书多维表「报价单台账」或导出 Excel CSV
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!(workspace.historicalQuotes || []).length}
                  onClick={handleExportQuotesCsv}
                  className="h-8 text-xs"
                >
                  <Download className="mr-1.5 size-3.5" /> 导出 CSV
                </Button>
                {onSyncQuotes && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      !(workspace.historicalQuotes || []).length ||
                      !bitableStatus?.quotesReady ||
                      bitableSyncing
                    }
                    onClick={async () => {
                      const res = await onSyncQuotes();
                      if (res.failed > 0) {
                        toast.error(`同步失败：${res.errors[0]?.message || res.failed}`);
                      } else {
                        toast.success(`已同步 ${res.synced} 条报价单至飞书多维表`);
                      }
                    }}
                    className="h-8 text-xs"
                  >
                    <FolderSync className="mr-1.5 size-3.5" />
                    {bitableSyncing ? '同步中...' : '同步报价单至多维表'}
                  </Button>
                )}
              </div>
            </div>
            {!(workspace.historicalQuotes || []).length ? (
              <div className="py-12 text-center text-xs text-slate-400">
                当前报价单台账为空（已清理所有演示数据）。在「1. ERP 核价与毛利测算」完成试算后点击「写入报价单台账」即可归档。
              </div>
            ) : (
              <table className="w-full border-collapse border border-slate-200 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-left text-slate-700">
                    <th className="border border-slate-200 px-3 py-2">形式发票号</th>
                    <th className="border border-slate-200 px-3 py-2">客户 / 公司</th>
                    <th className="border border-slate-200 px-3 py-2">款式与工艺装箱</th>
                    <th className="border border-slate-200 px-3 py-2 text-right">数量</th>
                    <th className="border border-slate-200 px-3 py-2">条款</th>
                    <th className="border border-slate-200 px-3 py-2 text-right">单价</th>
                    <th className="border border-slate-200 px-3 py-2 text-right">总金额</th>
                    <th className="border border-slate-200 px-3 py-2">跟进状态</th>
                    <th className="border border-slate-200 px-3 py-2">飞书同步</th>
                    <th className="border border-slate-200 px-3 py-2">日期</th>
                  </tr>
                </thead>
                <tbody>
                  {(workspace.historicalQuotes || []).map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-3 py-2 font-mono font-semibold text-slate-900">
                        {q.id}
                      </td>
                      <td className="border border-slate-200 px-3 py-2">
                        <div className="font-medium text-slate-900">{q.customerName}</div>
                        {q.company && <div className="text-[11px] text-slate-500">{q.company}</div>}
                      </td>
                      <td className="border border-slate-200 px-3 py-2">
                        <div className="font-medium text-slate-800">{q.productName}</div>
                        <div className="text-[11px] text-slate-500">{q.specDetail}</div>
                      </td>
                      <td className="border border-slate-200 px-3 py-2 text-right font-mono">
                        {q.quantity.toLocaleString()}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 font-mono">{q.tradeTerm}</td>
                      <td className="border border-slate-200 px-3 py-2 text-right font-mono">
                        {q.currency} {Number(q.unitPrice || 0).toFixed(2)}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 text-right font-mono font-semibold text-slate-900">
                        {q.currency} {Number(q.totalAmount || 0).toFixed(2)}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5">
                        <select
                          value={q.status}
                          onChange={(e) =>
                            void handleUpdateQuoteStatus(q.id, e.target.value as QuoteRecordStatus)
                          }
                          className="h-7 rounded border border-slate-200 bg-white px-1.5 text-xs"
                        >
                          {QUOTE_RECORD_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {QUOTE_RECORD_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="border border-slate-200 px-3 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            q.bitableSyncStatus === 'synced'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {q.bitableSyncStatus === 'synced' ? '已同步' : '未同步'}
                        </span>
                      </td>
                      <td className="border border-slate-200 px-3 py-2 font-mono text-slate-500">
                        {q.quotedAt ? new Date(q.quotedAt).toLocaleDateString('zh-CN') : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Printable A4 Formal Proforma Invoice (PI) Modal */}
      {showPrintModal && calc && calc.canQuote && selectedRule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:static print:bg-white print:p-0">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg bg-white shadow-2xl print:max-h-none print:shadow-none">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 print:hidden">
              <div className="flex items-center gap-3">
                <span className="text-sm font-bold text-slate-900">
                  外贸标准形式发票 / PROFORMA INVOICE (A4 打印版)
                </span>
                <Input
                  value={exporterHeader}
                  onChange={(e) => setExporterHeader(e.target.value)}
                  className="h-7 w-80 text-xs"
                  placeholder="自定义出口商英文抬头"
                />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => window.print()} className="bg-[#0a3a78] text-white">
                  <Printer className="mr-1.5 size-3.5" /> 打印 / 导出 PDF
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setShowPrintModal(false)}>
                  <X className="size-4" />
                </Button>
              </div>
            </div>

            <div className="space-y-5 p-8 text-xs text-slate-900">
              <div className="flex items-start justify-between border-b-2 border-slate-900 pb-4">
                <div>
                  <div className="text-xl font-black tracking-tight">PROFORMA INVOICE</div>
                  <div className="mt-1 font-semibold text-slate-700">{exporterHeader}</div>
                  <div className="text-[11px] text-slate-500">
                    Export Apparel OEM/ODM Division · Direct Factory Quotation
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] leading-5">
                  <div>
                    <strong>PI No.:</strong> {quoteNo}
                  </div>
                  <div>
                    <strong>Issue Date:</strong> {new Date().toISOString().slice(0, 10)}
                  </div>
                  <div>
                    <strong>Validity:</strong> {selectedRule.validityDays} Days
                  </div>
                  <div>
                    <strong>Trade Term:</strong> {tradeTerm} ({selectedRule.currency})
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 rounded border border-slate-200 bg-slate-50 p-3">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-400">BUYER / CONSIGNEE</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900">
                    {companyName || customerName || 'Valued International Buyer'}
                  </div>
                  {companyName && customerName && (
                    <div className="text-xs text-slate-600">Attn: {customerName}</div>
                  )}
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-400">
                    SHIPMENT & CUSTOMS ESTIMATE
                  </div>
                  {marginAndPacking && (
                    <div className="mt-0.5 font-mono text-[11px] leading-5 text-slate-700">
                      <div>HS Code: {marginAndPacking.hsCode}</div>
                      <div>
                        Est. Packing: {marginAndPacking.cartons} Cartons ({marginAndPacking.pcsPerCarton}{' '}
                        pcs/ctn) · G.W. {marginAndPacking.grossWeightKg.toFixed(1)} kg ·{' '}
                        {marginAndPacking.totalCbm.toFixed(2)} CBM
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <table className="w-full border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-left">
                    <th className="border border-slate-300 px-3 py-2">Style / Item Description</th>
                    <th className="border border-slate-300 px-3 py-2 text-right">Qty ({selectedRule.unit})</th>
                    <th className="border border-slate-300 px-3 py-2 text-right">
                      Unit Price ({selectedRule.currency})
                    </th>
                    <th className="border border-slate-300 px-3 py-2 text-right">
                      Amount ({selectedRule.currency})
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  <tr>
                    <td className="border border-slate-300 px-3 py-2.5 font-sans">
                      <div className="font-bold text-slate-900">
                        [{selectedRule.categoryCode}] {selectedRule.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-600">{selectedRule.applicability}</div>
                      {calc.selectedAddonLabels.length > 0 && (
                        <div className="mt-0.5 text-[11px] text-slate-700">
                          Customizations: {calc.selectedAddonLabels.join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="border border-slate-300 px-3 py-2.5 text-right">{calc.quantity}</td>
                    <td className="border border-slate-300 px-3 py-2.5 text-right">
                      {calc.unitPrice.toFixed(2)}
                    </td>
                    <td className="border border-slate-300 px-3 py-2.5 text-right font-semibold">
                      {calc.goodsAmount.toFixed(2)}
                    </td>
                  </tr>
                  {calc.orderFee > 0 && (
                    <tr>
                      <td className="border border-slate-300 px-3 py-2 font-sans">
                        One-Time Setup / Mold / Digitizing Charges (Charged once per order)
                      </td>
                      <td className="border border-slate-300 px-3 py-2 text-right">1 LOT</td>
                      <td className="border border-slate-300 px-3 py-2 text-right">
                        {calc.orderFee.toFixed(2)}
                      </td>
                      <td className="border border-slate-300 px-3 py-2 text-right">
                        {calc.orderFee.toFixed(2)}
                      </td>
                    </tr>
                  )}
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={3} className="border border-slate-300 px-3 py-2 text-right font-sans">
                      TOTAL AMOUNT ({tradeTerm} · {selectedRule.currency})
                    </td>
                    <td className="border border-slate-300 px-3 py-2 text-right text-sm">
                      {selectedRule.currency} {calc.totalAmount.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="space-y-1.5 rounded border border-slate-200 p-3 text-[11px] leading-5 text-slate-700">
                <div>
                  <strong>1. Payment Terms:</strong> {selectedRule.paymentTerm}
                </div>
                <div>
                  <strong>2. Production Lead Time:</strong> Approx. {calc.leadTimeDays ?? 22} days after PP
                  sample approval and deposit receipt.
                </div>
                <div>
                  <strong>3. Sample Policy:</strong>{' '}
                  {selectedRule.sampleFee === null
                    ? 'To be confirmed upon tech-pack review'
                    : `${selectedRule.currency} ${selectedRule.sampleFee}/pc (${selectedRule.sampleLeadDays ?? 7} days) — ${selectedRule.samplePolicy}`}
                </div>
                <div>
                  <strong>4. Quality Standard:</strong> AQL 2.5 Final Random Inspection before shipment.
                </div>
              </div>

              <div className="grid grid-cols-2 gap-12 pt-6 text-xs">
                <div className="border-t border-slate-400 pt-2">
                  <div className="font-bold">CONFIRMED BY SELLER (STAMP & SIGNATURE)</div>
                  <div className="mt-1 text-[11px] text-slate-500">{exporterHeader.split('·')[0]}</div>
                </div>
                <div className="border-t border-slate-400 pt-2">
                  <div className="font-bold">ACCEPTED BY BUYER (SIGNATURE)</div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {companyName || customerName || 'Buyer Representative'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
