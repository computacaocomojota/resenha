interface KvNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface PagesEnv {
  RESENHA_KV?: KvNamespaceLike;
}

interface PagesContext {
  request: Request;
  env: PagesEnv;
}

const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function generateShortId(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return out;
}

export async function onRequestPost(ctx: PagesContext): Promise<Response> {
  const kv = ctx.env.RESENHA_KV;
  if (!kv) {
    return Response.json(
      { ok: false, reason: 'kv_not_configured' },
      { status: 501 },
    );
  }

  let body: { payload?: unknown; view?: unknown };
  try {
    body = (await ctx.request.json()) as { payload?: unknown; view?: unknown };
  } catch {
    return Response.json({ ok: false, reason: 'invalid_json' }, { status: 400 });
  }

  if (typeof body.payload !== 'string' || !body.payload || body.payload.length > 32_768) {
    return Response.json({ ok: false, reason: 'invalid_payload' }, { status: 400 });
  }

  const view = body.view === 'edit' ? 'edit' : 'summary';

  // Generate collision-free short ID
  let id = generateShortId(6);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const existing = await kv.get(`r:${id}`);
    if (!existing) break;
    id = generateShortId(6);
  }

  await kv.put(
    `r:${id}`,
    JSON.stringify({ payload: body.payload, view }),
    { expirationTtl: TTL_SECONDS },
  );

  return Response.json({ ok: true, id, view });
}

export async function onRequestGet(ctx: PagesContext): Promise<Response> {
  const kv = ctx.env.RESENHA_KV;
  if (!kv) {
    return Response.json(
      { ok: false, reason: 'kv_not_configured' },
      { status: 501 },
    );
  }

  const url = new URL(ctx.request.url);
  const id = (url.searchParams.get('id') ?? '').trim();
  if (!/^[a-zA-Z0-9]{4,12}$/.test(id)) {
    return Response.json({ ok: false, reason: 'invalid_id' }, { status: 400 });
  }

  const raw = await kv.get(`r:${id}`);
  if (!raw) {
    return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
  }

  try {
    const parsed = JSON.parse(raw) as { payload?: string; view?: string };
    return Response.json({
      ok: true,
      payload: parsed.payload,
      view: parsed.view === 'edit' ? 'edit' : 'summary',
    });
  } catch {
    return Response.json({ ok: false, reason: 'corrupt_entry' }, { status: 500 });
  }
}
