/* ==========================================================================
   Hồ Cá Tam Phan — Storefront Catalog, Search, Modal & Zalo Contact Engine
   ========================================================================== */

(() => {
  const SHOP_PHONE = "0338888201";
  const SHOP_ZALO = "https://zalo.me/0338888201";
  const LOCAL_STORAGE_KEY = "hctp_local_tanks_v1";

  const CATEGORY_LABELS = {
    "ho-cong-nghe": "Hồ Công Nghệ",
    "phao-co": "Phao Cơ Tự Động",
    "tran-tren": "Lọc Tràn Trên",
    "ca-koi": "Hồ Cá Koi Kính",
    "ca-rong": "Hồ Cá Rồng",
  };

  const STATUS_LABELS = {
    available: "Sẵn hàng",
    order: "Đặt thi công",
    sold: "Đã giao khách",
  };

  const state = {
    tanks: [],
    activeCategory: "all",
    searchQuery: "",
    hasLocalDrafts: false,
  };

  // DOM References
  const gridEl = document.getElementById("tankGrid");
  const countEl = document.getElementById("catalogCount");
  const draftNoticeEl = document.getElementById("draftNotice");
  const filterContainer = document.getElementById("categoryFilters");
  const searchInput = document.getElementById("tankSearch");
  const modalBackdrop = document.getElementById("tankModal");
  const modalBody = document.getElementById("modalBody");
  const modalCloseBtn = document.getElementById("modalClose");
  const toastEl = document.getElementById("toast");
  const menuToggle = document.getElementById("menuToggle");
  const mobileDrawer = document.getElementById("mobileDrawer");
  const quoteForm = document.getElementById("quoteForm");

  let toastTimer = null;

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("is-visible");
    }, 3400);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatPrice(tank) {
    if (tank.price && !Number.isNaN(Number(tank.price)) && Number(tank.price) > 0) {
      return new Intl.NumberFormat("vi-VN").format(Number(tank.price)) + " đ";
    }
    return tank.priceText || "Liên hệ báo giá";
  }

  function getCategoryLabel(tank) {
    return tank.categoryLabel || CATEGORY_LABELS[tank.category] || "Hồ Công Nghệ";
  }

  function getStatusLabel(tank) {
    return tank.statusLabel || STATUS_LABELS[tank.status] || "Sẵn hàng";
  }

  function getStatusBadgeClass(status) {
    if (status === "order") return "badge-status-order";
    if (status === "sold") return "badge-status-sold";
    return "badge-status-available";
  }

  async function copyAndOpenZalo(message) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(message);
        showToast("Đã copy thông tin mẫu hồ! Dán trực tiếp vào khung chat Zalo 0338.888.201.");
      } else {
        showToast("Đang mở Zalo Hồ Cá Tam Phan (0338.888.201)...");
      }
    } catch {
      showToast("Đang mở Zalo Hồ Cá Tam Phan (0338.888.201)...");
    }
    window.open(SHOP_ZALO, "_blank", "noopener,noreferrer");
  }

  function buildTankInquiryMessage(tank) {
    return [
      "Chào Hồ Cá Tam Phan, tôi muốn hỏi thông tin & báo giá mẫu hồ:",
      `- Mẫu: ${tank.title}`,
      `- Kích thước: ${tank.dimensions || "Theo yêu cầu"}`,
      `- Hệ lọc: ${tank.filterSystem || getCategoryLabel(tank)}`,
      `- Giá hiển thị: ${formatPrice(tank)}`,
    ].join("\n");
  }

  function readLocalDrafts() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async function loadCatalog() {
    let remoteTanks = [];
    try {
      const res = await fetch(`data/tanks.json?v=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const payload = await res.json();
        if (Array.isArray(payload.tanks)) {
          remoteTanks = payload.tanks;
        }
      }
    } catch {
      remoteTanks = [];
    }

    const localDrafts = readLocalDrafts();
    state.hasLocalDrafts = localDrafts.length > 0;
    if (draftNoticeEl) {
      draftNoticeEl.hidden = !state.hasLocalDrafts;
    }

    // Merge: local drafts override remote items with same id, and new local drafts appear first
    const byId = new Map();
    remoteTanks.forEach((item) => byId.set(item.id, item));
    localDrafts.forEach((item) => byId.set(item.id, item));

    const localIds = new Set(localDrafts.map((t) => t.id));
    const merged = [
      ...localDrafts,
      ...remoteTanks.filter((t) => !localIds.has(t.id)),
    ];

    state.tanks = merged;
    renderCatalog();
  }

  function getFilteredTanks() {
    const query = state.searchQuery.trim().toLowerCase();
    return state.tanks.filter((tank) => {
      const catMatch = state.activeCategory === "all" || tank.category === state.activeCategory;
      if (!catMatch) return false;
      if (!query) return true;
      const haystack = [
        tank.title,
        tank.summary,
        tank.dimensions,
        tank.glass,
        tank.filterSystem,
        getCategoryLabel(tank),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  function renderCatalog() {
    if (!gridEl) return;
    const filtered = getFilteredTanks();

    if (countEl) {
      countEl.textContent = `Hiển thị ${filtered.length} / ${state.tanks.length} mẫu hồ cá công nghệ`;
    }

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state">
          <h3>Chưa tìm thấy mẫu hồ phù hợp bộ lọc</h3>
          <p>Anh/chị có thể xóa bộ lọc hoặc nhắn trực tiếp Zalo 0338.888.201 để đặt thi công đúng kích thước mong muốn.</p>
          <a href="https://zalo.me/${SHOP_PHONE}" target="_blank" rel="noopener noreferrer" class="btn btn-lime">
            Nhắn Zalo Đặt Theo Kích Thước
          </a>
        </div>
      `;
      return;
    }

    gridEl.innerHTML = filtered
      .map((tank) => {
        const images = Array.isArray(tank.images) && tank.images.length > 0 ? tank.images : ["assets/tank-hero-arowana.jpg"];
        const cover = images[0];
        const photoBadge =
          images.length > 1
            ? `<span class="photo-count" aria-label="${images.length} hình ảnh">
                 <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                 ${images.length} ảnh
               </span>`
            : "";

        return `
          <article class="tank-card" data-tank-id="${escapeHtml(tank.id)}">
            <div class="tank-media" data-open-detail="${escapeHtml(tank.id)}" role="button" tabindex="0" aria-label="Xem ảnh chi tiết ${escapeHtml(tank.title)}">
              <img src="${escapeHtml(cover)}" alt="${escapeHtml(tank.title)}" loading="lazy" />
              <div class="tank-badges">
                <span class="badge badge-cat">${escapeHtml(getCategoryLabel(tank))}</span>
                <span class="badge ${getStatusBadgeClass(tank.status)}">${escapeHtml(getStatusLabel(tank))}</span>
              </div>
              ${photoBadge}
            </div>

            <div class="tank-body">
              <h3 class="tank-title">${escapeHtml(tank.title)}</h3>
              <p class="tank-summary">${escapeHtml(tank.summary || "")}</p>

              <div class="tank-specs">
                <div class="spec-item">
                  <span class="spec-label">Kích thước</span>
                  <span class="spec-val">${escapeHtml(tank.dimensions || "Theo yêu cầu")}</span>
                </div>
                <div class="spec-item">
                  <span class="spec-label">Chất liệu kính</span>
                  <span class="spec-val-text">${escapeHtml(tank.glass || "Kính Việt Nhật")}</span>
                </div>
                <div class="spec-item spec-wide">
                  <span class="spec-label">Hệ lọc &amp; công nghệ</span>
                  <span class="spec-val-text">${escapeHtml(tank.filterSystem || "Hồ công nghệ mới")}</span>
                </div>
              </div>

              <div class="tank-footer">
                <div class="tank-price-row">
                  <span class="tank-price-label">Giá tham khảo</span>
                  <span class="tank-price">${escapeHtml(formatPrice(tank))}</span>
                </div>
                <div class="tank-actions">
                  <button type="button" class="btn btn-lime btn-sm" data-zalo-tank="${escapeHtml(tank.id)}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
                    Hỏi Zalo Hồ Này
                  </button>
                  <button type="button" class="btn btn-outline-light btn-sm" data-open-detail="${escapeHtml(tank.id)}">
                    Chi Tiết
                  </button>
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function openTankModal(tankId) {
    const tank = state.tanks.find((t) => t.id === tankId);
    if (!tank || !modalBackdrop || !modalBody) return;

    const images = Array.isArray(tank.images) && tank.images.length > 0 ? tank.images : ["assets/tank-hero-arowana.jpg"];
    const highlights = Array.isArray(tank.highlights) && tank.highlights.length > 0 ? tank.highlights : [];

    modalBody.innerHTML = `
      <div>
        <img src="${escapeHtml(images[0])}" alt="${escapeHtml(tank.title)}" class="modal-main-photo" id="modalMainPhoto" />
        ${
          images.length > 1
            ? `<div class="modal-thumbs">
                 ${images
                   .map(
                     (img, idx) => `
                   <button type="button" class="modal-thumb ${idx === 0 ? "is-active" : ""}" data-switch-photo="${escapeHtml(img)}" aria-label="Xem ảnh ${idx + 1}">
                     <img src="${escapeHtml(img)}" alt="" />
                   </button>`
                   )
                   .join("")}
               </div>`
            : ""
        }
      </div>

      <div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <span class="badge badge-cat">${escapeHtml(getCategoryLabel(tank))}</span>
          <span class="badge ${getStatusBadgeClass(tank.status)}">${escapeHtml(getStatusLabel(tank))}</span>
        </div>
        <h3 id="modalTitle" style="margin:0;font-family:var(--font-display);font-size:1.45rem;font-weight:800;line-height:1.2;">${escapeHtml(tank.title)}</h3>
        <p style="margin:10px 0 0;color:var(--ink-secondary);font-size:0.95rem;">${escapeHtml(tank.summary || "")}</p>

        <div class="tank-specs" style="margin-top:16px;">
          <div class="spec-item">
            <span class="spec-label">Kích thước</span>
            <span class="spec-val">${escapeHtml(tank.dimensions || "Theo yêu cầu")}</span>
          </div>
          <div class="spec-item">
            <span class="spec-label">Độ dày kính</span>
            <span class="spec-val-text">${escapeHtml(tank.glass || "Kính Việt Nhật")}</span>
          </div>
          <div class="spec-item spec-wide">
            <span class="spec-label">Hệ thống lọc</span>
            <span class="spec-val-text">${escapeHtml(tank.filterSystem || "")}</span>
          </div>
        </div>

        ${
          highlights.length > 0
            ? `<ul class="modal-highlights">
                 ${highlights
                   .map(
                     (h) => `
                   <li>
                     <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
                     <span>${escapeHtml(h)}</span>
                   </li>`
                   )
                   .join("")}
               </ul>`
            : ""
        }

        <div class="tank-price-row" style="margin-top:18px;">
          <span class="tank-price-label">Giá bán / Thi công</span>
          <span class="tank-price">${escapeHtml(formatPrice(tank))}</span>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px;">
          <button type="button" class="btn btn-lime" data-zalo-tank="${escapeHtml(tank.id)}">
            Nhắn Zalo Hỏi Hồ Này
          </button>
          <a href="tel:${SHOP_PHONE}" class="btn btn-ink tabular">
            Gọi 0338.888.201
          </a>
        </div>
      </div>
    `;

    modalBackdrop.classList.add("is-open");
    document.body.style.overflow = "hidden";
    modalCloseBtn?.focus();
  }

  function closeTankModal() {
    if (!modalBackdrop) return;
    modalBackdrop.classList.remove("is-open");
    document.body.style.overflow = "";
  }

  // Event Listeners
  if (filterContainer) {
    filterContainer.addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      state.activeCategory = btn.dataset.category || "all";
      filterContainer.querySelectorAll(".filter-pill").forEach((pill) => {
        const active = pill === btn;
        pill.classList.toggle("is-active", active);
        pill.setAttribute("aria-selected", String(active));
      });
      renderCatalog();
    });
  }

  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderCatalog();
    });
  }

  document.addEventListener("click", (e) => {
    const zaloBtn = e.target.closest("[data-zalo-tank]");
    if (zaloBtn) {
      const tank = state.tanks.find((t) => t.id === zaloBtn.dataset.zaloTank);
      if (tank) copyAndOpenZalo(buildTankInquiryMessage(tank));
      return;
    }

    const detailTrigger = e.target.closest("[data-open-detail]");
    if (detailTrigger) {
      openTankModal(detailTrigger.dataset.openDetail);
      return;
    }

    const switchPhotoBtn = e.target.closest("[data-switch-photo]");
    if (switchPhotoBtn) {
      const mainImg = document.getElementById("modalMainPhoto");
      if (mainImg) mainImg.src = switchPhotoBtn.dataset.switchPhoto;
      modalBody.querySelectorAll(".modal-thumb").forEach((b) => b.classList.toggle("is-active", b === switchPhotoBtn));
      return;
    }

    if (e.target === modalBackdrop) {
      closeTankModal();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalBackdrop?.classList.contains("is-open")) {
      closeTankModal();
    }
    if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-open-detail]")) {
      e.preventDefault();
      openTankModal(e.target.dataset.openDetail);
    }
  });

  modalCloseBtn?.addEventListener("click", closeTankModal);

  // Mobile Menu Drawer
  if (menuToggle && mobileDrawer) {
    menuToggle.addEventListener("click", () => {
      const isOpen = mobileDrawer.classList.toggle("is-open");
      menuToggle.setAttribute("aria-expanded", String(isOpen));
    });
    mobileDrawer.addEventListener("click", (e) => {
      if (e.target.closest("[data-close-drawer]")) {
        mobileDrawer.classList.remove("is-open");
        menuToggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  // Custom Quote Form -> Copy & Open Zalo
  if (quoteForm) {
    quoteForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(quoteForm);
      const name = String(fd.get("name") || "").trim();
      const phone = String(fd.get("phone") || "").trim();
      const tech = String(fd.get("tech") || "").trim();
      const size = String(fd.get("size") || "").trim() || "Cần tư vấn kích thước";
      const note = String(fd.get("note") || "").trim();

      const lines = [
        "Chào Hồ Cá Tam Phan, tôi cần tư vấn & báo giá thi công hồ cá:",
        `- Khách hàng: ${name} (${phone})`,
        `- Loại hồ: ${tech}`,
        `- Kích thước dự kiến: ${size}`,
      ];
      if (note) lines.push(`- Ghi chú: ${note}`);

      copyAndOpenZalo(lines.join("\n"));
    });
  }

  loadCatalog();
})();
