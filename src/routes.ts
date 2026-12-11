import { useEffect, useState } from "react";

/**
 * Three pages, addressed by hash.
 *
 * A hash rather than a router: the app is a single build with three surfaces,
 * and `#/preview` works from a file:// open and from `vite preview` without any
 * server rewrite rules. Adding a router library for two branches would be a
 * dependency doing less than a dozen lines.
 */
export type Route = "editor" | "preview" | "pricing";

export const PREVIEW_HASH = "#/preview";
export const PRICING_HASH = "#/pricing";

export function routeFromHash(hash: string): Route {
  // Tolerant of a trailing slash and of the leading "#" being absent, because
  // both spellings get typed and neither is wrong.
  const cleaned = hash.replace(/^#/, "").replace(/\/+$/, "");
  if (cleaned === "/preview" || cleaned === "preview") return "preview";
  if (cleaned === "/pricing" || cleaned === "pricing") return "pricing";
  return "editor";
}

export function navigate(route: Route): void {
  window.location.hash =
    route === "preview" ? PREVIEW_HASH : route === "pricing" ? PRICING_HASH : "";
}

/** The current route, following the address bar and the back button. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() =>
    typeof window === "undefined" ? "editor" : routeFromHash(window.location.hash),
  );
  useEffect(() => {
    const onChange = (): void => setRoute(routeFromHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
