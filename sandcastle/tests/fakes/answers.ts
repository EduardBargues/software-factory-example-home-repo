export function pageOf<T>(all: T[], url: string): { shown: T[]; headers: Record<string, string> } {
  const next = new URL(url);
  const perPage = Number(next.searchParams.get("per_page") ?? 30);
  const page = Number(next.searchParams.get("page") ?? 1);
  next.searchParams.set("page", String(page + 1));
  const headers = all.length > page * perPage ? { link: `<${next}>; rel="next"` } : undefined;
  return { shown: all.slice((page - 1) * perPage, page * perPage), headers: headers ?? {} };
}

export const timedOut = (): Response =>
  Response.json({ message: "Gateway Timeout" }, { status: 504 });

export const cutOff = (status: number): Response =>
  new Response(new ReadableStream({ start: (body) => body.error(new TypeError("terminated")) }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
