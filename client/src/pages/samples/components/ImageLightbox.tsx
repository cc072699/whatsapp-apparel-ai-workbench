import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Image } from '@/components/ui/image';

interface ImageLightboxProps {
  open: boolean;
  url: string;
  title?: string;
  onClose: () => void;
}

/** 图片放大预览弹窗 */
export default function ImageLightbox({ open, url, title, onClose }: ImageLightboxProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="max-w-4xl">
        <DialogTitle className="text-left">{title ?? '图片预览'}</DialogTitle>
        <DialogDescription className="sr-only">点击空白区域或关闭按钮退出预览</DialogDescription>
        {url ? (
          <Image src={url} alt={title ?? '图片预览'} className="max-h-[70vh] w-full rounded-lg object-contain" />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
