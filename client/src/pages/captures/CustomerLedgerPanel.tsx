import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Eye,
  FolderSync,
  Globe,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RotateCw,
  Search,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  BITABLE_SYNC_STATUS_LABELS,
  CUSTOMER_PRIORITIES,
  CUSTOMER_PRIORITY_LABELS,
  CUSTOMER_STAGES,
  CUSTOMER_STAGE_LABELS,
  TRADE_TERMS,
  type BitableConfig,
  type BitableConnectionStatus,
  type BitableSyncResult,
  type CustomerPriority,
  type CustomerRecord,
  type CustomerStage,
  type WorkspaceState,
} from '@shared/api.interface';
import { UniversalLink } from '@lark-apaas/client-toolkit/components/UniversalLink';

interface CustomerLedgerPanelProps {
  workspace: WorkspaceState;
  saving: boolean;
  onSaveWorkspace: (next: WorkspaceState) => void;
  onUpsertCustomer: (customer: CustomerRecord, syncToBitable?: boolean) => void;
  onSelectConversation: (conversationKey: string) => void;
  bitableStatus?: BitableConnectionStatus;
  bitableSyncing?: boolean;
  onTestBitable?: () => Promise<{ ok: boolean; message: string }>;
  onSyncCustomers?: (ids?: string[]) => Promise<BitableSyncResult>;
  onProvisionBitable?: () => Promise<void>;
  onInvestigateCustomer?: (customer: CustomerRecord) => void;
  onQuoteCustomer?: (customer: CustomerRecord) => void;
}

function parseBitableUrl(url: string): { appToken: string; tableId: string } {
  const baseMatch = url.match(/\/(?:base|wiki)\/([A-Za-z0-9_-]{10,})/u);
  const tableMatch = url.match(/[?&]table=([A-Za-z0-9_-]+)/u);
  return {
    appToken: baseMatch?.[1] || '',
    tableId: tableMatch?.[1] || '',
  };
}

function formatSyncTime(value?: string): string {
  if (!value) return '尚未同步';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '尚未同步';
  return date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function displayIdentifier(value: string): string {
  if (value.length <= 18) return value;
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
}

const BITABLE_SCOPE_APPLY_URL =
  'https://open.feishu.cn/page/scope-apply?clientID=cli_aa63537cf9389d28&scopes=base%3Arecord%3Aread%2Cbase%3Arecord%3Acreate%2Cbase%3Arecord%3Aupdate%2Cbase%3Afield%3Aread%2Cbase%3Atable%3Aread';

type SortField = 'code' | 'status' | 'category' | 'time' | 'owner' | 'qty' | 'amount';
type SortOrder = 'asc' | 'desc';

export const CustomerLedgerPanel: React.FC<CustomerLedgerPanelProps> = ({
  workspace,
  saving,
  onSaveWorkspace,
  onUpsertCustomer,
  onSelectConversation,
  bitableStatus,
  bitableSyncing,
  onTestBitable,
  onSyncCustomers,
  onProvisionBitable,
  onInvestigateCustomer,
  onQuoteCustomer,
}) => {
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<CustomerStage | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string>(workspace.customers[0]?.id || '');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sortField, setSortField] = useState<SortField>('time');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [showConfig, setShowConfig] = useState(false);
  const [configDraft, setConfigDraft] = useState<BitableConfig>(workspace.bitableConfig);
  const [notice, setNotice] = useState('');
  const [testResult, setTestResult] = useState('');
  const [provisioning, setProvisioning] = useState(false);

  const pipelineKpis = useMemo(() => {
    const customers = workspace.customers;
    const nowMs = Date.now();
    let estPipelineUsd = 0;
    let highPriorityOrQuote = 0;
    let activeSamplingOrProd = 0;
    let overdue24h = 0;
    for (const c of customers) {
      if (c.priority === 'high' || c.quoteNeeded || c.stage === 'quotation') highPriorityOrQuote += 1;
      if (c.stage === 'sampling' || c.stage === 'production') activeSamplingOrProd += 1;
      const upMs = Date.parse(c.updatedAt || '');
      if (Number.isFinite(upMs) && nowMs - upMs > 24 * 3600 * 1000 && c.stage !== 'production') {
        overdue24h += 1;
      }
      const unitP = parseFloat((c.targetPrice || '').replace(/[^0-9.]/g, ''));
      if (Number.isFinite(unitP) && unitP > 0 && c.targetQty > 0) {
        estPipelineUsd += unitP * c.targetQty;
      }
    }
    const quotedSum = (workspace.historicalQuotes || []).reduce(
      (acc, q) => acc + (Number(q.totalAmount) || 0),
      0,
    );
    return {
      total: customers.length,
      highPriorityOrQuote,
      activeSamplingOrProd,
      estPipelineUsd: Math.max(estPipelineUsd, quotedSum),
      overdue24h,
    };
  }, [workspace.customers, workspace.historicalQuotes]);

  const handleExportCsv = (): void => {
    const headers = [
      '客户编号', '客户名称', '公司/品牌', '国家/地区', '联系方式', '询盘品类',
      '规格要求', '意向数量', '目标价', '贸易条款', '跟进阶段', '优先级',
      '下一步动作', '多维表状态', '最近更新时间',
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = sorted.map((c) => [
      c.id, c.customerName, c.company, c.country, c.contactHandle, c.category,
      c.specSummary, c.targetQty, c.targetPrice, c.tradeTerm,
      CUSTOMER_STAGE_LABELS[c.stage], CUSTOMER_PRIORITY_LABELS[c.priority],
      c.nextAction, BITABLE_SYNC_STATUS_LABELS[c.bitableSyncStatus], c.updatedAt,
    ].map(esc).join(','));
    const csv = `\uFEFF${headers.map(esc).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customers-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(`已导出 ${sorted.length} 条客户档案 CSV`);
  };

  const handleAutoProvisionBitable = async (): Promise<void> => {
    if (!onProvisionBitable) return;
    setProvisioning(true);
    setTestResult('正在飞书云空间自动创建「客户台账 + 报价单台账」多维表...');
    try {
      await onProvisionBitable();
      setTestResult('已在你的飞书自动创建并绑定多维表格！');
      setNotice('飞书多维表格自动创建并绑定成功');
    } catch (err) {
      setTestResult(`自动建表失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setProvisioning(false);
    }
  };

  const filtered = workspace.customers.filter((item) => {
    if (stageFilter !== 'all' && item.stage !== stageFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      item.customerName.toLowerCase().includes(q) ||
      item.company.toLowerCase().includes(q) ||
      item.country.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  });

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      let comparison = 0;
      if (sortField === 'code') {
        comparison = a.customerName.localeCompare(b.customerName, 'zh-CN');
      } else if (sortField === 'status') {
        comparison = (a.bitableSyncStatus || '').localeCompare(b.bitableSyncStatus || '');
      } else if (sortField === 'category') {
        comparison = (a.category || '').localeCompare(b.category || '', 'zh-CN');
      } else if (sortField === 'time') {
        comparison = Date.parse(a.updatedAt || '0') - Date.parse(b.updatedAt || '0');
      } else if (sortField === 'qty') {
        comparison = (a.targetQty || 0) - (b.targetQty || 0);
      } else if (sortField === 'amount') {
        const numA = parseFloat((a.targetPrice || '').replace(/[^0-9.]/g, '')) || 0;
        const numB = parseFloat((b.targetPrice || '').replace(/[^0-9.]/g, '')) || 0;
        comparison = (a.targetQty || 0) * numA - (b.targetQty || 0) * numB;
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });
  }, [filtered, sortField, sortOrder]);

  const selectedCustomer =
    workspace.customers.find((item) => item.id === selectedId) || filtered[0] || null;

  const [editDraft, setEditDraft] = useState<CustomerRecord | null>(selectedCustomer);

  const selectRow = (record: CustomerRecord): void => {
    setSelectedId(record.id);
    setEditDraft({ ...record });
    setIsDrawerOpen(true);
  };

  const handleCreateCustomer = (): void => {
    const now = new Date().toISOString();
    const created: CustomerRecord = {
      id: `cust-manual-${Date.now()}`,
      conversationKey: '',
      customerName: '新外贸客户',
      company: '待确认',
      country: '待确认',
      contactHandle: '待补充',
      category: '待补充',
      specSummary: '待补充',
      targetQty: 0,
      targetPrice: '待补充',
      tradeTerm: 'FOB',
      stage: 'discovery',
      priority: 'medium',
      coreDemand: '',
      missingPoints: '',
      quoteNeeded: false,
      nextAction: '',
      bitableSyncStatus: 'unsynced',
      bitableRecordId: '',
      lastSyncedAt: '',
      lastSyncError: '',
      updatedAt: now,
      notes: '',
    };
    onUpsertCustomer(created, false);
    setSelectedId(created.id);
    setEditDraft(created);
    setIsDrawerOpen(true);
  };

  const handleSaveBitableConfig = (): void => {
    const parsed = parseBitableUrl(configDraft.bitableUrl);
    const customerTableId = configDraft.customerTableId || configDraft.tableId || parsed.tableId;
    const nextConfig: BitableConfig = {
      ...configDraft,
      appToken: configDraft.appToken || parsed.appToken,
      tableId: customerTableId,
      customerTableId,
    };
    setConfigDraft(nextConfig);
    onSaveWorkspace({
      ...workspace,
      bitableConfig: nextConfig,
      updatedAt: new Date().toISOString(),
    });
    setShowConfig(false);
    setNotice('飞书多维表格绑定配置已保存');
  };

  const handleBatchSyncAll = async (): Promise<void> => {
    if (!onSyncCustomers) {
      setNotice('多维表同步未接入，请刷新页面');
      return;
    }
    try {
      const result = await onSyncCustomers();
      if (result.failed > 0) {
        setNotice(`同步失败：${result.errors[0]?.message || `${result.failed} 条客户同步失败`}`);
        return;
      }
      setNotice(
        result.total === 0
          ? '没有可同步的真实客户，演示数据已跳过'
          : `同步完成：成功 ${result.synced} 条`,
      );
    } catch (error: unknown) {
      setNotice(`同步失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleTestBitable = async (): Promise<void> => {
    if (!onTestBitable) {
      setTestResult('连接测试尚未接入，请刷新页面');
      return;
    }
    setTestResult('正在测试连接...');
    try {
      const result = await onTestBitable();
      setTestResult(result.message);
    } catch (error: unknown) {
      setTestResult(`连接失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleSaveCustomer = (syncToBitable: boolean): void => {
    if (!editDraft) return;
    onUpsertCustomer(editDraft, syncToBitable);
    setNotice(syncToBitable ? '已保存，正在同步到多维表' : '客户档案已更新保存');
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  return (
    <div className={`flex h-full flex-col bg-slate-50 ${isFullscreen ? 'fixed inset-0 z-50 bg-white' : ''}`}>
      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-60">
            <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索客户、单号、公司、国家、品类..."
              className="h-8 pl-8 text-xs"
            />
          </div>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as CustomerStage | 'all')}
            className="h-8 rounded border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="all">全部阶段 ({workspace.customers.length})</option>
            {CUSTOMER_STAGES.map((st) => (
              <option key={st} value={st}>
                {CUSTOMER_STAGE_LABELS[st]}
              </option>
            ))}
          </select>
          {notice && <span className="text-xs text-emerald-700">{notice}</span>}
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            className="h-8 text-xs"
            title="导出 Excel 兼容 CSV 客户台账"
          >
            <Download className="size-3.5" />
            导出 CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowConfig(prev => !prev)}
            className="h-8 text-xs"
          >
            <Settings2 className="size-3.5" />
            <span className={`size-1.5 rounded-full ${bitableStatus?.configured ? 'bg-emerald-500' : 'bg-amber-400'}`} />
            {bitableStatus?.configured ? '飞书多维表已连接' : '绑定飞书多维表'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={saving || bitableSyncing || !bitableStatus?.configured}
            onClick={handleBatchSyncAll}
            className="h-8 text-xs"
            title={bitableStatus?.configured ? '同步全部客户到多维表' : '多维表尚未连接'}
          >
            <FolderSync className="size-3.5" />
            {bitableSyncing ? '同步中...' : '同步全部'}
          </Button>
          <Button
            size="sm"
            disabled={saving}
            onClick={handleCreateCustomer}
            className="h-8 bg-slate-900 text-xs text-white hover:bg-slate-800"
          >
            <Plus className="size-3.5" />
            新建客户档案
          </Button>
        </div>
      </div>

      {/* CRM 严谨漏斗指标条 */}
      <div className="grid grid-cols-5 divide-x divide-slate-200 border-b border-slate-200 bg-white px-4 py-2 text-xs">
        <div className="pr-3">
          <div className="text-[11px] text-slate-500">建档客户总数</div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900">{pipelineKpis.total}</div>
        </div>
        <div className="px-3">
          <div className="text-[11px] text-slate-500">高优 / 待核价客户</div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-blue-700">{pipelineKpis.highPriorityOrQuote}</div>
        </div>
        <div className="px-3">
          <div className="text-[11px] text-slate-500">打样 / 大货推进中</div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-700">{pipelineKpis.activeSamplingOrProd}</div>
        </div>
        <div className="px-3">
          <div className="text-[11px] text-slate-500">在途商机与报价总额</div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
            USD {pipelineKpis.estPipelineUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="pl-3">
          <div className="text-[11px] text-slate-500">超 24h 待跟进预警</div>
          <div className={`mt-0.5 font-mono text-sm font-semibold ${pipelineKpis.overdue24h > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
            {pipelineKpis.overdue24h}
          </div>
        </div>
      </div>

      {/* 按需展开的飞书多维表绑定配置栏 */}
      {showConfig && (
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-800">
                <span className={`size-2 rounded-full ${bitableStatus?.configured ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                {bitableStatus?.configured ? `已连接 · ${bitableStatus.baseName}（本机飞书登录态直连）` : '尚未绑定飞书多维表'}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {bitableStatus?.configured
                  ? `最近同步：${formatSyncTime(bitableStatus.lastSyncedAt)}${bitableStatus.lastSyncError ? ` · ${bitableStatus.lastSyncError}` : ''}`
                  : '支持复用本机 lark-cli 登录态一键在你的飞书云盘自动创建标准「客户台账 + 报价单台账」多维表'}
              </p>
              {testResult && (
                <div className="mt-1 text-[11px]">
                  <p className={testResult.includes('失败') ? 'text-red-600' : 'text-emerald-700'}>
                    {testResult}
                  </p>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              {onProvisionBitable && (
                <Button
                  size="sm"
                  disabled={provisioning}
                  onClick={() => void handleAutoProvisionBitable()}
                  className="h-8 bg-[#0a3a78] text-xs text-white hover:bg-[#082f63]"
                >
                  {provisioning ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  {bitableStatus?.configured ? '新建并切换飞书多维表' : '一键在飞书创建并绑定多维表'}
                </Button>
              )}
              {bitableStatus?.baseUrl && (
                <UniversalLink
                  to={bitableStatus.baseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                >
                  打开飞书多维表
                  <ExternalLink className="size-3" />
                </UniversalLink>
              )}
              <Button size="sm" variant="outline" onClick={() => void handleTestBitable()} className="h-8 text-xs">
                测试连接
              </Button>
            </div>
          </div>
          <details className="mt-2">
            <summary className="cursor-pointer text-[11px] text-slate-500">高级设置</summary>
            <div className="mt-2 grid gap-3 md:grid-cols-4">
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">飞书多维表格链接 (URL)</label>
                <Input
                  value={configDraft.bitableUrl}
                  onChange={(e) => {
                    const url = e.target.value;
                    const parsed = parseBitableUrl(url);
                    setConfigDraft({
                      ...configDraft,
                      bitableUrl: url,
                      appToken: parsed.appToken || configDraft.appToken,
                      tableId: parsed.tableId || configDraft.tableId,
                    });
                  }}
                  placeholder="https://xxx.feishu.cn/base/bascn.../?table=tbl..."
                  className="h-8 bg-white text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">App Token</label>
                <Input
                  value={configDraft.appToken}
                  onChange={(e) => setConfigDraft({ ...configDraft, appToken: e.target.value })}
                  className="h-8 bg-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">客户表 ID</label>
                <Input
                  value={configDraft.customerTableId || configDraft.tableId}
                  onChange={(e) => setConfigDraft({ ...configDraft, customerTableId: e.target.value })}
                  className="h-8 bg-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">报价表 ID</label>
                <Input
                  value={configDraft.quoteTableId}
                  onChange={(e) => setConfigDraft({ ...configDraft, quoteTableId: e.target.value })}
                  className="h-8 bg-white font-mono text-xs"
                />
              </div>
              <div className="flex items-end md:col-span-4">
                <Button
                  size="sm"
                  onClick={handleSaveBitableConfig}
                  className="h-8 bg-slate-900 text-xs text-white"
                >
                  保存绑定
                </Button>
              </div>
            </div>
          </details>
        </div>
      )}

      {/* 客户台账表格 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
          {/* 表格标题栏 */}
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 px-4">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-semibold tracking-tight text-slate-900">客户档案台账明细表</h3>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                共 {workspace.customers.length} 条记录 · {bitableStatus?.configured ? '多维表已连接' : '本地台账'}
              </span>
            </div>
            
            <div className="flex items-center gap-1.5 text-slate-500">
              <button
                type="button"
                onClick={() => setNotice('已刷新最新台账数据')}
                title="刷新数据"
                className="rounded p-1.5 hover:bg-slate-100 hover:text-slate-900"
              >
                <RotateCw className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen(prev => !prev)}
                title={isFullscreen ? '退出全屏' : '全屏预览'}
                className="rounded p-1.5 hover:bg-slate-100 hover:text-slate-900"
              >
                {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </button>
            </div>
          </div>

          {/* 数据表格主体 */}
          <div className="relative flex-1 overflow-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-[#f4f7fb] text-slate-700">
                <tr>
                  <th
                    onClick={() => handleSort('code')}
                    className="w-[210px] cursor-pointer whitespace-nowrap px-3 py-3 font-semibold transition-colors hover:bg-slate-200/50"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>客户 / 单号</span>
                      <ArrowUpDown className="size-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('status')}
                    className="w-[96px] cursor-pointer whitespace-nowrap px-3 py-3 font-semibold transition-colors hover:bg-slate-200/50"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>多维表同步</span>
                      <ArrowUpDown className="size-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('category')}
                    className="w-[170px] cursor-pointer whitespace-nowrap px-3 py-3 font-semibold transition-colors hover:bg-slate-200/50"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>意向品类</span>
                      <ArrowUpDown className="size-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('time')}
                    className="w-[140px] cursor-pointer whitespace-nowrap px-3 py-3 font-semibold transition-colors hover:bg-slate-200/50"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>最近更新</span>
                      <ArrowUpDown className="size-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('owner')}
                    className="w-[130px] cursor-pointer whitespace-nowrap px-3 py-3 font-semibold transition-colors hover:bg-slate-200/50"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>联系方式</span>
                      <ArrowUpDown className="size-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('qty')}
                    className="w-[90px] cursor-pointer whitespace-nowrap px-3 py-3 text-right font-semibold transition-colors hover:bg-slate-200/50"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>数量 / 件</span>
                      <ArrowUpDown className="size-3 text-slate-400" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('amount')}
                    className="w-[120px] cursor-pointer whitespace-nowrap px-3 py-3 text-right font-semibold transition-colors hover:bg-slate-200/50"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>预估金额 / USD</span>
                      <ArrowUpDown className="size-3 text-slate-400" />
                    </div>
                  </th>
                  <th className="w-[110px] whitespace-nowrap px-3 py-3 text-center font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {sorted.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400">
                      暂无匹配客户档案记录
                    </td>
                  </tr>
                ) : (
                  sorted.map((item) => {
                    const isSelected = selectedId === item.id;
                    const formattedCode = displayIdentifier(item.id);
                    
                    const unitP = parseFloat((item.targetPrice || '').replace(/[^0-9.]/g, ''));
                    const totalEst =
                      Number.isFinite(unitP) && unitP > 0 && item.targetQty
                        ? (item.targetQty * unitP).toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })
                        : '待补充';

                    return (
                      <tr
                        key={item.id}
                        onClick={() => selectRow(item)}
                        className={`group cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/70' : 'hover:bg-[#f9fafc]'
                        }`}
                      >
                        {/* 单号 */}
                        <td className="px-3 py-3 font-mono text-slate-800">
                          <div className="truncate font-semibold text-slate-900" title={item.id}>
                            {formattedCode}
                          </div>
                          <div className="truncate text-[12px] font-sans text-slate-500">
                            {item.customerName}
                            {item.company ? ` · ${item.company}` : ''}
                          </div>
                        </td>

                        {/* 多维表同步状态 */}
                        <td className="whitespace-nowrap px-3 py-3">
                          {item.bitableSyncStatus === 'synced' ? (
                            <span className="inline-flex items-center rounded bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-700">
                              已同步
                            </span>
                          ) : item.bitableSyncStatus === 'updated' ? (
                            <span className="inline-flex items-center rounded bg-amber-50 px-2 py-0.5 text-[12px] font-medium text-amber-700">
                              待更新
                            </span>
                          ) : item.bitableSyncStatus === 'failed' ? (
                            <span
                              className="inline-flex items-center rounded bg-red-50 px-2 py-0.5 text-[12px] font-medium text-red-700"
                              title={item.lastSyncError || '同步失败'}
                            >
                              同步失败
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-600">
                              未同步
                            </span>
                          )}
                        </td>

                        {/* 品类标签 */}
                        <td className="px-3 py-3">
                          <span
                            className="inline-flex max-w-full items-center truncate rounded bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-700"
                            title={item.category || '待补充'}
                          >
                            {item.category || '待补充'}
                          </span>
                        </td>

                        {/* 时间 */}
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-[12px] text-slate-600">
                          {item.updatedAt
                            ? new Intl.DateTimeFormat('zh-CN', {
                                timeZone: 'Asia/Shanghai',
                                year: 'numeric',
                                month: '2-digit',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              }).format(new Date(item.updatedAt))
                            : '待补充'}
                        </td>

                        {/* 对接人 */}
                        <td className="truncate px-3 py-3 text-slate-800">
                          {item.contactHandle && item.contactHandle !== 'WhatsApp' ? item.contactHandle : '待补充'}
                        </td>

                        {/* 数量 */}
                        <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-slate-800">
                          {item.targetQty ? item.targetQty.toLocaleString() : '待补充'}
                        </td>

                        {/* 金额 */}
                        <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold text-slate-900">
                          {totalEst}
                        </td>

                        {/* 操作 */}
                        <td className="whitespace-nowrap px-3 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-2.5">
                            {item.conversationKey && (
                              <button
                                type="button"
                                onClick={() => onSelectConversation(item.conversationKey)}
                                className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline"
                              >
                                工作台
                              </button>
                            )}
                            {onQuoteCustomer && (
                              <button
                                type="button"
                                onClick={() => onQuoteCustomer(item)}
                                className="text-xs font-medium text-[#0a3a78] hover:underline"
                              >
                                核价
                              </button>
                            )}
                            {onInvestigateCustomer && (
                              <button
                                type="button"
                                onClick={() => onInvestigateCustomer(item)}
                                className="text-xs font-medium text-emerald-700 hover:underline"
                              >
                                背调
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => selectRow(item)}
                              className="text-xs text-slate-500 hover:text-slate-800"
                            >
                              详情
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 右侧客户结构化抽屉 */}
        {isDrawerOpen && editDraft && (
          <aside className="flex w-96 shrink-0 flex-col border-l border-slate-200 bg-white shadow-lg">
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 px-4">
              <div className="flex items-center gap-2 font-semibold text-slate-900 text-xs">
                <span>客户档案详情</span>
                <span className="font-mono text-slate-400">({editDraft.customerName})</span>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
              {/* 多维表同步状态横幅 */}
              <div className="rounded-md border border-blue-200 bg-blue-50/60 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-blue-900">飞书多维表绑定状态</span>
                  <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">
                    {editDraft.bitableSyncStatus === 'synced' ? '已对齐' : '待对齐'}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-blue-700">
                  记录标识: {editDraft.bitableRecordId || '暂未创建多维表行'}
                </div>
              </div>

              {/* 分组一：客户基础档案 */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 border-b pb-1">
                  <span>1. 客户核心档案</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-500">客户名称 / 标识</label>
                    <Input
                      value={editDraft.customerName}
                      onChange={(e) => setEditDraft({ ...editDraft, customerName: e.target.value })}
                      className="h-8 mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">所属国家/地区</label>
                    <Input
                      value={editDraft.country}
                      onChange={(e) => setEditDraft({ ...editDraft, country: e.target.value })}
                      className="h-8 mt-1 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">企业/品牌名称</label>
                  <Input
                    value={editDraft.company}
                    onChange={(e) => setEditDraft({ ...editDraft, company: e.target.value })}
                    className="h-8 mt-1 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-500">洽谈阶段</label>
                    <select
                      value={editDraft.stage}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, stage: e.target.value as CustomerStage })
                      }
                      className="mt-1 h-8 w-full rounded border border-slate-200 bg-white px-2 text-xs"
                    >
                      {CUSTOMER_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {CUSTOMER_STAGE_LABELS[st]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">商机优先级</label>
                    <select
                      value={editDraft.priority}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, priority: e.target.value as CustomerPriority })
                      }
                      className="mt-1 h-8 w-full rounded border border-slate-200 bg-white px-2 text-xs"
                    >
                      {CUSTOMER_PRIORITIES.map((pr) => (
                        <option key={pr} value={pr}>
                          {CUSTOMER_PRIORITY_LABELS[pr]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* 分组二：采购规格与工艺 */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 border-b pb-1">
                  <span>2. 意向规格与采购条件</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-500">意向品类</label>
                    <Input
                      value={editDraft.category}
                      onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })}
                      className="h-8 mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">采购数量 (件)</label>
                    <Input
                      type="number"
                      value={editDraft.targetQty}
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          targetQty: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-8 mt-1 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-500">目标单价</label>
                    <Input
                      value={editDraft.targetPrice}
                      onChange={(e) => setEditDraft({ ...editDraft, targetPrice: e.target.value })}
                      className="h-8 mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">贸易条款</label>
                    <select
                      value={editDraft.tradeTerm}
                      onChange={(e) => setEditDraft({ ...editDraft, tradeTerm: e.target.value })}
                      className="mt-1 h-8 w-full rounded border border-slate-200 bg-white px-2 text-xs"
                    >
                      {TRADE_TERMS.map((tt) => (
                        <option key={tt} value={tt}>
                          {tt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">面料与工艺要求提炼</label>
                  <Textarea
                    rows={2}
                    value={editDraft.specSummary}
                    onChange={(e) => setEditDraft({ ...editDraft, specSummary: e.target.value })}
                    className="mt-1 text-xs leading-5"
                  />
                </div>
              </div>

              {/* 分组三：履约与下一步行动 */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 border-b pb-1">
                  <span>3. 履约跟进与协同动作</span>
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">下一步跟进计划（同步至多维表）</label>
                  <Textarea
                    rows={2}
                    value={editDraft.nextAction}
                    onChange={(e) => setEditDraft({ ...editDraft, nextAction: e.target.value })}
                    className="mt-1 text-xs leading-5"
                  />
                </div>
              </div>
            </div>

            {/* 抽屉操作栏 */}
            <div className="space-y-2 border-t border-slate-200 bg-slate-50 p-3">
              {(onInvestigateCustomer || onQuoteCustomer) && editDraft && (
                <div className="flex items-center gap-2">
                  {onInvestigateCustomer && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onInvestigateCustomer(editDraft)}
                      className="h-7 flex-1 gap-1 text-xs"
                    >
                      <Globe className="size-3.5" />
                      去背调该客户
                    </Button>
                  )}
                  {onQuoteCustomer && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onQuoteCustomer(editDraft)}
                      className="h-7 flex-1 gap-1 text-xs"
                    >
                      <Calculator className="size-3.5" />
                      带入参数核价
                    </Button>
                  )}
                </div>
              )}
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleSaveCustomer(false)}
                  className="h-8 flex-1 text-xs"
                >
                  仅保存到工作区
                </Button>
                <Button
                  size="sm"
                  onClick={() => handleSaveCustomer(true)}
                  className="h-8 flex-1 bg-blue-600 text-xs text-white hover:bg-blue-700"
                >
                  保存并同步多维表
                </Button>
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
