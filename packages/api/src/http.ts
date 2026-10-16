export async function readBody(context: {
  req: { json: () => Promise<unknown> };
}): Promise<Record<string, unknown>> {
  const body = await context.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {};
  }
  return body as Record<string, unknown>;
}

export function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

export function numberField(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  return typeof value === "number" ? value : Number.NaN;
}

export function stringListField(body: Record<string, unknown>, key: string): string[] {
  const value = body[key];
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}
