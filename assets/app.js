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
  let lastTriggerEl = null;
  let touchStartX = 0;
  let touchStartY = 0;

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

  function renderGallery() {
    galleryEl.textContent = "";
    if (!photos.length) return;

    const fragment = document.createDocumentFragment();

    for (let i = 0; i < photos.length; i += 2) {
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

    galleryEl.appendChild(fragment);
  }

  function renderLightboxMeta(photo) {
    lightboxMeta.textContent = "";

    const title = nonEmpty(photo.title);
    const description = nonEmpty(photo.description);
    const takenAt = nonEmpty(photo.taken_at);
    const youtube = safeUrl(photo.youtube);
    const link = safeUrl(photo.link);

    if (!title && !description && !takenAt && !youtube && !link) {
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

    if (takenAt) {
      const time = document.createElement("time");
      time.className = "lightbox-date";
      time.dateTime = takenAt;
      time.textContent = takenAt;
      lightboxMeta.appendChild(time);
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
