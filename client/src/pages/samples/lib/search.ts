import type { ISampleItem, IScoredSample, ISearchIntent } from '@/pages/samples/types';

const includesEither = (a: string, b: string): boolean => {
  if (!a || !b) return false;
  return a.includes(b) || b.includes(a);
};

interface DimensionScore {
  score: number;
  hit: boolean;
}

/** 单维度打分：精确相等得高分，双向包含得模糊分（处理「深藏青 ≈ 藏蓝色」这类相近描述） */
function scoreDimension(sampleValue: string, terms: string[], exactWeight: number, fuzzyWeight: number): DimensionScore {
  let score = 0;
  let hit = false;
  for (const term of terms) {
    if (!term) continue;
    if (sampleValue === term) {
      if (exactWeight > score) score = exactWeight;
      hit = true;
    } else if (includesEither(sampleValue, term)) {
      if (fuzzyWeight > score) score = fuzzyWeight;
      hit = true;
    }
  }
  return { score, hit };
}

export function isIntentEmpty(intent: ISearchIntent): boolean {
  return (
    intent.category.length === 0 &&
    intent.color.length === 0 &&
    intent.collar.length === 0 &&
    intent.sleeve.length === 0 &&
    intent.fabric.length === 0 &&
    intent.craft.length === 0 &&
    intent.keywords.length === 0
  );
}

/**
 * 基于 AI 解析出的搜索意图，对多维表格真实样衣记录做标签匹配打分排序。
 * 精确匹配排前，部分匹配靠后；不凭空生成任何样衣。
 */
export function matchSamples(samples: ISampleItem[], intent: ISearchIntent): IScoredSample[] {
  const scored = samples.map((sample) => {
    let score = 0;
    let matchCount = 0;

    const category = scoreDimension(sample.category, intent.category, 40, 32);
    if (category.hit) {
      score += category.score;
      matchCount += 1;
    }

    const color = scoreDimension(sample.color, intent.color, 26, 20);
    if (color.hit) {
      score += color.score;
      matchCount += 1;
    }

    const collar = scoreDimension(sample.collar, intent.collar, 16, 12);
    if (collar.hit) {
      score += collar.score;
      matchCount += 1;
    }

    const sleeve = scoreDimension(sample.sleeve, intent.sleeve, 16, 12);
    if (sleeve.hit) {
      score += sleeve.score;
      matchCount += 1;
    }

    const fabric = scoreDimension(sample.fabric, intent.fabric, 12, 9);
    if (fabric.hit) {
      score += fabric.score;
      matchCount += 1;
    }

    if (intent.craft.length > 0) {
      const crafts = sample.craft
        .split(/[,，、;；]/)
        .map((piece) => piece.trim())
        .filter(Boolean);
      let craftScore = 0;
      let craftHit = false;
      for (const term of intent.craft) {
        if (!term) continue;
        if (crafts.some((craft) => craft === term)) {
          if (12 > craftScore) craftScore = 12;
          craftHit = true;
        } else if (crafts.some((craft) => includesEither(craft, term))) {
          if (9 > craftScore) craftScore = 9;
          craftHit = true;
        }
      }
      if (craftHit) {
        score += craftScore;
        matchCount += 1;
      }
    }

    for (const keyword of intent.keywords) {
      if (!keyword) continue;
      const haystack = `${sample.description}${sample.category}${sample.color}${sample.craft}${sample.fabric}`;
      if (haystack.includes(keyword)) score += 5;
    }

    return { sample, score, matchCount };
  });

  return scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.sample.createdAt - a.sample.createdAt);
}
