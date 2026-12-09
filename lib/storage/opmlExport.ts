import { INFLUENCER_ACCOUNTS } from "@/lib/data/eventHorizonData";
import type { CustomFeedSource } from "@/lib/storage/atrcStore";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface OpmlExportResult {
  xml: string;
  feedCount: number;
  curatedCount: number;
  customCount: number;
}

export function buildAtrcOpmlXml(
  customFeeds: CustomFeedSource[] = []
): OpmlExportResult {
  const seenUrls = new Set<string>();

  const curatedOutlines: string[] = [];
  for (const acc of INFLUENCER_ACCOUNTS) {
    if (!acc.rssFeedUrl) continue;
    const url = acc.rssFeedUrl.trim();
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);

    const title = `${acc.displayName} (${acc.affiliation} · Tier ${acc.tier})`;
    const htmlUrl = `https://x.com/${acc.handle.replace(/^@/, "")}`;
    curatedOutlines.push(
      `      <outline type="rss" text="${escapeXml(title)}" title="${escapeXml(
        title
      )}" xmlUrl="${escapeXml(url)}" htmlUrl="${escapeXml(htmlUrl)}" />`
    );
  }

  const customOutlines: string[] = [];
  for (const src of customFeeds) {
    if (src.kind !== "rss") continue;
    const url = src.value.trim();
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);

    const title = src.label?.trim() || url;
    customOutlines.push(
      `      <outline type="rss" text="${escapeXml(title)}" title="${escapeXml(
        title
      )}" xmlUrl="${escapeXml(url)}" />`
    );
  }

  const createdDate = new Date().toUTCString();
  const bodySections: string[] = [
    `    <outline text="ATRC Curated AI Researchers &amp; Labs" title="ATRC Curated AI Researchers &amp; Labs">\n${curatedOutlines.join(
      "\n"
    )}\n    </outline>`,
  ];

  if (customOutlines.length > 0) {
    bodySections.push(
      `    <outline text="My Custom RSS Feeds" title="My Custom RSS Feeds">\n${customOutlines.join(
        "\n"
      )}\n    </outline>`
    );
  }

  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<opml version="2.0">`,
    `  <head>`,
    `    <title>ATRC — AI Researchers &amp; Frontier Labs RSS Subscriptions</title>`,
    `    <dateCreated>${escapeXml(createdDate)}</dateCreated>`,
    `  </head>`,
    `  <body>`,
    ...bodySections,
    `  </body>`,
    `</opml>`,
    "",
  ].join("\n");

  return {
    xml,
    feedCount: curatedOutlines.length + customOutlines.length,
    curatedCount: curatedOutlines.length,
    customCount: customOutlines.length,
  };
}
