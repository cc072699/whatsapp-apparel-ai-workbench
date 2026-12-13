import { Link } from '@/pages/samples/navigation';
import { motion } from 'framer-motion';
import { ImageOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Image } from '@/components/ui/image';
import { formatDate, splitCraftText } from '@/pages/samples/lib/helpers';
import type { ISampleItem } from '@/pages/samples/types';

interface SampleCardProps {
  sample: ISampleItem;
  index?: number;
  matchCount?: number;
}

/** 样衣图片卡片：缩略图 + 编号 + 品类 + 颜色 + 工艺标签，点击进入详情 */
export default function SampleCard({ sample, index = 0, matchCount }: SampleCardProps) {
  const crafts = splitCraftText(sample.craft);
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.4, delay: Math.min(index * 0.04, 0.3), ease: [0.16, 1, 0.3, 1] }}
      className="h-full"
    >
      <Link to={`/sample/${sample.id}`} className="group block h-full">
        <Card className="h-full overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
          <div className="relative aspect-[3/4] w-full overflow-hidden bg-muted">
            {sample.imageUrl ? (
              <Image
                src={sample.imageUrl}
                alt={sample.code || '样衣'}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
                <ImageOff className="size-7" />
                <span className="text-xs">暂无图片</span>
              </div>
            )}
            {typeof matchCount === 'number' && matchCount > 0 ? (
              <span className="absolute left-2 top-2 z-10 rounded-full bg-primary/95 px-2 py-0.5 text-xs font-medium text-primary-foreground shadow-sm">
                匹配 {matchCount} 项
              </span>
            ) : null}
            <span className="absolute inset-0 hidden items-center justify-center bg-black/0 text-xs font-medium text-white opacity-0 transition-all duration-300 group-hover:bg-black/25 group-hover:opacity-100 md:flex">
              查看详情
            </span>
          </div>
          <CardContent className="space-y-2.5 p-3 md:p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{sample.code || '未编号'}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{formatDate(sample.createdAt)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {sample.category ? (
                <Badge variant="secondary" className="max-w-full truncate">
                  {sample.category}
                </Badge>
              ) : null}
              {sample.color ? <span className="truncate text-sm text-foreground/80">{sample.color}</span> : null}
            </div>
            {crafts.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {crafts.slice(0, 3).map((craft) => (
                  <span key={craft} className="max-w-full truncate rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    {craft}
                  </span>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </Link>
    </motion.div>
  );
}
