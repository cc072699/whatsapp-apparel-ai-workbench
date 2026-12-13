import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Injectable, Logger } from '@nestjs/common';

const execFileAsync = promisify(execFile);

export interface WikiDocument {
  id: string;
  title: string;
  source: 'feishu_wiki' | 'manual';
  url: string;
  nodeToken?: string;
  objToken?: string;
  content: string;
  chunkCount: number;
  updatedAt: string;
}

export interface WikiChunk {
  id: string;
  docId: string;
  docTitle: string;
  docUrl: string;
  heading: string;
  text: string;
  tokens: string[];
  vec: number[];
}

export interface RagSearchHit {
  chunkId: string;
  docId: string;
  docTitle: string;
  docUrl: string;
  heading: string;
  text: string;
  bm25Score: number;
  vectorScore: number;
  rrfScore: number;
}

interface WikiIndexStore {
  spaceId: string;
  chunkSize: number;
  lastSyncedAt: string;
  lastSyncChannel: string;
  documents: WikiDocument[];
  chunks: WikiChunk[];
}

const VEC_DIM = 256;
const DOMAIN_SYNONYMS: Record<string, string[]> = {
  moq: ['起订量', '最低起订', '最小起订'],
  起订量: ['moq', '小单'],
  gsm: ['克重', '面料克重', '重磅'],
  克重: ['gsm', '重磅'],
  sample: ['样衣', '打样', '产前样', 'pp样'],
  样衣: ['sample', '打样'],
  fob: ['离岸价', '贸易条款', '深圳港'],
  ddp: ['双清包税', '到门价', '含税运费'],
  embroidery: ['刺绣', '绣花', '发泡绣'],
  刺绣: ['embroidery', '绣花'],
  print: ['印花', '丝印', '烫画', 'dtf'],
  印花: ['print', '丝印', '烫画'],
  lead: ['交期', '工期', '货期'],
  交期: ['lead', '工期', '货期'],
  payment: ['付款', '定金', '尾款', 'tt'],
  付款: ['payment', '定金', '尾款'],
};

function tokenize(text: string): string[] {
  const lower = String(text || '').toLowerCase();
  const words = lower.match(/[a-z0-9]+|[\u4e00-\u9fa5]{1,4}/g) || [];
  const out: string[] = [];
  for (const w of words) {
    out.push(w);
    if (/^[\u4e00-\u9fa5]{3,4}$/.test(w)) {
      for (let i = 0; i < w.length - 1; i += 1) {
        out.push(w.slice(i, i + 2));
      }
    }
    const syns = DOMAIN_SYNONYMS[w];
    if (syns) out.push(...syns);
  }
  return out;
}

function hashToken(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    h = Math.imul(h ^ token.charCodeAt(i), 16777619);
  }
  return (h >>> 0) % VEC_DIM;
}

function embedLocal(tokens: string[]): number[] {
  const vec = new Array<number>(VEC_DIM).fill(0);
  for (const t of tokens) {
    vec[hashToken(t)] += 1;
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => Math.round((v / norm) * 10000) / 10000);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    dot += a[i] * b[i];
  }
  return dot;
}

function chunkMarkdown(doc: WikiDocument, chunkSize = 480): WikiChunk[] {
  const lines = doc.content.replace(/\r\n/g, '\n').split('\n');
  const sections: Array<{ heading: string; lines: string[] }> = [];
  let currentHeading = doc.title;
  let buf: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      if (buf.join('\n').trim()) {
        sections.push({ heading: currentHeading, lines: buf });
      }
      currentHeading = headingMatch[1].trim();
      buf = [];
    } else {
      buf.push(line);
    }
  }
  if (buf.join('\n').trim()) {
    sections.push({ heading: currentHeading, lines: buf });
  }
  if (!sections.length && doc.content.trim()) {
    sections.push({ heading: doc.title, lines: [doc.content.trim()] });
  }

  const chunks: WikiChunk[] = [];
  let seq = 0;
  for (const sec of sections) {
    const body = sec.lines.join('\n').trim();
    if (!body) continue;
    for (let start = 0; start < body.length; start += Math.max(120, chunkSize - 60)) {
      const piece = body.slice(start, start + chunkSize).trim();
      if (piece.length < 12) continue;
      seq += 1;
      const fullText = `${sec.heading}\n${piece}`;
      const tokens = tokenize(fullText);
      chunks.push({
        id: `${doc.id}#c${seq}`,
        docId: doc.id,
        docTitle: doc.title,
        docUrl: doc.url,
        heading: sec.heading,
        text: piece,
        tokens,
        vec: embedLocal(tokens),
      });
      if (start + chunkSize >= body.length) break;
    }
  }
  return chunks;
}

@Injectable()
export class WikiRagService {
  private readonly logger = new Logger(WikiRagService.name);
  private readonly storePath = path.resolve(process.cwd(), 'data', 'wiki-rag-index.json');

  private readStore(): WikiIndexStore {
    try {
      return JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as WikiIndexStore;
    } catch {
      return {
        spaceId: (process.env.FEISHU_WIKI_SPACE_ID || '').trim(),
        chunkSize: 480,
        lastSyncedAt: '',
        lastSyncChannel: '',
        documents: [],
        chunks: [],
      };
    }
  }

  private writeStore(store: WikiIndexStore): void {
    fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
    fs.writeFileSync(this.storePath, JSON.stringify(store, null, 2));
  }

  getStatus() {
    const store = this.readStore();
    return {
      spaceId: store.spaceId || (process.env.FEISHU_WIKI_SPACE_ID || '').trim(),
      chunkSize: store.chunkSize,
      lastSyncedAt: store.lastSyncedAt,
      lastSyncChannel: store.lastSyncChannel,
      documentCount: store.documents.length,
      chunkCount: store.chunks.length,
      feishuAppConfigured: Boolean((process.env.FEISHU_APP_ID || '').trim() && (process.env.FEISHU_APP_SECRET || '').trim()),
      documents: store.documents.map((d) => ({
        id: d.id,
        title: d.title,
        source: d.source,
        url: d.url,
        chunkCount: d.chunkCount,
        updatedAt: d.updatedAt,
        preview: d.content.slice(0, 140),
      })),
    };
  }

  addManualDocument(params: { title: string; content: string; url?: string; chunkSize?: number }) {
    const store = this.readStore();
    if (params.chunkSize && params.chunkSize >= 200 && params.chunkSize <= 1500) {
      store.chunkSize = params.chunkSize;
    }
    const id = `doc_manual_${Date.now()}`;
    const doc: WikiDocument = {
      id,
      title: params.title.trim(),
      source: 'manual',
      url: (params.url || '').trim(),
      content: params.content.trim(),
      chunkCount: 0,
      updatedAt: new Date().toISOString(),
    };
    const newChunks = chunkMarkdown(doc, store.chunkSize);
    doc.chunkCount = newChunks.length;
    store.documents = [doc, ...store.documents];
    store.chunks = [...newChunks, ...store.chunks];
    this.writeStore(store);
    return { doc, status: this.getStatus() };
  }

  deleteDocument(docId: string) {
    const store = this.readStore();
    store.documents = store.documents.filter((d) => d.id !== docId);
    store.chunks = store.chunks.filter((c) => c.docId !== docId);
    this.writeStore(store);
    return this.getStatus();
  }

  /** 双通道同步飞书 Wiki 知识空间（OpenAPI 优先，未填 AppSecret 时自动走本机 lark-cli 登录态） */
  async syncFromFeishuWiki(params?: { spaceId?: string; chunkSize?: number }) {
    const store = this.readStore();
    const spaceId = (params?.spaceId || process.env.FEISHU_WIKI_SPACE_ID || store.spaceId || '').trim();
    if (!spaceId) {
      throw new Error('请先填写飞书 Wiki 知识空间 ID（FEISHU_WIKI_SPACE_ID）');
    }
    if (params?.chunkSize && params.chunkSize >= 200 && params.chunkSize <= 1500) {
      store.chunkSize = params.chunkSize;
    }

    const appId = (process.env.FEISHU_APP_ID || '').trim();
    const appSecret = (process.env.FEISHU_APP_SECRET || '').trim();
    let fetchedDocs: WikiDocument[] = [];
    let channel = '';

    if (appId && appSecret) {
      fetchedDocs = await this.syncViaOpenApi(spaceId, appId, appSecret);
      channel = 'feishu_openapi';
    } else {
      fetchedDocs = await this.syncViaLarkCli(spaceId);
      channel = 'lark_cli';
    }

    // 保留手动文档，替换旧的 feishu_wiki 文档并重建索引
    const manualDocs = store.documents.filter((d) => d.source === 'manual');
    const allDocs = [...fetchedDocs, ...manualDocs];
    const allChunks: WikiChunk[] = [];
    for (const d of allDocs) {
      const chunks = chunkMarkdown(d, store.chunkSize);
      d.chunkCount = chunks.length;
      allChunks.push(...chunks);
    }

    store.spaceId = spaceId;
    store.lastSyncedAt = new Date().toISOString();
    store.lastSyncChannel = channel;
    store.documents = allDocs;
    store.chunks = allChunks;
    this.writeStore(store);

    return {
      syncedCount: fetchedDocs.length,
      channel,
      status: this.getStatus(),
    };
  }

  private async syncViaOpenApi(spaceId: string, appId: string, appSecret: string): Promise<WikiDocument[]> {
    const tokenRes = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    });
    const tokenData = (await tokenRes.json()) as { tenant_access_token?: string; msg?: string };
    if (!tokenData.tenant_access_token) {
      throw new Error(`获取飞书 tenant_access_token 失败: ${tokenData.msg || tokenRes.status}`);
    }
    const headers = { Authorization: `Bearer ${tokenData.tenant_access_token}` };

    const nodesRes = await fetch(
      `https://open.feishu.cn/open-apis/wiki/v2/spaces/${encodeURIComponent(spaceId)}/nodes?page_size=50`,
      { headers },
    );
    const nodesData = (await nodesRes.json()) as {
      data?: { items?: Array<{ node_token: string; obj_token: string; obj_type: string; title: string }> };
      msg?: string;
    };
    const items = (nodesData.data?.items || []).filter((n) => n.obj_type === 'docx' || n.obj_type === 'doc');
    const docs: WikiDocument[] = [];
    for (const node of items.slice(0, 25)) {
      const rawRes = await fetch(
        `https://open.feishu.cn/open-apis/docx/v1/documents/${encodeURIComponent(node.obj_token)}/raw_content`,
        { headers },
      );
      const rawData = (await rawRes.json()) as { data?: { content?: string } };
      const content = (rawData.data?.content || '').trim();
      if (!content) continue;
      docs.push({
        id: `wiki_${node.node_token}`,
        title: node.title || node.node_token,
        source: 'feishu_wiki',
        url: `https://feishu.cn/wiki/${node.node_token}`,
        nodeToken: node.node_token,
        objToken: node.obj_token,
        content,
        chunkCount: 0,
        updatedAt: new Date().toISOString(),
      });
    }
    return docs;
  }

  private async runLarkCli(args: string[], timeout = 25_000): Promise<string> {
    const larkBin = process.platform === 'win32' ? 'lark-cli.cmd' : 'lark-cli';
    const { stdout } = await execFileAsync(larkBin, args, {
      timeout,
      windowsHide: true,
      shell: process.platform === 'win32',
      maxBuffer: 20 * 1024 * 1024,
    });
    return stdout;
  }

  private htmlToCleanMarkdown(raw: string): string {
    if (!raw.includes('<')) return raw.trim();
    return raw
      .replace(/<title[^>]*>([\s\S]*?)<\/title>/gi, '# $1\n\n')
      .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n\n')
      .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n\n')
      .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n\n')
      .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n')
      .replace(/<\/tr>/gi, '\n')
      .replace(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi, ' | $1 ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  async listFeishuSpaces(): Promise<Array<{ space_id: string; name: string; description: string }>> {
    try {
      const stdout = await this.runLarkCli(['wiki', '+space-list'], 15_000);
      const parsed = JSON.parse(stdout) as {
        data?: { spaces?: Array<{ space_id: string; name: string; description?: string }> };
      };
      return (parsed.data?.spaces || []).map((s) => ({
        space_id: s.space_id,
        name: s.name || s.space_id,
        description: s.description || '',
      }));
    } catch (err) {
      this.logger.warn(`listFeishuSpaces failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  private async collectLarkWikiNodes(
    spaceId: string,
    parentToken?: string,
    depth = 0,
  ): Promise<Array<{ node_token?: string; obj_token?: string; obj_type?: string; title?: string; has_child?: boolean }>> {
    if (depth > 4) return [];
    const args = ['wiki', '+node-list', '--space-id', spaceId, '--as', 'user', '--page-all'];
    if (parentToken) {
      args.push('--parent-node-token', parentToken);
    }
    const stdout = await this.runLarkCli(args, 25_000);
    const parsed = JSON.parse(stdout) as {
      data?: {
        items?: Array<{ node_token?: string; obj_token?: string; obj_type?: string; title?: string; has_child?: boolean }>;
        nodes?: Array<{ node_token?: string; obj_token?: string; obj_type?: string; title?: string; has_child?: boolean }>;
      };
      items?: Array<{ node_token?: string; obj_token?: string; obj_type?: string; title?: string; has_child?: boolean }>;
    };
    const current = parsed.data?.nodes || parsed.data?.items || parsed.items || [];
    const all = [...current];
    for (const node of current) {
      if (node.has_child && node.node_token && all.length < 40) {
        try {
          const children = await this.collectLarkWikiNodes(spaceId, node.node_token, depth + 1);
          all.push(...children);
        } catch (err) {
          this.logger.warn(`Skip child nodes of ${node.node_token}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    return all;
  }

  private async syncViaLarkCli(spaceId: string): Promise<WikiDocument[]> {
    let nodes: Array<{ node_token?: string; obj_token?: string; obj_type?: string; title?: string; has_child?: boolean }> = [];
    try {
      nodes = await this.collectLarkWikiNodes(spaceId);
    } catch (err) {
      throw new Error(
        `通过本机 lark-cli 拉取飞书 Wiki 节点失败（请确认已执行 lark-cli auth login）：${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    const seen = new Set<string>();
    const uniqueDocNodes = nodes.filter((n) => {
      if (!n.node_token || seen.has(n.node_token)) return false;
      seen.add(n.node_token);
      return !n.obj_type || n.obj_type === 'docx' || n.obj_type === 'doc';
    });

    const docs: WikiDocument[] = [];
    for (const node of uniqueDocNodes.slice(0, 30)) {
      try {
        const stdout = await this.runLarkCli(
          ['docs', '+fetch', '--doc', `https://feishu.cn/wiki/${node.node_token}`],
          25_000,
        );
        let rawContent = stdout.trim();
        try {
          const j = JSON.parse(rawContent) as {
            markdown?: string;
            content?: string;
            data?: {
              markdown?: string;
              content?: string;
              document?: { content?: string; markdown?: string };
            };
          };
          rawContent = (
            j.data?.document?.content ||
            j.data?.document?.markdown ||
            j.data?.markdown ||
            j.data?.content ||
            j.markdown ||
            j.content ||
            rawContent
          ).trim();
        } catch {
          // plain markdown stdout
        }
        const content = this.htmlToCleanMarkdown(rawContent);
        if (!content || content.length < 10) continue;
        docs.push({
          id: `wiki_${node.node_token}`,
          title: node.title || node.node_token!,
          source: 'feishu_wiki',
          url: `https://feishu.cn/wiki/${node.node_token}`,
          nodeToken: node.node_token,
          objToken: node.obj_token,
          content,
          chunkCount: 0,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        this.logger.warn(`Skip wiki node ${node.node_token}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return docs;
  }

  /** Hybrid RAG: BM25 + 256维领域语义向量 + RRF (k=60) 融合排序 */
  search(query: string, topK = 5): RagSearchHit[] {
    const store = this.readStore();
    if (!store.chunks.length || !query.trim()) return [];

    const qTokens = tokenize(query);
    if (!qTokens.length) return [];
    const qVec = embedLocal(qTokens);
    const uniqueQ = [...new Set(qTokens)];

    // BM25 stats
    const N = store.chunks.length;
    const avgLen =
      store.chunks.reduce((sum, c) => sum + (c.tokens?.length || 1), 0) / Math.max(1, N);
    const df = new Map<string, number>();
    for (const term of uniqueQ) {
      let count = 0;
      for (const c of store.chunks) {
        if (c.tokens.includes(term)) count += 1;
      }
      df.set(term, count);
    }

    const k1 = 1.5;
    const b = 0.75;
    const scored = store.chunks.map((chunk) => {
      const dl = chunk.tokens.length || 1;
      let bm25 = 0;
      for (const term of uniqueQ) {
        const tf = chunk.tokens.filter((t) => t === term).length;
        if (!tf) continue;
        const n = df.get(term) || 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        bm25 += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / avgLen))));
      }
      const vecScore = cosine(qVec, chunk.vec);
      return { chunk, bm25, vecScore };
    });

    const byBm25 = [...scored].sort((a, b2) => b2.bm25 - a.bm25);
    const byVec = [...scored].sort((a, b2) => b2.vecScore - a.vecScore);
    const rankBm25 = new Map<string, number>();
    const rankVec = new Map<string, number>();
    byBm25.forEach((s, i) => rankBm25.set(s.chunk.id, i + 1));
    byVec.forEach((s, i) => rankVec.set(s.chunk.id, i + 1));

    const rrfK = 60;
    return scored
      .map((s) => {
        const r1 = rankBm25.get(s.chunk.id) || N;
        const r2 = rankVec.get(s.chunk.id) || N;
        const rrf = (s.bm25 > 0 ? 1 / (rrfK + r1) : 0) + (s.vecScore > 0 ? 1 / (rrfK + r2) : 0);
        return {
          chunkId: s.chunk.id,
          docId: s.chunk.docId,
          docTitle: s.chunk.docTitle,
          docUrl: s.chunk.docUrl,
          heading: s.chunk.heading,
          text: s.chunk.text,
          bm25Score: Math.round(s.bm25 * 1000) / 1000,
          vectorScore: Math.round(s.vecScore * 1000) / 1000,
          rrfScore: Math.round(rrf * 10000) / 10000,
        };
      })
      .filter((item) => item.bm25Score > 0 || item.vectorScore > 0.12)
      .sort((a, b2) => b2.rrfScore - a.rrfScore)
      .slice(0, topK);
  }
}
