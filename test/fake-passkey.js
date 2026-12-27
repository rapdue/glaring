// A passkey device for tests: answers WebAuthn options the way a browser would, with a real key
// pair (ES256), so that the server's verification runs as it does with a real device.
const crypto = require('crypto');

const b64 = buf => Buffer.from(buf).toString('base64url');
const sha256 = data => crypto.createHash('sha256').update(data).digest();

// The few CBOR types an attestation object needs.
function cbor(v) {
  const head = (major, n) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]));
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

const PRESENT = 0x01, VERIFIED = 0x04, ATTESTED = 0x40;

function fakePasskey({ verified = true } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const rawId = crypto.randomBytes(16);
  let counter = 0;

  const authData = (rpId, flags, extra = Buffer.alloc(0)) => {
    const n = Buffer.alloc(4);
    n.writeUInt32BE(++counter);
    return Buffer.concat([sha256(rpId), Buffer.from([flags | PRESENT | (verified ? VERIFIED : 0)]), n, extra]);
  };
  const clientData = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const answer = response => ({ id: b64(rawId), rawId: b64(rawId), type: 'public-key', clientExtensionResults: {}, response });

  return {
    id: b64(rawId),
    create(options, origin) {
      const jwk = publicKey.export({ format: 'jwk' });
      const cose = new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]);
      const length = Buffer.from([0, rawId.length]);
      const data = authData(options.rp.id, ATTESTED, Buffer.concat([Buffer.alloc(16), length, rawId, cbor(cose)]));
      return answer({
        clientDataJSON: b64(clientData('webauthn.create', options.challenge, origin)),
        attestationObject: b64(cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', data]]))),
        transports: ['internal'],
      });
    },
    get(options, origin) {
      const data = authData(options.rpId, 0);
      const client = clientData('webauthn.get', options.challenge, origin);
      const signature = crypto.sign('sha256', Buffer.concat([data, sha256(client)]), privateKey);
      return answer({ clientDataJSON: b64(client), authenticatorData: b64(data), signature: b64(signature) });
    },
  };
}

module.exports = { fakePasskey };
