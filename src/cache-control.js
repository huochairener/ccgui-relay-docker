/**
 * 中继响应的边缘缓存策略。
 *
 * 手机侧的授权凭据是桌面端下发的 `ccgui_device` Cookie：没有 Cookie 时，
 * 桌面端的 gate 会现场生成一个新的设备 id 并通过 403 配对页的 `Set-Cookie`
 * 发回浏览器。前面的边缘层（腾讯 EO / 阿里 ESA）默认按 URL 缓存、缓存键里
 * 不含 Cookie：一旦它缓存了某次 403 配对页（连同里面的 `Set-Cookie`），之
 * 后任何已授权手机访问 `/` 都会拿到这份缓存副本——既看到"需要重新配对"，
 * 又被改写成另一个设备 id。用户重新配对后，桌面端就多出一条"同一台手机"
 * 的已授权设备。
 *
 * 因此中继的动态响应默认一律 `no-store`；带 `Set-Cookie` 的响应即使桌面端
 * 自己声明了可缓存也必须覆盖为 `no-store`，并加 `Vary: Cookie` 防止边缘按
 * 无 Cookie 的键复用。
 *
 * Relay responses are a dynamic tunnel; an edge cache must never store them.
 * A cached auth-gate page carrying `Set-Cookie` silently rotates an approved
 * phone onto a fresh device id, so re-pairing creates a duplicate device row.
 */

function hasHeader(headers, wanted) {
  return Object.keys(headers).some((name) => name.toLowerCase() === wanted);
}

/**
 * Return a copy of `headers` with cache-safety applied.
 * @param {Record<string, string>} [headers]
 * @returns {Record<string, string>}
 */
export function enforceRelayCachePolicy(headers) {
  const out = {};
  let setCookie = false;
  for (const [name, value] of Object.entries(headers ?? {})) {
    const lower = name.toLowerCase();
    if (lower === "set-cookie") setCookie = true;
    // The relay decides caching: drop every casing variant the desktop sent.
    if (lower === "cache-control" || lower === "pragma" || lower === "expires") continue;
    out[name] = value;
  }
  out["cache-control"] = "no-store";
  if (!hasHeader(out, "pragma")) out["pragma"] = "no-cache";
  if (setCookie && !hasHeader(out, "vary")) out["vary"] = "Cookie";
  return out;
}
