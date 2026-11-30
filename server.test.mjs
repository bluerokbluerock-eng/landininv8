import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createLandingServer } from './server.mjs';

const crmUrl = 'https://crm.example/api/v1/leads/landingv8';

function setup({ crmStatus = 201 } = {}) {
  const saved = [];
  const conversions = [];
  const server = createLandingServer({
    root: import.meta.dirname,
    env: {
      CRM_BACKEND_URL: 'https://crm.example',
      CRM_LANDING_API_KEY: 'key-for-local-testing-only-1234567',
      META_CAPI_ACCESS_TOKEN: 'token-for-local-testing-only',
    },
    async fetchImpl(url, { body }) {
      if (String(url) === crmUrl) {
        if (crmStatus !== 201) return new Response(null, { status: crmStatus });
        const lead = JSON.parse(body);
        saved.push(lead);
        return Response.json({ ok: true, id: lead.requestId }, { status: crmStatus });
      }
      assert.equal(new URL(url).hostname, 'graph.facebook.com');
      const [event] = JSON.parse(body).data;
      conversions.push(event);
      return Response.json({ events_received: 1 });
    },
  });

  async function send(lossBand, cookie) {
    const requestId = randomUUID();
    const payload = {
      requestId, lossBand, name: 'Prueba local', phone: '+54 1100000000',
      consent: true, incidentMonths: 3,
    };
    const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), {
      url: '/api/leads',
      method: 'POST',
      headers: {
        'content-type': 'application/json', host: 'landing.example',
        origin: 'https://landing.example', 'user-agent': 'Local test browser', cookie,
      },
    });
    const response = {
      writeHead(status) { this.status = status; },
      end(body) { this.body = JSON.parse(body); },
    };
    await server.listeners('request')[0](request, response);
    return { requestId, status: response.status, body: response.body };
  }

  return { send, saved, conversions };
}

test('confirma los cuatro tramos después de guardarlos y activa Meta para tres', async () => {
  const { send, saved, conversions } = setup();
  const under = await send('under-13k');
  assert.equal(under.status, 200);
  assert.deepEqual(under.body, { ok: true, id: under.requestId, trackRegistration: false });
  assert.equal(saved[0]?.requestId, under.requestId);
  assert.equal(conversions.length, 0);

  for (const band of ['13k-28k', '28k-50k', 'over-50k']) {
    const result = await send(band);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, id: result.requestId, trackRegistration: true });
    assert.equal(saved.at(-1)?.lossBand, band);
    assert.equal(saved.at(-1)?.requestId, result.requestId);
    assert.equal(conversions.at(-1)?.event_name, 'CompleteRegistration');
    assert.equal(conversions.at(-1)?.event_id, `landingv8-lead-${result.requestId}`);
  }
  assert.equal(saved.length, 4);
  assert.equal(conversions.length, 3);
});

test('espera una confirmación del CRM para un tramo menor o mayor a 13k', async t => {
  t.mock.method(console, 'warn', () => {});
  const { send, conversions } = setup({ crmStatus: 503 });
  for (const band of ['under-13k', '13k-28k']) {
    const result = await send(band);
    assert.equal(result.status, 502);
    assert.equal(result.body.ok, false);
  }
  assert.equal(conversions.length, 0);
});

test('usa las cookies de atribución solo para CompleteRegistration', async () => {
  const { send, saved, conversions } = setup();
  const fbp = 'fb.1.1796000000000.123456789';
  const fbc = 'fb.1.1796000000000.ClickId_123';

  await send('under-13k', `_fbp=${fbp}; _fbc=${fbc}; session=private`);
  assert.equal(saved[0].metaAttribution, undefined);
  assert.equal(conversions.length, 0);

  await send('13k-28k', `_fbp=${fbp}; _fbc=${fbc}`);
  assert.equal(saved[1].metaAttribution, undefined);
  assert.equal(conversions[0].user_data.fbp, fbp);
  assert.equal(conversions[0].user_data.fbc, fbc);
});
