import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { callLlmOnce, isLlmConfigured } from '../../../local-runtime/server-core/llm-gateway';

export interface DueDiligenceInput {
  companyName?: string;
  website?: string;
  email?: string;
  phone?: string;
  countryHint?: string;
  contextNotes?: string;
  conversationKey?: string;
}

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  provider: string;
}

export interface DueDiligenceReport {
  id: string;
  createdAt: string;
  input: DueDiligenceInput;
  resolvedDomain: string;
  phoneIntel: {
    valid: boolean;
    country: string;
    callingCode: string;
    international: string;
  } | null;
  emailIntel: {
    email: string;
    domain: string;
    isFreeProvider: boolean;
    mxRecords: string[];
    mailProvider: string;
    dnsResolved: boolean;
  } | null;
  rdapIntel: {
    domain: string;
    fetched: boolean;
    registrar: string;
    registeredAt: string;
    expiresAt: string;
    domainAgeDays: number | null;
    error?: string;
  } | null;
  websiteIntel: {
    url: string;
    fetched: boolean;
    provider: 'firecrawl' | 'jina_reader' | 'direct_http' | 'none';
    title: string;
    ecommerceStack: string[];
    priceSignals: string[];
    socialLinks: string[];
    markdownExcerpt: string;
    error?: string;
  } | null;
  searchHits: SearchHit[];
  aiSynthesis: {
    usedLlm: boolean;
    buyerType: string;
    credibilityLevel: 'high' | 'medium' | 'caution' | 'unknown';
    businessSummary: string;
    pricePositioning: string;
    riskFlags: string[];
    outreachStrategy: string[];
    suggestedQuestions: string[];
    note?: string;
  };
}

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'hotmail.com', 'outlook.com',
  'live.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com',
  'qq.com', '163.com', '126.com', 'foxmail.com',
]);

const SOCIAL_DOMAINS = ['linkedin.com', 'instagram.com', 'facebook.com', 'tiktok.com', 'twitter.com', 'x.com', 'youtube.com', 'wikipedia.org'];

function extractDomain(raw?: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  try {
    const u = new URL(value.startsWith('http') ? value : `https://${value}`);
    return u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function detectMailProvider(mxHosts: string[]): string {
  const joined = mxHosts.join(' ').toLowerCase();
  if (!joined) return '未查到 MX 记录';
  if (joined.includes('google') || joined.includes('aspmx')) return 'Google Workspace';
  if (joined.includes('outlook') || joined.includes('protection.outlook')) return 'Microsoft 365';
  if (joined.includes('zoho')) return 'Zoho Mail';
  if (joined.includes('feishu') || joined.includes('larksuite')) return '飞书企业邮箱';
  if (joined.includes('mxhichina') || joined.includes('aliyun')) return '阿里企业邮箱';
  if (joined.includes('qq.com')) return '腾讯企业邮箱';
  if (joined.includes('cloudflare')) return 'Cloudflare Email Routing';
  return mxHosts[0];
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

@Injectable()
export class DueDiligenceService {
  private readonly historyPath = path.resolve(process.cwd(), 'data', 'due-diligence-history.json');

  listHistory(): DueDiligenceReport[] {
    try {
      return JSON.parse(fs.readFileSync(this.historyPath, 'utf8'));
    } catch {
      return [];
    }
  }

  private saveReport(report: DueDiligenceReport): void {
    const existing = this.listHistory().filter((item) => item.id !== report.id);
    existing.unshift(report);
    fs.mkdirSync(path.dirname(this.historyPath), { recursive: true });
    fs.writeFileSync(this.historyPath, JSON.stringify(existing.slice(0, 50), null, 2));
  }

  private analyzePhone(rawPhone?: string) {
    const trimmed = String(rawPhone || '').trim();
    if (!trimmed) return null;
    const parsed = parsePhoneNumberFromString(trimmed);
    if (!parsed) {
      return { valid: false, country: '未知', callingCode: '', international: trimmed };
    }
    return {
      valid: parsed.isValid(),
      country: parsed.country || '未知',
      callingCode: `+${parsed.countryCallingCode}`,
      international: parsed.formatInternational(),
    };
  }

  private async analyzeEmail(rawEmail?: string) {
    const email = String(rawEmail || '').trim().toLowerCase();
    const match = email.match(/^[^\s@]+@([a-z0-9.-]+\.[a-z]{2,})$/i);
    if (!match) return null;
    const domain = match[1];
    const isFreeProvider = FREE_EMAIL_DOMAINS.has(domain);

    let mxRecords: string[] = [];
    let dnsResolved = false;
    try {
      const mx = await withTimeout(dns.resolveMx(domain), 3000);
      mxRecords = mx.sort((a, b) => a.priority - b.priority).map((r) => r.exchange);
      dnsResolved = mxRecords.length > 0;
    } catch {
      try {
        const a = await withTimeout(dns.resolve4(domain), 2500);
        dnsResolved = a.length > 0;
      } catch {
        dnsResolved = false;
      }
    }

    return {
      email,
      domain,
      isFreeProvider,
      mxRecords,
      mailProvider: detectMailProvider(mxRecords),
      dnsResolved,
    };
  }

  /** IETF 标准 RDAP 协议查询真实域名注册时间与注册商 */
  private async checkRdap(domain: string) {
    if (!domain || FREE_EMAIL_DOMAINS.has(domain)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
        headers: { Accept: 'application/rdap+json' },
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          domain,
          fetched: false,
          registrar: '',
          registeredAt: '',
          expiresAt: '',
          domainAgeDays: null,
          error: `RDAP 返回 HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        events?: Array<{ eventAction?: string; eventDate?: string }>;
        entities?: Array<{ roles?: string[]; vcardArray?: [string, Array<[string, unknown, string, unknown]>] }>;
      };
      const regEvent = data.events?.find((e) => e.eventAction === 'registration');
      const expEvent = data.events?.find((e) => e.eventAction === 'expiration');
      const registrarEntity = data.entities?.find((e) => e.roles?.includes('registrar'));
      const fnEntry = registrarEntity?.vcardArray?.[1]?.find((row) => row[0] === 'fn');
      const registrar = typeof fnEntry?.[3] === 'string' ? fnEntry[3] : '';
      const registeredAt = regEvent?.eventDate || '';
      const expiresAt = expEvent?.eventDate || '';
      const regMs = registeredAt ? Date.parse(registeredAt) : Number.NaN;
      const domainAgeDays = Number.isFinite(regMs)
        ? Math.max(0, Math.floor((Date.now() - regMs) / 86_400_000))
        : null;

      return { domain, fetched: true, registrar, registeredAt, expiresAt, domainAgeDays };
    } catch (err) {
      return {
        domain,
        fetched: false,
        registrar: '',
        registeredAt: '',
        expiresAt: '',
        domainAgeDays: null,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** 公开联网检索：优先 Tavily / Firecrawl / Jina Search (s.jina.ai)，兜底 DuckDuckGo HTML */
  private async searchCompanyWeb(query: string): Promise<SearchHit[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    // 1. Optional Tavily API
    const tavilyKey = (process.env.TAVILY_API_KEY || '').trim();
    if (tavilyKey) {
      try {
        const res = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ api_key: tavilyKey, query: trimmed, max_results: 5 }),
          signal: AbortSignal.timeout(9000),
        });
        if (res.ok) {
          const data = (await res.json()) as { results?: Array<{ title: string; url: string; content: string }> };
          if (data.results?.length) {
            return data.results.map((r) => ({
              title: r.title,
              url: r.url,
              snippet: r.content.slice(0, 260),
              provider: 'Tavily',
            }));
          }
        }
      } catch {
        // fall through
      }
    }

    // 2. Open-source Jina Search (s.jina.ai) — works with optional JINA_API_KEY or free tier
    try {
      const jinaKey = (process.env.JINA_API_KEY || '').trim();
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (jinaKey) headers.Authorization = `Bearer ${jinaKey}`;
      const res = await fetch(`https://s.jina.ai/${encodeURIComponent(trimmed)}`, {
        headers,
        signal: AbortSignal.timeout(9000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          data?: Array<{ title?: string; url?: string; description?: string; content?: string }>;
        };
        if (data.data?.length) {
          return data.data.slice(0, 5).map((item) => ({
            title: item.title || item.url || '',
            url: item.url || '',
            snippet: (item.description || item.content || '').slice(0, 260),
            provider: 'Jina Search',
          }));
        }
      }
    } catch {
      // fall through
    }

    // 3. DuckDuckGo HTML fallback (zero key)
    try {
      const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(trimmed)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ApparelWorkbench/1.0)' },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const html = await res.text();
        const hits: SearchHit[] = [];
        const regex = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(html)) !== null && hits.length < 5) {
          let href = m[1];
          const uddg = href.match(/uddg=([^&]+)/);
          if (uddg) href = decodeURIComponent(uddg[1]);
          const title = m[2].replace(/<[^>]+>/g, '').trim();
          if (href.startsWith('http') && title) {
            hits.push({ title, url: href, snippet: '', provider: 'DuckDuckGo' });
          }
        }
        return hits;
      }
    } catch {
      // offline or blocked
    }

    return [];
  }

  /** 读取目标官网：优先 Firecrawl / Jina Reader (r.jina.ai)，兜底直连 HTTP */
  private async readWebsite(url: string): Promise<DueDiligenceReport['websiteIntel']> {
    const normalizedUrl = url.startsWith('http') ? url : `https://${url}`;
    const parseSignals = (text: string) => {
      const ecommerceStack: string[] = [];
      if (/shopify|myshopify|cdn\.shopify/i.test(text)) ecommerceStack.push('Shopify 独立站');
      if (/woocommerce|wp-content/i.test(text)) ecommerceStack.push('WooCommerce');
      if (/shopline/i.test(text)) ecommerceStack.push('Shopline');
      if (/magento/i.test(text)) ecommerceStack.push('Magento');

      const priceSignals = [
        ...new Set(text.match(/(?:\$|USD\s*|EUR\s*|€|£)\s?\d{2,4}(?:\.\d{2})?/g) || []),
      ].slice(0, 8);
      const socialLinks = [
        ...new Set(
          text.match(/https?:\/\/(?:www\.)?(?:instagram\.com|tiktok\.com|linkedin\.com|facebook\.com)\/[a-zA-Z0-9._/-]+/gi) ||
            [],
        ),
      ].slice(0, 6);
      return { ecommerceStack, priceSignals, socialLinks };
    };

    // 1. Optional Firecrawl API (firecrawl/fire-enrich pattern)
    const firecrawlKey = (process.env.FIRECRAWL_API_KEY || '').trim();
    if (firecrawlKey) {
      try {
        const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${firecrawlKey}`,
          },
          body: JSON.stringify({ url: normalizedUrl, formats: ['markdown'] }),
          signal: AbortSignal.timeout(12_000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            data?: { markdown?: string; metadata?: { title?: string } };
          };
          const md = data.data?.markdown || '';
          if (md) {
            return {
              url: normalizedUrl,
              fetched: true,
              provider: 'firecrawl',
              title: data.data?.metadata?.title || '',
              ...parseSignals(md),
              markdownExcerpt: md.slice(0, 2600),
            };
          }
        }
      } catch {
        // fall through to Jina Reader
      }
    }

    // 2. Open-source Jina Reader (r.jina.ai) — zero key needed!
    try {
      const jinaKey = (process.env.JINA_API_KEY || '').trim();
      const headers: Record<string, string> = { Accept: 'text/plain' };
      if (jinaKey) headers.Authorization = `Bearer ${jinaKey}`;
      const res = await fetch(`https://r.jina.ai/${normalizedUrl}`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const md = await res.text();
        if (md && md.length > 80) {
          const titleMatch = md.match(/^Title:\s*(.+)$/m);
          return {
            url: normalizedUrl,
            fetched: true,
            provider: 'jina_reader',
            title: titleMatch?.[1]?.trim() || '',
            ...parseSignals(md),
            markdownExcerpt: md.slice(0, 2600),
          };
        }
      }
    } catch {
      // fall through to direct HTTP
    }

    // 3. Direct HTTP fetch fallback
    try {
      const res = await fetch(normalizedUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ApparelWorkbench/1.0)' },
        signal: AbortSignal.timeout(8000),
      });
      const html = (await res.text()).slice(0, 60_000);
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() || '';
      const stripped = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return {
        url: normalizedUrl,
        fetched: res.ok,
        provider: 'direct_http',
        title,
        ...parseSignals(html + '\n' + stripped),
        markdownExcerpt: stripped.slice(0, 2200),
      };
    } catch (err) {
      return {
        url: normalizedUrl,
        fetched: false,
        provider: 'none',
        title: '',
        ecommerceStack: [],
        priceSignals: [],
        socialLinks: [],
        markdownExcerpt: '',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async run(input: DueDiligenceInput): Promise<DueDiligenceReport> {
    const phoneIntel = this.analyzePhone(input.phone);
    const emailIntel = await this.analyzeEmail(input.email);

    // Stage 1: Discovery search if companyName is provided
    const searchQuery = [input.companyName, input.countryHint, 'apparel clothing brand official website']
      .filter(Boolean)
      .join(' ')
      .trim();
    const searchHits = input.companyName?.trim()
      ? await this.searchCompanyWeb(searchQuery)
      : [];

    // Resolve target domain: explicit website -> corporate email -> top non-social search hit
    let targetUrl = String(input.website || '').trim();
    if (!targetUrl && emailIntel && !emailIntel.isFreeProvider) {
      targetUrl = `https://${emailIntel.domain}`;
    }
    if (!targetUrl && searchHits.length) {
      const officialHit = searchHits.find((hit) => {
        const d = extractDomain(hit.url);
        return d && !SOCIAL_DOMAINS.some((s) => d.endsWith(s));
      });
      if (officialHit) targetUrl = officialHit.url;
    }

    const resolvedDomain = extractDomain(targetUrl) || (emailIntel && !emailIntel.isFreeProvider ? emailIntel.domain : '');

    // Stage 2 & 3 in parallel: RDAP domain age + Jina Reader/Firecrawl website extraction
    const [rdapIntel, websiteIntel] = await Promise.all([
      resolvedDomain ? this.checkRdap(resolvedDomain) : Promise.resolve(null),
      targetUrl ? this.readWebsite(targetUrl) : Promise.resolve(null),
    ]);

    // Deterministic objective risk flags (100% evidence-backed, zero guessing)
    const objectiveRisks: string[] = [];
    if (emailIntel?.isFreeProvider) {
      objectiveRisks.push(`使用免费邮箱（${emailIntel.domain}），缺少企业域名背书`);
    }
    if (emailIntel && !emailIntel.dnsResolved) {
      objectiveRisks.push(`邮箱域名 ${emailIntel.domain} DNS 未解析，请核对邮箱拼写或公司真实性`);
    }
    if (rdapIntel?.fetched && rdapIntel.domainAgeDays !== null && rdapIntel.domainAgeDays < 180) {
      objectiveRisks.push(`官网域名仅注册 ${rdapIntel.domainAgeDays} 天（不足半年），首次大额合作建议严格预收定金`);
    }
    if (websiteIntel && !websiteIntel.fetched) {
      objectiveRisks.push(`目标官网 ${websiteIntel.url} 当前无法访问或被屏蔽，需请客户提供社媒/店铺链接佐证`);
    }
    if (phoneIntel && !phoneIntel.valid) {
      objectiveRisks.push(`手机号格式未通过国际区号校验（${phoneIntel.international}），请确认含国家区号`);
    }

    // Stage 4: Real LLM Synthesis (if LLM_API_KEY is configured)
    let aiSynthesis: DueDiligenceReport['aiSynthesis'] = {
      usedLlm: false,
      buyerType: websiteIntel?.ecommerceStack.length
        ? `独立站服饰品牌 (${websiteIntel.ecommerceStack.join('/')})`
        : resolvedDomain
          ? '已定位企业域名（配置 LLM Key 后可自动深度研判）'
          : '待进一步核实线索',
      credibilityLevel: objectiveRisks.length >= 2 ? 'caution' : rdapIntel?.domainAgeDays && rdapIntel.domainAgeDays > 365 ? 'high' : 'unknown',
      businessSummary: websiteIntel?.fetched
        ? `已通过 ${websiteIntel.provider} 真实抓取官网「${websiteIntel.title || websiteIntel.url}」${rdapIntel?.domainAgeDays ? `，域名已注册 ${Math.floor(rdapIntel.domainAgeDays / 365)} 年（${rdapIntel.domainAgeDays} 天）` : ''}。`
        : '已完成基础线索（区号/DNS/RDAP/公开检索）核验。配置大模型 Key 后可基于抓回的网页正文自动生成深度谈判建议。',
      pricePositioning: websiteIntel?.priceSignals.length
        ? `官网公开页检测到终端零售价信号：${websiteIntel.priceSignals.slice(0, 5).join(' / ')}`
        : '暂未在公开首页检测到明确零售标价',
      riskFlags: objectiveRisks,
      outreachStrategy: [
        ...(websiteIntel?.priceSignals.length
          ? ['已获取到对方终端售价区间，报价时可结合面料克重与工艺溢价，不必盲目低价竞争']
          : ['建议先向对方要品牌主页、Instagram 或参考款式图，判断定位后再分层报价']),
        ...(rdapIntel?.domainAgeDays && rdapIntel.domainAgeDays > 730
          ? ['域名已稳定运营 2 年以上，属于较成熟买家，重点突出稳定品控、大货交期与返单保障']
          : []),
      ],
      suggestedQuestions: [
        'Could you share your brand website or Instagram so we can match the exact fabric handfeel and fit?',
        'What target quantity per style/color and trade term (EXW/FOB/DDP) are you planning for the first drop?',
      ],
      note: isLlmConfigured() ? undefined : '当前未配置 LLM_API_KEY：以上全部为真实工具核验结果，零编造。前往「模型与配置」填入 Key 后可自动启用深度 AI 研判。',
    };

    if (isLlmConfigured()) {
      try {
        const content = await callLlmOnce({
          tier: 'strong',
          jsonMode: true,
          systemPrompt: [
            '你是拥有 12 年经验的外贸服装 OEM/ODM 业务总监，正在对潜在海外买家做 KYB 客户背调。',
            '你只能基于下方提供的真实核验数据（RDAP域名年龄、DNS MX邮箱服务商、Jina Reader/Firecrawl 抓回的官网正文、公开搜索结果、电话区号、业务员备注）输出客观研判。',
            '严禁编造任何未出现在证据中的海关提单、年营收、员工数或社媒粉丝数；没查到就如实写“未查到”。',
            '输出严格 JSON：{"buyerType":string,"credibilityLevel":"high"|"medium"|"caution"|"unknown","businessSummary":string,"pricePositioning":string,"riskFlags":string[],"outreachStrategy":string[],"suggestedQuestions":string[]}',
          ].join('\n'),
          userPrompt: JSON.stringify({
            input,
            phoneIntel,
            emailIntel,
            rdapIntel,
            websiteIntel: websiteIntel
              ? {
                  url: websiteIntel.url,
                  title: websiteIntel.title,
                  ecommerceStack: websiteIntel.ecommerceStack,
                  priceSignals: websiteIntel.priceSignals,
                  socialLinks: websiteIntel.socialLinks,
                  excerpt: websiteIntel.markdownExcerpt.slice(0, 1800),
                }
              : null,
            searchHits,
          }),
        });
        const parsed = JSON.parse(content) as Partial<DueDiligenceReport['aiSynthesis']>;
        aiSynthesis = {
          usedLlm: true,
          buyerType: parsed.buyerType || aiSynthesis.buyerType,
          credibilityLevel: parsed.credibilityLevel || aiSynthesis.credibilityLevel,
          businessSummary: parsed.businessSummary || aiSynthesis.businessSummary,
          pricePositioning: parsed.pricePositioning || aiSynthesis.pricePositioning,
          riskFlags: [...new Set([...objectiveRisks, ...(parsed.riskFlags || [])])],
          outreachStrategy: parsed.outreachStrategy?.length ? parsed.outreachStrategy : aiSynthesis.outreachStrategy,
          suggestedQuestions: parsed.suggestedQuestions?.length ? parsed.suggestedQuestions : aiSynthesis.suggestedQuestions,
        };
      } catch (err) {
        aiSynthesis.note = `LLM 综合研判失败（已保留全部真实核验数据）：${err instanceof Error ? err.message : String(err)}`;
      }
    }

    const report: DueDiligenceReport = {
      id: `dd_${Date.now()}`,
      createdAt: new Date().toISOString(),
      input,
      resolvedDomain,
      phoneIntel,
      emailIntel,
      rdapIntel,
      websiteIntel,
      searchHits,
      aiSynthesis,
    };

    this.saveReport(report);
    return report;
  }
}
