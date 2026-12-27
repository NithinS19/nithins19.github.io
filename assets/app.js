(() => {
  "use strict";

  const galleryEl = document.getElementById("gallery");
  const lightboxEl = document.getElementById("lightbox");
  const lightboxSurface = lightboxEl.querySelector(".lightbox-surface");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxMeta = document.getElementById("lightbox-meta");
  const closeBtn = lightboxEl.querySelector(".lightbox-close");
  const prevBtn = lightboxEl.querySelector(".lightbox-prev");
  const nextBtn = lightboxEl.querySelector(".lightbox-next");

  let photos = [];
  let currentIndex = -1;
  let currentCols = 0;
  let lastTriggerEl = null;
  let touchStartX = 0;
  let touchStartY = 0;

  function getColumnCount() {
    const width = window.innerWidth;
    if (width < 640) return 1;
    if (width < 1080) return 2;
    return 3;
  }

  function safeUrl(value) {
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed) return "";
    try {
      const parsed = new URL(trimmed, window.location.href);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch {
      return "";
    }
    return "";
  }

  function nonEmpty(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function buildPhotoCard(photo, index) {
    const figure = document.createElement("figure");
    figure.className = "photo-card";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "photo-trigger";
    button.dataset.index = String(index);
    button.setAttribute("aria-label", photo.alt ? `View ${photo.alt}` : "View photo");

    const img = document.createElement("img");
    img.className = "photo-thumb";
    img.src = photo.thumb;
    img.alt = nonEmpty(photo.alt);
    img.loading = "lazy";
    img.decoding = "async";

    if (Number.isFinite(photo.width) && Number.isFinite(photo.height) && photo.width > 0 && photo.height > 0) {
      img.width = photo.width;
      img.height = photo.height;
    }

    const markLoaded = () => img.classList.add("is-loaded");
    if (img.complete && img.naturalWidth > 0) {
      markLoaded();
    } else {
      img.addEventListener("load", markLoaded, { once: true });
      img.addEventListener("error", markLoaded, { once: true });
    }

    button.addEventListener("click", () => openLightbox(index, button));

    button.appendChild(img);
    figure.appendChild(button);
    return figure;
  }

  function renderGallery() {
    if (!photos.length) return;

    const cols = Math.min(getColumnCount(), photos.length);
    if (cols === currentCols && galleryEl.childElementCount > 0) return;
    currentCols = cols;

    galleryEl.style.setProperty("--cols", String(cols));
    galleryEl.textContent = "";

    const columns = [];
    const columnHeights = new Array(cols).fill(0);

    for (let i = 0; i < cols; i += 1) {
      const col = document.createElement("div");
      col.className = "gallery-column";
      columns.push(col);
    }

    photos.forEach((photo, index) => {
      let targetCol = 0;
      for (let c = 1; c < cols; c += 1) {
        if (columnHeights[c] < columnHeights[targetCol]) {
          targetCol = c;
        }
      }

      columns[targetCol].appendChild(buildPhotoCard(photo, index));

      const ratio =
        Number.isFinite(photo.width) && Number.isFinite(photo.height) && photo.width > 0
          ? photo.height / photo.width
          : 0.75;
      columnHeights[targetCol] += ratio;
    });

    const fragment = document.createDocumentFragment();
    columns.forEach((col) => fragment.appendChild(col));
    galleryEl.appendChild(fragment);
  }

  function renderLightboxMeta(photo) {
    lightboxMeta.textContent = "";

    const title = nonEmpty(photo.title);
    const description = nonEmpty(photo.description);
    const youtube = safeUrl(photo.youtube);
    const link = safeUrl(photo.link);

    if (!title && !description && !youtube && !link) {
      lightboxMeta.hidden = true;
      return;
    }

    if (title) {
      const p = document.createElement("p");
      p.className = "lightbox-title";
      p.textContent = title;
      lightboxMeta.appendChild(p);
    }

    if (description) {
      const p = document.createElement("p");
      p.className = "lightbox-description";
      p.textContent = description;
      lightboxMeta.appendChild(p);
    }

    if (youtube || link) {
      const linksWrap = document.createElement("div");
      linksWrap.className = "lightbox-links";

      if (youtube) {
        const a = document.createElement("a");
        a.className = "lightbox-link";
        a.href = youtube;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "YouTube \u2197";
        linksWrap.appendChild(a);
      }

      if (link) {
        const a = document.createElement("a");
        a.className = "lightbox-link";
        a.href = link;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "License / Download \u2197";
        linksWrap.appendChild(a);
      }

      lightboxMeta.appendChild(linksWrap);
    }

    lightboxMeta.hidden = false;
  }

  function preloadAdjacent(index) {
    if (photos.length < 2) return;
    const next = photos[(index + 1) % photos.length];
    const prev = photos[(index - 1 + photos.length) % photos.length];
    [next, prev].forEach((item) => {
      if (item && item.full) {
        const preloader = new Image();
        preloader.src = item.full;
      }
    });
  }

  function showPhoto(index) {
    if (!photos.length) return;
    currentIndex = (index + photos.length) % photos.length;
    const photo = photos[currentIndex];

    const multi = photos.length > 1;
    prevBtn.hidden = !multi;
    nextBtn.hidden = !multi;

    lightboxImg.classList.add("is-switching");
    lightboxImg.alt = nonEmpty(photo.alt);

    const onReady = () => lightboxImg.classList.remove("is-switching");
    lightboxImg.addEventListener("load", onReady, { once: true });
    lightboxImg.addEventListener("error", onReady, { once: true });
    lightboxImg.src = photo.full || photo.thumb;

    if (lightboxImg.complete && lightboxImg.naturalWidth > 0) {
      onReady();
    }

    renderLightboxMeta(photo);
    preloadAdjacent(currentIndex);
  }

  function openLightbox(index, triggerEl) {
    lastTriggerEl = triggerEl || document.activeElement;
    showPhoto(index);
    if (!lightboxEl.open) {
      lightboxEl.showModal();
    }
    closeBtn.focus({ preventScroll: true });
  }

  function closeLightbox() {
    if (lightboxEl.open) {
      lightboxEl.close();
    }
  }

  closeBtn.addEventListener("click", closeLightbox);
  prevBtn.addEventListener("click", () => showPhoto(currentIndex - 1));
  nextBtn.addEventListener("click", () => showPhoto(currentIndex + 1));

  // Click outside image/controls/metadata closes the lightbox
  lightboxEl.addEventListener("click", (event) => {
    if (event.target === lightboxEl || event.target === lightboxSurface) {
      closeLightbox();
    }
  });

  lightboxEl.addEventListener("close", () => {
    lightboxImg.src = "";
    lightboxImg.alt = "";
    if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
      lastTriggerEl.focus({ preventScroll: true });
    }
  });

  // Keyboard navigation while lightbox is open (Escape is handled natively by <dialog>)
  window.addEventListener("keydown", (event) => {
    if (!lightboxEl.open) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      showPhoto(currentIndex + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      showPhoto(currentIndex - 1);
    }
  });

  // Basic horizontal swipe support on touch devices
  lightboxSurface.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length !== 1) return;
      touchStartX = event.touches[0].clientX;
      touchStartY = event.touches[0].clientY;
    },
    { passive: true }
  );

  lightboxSurface.addEventListener(
    "touchend",
    (event) => {
      if (!lightboxEl.open || event.changedTouches.length !== 1) return;
      const dx = event.changedTouches[0].clientX - touchStartX;
      const dy = event.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        showPhoto(dx < 0 ? currentIndex + 1 : currentIndex - 1);
      }
    },
    { passive: true }
  );

  let resizeFrame = 0;
  window.addEventListener("resize", () => {
    if (resizeFrame) cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(renderGallery);
  });

  function injectStructuredData(items) {
    const schema = {
      "@context": "https://schema.org",
      "@type": "ImageGallery",
      name: "Nithin — Photography",
      url: "https://nithins19.github.io/",
      author: {
        "@type": "Person",
        name: "Nithin"
      },
      associatedMedia: items.map((photo) => {
        const entry = {
          "@type": "ImageObject",
          contentUrl: new URL(photo.full || photo.thumb, "https://nithins19.github.io/").href,
          thumbnailUrl: new URL(photo.thumb, "https://nithins19.github.io/").href,
          description: nonEmpty(photo.alt) || nonEmpty(photo.title) || "Photograph by Nithin"
        };
        const title = nonEmpty(photo.title);
        if (title) entry.name = title;
        return entry;
      })
    };

    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(schema);
    document.head.appendChild(script);
  }

  async function init() {
    try {
      const response = await fetch("photos/photos.json", { cache: "no-cache" });
      if (!response.ok) return;
      const data = await response.json();
      if (!Array.isArray(data)) return;

      photos = data.filter((item) => item && typeof item.thumb === "string" && item.thumb.trim());
      renderGallery();
      if (photos.length) {
        injectStructuredData(photos);
      }
    } catch {
      // Fail silently to keep the canvas completely clean.
    }
  }

  init();
})();
