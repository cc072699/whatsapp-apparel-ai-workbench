import React, { useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { SampleNavigation } from './navigation';
import LibraryPage from './pages/LibraryPage/LibraryPage';
import UploadPage from './pages/UploadPage/UploadPage';
import SampleDetailPage from './pages/SampleDetailPage/SampleDetailPage';
import RedesignPage from './pages/RedesignPage/RedesignPage';
import ImageEditorPage from './pages/ImageEditorPage/ImageEditorPage';
import PageErrorFallback from './components/PageErrorFallback';
import SaveStatus from './components/SaveStatus';
import './samples.css';

export default function SamplePanel() {
  const [path, navigate] = useState('/');
  const section = path.split('/')[1];
  const Page = section === 'upload' ? UploadPage : section === 'sample' ? SampleDetailPage
    : section === 'redesign' ? RedesignPage : section === 'image-editor' ? ImageEditorPage : LibraryPage;
  return <SampleNavigation.Provider value={{ path, navigate }}>
    <div className="sample-module min-w-0 flex-1 overflow-auto bg-slate-50 text-slate-900">
      <SaveStatus />
      <ErrorBoundary key={path} FallbackComponent={PageErrorFallback}><Page /></ErrorBoundary>
    </div>
  </SampleNavigation.Provider>;
}
