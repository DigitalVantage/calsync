#!/usr/bin/env node
/**
 * Jednorazowe pozyskanie refresh tokenow.
 *
 *   node bin/auth.js google
 *   node bin/auth.js ms
 *
 * Wynik wklejasz do .env i wiecej do tego nie wracasz - dalej calsync rotuje
 * tokeny sam i zapisuje je w TOKEN_STORE.
 */

import crypto from 'node:crypto';
import http from 'node:http';
import { createInterface } from 'node:readline/promises';

const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const MS_SCOPE = 'offline_access Calendars.ReadWrite';
const CALLBACK_PORT = Number(process.env.AUTH_PORT || 8642);
const CALLBACK_TIMEOUT_MS = 5 * 60_000;

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(question)).trim();
  rl.close();
  return answer;
}

const value = (key, prompt) => process.env[key] || ask(prompt);

async function postForm(url, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = await res.json();
  if (!res.ok && !data.error) throw new Error(`${url} -> ${res.status}`);
  return data;
}

/** Odbiera jednorazowe przekierowanie OAuth na localhoscie. */
function awaitCallback(redirectUri, expectedState) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const params = new URL(req.url, redirectUri).searchParams;
      const finish = (message, outcome) => {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(message);
        server.close();
        outcome();
      };

      if (params.get('error')) {
        return finish('Autoryzacja odrzucona.', () => reject(new Error(params.get('error'))));
      }
      if (params.get('state') !== expectedState) {
        return finish('Niepoprawny state.', () => reject(new Error('Niezgodny parametr state')));
      }
      const code = params.get('code');
      if (!code) return finish('Brak kodu.', () => reject(new Error('Brak parametru code')));
      finish('Gotowe, mozesz zamknac karte.', () => resolve(code));
    });

    server.on('error', reject);
    server.listen(CALLBACK_PORT);

    const timer = setTimeout(() => {
      server.close();
      reject(new Error('Minelo 5 minut bez odpowiedzi z przegladarki'));
    }, CALLBACK_TIMEOUT_MS);
    timer.unref();
  });
}

async function google() {
  const clientId = await value('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_ID: ');
  const clientSecret = await value('GOOGLE_CLIENT_SECRET', 'GOOGLE_CLIENT_SECRET: ');
  const redirectUri = `http://localhost:${CALLBACK_PORT}`;
  const state = crypto.randomBytes(16).toString('hex');

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_SCOPE);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent'); // bez tego Google nie odda refresh tokenu przy kolejnej zgodzie
  url.searchParams.set('state', state);

  console.log(`\nOtworz w przegladarce:\n\n${url}\n`);
  const code = await awaitCallback(redirectUri, state);

  const data = await postForm('https://oauth2.googleapis.com/token', {
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  if (!data.refresh_token) {
    throw new Error(`Brak refresh_token w odpowiedzi: ${JSON.stringify(data)}`);
  }
  console.log(`\nGOOGLE_REFRESH_TOKEN=${data.refresh_token}\n`);
}

async function ms() {
  const clientId = await value('MS_CLIENT_ID', 'MS_CLIENT_ID: ');
  const tenant = process.env.MS_TENANT || 'common';
  const base = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0`;

  const flow = await postForm(`${base}/devicecode`, { client_id: clientId, scope: MS_SCOPE });
  if (!flow.device_code) throw new Error(`Nie udalo sie rozpoczac logowania: ${JSON.stringify(flow)}`);
  console.log(`\n${flow.message}\n`);

  const deadline = Date.now() + (flow.expires_in || 900) * 1000;
  for (;;) {
    if (Date.now() > deadline) throw new Error('Kod urzadzenia wygasl');
    await new Promise((r) => setTimeout(r, (flow.interval || 5) * 1000));

    const data = await postForm(`${base}/token`, {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: clientId,
      device_code: flow.device_code,
    });
    if (data.refresh_token) {
      console.log(`\nMS_REFRESH_TOKEN=${data.refresh_token}\n`);
      return;
    }
    if (data.error && !['authorization_pending', 'slow_down'].includes(data.error)) {
      throw new Error(`${data.error}: ${data.error_description ?? ''}`);
    }
  }
}

const flows = { google, ms };
const flow = flows[process.argv[2]];

if (!flow) {
  console.log('Uzycie: node bin/auth.js google | node bin/auth.js ms');
  process.exit(1);
}

try {
  await flow();
} catch (e) {
  console.error(`Blad: ${e.message}`);
  process.exit(1);
}
