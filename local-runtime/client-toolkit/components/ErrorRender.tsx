import React from 'react';

export const ErrorRender: React.FC<{ error?: unknown; resetErrorBoundary?: () => void }> = ({
  error,
  resetErrorBoundary,
}) => (
  <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
    <h1 className="text-xl font-bold text-slate-900">页面渲染异常</h1>
    <p className="mt-2 max-w-md text-sm text-slate-600">
      {error instanceof Error ? error.message : String(error || '未知错误')}
    </p>
    {resetErrorBoundary && (
      <button
        onClick={resetErrorBoundary}
        className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white"
      >
        重试
      </button>
    )}
  </div>
);

export default ErrorRender;
