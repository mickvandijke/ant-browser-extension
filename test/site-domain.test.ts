import { describe, expect, it } from "vitest";
import {
  decodeSiteLabel,
  encodeSiteLabel,
  formatSiteDomain,
  parseSiteDomain,
  siteAddressOf,
  siteOrigin,
  siteUrl,
  SITE_LABEL_LENGTH,
} from "../src/shared/site-domain.js";
import { activeSiteDomain, normalizeSettings, siteDomainOf } from "../src/shared/settings.js";

const ADDRESS = "d5bcbd7367de705a5b42cdd88b6365dc0bcd75ae6fb90ce3a1f39b6565178c12";
const DNS_LABEL_LIMIT = 63;

describe("parseSiteDomain", () => {
  it("defaults to https, and to http for localhost", () => {
    expect(parseSiteDomain("sites.example.org")).toEqual({ scheme: "https", host: "sites.example.org" });
    expect(parseSiteDomain("localhost:8791")).toEqual({ scheme: "http", host: "localhost:8791" });
    expect(parseSiteDomain("ant.localhost")).toEqual({ scheme: "http", host: "ant.localhost" });
  });

  it("accepts a scheme, a trailing slash, capitals and spaces", () => {
    expect(parseSiteDomain(" HTTPS://Sites.Example.org/ ")).toEqual({ scheme: "https", host: "sites.example.org" });
    expect(parseSiteDomain("http://localhost:8791/")).toEqual({ scheme: "http", host: "localhost:8791" });
    expect(parseSiteDomain("https://localhost:8443")).toEqual({ scheme: "https", host: "localhost:8443" });
  });

  it("refuses http anywhere but localhost, and what is not a host", () => {
    expect(parseSiteDomain("http://sites.example.org")).toBeUndefined();
    expect(parseSiteDomain("")).toBeUndefined();
    expect(parseSiteDomain("sites.example.org/path")).toBeUndefined();
    expect(parseSiteDomain("*.example.org")).toBeUndefined();
    expect(parseSiteDomain("ftp://example.org")).toBeUndefined();
    expect(parseSiteDomain("exa mple.org")).toBeUndefined();
  });

  it("formats back to what parses the same", () => {
    for (const text of ["sites.example.org", "localhost:8791", "https://localhost:8443"]) {
      const domain = parseSiteDomain(text)!;
      expect(formatSiteDomain(domain)).toBe(text);
      expect(parseSiteDomain(formatSiteDomain(domain))).toEqual(domain);
    }
  });
});

describe("site labels", () => {
  it("fit in a DNS label and round-trip", () => {
    const label = encodeSiteLabel(ADDRESS);
    expect(label).toHaveLength(SITE_LABEL_LENGTH);
    expect(SITE_LABEL_LENGTH).toBeLessThanOrEqual(DNS_LABEL_LIMIT);
    expect(label).toMatch(/^[a-z2-7]+$/u);
    expect(decodeSiteLabel(label)).toBe(ADDRESS);
    expect(decodeSiteLabel(encodeSiteLabel("0".repeat(64)))).toBe("0".repeat(64));
    expect(decodeSiteLabel(encodeSiteLabel("f".repeat(64)))).toBe("f".repeat(64));
  });

  it("encode an address written in capitals to the same label", () => {
    expect(encodeSiteLabel(ADDRESS.toUpperCase())).toBe(encodeSiteLabel(ADDRESS));
  });

  it("reject what is not the label of an address", () => {
    const label = encodeSiteLabel(ADDRESS);
    expect(decodeSiteLabel(label.slice(1))).toBeUndefined();
    expect(decodeSiteLabel(label.toUpperCase())).toBeUndefined();
    expect(decodeSiteLabel(`${label.slice(0, -1)}1`)).toBeUndefined();
    // The last character carries one bit of the address; its other bits are zero.
    expect(decodeSiteLabel(`${"a".repeat(SITE_LABEL_LENGTH - 1)}b`)).toBeUndefined();
    expect(() => encodeSiteLabel("abc")).toThrow();
  });
});

describe("site origins", () => {
  const local = parseSiteDomain("localhost:8791")!;
  const origin = siteOrigin(local, ADDRESS);

  it("put the address in a subdomain", () => {
    expect(origin).toBe(`http://${encodeSiteLabel(ADDRESS)}.localhost:8791`);
    expect(siteUrl(local, ADDRESS, "")).toBe(`${origin}/`);
    expect(siteUrl(local, ADDRESS, "guide/my page.html")).toBe(`${origin}/guide/my%20page.html`);
  });

  it("name their site only on their own domain", () => {
    expect(siteAddressOf(local, origin)).toBe(ADDRESS);
    expect(siteAddressOf(local, origin.replace("http:", "https:"))).toBeUndefined();
    expect(siteAddressOf(local, origin.replace(":8791", ":8792"))).toBeUndefined();
    expect(siteAddressOf(local, `http://localhost:8791`)).toBeUndefined();
    expect(siteAddressOf(local, `http://evil.${encodeSiteLabel(ADDRESS)}.localhost:8791`)).toBeUndefined();
    expect(siteAddressOf(parseSiteDomain("sites.example.org")!, origin)).toBeUndefined();
  });
});

describe("site settings", () => {
  it("use the built-in site domain until another is set, and do not open it by themselves", () => {
    const settings = normalizeSettings(undefined);
    expect(settings.siteScripts).toBe(true);
    expect(settings.siteAutoOpen).toBe(false);
    expect(settings.siteDomain).toBe("");
    expect(siteDomainOf(settings)).toEqual({ scheme: "https", host: "autonomi-sandbox.com" });
    expect(activeSiteDomain(settings)).toEqual({ scheme: "https", host: "autonomi-sandbox.com" });
    expect(siteDomainOf(normalizeSettings({ siteDomain: "localhost:8791" }))).toEqual({ scheme: "http", host: "localhost:8791" });
  });

  it("keep a valid domain and drop anything else", () => {
    expect(normalizeSettings({ siteDomain: " LocalHost:8791/ " }).siteDomain).toBe("localhost:8791");
    expect(normalizeSettings({ siteDomain: "http://example.org" }).siteDomain).toBe("");
  });

  it("use the domain only while scripts are on", () => {
    expect(activeSiteDomain(normalizeSettings({ siteDomain: "localhost:8791" }))).toEqual({ scheme: "http", host: "localhost:8791" });
    expect(activeSiteDomain(normalizeSettings({ siteDomain: "localhost:8791", siteScripts: false }))).toBeUndefined();
    expect(activeSiteDomain(normalizeSettings({ siteScripts: false }))).toBeUndefined();
  });
});
