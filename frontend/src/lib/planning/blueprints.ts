import { AI_APP, HEALTHCARE_AI, PORTFOLIO } from "@/lib/planning/blueprints-core";
import { COLLABORATION } from "@/lib/planning/bp-collaboration";
import { COMMERCE } from "@/lib/planning/bp-commerce";
import { GENERIC } from "@/lib/planning/bp-generic";
import { SAAS } from "@/lib/planning/bp-saas";
import type { Blueprint } from "@/lib/planning/blueprint-types";

const BLUEPRINTS: Blueprint[] = [
  HEALTHCARE_AI,
  PORTFOLIO,
  COLLABORATION,
  COMMERCE,
  SAAS,
  AI_APP,
];

export function pickBlueprint(prompt: string): Blueprint {
  const lower = prompt.toLowerCase();
  let best: Blueprint | null = null;
  let bestScore = 0;
  for (const blueprint of BLUEPRINTS) {
    if (blueprint.requires && !blueprint.requires.test(lower)) continue;
    let score = 0;
    for (const pattern of blueprint.keywords) {
      const match = lower.match(pattern);
      if (!match) continue;
      score += 1 + (match[0].length > 5 ? 1 : 0);
    }
    if (score > bestScore) {
      best = blueprint;
      bestScore = score;
    }
  }
  return best ?? GENERIC;
}

function titleCase(value: string): string {
  const small = new Set(["a", "an", "and", "for", "of", "on", "or", "the", "to"]);
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) =>
      index > 0 && small.has(word.toLowerCase())
        ? word.toLowerCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join(" ");
}

export function deriveName(prompt: string, blueprint: Blueprint): string {
  const named = prompt.match(
    /(?:called|named)\s+["“']?([A-Za-z0-9][\w &-]{1,28}?)(?:["”']|\s+(?:that|which|for|to|where|with)\b|[,.]|$)/i,
  );
  if (named) return titleCase(named[1].trim());
  const owned = prompt.match(
    /\bfor\s+(?:my|our)\s+([a-z][a-z ]{2,28}?)(?:\s+(?:that|which|where|to|so|and)\b|[,.]|$)/i,
  );
  if (owned) return titleCase(owned[1].trim());
  return blueprint.defaultName;
}

export { titleCase };
