import { Link } from '@/pages/samples/navigation';
import { AlertTriangle, RefreshCw, SearchX, Shirt, Unplug, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/** 样衣库加载骨架屏 */
export function LoadingCards() {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-6 xl:grid-cols-4">
      {Array.from({ length: 8 }).map((_, index) => (
        <Card key={index} className="overflow-hidden">
          <Skeleton className="aspect-[3/4] w-full rounded-none" />
          <CardContent className="space-y-3 p-4">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-5 w-1/2" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** 空样衣库引导态 */
export function EmptyLibrary() {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center md:py-20">
      <div className="flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Shirt className="size-8" />
      </div>
      <h3 className="mt-5 text-lg font-semibold">样衣库还是空的</h3>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
        上传第一件样衣照片，AI 会自动识别品类、颜色、领型等标签，人工确认后即可入库。
      </p>
      <Button asChild className="mt-6">
        <Link to="/upload">
          <Upload className="size-4" />
          上传第一件样衣
        </Link>
      </Button>
    </div>
  );
}

interface RuntimeUnavailableNoticeProps {
  onRetry?: () => void;
  detail?: string;
}

/**
 * 插件运行时不可达时的降级提示（如本地开发地址直访无 __runtime__ 端点、网络断开）。
 * 保持诚实：不伪造数据、不假装同步成功，仅说明当前环境限制并保留重试与导航出路。
 */
export function RuntimeUnavailableNotice({ onRetry, detail }: RuntimeUnavailableNoticeProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 px-6 py-14 text-center md:py-16">
      <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Unplug className="size-7" />
      </div>
      <h3 className="mt-4 text-base font-semibold">未连接到本地样衣服务</h3>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        当前访问地址无法连接本地后端服务，样衣库读写与 AI 能力暂不可用。
        请确认本地工作台服务已启动后重试。
      </p>
      {detail ? (
        <p className="mt-1.5 max-w-lg break-all text-xs text-muted-foreground/70">{detail}</p>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        {onRetry ? (
          <Button variant="outline" onClick={onRetry}>
            <RefreshCw className="size-4" />
            重试
          </Button>
        ) : null}
        <Button asChild>
          <Link to="/upload">
            <Upload className="size-4" />
            先去上传样衣
          </Link>
        </Button>
      </div>
    </div>
  );
}

interface ErrorNoticeProps {
  title: string;
  message: string;
  onRetry?: () => void;
  hint?: string;
}

/** 真实错误提示（保留原始错误信息，不伪造成功） */
export function ErrorNotice({ title, message, onRetry, hint }: ErrorNoticeProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-14 text-center md:py-16">
      <div className="flex size-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <AlertTriangle className="size-7" />
      </div>
      <h3 className="mt-4 text-base font-semibold">{title}</h3>
      <p className="mt-2 max-w-lg break-all text-sm text-muted-foreground">{message}</p>
      {hint ? <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-muted-foreground/80">{hint}</p> : null}
      {onRetry ? (
        <Button variant="outline" className="mt-5" onClick={onRetry}>
          <RefreshCw className="size-4" />
          重试
        </Button>
      ) : null}
    </div>
  );
}

/** 搜索无结果态 */
export function SearchEmptyResult({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 px-6 py-14 text-center md:py-16">
      <div className="flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <SearchX className="size-7" />
      </div>
      <h3 className="mt-4 text-base font-semibold">暂未找到相关样衣</h3>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
        可以换个说法再试试，例如「黑色圆领短袖 T 恤」，或清除筛选条件浏览全部样衣。
      </p>
      <Button variant="outline" className="mt-5" onClick={onClear}>
        清空搜索与筛选
      </Button>
    </div>
  );
}
