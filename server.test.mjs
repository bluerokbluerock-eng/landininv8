import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createLandingServer } from './server.mjs';

const crmUrl = 'https://crm.example/api/v1/leads/landingv8';

function setup({ crmStatus = 201, onRailway = false } = {}) {
  const saved = [];
  const conversions = [];
  const server = createLandingServer({
    root: import.meta.dirname,
    env: {
      CRM_BACKEND_URL: 'https://crm.example',
      CRM_LANDING_API_KEY: 'key-for-local-testing-only-1234567',
      META_CAPI_ACCESS_TOKEN: 'token-for-local-testing-only',
      RAILWAY_ENVIRONMENT_ID: onRailway ? 'test' : undefined,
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

  async function send(lossBand, cookie, extraHeaders = {}, extraFields = {}) {
    const requestId = randomUUID();
    const payload = {
      requestId, lossBand, name: 'Prueba local', phone: '+54 1100000000',
      consent: true, incidentMonths: 3,
      ...extraFields,
    };
    const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), {
      url: '/api/leads',
      method: 'POST',
      headers: {
        'content-type': 'application/json', host: 'landing.example',
        origin: 'https://landing.example', 'user-agent': 'Local test browser', cookie,
        ...extraHeaders,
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
  assert.deepEqual(saved[0].metaAttribution, { client_user_agent: 'Local test browser' });
  assert.equal(conversions.length, 0);

  for (const band of ['13k-28k', '28k-50k', 'over-50k']) {
    const result = await send(band);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true, id: result.requestId, trackRegistration: true });
    assert.equal(saved.at(-1)?.lossBand, band);
    assert.equal(saved.at(-1)?.requestId, result.requestId);
    assert.equal(conversions.at(-1)?.event_name, 'CompleteRegistration');
    assert.equal(conversions.at(-1)?.event_id, `landingv8-lead-${result.requestId}`);
    assert.equal(saved.at(-1)?.email, undefined);
    assert.equal(conversions.at(-1)?.user_data.em, undefined);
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

test('envía al CRM los datos del visitante disponibles y válidos', async () => {
  const { send, saved, conversions } = setup({ onRailway: true });
  const fbp = 'fb.1.1796000000000.123456789';
  const fbc = 'fb.1.1796000000000.ClickId_123';

  await send('under-13k', `_fbp=${fbp}; _fbc=${fbc}; session=private`, {
    'x-railway-edge': 'test-edge', 'x-real-ip': '192.0.2.15',
  });
  assert.deepEqual(saved[0].metaAttribution, {
    fbp, fbc, client_ip_address: '192.0.2.15', client_user_agent: 'Local test browser',
  });
  assert.equal(conversions.length, 0);

  await send('13k-28k', `_fbp=${fbp}; _fbc=invalid`, { 'x-real-ip': '192.0.2.15' });
  assert.deepEqual(saved[1].metaAttribution, { fbp, client_user_agent: 'Local test browser' });
  assert.equal(conversions[0].user_data.fbp, fbp);
  assert.equal(conversions[0].user_data.fbc, undefined);
});

test('envía los seis parámetros disponibles en CompleteRegistration', async () => {
  const { send, saved, conversions } = setup({ onRailway: true });
  const fbp = 'fb.1.1796000000000.123456789';
  const result = await send('13k-28k', `_fbp=${fbp}`, {
    referer: 'https://landing.example/?fbclid=ClickId_123',
    'x-railway-edge': 'test-edge', 'x-real-ip': '192.0.2.15',
  }, {
    name: 'Ángela Pérez', email: ' TEST@Example.COM ',
  });
  assert.equal(result.status, 200);
  assert.equal(saved[0].email, 'test@example.com');
  const { fbc } = saved[0].metaAttribution;
  assert.match(fbc, /^fb\.1\.\d{13}\.ClickId_123$/);
  const hash = value => createHash('sha256').update(value).digest('hex');
  assert.deepEqual(conversions[0].user_data, {
    fbc, fbp,
    client_ip_address: '192.0.2.15', client_user_agent: 'Local test browser',
    fn: [hash('ángela')], em: [hash('test@example.com')], ph: [hash('541100000000')],
  });
});

test('envía al CRM los nombres válidos de los parámetros de Meta Ads', async () => {
  const { send, saved } = setup();
  const result = await send('under-13k', '', {}, {
    campaign_name: ' Recuperación Argentina ',
    adset_name: 'Audiencia + 45',
    ad_name: 'Video & formulario',
    metaAdAttribution: { adId: '123456789', campaignName: 'Otra campaña' },
  });
  assert.equal(result.status, 200);
  assert.equal(saved[0].campaign_name, 'Recuperación Argentina');
  assert.equal(saved[0].adset_name, 'Audiencia + 45');
  assert.equal(saved[0].ad_name, 'Video & formulario');
  assert.equal(Object.hasOwn(saved[0], 'metaAdAttribution'), false);

  const anotherLead = await send('under-13k', '', {}, {
    campaign_name: '{{campaign.name}}',
    adset_name: 'a'.repeat(256),
    ad_name: 42,
  });
  assert.equal(anotherLead.status, 200);
  assert.equal(Object.hasOwn(saved[1], 'campaign_name'), false);
  assert.equal(Object.hasOwn(saved[1], 'adset_name'), false);
  assert.equal(Object.hasOwn(saved[1], 'ad_name'), false);
});

test('rechaza un correo inválido antes de enviar la solicitud', async () => {
  const { send, saved, conversions } = setup();
  const result = await send('13k-28k', '', {}, { email: 'correo-invalido' });
  assert.equal(result.status, 400);
  assert.equal(saved.length, 0);
  assert.equal(conversions.length, 0);
});
