/* ===== KONFIGURASI ===== */
// Kosongkan = data disimpan di browser (localStorage). Isi untuk memakai Supabase.
const CONFIG = {
  SUPABASE_URL: "https://fdbkychpinseqfdydrxc.supabase.co",
  SUPABASE_KEY: "sb_publishable_CQoPadNkR_gOI9Xo89zhoQ_YZYYLq4D",
  OWNER_PIN: "1234",
  POLL_MS: 10000,
};

/* ===== LAPISAN DATABASE (localStorage atau Supabase REST) ===== */
const remote = !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_KEY);
const H = {
  apikey: CONFIG.SUPABASE_KEY,
  "Content-Type": "application/json",
  Prefer: "return=representation",
};
if (CONFIG.SUPABASE_KEY.startsWith("eyJ")) {
  H.Authorization = "Bearer " + CONFIG.SUPABASE_KEY;
}

const api = (t) => `${CONFIG.SUPABASE_URL}/rest/v1/${t}`;

async function parseJsonSafe(res) {
  const txt = await res.text();
  if (!txt) return null;
  try {
    return JSON.parse(txt);
  } catch {
    return { message: txt };
  }
}

const DB = {
  async list(t) {
    if (!remote) return JSON.parse(localStorage.getItem(t) || "[]");
    const r = await fetch(api(t) + "?select=*&order=id", { headers: H });
    const data = await parseJsonSafe(r);
    if (!r.ok || !Array.isArray(data)) {
      console.error(`Gagal memuat tabel ${t}:`, data);
      throw new Error(data?.message || `HTTP ${r.status}`);
    }
    return data;
  },
  async add(t, row) {
    if (!remote) {
      const a = await this.list(t);
      row.id = Date.now() + Math.random();
      a.push(row);
      localStorage.setItem(t, JSON.stringify(a));
      return row;
    }
    const r = await fetch(api(t), { method: "POST", headers: H, body: JSON.stringify(row) });
    const data = await parseJsonSafe(r);
    if (!r.ok) {
      console.error(`Gagal menambah ke ${t}:`, data);
      throw new Error(data?.message || `HTTP ${r.status}`);
    }
    return Array.isArray(data) ? data[0] : data;
  },
  async del(t, id) {
    if (!remote) {
      const a = (await this.list(t)).filter((x) => x.id !== id);
      return localStorage.setItem(t, JSON.stringify(a));
    }
    const r = await fetch(`${api(t)}?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", headers: H });
    if (!r.ok) {
      const data = await parseJsonSafe(r);
      console.error(`Gagal menghapus dari ${t}:`, data);
      throw new Error(data?.message || `HTTP ${r.status}`);
    }
  },
  async update(t, id, patch) {
    if (!remote) {
      const a = await this.list(t);
      const x = a.find((r) => r.id === id);
      if (x) Object.assign(x, patch);
      return localStorage.setItem(t, JSON.stringify(a));
    }
    const r = await fetch(`${api(t)}?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: H,
      body: JSON.stringify(patch),
    });
    if (!r.ok) {
      const data = await parseJsonSafe(r);
      console.error(`Gagal mengupdate ${t}:`, data);
      throw new Error(data?.message || `HTTP ${r.status}`);
    }
  },
};

/* ===== STATE & UTIL ===== */
const CATEGORIES = ["Semua", "Nasi & Lauk", "Sayur & Gorengan", "Minuman"];
const CAT_ICONS = {
  Semua: "🍽️",
  "Nasi & Lauk": "🍗",
  "Sayur & Gorengan": "🥗",
  Minuman: "🧊",
};

const S = {
  page: "kasir",
  owner: false,
  menu: [],
  trx: [],
  belanja: [],
  cart: {},
  metode: "Tunai",
  range: 7,
  search: "",
  kategori: "Semua",
};

const $ = (s) => document.querySelector(s);
const rp = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dayKey = (d) => {
  d = new Date(d);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};
const today = () => dayKey(new Date());
const toast = (m) => {
  const t = $("#toast");
  t.textContent = m;
  t.className = "show";
  setTimeout(() => (t.className = ""), 2200);
};

function inferKategori(nama) {
  const n = String(nama || "")
    .toLowerCase()
    .trim();
  if (n.includes("teh") || n.startsWith("es ") || n.startsWith("es") || n.includes("kopi") || n.includes("jus") || n.includes("air") || n.includes("susu") || n.includes("nutrisari") || n.includes("pop ice")) {
    return "Minuman";
  }
  if (n.includes("sayur") || n.includes("lodeh") || n.includes("tempe") || n.includes("tahu") || n.includes("orek") || n.includes("gorengan") || n.includes("bakwan") || n.includes("perkedel")) {
    return "Sayur & Gorengan";
  }
  return "Nasi & Lauk";
}

function guessIcon(nama, kategori) {
  const n = String(nama || "").toLowerCase();
  if (n.includes("nasi")) return "🍚";
  if (n.includes("ayam")) return "🍗";
  if (n.includes("telur")) return "🍳";
  if (n.includes("tempe") || n.includes("tahu")) return "🧈";
  if (n.includes("ikan")) return "🐟";
  if (n.includes("sayur") || n.includes("lodeh")) return "🍲";
  if (n.includes("teh") || n.includes("es") || n.includes("kopi") || kategori === "Minuman") return "🥤";
  return CAT_ICONS[kategori] || "🍽️";
}

const OWNER_PAGES = ["belanja", "rekap", "menu"];
const PAGES = {
  kasir: "Kasir",
  riwayat: "Riwayat transaksi",
  belanja: "Belanja bahan",
  rekap: "Rekap & laba/rugi",
  menu: "Kelola menu",
};

async function load() {
  try {
    const [menuRes, trxRes, belanjaRes] = await Promise.allSettled([DB.list("menu"), DB.list("transaksi"), DB.list("belanja")]);

    S.menu = menuRes.status === "fulfilled" && Array.isArray(menuRes.value) ? menuRes.value : [];
    S.trx = trxRes.status === "fulfilled" && Array.isArray(trxRes.value) ? trxRes.value : [];
    S.belanja = belanjaRes.status === "fulfilled" && Array.isArray(belanjaRes.value) ? belanjaRes.value : [];

    if (!S.menu.length && !remote) {
      for (const [nama, harga, kategori] of [
        ["Nasi putih", 4000, "Nasi & Lauk"],
        ["Ayam goreng", 10000, "Nasi & Lauk"],
        ["Telur dadar", 5000, "Nasi & Lauk"],
        ["Tempe orek", 3000, "Sayur & Gorengan"],
        ["Sayur lodeh", 4000, "Sayur & Gorengan"],
        ["Ikan goreng", 8000, "Nasi & Lauk"],
        ["Es teh", 3000, "Minuman"],
      ]) {
        await DB.add("menu", { nama, harga, kategori, tersedia: true });
      }
      S.menu = await DB.list("menu");
    } else if (S.menu.length) {
      let updated = false;
      for (const m of S.menu) {
        if (!m.kategori || !CATEGORIES.includes(m.kategori)) {
          const kat = inferKategori(m.nama);
          m.kategori = kat;
          try {
            await DB.update("menu", m.id, { kategori: kat });
            updated = true;
          } catch (err) {
            console.warn("Gagal sinkron kategori:", err);
          }
        }
      }
      if (updated) {
        try {
          S.menu = await DB.list("menu");
        } catch {}
      }
    }

    const failed = [menuRes, trxRes, belanjaRes].filter((r) => r.status === "rejected");
    if (failed.length) {
      $("#syncInfo").textContent = "Koneksi bermasalah (cek tabel/RLS)";
      toast("Ada tabel yang gagal dimuat. Cek Console (F12).");
    } else {
      $("#syncInfo").textContent = remote ? "Tersambung ke database" : "Data tersimpan di perangkat ini";
    }
  } catch (e) {
    console.error(e);
    $("#syncInfo").textContent = "Gagal terhubung ke database";
    toast("Gagal memuat data. Cek koneksi.");
  }
}

/* ===== NAVIGASI & PERAN ===== */
$("#menuToggle").onclick = () => $("#nav").classList.toggle("collapsed");
$("#searchMenu").oninput = (e) => {
  S.search = e.target.value.trim().toLowerCase();
  if (S.page === "kasir") render();
};
$("#jumpCart").onclick = () => {
  if (S.page !== "kasir") {
    S.page = "kasir";
    render();
  }
  $("#cartPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
};
$("#clearCart").onclick = () => {
  S.cart = {};
  bill();
};

function renderNav() {
  $("#nav").innerHTML = Object.keys(PAGES)
    .filter((p) => S.owner || !OWNER_PAGES.includes(p))
    .map((p) => `<button type="button" data-p="${p}" class="${S.page === p ? "on" : ""}">${PAGES[p]}</button>`)
    .join("");
  $("#roleLabel").textContent = S.owner ? "Peran: Owner" : "Peran: Kasir";
  $("#roleBtn").textContent = S.owner ? "Keluar dari Owner" : "Masuk sebagai Owner";
}

$("#nav").onclick = (e) => {
  const p = e.target.dataset.p;
  if (p) {
    S.page = p;
    render();
  }
};

$("#roleBtn").onclick = () => {
  if (S.owner) {
    S.owner = false;
    if (OWNER_PAGES.includes(S.page)) S.page = "kasir";
    return render();
  }
  const d = $("#dlg");
  let pin = "";
  const draw = (err) => {
    d.innerHTML = `<h2>Masuk sebagai Owner</h2><p class="sub">Ketuk angka PIN.</p>
    <div style="text-align:center;font-size:28px;letter-spacing:10px;min-height:40px;margin:10px 0">${"●".repeat(pin.length) || "&nbsp;"}</div>
    <p class="up" style="text-align:center;margin-bottom:8px;font-size:12px" ${err ? "" : "hidden"}>PIN salah. Coba lagi.</p>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="ghost" data-k="${n}" style="padding:14px;font-size:18px">${n}</button>`).join("")}
      <button type="button" class="ghost" data-k="del" style="padding:14px" aria-label="Hapus">⌫</button>
      <button type="button" class="ghost" data-k="0" style="padding:14px;font-size:18px">0</button>
      <button type="button" class="btn" data-k="ok">Masuk</button>
    </div>
    <div class="row"><button type="button" class="ghost" data-k="x">Batal</button></div>`;
  };
  d.onclick = (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    if (k === "x") return d.close();
    if (k === "del") pin = pin.slice(0, -1);
    else if (k === "ok") {
      if (pin === String(CONFIG.OWNER_PIN)) {
        S.owner = true;
        d.close();
        render();
        return;
      }
      pin = "";
      return draw(true);
    } else pin += k;
    draw();
  };
  draw();
  d.showModal();
};

function render() {
  renderNav();
  const v = $("#view");
  const ws = document.querySelector(".workspace");
  const isKasir = S.page === "kasir";
  $("#cartPanel").hidden = !isKasir;
  $("#searchWrap").style.visibility = isKasir ? "visible" : "hidden";
  ws.classList.toggle("no-cart", !isKasir);

  v.onclick = null;
  if (OWNER_PAGES.includes(S.page) && !S.owner) {
    v.innerHTML = '<div class="card lock">Halaman ini khusus Owner.</div>';
    return;
  }
  ({ kasir: pKasir, riwayat: pRiwayat, belanja: pBelanja, rekap: pRekap, menu: pMenu })[S.page](v);
  if (isKasir) bill();
}

/* ===== KASIR ===== */
const cartItems = () =>
  Object.entries(S.cart)
    .map(([id, q]) => {
      const m = S.menu.find((x) => String(x.id) === id);
      return m && { id, nama: m.nama, harga: Number(m.harga) || 0, kategori: m.kategori || inferKategori(m.nama), qty: q };
    })
    .filter(Boolean);
const cartTotal = () => cartItems().reduce((a, i) => a + i.harga * i.qty, 0);

let stokMode = false;
function pKasir(v) {
  const habisCount = S.menu.filter((m) => m.tersedia === false).length;
  const omzetHariIni = S.trx.filter((t) => dayKey(t.waktu) === today()).reduce((a, t) => a + (Number(t.total) || 0), 0);
  const filtered = S.menu.filter((m) => {
    const kat = m.kategori || inferKategori(m.nama);
    const matchCat = S.kategori === "Semua" || kat === S.kategori;
    const matchQ =
      !S.search ||
      String(m.nama || "")
        .toLowerCase()
        .includes(S.search);
    return matchCat && matchQ;
  });

  v.innerHTML = `
    <section class="hero-banner">
      <div class="hero-brand">
        <div class="hero-badge">KA</div>
        <div>
          <h1>Kantin Adelia</h1>
          <p>${stokMode ? "Mode atur stok: ketuk menu untuk ubah tersedia / habis" : "Pesan lauk & minuman harian • Siap saji"}</p>
        </div>
      </div>
      <div class="hero-metrics">
        <div class="hero-metric"><strong>${String(S.menu.length).padStart(2, "0")}</strong><span>Total Menu</span></div>
        <div class="hero-divider"></div>
        <div class="hero-metric"><strong>${String(habisCount).padStart(2, "0")}</strong><span>Stok Habis</span></div>
        <div class="hero-divider"></div>
        <div class="hero-metric"><strong>${rp(omzetHariIni)}</strong><span>Omzet Hari Ini</span></div>
      </div>
    </section>

    <div class="cat-row" id="catRow">
      ${CATEGORIES.map(
        (c) => `<button type="button" class="cat-card ${S.kategori === c ? "on" : ""}" data-cat="${esc(c)}">
          <span class="cat-ico">${CAT_ICONS[c] || "🍽️"}</span>
          <span>${esc(c)}</span>
        </button>`,
      ).join("")}
    </div>

    <div class="sec-head">
      <h2 class="sec-title">${esc(S.kategori === "Semua" ? "Daftar Menu" : S.kategori)}</h2>
      <button type="button" id="stok" class="tabs-btn ghost sm ${stokMode ? "on" : ""}" style="${stokMode ? "background:var(--amber);border-color:var(--amber)" : ""}">${stokMode ? "Selesai atur stok" : "Atur stok habis"}</button>
    </div>

    <div class="menu-grid ${stokMode ? "stok" : ""}">
      ${
        filtered
          .map((m) => {
            const ada = m.tersedia !== false;
            const picked = !!S.cart[String(m.id)] && ada;
            const kat = m.kategori || inferKategori(m.nama);
            return `<button type="button" class="dish-card ${ada ? "" : "habis"} ${picked ? "picked" : ""}" data-add="${m.id}" ${!ada && !stokMode ? "disabled" : ""}>
              <div class="dish-thumb">${guessIcon(m.nama, kat)}</div>
              <div class="dish-name">${esc(m.nama)}</div>
              <div class="dish-sub">${esc(kat)}</div>
              ${ada ? "" : `<span class="tag-habis">Habis</span>`}
              <div class="dish-foot">
                <span class="dish-price">${rp(m.harga)}</span>
                <span class="plus-btn" aria-hidden="true">+</span>
              </div>
            </button>`;
          })
          .join("") || '<p class="empty card" style="grid-column:1/-1">Menu tidak ditemukan.</p>'
      }
    </div>
  `;

  $("#catRow").onclick = (e) => {
    const btn = e.target.closest("[data-cat]");
    if (!btn) return;
    S.kategori = btn.dataset.cat;
    render();
  };

  $("#stok").onclick = () => {
    stokMode = !stokMode;
    render();
  };

  v.querySelector(".menu-grid").onclick = async (e) => {
    const b = e.target.closest("[data-add]");
    if (!b) return;
    const id = b.dataset.add;
    const m = S.menu.find((x) => String(x.id) === id);
    if (!m) return;
    if (stokMode) {
      try {
        await DB.update("menu", m.id, { tersedia: m.tersedia === false });
        S.menu = await DB.list("menu");
        delete S.cart[id];
        render();
      } catch {
        toast("Gagal mengubah status stok");
      }
      return;
    }
    S.cart[id] = (S.cart[id] || 0) + 1;
    render();
  };
}

function bill() {
  const it = cartItems();
  const tot = cartTotal();
  const count = it.reduce((a, i) => a + i.qty, 0);
  const qris = S.metode === "QRIS";
  $("#cartCount").textContent = count;

  $("#bill").innerHTML = `
    ${
      it
        .map(
          (i) => `<div class="line">
            <span class="line-ico">${guessIcon(i.nama, i.kategori)}</span>
            <span class="n"><b>${esc(i.nama)}</b><small>${rp(i.harga * i.qty)}</small></span>
            <span class="qty">
              <button type="button" data-q="${i.id}" data-d="-1" aria-label="Kurangi">−</button>
              <span>${i.qty}</span>
              <button type="button" data-q="${i.id}" data-d="1" aria-label="Tambah">+</button>
            </span>
          </div>`,
        )
        .join("") || '<p class="empty">Belum ada pesanan dipilih.</p>'
    }

    <div class="summary-box">
      <div class="sum-row"><span>Jumlah item</span><span>${count} porsi</span></div>
      <div class="sum-row"><span>Metode</span><span>${S.metode}</span></div>
      <div class="total"><span>Total</span><span>${rp(tot)}</span></div>
    </div>

    <div class="pay">
      <button type="button" data-m="Tunai" class="${!qris ? "on" : ""}">Tunai</button>
      <button type="button" data-m="QRIS" class="${qris ? "on" : ""}">QRIS</button>
    </div>

    ${
      qris
        ? `<div class="big">Nominal yang harus diketik pembeli<strong>${rp(tot)}</strong></div>`
        : `<label for="uang">Uang diterima</label><input id="uang" type="number" min="0" inputmode="numeric" placeholder="0"><p class="sub" id="kembali" style="margin:8px 0 0">Kembalian: Rp 0</p>`
    }

    <button type="button" class="btn" id="done" style="width:100%;margin-top:12px" ${tot ? "" : "disabled"}>Selesaikan transaksi</button>
  `;

  const b = $("#bill");
  b.onclick = (e) => {
    const q = e.target.dataset.q;
    const m = e.target.dataset.m;
    if (q) {
      S.cart[q] += +e.target.dataset.d;
      if (S.cart[q] <= 0) delete S.cart[q];
      render();
    }
    if (m) {
      S.metode = m;
      bill();
    }
  };

  if (!qris) {
    $("#uang").oninput = (e) => ($("#kembali").textContent = "Kembalian: " + rp(Math.max(0, Number(e.target.value) - tot)));
  }

  $("#done").onclick = async () => {
    const bayar = qris ? tot : Number($("#uang").value);
    if (bayar < tot) return toast("Uang diterima kurang dari total");
    const row = {
      waktu: new Date().toISOString(),
      items: it.map(({ nama, harga, qty }) => ({ nama, harga, qty })),
      total: tot,
      metode: S.metode,
      bayar,
      kembali: bayar - tot,
    };
    try {
      await DB.add("transaksi", row);
      S.trx = await DB.list("transaksi");
      S.cart = {};
      struk(row);
      render();
    } catch {
      toast("Gagal menyimpan transaksi");
    }
  };
}

function struk(t) {
  const d = $("#dlg");
  d.innerHTML = `<div class="struk"><h2 style="font-family:inherit">Kantin Adelia</h2><small>${new Date(t.waktu).toLocaleString("id-ID")}</small>
  ${t.items.map((i) => `<div class="line"><span class="n">${esc(i.nama)} ×${i.qty}</span>${rp(i.harga * i.qty)}</div>`).join("")}
  <div class="total"><span>Total</span><span>${rp(t.total)}</span></div>
  <div>${t.metode} · Bayar ${rp(t.bayar)} · Kembali ${rp(t.kembali)}</div></div>
  <div class="row"><button type="button" class="btn" id="x">Transaksi baru</button></div>`;
  d.showModal();
  $("#x").onclick = () => d.close();
}

/* ===== RIWAYAT ===== */
function pRiwayat(v) {
  const list = S.trx.filter((t) => S.owner || dayKey(t.waktu) === today()).sort((a, b) => String(b.waktu).localeCompare(String(a.waktu)));
  v.innerHTML = `<div class="page-top"><h1>Riwayat transaksi</h1><p class="sub">${S.owner ? "Semua transaksi." : "Transaksi hari ini."}</p></div>
  <div class="wrap"><table><tr><th>Waktu</th><th>Pesanan</th><th>Metode</th><th class="r">Total</th></tr>
  ${
    list
      .map(
        (t) =>
          `<tr><td>${new Date(t.waktu).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</td><td>${(Array.isArray(t.items) ? t.items : [])
            .map((i) => esc(i.nama) + " ×" + i.qty)
            .join(", ")}</td><td>${esc(t.metode)}</td><td class="r">${rp(t.total)}</td></tr>`,
      )
      .join("") || '<tr><td colspan="4" class="empty">Belum ada transaksi.</td></tr>'
  }</table></div>`;
}

/* ===== BELANJA BAHAN (Owner) ===== */
function pBelanja(v) {
  const rows = [...S.belanja].sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)) || Number(b.id) - Number(a.id));
  const last = {};
  [...S.belanja]
    .sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)))
    .forEach((b) => {
      const k = String(b.bahan || "").toLowerCase();
      (last[k] = last[k] || []).push(Number(b.harga_satuan) || 0);
    });
  v.innerHTML = `<div class="page-top"><h1>Belanja bahan</h1><p class="sub">Catat pembelian ke pasar. Perubahan harga beli ikut terpantau.</p></div>
  <form class="form card" id="f"><div><label for="tg">Tanggal</label><input id="tg" type="date" value="${today()}" required></div>
  <div><label for="bh">Bahan</label><input id="bh" list="bl" required placeholder="mis. Beras"><datalist id="bl">${[...new Set(S.belanja.map((b) => b.bahan))].map((b) => `<option value="${esc(b)}">`).join("")}</datalist></div>
  <div><label for="qt">Jumlah</label><input id="qt" type="number" step="any" min="0" required></div>
  <div><label for="sn">Satuan</label><select id="sn"><option>kg</option><option>liter</option><option>butir</option><option>ikat</option><option>pcs</option></select></div>
  <div><label for="hs">Harga per satuan</label><input id="hs" type="number" min="0" required></div>
  <button type="submit" class="btn">Simpan belanja</button></form>
  <div class="wrap"><table><tr><th>Tanggal</th><th>Bahan</th><th>Jumlah</th><th class="r">Harga/satuan</th><th>Perubahan</th><th class="r">Total</th><th></th></tr>
  ${
    rows
      .map((b) => {
        const h = last[String(b.bahan || "").toLowerCase()] || [];
        const hs = Number(b.harga_satuan) || 0;
        const i = h.lastIndexOf(hs);
        const p = i > 0 ? h[i - 1] : null;
        const ch = p ? ((hs - p) / p) * 100 : null;
        return `<tr><td>${esc(b.tanggal)}</td><td>${esc(b.bahan)}</td><td>${esc(b.qty)} ${esc(b.satuan)}</td><td class="r">${rp(hs)}</td><td>${
          ch === null || ch === 0 ? "–" : `<span class="${ch > 0 ? "up" : "down"}">${ch > 0 ? "▲" : "▼"} ${Math.abs(ch).toFixed(1)}%</span>`
        }</td><td class="r">${rp(b.total)}</td><td><button type="button" class="ghost danger" data-del="${b.id}">Hapus</button></td></tr>`;
      })
      .join("") || '<tr><td colspan="7" class="empty">Belum ada catatan belanja.</td></tr>'
  }</table></div>`;
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    const qty = Number($("#qt").value);
    const hs = Number($("#hs").value);
    try {
      await DB.add("belanja", { tanggal: $("#tg").value, bahan: $("#bh").value.trim(), qty, satuan: $("#sn").value, harga_satuan: hs, total: qty * hs });
      S.belanja = await DB.list("belanja");
      toast("Belanja tersimpan");
      render();
    } catch {
      toast("Gagal menyimpan belanja");
    }
  };
  v.onclick = async (e) => {
    const id = e.target.dataset.del;
    const row = S.belanja.find((x) => String(x.id) === id);
    if (id && row && confirm("Hapus catatan ini?")) {
      try {
        await DB.del("belanja", row.id);
        S.belanja = await DB.list("belanja");
        render();
      } catch {
        toast("Gagal menghapus catatan");
      }
    }
  };
}

/* ===== REKAP (Owner) ===== */
function pRekap(v) {
  const n = S.range;
  const days = [...Array(n)].map((_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (n - 1 - i));
    return dayKey(d);
  });
  const jual = days.map((k) => S.trx.filter((t) => dayKey(t.waktu) === k).reduce((a, t) => a + (Number(t.total) || 0), 0));
  const beli = days.map((k) => S.belanja.filter((b) => b.tanggal === k).reduce((a, b) => a + (Number(b.total) || 0), 0));
  const J = jual.reduce((a, b) => a + b, 0);
  const B = beli.reduce((a, b) => a + b, 0);
  const L = J - B;
  const mx = Math.max(...jual, 1);
  const cnt = S.trx.filter((t) => days.includes(dayKey(t.waktu))).length;

  v.innerHTML = `<div class="page-top"><h1>Rekap &amp; laba/rugi</h1><p class="sub">Dihitung otomatis dari transaksi kasir dan catatan belanja.</p></div>
  <div class="tabs">${[
    [1, "Hari ini"],
    [7, "7 hari"],
    [30, "30 hari"],
  ]
    .map(([r, l]) => `<button type="button" data-r="${r}" class="${n === r ? "on" : ""}">${l}</button>`)
    .join("")}</div>
  <div class="stats">
    <div class="card stat"><small>Pemasukan</small><strong>${rp(J)}</strong></div>
    <div class="card stat"><small>Belanja bahan</small><strong>${rp(B)}</strong></div>
    <div class="card stat"><small>${L >= 0 ? "Perkiraan laba" : "Perkiraan rugi"}</small><strong class="${L >= 0 ? "down" : "up"}">${rp(Math.abs(L))}</strong></div>
    <div class="card stat"><small>Jumlah transaksi</small><strong>${cnt}</strong></div>
  </div>
  ${
    n <= 30 && n > 1
      ? `<div class="card"><b>Pemasukan per hari</b><div class="bars">${days
          .map((k, i) => `<div class="bar" title="${k}: ${rp(jual[i])}"><i style="height:${(jual[i] / mx) * 100}%"></i>${n <= 7 ? k.slice(8) : ""}</div>`)
          .join("")}</div></div>`
      : ""
  }
  <div class="row" style="justify-content:flex-start"><button type="button" class="ghost" id="csv">Unduh CSV transaksi</button></div>`;

  v.onclick = (e) => {
    if (e.target.dataset.r) {
      S.range = Number(e.target.dataset.r);
      render();
    }
  };
  $("#csv").onclick = () => {
    const c = "waktu,metode,total,pesanan\n" + S.trx.map((t) => [t.waktu, t.metode, t.total, '"' + (Array.isArray(t.items) ? t.items : []).map((i) => i.nama + " x" + i.qty).join("; ") + '"'].join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([c], { type: "text/csv" }));
    a.download = "transaksi-kantin-adelia.csv";
    a.click();
  };
}

/* ===== KELOLA MENU (Owner) ===== */
function pMenu(v) {
  v.innerHTML = `<div class="page-top"><h1>Kelola menu</h1><p class="sub">Tambah lauk, atur kategori &amp; harga, dan tandai menu yang habis.</p></div>
  <form class="form card" id="f">
    <div><label for="nm">Nama menu</label><input id="nm" required></div>
    <div><label for="kt">Kategori</label><select id="kt"><option>Nasi &amp; Lauk</option><option>Sayur &amp; Gorengan</option><option>Minuman</option></select></div>
    <div><label for="hg">Harga</label><input id="hg" type="number" min="0" required></div>
    <button type="submit" class="btn">Tambah menu</button>
  </form>
  <div class="wrap"><table><tr><th>Menu</th><th>Kategori</th><th class="r">Harga</th><th>Status</th><th></th></tr>${S.menu
    .map((m) => {
      const ada = m.tersedia !== false;
      return `<tr><td>${esc(m.nama)}</td><td>${esc(m.kategori || inferKategori(m.nama))}</td><td class="r">${rp(m.harga)}</td><td><button type="button" class="ghost" data-tog="${m.id}">${
        ada ? "Tersedia" : '<span class="up">Habis</span>'
      }</button></td><td><button type="button" class="ghost danger" data-del="${m.id}">Hapus</button></td></tr>`;
    })
    .join("")}</table></div>`;

  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await DB.add("menu", { nama: $("#nm").value.trim(), kategori: $("#kt").value, harga: Number($("#hg").value), tersedia: true });
      S.menu = await DB.list("menu");
      render();
    } catch {
      toast("Gagal menambah menu");
    }
  };

  v.onclick = async (e) => {
    const t = e.target.closest("[data-tog]");
    const d = e.target.dataset.del;
    if (t) {
      const idStr = t.dataset.tog;
      const m = S.menu.find((x) => String(x.id) === idStr);
      if (!m) return;
      try {
        await DB.update("menu", m.id, { tersedia: m.tersedia === false });
        delete S.cart[idStr];
        S.menu = await DB.list("menu");
        render();
      } catch {
        toast("Gagal mengubah status menu");
      }
    } else if (d) {
      const m = S.menu.find((x) => String(x.id) === d);
      if (!m) return;
      try {
        await DB.del("menu", m.id);
        S.menu = await DB.list("menu");
        delete S.cart[d];
        render();
      } catch {
        toast("Gagal menghapus menu");
      }
    }
  };
}

/* ===== MULAI ===== */
load().then(render);
if (remote)
  setInterval(async () => {
    if (!$("#dlg").open && !document.activeElement.matches("input,select")) {
      await load();
      if (S.page !== "kasir") render();
    }
  }, CONFIG.POLL_MS);
