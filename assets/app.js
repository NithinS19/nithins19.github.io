(() => {
  "use strict";

  /* Gallery & Lightbox (runs on index.html) */
  const galleryEl = document.getElementById("gallery");
  const lightboxEl = document.getElementById("lightbox");
  if (!galleryEl || !lightboxEl) return;

  const lightboxSurface = lightboxEl.querySelector(".lightbox-surface");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxMeta = document.getElementById("lightbox-meta");
  const closeBtn = lightboxEl.querySelector(".lightbox-close");
  const prevBtn = lightboxEl.querySelector(".lightbox-prev");
  const nextBtn = lightboxEl.querySelector(".lightbox-next");

  const BATCH_SIZE = 24;

  let photos = [];
  let slugToIndex = new Map();
  let renderedCount = 0;
  let batchObserver = null;
  let sentinelEl = null;
  let currentIndex = -1;
  let lastTriggerEl = null;

  const MIN_ZOOM = 1;
  const MAX_ZOOM = 3.5;
  const DOUBLE_TAP_ZOOM = 2.25;

  let zoomScale = 1;
  let panX = 0;
  let panY = 0;

  let touchStartX = 0;
  let touchStartY = 0;
  let touchDeltaX = 0;
  let isSwiping = false;
  let isTouchPanning = false;
  let panStartX = 0;
  let panStartY = 0;
  let touchStartPanX = 0;
  let touchStartPanY = 0;

  let isPinching = false;
  let pinchStartDist = 0;
  let pinchStartScale = 1;
  let pinchStartPanX = 0;
  let pinchStartPanY = 0;
  let pinchStartMidX = 0;
  let pinchStartMidY = 0;

  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let lastTouchTime = 0;

  let isMouseDragging = false;
  let mouseDownOnImg = false;
  let mouseMoved = false;
  let mouseStartX = 0;
  let mouseStartY = 0;
  let mouseStartPanX = 0;
  let mouseStartPanY = 0;
  let suppressNextBackdropClick = false;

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

  function humanizeFilename(path) {
    if (typeof path !== "string") return "";
    const clean = path.split(/[?#]/)[0];
    const file = clean.split("/").pop() || "";
    const stem = file.replace(/\.[^.]+$/, "");
    const words = stem.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    if (!words) return "";
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  function getPhotoAlt(photo) {
    return (
      nonEmpty(photo.alt) ||
      nonEmpty(photo.title) ||
      humanizeFilename(photo.full || photo.thumb) ||
      "Photograph by Nithin"
    );
  }

  function getAspectRatio(photo) {
    if (
      Number.isFinite(photo.width) &&
      Number.isFinite(photo.height) &&
      photo.width > 0 &&
      photo.height > 0
    ) {
      return photo.width / photo.height;
    }
    return 1.5;
  }

  function buildPhotoCard(photo, index) {
    const hasDimensions =
      Number.isFinite(photo.width) &&
      Number.isFinite(photo.height) &&
      photo.width > 0 &&
      photo.height > 0;

    const figure = document.createElement("figure");
    figure.className = "photo-card";
    figure.style.flexGrow = String(getAspectRatio(photo));

    const altText = getPhotoAlt(photo);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "photo-trigger";
    button.dataset.index = String(index);
    button.setAttribute("aria-label", `View ${altText}`);

    const img = document.createElement("img");
    img.className = "photo-thumb";
    img.src = photo.thumb;
    img.alt = altText;
    img.loading = "lazy";
    img.decoding = "async";

    if (hasDimensions) {
      img.width = photo.width;
      img.height = photo.height;
    }

    const markLoaded = () => {
      if (!hasDimensions && img.naturalWidth > 0 && img.naturalHeight > 0) {
        figure.style.flexGrow = String(img.naturalWidth / img.naturalHeight);
      }
      img.classList.add("is-loaded");
    };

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

  function getPhotoSlug(photo, index) {
    const explicit = nonEmpty(photo.slug);
    if (explicit) return explicit;
    const source = nonEmpty(photo.full) || nonEmpty(photo.thumb);
    if (source) {
      const clean = source.split(/[?#]/)[0];
      const file = clean.split("/").pop() || "";
      const stem = file.replace(/\.[^.]+$/, "").trim().toLowerCase();
      if (stem) return stem;
    }
    return `photo-${index + 1}`;
  }

  function getHashSlug() {
    const raw = window.location.hash.replace(/^#/, "");
    if (!raw) return "";
    try {
      return decodeURIComponent(raw).trim().toLowerCase();
    } catch {
      return raw.trim().toLowerCase();
    }
  }

  function setPhotoHash(index, mode) {
    if (mode === "none" || !photos[index]) return;
    const slug = photos[index]._slug;
    if (!slug) return;
    const targetHash = `#${encodeURIComponent(slug)}`;
    if (window.location.hash === targetHash) return;
    try {
      if (mode === "push") {
        history.pushState({ photoSlug: slug }, "", targetHash);
      } else {
        history.replaceState({ photoSlug: slug }, "", targetHash);
      }
    } catch {
      // Ignore history API restrictions on non-HTTP origins.
    }
  }

  function clearPhotoHash() {
    const slug = getHashSlug();
    if (!slug || !slugToIndex.has(slug)) return;
    try {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch {
      // Ignore history API restrictions on non-HTTP origins.
    }
  }

  function disconnectBatchObserver() {
    if (batchObserver) {
      batchObserver.disconnect();
      batchObserver = null;
    }
    if (sentinelEl && sentinelEl.parentNode) {
      sentinelEl.remove();
    }
    sentinelEl = null;
  }

  function renderNextBatch() {
    if (renderedCount >= photos.length) {
      disconnectBatchObserver();
      return;
    }

    const start = renderedCount;
    const end = Math.min(start + BATCH_SIZE, photos.length);
    const fragment = document.createDocumentFragment();

    for (let i = start; i < end; i += 2) {
      const row = document.createElement("div");
      row.className = "gallery-row";

      row.appendChild(buildPhotoCard(photos[i], i));

      if (i + 1 < photos.length) {
        row.appendChild(buildPhotoCard(photos[i + 1], i + 1));
      } else {
        // Keep an odd trailing photo at the same compact row height as paired rows.
        const spacer = document.createElement("div");
        spacer.className = "gallery-spacer";
        spacer.setAttribute("aria-hidden", "true");
        row.appendChild(spacer);
      }

      fragment.appendChild(row);
    }

    if (sentinelEl && sentinelEl.parentNode === galleryEl) {
      galleryEl.insertBefore(fragment, sentinelEl);
    } else {
      galleryEl.appendChild(fragment);
    }

    renderedCount = end;

    if (renderedCount >= photos.length) {
      disconnectBatchObserver();
    }
  }

  function renderGallery() {
    disconnectBatchObserver();
    galleryEl.textContent = "";
    renderedCount = 0;
    if (!photos.length) return;

    renderNextBatch();

    if (renderedCount < photos.length) {
      if ("IntersectionObserver" in window) {
        sentinelEl = document.createElement("div");
        sentinelEl.className = "gallery-sentinel";
        sentinelEl.setAttribute("aria-hidden", "true");
        galleryEl.appendChild(sentinelEl);

        batchObserver = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              renderNextBatch();
            }
          },
          { rootMargin: "600px 0px" }
        );
        batchObserver.observe(sentinelEl);
      } else {
        while (renderedCount < photos.length) {
          renderNextBatch();
        }
      }
    }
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

  function isZoomed() {
    return zoomScale > 1.01;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function clampPan(nextX, nextY, scale) {
    if (scale <= 1.01) return { x: 0, y: 0 };
    const baseW = lightboxImg.offsetWidth || 0;
    const baseH = lightboxImg.offsetHeight || 0;
    const maxPanX = Math.max(0, (baseW * scale - window.innerWidth) / 2);
    const maxPanY = Math.max(0, (baseH * scale - window.innerHeight) / 2);
    return {
      x: clamp(nextX, -maxPanX, maxPanX),
      y: clamp(nextY, -maxPanY, maxPanY)
    };
  }

  function applyZoomTransform(immediate = false) {
    lightboxImg.classList.toggle("is-dragging", immediate);
    lightboxImg.classList.toggle("is-zoomed", isZoomed());
    if (zoomScale <= 1.01 && panX === 0 && panY === 0) {
      lightboxImg.style.transform = "";
    } else {
      lightboxImg.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoomScale})`;
    }
  }

  function getImageUnscaledCenter() {
    const rect = lightboxImg.getBoundingClientRect();
    return {
      cx: rect.left + rect.width / 2 - panX,
      cy: rect.top + rect.height / 2 - panY
    };
  }

  function zoomTo(targetScale, focalX, focalY, immediate = false) {
    const nextScale = clamp(targetScale, MIN_ZOOM, MAX_ZOOM);
    if (nextScale <= 1.01) {
      zoomScale = 1;
      panX = 0;
      panY = 0;
      applyZoomTransform(immediate);
      return;
    }

    const { cx, cy } = getImageUnscaledCenter();
    const fx = Number.isFinite(focalX) ? focalX : cx;
    const fy = Number.isFinite(focalY) ? focalY : cy;
    const dx = fx - cx;
    const dy = fy - cy;
    const ratio = nextScale / zoomScale;

    const clamped = clampPan(
      dx - (dx - panX) * ratio,
      dy - (dy - panY) * ratio,
      nextScale
    );

    zoomScale = nextScale;
    panX = clamped.x;
    panY = clamped.y;
    applyZoomTransform(immediate);
  }

  function resetZoom(immediate = false) {
    zoomScale = 1;
    panX = 0;
    panY = 0;
    isPinching = false;
    isTouchPanning = false;
    isMouseDragging = false;
    mouseDownOnImg = false;
    lightboxImg.classList.remove("is-zoomed");
    if (immediate) {
      lightboxImg.classList.add("is-dragging");
      lightboxImg.style.transform = "";
      void lightboxImg.offsetWidth;
      lightboxImg.classList.remove("is-dragging");
    } else {
      lightboxImg.classList.remove("is-dragging");
      lightboxImg.style.transform = "";
    }
  }

  function showPhoto(index, historyMode = "replace") {
    if (!photos.length) return;
    currentIndex = (index + photos.length) % photos.length;
    const photo = photos[currentIndex];

    const multi = photos.length > 1;
    prevBtn.hidden = !multi;
    nextBtn.hidden = !multi;

    resetZoom(true);
    lightboxImg.classList.add("is-switching");
    lightboxImg.alt = getPhotoAlt(photo);

    const onReady = () => lightboxImg.classList.remove("is-switching");
    lightboxImg.addEventListener("load", onReady, { once: true });
    lightboxImg.addEventListener("error", onReady, { once: true });
    lightboxImg.src = photo.full || photo.thumb;

    if (lightboxImg.complete && lightboxImg.naturalWidth > 0) {
      onReady();
    }

    renderLightboxMeta(photo);
    preloadAdjacent(currentIndex);
    setPhotoHash(currentIndex, historyMode);
  }

  function openLightbox(index, triggerEl, historyMode = "push") {
    lastTriggerEl = triggerEl || document.activeElement;
    showPhoto(index, historyMode);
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

  function syncFromHash() {
    const slug = getHashSlug();
    if (slug && slugToIndex.has(slug)) {
      const idx = slugToIndex.get(slug);
      if (lightboxEl.open) {
        if (idx !== currentIndex) showPhoto(idx, "none");
      } else {
        openLightbox(idx, null, "none");
      }
    } else if (!slug && lightboxEl.open) {
      closeLightbox();
    }
  }

  closeBtn.addEventListener("click", closeLightbox);
  prevBtn.addEventListener("click", () => showPhoto(currentIndex - 1));
  nextBtn.addEventListener("click", () => showPhoto(currentIndex + 1));

  // Click outside image/controls/metadata closes the lightbox
  lightboxEl.addEventListener("click", (event) => {
    if (suppressNextBackdropClick) {
      suppressNextBackdropClick = false;
      return;
    }
    if (event.target === lightboxEl || event.target === lightboxSurface) {
      closeLightbox();
    }
  });

  lightboxEl.addEventListener("close", () => {
    resetZoom(true);
    lightboxImg.src = "";
    lightboxImg.alt = "";
    clearPhotoHash();
    if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
      lastTriggerEl.focus({ preventScroll: true });
    }
  });

  window.addEventListener("hashchange", syncFromHash);
  window.addEventListener("popstate", syncFromHash);

  // Keyboard navigation and zoom shortcuts while lightbox is open
  window.addEventListener("keydown", (event) => {
    if (!lightboxEl.open) return;
    if (event.key === "ArrowRight" && photos.length > 1) {
      event.preventDefault();
      showPhoto(currentIndex + 1);
    } else if (event.key === "ArrowLeft" && photos.length > 1) {
      event.preventDefault();
      showPhoto(currentIndex - 1);
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomTo(zoomScale * 1.35);
    } else if (event.key === "-") {
      event.preventDefault();
      zoomTo(zoomScale / 1.35);
    } else if (event.key === "0") {
      event.preventDefault();
      resetZoom();
    }
  });

  // Desktop mouse wheel / trackpad pinch zoom toward cursor
  lightboxSurface.addEventListener(
    "wheel",
    (event) => {
      if (!lightboxEl.open) return;
      event.preventDefault();
      const intensity = event.ctrlKey ? 0.012 : 0.0022;
      const factor = Math.exp(-event.deltaY * intensity);
      const target = zoomScale * factor;
      zoomTo(target <= 1.03 ? 1 : target, event.clientX, event.clientY, true);
    },
    { passive: false }
  );

  // Desktop click-to-zoom and drag-to-pan
  lightboxImg.addEventListener("mousedown", (event) => {
    if (!lightboxEl.open || event.button !== 0) return;
    if (Date.now() - lastTouchTime < 500) return;
    event.preventDefault();
    mouseDownOnImg = true;
    mouseMoved = false;
    mouseStartX = event.clientX;
    mouseStartY = event.clientY;
    mouseStartPanX = panX;
    mouseStartPanY = panY;
    if (isZoomed()) {
      isMouseDragging = true;
      lightboxImg.classList.add("is-dragging");
    }
  });

  window.addEventListener("mousemove", (event) => {
    if (!mouseDownOnImg || !lightboxEl.open) return;
    const dx = event.clientX - mouseStartX;
    const dy = event.clientY - mouseStartY;
    if (Math.hypot(dx, dy) > 5) {
      mouseMoved = true;
    }
    if (isMouseDragging) {
      const clamped = clampPan(mouseStartPanX + dx, mouseStartPanY + dy, zoomScale);
      panX = clamped.x;
      panY = clamped.y;
      applyZoomTransform(true);
    }
  });

  window.addEventListener("mouseup", (event) => {
    if (!mouseDownOnImg) return;
    const wasMoved = mouseMoved;
    const wasDragging = isMouseDragging;
    mouseDownOnImg = false;
    isMouseDragging = false;
    lightboxImg.classList.remove("is-dragging");

    if (wasMoved && wasDragging) {
      suppressNextBackdropClick = true;
      window.setTimeout(() => {
        suppressNextBackdropClick = false;
      }, 0);
      return;
    }

    if (!wasMoved && event.target === lightboxImg) {
      if (isZoomed()) {
        resetZoom();
      } else {
        zoomTo(DOUBLE_TAP_ZOOM, event.clientX, event.clientY, false);
      }
    }
  });

  // Mobile pinch-to-zoom, double-tap zoom, pan when zoomed, and swipe when unzoomed
  function touchDistance(t1, t2) {
    return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
  }

  lightboxSurface.addEventListener(
    "touchstart",
    (event) => {
      if (!lightboxEl.open) return;
      lastTouchTime = Date.now();

      if (event.touches.length === 2) {
        isPinching = true;
        isSwiping = false;
        isTouchPanning = false;
        const [t1, t2] = event.touches;
        pinchStartDist = Math.max(1, touchDistance(t1, t2));
        pinchStartScale = zoomScale;
        pinchStartPanX = panX;
        pinchStartPanY = panY;
        pinchStartMidX = (t1.clientX + t2.clientX) / 2;
        pinchStartMidY = (t1.clientY + t2.clientY) / 2;
        lightboxImg.classList.add("is-dragging");
        return;
      }

      if (event.touches.length === 1) {
        const touch = event.touches[0];
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        touchDeltaX = 0;
        isSwiping = false;
        isTouchPanning = isZoomed();
        panStartX = touch.clientX;
        panStartY = touch.clientY;
        touchStartPanX = panX;
        touchStartPanY = panY;
        if (isTouchPanning) {
          lightboxImg.classList.add("is-dragging");
        }
      }
    },
    { passive: true }
  );

  lightboxSurface.addEventListener(
    "touchmove",
    (event) => {
      if (!lightboxEl.open) return;

      if (isPinching && event.touches.length === 2) {
        event.preventDefault();
        const [t1, t2] = event.touches;
        const dist = touchDistance(t1, t2);
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        const nextScale = clamp(pinchStartScale * (dist / pinchStartDist), MIN_ZOOM, MAX_ZOOM);

        const { cx, cy } = getImageUnscaledCenter();
        const dx0 = pinchStartMidX - cx;
        const dy0 = pinchStartMidY - cy;
        const ratio = nextScale / pinchStartScale;

        const targetX = dx0 - (dx0 - pinchStartPanX) * ratio + (midX - pinchStartMidX);
        const targetY = dy0 - (dy0 - pinchStartPanY) * ratio + (midY - pinchStartMidY);
        const clamped = clampPan(targetX, targetY, nextScale);

        zoomScale = nextScale;
        panX = clamped.x;
        panY = clamped.y;
        applyZoomTransform(true);
        return;
      }

      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = touch.clientX - touchStartX;
      const dy = touch.clientY - touchStartY;

      if (isTouchPanning) {
        event.preventDefault();
        const clamped = clampPan(
          touchStartPanX + (touch.clientX - panStartX),
          touchStartPanY + (touch.clientY - panStartY),
          zoomScale
        );
        panX = clamped.x;
        panY = clamped.y;
        applyZoomTransform(true);
        return;
      }

      if (photos.length < 2) return;

      if (!isSwiping && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        isSwiping = true;
        lightboxImg.classList.add("is-dragging");
      }

      if (isSwiping) {
        event.preventDefault();
        touchDeltaX = dx;
        lightboxImg.style.transform = `translate3d(${dx * 0.45}px, 0, 0)`;
      }
    },
    { passive: false }
  );

  lightboxSurface.addEventListener(
    "touchend",
    (event) => {
      if (!lightboxEl.open) return;
      lastTouchTime = Date.now();

      if (isPinching) {
        if (event.touches.length < 2) {
          isPinching = false;
          if (zoomScale <= 1.05) {
            resetZoom();
          } else {
            applyZoomTransform(false);
            if (event.touches.length === 1) {
              isTouchPanning = true;
              panStartX = event.touches[0].clientX;
              panStartY = event.touches[0].clientY;
              touchStartPanX = panX;
              touchStartPanY = panY;
            }
          }
        }
        return;
      }

      if (isTouchPanning) {
        isTouchPanning = false;
        lightboxImg.classList.remove("is-dragging");
      }

      if (isSwiping) {
        if (Math.abs(touchDeltaX) > 44 && photos.length > 1) {
          const direction = touchDeltaX < 0 ? 1 : -1;
          showPhoto(currentIndex + direction);
        } else {
          resetZoom();
        }
        isSwiping = false;
        touchDeltaX = 0;
        return;
      }

      // Double-tap on the image toggles zoom cleanly on touch devices
      if (event.changedTouches.length === 1 && event.target === lightboxImg) {
        const touch = event.changedTouches[0];
        const moved = Math.hypot(touch.clientX - touchStartX, touch.clientY - touchStartY);
        if (moved < 10) {
          const now = Date.now();
          const distFromLast = Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY);
          if (now - lastTapTime < 300 && distFromLast < 40) {
            lastTapTime = 0;
            if (isZoomed()) {
              resetZoom();
            } else {
              zoomTo(DOUBLE_TAP_ZOOM, touch.clientX, touch.clientY, false);
            }
          } else {
            lastTapTime = now;
            lastTapX = touch.clientX;
            lastTapY = touch.clientY;
          }
        }
      }
    },
    { passive: true }
  );

  lightboxSurface.addEventListener(
    "touchcancel",
    () => {
      if (zoomScale <= 1.05) {
        resetZoom();
      } else {
        applyZoomTransform(false);
      }
      isPinching = false;
      isTouchPanning = false;
      isSwiping = false;
      touchDeltaX = 0;
    },
    { passive: true }
  );

  window.addEventListener("resize", () => {
    if (lightboxEl.open && isZoomed()) {
      const clamped = clampPan(panX, panY, zoomScale);
      panX = clamped.x;
      panY = clamped.y;
      applyZoomTransform(true);
    }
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
          description: getPhotoAlt(photo)
        };
        const title = nonEmpty(photo.title);
        if (title) entry.name = title;
        const takenAt = nonEmpty(photo.taken_at);
        if (takenAt) entry.dateCreated = takenAt;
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

      photos = data
        .filter((item) => item && typeof item.thumb === "string" && item.thumb.trim())
        .map((item, idx) => ({ ...item, _slug: getPhotoSlug(item, idx) }));

      slugToIndex = new Map();
      photos.forEach((photo, idx) => {
        if (!slugToIndex.has(photo._slug)) {
          slugToIndex.set(photo._slug, idx);
        }
      });

      renderGallery();
      if (photos.length) {
        injectStructuredData(photos);
        syncFromHash();
      }
    } catch {
      // Fail silently to keep the canvas completely clean.
    }
  }

  init();
})();
