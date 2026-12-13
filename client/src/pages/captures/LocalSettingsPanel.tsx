import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  Chrome,
  Database,
  Download,
  Image as ImageIcon,
  KeyRound,
  RefreshCw,
  Save,
} from 'lucide-react';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { exportWorkspaceBackup } from '@/api/captures';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

interface LocalStatus {
  llmConfigured: boolean;
  baseUrl: string;
  fastModel: string;
  strongModel: string;
  imageModelConfigured: boolean;
  imageBaseUrl: string;
  imageModel: string;
  firecrawlConfigured: boolean;
  jinaConfigured: boolean;
  tavilyConfigured: boolean;
  feishuWebhookConfigured: boolean;
}

interface HealthInfo {
  ok: boolean;
  timestamp: string;
  uptimeSec: number;
  memoryMb: number;
  database: string;
  llmConfigured: boolean;
  fastModel: string;
  strongModel: string;
  imageModelConfigured: boolean;
  imageBaseUrl: string;
  imageModel: string;
  ragDocs: number;
  ragChunks: number;
  sampleCount: number;
  feishuBitableBound: boolean;
}

export const LocalSettingsPanel: React.FC = () => {
  const [status, setStatus] = useState<LocalStatus | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmBaseUrl, setLlmBaseUrl] = useState('https://api.deepseek.com/v1');
  const [llmFastModel, setLlmFastModel] = useState('sensenova-6.8-flash-lite');
  const [llmStrongModel, setLlmStrongModel] = useState('sensenova-6.8-flash');
  const [imageApiKey, setImageApiKey] = useState('');
  const [imageBaseUrl, setImageBaseUrl] = useState('https://api.openai.com/v1');
  const [imageModel, setImageModel] = useState('gpt-image-1');
  const [firecrawlApiKey, setFirecrawlApiKey] = useState('');
  const [jinaApiKey, setJinaApiKey] = useState('');
  const [tavilyApiKey, setTavilyApiKey] = useState('');
  const [feishuWebhookUrl, setFeishuWebhookUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  const load = async () => {
    const [res, hRes] = await Promise.all([
      axiosForBackend.get<LocalStatus>('/api/local-capabilities/status'),
      axiosForBackend.get<HealthInfo>('/api/local-capabilities/health'),
    ]);
    setStatus(res.data);
    setHealth(hRes.data);
    setLlmBaseUrl(res.data.baseUrl || 'https://api.deepseek.com/v1');
    setLlmFastModel(res.data.fastModel || 'sensenova-6.8-flash-lite');
    setLlmStrongModel(res.data.strongModel || 'sensenova-6.8-flash');
    setImageBaseUrl(res.data.imageBaseUrl || 'https://api.openai.com/v1');
    setImageModel(res.data.imageModel || 'gpt-image-1');
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await axiosForBackend.post<LocalStatus>('/api/local-capabilities/config', {
        llmApiKey: llmApiKey.trim() || undefined,
        llmBaseUrl: llmBaseUrl.trim() || undefined,
        llmFastModel: llmFastModel.trim() || undefined,
        llmStrongModel: llmStrongModel.trim() || undefined,
        imageApiKey: imageApiKey.trim() || undefined,
        imageBaseUrl: imageBaseUrl.trim() || undefined,
        imageModel: imageModel.trim() || undefined,
        firecrawlApiKey: firecrawlApiKey.trim() || undefined,
        jinaApiKey: jinaApiKey.trim() || undefined,
        tavilyApiKey: tavilyApiKey.trim() || undefined,
        feishuWebhookUrl: feishuWebhookUrl.trim() || undefined,
      });
      setStatus(res.data);
      setLlmApiKey('');
      setImageApiKey('');
      setFirecrawlApiKey('');
      setJinaApiKey('');
      setTavilyApiKey('');
      setFeishuWebhookUrl('');
      toast.success('配置已保存并持久化写入本地 .env');
      void load();
    } catch (err: any) {
      toast.error(err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleExportSnapshot = async () => {
    setExporting(true);
    try {
      const snapshot = await exportWorkspaceBackup();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `workbench-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('全量业务数据快照已导出');
    } catch (err: any) {
      toast.error(err?.message || '导出备份失败');
    } finally {
      setExporting(false);
    }
  };

  const handleTestWebhook = async () => {
    try {
      const res = await axiosForBackend.post<{ ok?: boolean; mode?: string; message?: string }>(
        '/api/local-capabilities/test-webhook',
      );
      if (res.data.mode === 'dry_run') {
        toast.info(res.data.message || '尚未填写 FEISHU_WEBHOOK_URL');
      } else if (res.data.ok) {
        toast.success('飞书群机器人测试消息已送达');
      } else {
        toast.error('飞书 Webhook 推送失败，请检查 URL');
      }
    } catch (err: any) {
      toast.error(err?.message || '测试推送失败');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#f4f6f9] p-5">
      <div className="mx-auto max-w-4xl space-y-4">
        {/* 生产运行健康监控与灾备面板 */}
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <Activity className="size-4 text-emerald-600" />
              <h2 className="text-[14px] font-semibold text-slate-900">本地生产节点运行监控与数据灾备</h2>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => void load()} className="h-7 text-xs">
                <RefreshCw className="mr-1 size-3" /> 刷新状态
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleTestWebhook()}
                className="h-7 text-xs"
              >
                <Bell className="mr-1 size-3" /> 测试飞书群通知
              </Button>
              <Button
                size="sm"
                disabled={exporting}
                onClick={() => void handleExportSnapshot()}
                className="h-7 bg-[#0a3a78] text-xs text-white hover:bg-[#082f63]"
              >
                <Download className="mr-1 size-3" /> {exporting ? '打包中...' : '导出全量备份 JSON'}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs md:grid-cols-4">
            <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] text-slate-500">数据库引擎</div>
              <div className="mt-0.5 flex items-center gap-1 font-semibold text-emerald-700">
                <Database className="size-3.5" /> PGlite 持久化正常
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                内存 {health?.memoryMb ?? '--'} MB · 运行 {health ? `${Math.floor(health.uptimeSec / 60)}m` : '--'}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] text-slate-500">飞书 Wiki Hybrid RAG</div>
              <div className="mt-0.5 font-mono font-semibold text-slate-900">
                {health?.ragDocs ?? 0} 篇文档 / {health?.ragChunks ?? 0} 切片
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">BM25 + 语义向量 + RRF</div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] text-slate-500">3D 隐形人台样衣库</div>
              <div className="mt-0.5 font-mono font-semibold text-slate-900">
                {health?.sampleCount ?? 0} 款高清样衣在库
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">
                图片模型：{health?.imageModelConfigured ? health.imageModel : '未配置（仅改款/抠图需配）'}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[11px] text-slate-500">主备大模型路由</div>
              <div className="mt-0.5 truncate font-mono font-semibold text-slate-900">
                {health?.fastModel || '--'}
              </div>
              <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                Strong: {health?.strongModel || '--'}
              </div>
            </div>
          </div>
        </div>

        {/* 大模型与外部情报源配置 */}
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-[#0a3a78]" />
              <h2 className="text-[14px] font-semibold text-slate-900">
                大模型网关与联网背调配置（已同步智能客服项目密钥）
              </h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                status?.llmConfigured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
              }`}
            >
              {status?.llmConfigured ? '真大模型已连接' : '尚未配置 LLM_API_KEY'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                LLM_API_KEY（留空则保持当前已保存的 Key）
              </label>
              <Input
                type="password"
                value={llmApiKey}
                onChange={(e) => setLlmApiKey(e.target.value)}
                placeholder="sk-..."
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                LLM_BASE_URL（OpenAI 兼容接口）
              </label>
              <Input
                value={llmBaseUrl}
                onChange={(e) => setLlmBaseUrl(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Fast 模型（会话分析 / 回复草稿 / 样衣语义检索）
              </label>
              <Input
                value={llmFastModel}
                onChange={(e) => setLlmFastModel(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Strong 模型（客户背调综合研判 / 样衣识图打标 / 长会话纪要）
              </label>
              <Input
                value={llmStrongModel}
                onChange={(e) => setLlmStrongModel(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>

          {/* 样衣图片模型独立配置区 */}
          <div className="border-t border-slate-100 pt-4">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ImageIcon className="size-4 text-[#0a3a78]" />
                <span className="text-xs font-semibold text-slate-800">
                  样衣图片模型配置（AI 智能改款 / 扩图 / 抠图专用）
                </span>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  status?.imageModelConfigured
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {status?.imageModelConfigured ? '图片模型已连接' : '未配置 · 仅影响 AI 改款与抠图'}
              </span>
            </div>
            <p className="mb-3 text-[11px] leading-5 text-slate-500">
              样衣库的「16 款高清展示、上传样衣、自然语言智能搜索、AI 识图打标」已直接复用上方文本/视觉大模型；仅「AI 改款/扩图/去背景抠图」需要生图接口（支持 OpenAI <code className="rounded bg-slate-100 px-1">gpt-image-1</code>、SiliconFlow FLUX、豆包 Seedream 等兼容 <code className="rounded bg-slate-100 px-1">/images/edits</code> 或 <code className="rounded bg-slate-100 px-1">/images/generations</code> 接口）。
            </p>
            <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-3">
              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  IMAGE_API_KEY（留空则保持当前配置）
                </label>
                <Input
                  type="password"
                  value={imageApiKey}
                  onChange={(e) => setImageApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  IMAGE_BASE_URL（生图网关地址）
                </label>
                <Input
                  value={imageBaseUrl}
                  onChange={(e) => setImageBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  IMAGE_MODEL（生图/编辑模型名称）
                </label>
                <Input
                  value={imageModel}
                  onChange={(e) => setImageModel(e.target.value)}
                  placeholder="gpt-image-1 / black-forest-labs/FLUX.1-dev"
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="mb-2 text-xs font-semibold text-slate-700">
              可选增强引擎 Key（默认已启用免费的 IETF RDAP + DNS MX + Jina Reader 公开核验）
            </div>
            <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
              <div>
                <label className="mb-1 block text-slate-600">
                  FIRECRAWL_API_KEY {status?.firecrawlConfigured ? '（已配置）' : '（可选，深度官网抓取）'}
                </label>
                <Input
                  type="password"
                  value={firecrawlApiKey}
                  onChange={(e) => setFirecrawlApiKey(e.target.value)}
                  placeholder="fc-..."
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-600">
                  TAVILY_API_KEY {status?.tavilyConfigured ? '（已配置）' : '（可选，高质量联网检索）'}
                </label>
                <Input
                  type="password"
                  value={tavilyApiKey}
                  onChange={(e) => setTavilyApiKey(e.target.value)}
                  placeholder="tvly-..."
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-600">
                  JINA_API_KEY {status?.jinaConfigured ? '（已配置）' : '（可选，提高 r.jina.ai 额度）'}
                </label>
                <Input
                  type="password"
                  value={jinaApiKey}
                  onChange={(e) => setJinaApiKey(e.target.value)}
                  placeholder="jina_..."
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-600">
                  FEISHU_WEBHOOK_URL {status?.feishuWebhookConfigured ? '（已配置）' : '（可选，飞书群提醒推送）'}
                </label>
                <Input
                  value={feishuWebhookUrl}
                  onChange={(e) => setFeishuWebhookUrl(e.target.value)}
                  placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              disabled={saving}
              onClick={() => void handleSave()}
              className="bg-[#0a3a78] text-white hover:bg-[#082f63]"
            >
              <Save className="mr-1.5 size-3.5" /> {saving ? '保存中…' : '保存并写入本地 .env'}
            </Button>
          </div>
        </div>

        <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-5 text-xs text-slate-600 shadow-2xs">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
            <Chrome className="size-4 text-[#0a3a78]" /> 浏览器插件（MV3 独立版）协同说明
          </div>
          <p className="leading-6">
            插件目录位于项目根下 <code className="rounded bg-slate-100 px-1.5 py-0.5">extension/</code>（打包产物{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5">dist/whatsapp-sales-extension.zip</code>
            ），支持在 WhatsApp Web 右侧抽屉内直接完成<strong>AI 回复拟定、16 款服装 ERP 快速报价、实时客户背调、以及客户建档同步飞书多维表</strong>。
          </p>
          <div className="flex items-center gap-1.5 font-medium text-emerald-700">
            <CheckCircle2 className="size-3.5" /> 所有聊天数据与客户台账均落盘于本地 data/pgdata，并可按需双向同步至你个人的飞书多维表与 Wiki 知识库。
          </div>
        </div>
      </div>
    </div>
  );
};
