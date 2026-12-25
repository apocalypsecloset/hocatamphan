/* ==========================================================================
   Hồ Cá Tam Phan — Owner Upload & GitHub Sync Portal
   Supports:
   1. Direct GitHub REST API publishing (images -> uploads/, catalog -> data/tanks.json)
   2. Instant Local Preview mode (localStorage) + JSON export without any token
   ========================================================================== */

(() => {
  const LOCAL_TANKS_KEY = "hctp_local_tanks_v1";
  const GH_CONFIG_KEY = "hctp_gh_config_v1";
  const MAX_PHOTOS = 6;

  const CATEGORY_LABELS = {
    "ho-cong-nghe": "Hồ Công Nghệ 4 Lớp Đáy",
    "phao-co": "Phao Cơ Van T",
    "tran-tren": "Lọc Tràn Trên",
    "tiet-kiem": "Phân Khúc Tiết Kiệm",
  };

  const STATUS_LABELS = {
    available: "Sẵn hàng",
    order: "Đặt thi công",
    sold: "Đã giao khách",
  };

  const state = {
    remoteData: null,
    tanks: [],
    // Each entry: { type: 'existing', src: 'assets/...' } or { type: 'new', dataUrl: 'data:image/jpeg;base64,...', filename: '...' }
    pendingPhotos: [],
    ghConfig: {
      repo: "apocalypsecloset/hocatamphan",
      branch: "main",
      token: "",
    },
  };

  // DOM Elements
  const syncDot = document.getElementById("syncDot");
  const syncStatusText = document.getElementById("syncStatusText");
  const toggleSyncBtn = document.getElementById("toggleSyncConfig");
  const syncFields = document.getElementById("syncConfigFields");
  const ghRepoInput = document.getElementById("ghRepo");
  const ghBranchInput = document.getElementById("ghBranch");
  const ghTokenInput = document.getElementById("ghToken");
  const saveGhBtn = document.getElementById("saveGhConfig");
  const clearGhBtn = document.getElementById("clearGhConfig");
  const ghTestResult = document.getElementById("ghTestResult");

  const form = document.getElementById("tankForm");
  const formHeading = document.getElementById("formHeading");
  const editingIdInput = document.getElementById("editingId");
  const cancelEditBtn = document.getElementById("cancelEditBtn");
  const photoInput = document.getElementById("photoInput");
  const dropzone = document.getElementById("dropzone");
  const previewGrid = document.getElementById("photoPreviewGrid");
  const submitBtn = document.getElementById("submitBtn");
  const resetFormBtn = document.getElementById("resetFormBtn");
  const progressEl = document.getElementById("publishProgress");

  const listEl = document.getElementById("adminTankList");
  const totalCountEl = document.getElementById("adminTotalCount");
  const exportJsonBtn = document.getElementById("exportJsonBtn");
  const toastEl = document.getElementById("toast");

  let toastTimer = null;

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 3600);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function slugify(text) {
    return String(text || "ho-ca")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "d")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  }

  function formatPrice(tank) {
    if (tank.price && Number(tank.price) > 0) {
      return new Intl.NumberFormat("vi-VN").format(Number(tank.price)) + " đ";
    }
    return tank.priceText || "Liên hệ báo giá";
  }

  // Load saved GitHub config
  function loadGhConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(GH_CONFIG_KEY) || "null");
      if (saved && typeof saved === "object") {
        state.ghConfig = {
          repo: saved.repo || "apocalypsecloset/hocatamphan",
          branch: saved.branch || "main",
          token: saved.token || "",
        };
      }
    } catch {
      // ignore
    }
    if (ghRepoInput) ghRepoInput.value = state.ghConfig.repo;
    if (ghBranchInput) ghBranchInput.value = state.ghConfig.branch;
    if (ghTokenInput) ghTokenInput.value = state.ghConfig.token;
    updateSyncUI();
  }

  function updateSyncUI() {
    const connected = Boolean(state.ghConfig.token && state.ghConfig.repo);
    syncDot?.classList.toggle("is-connected", connected);
    if (syncStatusText) {
      syncStatusText.textContent = connected
        ? `Đã kết nối GitHub (${state.ghConfig.repo}) — Đăng bài cập nhật công khai trực tiếp`
        : "Chế độ Xem Trước Trên Máy (chưa nhập GitHub Token)";
    }
  }

  // Image Compression (Canvas -> JPEG max 1280px)
  function compressImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Không đọc được file ảnh"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("File không phải ảnh hợp lệ"));
        img.onload = () => {
          const maxEdge = 1280;
          let { width, height } = img;
          if (width > maxEdge || height > maxEdge) {
            if (width >= height) {
              height = Math.round((height * maxEdge) / width);
              width = maxEdge;
            } else {
              width = Math.round((width * maxEdge) / height);
              height = maxEdge;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
          resolve({
            type: "new",
            dataUrl,
            filename: `${slugify(file.name.replace(/\.[^.]+$/, ""))}-${Date.now()}.jpg`,
          });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;

    const remaining = MAX_PHOTOS - state.pendingPhotos.length;
    if (remaining <= 0) {
      showToast(`Tối đa ${MAX_PHOTOS} ảnh cho mỗi mẫu hồ.`);
      return;
    }

    const batch = files.slice(0, remaining);
    for (const file of batch) {
      try {
        const compressed = await compressImageFile(file);
        state.pendingPhotos.push(compressed);
      } catch (err) {
        showToast(err.message || "Lỗi xử lý ảnh");
      }
    }
    renderPhotoPreviews();
  }

  function renderPhotoPreviews() {
    if (!previewGrid) return;
    if (state.pendingPhotos.length === 0) {
      previewGrid.innerHTML = "";
      return;
    }

    previewGrid.innerHTML = state.pendingPhotos
      .map((item, idx) => {
        const src = item.type === "new" ? item.dataUrl : item.src;
        return `
          <div class="upload-thumb">
            <img src="${escapeHtml(src)}" alt="Ảnh hồ ${idx + 1}" />
            <button type="button" class="upload-thumb-remove" data-remove-photo="${idx}" aria-label="Xóa ảnh ${idx + 1}">×</button>
          </div>
        `;
      })
      .join("");
  }

  // GitHub REST API Helpers
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin);
  }

  async function ghRequest(path, options = {}) {
    const { repo, token } = state.ghConfig;
    const res = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.message || `GitHub API lỗi (${res.status})`);
    }
    return data;
  }

  async function ghUploadFile(filePath, base64Content, commitMessage) {
    let existingSha = undefined;
    try {
      const existing = await ghRequest(`contents/${filePath}?ref=${encodeURIComponent(state.ghConfig.branch)}`);
      existingSha = existing.sha;
    } catch {
      existingSha = undefined;
    }

    return ghRequest(`contents/${filePath}`, {
      method: "PUT",
      body: JSON.stringify({
        message: commitMessage,
        content: base64Content,
        branch: state.ghConfig.branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });
  }

  async function publishTanksToGitHub(tanksArray, commitMessage) {
    const payload = {
      shop: state.remoteData?.shop || {
        name: "Hồ Cá Tam Phan",
        phone: "0338888201",
        phoneDisplay: "0338.888.201",
        zaloUrl: "https://zalo.me/0338888201",
        address: "Ngã 4 Dầu Giây - Đồng Nai",
        specialty: "Tư Vấn - Thi Công Hồ Công Nghệ Mới, Phao Cơ, Tràn Trên",
      },
      tanks: tanksArray,
    };

    const jsonStr = JSON.stringify(payload, null, 2) + "\n";
    await ghUploadFile("data/tanks.json", utf8ToBase64(jsonStr), commitMessage);
    state.remoteData = payload;
  }

  function readLocalDrafts() {
    try {
      const raw = localStorage.getItem(LOCAL_TANKS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLocalDrafts(list) {
    localStorage.setItem(LOCAL_TANKS_KEY, JSON.stringify(list));
  }

  async function loadAllTanks() {
    let remoteTanks = [];
    try {
      const res = await fetch(`data/tanks.json?v=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        state.remoteData = data;
        if (Array.isArray(data.tanks)) remoteTanks = data.tanks;
      }
    } catch {
      remoteTanks = [];
    }

    const localDrafts = readLocalDrafts();
    const localIds = new Set(localDrafts.map((t) => t.id));
    state.tanks = [
      ...localDrafts,
      ...remoteTanks.filter((t) => !localIds.has(t.id)),
    ];
    renderAdminList();
  }

  function renderAdminList() {
    if (!listEl) return;
    if (totalCountEl) totalCountEl.textContent = String(state.tanks.length);

    if (state.tanks.length === 0) {
      listEl.innerHTML = `<p style="color:var(--ink-secondary);">Chưa có mẫu hồ nào. Anh hãy tải ảnh và đăng mẫu đầu tiên ở cột bên trái.</p>`;
      return;
    }

    listEl.innerHTML = state.tanks
      .map((tank) => {
        const thumb = Array.isArray(tank.images) && tank.images[0] ? tank.images[0] : "assets/real-133-cam-den-2.jpg";
        const statusLabel = tank.statusLabel || STATUS_LABELS[tank.status] || "Sẵn hàng";
        return `
          <div class="admin-item">
            <img src="${escapeHtml(thumb)}" alt="${escapeHtml(tank.title)}" />
            <div>
              <h3 class="admin-item-title">${escapeHtml(tank.title)}</h3>
              <div class="admin-item-meta">${escapeHtml(tank.dimensions || "")} · ${escapeHtml(formatPrice(tank))} · ${escapeHtml(statusLabel)}</div>
              <div class="admin-item-actions">
                <button type="button" class="btn btn-outline-light btn-sm" data-edit-tank="${escapeHtml(tank.id)}">Sửa</button>
                <button type="button" class="btn btn-danger-outline btn-sm" data-delete-tank="${escapeHtml(tank.id)}">Xóa</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function resetForm() {
    form?.reset();
    if (editingIdInput) editingIdInput.value = "";
    if (formHeading) formHeading.textContent = "Đăng Mẫu Hồ Cá Mới";
    if (submitBtn) submitBtn.textContent = "Đăng Mẫu Hồ Lên Web";
    if (cancelEditBtn) cancelEditBtn.hidden = true;
    state.pendingPhotos = [];
    renderPhotoPreviews();
    if (progressEl) {
      progressEl.hidden = true;
      progressEl.textContent = "";
    }
  }

  function populateFormForEdit(tankId) {
    const tank = state.tanks.find((t) => t.id === tankId);
    if (!tank) return;

    editingIdInput.value = tank.id;
    document.getElementById("fTitle").value = tank.title || "";
    document.getElementById("fCategory").value = tank.category || "ho-cong-nghe";
    document.getElementById("fStatus").value = tank.status || "available";
    document.getElementById("fDimensions").value = tank.dimensions || "";
    document.getElementById("fGlass").value = tank.glass || "";
    document.getElementById("fFilter").value = tank.filterSystem || "";
    document.getElementById("fPrice").value = tank.price || "";
    document.getElementById("fSummary").value = tank.summary || "";
    document.getElementById("fHighlights").value = Array.isArray(tank.highlights) ? tank.highlights.join("\n") : "";

    state.pendingPhotos = (tank.images || []).map((src) => ({ type: "existing", src }));
    renderPhotoPreviews();

    formHeading.textContent = `Đang Sửa: ${tank.title}`;
    submitBtn.textContent = "Lưu Cập Nhật Mẫu Hồ";
    cancelEditBtn.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    if (state.pendingPhotos.length === 0) {
      showToast("Anh vui lòng chọn ít nhất 1 hình ảnh của hồ cá.");
      return;
    }

    const title = document.getElementById("fTitle").value.trim();
    const category = document.getElementById("fCategory").value;
    const status = document.getElementById("fStatus").value;
    const dimensions = document.getElementById("fDimensions").value.trim();
    const glass = document.getElementById("fGlass").value.trim() || "Kính Việt Nhật";
    const filterSystem = document.getElementById("fFilter").value.trim();
    const priceRaw = document.getElementById("fPrice").value.trim();
    const summary = document.getElementById("fSummary").value.trim();
    const highlightsRaw = document.getElementById("fHighlights").value.trim();
    const highlights = highlightsRaw
      ? highlightsRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : [];

    const existingId = editingIdInput.value.trim();
    const id = existingId || `${slugify(title)}-${Date.now().toString(36).slice(-4)}`;

    const isGitHubConnected = Boolean(state.ghConfig.token && state.ghConfig.repo);
    submitBtn.disabled = true;

    try {
      let finalImages = [];

      if (isGitHubConnected) {
        progressEl.hidden = false;
        let uploadedCount = 0;
        const newFiles = state.pendingPhotos.filter((p) => p.type === "new");

        for (const photo of state.pendingPhotos) {
          if (photo.type === "existing") {
            finalImages.push(photo.src);
          } else {
            uploadedCount += 1;
            progressEl.textContent = `Đang tải ảnh ${uploadedCount}/${newFiles.length} lên GitHub...`;
            const uploadPath = `uploads/${id}-${uploadedCount}-${Date.now().toString(36)}.jpg`;
            const base64Body = photo.dataUrl.split(",")[1];
            await ghUploadFile(uploadPath, base64Body, `Upload ảnh hồ cá: ${title}`);
            finalImages.push(uploadPath);
          }
        }
      } else {
        finalImages = state.pendingPhotos.map((p) => (p.type === "new" ? p.dataUrl : p.src));
      }

      const tankObj = {
        id,
        title,
        category,
        categoryLabel: CATEGORY_LABELS[category] || "Hồ Công Nghệ",
        dimensions,
        glass,
        filterSystem,
        price: priceRaw ? String(Number(priceRaw)) : "",
        priceText: priceRaw ? "" : "Liên hệ báo giá",
        status,
        statusLabel: STATUS_LABELS[status] || "Sẵn hàng",
        featured: true,
        createdAt: new Date().toISOString().slice(0, 10),
        summary,
        highlights,
        images: finalImages,
      };

      const nextTanks = existingId
        ? state.tanks.map((t) => (t.id === existingId ? tankObj : t))
        : [tankObj, ...state.tanks];

      if (isGitHubConnected) {
        progressEl.textContent = "Đang cập nhật danh sách hồ lên GitHub Pages...";
        await publishTanksToGitHub(
          nextTanks,
          existingId ? `Cập nhật mẫu hồ: ${title}` : `Đăng mẫu hồ mới: ${title}`
        );
        // Clear any stale local drafts now that GitHub is authoritative
        saveLocalDrafts([]);
        state.tanks = nextTanks;
        renderAdminList();
        resetForm();
        showToast("Đã đăng thành công lên GitHub! Web công khai sẽ cập nhật sau ~30 giây.");
      } else {
        const localDrafts = readLocalDrafts().filter((t) => t.id !== id);
        saveLocalDrafts([tankObj, ...localDrafts]);
        state.tanks = nextTanks;
        renderAdminList();
        resetForm();
        showToast("Đã lưu mẫu hồ! Bấm 'Xem Trang Khách' để xem ngay hoặc kết nối GitHub để đăng công khai.");
      }
    } catch (err) {
      showToast(`Lỗi khi đăng: ${err.message}`);
    } finally {
      submitBtn.disabled = false;
      progressEl.hidden = true;
    }
  }

  async function handleDeleteTank(tankId) {
    const tank = state.tanks.find((t) => t.id === tankId);
    if (!tank) return;
    if (!confirm(`Anh chắc chắn muốn xóa mẫu "${tank.title}"?`)) return;

    const nextTanks = state.tanks.filter((t) => t.id !== tankId);
    const isGitHubConnected = Boolean(state.ghConfig.token && state.ghConfig.repo);

    try {
      if (isGitHubConnected) {
        await publishTanksToGitHub(nextTanks, `Xóa mẫu hồ: ${tank.title}`);
        saveLocalDrafts([]);
        showToast("Đã xóa trên GitHub! Web sẽ cập nhật sau ~30 giây.");
      } else {
        const drafts = readLocalDrafts().filter((t) => t.id !== tankId);
        saveLocalDrafts(drafts);
        showToast("Đã xóa khỏi danh sách xem trước trên máy này.");
      }
      state.tanks = nextTanks;
      renderAdminList();
      if (editingIdInput.value === tankId) resetForm();
    } catch (err) {
      showToast(`Không xóa được trên GitHub: ${err.message}`);
    }
  }

  // Event Bindings
  toggleSyncBtn?.addEventListener("click", () => {
    syncFields.hidden = !syncFields.hidden;
  });

  saveGhBtn?.addEventListener("click", async () => {
    const repo = ghRepoInput.value.trim();
    const branch = ghBranchInput.value.trim() || "main";
    const token = ghTokenInput.value.trim();
    if (!repo || !token) {
      ghTestResult.textContent = "Vui lòng nhập đầy đủ Repository và GitHub Token.";
      return;
    }

    state.ghConfig = { repo, branch, token };
    ghTestResult.textContent = "Đang kiểm tra kết nối...";
    try {
      await ghRequest("");
      localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(state.ghConfig));
      updateSyncUI();
      ghTestResult.textContent = "Kết nối thành công! Anh có thể đăng hồ trực tiếp lên web.";
      showToast("Đã kết nối GitHub thành công!");
    } catch (err) {
      ghTestResult.textContent = `Không kết nối được: ${err.message}`;
    }
  });

  clearGhBtn?.addEventListener("click", () => {
    localStorage.removeItem(GH_CONFIG_KEY);
    state.ghConfig.token = "";
    ghTokenInput.value = "";
    ghTestResult.textContent = "Đã ngắt kết nối GitHub.";
    updateSyncUI();
  });

  photoInput?.addEventListener("change", (e) => {
    handleFilesSelected(e.target.files);
    photoInput.value = "";
  });

  if (dropzone) {
    ["dragenter", "dragover"].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add("is-dragover");
      });
    });
    ["dragleave", "drop"].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove("is-dragover");
      });
    });
    dropzone.addEventListener("drop", (e) => {
      handleFilesSelected(e.dataTransfer?.files);
    });
  }

  previewGrid?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-photo]");
    if (!btn) return;
    const idx = Number(btn.dataset.removePhoto);
    state.pendingPhotos.splice(idx, 1);
    renderPhotoPreviews();
  });

  form?.addEventListener("submit", handleFormSubmit);
  resetFormBtn?.addEventListener("click", resetForm);
  cancelEditBtn?.addEventListener("click", resetForm);

  listEl?.addEventListener("click", (e) => {
    const editBtn = e.target.closest("[data-edit-tank]");
    if (editBtn) {
      populateFormForEdit(editBtn.dataset.editTank);
      return;
    }
    const delBtn = e.target.closest("[data-delete-tank]");
    if (delBtn) {
      handleDeleteTank(delBtn.dataset.deleteTank);
    }
  });

  exportJsonBtn?.addEventListener("click", () => {
    const payload = {
      shop: state.remoteData?.shop || {
        name: "Hồ Cá Tam Phan",
        phone: "0338888201",
        phoneDisplay: "0338.888.201",
        zaloUrl: "https://zalo.me/0338888201",
        address: "Ngã 4 Dầu Giây - Đồng Nai",
      },
      tanks: state.tanks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "tanks.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Đã tải file tanks.json về máy.");
  });

  loadGhConfig();
  loadAllTanks();
})();
