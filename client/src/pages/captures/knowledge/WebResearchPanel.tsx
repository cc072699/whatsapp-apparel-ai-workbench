import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Markdown } from '@/components/ui/markdown';
import { apiErrorText } from '@/utils/api-error';
import type { SearchRecord, WorkspaceState } from '@shared/api.interface';
import {
  defaultSearchProfiles,
  searchInstruction,
  searchRecordReady,
  suggestSearchProfiles,
} from '@shared/knowledge-engine';

interface Props {
  workspace: WorkspaceState;
  conversationKey: string;
  latestQuestion?: string;
  running: boolean;
  saving: boolean;
  streamText: string;
  onRun: (input: {
    conversationKey: string;
    queryText: string;
    instruction: string;
    profileId?: string;
    freshnessHours?: number;
  }) => Promise<SearchRecord>;
  onSave: (record: SearchRecord) => Promise<WorkspaceState>;
  onRegenerate: () => void;
}
export function WebResearchPanel({
  workspace,
  conversationKey,
  latestQuestion,
  running,
  saving,
  streamText,
  onRun,
  onSave,
  onRegenerate,
}: Props) {
  const profiles = (
    workspace.webSearchConfig.profiles || defaultSearchProfiles()
  ).filter((profile) => profile.enabled);
  const [profileId, setProfileId] = useState('');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const suggested = suggestSearchProfiles(
    workspace.webSearchConfig,
    latestQuestion || '',
  );
  const profile =
    profiles.find((item) => item.id === profileId) ||
    suggested[0] ||
    profiles[0];
  const records = workspace.searchRecords.filter(
    (record) => record.conversationKey === conversationKey,
  );
  async function run() {
    setNotice('');
    try {
      if (!workspace.webSearchConfig.enabled)
        throw new Error('联网核实已在配置中关闭');
      await onRun({
        conversationKey,
        queryText: query.trim(),
        instruction: searchInstruction(workspace, profile),
        profileId: profile?.id,
        freshnessHours: profile?.freshnessHours || 24,
      });
      setNotice('已保存检索结果。请打开来源核实；确认后才会用于下次回复。');
    } catch (error) {
      setNotice(apiErrorText(error));
    }
  }
  async function saveReview(record: SearchRecord, approved: boolean) {
    setNotice('');
    try {
      const next: SearchRecord = {
        ...record,
        reviewStatus: approved ? 'approved' : 'draft',
        attachedToReply: approved,
      };
      if (
        approved &&
        !searchRecordReady(
          next,
          Date.now(),
          workspace.webSearchConfig.requireSource !== false,
        )
      ) {
        throw new Error(
          '结果已过期或缺少来源链接，不能确认使用。请重新检索并核对来源。',
        );
      }
      await onSave(next);
      setNotice(
        approved
          ? '已确认使用。点击“按已确认资料重新生成”，更新当前回复草稿。'
          : '已停用这条联网参考。',
      );
    } catch (error) {
      setNotice(apiErrorText(error));
    }
  }
  return (
    <div className="flex-1 space-y-4 overflow-y-auto bg-white p-4">
      <p className="text-xs leading-6 text-slate-500">
        只检索公开行业问题，请勿输入客户名称、联系方式、完整聊天或企业内部报价。搜索结论不能替代企业政策，来源与发布时间仍需人工核实。
      </p>
      {suggested.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          根据最新问题建议核实：
          {suggested.map((item) => (
            <button
              key={item.id}
              type="button"
              className="rounded border px-2 py-1 text-blue-600"
              onClick={() => {
                setProfileId(item.id);
                setQuery(`${item.name} 官方资料与适用范围`);
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="联网核实场景"
          className="h-8 rounded border px-2 text-xs"
          value={profile?.id || ''}
          onChange={(event) => setProfileId(event.target.value)}
        >
          {profiles.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <Input
          value={query}
          maxLength={500}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="例如：GOTS认证适用范围及证书核验方式"
          className="h-8 min-w-48 flex-1 text-xs"
        />
        <Button
          size="sm"
          disabled={
            running || !query.trim() || !workspace.webSearchConfig.enabled
          }
          onClick={() => void run()}
        >
          {running ? '联网核实中…' : '检索并保存'}
        </Button>
      </div>
      {profile && (
        <p className="text-[11px] text-slate-500">
          {profile.instruction} · 本场景结果有效 {profile.freshnessHours} 小时
        </p>
      )}
      {!workspace.webSearchConfig.enabled && (
        <p className="text-xs text-amber-800">
          联网检索已关闭，可到知识配置中开启。
        </p>
      )}
      {notice && (
        <p role="status" className="text-xs text-amber-800">
          {notice}
        </p>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={running || saving}
        onClick={onRegenerate}
      >
        按已确认资料重新生成回复
      </Button>
      {streamText && (
        <div className="rounded border border-blue-100 bg-blue-50/30 p-3">
          <Markdown className="text-xs leading-6">{streamText}</Markdown>
        </div>
      )}
      {!records.length && (
        <p className="text-xs text-slate-400">此会话暂无检索记录。</p>
      )}
      {records.map((record) => {
        const usable = searchRecordReady(
          record,
          Date.now(),
          workspace.webSearchConfig.requireSource !== false,
        );
        const expired =
          !record.expiresAt || Date.parse(record.expiresAt) <= Date.now();
        return (
          <article
            key={record.id}
            className="space-y-2 rounded border border-slate-200 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <strong>{record.query}</strong>
              <span className="text-slate-500">
                {expired
                  ? '已过期／旧记录未设有效期'
                  : usable
                    ? '已确认使用'
                    : '待确认'}
              </span>
            </div>
            <Markdown className="text-xs leading-6 text-slate-700">
              {record.resultSummary}
            </Markdown>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
              <span>检索：{new Date(record.searchedAt).toLocaleString()}</span>
              <span>
                到期：
                {record.expiresAt
                  ? new Date(record.expiresAt).toLocaleString()
                  : '未设置'}
              </span>
              <button
                type="button"
                disabled={saving || expired}
                className="text-blue-600 disabled:text-slate-400"
                onClick={() => void saveReview(record, !usable)}
              >
                {usable ? '停止用于回复' : '我已核实来源，确认使用'}
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
