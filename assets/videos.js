(() => {
  "use strict";

  const listEl = document.getElementById("videos");
  if (!listEl) return;

  function nonEmpty(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function extractYouTubeId(input) {
    const raw = nonEmpty(input);
    if (!raw) return "";
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
    try {
      const url = new URL(raw);
      const host = url.hostname.replace(/^www\./, "").toLowerCase();
      if (host === "youtu.be") {
        const id = url.pathname.replace(/^\/+/, "").split("/")[0];
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : "";
      }
      if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
        const v = url.searchParams.get("v");
        if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
        const parts = url.pathname.replace(/^\/+/, "").split("/");
        if ((parts[0] === "embed" || parts[0] === "shorts") && /^[a-zA-Z0-9_-]{11}$/.test(parts[1] || "")) {
          return parts[1];
        }
      }
    } catch {
      return "";
    }
    return "";
  }

  function buildVideoCard(item) {
    const id = extractYouTubeId(item.id || item.url);
    if (!id) return null;

    const title = nonEmpty(item.title);
    const description = nonEmpty(item.description);
    const alt = nonEmpty(item.alt) || title || "YouTube video";
    const label = alt;

    const article = document.createElement("article");
    article.className = "video-card";

    const frame = document.createElement("div");
    frame.className = "video-frame";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "video-facade";
    button.setAttribute("aria-label", `Play ${alt}`);

    const img = document.createElement("img");
    img.className = "video-thumb";
    img.src = `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
    img.alt = alt;
    img.loading = "lazy";
    img.decoding = "async";

    // YouTube returns a 120x90 placeholder if maxresdefault doesn't exist; fall back cleanly.
    img.addEventListener("load", () => {
      if (img.naturalWidth <= 120 && !img.dataset.fallback) {
        img.dataset.fallback = "1";
        img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
      }
      img.classList.add("is-loaded");
    });
    img.addEventListener("error", () => {
      if (!img.dataset.fallback) {
        img.dataset.fallback = "1";
        img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
      }
      img.classList.add("is-loaded");
    });

    const playBadge = document.createElement("span");
    playBadge.className = "video-play";
    playBadge.setAttribute("aria-hidden", "true");
    playBadge.innerHTML =
      '<svg viewBox="0 0 24 24" width="24" height="24" focusable="false"><polygon points="8 5 19 12 8 19 8 5" fill="currentColor"/></svg>';

    button.appendChild(img);
    button.appendChild(playBadge);

    button.addEventListener(
      "click",
      () => {
        const iframe = document.createElement("iframe");
        iframe.className = "video-embed";
        iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
        iframe.title = label;
        iframe.allow =
          "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
        iframe.allowFullscreen = true;
        iframe.referrerPolicy = "strict-origin-when-cross-origin";
        frame.replaceChildren(iframe);
      },
      { once: true }
    );

    frame.appendChild(button);
    article.appendChild(frame);

    if (title || description) {
      const meta = document.createElement("div");
      meta.className = "video-meta";
      if (title) {
        const h2 = document.createElement("h2");
        h2.className = "video-title";
        h2.textContent = title;
        meta.appendChild(h2);
      }
      if (description) {
        const p = document.createElement("p");
        p.className = "video-description";
        p.textContent = description;
        meta.appendChild(p);
      }
      article.appendChild(meta);
    }

    return article;
  }

  async function init() {
    try {
      const response = await fetch("videos/videos.json", { cache: "no-cache" });
      if (!response.ok) return;
      const data = await response.json();
      if (!Array.isArray(data)) return;

      const fragment = document.createDocumentFragment();
      data.forEach((item) => {
        if (!item || typeof item !== "object") return;
        const card = buildVideoCard(item);
        if (card) fragment.appendChild(card);
      });
      listEl.appendChild(fragment);
    } catch {
      // Fail silently to keep the canvas clean.
    }
  }

  init();
})();
