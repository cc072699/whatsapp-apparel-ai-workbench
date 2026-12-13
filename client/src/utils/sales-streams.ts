import { collectCapabilityText } from './capability-stream';

export interface ParallelSalesProgress {
  analysis: string; reply: string; analysisFinished: boolean; replyFinished: boolean;
}
export async function runParallelSalesStreams(
  streams: { analysis: () => unknown; reply: () => unknown },
  signal: AbortSignal,
  existingAnalysis: string,
  onProgress: (progress: ParallelSalesProgress) => void,
): Promise<ParallelSalesProgress & { error?: Error }> {
  const progress: ParallelSalesProgress = {
    analysis: existingAnalysis, reply: '', analysisFinished: Boolean(existingAnalysis.trim()), replyFinished: false,
  };
  const emit = () => onProgress({ ...progress });
  // Both tasks use the same prepared chat and knowledge context; neither waits for the other model.
  const replyJob = Promise.resolve().then(async () => {
    progress.reply = await collectCapabilityText(streams.reply(), 'content', signal, text => {
      progress.reply = text; emit();
    }, 75000, 8000);
    progress.replyFinished = true; emit();
  });
  const analysisJob = Promise.resolve().then(async () => {
    if (!progress.analysisFinished) {
      progress.analysis = await collectCapabilityText(streams.analysis(), 'summary', signal, text => {
        progress.analysis = text; emit();
      }, 90000, 12000);
      progress.analysisFinished = true; emit();
    }
  });
  const results = await Promise.allSettled([replyJob, analysisJob]);
  const failed = results.find(result => result.status === 'rejected');
  return { ...progress, ...(failed?.status === 'rejected' ? {
    error: failed.reason instanceof Error ? failed.reason : new Error(String(failed.reason)),
  } : {}) };
}
