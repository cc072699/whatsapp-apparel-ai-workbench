// Values from the installed official ai-image-to-image 1.0.23 manifest.
export const OUTPUT_RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'] as const;
export type OutputRatio = typeof OUTPUT_RATIOS[number];

export function closestImageRatio(width: number, height: number): OutputRatio {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
    throw new Error('无法读取图片尺寸，请重新加载样衣图片后重试');
  }
  const ratio = width / height;
  return OUTPUT_RATIOS.reduce((best, candidate) => {
    const [w, h] = candidate.split(':').map(Number);
    const [bw, bh] = best.split(':').map(Number);
    return Math.abs(Math.log(ratio / (w / h))) < Math.abs(Math.log(ratio / (bw / bh))) ? candidate : best;
  });
}

export function readImageRatio(url: string): Promise<OutputRatio> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    const timer = window.setTimeout(() => fail(), 12000);
    const cleanup = () => {
      window.clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
    };
    const fail = () => {
      cleanup();
      reject(new Error('无法读取底图尺寸，请确认图片可正常打开后重试'));
    };
    image.onload = () => {
      cleanup();
      try { resolve(closestImageRatio(image.naturalWidth, image.naturalHeight)); }
      catch (error) { reject(error); }
    };
    image.onerror = fail;
    image.src = url;
  });
}
