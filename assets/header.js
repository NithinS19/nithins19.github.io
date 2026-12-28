(() => {
  "use strict";

  const SITE_TITLE = "Nithin";
  const NAV_LINKS = [
    { label: "Home", href: "./", isHome: true },
    { label: "Videos", href: "videos.html" },
    { label: "About", href: "about.html" }
    // Add future pages here (automatically updates across the entire site):
    // { label: "Blog", href: "blog.html" }
  ];

  function currentFileName() {
    const cleanPath = window.location.pathname.replace(/\/+$/, "");
    const last = cleanPath.split("/").pop() || "";
    return last.toLowerCase();
  }

  class SiteHeader extends HTMLElement {
    connectedCallback() {
      if (this.dataset.initialized === "true") return;
      this.dataset.initialized = "true";

      const base = this.getAttribute("base") || "";
      const current = currentFileName();

      const header = document.createElement("header");
      header.className = "site-header";

      const inner = document.createElement("div");
      inner.className = "site-header-inner";

      const titleLink = document.createElement("a");
      titleLink.className = "site-title";
      titleLink.href = base ? `${base}index.html` : "./";
      titleLink.textContent = SITE_TITLE;

      const wrap = document.createElement("div");
      wrap.className = "site-menu-wrap";

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "menu-toggle";
      toggleBtn.setAttribute("aria-label", "Open navigation menu");
      toggleBtn.setAttribute("aria-expanded", "false");
      toggleBtn.setAttribute("aria-controls", "site-menu");

      const bars = document.createElement("span");
      bars.className = "menu-bars";
      bars.setAttribute("aria-hidden", "true");
      for (let i = 0; i < 3; i += 1) {
        bars.appendChild(document.createElement("span"));
      }
      toggleBtn.appendChild(bars);

      const nav = document.createElement("nav");
      nav.id = "site-menu";
      nav.className = "site-menu";
      nav.setAttribute("aria-label", "Primary");
      nav.hidden = true;

      NAV_LINKS.forEach((item) => {
        const a = document.createElement("a");
        if (item.isHome) {
          a.href = base ? `${base}index.html` : "./";
          if (current === "" || current === "index.html") {
            a.setAttribute("aria-current", "page");
          }
        } else {
          a.href = `${base}${item.href}`;
          if (current === item.href.toLowerCase()) {
            a.setAttribute("aria-current", "page");
          }
        }
        a.textContent = item.label;
        nav.appendChild(a);
      });

      wrap.appendChild(toggleBtn);
      wrap.appendChild(nav);
      inner.appendChild(titleLink);
      inner.appendChild(wrap);
      header.appendChild(inner);
      this.replaceChildren(header);

      this._bindMenu(toggleBtn, nav, wrap);
    }

    _bindMenu(toggleBtn, menuEl, wrapEl) {
      let closeTimer = 0;

      const isOpen = () => toggleBtn.getAttribute("aria-expanded") === "true";

      const openMenu = () => {
        if (closeTimer) {
          clearTimeout(closeTimer);
          closeTimer = 0;
        }
        menuEl.hidden = false;
        toggleBtn.setAttribute("aria-expanded", "true");
        toggleBtn.setAttribute("aria-label", "Close navigation menu");
        requestAnimationFrame(() => {
          menuEl.classList.add("is-open");
        });
      };

      const closeMenu = (restoreFocus = false) => {
        if (!isOpen()) return;
        toggleBtn.setAttribute("aria-expanded", "false");
        toggleBtn.setAttribute("aria-label", "Open navigation menu");
        menuEl.classList.remove("is-open");
        closeTimer = window.setTimeout(() => {
          if (!isOpen()) menuEl.hidden = true;
        }, 260);
        if (restoreFocus) {
          toggleBtn.focus({ preventScroll: true });
        }
      };

      toggleBtn.addEventListener("click", () => {
        if (isOpen()) {
          closeMenu();
        } else {
          openMenu();
        }
      });

      this._onDocClick = (event) => {
        if (isOpen() && !wrapEl.contains(event.target)) {
          closeMenu();
        }
      };

      this._onKeyDown = (event) => {
        if (event.key === "Escape" && isOpen()) {
          event.preventDefault();
          closeMenu(true);
        }
      };

      document.addEventListener("click", this._onDocClick);
      window.addEventListener("keydown", this._onKeyDown);
    }

    disconnectedCallback() {
      if (this._onDocClick) document.removeEventListener("click", this._onDocClick);
      if (this._onKeyDown) window.removeEventListener("keydown", this._onKeyDown);
    }
  }

  if (!customElements.get("site-header")) {
    customElements.define("site-header", SiteHeader);
  }
})();
