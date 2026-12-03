// Pure-Node X.509 v3 self-signed certificate generator (zero external dependencies).
// Generates a valid RSA-2048 SHA-256 certificate with SAN (IP:127.0.0.1, DNS:localhost)
// for the local Deceive XMPP TLS proxy, cached on disk for instant reuse.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function encodeLength(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return Buffer.concat([Buffer.from([tag]), encodeLength(buf.length), buf]);
}

function derSeq(...items) {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items) {
  return derTag(0x31, Buffer.concat(items));
}

function derInt(bufOrNum) {
  let buf;
  if (typeof bufOrNum === "number") {
    if (bufOrNum === 0) buf = Buffer.from([0]);
    else {
      const arr = [];
      let n = bufOrNum;
      while (n > 0) {
        arr.unshift(n & 0xff);
        n = Math.floor(n / 256);
      }
      buf = Buffer.from(arr);
    }
  } else {
    buf = Buffer.from(bufOrNum);
  }
  // Strip leading zero bytes except one if needed
  let start = 0;
  while (start < buf.length - 1 && buf[start] === 0) start++;
  buf = buf.subarray(start);
  // Prepend 0x00 if MSB is set (ASN.1 signed integer)
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0x00]), buf]);
  return derTag(0x02, buf);
}

function derBitString(buf) {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function derOctetString(buf) {
  return derTag(0x04, buf);
}

function derNull() {
  return Buffer.from([0x05, 0x00]);
}

function derOid(oidStr) {
  const parts = oidStr.split(".").map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i];
    if (val === 0) {
      out.push(0);
      continue;
    }
    const enc = [];
    while (val > 0) {
      enc.unshift(val & 0x7f);
      val >>>= 7;
    }
    for (let j = 0; j < enc.length - 1; j++) enc[j] |= 0x80;
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8(str) {
  return derTag(0x0c, Buffer.from(str, "utf8"));
}

function derUtcTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  const yy = pad(date.getUTCFullYear() % 100);
  const mm = pad(date.getUTCMonth() + 1);
  const dd = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mi = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, "ascii"));
}

function derExplicit(tagNum, inner) {
  return derTag(0xa0 | tagNum, inner);
}

function derName(cn) {
  // OID 2.5.4.3 = commonName
  return derSeq(derSet(derSeq(derOid("2.5.4.3"), derUtf8(cn))));
}

function toPem(label, derBuf) {
  const b64 = derBuf.toString("base64");
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

export function generateSelfSignedCert({ commonName = "127.0.0.1", days = 3650 } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  // sha256WithRSAEncryption: 1.2.840.113549.1.1.11
  const sigAlg = derSeq(derOid("1.2.840.113549.1.1.11"), derNull());

  const serialBytes = crypto.randomBytes(16);
  serialBytes[0] &= 0x7f; // ensure positive
  if (serialBytes[0] === 0) serialBytes[0] = 1;

  const now = new Date(Date.now() - 24 * 60 * 60 * 1000); // backdate 1 day for clock skew
  const exp = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  // SubjectAltName extension (OID 2.5.29.17): DNS:localhost, IP:127.0.0.1
  const sanSeq = derSeq(
    derTag(0x82, Buffer.from("localhost", "ascii")),
    derTag(0x87, Buffer.from([127, 0, 0, 1])),
  );
  const sanExt = derSeq(derOid("2.5.29.17"), derOctetString(sanSeq));

  // BasicConstraints (OID 2.5.29.19): CA=FALSE
  const bcExt = derSeq(derOid("2.5.29.19"), derOctetString(derSeq()));

  const extensions = derExplicit(3, derSeq(bcExt, sanExt));

  const tbsCertificate = derSeq(
    derExplicit(0, derInt(2)), // v3
    derInt(serialBytes),
    sigAlg,
    derName(commonName),
    derSeq(derUtcTime(now), derUtcTime(exp)),
    derName(commonName),
    publicKey, // already DER-encoded SubjectPublicKeyInfo
    extensions,
  );

  const signature = crypto.sign("sha256", tbsCertificate, privateKey);
  const certDer = derSeq(tbsCertificate, sigAlg, derBitString(signature));

  return {
    cert: toPem("CERTIFICATE", certDer),
    key: privateKey,
    expiresAt: exp.getTime(),
  };
}

export function loadOrCreateCert(cachePath) {
  try {
    if (cachePath && fs.existsSync(cachePath)) {
      const raw = JSON.parse(fs.readFileSync(cachePath, "utf8"));
      if (raw?.cert && raw?.key && Number(raw.expiresAt || 0) > Date.now() + 7 * 86400_000) {
        return { cert: raw.cert, key: raw.key };
      }
    }
  } catch {}

  const generated = generateSelfSignedCert();
  if (cachePath) {
    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(generated, null, 2), "utf8");
    } catch {}
  }
  return { cert: generated.cert, key: generated.key };
}
