import { useState } from 'react';
import { useNavigate } from '@/pages/samples/navigation';
import { toast } from 'sonner';
import { AlertTriangle, Copy, Home, RotateCcw } from 'lucide-react';
import { copyToClipboard } from '@lark-apaas/client-toolkit';
import { Button } from '@/components/ui/button';
import ActionButton from '@/pages/samples/components/ActionButton';

interface PageErrorFallbackProps {
  error: Error;
  resetErrorBoundary: () => void;
}

/**
 * 页面级错误边界降级 UI：显示真实错误信息与堆栈摘要（可复制），
 * 提供重试 / 返回样衣库出路，避免笼统的「页面出错了」掩盖根因。
 */
export default function PageErrorFallback({ error, resetErrorBoundary }: PageErrorFallbackProps) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);

  const message = error?.message ?? String(error ?? '未知错误');
  const stack = error?.stack ?? '';

  const handleCopy = async () => {
    try {
      await copyToClipboard(`[${new Date().toISOString()}] ${message}\n\n${stack}`);
      setCopied(true);
      toast.success('错误详情已复制，可反馈给开发排查');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('复制失败，请手动选中错误信息复制');
    }
  };

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-xl rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center md:py-12">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertTriangle className="size-7" />
        </div>
        <h3 className="mt-4 text-base font-semibold">页面渲染出现异常</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          请查看上方保存状态；已提交的请求可能仍在执行，可先核对结果，避免重复新增。
        </p>
        <p className="mt-4 break-all rounded-lg border bg-card px-3.5 py-2.5 text-left font-mono text-xs leading-relaxed text-destructive">
          {message}
        </p>
        {stack ? (
          <details className="mt-2.5 rounded-lg border bg-card px-3.5 py-2 text-left">
            <summary className="cursor-pointer select-none text-xs text-muted-foreground">展开错误堆栈</summary>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-muted-foreground">
              {stack}
            </pre>
          </details>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Button variant="outline" onClick={resetErrorBoundary}>
            <RotateCcw className="size-4" />
            重试当前页
          </Button>
          <Button
            onClick={() => {
              resetErrorBoundary();
              navigate('/');
            }}
          >
            <Home className="size-4" />
            返回样衣库
          </Button>
          <ActionButton variant="ghost" icon={<Copy className="size-4" />} onClick={() => void handleCopy()}>
            {copied ? '已复制' : '复制错误详情'}
          </ActionButton>
        </div>
      </div>
    </div>
  );
}
