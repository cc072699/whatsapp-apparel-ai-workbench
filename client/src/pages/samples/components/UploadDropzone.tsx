import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Image } from '@/components/ui/image';
import { cn } from '@/lib/utils';
import { formatFileSize } from '@/pages/samples/lib/helpers';

interface UploadDropzoneProps {
  file: File | null;
  onFileChange: (file: File | null) => void;
  className?: string;
  compact?: boolean;
  label?: string;
}

/** 图片上传区：点击选择 / 拖拽上传 / 手机拍照，选中后本地预览，可移除重选 */
export default function UploadDropzone({ file, onFileChange, className, compact = false, label }: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pickFile = (next: File | null | undefined) => {
    if (!next) return;
    if (!next.type.startsWith('image/')) {
      toast.error('请选择图片文件（JPG / PNG / WebP 等）');
      return;
    }
    onFileChange(next);
  };

  const openPicker = () => inputRef.current?.click();

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragOver(false);
    pickFile(event.dataTransfer.files?.[0]);
  };

  return (
    <div className={className}>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          pickFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {file && previewUrl ? (
        <div className="relative overflow-hidden rounded-xl border bg-card shadow-xs">
          <button type="button" onClick={openPicker} className="block w-full" aria-label="重新选择图片">
            <div className={cn('w-full', compact ? 'aspect-[4/3]' : 'aspect-[3/4]')}>
              <Image src={previewUrl} alt="图片预览" className="h-full w-full object-cover" />
            </div>
          </button>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/60 to-transparent px-3 pb-2.5 pt-8">
            <span className="truncate text-xs text-white/90">{file.name}</span>
            <span className="ml-auto shrink-0 text-xs text-white/70">{formatFileSize(file.size)}</span>
          </div>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="!absolute right-2 top-2 z-20 size-7 rounded-full shadow-sm"
            onClick={() => onFileChange(null)}
            aria-label="移除图片"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={openPicker}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={cn(
            'flex w-full flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed px-6 text-center transition-colors',
            compact ? 'py-8' : 'py-12',
            dragOver ? 'border-primary bg-primary/5' : 'border-border bg-card/60 hover:border-primary/50 hover:bg-primary/5',
          )}
        >
          <span className="grid size-11 place-items-center rounded-full bg-primary/10 text-primary">
            <ImagePlus className="size-5" />
          </span>
          <span className="text-sm font-medium">{label ?? '点击或拖拽上传样衣图片'}</span>
          <span className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <Camera className="size-3.5 shrink-0" />
            手机可拍照或从相册选择 · 支持 JPG / PNG / WebP
          </span>
        </button>
      )}
    </div>
  );
}
