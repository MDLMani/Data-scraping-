import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PublicAccessError,
  isPrivateOrReservedIp,
  safeFetchPublic,
  validateAndResolvePublicUrl,
  validatePublicHttpUrl,
} from '../server/urlSafety.js';

test('validatePublicHttpUrl accepts public HTTP/HTTPS URLs across any TLD and normalizes missing scheme', () => {
  const u1 = validatePublicHttpUrl('https://example.com/path?a=1');
  assert.equal(u1.href, 'https://example.com/path?a=1');

  const u2 = validatePublicHttpUrl('example.com/media');
  assert.equal(u2.href, 'https://example.com/media');

  for (const tldUrl of [
    'https://en.wikipedia.org/wiki/Voyager_program',
    'https://www.bbc.co.uk/news',
    'https://data.gov.in/catalog',
    'https://archive.org/details/BigBuckBunny_124?sort=title',
    'https://media.example.io:8443/stream.mp4',
  ]) {
    const parsed = validatePublicHttpUrl(tldUrl);
    assert.equal(parsed.href, tldUrl);
  }
});

test('validatePublicHttpUrl rejects non-HTTP protocols and embedded credentials', () => {
  assert.throws(
    () => validatePublicHttpUrl('file:///etc/passwd'),
    (err) => err instanceof PublicAccessError && err.code === 'UNSUPPORTED_PROTOCOL'
  );
  assert.throws(
    () => validatePublicHttpUrl('ftp://example.com/file.zip'),
    (err) => err instanceof PublicAccessError && err.code === 'UNSUPPORTED_PROTOCOL'
  );
  assert.throws(
    () => validatePublicHttpUrl('https://user:secret@example.com/'),
    (err) => err instanceof PublicAccessError && err.code === 'CREDENTIALS_NOT_ALLOWED'
  );
});

test('isPrivateOrReservedIp identifies private IPv4 and IPv6 ranges', () => {
  const blocked = [
    '127.0.0.1',
    '10.0.0.4',
    '172.16.10.2',
    '192.168.1.100',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  assert.equal(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946'), false);
});

test('validatePublicHttpUrl blocks localhost and internal hostnames', () => {
  for (const host of [
    'http://localhost:3000',
    'http://api.localhost',
    'http://service.internal',
    'http://printer.local',
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data/',
  ]) {
    assert.throws(
      () => validatePublicHttpUrl(host),
      (err) => err instanceof PublicAccessError && err.statusCode === 403
    );
  }
});

test('validateAndResolvePublicUrl blocks hostnames resolving to private IPs', async () => {
  await assert.rejects(
    () =>
      validateAndResolvePublicUrl('https://rebind.example.com', async () => [
        { address: '10.10.1.5' },
      ]),
    (err) => err instanceof PublicAccessError && err.code === 'PRIVATE_DNS_BLOCKED'
  );
});

test('safeFetchPublic blocks redirects into private networks and handles restricted HTTP codes', async () => {
  const publicLookup = async () => [{ address: '93.184.216.34' }];

  // Redirect into 127.0.0.1
  await assert.rejects(
    () =>
      safeFetchPublic('https://example.com/start', {
        lookupFn: publicLookup,
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { location: 'http://127.0.0.1:8080/secret' },
          }),
      }),
    (err) => err instanceof PublicAccessError && err.code === 'PRIVATE_IP_BLOCKED'
  );

  // Paywalled/restricted status codes
  for (const status of [401, 402, 403, 451]) {
    await assert.rejects(
      () =>
        safeFetchPublic('https://example.com/gated', {
          lookupFn: publicLookup,
          fetchImpl: async () => new Response('Forbidden', { status }),
        }),
      (err) => err instanceof PublicAccessError && err.code === 'RESTRICTED_CONTENT'
    );
  }
});
