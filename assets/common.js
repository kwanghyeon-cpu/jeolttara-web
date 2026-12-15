// 지도 페이지와 사찰 페이지가 함께 쓰는 것: 다녀온 사찰 기록, 지도 스타일, 지도 표지, 글자 도우미.
/* global maplibregl */
const JT = window.JT || {};

/** 다녀온 사찰 기록. 이 브라우저에만 저장하고 어디에도 보내지 않는다. */
const Visited = {
  KEY: "jeolttara.visited",
  all() {
    try { return new Set(JSON.parse(localStorage.getItem(this.KEY) || "[]")); } catch { return new Set(); }
  },
  has(id) { return this.all().has(id); },
  toggle(id) {
    const s = this.all();
    if (s.has(id)) s.delete(id); else s.add(id);
    try { localStorage.setItem(this.KEY, JSON.stringify([...s])); } catch { /* 저장 못 하면 이번 화면에서만 */ }
    return s.has(id);
  },
};

/** 대체 지도(앱의 data/MapSource.kt와 같다): 키 없는 OpenFreeMap. MapTiler가 403·429를 돌려주면 6시간 동안 이것을 쓴다. */
const FALLBACK_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const MAPTILER_BLOCK_KEY = "jeolttara.maptilerBlockedUntil";
const MAPTILER_BLOCK_MS = 6 * 60 * 60 * 1000;
const mapTilerBlocked = () => { try { return Date.now() < +(localStorage.getItem(MAPTILER_BLOCK_KEY) || 0); } catch { return false; } };
const usingFallback = () => !JT.key || mapTilerBlocked();

/** 앱(ui/TempleMap.kt)과 같은 MapTiler 아웃도어 지도. 사찰 표지가 잘 보이도록 늘 밝은 지도를 쓴다. 막혔으면 대체 지도. */
const styleUrl = () => usingFallback() ? FALLBACK_STYLE : `https://api.maptiler.com/maps/outdoor-v2/style.json?key=${JT.key}`;

/** 묶음 숫자 글꼴: 스타일이 가진 글꼴만(OpenFreeMap은 Noto Sans만 있다). */
const boldFont = () => usingFallback() ? ["Noto Sans Bold"] : ["Roboto Bold", "Noto Sans Bold"];

/** MapTiler가 막혔다고(403 키·출처 거부, 429 사용량 초과) 답하면 기록하고 한 번 새로 고쳐 대체 지도로 연다. */
function watchMapTiler(map) {
  map.on("error", (e) => {
    const err = e && e.error;
    if (usingFallback() || !err || ![403, 429].includes(err.status) || !/maptiler\.com/.test(err.url || "")) return;
    try { localStorage.setItem(MAPTILER_BLOCK_KEY, String(Date.now() + MAPTILER_BLOCK_MS)); } catch { return; }
    location.reload();
  });
}

/** 코스 선 색(앱의 TrailColors와 같다). */
const TRAIL_COLORS = ["#A67C3D", "#3F5A73", "#9A5640", "#55745F"];

/** 핀 끝이 아이콘 높이의 몇 % 지점인지(앱의 PIN_TIP과 같다). */
const PIN_TIP = 0.942;
const PIN_H = 36;

/** 화면 글자(tools/build-web.mjs의 WORDS.<언어>.client). {n} 같은 자리를 채운다. */
function T(key, vars = {}) {
  const s = (JT.t && JT.t[key]) || key;
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}

/** 지명 언어: 한국어판은 name:ko, 영어판은 name:en(없으면 name:latin). 둘 다 없으면 원래 이름. 앱의 TempleMap.mapLabels와 같다. */
function useKoreanLabels(map) {
  const fields = JT.lang === "en" ? ["name:en", "name:latin"] : ["name:ko"];
  const expr = ["coalesce", ...fields.map((f) => ["get", f]), ["get", "name"]];
  for (const layer of map.getStyle().layers) {
    if (layer.type !== "symbol") continue;
    const tf = map.getLayoutProperty(layer.id, "text-field");
    if (!tf) continue;
    const s = JSON.stringify(tf);
    if (/name/.test(s)) map.setLayoutProperty(layer.id, "text-field", expr);
  }
}

/** 지도 표지(연꽃 핀) 세 가지를 지도에 올린다. 이름에 jt- 를 붙여 MapTiler 아이콘과 겹치지 않게 한다. */
async function addPinImages(map) {
  const load = (name) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = `${JT.root}assets/${name}.svg`;
  });
  const [pin, curated, visited] = await Promise.all([load("pin"), load("pin-curated"), load("pin-visited")]);
  map.addImage("jt-pin", pin, { pixelRatio: 2 });
  map.addImage("jt-pin-curated", curated, { pixelRatio: 2 });
  map.addImage("jt-pin-visited", visited, { pixelRatio: 2 });
}

/** 핀 끝이 사찰 위치를 가리키도록 아래로 내리는 양(아이콘 픽셀). */
const PIN_OFFSET = [0, +(PIN_H * (1 - PIN_TIP)).toFixed(2)];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
