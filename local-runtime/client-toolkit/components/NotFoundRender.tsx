import React from 'react';

export const NotFoundRender: React.FC = () => (
  <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
    <h1 className="text-2xl font-bold text-slate-900">页面不存在</h1>
    <a href="/" className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white">
      返回工作台
    </a>
  </div>
);
