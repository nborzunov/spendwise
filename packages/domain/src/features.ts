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

export function setFeature(books: Books, id: string, enabled: boolean): Books {
  if (!FEATURES.some((feature) => feature.id === id)) {
    throw new UnknownFeatureError();
  }
  const disabled = new Set(books.disabledFeatures);
  if (enabled) {
    disabled.delete(id as FeatureId);
  } else {
    disabled.add(id as FeatureId);
  }
  return { ...books, disabledFeatures: [...disabled] };
}
