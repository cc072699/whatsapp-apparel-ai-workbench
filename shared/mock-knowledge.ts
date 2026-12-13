import type { DocBinding, WorkspaceState } from './api.interface';
import data from './mock-knowledge-data';
import { normalizeKnowledgeState, prepareDocumentIndex, textHash } from './knowledge-engine';

export const MOCK_KNOWLEDGE_CATALOG_URL = data.catalogUrl;
export function mockKnowledgeDocuments(): DocBinding[] {
  return data.documents.map(doc => prepareDocumentIndex({
    id: 'mock-20261102-' + doc.slug, title: doc.title, category: doc.category as DocBinding['category'],
    docType: 'feishu-docx', url: doc.url, sourceUrl: doc.url, sourceText: doc.sourceText,
    sourceKind: 'prepared-snapshot', sourceVersion: String(doc.revision) + '（CLI预取）',
    sourceHash: textHash(doc.sourceText), summarySourceHash: textHash(doc.sourceText),
    summaryRules: doc.summary, syncedAt: data.preparedAt, approvedAt: data.preparedAt,
    updatedAt: data.preparedAt, enabled: true, reviewStatus: 'approved', isDemo: true,
  }));
}
export function withMockKnowledge(workspace: WorkspaceState): WorkspaceState {
  const docs = mockKnowledgeDocuments();
  const source = normalizeKnowledgeState(workspace);
  return normalizeKnowledgeState({
    ...source, knowledgeMode: 'demo',
    docBindings: [...docs, ...source.docBindings.filter(doc => !doc.id.startsWith('mock-20261102-'))],
    quoteRules: source.quoteRules.map(rule => rule.isDemo ? { ...rule, enabled: false } : rule),
    updatedAt: new Date().toISOString(),
  });
}
