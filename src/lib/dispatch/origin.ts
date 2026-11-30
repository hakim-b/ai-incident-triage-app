export function originFrom(headerList: Headers) {
  const rawHost =
    (headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "")
      .split(",")[0]
      ?.trim() ?? "";
  if (!rawHost || !/^[A-Za-z0-9.\-:[\]]+$/.test(rawHost)) return "";

  const protoHeader = (headerList.get("x-forwarded-proto") ?? "")
    .split(",")[0]
    ?.trim();
  const local =
    rawHost.startsWith("localhost") ||
    rawHost.startsWith("127.0.0.1") ||
    rawHost.startsWith("[::1]");
  const proto =
    protoHeader === "http" || protoHeader === "https"
      ? protoHeader
      : local
        ? "http"
        : "https";
  return `${proto}://${rawHost}`;
}
