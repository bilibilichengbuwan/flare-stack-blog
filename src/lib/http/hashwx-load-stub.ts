/**
 * capjs-core loads its HashWX proof-of-work through the `#hashwx-load`
 * package import, whose workerd variant imports `hashwx.wasm`. The
 * Cloudflare Vite build emits that file as a static asset instead of a
 * Worker module, so the deployed Worker dies with
 * `No such module "assets/hashwx-*.wasm"` on the first challenge.
 * Until the build registers wasm imports as modules, the Worker issues
 * SHA-256 proof-of-work challenges only (see cap-routes.ts) and this
 * stub stands in for the loader so the module graph loads at all.
 */
export function loadHashwxModule(): never {
  throw new Error("HashWX is disabled in this Worker; SHA-256 PoW only");
}
