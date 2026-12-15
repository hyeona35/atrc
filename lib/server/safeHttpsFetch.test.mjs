import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, it } from "node:test";
import zlib from "node:zlib";
import {
  MAX_BODY_BYTES,
  assertSafePublicHttpsUrl,
  isPrivateOrDisallowedIp,
  isPrivateOrDisallowedIpv4,
  isPrivateOrDisallowedIpv6,
  safeFetchText,
} from "./safeHttpsFetch.ts";

class MockClientRequest extends EventEmitter {
  constructor() {
    super();
    this.destroyed = false;
  }

  end() {
    return this;
  }

  destroy(err) {
    this.destroyed = true;
    if (err) {
      this.emit("error", err);
    }
    return this;
  }
}

function createMockResponse(statusCode, headers = {}) {
  const stream = new PassThrough();
  stream.statusCode = statusCode;
  stream.headers = headers;
  return stream;
}

describe("isPrivateOrDisallowedIpv4", () => {
  it("blocks private, loopback, link-local, CGNAT, documentation, multicast, and reserved IPv4 ranges", () => {
    const blocked = [
      "0.0.0.0",
      "0.255.255.255",
      "10.0.0.1",
      "10.255.255.255",
      "100.64.0.1",
      "100.127.255.254",
      "127.0.0.1",
      "127.255.255.254",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.0.0.1",
      "192.0.2.1",
      "192.88.99.1",
      "192.168.0.1",
      "192.168.255.255",
      "198.18.0.1",
      "198.19.255.255",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
      "239.255.255.255",
      "240.0.0.1",
      "255.255.255.255",
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateOrDisallowedIpv4(ip), true, `Expected ${ip} to be blocked`);
      assert.equal(isPrivateOrDisallowedIp(ip), true, `Expected ${ip} to be blocked`);
    }
  });

  it("allows global unicast IPv4 addresses", () => {
    const allowed = [
      "1.1.1.1",
      "8.8.8.8",
      "93.184.216.34",
      "100.63.255.255",
      "100.128.0.1",
      "172.15.255.255",
      "172.32.0.1",
      "198.17.255.255",
      "198.20.0.1",
    ];
    for (const ip of allowed) {
      assert.equal(isPrivateOrDisallowedIpv4(ip), false, `Expected ${ip} to be allowed`);
      assert.equal(isPrivateOrDisallowedIp(ip), false, `Expected ${ip} to be allowed`);
    }
  });
});

describe("isPrivateOrDisallowedIpv6", () => {
  it("blocks reserved, transition, and non-canonical IPv6 addresses", () => {
    const blocked = [
      // Unspecified & loopback (canonical + expanded)
      "::",
      "0:0:0:0:0:0:0:0",
      "0000:0000:0000:0000:0000:0000:0000:0000",
      "::1",
      "0:0:0:0:0:0:0:1",
      "0000:0000:0000:0000:0000:0000:0000:0001",
      // IPv4-compatible (::/96)
      "::127.0.0.1",
      "::7f00:1",
      // IPv4-mapped (::ffff:0:0/96) - canonical, hex, expanded, and mapped public
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:7f00:1",
      "0:0:0:0:0:ffff:127.0.0.1",
      "0000:0000:0000:0000:0000:FFFF:7F00:0001",
      "::ffff:8.8.8.8",
      // IPv4-translated (::ffff:0:0:0/96)
      "::ffff:0:127.0.0.1",
      "0:0:0:0:ffff:0:7f00:1",
      "0000:0000:0000:0000:ffff:0000:a9fe:a9fe",
      // NAT64 (64:ff9b::/96 and 64:ff9b:1::/48)
      "64:ff9b::127.0.0.1",
      "0064:ff9b::7f00:0001",
      "64:ff9b:1::1",
      "64:ff9b:1:abcd::1",
      // Discard-only
      "100::1",
      // Teredo (2001::/32)
      "2001::1",
      "2001:0000:4136:e378:8000:63bf:3fff:fdd2",
      // Benchmarking & Documentation
      "2001:2::1",
      "2001:db8::1",
      // 6to4 (2002::/16)
      "2002:7f00:0001::1",
      "2002:c0a8:0101::1",
      "2002:a9fe:a9fe::1",
      // ULA (fc00::/7)
      "fc00::1",
      "fd12:3456:789a::1",
      "FDFF:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      // Link-local (fe80::/10)
      "fe80::1",
      "febf::1",
      "FE80:0000:0000:0000:0000:0000:0000:0001",
      "fe80::1%eth0",
      // Site-local (fec0::/10)
      "fec0::1",
      "feff::1",
      // Multicast (ff00::/8)
      "ff00::1",
      "ff02::1",
      "ffff::1",
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateOrDisallowedIpv6(ip), true, `Expected ${ip} to be blocked`);
      assert.equal(isPrivateOrDisallowedIp(ip), true, `Expected ${ip} to be blocked`);
    }
  });

  it("allows global unicast IPv6 addresses", () => {
    const allowed = [
      "2001:4860:4860::8888",
      "2606:4700:4700::1111",
      "2a00:1450:4001:808::200e",
      "2003:db8::1",
      "3fff:ffff:ffff:ffff:ffff:ffff:ffff:fffe",
    ];
    for (const ip of allowed) {
      assert.equal(isPrivateOrDisallowedIpv6(ip), false, `Expected ${ip} to be allowed`);
      assert.equal(isPrivateOrDisallowedIp(ip), false, `Expected ${ip} to be allowed`);
    }
  });
});

describe("assertSafePublicHttpsUrl", () => {
  const publicLookup = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
  ];

  it("returns parsed URL and validated IP list for a public multi-homed domain", async () => {
    const result = await assertSafePublicHttpsUrl(
      "https://example.com/feed.xml",
      publicLookup
    );
    assert.equal(result.url.hostname, "example.com");
    assert.equal(result.addresses.length, 2);
    assert.deepEqual(result.addresses[0], { address: "93.184.216.34", family: 4 });
    assert.deepEqual(result.addresses[1], {
      address: "2606:2800:220:1:248:1893:25c8:1946",
      family: 6,
    });
  });

  it("rejects non-HTTPS, credentials, non-443 ports, local domains, and literal IPs", async () => {
    const badUrls = [
      "http://example.com/feed.xml",
      "https://user:pass@example.com/feed.xml",
      "https://example.com:8443/feed.xml",
      "https://localhost/feed.xml",
      "https://localhost./feed.xml",
      "https://sub.localhost/feed.xml",
      "https://printer.local/feed.xml",
      "https://metadata.google.internal/feed.xml",
      "https://93.184.216.34/feed.xml",
      "https://[::1]/feed.xml",
      "https://[2606:4700:4700::1111]/feed.xml",
    ];
    for (const url of badUrls) {
      await assert.rejects(
        () => assertSafePublicHttpsUrl(url, publicLookup),
        `Expected ${url} to be rejected`
      );
    }
  });

  it("rejects multi-homed domain if any resolved IP is private or reserved", async () => {
    const mixedLookup = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "64:ff9b::127.0.0.1", family: 6 },
    ];
    await assert.rejects(
      () => assertSafePublicHttpsUrl("https://dual.example.com/rss", mixedLookup),
      /차단됩니다/
    );
  });
});

describe("safeFetchText", () => {
  it("pins validated DNS IPs and prevents DNS rebinding while preserving SNI and Host", async () => {
    let dnsCalls = 0;
    const rebindingLookup = async () => {
      dnsCalls += 1;
      // First lookup returns public IP; a second unpinned lookup would return loopback
      if (dnsCalls === 1) {
        return [
          { address: "93.184.216.34", family: 4 },
          { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
        ];
      }
      return [{ address: "127.0.0.1", family: 4 }];
    };

    const requests = [];
    const mockRequest = (options, cb) => {
      const req = new MockClientRequest();
      requests.push(options);

      // Invoke pinned lookup callback in both single and all modes
      assert.equal(typeof options.lookup, "function");
      const lookup = options.lookup;

      lookup("rebind.example.com", {}, (err, addr, family) => {
        assert.equal(err, null);
        assert.equal(addr, "93.184.216.34");
        assert.equal(family, 4);
      });

      lookup("rebind.example.com", { all: true }, (err, addrs) => {
        assert.equal(err, null);
        assert.deepEqual(addrs, [
          { address: "93.184.216.34", family: 4 },
          { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
        ]);
      });

      // Mismatched hostname must fail closed
      lookup("evil.example.com", {}, (err) => {
        assert.ok(err instanceof Error);
      });

      assert.equal(options.servername, "rebind.example.com");
      assert.equal(options.headers.Host, "rebind.example.com");

      queueMicrotask(() => {
        const res = createMockResponse(200, { "content-type": "application/xml" });
        cb?.(res);
        res.end("<rss><item><title>Hello</title></item></rss>");
      });

      return req;
    };

    const body = await safeFetchText(
      "https://rebind.example.com/feed.xml",
      "application/rss+xml",
      { lookupFn: rebindingLookup, requestFn: mockRequest }
    );

    assert.equal(dnsCalls, 1);
    assert.equal(requests.length, 1);
    assert.equal(body, "<rss><item><title>Hello</title></item></rss>");
  });

  it("re-validates and re-pins DNS on every redirect hop and blocks redirects to private hosts", async () => {
    const dnsMap = {
      "a.example.com": [{ address: "93.184.216.34", family: 4 }],
      "b.example.com": [{ address: "1.1.1.1", family: 4 }],
      "internal.example.com": [{ address: "169.254.169.254", family: 4 }],
    };
    const lookupFn = async (host) => dnsMap[host] ?? [];

    const seenPinned = [];
    const mockRequest = (options, cb) => {
      const req = new MockClientRequest();
      const host = String(options.hostname);
      options.lookup(host, {}, (err, addr) => {
        assert.equal(err, null);
        seenPinned.push({ host, ip: String(addr) });
      });

      queueMicrotask(() => {
        if (host === "a.example.com") {
          const res = createMockResponse(302, {
            location: "https://b.example.com/final.xml",
          });
          cb?.(res);
          res.end();
        } else {
          const res = createMockResponse(200);
          cb?.(res);
          res.end("<feed>ok</feed>");
        }
      });

      return req;
    };

    const okText = await safeFetchText(
      "https://a.example.com/start.xml",
      "application/xml",
      { lookupFn, requestFn: mockRequest }
    );
    assert.equal(okText, "<feed>ok</feed>");
    assert.deepEqual(seenPinned, [
      { host: "a.example.com", ip: "93.184.216.34" },
      { host: "b.example.com", ip: "1.1.1.1" },
    ]);

    // Redirect to private IP is blocked before second request is made
    let requestCount = 0;
    const redirectToPrivateRequest = (_options, cb) => {
      requestCount += 1;
      const req = new MockClientRequest();
      queueMicrotask(() => {
        const res = createMockResponse(302, {
          location: "https://internal.example.com/latest/meta-data/",
        });
        cb?.(res);
        res.end();
      });
      return req;
    };

    await assert.rejects(
      () =>
        safeFetchText("https://a.example.com/start.xml", "application/xml", {
          lookupFn,
          requestFn: redirectToPrivateRequest,
        }),
      /차단됩니다/
    );
    assert.equal(requestCount, 1);
  });

  it("rejects early when Content-Length exceeds MAX_BODY_BYTES", async () => {
    const lookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
    let reqDestroyed = false;
    let resDestroyed = false;

    const mockRequest = (_options, cb) => {
      const req = new MockClientRequest();
      const origDestroy = req.destroy.bind(req);
      req.destroy = (err) => {
        reqDestroyed = true;
        return origDestroy(err);
      };

      queueMicrotask(() => {
        const res = createMockResponse(200, {
          "content-length": String(MAX_BODY_BYTES + 1),
        });
        const origResDestroy = res.destroy.bind(res);
        res.destroy = (err) => {
          resDestroyed = true;
          return origResDestroy(err);
        };
        cb?.(res);
      });

      return req;
    };

    await assert.rejects(
      () =>
        safeFetchText("https://example.com/huge.xml", "application/xml", {
          lookupFn,
          requestFn: mockRequest,
        }),
      /허용 한도를 초과/
    );
    assert.equal(reqDestroyed, true);
    assert.equal(resDestroyed, true);
  });

  it("aborts streaming read and destroys socket once cumulative bytes exceed limit", async () => {
    const lookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
    let reqDestroyed = false;
    let resDestroyed = false;

    const mockRequest = (_options, cb) => {
      const req = new MockClientRequest();
      const origDestroy = req.destroy.bind(req);
      req.destroy = (err) => {
        reqDestroyed = true;
        return origDestroy(err);
      };

      queueMicrotask(() => {
        const res = createMockResponse(200, {}); // No Content-Length (chunked)
        const origResDestroy = res.destroy.bind(res);
        res.destroy = (err) => {
          resDestroyed = true;
          return origResDestroy(err);
        };
        cb?.(res);
        res.write(Buffer.alloc(600, "a"));
        res.write(Buffer.alloc(600, "b")); // Exceeds 1024-byte cap
      });

      return req;
    };

    await assert.rejects(
      () =>
        safeFetchText("https://example.com/stream.xml", "application/xml", {
          maxBodyBytes: 1024,
          lookupFn,
          requestFn: mockRequest,
        }),
      /허용 한도를 초과/
    );
    assert.equal(reqDestroyed, true);
    assert.equal(resDestroyed, true);
  });

  it("enforces decompressed size cap on gzip responses", async () => {
    const lookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
    const gzipBomb = zlib.gzipSync(Buffer.alloc(10_000, "A"));
    assert.ok(gzipBomb.byteLength < 1024);

    const mockRequest = (_options, cb) => {
      const req = new MockClientRequest();
      queueMicrotask(() => {
        const res = createMockResponse(200, {
          "content-encoding": "gzip",
          "content-length": String(gzipBomb.byteLength),
        });
        cb?.(res);
        res.end(gzipBomb);
      });
      return req;
    };

    await assert.rejects(
      () =>
        safeFetchText("https://example.com/bomb.xml", "application/xml", {
          maxBodyBytes: 1024,
          lookupFn,
          requestFn: mockRequest,
        }),
      /허용 한도를 초과/
    );
  });

  it("cleans up and destroys request on timeout", async () => {
    const lookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
    let reqDestroyed = false;

    const mockRequest = () => {
      const req = new MockClientRequest();
      const origDestroy = req.destroy.bind(req);
      req.destroy = (err) => {
        reqDestroyed = true;
        return origDestroy(err);
      };
      return req;
    };

    await assert.rejects(
      () =>
        safeFetchText("https://example.com/slow.xml", "application/xml", {
          timeoutMs: 30,
          lookupFn,
          requestFn: mockRequest,
        }),
      /시간이 초과/
    );
    assert.equal(reqDestroyed, true);
  });
});
