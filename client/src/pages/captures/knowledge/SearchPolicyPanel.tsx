import React, { useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { apiErrorText } from '@/utils/api-error';
import {
  webSearchConfigSchema,
  type SearchProfile,
} from '@shared/api.interface';
import { defaultSearchProfiles } from '@shared/knowledge-engine';
import type { KnowledgePanelProps } from '../KnowledgeConfigPanel';

export function SearchPolicyPanel({
  workspace,
  saving,
  onSaveWorkspace,
}: KnowledgePanelProps) {
  const [draft, setDraft] = useState(workspace.webSearchConfig);
  const [selected, setSelected] = useState('');
  const [notice, setNotice] = useState('');
  const profiles = draft.profiles || defaultSearchProfiles();
  const active =
    profiles.find((profile) => profile.id === selected) || profiles[0];
  const enabledCount = profiles.filter((profile) => profile.enabled).length;

  function updateProfile(patch: Partial<SearchProfile>) {
    if (!active) return;
    setDraft((prev) => ({
      ...prev,
      profiles: profiles.map((profile) =>
        profile.id === active.id ? { ...profile, ...patch } : profile,
      ),
    }));
  }

  async function save() {
    try {
      const result = webSearchConfigSchema.safeParse({ ...draft, profiles });
      if (!result.success) throw new Error(result.error.issues[0].message);
      await onSaveWorkspace({ ...workspace, webSearchConfig: result.data });
      setNotice('检索策略已保存，对全体同事生效。');
    } catch (error) {
      setNotice(apiErrorText(error));
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <h3 className="text-[14px] font-semibold text-slate-900">联网核实</h3>
          <p className="mt-0.5 text-[12px] text-slate-600">
            共 {profiles.length} 个场景 · {enabledCount} 个已启用
          </p>
        </div>
        <Button size="sm" disabled={saving} onClick={() => void save()}>
          <Save />
          保存策略
        </Button>
      </div>

      {notice && (
        <p
          role="status"
          className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-[12px] text-amber-800"
        >
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
        <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
          <input
            className="size-4 rounded border-slate-300 accent-[#0a3a78]"
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) =>
              setDraft({ ...draft, enabled: event.target.checked })
            }
          />
          启用联网核实
        </label>
        <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
          <input
            className="size-4 rounded border-slate-300 accent-[#0a3a78]"
            type="checkbox"
            checked={draft.requireSource !== false}
            onChange={(event) =>
              setDraft({ ...draft, requireSource: event.target.checked })
            }
          />
          结果必须包含来源
        </label>
        <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
          <input
            className="size-4 rounded border-slate-300 accent-[#0a3a78]"
            type="checkbox"
            checked={draft.injectIntoReply}
            onChange={(event) =>
              setDraft({ ...draft, injectIntoReply: event.target.checked })
            }
          />
          已确认结果可辅助回复
        </label>
        <span className="ml-auto text-[12px] text-slate-600">
          最多 30 个场景
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="flex max-h-60 w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 md:max-h-none md:w-[286px] md:border-b-0 md:border-r">
          <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5">
            <span className="text-[12px] font-semibold text-slate-700">
              检索场景
            </span>
            <button
              type="button"
              disabled={profiles.length >= 30}
              className="inline-flex h-7 items-center gap-1 rounded px-2 text-[12px] font-medium text-[#0a3a78] transition hover:bg-blue-50 disabled:opacity-50"
              onClick={() => {
                const profile: SearchProfile = {
                  id: `search-${crypto.randomUUID()}`,
                  name: '新增检索场景',
                  triggerKeywords: '',
                  domains: '',
                  instruction: '',
                  freshnessHours: 168,
                  enabled: false,
                };
                setDraft({
                  ...draft,
                  profiles: [...profiles, profile],
                });
                setSelected(profile.id);
              }}
            >
              <Plus className="size-3.5" />
              新增
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {profiles.map((profile) => (
              <button
                key={profile.id}
                type="button"
                aria-pressed={profile.id === active?.id}
                onClick={() => setSelected(profile.id)}
                className={`mb-1 block w-full rounded-md border px-3 py-2.5 text-left transition ${
                  profile.id === active?.id
                    ? 'border-blue-200 bg-white shadow-sm'
                    : 'border-transparent hover:border-slate-200 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-[13px] font-medium text-slate-800">
                    {profile.name}
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-medium ${
                      profile.enabled
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {profile.enabled ? '已启用' : '已停用'}
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-slate-600">
                  结果有效 {profile.freshnessHours} 小时
                </p>
              </button>
            ))}
          </div>
        </aside>

        <div className="min-w-0 flex-1 overflow-y-auto bg-white">
          {active ? (
            <div className="mx-auto max-w-4xl p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-[16px] font-semibold text-slate-900">
                      {active.name}
                    </h3>
                    <span
                      className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium ${
                        active.enabled
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {active.enabled ? '已启用' : '已停用'}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-slate-600">
                    联网结果需业务员确认后，方可辅助回复。
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-4">
                <section className="rounded-lg border border-slate-200 p-4">
                  <h4 className="text-[13px] font-semibold text-slate-900">
                    基础信息
                  </h4>
                  <div className="mt-3 grid gap-4 md:grid-cols-[1fr_220px]">
                    <label className="text-[12px] font-medium text-slate-600">
                      场景名称
                      <Input
                        className="mt-1.5 h-10 text-[13px]"
                        maxLength={100}
                        value={active.name}
                        onChange={(event) =>
                          updateProfile({ name: event.target.value })
                        }
                      />
                    </label>
                    <label className="text-[12px] font-medium text-slate-600">
                      结果有效时长（小时）
                      <Input
                        className="mt-1.5 h-10 text-[13px]"
                        type="number"
                        min={1}
                        max={8760}
                        value={active.freshnessHours}
                        onChange={(event) =>
                          updateProfile({
                            freshnessHours: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                </section>

                <section className="rounded-lg border border-slate-200 p-4">
                  <h4 className="text-[13px] font-semibold text-slate-900">
                    检索范围
                  </h4>
                  <div className="mt-3 space-y-4">
                    <label className="block text-[12px] font-medium text-slate-600">
                      建议触发词
                      <Textarea
                        maxLength={1000}
                        rows={3}
                        className="mt-1.5 min-h-20 text-[13px] leading-6"
                        value={active.triggerKeywords}
                        onChange={(event) =>
                          updateProfile({
                            triggerKeywords: event.target.value,
                          })
                        }
                        placeholder="中英文均可，用逗号分隔"
                      />
                    </label>
                    <label className="block text-[12px] font-medium text-slate-600">
                      优先来源域名
                      <Input
                        className="mt-1.5 h-10 text-[13px]"
                        maxLength={1000}
                        value={active.domains}
                        onChange={(event) =>
                          updateProfile({ domains: event.target.value })
                        }
                        placeholder="如 iso.org, iccwbo.org"
                      />
                    </label>
                  </div>
                </section>

                <section className="rounded-lg border border-slate-200 p-4">
                  <h4 className="text-[13px] font-semibold text-slate-900">
                    核实要求
                  </h4>
                  <label className="mt-3 block text-[12px] font-medium text-slate-600">
                    该场景需要核实的内容
                    <Textarea
                      maxLength={1500}
                      rows={5}
                      className="mt-1.5 min-h-28 text-[13px] leading-6"
                      value={active.instruction}
                      onChange={(event) =>
                        updateProfile({ instruction: event.target.value })
                      }
                      placeholder="写明需要核实的事实、口径边界和输出要求"
                    />
                  </label>
                </section>

                <details className="rounded-lg border border-slate-200 p-4">
                  <summary className="cursor-pointer text-[13px] font-semibold text-slate-900">
                    高级设置
                  </summary>
                  <div className="mt-4 grid gap-4 md:grid-cols-[1fr_180px]">
                    <label className="text-[12px] font-medium text-slate-600">
                      通用触发词
                      <Input
                        className="mt-1.5 h-10 text-[13px]"
                        maxLength={3000}
                        value={draft.autoSuggestTriggers}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            autoSuggestTriggers: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label className="text-[12px] font-medium text-slate-600">
                      结果篇幅上限（字）
                      <Input
                        className="mt-1.5 h-10 text-[13px]"
                        type="number"
                        min={200}
                        max={4000}
                        value={draft.maxResultChars || 1200}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            maxResultChars: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label className="text-[12px] font-medium text-slate-600 md:col-span-2">
                      通用提炼要求
                      <Textarea
                        maxLength={3000}
                        rows={4}
                        className="mt-1.5 min-h-24 text-[13px] leading-6"
                        value={draft.defaultInstruction}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            defaultInstruction: event.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                </details>
              </div>

              <div className="sticky bottom-0 mt-4 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white/95 py-3 backdrop-blur">
                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
                  <input
                    className="size-4 rounded border-slate-300 accent-[#0a3a78]"
                    type="checkbox"
                    checked={active.enabled}
                    onChange={(event) =>
                      updateProfile({ enabled: event.target.checked })
                    }
                  />
                  启用此场景
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto text-red-600 hover:bg-red-50 hover:text-red-700"
                  onClick={() => {
                    setDraft({
                      ...draft,
                      profiles: profiles.filter(
                        (profile) => profile.id !== active.id,
                      ),
                    });
                    setSelected('');
                  }}
                >
                  移除此场景
                </Button>
              </div>
            </div>
          ) : (
            <div className="px-5 py-12 text-center">
              <p className="text-[13px] font-medium text-slate-700">
                尚未配置检索场景
              </p>
              <p className="mt-1 text-[12px] text-slate-600">
                从左侧新增场景后开始配置。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
