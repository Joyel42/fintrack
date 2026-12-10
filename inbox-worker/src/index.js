// Fintrack inbox: holds bank messages from the iPhone Shortcut until the app collects them.
//   POST /add      { "text": "<sms>" }        (from the Shortcut)
//   GET  /pending                              (from the app)  -> { messages: [{ id, text }] }
//   POST /ack      { "ids": ["..."] }          (from the app)  deletes what it saved
// Every request needs  Authorization: Bearer <TOKEN>  (TOKEN is a Worker secret).

const MAX_TEXT = 4000; // an SMS is far shorter; refuse anything huge
const KEEP_SECONDS = 14 * 24 * 3600; // unclaimed messages vanish after 14 days
const MAX_IDS = 500;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

// Compare without leaking where the strings differ.
function sameSecret(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const token = (env.TOKEN ?? '').trim(); // tolerate a stray newline in the stored secret
    const auth = request.headers.get('authorization') ?? '';
    if (!token || !auth.startsWith('Bearer ') || !sameSecret(auth.slice(7), token)) {
      return json({ error: 'unauthorized' }, 401);
    }
    const path = new URL(request.url).pathname;

    if (request.method === 'POST' && path === '/add') {
      let text = '';
      const type = request.headers.get('content-type') ?? '';
      if (type.includes('application/json')) {
        try {
          const body = await request.json();
          text = typeof body.text === 'string' ? body.text : '';
        } catch {
          return json({ error: 'bad json' }, 400);
        }
      } else {
        text = await request.text();
      }
      text = text.trim();
      if (!text) return json({ error: 'empty' }, 400);
      if (text.length > MAX_TEXT) return json({ error: 'too long' }, 413);
      // Time first so the oldest message sorts first.
      const id = `m:${String(Date.now()).padStart(15, '0')}:${crypto.randomUUID().slice(0, 8)}`;
      await env.INBOX.put(id, text, { expirationTtl: KEEP_SECONDS });
      return json({ ok: true });
    }

    if (request.method === 'GET' && path === '/pending') {
      const list = await env.INBOX.list({ prefix: 'm:', limit: MAX_IDS });
      const messages = [];
      for (const k of list.keys) {
        const text = await env.INBOX.get(k.name);
        if (text !== null) messages.push({ id: k.name, text });
      }
      return json({ messages });
    }

    if (request.method === 'POST' && path === '/ack') {
      let ids = [];
      try {
        ids = (await request.json()).ids;
      } catch {
        return json({ error: 'bad json' }, 400);
      }
      if (!Array.isArray(ids) || ids.length > MAX_IDS) return json({ error: 'bad ids' }, 400);
      for (const id of ids) {
        if (typeof id === 'string' && id.startsWith('m:')) await env.INBOX.delete(id);
      }
      return json({ ok: true });
    }

    return json({ error: 'not found' }, 404);
  },
};

