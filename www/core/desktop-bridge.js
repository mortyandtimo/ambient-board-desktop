/* Ambient Board v3 — Sealed One-Time Bridge Adapter
 * Claims the native Rust token-sealed vault once at boot and removes all global bridge handles
 * before any plugin or external card code executes.
 */
(function () {
  "use strict";

  const nativeVault =
    typeof window.__claimAmbientDesktopVault === "function"
      ? window.__claimAmbientDesktopVault()
      : null;

  if (nativeVault) {
    document.addEventListener("click", (e) => {
      const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a) return;
      const href = a.getAttribute("href") || "";
      if (/^https?:\/\//i.test(href) && !/^https:\/\/app\.ambient\.local(\/|$)/i.test(href)) {
        e.preventDefault();
        nativeVault.openExternalUrl(href);
      }
    });
  }

  let handedToHost = false;
  Object.defineProperty(window, "__ambientAttachDesktopVault", {
    configurable: true,
    enumerable: false,
    value: function () {
      if (handedToHost) return null;
      handedToHost = true;
      delete window.__ambientAttachDesktopVault;
      return nativeVault;
    },
  });

  let handedToHitTest = false;
  Object.defineProperty(window, "__ambientClaimHitTestBridge", {
    configurable: true,
    enumerable: false,
    value: function () {
      if (handedToHitTest) return null;
      handedToHitTest = true;
      delete window.__ambientClaimHitTestBridge;
      return nativeVault && typeof nativeVault.setInteractiveRects === "function"
        ? Object.freeze({ setInteractiveRects: (p) => nativeVault.setInteractiveRects(p) })
        : null;
    },
  });
})();
