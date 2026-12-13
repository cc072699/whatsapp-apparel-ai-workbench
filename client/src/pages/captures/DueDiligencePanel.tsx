import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  History,
  Loader2,
  Mail,
  Phone,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { CustomerRecord, WorkspaceState } from '@shared/api.interface';
import { toast } from 'sonner';

interface DueDiligenceReport {
  id: string;
  createdAt: string;
  input: {
    companyName?: string;
    website?: string;
    email?: string;
    phone?: string;
    countryHint?: string;
    contextNotes?: string;
  };
  resolvedDomain: string;
  phoneIntel: {
    valid: boolean;
    country: string;
    callingCode: string;
    international: string;
  } | null;
  emailIntel: {
    email: string;
    domain: string;
    isFreeProvider: boolean;
    mxRecords: string[];
    mailProvider: string;
    dnsResolved: boolean;
  } | null;
  rdapIntel: {
    domain: string;
    fetched: boolean;
    registrar: string;
    registeredAt: string;
    expiresAt: string;
    domainAgeDays: number | null;
    error?: string;
  } | null;
  websiteIntel: {
    url: string;
    fetched: boolean;
    provider: string;
    title: string;
    ecommerceStack: string[];
    priceSignals: string[];
    socialLinks: string[];
    markdownExcerpt: string;
    error?: string;
  } | null;
  searchHits: Array<{ title: string; url: string; snippet: string; provider: string }>;
  aiSynthesis: {
    usedLlm: boolean;
    buyerType: string;
    credibilityLevel: 'high' | 'medium' | 'caution' | 'unknown';
    businessSummary: string;
    pricePositioning: string;
    riskFlags: string[];
    outreachStrategy: string[];
    suggestedQuestions: string[];
    note?: string;
  };
}

interface Props {
  workspace: WorkspaceState;
  onSaveToLedger: (customer: CustomerRecord) => void;
  initialCustomer?: CustomerRecord | null;
  onJumpToQuote?: (customer: CustomerRecord) => void;
}

export const DueDiligencePanel: React.FC<Props> = ({
  workspace,
  onSaveToLedger,
  initialCustomer,
  onJumpToQuote,
}) => {
  const [companyName, setCompanyName] = useState('');
  const [website, setWebsite] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [countryHint, setCountryHint] = useState('');
  const [contextNotes, setContextNotes] = useState('');
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<DueDiligenceReport[]>([]);

  useEffect(() => {
    if (!initialCustomer) return;
    const comp =
      initialCustomer.company && initialCustomer.company !== '待确认'
        ? initialCustomer.company
        : initialCustomer.customerName;
    setCompanyName(comp || '');
    const handle = initialCustomer.contactHandle || '';
    const emailMatch = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.exec(
      `${handle} ${initialCustomer.notes}`,
    );
    const phoneMatch = /\+?\d[\d\s-]{6,18}\d/.exec(`${handle} ${initialCustomer.customerName}`);
    const urlMatch = /(?:https?:\/\/)?(?:www\.)?([a-zA-Z0-9-]+\.(?:com|co\.uk|de|fr|au|ca|io|net|org|shop|store))\b/i.exec(
      `${handle} ${initialCustomer.notes} ${initialCustomer.coreDemand}`,
    );
    setEmail(emailMatch ? emailMatch[0] : '');
    setPhone(phoneMatch ? phoneMatch[0] : '');
    setWebsite(urlMatch ? urlMatch[1] : '');
    setCountryHint(
      initialCustomer.country && initialCustomer.country !== '待确认' ? initialCustomer.country : '',
    );
    setContextNotes(
      [initialCustomer.category, initialCustomer.specSummary, initialCustomer.coreDemand]
        .filter((s) => s && s !== '待确认' && s !== '待补充')
        .join(' · '),
    );
  }, [initialCustomer]);
  const [activeReport, setActiveReport] = useState<DueDiligenceReport | null>(null);

  const loadHistory = async () => {
    try {
      const res = await axiosForBackend.get<{ items: DueDiligenceReport[] }>('/api/due-diligence/history');
      const items = res.data?.items || [];
      setHistory(items);
      if (!activeReport && items[0]) setActiveReport(items[0]);
    } catch {
      // ignore initial load error
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleRun = async () => {
    if (!companyName.trim() && !website.trim() && !email.trim() && !phone.trim()) {
      toast.error('请至少输入公司/品牌名、官网域名、邮箱或国际手机号中的一项');
      return;
    }
    setRunning(true);
    try {
      const res = await axiosForBackend.post<DueDiligenceReport>('/api/due-diligence/run', {
        companyName: companyName.trim() || undefined,
        website: website.trim() || undefined,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        countryHint: countryHint.trim() || undefined,
        contextNotes: contextNotes.trim() || undefined,
      });
      setActiveReport(res.data);
      await loadHistory();
      toast.success('客户背调核验已完成');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '背调执行失败');
    } finally {
      setRunning(false);
    }
  };

  const handleImportFromCustomer = (c: CustomerRecord) => {
    setCompanyName(c.company && c.company !== '待确认' ? c.company : c.customerName);
    setCountryHint(c.country && c.country !== '待确认' ? c.country : '');
    if (c.contactHandle?.includes('@')) setEmail(c.contactHandle);
    else if (c.contactHandle?.startsWith('+')) setPhone(c.contactHandle);
    setContextNotes(c.coreDemand || '');
  };

  const handleSaveToLedger = (report: DueDiligenceReport) => {
    const name = report.input.companyName || report.resolvedDomain || report.input.email || report.input.phone || '新背调客户';
    const record: CustomerRecord = {
      id: `cust-dd-${Date.now()}`,
      conversationKey: `dd|${(report.resolvedDomain || name).toLowerCase()}`,
      customerName: name,
      company: report.input.companyName || report.resolvedDomain || '待确认',
      country: report.phoneIntel?.country || report.input.countryHint || '待确认',
      contactHandle: [report.input.phone, report.input.email, report.websiteIntel?.url || report.resolvedDomain]
        .filter(Boolean)
        .join(' / '),
      category: '外贸服装 OEM/ODM',
      specSummary: report.aiSynthesis.buyerType,
      targetQty: 0,
      targetPrice: report.aiSynthesis.pricePositioning,
      tradeTerm: '待确认',
      stage: 'discovery',
      priority: report.aiSynthesis.credibilityLevel === 'high' ? 'high' : 'medium',
      coreDemand: report.aiSynthesis.businessSummary,
      missingPoints: report.aiSynthesis.riskFlags.join('；') || '待进一步确认采购规格',
      quoteNeeded: false,
      nextAction: report.aiSynthesis.outreachStrategy[0] || '发起主动开发/首轮询盘核实',
      bitableSyncStatus: 'unsynced',
      bitableRecordId: '',
      lastSyncedAt: '',
      lastSyncError: '',
      updatedAt: new Date().toISOString(),
      notes: report.input.contextNotes || '',
    };
    onSaveToLedger(record);
    toast.success(`已将「${name}」沉淀到客户台账`);
  };

  const credBadge = (level: DueDiligenceReport['aiSynthesis']['credibilityLevel']) => {
    if (level === 'high') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (level === 'caution') return 'bg-red-50 text-red-700 border-red-200';
    if (level === 'medium') return 'bg-blue-50 text-blue-700 border-blue-200';
    return 'bg-slate-100 text-slate-600 border-slate-200';
  };

  const credLabel = (level: DueDiligenceReport['aiSynthesis']['credibilityLevel']) => {
    if (level === 'high') return '高可信成熟买家';
    if (level === 'caution') return '存在风控提醒';
    if (level === 'medium') return '中等可信';
    return '线索待进一步核实';
  };

  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-hidden bg-[#f4f6f9] p-3">
      {/* Left: Proactive Due Diligence Form + History */}
      <aside className="flex w-[340px] shrink-0 flex-col gap-3 overflow-y-auto">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
          <div>
            <h3 className="text-[14px] font-semibold text-slate-900">主动客户背调（KYB 线索核验）</h3>
            <p className="mt-1 text-[12px] leading-5 text-slate-500">
              适用于主动开发客户、社媒/展会拿到的名片或 WhatsApp 聊出品牌名后核验背景。基于 IETF RDAP、DNS MX、Jina Reader / Firecrawl 与 Google libphonenumber 真实核验，零伪造数据。
            </p>
          </div>

          {workspace.customers.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-slate-500">从已有客户台账快速填入：</div>
              <div className="flex flex-wrap gap-1.5">
                {workspace.customers.slice(0, 6).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleImportFromCustomer(c)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                  >
                    {c.customerName}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2.5 text-xs">
            <div>
              <label className="mb-1 block font-medium text-slate-700">公司名 / 品牌名</label>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="例如：Represent Clo / Gymshark / 客户公司名"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">官网域名 / 独立站 URL（选填）</label>
              <Input
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="例如：representclo.com（留空将尝试联网自动发现）"
                className="h-8 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">邮箱（选填）</label>
                <Input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="buyer@brand.com"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">国际手机号（选填）</label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+44 20 ..."
                  className="h-8 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">目标国家 / 询盘背景备注（选填）</label>
              <Input
                value={contextNotes}
                onChange={(e) => setContextNotes(e.target.value)}
                placeholder="例如：准备主动推 420GSM 重磅卫衣，或已询盘 500 件"
                className="h-8 text-xs"
              />
            </div>
            <Button className="w-full" disabled={running} onClick={() => void handleRun()}>
              {running ? (
                <>
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" /> 正在执行 RDAP + 官网抓取 + 研判…
                </>
              ) : (
                <>
                  <Search className="mr-1.5 size-3.5" /> 发起真实客户背调
                </>
              )}
            </Button>
          </div>
        </div>

        {/* History */}
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
            <History className="size-4 text-slate-500" /> 历史背调记录（{history.length}）
          </div>
          {history.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400">暂无记录，在上方输入真实海外品牌或潜在客户信息开始核验。</p>
          ) : (
            <div className="mt-2 space-y-1.5">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveReport(item)}
                  className={`w-full rounded-md border px-2.5 py-2 text-left text-xs transition ${
                    activeReport?.id === item.id
                      ? 'border-[#0a3a78] bg-blue-50/60'
                      : 'border-slate-100 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-medium text-slate-900 truncate">
                    {item.input.companyName || item.resolvedDomain || item.input.email || item.input.phone}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {new Date(item.createdAt).toLocaleString('zh-CN')} · {item.aiSynthesis.buyerType}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Right: Real Evidence + AI KYB Report */}
      <section className="flex-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 shadow-2xs">
        {!activeReport ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-slate-400">
            <ShieldCheck className="size-10 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-600">输入目标海外客户或品牌信息，立即开始真实背景核验</p>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              系统将依次执行：公开搜索发现官网 → IETF RDAP 域名年龄核验 → DNS MX 邮箱服务商识别 → Jina Reader / Firecrawl 读取官网内容与价位带 → 大模型综合研判。
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <Building2 className="size-5 text-[#0a3a78]" />
                  <h2 className="text-lg font-bold text-slate-900">
                    {activeReport.input.companyName || activeReport.resolvedDomain || activeReport.input.email || activeReport.input.phone}
                  </h2>
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${credBadge(activeReport.aiSynthesis.credibilityLevel)}`}>
                    {credLabel(activeReport.aiSynthesis.credibilityLevel)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  核验时间：{new Date(activeReport.createdAt).toLocaleString('zh-CN')} · 定性：{activeReport.aiSynthesis.buyerType}
                  {activeReport.aiSynthesis.usedLlm ? ' · 真大模型综合研判' : ' · 纯工具实时核验'}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => handleSaveToLedger(activeReport)}>
                <UserPlus className="mr-1.5 size-3.5" /> 沉淀到客户台账
              </Button>
            </div>

            {activeReport.aiSynthesis.note && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-900">
                {activeReport.aiSynthesis.note}
              </div>
            )}

            {/* Risk Flags */}
            {activeReport.aiSynthesis.riskFlags.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50/80 p-3.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-red-800">
                  <AlertTriangle className="size-4" /> 实测风控提醒（{activeReport.aiSynthesis.riskFlags.length} 项）
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-red-900">
                  {activeReport.aiSynthesis.riskFlags.map((flag, i) => (
                    <li key={i}>{flag}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Summary & Strategy */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-xs space-y-2">
                <div className="font-semibold text-slate-900">业务概况与价格带</div>
                <p className="leading-6 text-slate-700">{activeReport.aiSynthesis.businessSummary}</p>
                <div className="rounded bg-white p-2.5 border border-slate-200 text-slate-700">
                  <span className="font-medium text-slate-900">价格带信号：</span>
                  {activeReport.aiSynthesis.pricePositioning}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-xs space-y-2">
                <div className="font-semibold text-emerald-950">建议开发 / 报价切入策略</div>
                <ul className="list-disc space-y-1 pl-4 text-emerald-900">
                  {activeReport.aiSynthesis.outreachStrategy.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
                {activeReport.aiSynthesis.suggestedQuestions.length > 0 && (
                  <div className="pt-2 border-t border-emerald-200/70">
                    <div className="font-medium text-emerald-950">建议首轮核实问题：</div>
                    <ul className="mt-1 list-decimal space-y-1 pl-4 text-emerald-900">
                      {activeReport.aiSynthesis.suggestedQuestions.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            {/* Raw Verified Evidence Cards */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
              <div className="rounded-lg border border-slate-200 p-3.5">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <Globe className="size-3.5 text-blue-600" /> IETF RDAP 域名注册核验
                </div>
                {activeReport.rdapIntel ? (
                  activeReport.rdapIntel.fetched ? (
                    <div className="mt-2 space-y-1 text-slate-600">
                      <div>域名：<strong>{activeReport.rdapIntel.domain}</strong></div>
                      <div>注册商：{activeReport.rdapIntel.registrar || '未公开'}</div>
                      <div>注册日期：{activeReport.rdapIntel.registeredAt.slice(0, 10) || '未知'}</div>
                      <div className="font-medium text-slate-900">
                        域名年龄：{activeReport.rdapIntel.domainAgeDays !== null ? `${activeReport.rdapIntel.domainAgeDays} 天（约 ${(activeReport.rdapIntel.domainAgeDays / 365).toFixed(1)} 年）` : '未知'}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 text-slate-400">未查询到 RDAP 记录（{activeReport.rdapIntel.error}）</div>
                  )
                ) : (
                  <div className="mt-2 text-slate-400">未提供或未发现独立域名</div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3.5">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <Mail className="size-3.5 text-indigo-600" /> 邮箱域名与 DNS MX
                </div>
                {activeReport.emailIntel ? (
                  <div className="mt-2 space-y-1 text-slate-600">
                    <div>邮箱：{activeReport.emailIntel.email}</div>
                    <div>类型：{activeReport.emailIntel.isFreeProvider ? '免费公共邮箱' : '企业自有域名'}</div>
                    <div>邮件服务商：<strong>{activeReport.emailIntel.mailProvider}</strong></div>
                    <div>DNS 状态：{activeReport.emailIntel.dnsResolved ? '可解析' : '未解析'}</div>
                  </div>
                ) : (
                  <div className="mt-2 text-slate-400">未输入邮箱</div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3.5">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <Phone className="size-3.5 text-emerald-600" /> 国际号码核验 (libphonenumber)
                </div>
                {activeReport.phoneIntel ? (
                  <div className="mt-2 space-y-1 text-slate-600">
                    <div>格式化：{activeReport.phoneIntel.international}</div>
                    <div>国家/区号：{activeReport.phoneIntel.country} ({activeReport.phoneIntel.callingCode})</div>
                    <div>格式校验：{activeReport.phoneIntel.valid ? '有效国际号码' : '未通过校验'}</div>
                  </div>
                ) : (
                  <div className="mt-2 text-slate-400">未输入国际手机号</div>
                )}
              </div>
            </div>

            {/* Website Extraction */}
            {activeReport.websiteIntel && (
              <div className="rounded-lg border border-slate-200 p-4 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <CheckCircle2 className="size-4 text-emerald-600" />
                    官网真实抓取（引擎：{activeReport.websiteIntel.provider}）
                  </div>
                  <a
                    href={activeReport.websiteIntel.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                  >
                    {activeReport.websiteIntel.url} <ExternalLink className="size-3" />
                  </a>
                </div>
                {activeReport.websiteIntel.title && (
                  <div className="text-slate-700">页面标题：<strong>{activeReport.websiteIntel.title}</strong></div>
                )}
                {activeReport.websiteIntel.ecommerceStack.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeReport.websiteIntel.ecommerceStack.map((st) => (
                      <span key={st} className="rounded bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">{st}</span>
                    ))}
                  </div>
                )}
                {activeReport.websiteIntel.socialLinks.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {activeReport.websiteIntel.socialLinks.map((link) => (
                      <a key={link} href={link} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                        {link}
                      </a>
                    ))}
                  </div>
                )}
                {activeReport.websiteIntel.markdownExcerpt && (
                  <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded bg-slate-50 p-3 font-sans text-[11px] leading-5 text-slate-600">
                    {activeReport.websiteIntel.markdownExcerpt}
                  </pre>
                )}
              </div>
            )}

            {/* Web Search Citations */}
            {activeReport.searchHits.length > 0 && (
              <div className="rounded-lg border border-slate-200 p-4 text-xs space-y-2">
                <div className="font-semibold text-slate-900">公开联网检索来源（可点击人工核验）</div>
                <div className="space-y-2">
                  {activeReport.searchHits.map((hit, i) => (
                    <div key={i} className="rounded border border-slate-100 bg-slate-50/70 p-2.5">
                      <a href={hit.url} target="_blank" rel="noreferrer" className="font-medium text-blue-700 hover:underline">
                        {hit.title}
                      </a>
                      <div className="text-[11px] text-slate-400">{hit.url} · {hit.provider}</div>
                      {hit.snippet && <p className="mt-1 text-slate-600">{hit.snippet}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
