import dns from "node:dns/promises";
import type { LookupAddress, LookupOptions } from "node:dns";
import type { IncomingMessage } from "node:http";
import https from "node:https";
import net from "node:net";
import type { Readable } from "node:stream";
import zlib from "node:zlib";

export const MAX_BODY_BYTES = 250_000;
const DEFAULT_TIMEOUT_MS = 4500;
const MAX_REDIRECT_HOPS = 2;

export interface SafeLookupResult {
  url: URL;
  addresses: LookupAddress[];
}

export type DnsLookupAllFn = (
  hostname: string,
  options: { all: true }
) => Promise<LookupAddress[]>;

export type HttpsRequestFn = typeof https.request;

export interface SafeFetchOptions {
  maxBodyBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  lookupFn?: DnsLookupAllFn;
  requestFn?: HttpsRequestFn;
}

interface CidrRule {
  prefix: Uint8Array;
  bits: number;
}

function parseIpv4Bytes(ip: string): Uint8Array | null {
  if (net.isIP(ip) !== 4) return null;
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const bytes = new Uint8Array(4);
  for (let i = 0; i < 4; i += 1) {
    const part = parts[i];
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number.parseInt(part, 10);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    bytes[i] = n;
  }
  return bytes;
}

export function parseIpv6Bytes(address: string): Uint8Array | null {
  if (!address || address.includes("%")) return null;
  if (net.isIP(address) !== 6) return null;

  const lower = address.toLowerCase();
  const doubleColonParts = lower.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSegmentList = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(":");
    const hextets: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.includes(".")) {
        // Embedded IPv4 must only appear as the final token
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4Bytes(token);
        if (!v4) return null;
        hextets.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        hextets.push(Number.parseInt(token, 16));
      }
    }
    return hextets;
  };

  let hextets: number[];
  if (doubleColonParts.length === 2) {
    const left = parseSegmentList(doubleColonParts[0]);
    const right = parseSegmentList(doubleColonParts[1]);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    hextets = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const full = parseSegmentList(doubleColonParts[0]);
    if (!full || full.length !== 8) return null;
    hextets = full;
  }

  if (hextets.length !== 8) return null;
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i += 1) {
    bytes[i * 2] = (hextets[i] >> 8) & 0xff;
    bytes[i * 2 + 1] = hextets[i] & 0xff;
  }
  return bytes;
}

function matchesCidr(bytes: Uint8Array, rule: CidrRule): boolean {
  const fullBytes = Math.floor(rule.bits / 8);
  const remBits = rule.bits % 8;
  for (let i = 0; i < fullBytes; i += 1) {
    if (bytes[i] !== rule.prefix[i]) return false;
  }
  if (remBits > 0) {
    const mask = (0xff << (8 - remBits)) & 0xff;
    if ((bytes[fullBytes] & mask) !== (rule.prefix[fullBytes] & mask)) {
      return false;
    }
  }
  return true;
}

function v4Cidr(ip: string, bits: number): CidrRule {
  const prefix = parseIpv4Bytes(ip);
  if (!prefix) throw new Error(`Invalid IPv4 CIDR prefix: ${ip}`);
  return { prefix, bits };
}

function v6Cidr(ip: string, bits: number): CidrRule {
  const prefix = parseIpv6Bytes(ip);
  if (!prefix) throw new Error(`Invalid IPv6 CIDR prefix: ${ip}`);
  return { prefix, bits };
}

const DISALLOWED_IPV4_CIDRS: readonly CidrRule[] = [
  v4Cidr("0.0.0.0", 8), // "This network" / unspecified
  v4Cidr("10.0.0.0", 8), // RFC 1918 private
  v4Cidr("100.64.0.0", 10), // RFC 6598 CGNAT / shared address space
  v4Cidr("127.0.0.0", 8), // Loopback
  v4Cidr("169.254.0.0", 16), // RFC 3927 link-local / cloud metadata
  v4Cidr("172.16.0.0", 12), // RFC 1918 private
  v4Cidr("192.0.0.0", 24), // IETF protocol assignments
  v4Cidr("192.0.2.0", 24), // TEST-NET-1 documentation
  v4Cidr("192.88.99.0", 24), // Deprecated 6to4 relay anycast
  v4Cidr("192.168.0.0", 16), // RFC 1918 private
  v4Cidr("198.18.0.0", 15), // Benchmarking
  v4Cidr("198.51.100.0", 24), // TEST-NET-2 documentation
  v4Cidr("203.0.113.0", 24), // TEST-NET-3 documentation
  v4Cidr("224.0.0.0", 4), // Multicast
  v4Cidr("240.0.0.0", 4), // Reserved / broadcast
];

const IPV6_GLOBAL_UNICAST_CIDR: CidrRule = v6Cidr("2000::", 3);

const DISALLOWED_IPV6_CIDRS: readonly CidrRule[] = [
  v6Cidr("::", 128), // Unspecified
  v6Cidr("::1", 128), // Loopback
  v6Cidr("::", 96), // Deprecated IPv4-compatible
  v6Cidr("::ffff:0:0", 96), // IPv4-mapped
  v6Cidr("::ffff:0:0:0", 96), // IPv4-translated (RFC 2765)
  v6Cidr("64:ff9b::", 96), // NAT64 well-known prefix (RFC 6052)
  v6Cidr("64:ff9b:1::", 48), // NAT64 local-use prefix (RFC 8215)
  v6Cidr("100::", 64), // Discard-only (RFC 6666)
  v6Cidr("2001::", 32), // Teredo (RFC 4380)
  v6Cidr("2001:2::", 48), // Benchmarking (RFC 5180)
  v6Cidr("2001:10::", 28), // Deprecated ORCHID
  v6Cidr("2001:20::", 28), // ORCHIDv2
  v6Cidr("2001:db8::", 32), // Documentation (RFC 3849)
  v6Cidr("2002::", 16), // 6to4 (RFC 3056)
  v6Cidr("fc00::", 7), // Unique local address (ULA)
  v6Cidr("fe80::", 10), // Link-local
  v6Cidr("fec0::", 10), // Deprecated site-local
  v6Cidr("ff00::", 8), // Multicast
];

export function isPrivateOrDisallowedIpv4(ip: string): boolean {
  const bytes = parseIpv4Bytes(ip);
  if (!bytes) return true;
  return DISALLOWED_IPV4_CIDRS.some((rule) => matchesCidr(bytes, rule));
}

export function isPrivateOrDisallowedIpv6(address: string): boolean {
  const bytes = parseIpv6Bytes(address);
  if (!bytes) return true;
  if (DISALLOWED_IPV6_CIDRS.some((rule) => matchesCidr(bytes, rule))) {
    return true;
  }
  // Defense-in-depth: only allow IANA global unicast (2000::/3)
  if (!matchesCidr(bytes, IPV6_GLOBAL_UNICAST_CIDR)) {
    return true;
  }
  return false;
}

export function isPrivateOrDisallowedIp(address: string): boolean {
  const trimmed = address.trim();
  const ipVersion = net.isIP(trimmed);
  if (ipVersion === 4) {
    return isPrivateOrDisallowedIpv4(trimmed);
  }
  if (ipVersion === 6) {
    return isPrivateOrDisallowedIpv6(trimmed);
  }
  return true;
}

function normalizeHostname(rawHostname: string): string {
  return rawHostname.toLowerCase().replace(/\.+$/, "");
}

export async function assertSafePublicHttpsUrl(
  rawUrl: string,
  lookupFn: DnsLookupAllFn = dns.lookup
): Promise<SafeLookupResult> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("유효하지 않은 URL입니다.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("보안을 위해 HTTPS URL만 허용됩니다.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("인증 정보가 포함된 URL은 허용되지 않습니다.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new Error("표준 HTTPS(443) 포트만 허용됩니다.");
  }

  const host = normalizeHostname(parsed.hostname);
  const unbracketed = host.replace(/^\[|\]$/g, "");
  if (
    !host ||
    host !== unbracketed ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    net.isIP(unbracketed) !== 0
  ) {
    throw new Error("공인 도메인 주소만 허용됩니다.");
  }

  const resolved = await lookupFn(host, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error("도메인 DNS 조회에 실패했습니다.");
  }

  const validated: LookupAddress[] = [];
  for (const rec of resolved) {
    if (isPrivateOrDisallowedIp(rec.address)) {
      throw new Error("내부 네트워크 또는 비공개 IP 주소는 차단됩니다.");
    }
    const family = net.isIP(rec.address);
    if (family !== 4 && family !== 6) {
      throw new Error("내부 네트워크 또는 비공개 IP 주소는 차단됩니다.");
    }
    validated.push({ address: rec.address, family });
  }

  return { url: parsed, addresses: validated };
}

function createPinnedLookup(expectedHost: string, addresses: LookupAddress[]) {
  const normalizedExpected = normalizeHostname(expectedHost);
  return (
    hostname: string,
    options: LookupOptions,
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number
    ) => void
  ): void => {
    if (normalizeHostname(hostname) !== normalizedExpected) {
      const err = new Error(
        "DNS pinning hostname mismatch"
      ) as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      callback(err, "", 4);
      return;
    }

    if (options && options.all) {
      callback(
        null,
        addresses.map((a) => ({ address: a.address, family: a.family }))
      );
      return;
    }

    const requestedFamily =
      options && typeof options.family === "number" ? options.family : 0;
    const match =
      requestedFamily === 4 || requestedFamily === 6
        ? addresses.find((a) => a.family === requestedFamily)
        : addresses[0];

    if (!match) {
      const err = new Error(
        `No pinned address for family ${requestedFamily}`
      ) as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      callback(err, "", 4);
      return;
    }

    callback(null, match.address, match.family);
  };
}

interface HopResponse {
  statusCode: number;
  location?: string;
  body?: string;
}

function performPinnedHttpsRequest(
  target: SafeLookupResult,
  accept: string,
  maxBodyBytes: number,
  timeoutMs: number,
  requestFn: HttpsRequestFn
): Promise<HopResponse> {
  return new Promise<HopResponse>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let activeStream: Readable | null = null;
    let rawResponse: IncomingMessage | null = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const fail = (err: Error, reqToDestroy?: ReturnType<HttpsRequestFn>) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (activeStream && activeStream !== rawResponse) {
        activeStream.destroy();
      }
      if (rawResponse) {
        rawResponse.destroy();
      }
      if (reqToDestroy) {
        reqToDestroy.destroy();
      }
      reject(err);
    };

    const succeed = (result: HopResponse) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const req = requestFn(
      {
        protocol: "https:",
        hostname: target.url.hostname,
        port: 443,
        path: `${target.url.pathname}${target.url.search}`,
        method: "GET",
        agent: false,
        servername: target.url.hostname,
        lookup: createPinnedLookup(target.url.hostname, target.addresses),
        headers: {
          Host: target.url.host,
          Accept: accept,
          "Accept-Encoding": "identity",
          "User-Agent": "ATRCObservatory/1.0 (+https://atrc.vercel.app)",
        },
      },
      (res) => {
        rawResponse = res;
        const statusCode = res.statusCode ?? 0;

        if (statusCode >= 300 && statusCode < 400) {
          const locHeader = res.headers.location;
          const location = Array.isArray(locHeader) ? locHeader[0] : locHeader;
          res.destroy();
          succeed({ statusCode, location });
          return;
        }

        if (statusCode < 200 || statusCode >= 300) {
          res.destroy();
          fail(new Error(`HTTP ${statusCode}`), req);
          return;
        }

        const contentLengthRaw = res.headers["content-length"];
        const contentLengthStr = Array.isArray(contentLengthRaw)
          ? contentLengthRaw[0]
          : contentLengthRaw;
        if (contentLengthStr && /^\d+$/.test(contentLengthStr.trim())) {
          const declaredBytes = Number.parseInt(contentLengthStr.trim(), 10);
          if (declaredBytes > maxBodyBytes) {
            fail(new Error("응답 크기가 허용 한도를 초과했습니다."), req);
            return;
          }
        }

        const encodingRaw = res.headers["content-encoding"];
        const encoding = (
          Array.isArray(encodingRaw) ? encodingRaw[0] : encodingRaw ?? ""
        )
          .trim()
          .toLowerCase();

        let stream: Readable = res;
        if (encoding === "gzip" || encoding === "x-gzip") {
          const gunzip = zlib.createGunzip();
          res.pipe(gunzip);
          stream = gunzip;
        } else if (encoding === "deflate") {
          const inflate = zlib.createInflate();
          res.pipe(inflate);
          stream = inflate;
        } else if (encoding === "br") {
          const brotli = zlib.createBrotliDecompress();
          res.pipe(brotli);
          stream = brotli;
        }
        activeStream = stream;

        let rawBytes = 0;
        if (stream !== res) {
          res.on("data", (chunk: Buffer | string) => {
            if (settled) return;
            rawBytes += Buffer.isBuffer(chunk)
              ? chunk.byteLength
              : Buffer.byteLength(chunk);
            if (rawBytes > maxBodyBytes) {
              fail(new Error("응답 크기가 허용 한도를 초과했습니다."), req);
            }
          });
          res.on("error", (err) => {
            fail(err instanceof Error ? err : new Error(String(err)), req);
          });
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        stream.on("data", (chunk: Buffer | string) => {
          if (settled) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.byteLength;
          if (totalBytes > maxBodyBytes) {
            fail(new Error("응답 크기가 허용 한도를 초과했습니다."), req);
            return;
          }
          chunks.push(buf);
        });

        stream.on("end", () => {
          if (settled) return;
          const body = Buffer.concat(chunks, totalBytes).toString("utf8");
          succeed({ statusCode, body });
        });

        stream.on("error", (err) => {
          fail(err instanceof Error ? err : new Error(String(err)), req);
        });
      }
    );

    timer = setTimeout(() => {
      fail(new Error("요청 시간이 초과되었습니다."), req);
    }, timeoutMs);

    req.on("error", (err) => {
      fail(err instanceof Error ? err : new Error(String(err)), req);
    });

    req.end();
  });
}

export async function safeFetchText(
  rawUrl: string,
  accept: string,
  options: SafeFetchOptions = {}
): Promise<string> {
  const maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECT_HOPS;
  const lookupFn = options.lookupFn ?? dns.lookup;
  const requestFn = options.requestFn ?? https.request;

  let current = await assertSafePublicHttpsUrl(rawUrl, lookupFn);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const res = await performPinnedHttpsRequest(
      current,
      accept,
      maxBodyBytes,
      timeoutMs,
      requestFn
    );

    if (res.statusCode >= 300 && res.statusCode < 400) {
      if (!res.location || hop === maxRedirects) {
        throw new Error("리다이렉트 한도를 초과했습니다.");
      }
      const nextUrl = new URL(res.location, current.url.toString()).toString();
      current = await assertSafePublicHttpsUrl(nextUrl, lookupFn);
      continue;
    }

    return res.body ?? "";
  }

  throw new Error("응답을 가져오지 못했습니다.");
}
