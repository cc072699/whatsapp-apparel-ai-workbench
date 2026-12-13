import { useState, useSyncExternalStore } from 'react';
import { Link } from '@/pages/samples/navigation';
import { RefreshCw } from 'lucide-react';
import { allowSaveRetry, getSaveReceipt, subscribeSaveReceipt } from '@/pages/samples/lib/save-receipt';
import { checkLastSave } from '@/pages/samples/services/bitable';
import { getErrorMessage } from '@/pages/samples/lib/helpers';
import ActionButton from '@/pages/samples/components/ActionButton';

/** Lives outside the failed page, so a completed request can update its recovery UI. */
export default function SaveStatus() {
  const receipt = useSyncExternalStore(subscribeSaveReceipt, getSaveReceipt);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [absentCode, setAbsentCode] = useState('');
  if (!receipt || receipt.status === 'failed' ||
      (receipt.status === 'saved' && receipt.path !== window.location.pathname)) return null;
  const check = async () => {
    setChecking(true);
    setError('');
    setAbsentCode('');
    try {
      const result = await checkLastSave();
      if (result?.status === 'unknown') setAbsentCode(result.code);
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setChecking(false); }
  };
  return (
    <div role="status" className="mx-auto my-4 w-full max-w-6xl rounded-lg border bg-card p-4 text-sm">
      <p>
        <span>最近一次保存编号：</span><span className="font-mono">{receipt.code}</span>
      </p>
      <p className="mt-1">
        <span>{receipt.status === 'saved' ? '已确认写入多维表格，无需重复提交。' :
          receipt.status === 'saving' ? '正在保存，页面异常不会自动取消已提交的请求，请等待结果。' :
            '保存结果尚未确认，请先回查。再次点击保存只核对原编号，不会重新新增。'}</span>
      </p>
      {receipt.status === 'saved' && receipt.kind === 'sample' && receipt.recordId ? (
        <Link className="mt-2 inline-block text-primary underline" to={`/sample/${receipt.recordId}`}>查看已保存样衣</Link>
      ) : receipt.status === 'unknown' ? (
        <ActionButton className="mt-3" variant="outline" busy={checking} busyLabel="正在核对…" icon={<RefreshCw className="size-4" />} onClick={() => void check()}>
          核对保存结果
        </ActionButton>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-destructive">{error}</p> : null}
      {receipt.status === 'unknown' && absentCode === receipt.code ? (
        <div className="mt-3 space-y-2">
          <p>回查暂未找到该编号。请在多维表格中核对；若确认没有记录，可允许重新提交。</p>
          <button type="button" className="text-primary underline" onClick={() => allowSaveRetry(receipt.code)}>
            我已确认表中没有记录，允许重试
          </button>
        </div>
      ) : null}
    </div>
  );
}
