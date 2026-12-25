export type SearchParams = Promise<Record<string, string | undefined>>;

export const pageParam = (value: string | undefined) => Math.min(100_000, Math.max(1, Math.trunc(Number(value)) || 1));

export const pageHref = (path: string, params: Record<string, string | undefined>) => (page: number) => {
  const next = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
  next.set("pagina", String(page));
  return `${path}?${next}`;
};
