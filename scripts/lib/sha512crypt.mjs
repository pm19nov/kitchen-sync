/**
 * SHA-512-crypt ("$6$…"), the password hash Linux uses in /etc/shadow (Ulrich Drepper's specification,
 * https://www.akkadia.org/drepper/SHA-crypt.txt). macOS has no tool that makes these, and the card-preparation
 * script needs one so the Pi's login password never sits on the card in plain text.
 */
import { createHash, randomBytes } from 'node:crypto';

const ALPHABET = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const sha512 = (...parts) => {
  const h = createHash('sha512');
  for (const p of parts) h.update(p);
  return h.digest();
};

/** `len` bytes made of `block` repeated. */
function repeat(block, len) {
  const out = Buffer.alloc(len);
  for (let i = 0; i < len; i += block.length) block.copy(out, i, 0, Math.min(block.length, len - i));
  return out;
}

function b64(b2, b1, b0, n) {
  let w = (b2 << 16) | (b1 << 8) | b0;
  let s = '';
  for (let i = 0; i < n; i++) {
    s += ALPHABET[w & 0x3f];
    w >>= 6;
  }
  return s;
}

const ORDER = [
  [0, 21, 42],
  [22, 43, 1],
  [44, 2, 23],
  [3, 24, 45],
  [25, 46, 4],
  [47, 5, 26],
  [6, 27, 48],
  [28, 49, 7],
  [50, 8, 29],
  [9, 30, 51],
  [31, 52, 10],
  [53, 11, 32],
  [12, 33, 54],
  [34, 55, 13],
  [56, 14, 35],
  [15, 36, 57],
  [37, 58, 16],
  [59, 17, 38],
  [18, 39, 60],
  [40, 61, 19],
  [62, 20, 41],
];

/**
 * @param {string} password
 * @param {string} [salt] up to 16 characters from ./0-9A-Za-z (random if omitted)
 * @param {number} [rounds] 5000 is the default and isn't written into the hash
 */
export function sha512crypt(password, salt, rounds = 5000) {
  const s = (salt ?? [...randomBytes(16)].map((b) => ALPHABET[b & 0x3f]).join('')).slice(0, 16);
  rounds = Math.min(999_999_999, Math.max(1000, rounds));
  const P = Buffer.from(password, 'utf8');
  const S = Buffer.from(s, 'utf8');

  const B = sha512(P, S, P);
  const a = createHash('sha512').update(P).update(S).update(repeat(B, P.length));
  for (let n = P.length; n > 0; n >>= 1) a.update(n & 1 ? B : P);
  const A = a.digest();

  const DP = sha512(...Array(P.length).fill(P));
  const Pseq = repeat(DP, P.length);
  const DS = sha512(...Array(16 + A[0]).fill(S));
  const Sseq = repeat(DS, S.length);

  let C = A;
  for (let i = 0; i < rounds; i++) {
    const h = createHash('sha512');
    h.update(i & 1 ? Pseq : C);
    if (i % 3) h.update(Sseq);
    if (i % 7) h.update(Pseq);
    h.update(i & 1 ? C : Pseq);
    C = h.digest();
  }

  let out = '';
  for (const [x, y, z] of ORDER) out += b64(C[x], C[y], C[z], 4);
  out += b64(0, 0, C[63], 2);
  return `$6$${rounds === 5000 ? '' : `rounds=${rounds}$`}${s}$${out}`;
}
