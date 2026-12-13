import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authClient } from '@lark-apaas/client-toolkit/auth';
import { useCurrentUserProfile } from '@lark-apaas/client-toolkit/hooks/useCurrentUserProfile';
import { toast } from 'sonner';

export function AccountMenu() {
  const user = useCurrentUserProfile();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function switchAccount() {
    setBusy(true);
    try {
      const result = await authClient.session.signOut();
      if (result.error) throw new Error(result.error.message);
      queries.clear();
      const redirect = authClient.session.redirectToLogin();
      if (redirect.error) throw new Error(redirect.error.message);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : '退出失败，请重试');
      setBusy(false);
    }
  }
  const displayName = user.user_id ? user.name || '当前账号' : '账号';
  return <details className="relative text-[13px]">
    <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700 transition-colors hover:bg-slate-50">
      <span className="flex size-6 items-center justify-center rounded-full bg-[#0a3a78] text-[11px] font-semibold text-white">
        {displayName.slice(0, 1)}
      </span>
      <span className="max-w-32 truncate font-medium">{displayName}</span>
      <span className="text-[10px] text-slate-400">▾</span>
    </summary>
    <div className="absolute right-0 top-full z-50 mt-2 w-72 space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-slate-700 shadow-lg">
      <p className="text-[13px] font-medium">当前登录：{user.user_id ? user.name || '已登录' : '正在读取账号…'}</p>
      {user.email && <p className="break-all text-slate-500">{user.email}</p>}
      <p className="text-xs leading-5 text-slate-500">知识和报价规则由团队共用，聊天与个人跟进按登录账号区分。</p>
      <button disabled={busy} onClick={() => void switchAccount()} className="w-full rounded bg-slate-900 px-3 py-2 text-xs text-white disabled:opacity-50">
        {busy ? '正在退出…' : '退出并切换账号'}
      </button>
      <p className="text-[11px] leading-5 text-slate-400">当前为本地独立运行模式，数据保存在本地嵌入式 PostgreSQL（data/pgdata）。</p>
    </div>
  </details>;
}
