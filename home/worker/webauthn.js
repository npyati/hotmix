/**
 * Passkeys (WebAuthn), checked by hand with WebCrypto: no library, so the
 * Worker deploys with no build step. Registration reads the new credential's
 * public key from the authenticator data (attestation "none": we don't ask
 * which device made it); sign-in checks the signature over the
 * authenticator data and the hash of the client data. ES256 and RS256.
 *
 * Every byte string travels as base64url.
 */

export function toBase64Url(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text) {
  const s = String(text ?? '');
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const randomBase64Url = (n = 32) => toBase64Url(crypto.getRandomValues(new Uint8Array(n)));

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

const equalBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The first CBOR item in bytes at offset: { value, end }. Maps become Map. */
export function decodeCbor(bytes, offset = 0) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = offset;
  const need = (n) => { if (at + n > bytes.length) throw new Error('CBOR cut short'); };
  const length = (info) => {
    if (info < 24) return info;
    if (info === 24) { need(1); return bytes[at++]; }
    if (info === 25) { need(2); const v = view.getUint16(at); at += 2; return v; }
    if (info === 26) { need(4); const v = view.getUint32(at); at += 4; return v; }
    if (info === 27) { need(8); const v = Number(view.getBigUint64(at)); at += 8; return v; }
    throw new Error('CBOR: indefinite lengths are not read');
  };
  const item = (depth) => {
    if (depth > 16) throw new Error('CBOR too deep');
    need(1);
    const first = bytes[at++];
    const major = first >> 5;
    const info = first & 31;
    switch (major) {
      case 0: return length(info);
      case 1: return -1 - length(info);
      case 2: { const n = length(info); need(n); const v = bytes.slice(at, at + n); at += n; return v; }
      case 3: { const n = length(info); need(n); const v = new TextDecoder().decode(bytes.subarray(at, at + n)); at += n; return v; }
      case 4: { const n = length(info); const v = []; for (let i = 0; i < n; i++) v.push(item(depth + 1)); return v; }
      case 5: { const n = length(info); const v = new Map(); for (let i = 0; i < n; i++) { const k = item(depth + 1); v.set(k, item(depth + 1)); } return v; }
      case 6: length(info); return item(depth + 1);
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22 || info === 23) return null;
        if (info === 25) { need(2); at += 2; return 0; }
        if (info === 26) { need(4); const v = view.getFloat32(at); at += 4; return v; }
        if (info === 27) { need(8); const v = view.getFloat64(at); at += 8; return v; }
        throw new Error('CBOR: unknown simple value');
      default: throw new Error('CBOR: unknown type');
    }
  };
  const value = item(0);
  return { value, end: at };
}

/** { rpIdHash, flags, signCount, credentialId?, publicKey? (COSE Map) } */
export function parseAuthData(bytes) {
  if (bytes.length < 37) throw new Error('authenticator data too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = {
    rpIdHash: bytes.slice(0, 32),
    flags: bytes[32],
    signCount: view.getUint32(33),
  };
  if (out.flags & 0x40) {
    if (bytes.length < 55) throw new Error('attested credential data too short');
    const idLength = view.getUint16(53);
    if (bytes.length < 55 + idLength) throw new Error('credential id cut short');
    out.credentialId = bytes.slice(55, 55 + idLength);
    out.publicKey = decodeCbor(bytes, 55 + idLength).value;
  }
  return out;
}

/** A COSE public key as { jwk, alg } for WebCrypto */
export function coseToJwk(cose) {
  if (!(cose instanceof Map)) throw new Error('public key is not a COSE map');
  const kty = cose.get(1);
  const alg = cose.get(3);
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) {
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) throw new Error('bad EC key');
    return { alg, jwk: { kty: 'EC', crv: 'P-256', x: toBase64Url(x), y: toBase64Url(y), ext: true } };
  }
  if (kty === 3 && alg === -257) {
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array)) throw new Error('bad RSA key');
    return { alg, jwk: { kty: 'RSA', alg: 'RS256', n: toBase64Url(n), e: toBase64Url(e), ext: true } };
  }
  throw new Error('Only ES256 and RS256 passkeys are taken');
}

/** A DER ECDSA signature as the 64 raw bytes WebCrypto wants */
export function derToRaw(der) {
  let at = 0;
  const read = () => der[at++];
  if (read() !== 0x30) throw new Error('signature is not DER');
  let len = read();
  if (len & 0x80) at += len & 0x7f;
  const int = () => {
    if (read() !== 0x02) throw new Error('signature is not DER');
    const n = read();
    let v = der.slice(at, at + n);
    at += n;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    if (v.length > 32) throw new Error('signature part too long');
    const out = new Uint8Array(32);
    out.set(v, 32 - v.length);
    return out;
  };
  const r = int();
  const s = int();
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

function readClientData(clientDataJSON, { type, challenge, origin }) {
  let data;
  try { data = JSON.parse(new TextDecoder().decode(clientDataJSON)); }
  catch { throw new Error('client data is not JSON'); }
  if (data.type !== type) throw new Error(`expected ${type}`);
  if (data.challenge !== challenge) throw new Error('challenge does not match');
  if (data.origin !== origin) throw new Error('origin does not match');
  if (data.crossOrigin === true) throw new Error('cross-origin request');
  return data;
}

async function checkRp(auth, rpId) {
  if (!equalBytes(auth.rpIdHash, await sha256(new TextEncoder().encode(rpId)))) throw new Error('wrong site');
  if (!(auth.flags & 0x01)) throw new Error('the person was not present');
}

/**
 * A new passkey, checked: { credentialId, jwk, alg, signCount }.
 * response: { clientDataJSON, attestationObject } as base64url.
 */
export async function verifyRegistration(response, { challenge, origin, rpId }) {
  const clientDataJSON = fromBase64Url(response.clientDataJSON);
  readClientData(clientDataJSON, { type: 'webauthn.create', challenge, origin });
  const attestation = decodeCbor(fromBase64Url(response.attestationObject)).value;
  if (!(attestation instanceof Map) || !(attestation.get('authData') instanceof Uint8Array)) throw new Error('bad attestation');
  const auth = parseAuthData(attestation.get('authData'));
  await checkRp(auth, rpId);
  if (!auth.credentialId || !auth.publicKey) throw new Error('no credential in the response');
  const { jwk, alg } = coseToJwk(auth.publicKey);
  return { credentialId: toBase64Url(auth.credentialId), jwk, alg, signCount: auth.signCount };
}

const importKey = (jwk, alg) => alg === -7
  ? crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  : crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);

/**
 * A sign-in, checked: { signCount }. response: { clientDataJSON,
 * authenticatorData, signature } as base64url; stored: { jwk, alg, signCount }.
 */
export async function verifyAssertion(response, { challenge, origin, rpId }, stored) {
  const clientDataJSON = fromBase64Url(response.clientDataJSON);
  readClientData(clientDataJSON, { type: 'webauthn.get', challenge, origin });
  const authData = fromBase64Url(response.authenticatorData);
  const auth = parseAuthData(authData);
  await checkRp(auth, rpId);
  const signed = new Uint8Array(authData.length + 32);
  signed.set(authData, 0);
  signed.set(await sha256(clientDataJSON), authData.length);
  const signature = fromBase64Url(response.signature);
  const key = await importKey(stored.jwk, stored.alg);
  const ok = stored.alg === -7
    ? await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(signature), signed)
    : await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, signature, signed);
  if (!ok) throw new Error('signature does not match');
  // A counter that goes backwards means a copied key
  if (auth.signCount !== 0 && stored.signCount !== 0 && auth.signCount <= stored.signCount) throw new Error('passkey counter went backwards');
  return { signCount: auth.signCount };
}
