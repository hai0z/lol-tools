// Pure-Node loader for the official Deceive Let's Encrypt certificate
// (https://mln.cx/deceive/localhost.pfx -> CN=deceive-localhost.molenzwiebel.xyz).
//
// Node 20+/24 OpenSSL 3 disables legacy PKCS#12 PBE (RC2-40-CBC), so we parse the
// PKCS#12 ASN.1 envelope directly in pure JS using RFC 7292 KDF + Node's built-in
// des-ede3-cbc (for the PKCS#8 private key) + RFC 2268 RC2-40-CBC (for the cert bag).
// Zero external dependencies, zero subprocesses, works identically in dev & packaged .exe.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const DECEIVE_LOCALHOST_DOMAIN = "deceive-localhost.molenzwiebel.xyz";
const DECEIVE_PFX_URL = "https://mln.cx/deceive/localhost.pfx";

// ---- Minimal ASN.1 DER / BER reader ----
function readAsn1(buf, offset = 0) {
  if (offset >= buf.length) throw new Error("ASN.1 EOF");
  const tag = buf[offset];
  let pos = offset + 1;
  let len = buf[pos++];
  let indefinite = false;
  if (len === 0x80) {
    indefinite = true;
    len = -1;
  } else if (len & 0x80) {
    const numBytes = len & 0x7f;
    len = 0;
    for (let i = 0; i < numBytes; i++) len = (len << 8) | buf[pos++];
  }

  const constructed = (tag & 0x20) !== 0;
  let valueStart = pos;
  let valueEnd;
  let nextOffset;

  if (indefinite) {
    // Parse children until EOC (0x00 0x00)
    const children = [];
    let cur = valueStart;
    while (cur < buf.length) {
      if (buf[cur] === 0x00 && buf[cur + 1] === 0x00) {
        valueEnd = cur;
        nextOffset = cur + 2;
        break;
      }
      const child = readAsn1(buf, cur);
      children.push(child);
      cur = child.nextOffset;
    }
    if (nextOffset === undefined) throw new Error("ASN.1 missing EOC");
    return {
      tag,
      constructed,
      start: offset,
      end: nextOffset,
      nextOffset,
      raw: buf.subarray(offset, nextOffset),
      value: buf.subarray(valueStart, valueEnd),
      children,
    };
  }

  valueEnd = valueStart + len;
  nextOffset = valueEnd;
  const node = {
    tag,
    constructed,
    start: offset,
    end: nextOffset,
    nextOffset,
    raw: buf.subarray(offset, nextOffset),
    value: buf.subarray(valueStart, valueEnd),
    children: null,
  };
  if (constructed) {
    const children = [];
    let cur = valueStart;
    while (cur < valueEnd) {
      const child = readAsn1(buf, cur);
      children.push(child);
      cur = child.nextOffset;
    }
    node.children = children;
  }
  return node;
}

function decodeOid(buf) {
  const out = [Math.floor(buf[0] / 40), buf[0] % 40];
  let val = 0;
  for (let i = 1; i < buf.length; i++) {
    val = (val << 7) | (buf[i] & 0x7f);
    if ((buf[i] & 0x80) === 0) {
      out.push(val);
      val = 0;
    }
  }
  return out.join(".");
}

function decodeInt(buf) {
  let v = 0;
  for (let i = 0; i < buf.length; i++) v = v * 256 + buf[i];
  return v;
}

function collectOctetBytes(node) {
  if (!node.constructed) return node.value;
  return Buffer.concat((node.children || []).map(collectOctetBytes));
}

// ---- RFC 7292 PKCS#12 Key Derivation (SHA-1) ----
function pkcs12Kdf(idByte, password, salt, iterations, outLen) {
  const v = 64; // SHA-1 block size
  const D = Buffer.alloc(v, idByte);

  const repeatToBlocks = (src) => {
    if (!src || src.length === 0) return Buffer.alloc(0);
    const total = v * Math.ceil(src.length / v);
    const out = Buffer.alloc(total);
    for (let i = 0; i < total; i++) out[i] = src[i % src.length];
    return out;
  };

  // BMPString password (UTF-16BE + 2-byte null terminator; empty string -> [0, 0])
  const pwdBytes = Buffer.alloc((password.length + 1) * 2);
  for (let i = 0; i < password.length; i++) {
    pwdBytes.writeUInt16BE(password.charCodeAt(i), i * 2);
  }

  const S = repeatToBlocks(salt);
  const P = repeatToBlocks(pwdBytes);
  const I = Buffer.concat([S, P]);

  const chunks = [];
  let produced = 0;
  while (produced < outLen) {
    let A = crypto.createHash("sha1").update(D).update(I).digest();
    for (let r = 1; r < iterations; r++) {
      A = crypto.createHash("sha1").update(A).digest();
    }
    chunks.push(A);
    produced += A.length;

    if (produced < outLen) {
      const B = Buffer.alloc(v);
      for (let i = 0; i < v; i++) B[i] = A[i % A.length];
      for (let off = 0; off < I.length; off += v) {
        let carry = 1;
        for (let j = v - 1; j >= 0; j--) {
          const sum = I[off + j] + B[j] + carry;
          I[off + j] = sum & 0xff;
          carry = sum >> 8;
        }
      }
    }
  }
  return Buffer.concat(chunks).subarray(0, outLen);
}

// ---- RFC 2268 RC2-CBC (for PKCS#12 pbeWithSHA1And40BitRC2-CBC cert bag) ----
const RC2_PITABLE = new Uint8Array([
  0xd9, 0x78, 0xf9, 0xc4, 0x19, 0xdd, 0xb5, 0xed, 0x28, 0xe9, 0xfd, 0x79, 0x4a, 0xa0, 0xd8, 0x9d,
  0xc6, 0x7e, 0x37, 0x83, 0x2b, 0x76, 0x53, 0x8e, 0x62, 0x4c, 0x64, 0x88, 0x44, 0x8b, 0xfb, 0xa2,
  0x17, 0x9a, 0x59, 0xf5, 0x87, 0xb3, 0x4f, 0x13, 0x61, 0x45, 0x6d, 0x8d, 0x09, 0x81, 0x7d, 0x32,
  0xbd, 0x8f, 0x40, 0xeb, 0x86, 0xb7, 0x7b, 0x0b, 0xf0, 0x95, 0x21, 0x22, 0x5c, 0x6b, 0x4e, 0x82,
  0x54, 0xd6, 0x65, 0x93, 0xce, 0x60, 0xb2, 0x1c, 0x73, 0x56, 0xc0, 0x14, 0xa7, 0x8c, 0xf1, 0xdc,
  0x12, 0x75, 0xca, 0x1f, 0x3b, 0xbe, 0xe4, 0xd1, 0x42, 0x3d, 0xd4, 0x30, 0xa3, 0x3c, 0xb6, 0x26,
  0x6f, 0xbf, 0x0e, 0xda, 0x46, 0x69, 0x07, 0x57, 0x27, 0xf2, 0x1d, 0x9b, 0xbc, 0x94, 0x43, 0x03,
  0xf8, 0x11, 0xc7, 0xf6, 0x90, 0xef, 0x3e, 0xe7, 0x06, 0xc3, 0xd5, 0x2f, 0xc8, 0x66, 0x1e, 0xd7,
  0x08, 0xe8, 0xea, 0xde, 0x80, 0x52, 0xee, 0xf7, 0x84, 0xaa, 0x72, 0xac, 0x35, 0x4d, 0x6a, 0x2a,
  0x96, 0x1a, 0xd2, 0x71, 0x5a, 0x15, 0x49, 0x74, 0x4b, 0x9f, 0xd0, 0x5e, 0x04, 0x18, 0xa4, 0xec,
  0xc2, 0xe0, 0x41, 0x6e, 0x0f, 0x51, 0xcb, 0xcc, 0x24, 0x91, 0xaf, 0x50, 0xa1, 0xf4, 0x70, 0x39,
  0x99, 0x7c, 0x3a, 0x85, 0x23, 0xb8, 0xb4, 0x7a, 0xfc, 0x02, 0x36, 0x5b, 0x25, 0x55, 0x97, 0x31,
  0x2d, 0x5d, 0xfa, 0x98, 0xe3, 0x8a, 0x92, 0xae, 0x05, 0xdf, 0x29, 0x10, 0x67, 0x6c, 0xba, 0xc9,
  0xd3, 0x00, 0xe6, 0xcf, 0xe1, 0x9e, 0xa8, 0x2c, 0x63, 0x16, 0x01, 0x3f, 0x58, 0xe2, 0x89, 0xa9,
  0x0d, 0x38, 0x34, 0x1b, 0xab, 0x33, 0xff, 0xb0, 0xbb, 0x48, 0x0c, 0x5f, 0xb9, 0xb1, 0xcd, 0x2e,
  0xc5, 0xf3, 0xdb, 0x47, 0xe5, 0xa5, 0x9c, 0x77, 0x0a, 0xa6, 0x20, 0x68, 0xfe, 0x7f, 0xc1, 0xad,
]);

function rc2KeyExpand(keyBytes, effectiveBits) {
  const L = new Uint8Array(128);
  const T = keyBytes.length;
  for (let i = 0; i < T; i++) L[i] = keyBytes[i];
  for (let i = T; i < 128; i++) L[i] = RC2_PITABLE[(L[i - 1] + L[i - T]) & 0xff];
  const T8 = Math.floor((effectiveBits + 7) / 8);
  const TM = 255 % (1 << (8 + effectiveBits - 8 * T8));
  L[128 - T8] = RC2_PITABLE[L[128 - T8] & TM];
  for (let i = 127 - T8; i >= 0; i--) L[i] = RC2_PITABLE[L[i + 1] ^ L[i + T8]];
  const K = new Uint16Array(64);
  for (let i = 0; i < 64; i++) K[i] = L[2 * i] | (L[2 * i + 1] << 8);
  return K;
}

function ror16(x, n) {
  return ((x >>> n) | (x << (16 - n))) & 0xffff;
}

function decryptRc2Cbc(ciphertext, keyBytes, iv, effectiveBits = 40) {
  const K = rc2KeyExpand(keyBytes, effectiveBits);
  const out = Buffer.alloc(ciphertext.length);
  let prev = Buffer.from(iv);

  for (let off = 0; off < ciphertext.length; off += 8) {
    const block = ciphertext.subarray(off, off + 8);
    let r0 = block.readUInt16LE(0);
    let r1 = block.readUInt16LE(2);
    let r2 = block.readUInt16LE(4);
    let r3 = block.readUInt16LE(6);

    const rmash = () => {
      r3 = (r3 - K[r2 & 63]) & 0xffff;
      r2 = (r2 - K[r1 & 63]) & 0xffff;
      r1 = (r1 - K[r0 & 63]) & 0xffff;
      r0 = (r0 - K[r3 & 63]) & 0xffff;
    };

    const rmix = (jBase) => {
      r3 = (ror16(r3, 5) - K[jBase + 3] - (r2 & r1) - (~r2 & r0)) & 0xffff;
      r2 = (ror16(r2, 3) - K[jBase + 2] - (r1 & r0) - (~r1 & r3)) & 0xffff;
      r1 = (ror16(r1, 2) - K[jBase + 1] - (r0 & r3) - (~r0 & r2)) & 0xffff;
      r0 = (ror16(r0, 1) - K[jBase] - (r3 & r2) - (~r3 & r1)) & 0xffff;
    };

    for (let r = 15; r >= 11; r--) rmix(r * 4);
    rmash();
    for (let r = 10; r >= 5; r--) rmix(r * 4);
    rmash();
    for (let r = 4; r >= 0; r--) rmix(r * 4);

    const plain = Buffer.alloc(8);
    plain.writeUInt16LE(r0, 0);
    plain.writeUInt16LE(r1, 2);
    plain.writeUInt16LE(r2, 4);
    plain.writeUInt16LE(r3, 6);
    for (let i = 0; i < 8; i++) out[off + i] = plain[i] ^ prev[i];
    prev = block;
  }

  // Remove PKCS#7 padding
  const pad = out[out.length - 1];
  if (pad < 1 || pad > 8) throw new Error("RC2 PKCS7 padding invalid");
  return out.subarray(0, out.length - pad);
}

function decryptPbe(oid, paramsSeq, encryptedBytes, password) {
  const salt = paramsSeq.children[0].value;
  const iter = decodeInt(paramsSeq.children[1].value);

  if (oid === "1.2.840.113549.1.12.1.3") {
    // pbeWithSHA1And3-KeyTripleDES-CBC
    const key = pkcs12Kdf(1, password, salt, iter, 24);
    const iv = pkcs12Kdf(2, password, salt, iter, 8);
    const decipher = crypto.createDecipheriv("des-ede3-cbc", key, iv);
    return Buffer.concat([decipher.update(encryptedBytes), decipher.final()]);
  }

  if (oid === "1.2.840.113549.1.12.1.6") {
    // pbeWithSHA1And40BitRC2-CBC
    const key = pkcs12Kdf(1, password, salt, iter, 5);
    const iv = pkcs12Kdf(2, password, salt, iter, 8);
    return decryptRc2Cbc(encryptedBytes, key, iv, 40);
  }

  if (oid === "1.2.840.113549.1.12.1.4") {
    // pbeWithSHA1And2-KeyTripleDES-CBC
    const key16 = pkcs12Kdf(1, password, salt, iter, 16);
    const key24 = Buffer.concat([key16, key16.subarray(0, 8)]);
    const iv = pkcs12Kdf(2, password, salt, iter, 8);
    const decipher = crypto.createDecipheriv("des-ede3-cbc", key24, iv);
    return Buffer.concat([decipher.update(encryptedBytes), decipher.final()]);
  }

  throw new Error(`Unsupported PKCS#12 PBE OID: ${oid}`);
}

function toPem(label, derBuf) {
  const b64 = derBuf.toString("base64");
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

function parseSafeBags(safeContentsDer, password, out) {
  const seq = readAsn1(safeContentsDer, 0);
  for (const bag of seq.children || []) {
    const bagId = decodeOid(bag.children[0].value);
    const bagValWrap = bag.children[1]; // [0] EXPLICIT
    const bagVal = bagValWrap.children[0];

    if (bagId === "1.2.840.113549.1.12.10.1.2") {
      // pkcs8ShroudedKeyBag -> EncryptedPrivateKeyInfo
      const algSeq = bagVal.children[0];
      const encOid = decodeOid(algSeq.children[0].value);
      const encParams = algSeq.children[1];
      const encData = collectOctetBytes(bagVal.children[1]);
      const pkcs8Der = decryptPbe(encOid, encParams, encData, password);
      out.keys.push(pkcs8Der);
    } else if (bagId === "1.2.840.113549.1.12.10.1.1") {
      // keyBag (unencrypted PKCS#8)
      out.keys.push(bagVal.raw);
    } else if (bagId === "1.2.840.113549.1.12.10.1.3") {
      // certBag -> SEQUENCE { certId OID, [0] EXPLICIT certValue OCTET STRING }
      const certWrap = bagVal.children[1];
      const certOctet = certWrap.children[0];
      out.certs.push(collectOctetBytes(certOctet));
    }
  }
}

export function extractPemFromPkcs12(pfxBuf, password = "") {
  const pfx = readAsn1(pfxBuf, 0);
  const authSafe = pfx.children[1]; // ContentInfo
  const authSafeWrap = authSafe.children[1]; // [0] EXPLICIT OCTET STRING
  const authSafeBytes = collectOctetBytes(authSafeWrap.children[0]);
  const contentInfos = readAsn1(authSafeBytes, 0);

  const extracted = { keys: [], certs: [] };

  for (const ci of contentInfos.children || []) {
    const ciType = decodeOid(ci.children[0].value);
    const ciWrap = ci.children[1]; // [0] EXPLICIT
    if (ciType === "1.2.840.113549.1.7.1") {
      // Data -> SafeContents
      const bytes = collectOctetBytes(ciWrap.children[0]);
      parseSafeBags(bytes, password, extracted);
    } else if (ciType === "1.2.840.113549.1.7.6") {
      // EncryptedData -> SEQUENCE { version, EncryptedContentInfo }
      const encData = ciWrap.children[0];
      const eci = encData.children[1];
      const algSeq = eci.children[1];
      const encOid = decodeOid(algSeq.children[0].value);
      const encParams = algSeq.children[1];
      const encNode = eci.children[2]; // [0] IMPLICIT OCTET STRING
      const encBytes = collectOctetBytes(encNode);
      const plain = decryptPbe(encOid, encParams, encBytes, password);
      parseSafeBags(plain, password, extracted);
    }
  }

  if (extracted.keys.length === 0 || extracted.certs.length === 0) {
    throw new Error(`PKCS#12 missing key or certs (keys=${extracted.keys.length}, certs=${extracted.certs.length})`);
  }

  const keyPem = toPem("PRIVATE KEY", extracted.keys[0]);

  // Identify leaf certificate (matches DECEIVE_LOCALHOST_DOMAIN / private key) and place it FIRST
  const parsedCerts = extracted.certs.map((der) => {
    const pem = toPem("CERTIFICATE", der);
    const x509 = new crypto.X509Certificate(pem);
    return { pem, x509 };
  });

  const leafIdx = parsedCerts.findIndex(
    (c) => c.x509.subject.includes(DECEIVE_LOCALHOST_DOMAIN) || c.x509.subjectAltName?.includes(DECEIVE_LOCALHOST_DOMAIN),
  );
  const leaf = leafIdx >= 0 ? parsedCerts[leafIdx] : parsedCerts[0];
  const rest = parsedCerts.filter((c) => c !== leaf);

  // Order remaining intermediates so each cert is followed by its issuer
  const ordered = [leaf];
  const pool = [...rest];
  while (pool.length > 0) {
    const last = ordered[ordered.length - 1];
    const nextIdx = pool.findIndex((c) => c.x509.subject === last.x509.issuer);
    if (nextIdx >= 0) {
      ordered.push(pool.splice(nextIdx, 1)[0]);
    } else {
      ordered.push(...pool.splice(0));
    }
  }

  const certChainPem = ordered.map((c) => c.pem).join("\n");
  const expiresAt = Date.parse(leaf.x509.validTo) || Date.now() + 30 * 86400_000;

  return {
    trusted: true,
    domain: DECEIVE_LOCALHOST_DOMAIN,
    subject: leaf.x509.subject,
    issuer: leaf.x509.issuer,
    expiresAt,
    cert: certChainPem,
    key: keyPem,
  };
}

export async function fetchTrustedDeceiveCert(cachePath) {
  // 1. Reuse cached Let's Encrypt cert if still valid for > 3 days
  try {
    if (cachePath && fs.existsSync(cachePath)) {
      const cached = JSON.parse(fs.readFileSync(cachePath, "utf8"));
      if (
        cached?.trusted === true &&
        cached?.domain === DECEIVE_LOCALHOST_DOMAIN &&
        cached?.cert &&
        cached?.key &&
        Number(cached.expiresAt || 0) > Date.now() + 3 * 86400_000
      ) {
        return cached;
      }
    }
  } catch {}

  // 2. Download fresh Let's Encrypt PFX from Deceive's official endpoint
  const res = await fetch(DECEIVE_PFX_URL, {
    headers: { "User-Agent": "LoL-Tracker-Deceive/1.0" },
  });
  if (!res.ok) {
    throw new Error(`Không tải được chứng chỉ TLS Deceive (HTTP ${res.status})`);
  }
  const pfxBuf = Buffer.from(await res.arrayBuffer());
  if (pfxBuf.length < 500) {
    throw new Error("Chứng chỉ TLS Deceive tải về không hợp lệ.");
  }

  const result = extractPemFromPkcs12(pfxBuf, "");

  if (cachePath) {
    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(result, null, 2), "utf8");
    } catch {}
  }

  return result;
}
