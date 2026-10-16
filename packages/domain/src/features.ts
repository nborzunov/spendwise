import type { Books } from "./books.ts";

export type FeatureId =
  | "limits"
  | "income"
  | "investments"
  | "cash"
  | "recurrentIncome";

export type Feature = {
  id: FeatureId;
  name: string;
  enabled: boolean;
};

const FEATURES: { id: FeatureId; name: string }[] = [
  { id: "limits", name: "Limits" },
  { id: "income", name: "Income" },
  { id: "investments", name: "Investments" },
  { id: "cash", name: "Cash" },
  { id: "recurrentIncome", name: "Recurrent Income" },
];

export class UnknownFeatureError extends Error {
  constructor() {
    super("unknown feature");
    this.name = "UnknownFeatureError";
  }
}

export function featureOn(
  disabled: ReadonlySet<FeatureId>,
  id: FeatureId,
): boolean {
  return !disabled.has(id);
}

export function featureCatalog(
  disabled: ReadonlySet<FeatureId> = new Set(),
): Feature[] {
  return FEATURES.map((feature) => ({
    ...feature,
    enabled: featureOn(disabled, feature.id),
  }));
}

export function toggleDisabledFeatures(
  disabled: readonly FeatureId[],
  id: string,
  enabled: boolean,
): FeatureId[] {
  if (!FEATURES.some((feature) => feature.id === id)) {
    throw new UnknownFeatureError();
  }
  const next = new Set(disabled);
  if (enabled) {
    next.delete(id as FeatureId);
  } else {
    next.add(id as FeatureId);
  }
  return [...next];
}

export function setFeature(books: Books, id: string, enabled: boolean): Books {
  return {
    ...books,
    disabledFeatures: toggleDisabledFeatures(books.disabledFeatures, id, enabled),
  };
}
