#!/usr/bin/env node
/**
 * One-off retrieval of refresh tokens.
 *
 *   node bin/auth.js google
 *   node bin/auth.js ms
 *
 * Paste the result into .env and never come back here - from then on calsync
 * rotates the tokens itself and keeps them in TOKEN_STORE.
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

/** Receives the one-time OAuth redirect on localhost. */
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
        return finish('Authorization denied.', () => reject(new Error(params.get('error'))));
      }
      if (params.get('state') !== expectedState) {
        return finish('Invalid state.', () => reject(new Error('State parameter mismatch')));
      }
      const code = params.get('code');
      if (!code) return finish('No code.', () => reject(new Error('Missing code parameter')));
      finish('Done, you can close this tab.', () => resolve(code));
    });

    server.on('error', reject);
    server.listen(CALLBACK_PORT);

    const timer = setTimeout(() => {
      server.close();
      reject(new Error('Five minutes passed with no answer from the browser'));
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
  url.searchParams.set('prompt', 'consent'); // without this Google withholds the refresh token on repeat consent
  url.searchParams.set('state', state);

  console.log(`\nOpen in a browser:\n\n${url}\n`);
  const code = await awaitCallback(redirectUri, state);

  const data = await postForm('https://oauth2.googleapis.com/token', {
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  if (!data.refresh_token) {
    // Never echo the raw response here. When Google withholds the refresh token
    // it still hands back an access token, and this message goes to a terminal,
    // a scrollback buffer and quite possibly a pasted bug report.
    const reason = data.error
      ? `${data.error}: ${data.error_description ?? ''}`.trim()
      : 'the response carried an access token but no refresh token';
    throw new Error(
      `Google returned no refresh token (${reason}). This usually means the account has already ` +
        'consented to this client. Remove the app at https://myaccount.google.com/permissions and run the bootstrap again.',
    );
  }
  console.log(`\nGOOGLE_REFRESH_TOKEN=${data.refresh_token}\n`);
}

async function ms() {
  const clientId = await value('MS_CLIENT_ID', 'MS_CLIENT_ID: ');
  const tenant = process.env.MS_TENANT || 'common';
  const base = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0`;

  const flow = await postForm(`${base}/devicecode`, { client_id: clientId, scope: MS_SCOPE });
  if (!flow.device_code) throw new Error(`Could not start the sign-in: ${JSON.stringify(flow)}`);
  console.log(`\n${flow.message}\n`);

  const deadline = Date.now() + (flow.expires_in || 900) * 1000;
  for (;;) {
    if (Date.now() > deadline) throw new Error('The device code expired');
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
    if (data.access_token) {
      // Sign-in worked but the tenant did not grant offline_access. Without
      // this branch the loop keeps polling a completed flow until the device
      // code expires, and reports that expiry as the problem.
      throw new Error(
        'Sign-in succeeded but no refresh token came back - the tenant did not grant offline_access. ' +
          'Check the delegated permissions on the app registration.',
      );
    }
    if (data.error && !['authorization_pending', 'slow_down'].includes(data.error)) {
      throw new Error(`${data.error}: ${data.error_description ?? ''}`);
    }
  }
}

const flows = { google, ms };
const flow = flows[process.argv[2]];

if (!flow) {
  console.log('Usage: node bin/auth.js google | node bin/auth.js ms');
  process.exit(1);
}

try {
  await flow();
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}
