import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  fastModel: string;
  strongModel: string;
  fallbackApiKey: string;
  fallbackBaseUrl: string;
  fallbackModel: string;
  timeoutMs: number;
}

interface LlmEndpoint {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export function getLlmConfig(): LlmConfig {
  return {
    apiKey: (process.env.LLM_API_KEY || '').trim(),
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
    fastModel: process.env.LLM_FAST_MODEL || 'sensenova-6.8-flash-lite',
    strongModel: process.env.LLM_STRONG_MODEL || 'sensenova-6.8-flash',
    fallbackApiKey: (process.env.LLM_FALLBACK_API_KEY || '').trim(),
    fallbackBaseUrl: (process.env.LLM_FALLBACK_BASE_URL || '').replace(/\/+$/, ''),
    fallbackModel: process.env.LLM_FALLBACK_MODEL || '',
    timeoutMs: Number(process.env.LLM_TIMEOUT_SECONDS || 30) * 1000,
  };
}

export function isLlmConfigured(): boolean {
  return Boolean(getLlmConfig().apiKey);
}

function shouldOmitTemperature(model: string): boolean {
  return /kimi|o1|o3|gpt-5/i.test(model);
}

function buildEndpoints(cfg: LlmConfig, tier: 'fast' | 'strong' = 'fast'): LlmEndpoint[] {
  const list: LlmEndpoint[] = [];
  const seen = new Set<string>();
  const add = (apiKey: string, baseUrl: string, model: string) => {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const cleanModel = model.trim();
    if (!apiKey || !cleanBase || !cleanModel) return;
    const k = `${cleanBase}|${cleanModel}|${apiKey.slice(-6)}`;
    if (seen.has(k)) return;
    seen.add(k);
    list.push({ apiKey, baseUrl: cleanBase, model: cleanModel });
  };

  const primaryModel = tier === 'strong' ? cfg.strongModel : cfg.fastModel;
  const secondaryModel = tier === 'strong' ? cfg.fastModel : cfg.strongModel;

  add(cfg.apiKey, cfg.baseUrl, primaryModel);
  add(cfg.apiKey, cfg.baseUrl, secondaryModel);

  if (cfg.fallbackApiKey && cfg.fallbackBaseUrl) {
    add(cfg.fallbackApiKey, cfg.fallbackBaseUrl, cfg.fallbackModel || primaryModel);
  }

  if (cfg.baseUrl.includes('sensenova.cn')) {
    add(cfg.apiKey, cfg.baseUrl, 'sensenova-6.8-flash');
    add(cfg.apiKey, cfg.baseUrl, 'sensenova-6.8-flash-lite');
  }

  return list;
}

export async function callLlmOnce(params: {
  systemPrompt: string;
  userPrompt: string;
  tier?: 'fast' | 'strong';
  jsonMode?: boolean;
  temperature?: number;
  imageDataUrl?: string;
}): Promise<string> {
  const cfg = getLlmConfig();
  if (!cfg.apiKey) {
    throw new Error('未配置 LLM_API_KEY，请在项目根目录 .env 中填入 OpenAI 兼容模型 Key（可与智能客服项目共用）');
  }

  const endpoints = buildEndpoints(cfg, params.tier || 'fast');
  let lastError = 'LLM 调用失败';

  for (const ep of endpoints) {
    const modes = params.imageDataUrl ? [true, false] : [false];
    for (const withVision of modes) {
      const targetModel = withVision ? cfg.strongModel || ep.model : ep.model;
      let forceOmitTemp = shouldOmitTemperature(targetModel);

      for (let tempRetry = 0; tempRetry < 2; tempRetry++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
        try {
          const userContent =
            withVision && params.imageDataUrl
              ? [
                  { type: 'text', text: params.userPrompt },
                  { type: 'image_url', image_url: { url: params.imageDataUrl } },
                ]
              : params.userPrompt;

          const body: Record<string, unknown> = {
            model: targetModel,
            messages: [
              { role: 'system', content: params.systemPrompt },
              { role: 'user', content: userContent },
            ],
          };
          if (!forceOmitTemp) {
            body.temperature = params.temperature ?? 0.25;
          }
          if (params.jsonMode) {
            body.response_format = { type: 'json_object' };
          }

          const res = await fetch(`${ep.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${ep.apiKey}`,
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          });

          if (!res.ok) {
            const text = await res.text().catch(() => '');
            if (res.status === 400 && !forceOmitTemp && /temperature/i.test(text)) {
              forceOmitTemp = true;
              continue;
            }
            throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
          }

          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = data.choices?.[0]?.message?.content?.trim();
          if (!content) throw new Error('模型返回空内容');
          return content;
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
          break;
        } finally {
          clearTimeout(timer);
        }
      }
    }
  }
  throw new Error(lastError);
}

export async function* streamLlmText(params: {
  systemPrompt: string;
  userPrompt: string;
  tier?: 'fast' | 'strong';
  temperature?: number;
}): AsyncGenerator<string> {
  const cfg = getLlmConfig();
  if (!cfg.apiKey) {
    throw new Error('未配置 LLM_API_KEY，请在项目根目录 .env 中填入 OpenAI 兼容模型 Key（可与智能客服项目共用）');
  }

  const endpoints = buildEndpoints(cfg, params.tier || 'fast');
  let lastError = 'LLM 流式调用失败';

  for (const ep of endpoints) {
    let forceOmitTemp = shouldOmitTemperature(ep.model);

    for (let tempRetry = 0; tempRetry < 2; tempRetry++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(Math.max(cfg.timeoutMs, 15_000), 25_000));
      let yieldedAny = false;

      try {
        const body: Record<string, unknown> = {
          model: ep.model,
          stream: true,
          messages: [
            { role: 'system', content: params.systemPrompt },
            { role: 'user', content: params.userPrompt },
          ],
        };
        if (!forceOmitTemp) {
          body.temperature = params.temperature ?? 0.3;
        }

        const res = await fetch(`${ep.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ep.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '');
          if (res.status === 400 && !forceOmitTemp && /temperature/i.test(text)) {
            forceOmitTemp = true;
            continue;
          }
          throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') return;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) {
                yieldedAny = true;
                yield delta;
              }
            } catch {
              // ignore partial SSE JSON
            }
          }
        }
        return;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (yieldedAny) throw err;
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw new Error(lastError);
}
