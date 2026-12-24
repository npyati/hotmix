// /publish: the instrument opens this page with its text in the fragment
// (#doc=<share payload>). The page reads it here, in the browser,
// signs the person in with a passkey if needed, and posts the text.
(() => {
  const $ = (id) => document.getElementById(id);
  const toB64 = (buf) => {
    const b = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const fromB64 = (t) => {
    const b64 = t.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  };

  // The same reading as src/share.js decodeShare
  async function decode(payload) {
    let text = payload;
    try { text = decodeURIComponent(text); } catch { /* plain */ }
    const fatal = new TextDecoder('utf-8', { fatal: true });
    if (text.startsWith('z.')) {
      const stream = new Blob([fromB64(text.slice(2))]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return fatal.decode(await new Response(stream).arrayBuffer());
    }
    return fatal.decode(fromB64(text));
  }

  const post = async (path, body) => {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status}).`);
    return data;
  };

  const section = $('publish');
  let handle = section.dataset.handle || '';
  let text = null;

  function show() {
    $('signed-in').hidden = !handle;
    $('signed-out').hidden = !!handle;
    $('me').textContent = handle;
    $('details').hidden = !(handle && text !== null);
  }

  const say = (id, message) => { $(id).textContent = message || ''; };

  async function register(ev) {
    ev.preventDefault();
    say('account-note', '');
    const wanted = new FormData(ev.target).get('handle').trim().toLowerCase();
    try {
      const { challengeId, options } = await post('/api/register/options', { handle: wanted });
      const credential = await navigator.credentials.create({
        publicKey: {
          ...options,
          challenge: fromB64(options.challenge),
          user: { ...options.user, id: fromB64(options.user.id) },
        },
      });
      const done = await post('/api/register/verify', {
        challengeId,
        credential: {
          id: credential.id,
          response: {
            clientDataJSON: toB64(credential.response.clientDataJSON),
            attestationObject: toB64(credential.response.attestationObject),
          },
        },
      });
      handle = done.handle;
      show();
    } catch (err) {
      say('account-note', err.name === 'NotAllowedError' ? 'The passkey was not made.' : err.message);
    }
  }

  async function signIn() {
    say('account-note', '');
    try {
      const { challengeId, options } = await post('/api/login/options');
      const credential = await navigator.credentials.get({
        publicKey: { ...options, challenge: fromB64(options.challenge) },
      });
      const done = await post('/api/login/verify', {
        challengeId,
        credential: {
          id: credential.id,
          response: {
            clientDataJSON: toB64(credential.response.clientDataJSON),
            authenticatorData: toB64(credential.response.authenticatorData),
            signature: toB64(credential.response.signature),
          },
        },
      });
      handle = done.handle;
      show();
    } catch (err) {
      say('account-note', err.name === 'NotAllowedError' ? 'Sign-in was cancelled.' : err.message);
    }
  }

  // Another passkey for this account, made on this device
  async function addPasskey() {
    say('account-note', '');
    try {
      const { challengeId, options } = await post('/api/passkeys/options');
      const credential = await navigator.credentials.create({
        publicKey: {
          ...options,
          challenge: fromB64(options.challenge),
          user: { ...options.user, id: fromB64(options.user.id) },
          excludeCredentials: (options.excludeCredentials || []).map((c) => ({ ...c, id: fromB64(c.id) })),
        },
      });
      const done = await post('/api/passkeys/verify', {
        challengeId,
        credential: {
          id: credential.id,
          response: {
            clientDataJSON: toB64(credential.response.clientDataJSON),
            attestationObject: toB64(credential.response.attestationObject),
          },
        },
      });
      say('account-note', `Added. ${done.handle} has ${done.passkeys} passkeys.`);
    } catch (err) {
      say('account-note', err.name === 'InvalidStateError' ? 'This device already has a passkey for this account.'
        : err.name === 'NotAllowedError' ? 'The passkey was not made.' : err.message);
    }
  }

  async function signOut() {
    await post('/api/signout').catch(() => {});
    handle = '';
    show();
  }

  async function publish(ev) {
    ev.preventDefault();
    say('publish-note', 'Publishing…');
    const form = new FormData(ev.target);
    try {
      const done = await post('/api/publish', { text, name: form.get('name'), description: form.get('description') });
      const page = `/i/${done.id}`;
      $('publish-note').innerHTML = '';
      const link = Object.assign(document.createElement('a'), { href: page, className: 'under', textContent: `hotmix.studio${page}` });
      const keep = Object.assign(document.createElement('a'), { href: done.keepWorking, className: 'under', textContent: 'keep working on it' });
      $('publish-note').append(done.existed ? 'Already published, at ' : 'Published, at ', link, '. ', keep, ' (its next version will say where it came from).');
    } catch (err) {
      say('publish-note', err.message);
    }
  }

  async function start() {
    if (!window.PublicKeyCredential) say('account-note', 'This browser has no passkeys, so it can’t sign in.');
    const match = /^#doc=([^&]*)(.*)$/s.exec(location.hash);
    if (match) {
      try {
        text = await decode(match[1]);
        // The name is the text's name line; without one, the name typed
        // here is written into the text as its name line when it's published
        const field = document.querySelector('#details [name="name"]');
        const named = /^name[ \t]+([^#\n]*[^#\s])/m.exec(text);
        if (named) {
          field.value = named[1].slice(0, 60);
          field.readOnly = true;
          $('name-note').hidden = false;
        }
        $('text').textContent = text;
        $('preview').hidden = false;
      } catch {
        say('account-note', 'The link was cut off, so there’s nothing to publish. Press publish in the instrument again.');
      }
    } else {
      $('nothing').hidden = false;
    }
    show();
  }

  $('register').addEventListener('submit', register);
  $('sign-in').addEventListener('click', signIn);
  $('sign-out').addEventListener('click', signOut);
  $('add-passkey').addEventListener('click', addPasskey);
  $('details').addEventListener('submit', publish);
  start();
})();
