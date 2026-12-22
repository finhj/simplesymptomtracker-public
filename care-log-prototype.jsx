import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Plus, Lock, Search, X, ChevronLeft, Check, Trash2, FileText, Copy } from "lucide-react";

const STORAGE_KEY = "care-log-vault-v1";
const PBKDF2_ITERATIONS = 300000;
const MAX_TRACKERS = 20; // Personal build â the real free-tier cap (3) only matters once there's an actual entitlement system with other users to enforce it against.
const MAX_MEDICATIONS = 15;

// Canonical storage is always Celsius; display converts at the edges.
// Verified against CDC / Harvard Health / Cleveland Clinic / AAP-aligned study â see verified-facts-log.md
const FEVER_C = 38.0;        // 100.4Â°F
const LOW_GRADE_C = 37.5;    // 99.5Â°F â corrected from an earlier unverified 99Â°F
const ELEVATED_C = 37.17;    // 98.9Â°F â user's explicit choice, below the 99.1Â°F literature value (which itself sat within genuine source disagreement â see verified-facts-log.md)

function cToF(c) { return (c * 9) / 5 + 32; }
function fToC(f) { return ((f - 32) * 5) / 9; }
function displayTemp(celsius, system) {
  return system === "imperial" ? cToF(celsius) : celsius;
}
function toCelsius(value, system) {
  return system === "imperial" ? fToC(value) : value;
}
function tempUnitLabel(system) { return system === "imperial" ? "Â°F" : "Â°C"; }

const ink = "#232320";
const inkSoft = "#7A7362";
const paper = "#F7F4EE";
const paperDark = "#EFEAE0";
const card = "#FFFDF9";
const border = "#DDD6C7";
const teal = "#2F6F68";
const elevatedYellow = "#B8952E";
const elevatedYellowSoft = "#F3EACB";
const lowGradeOrange = "#D96A2B";
const lowGradeOrangeSoft = "#F6DCC8";
const tealSoft = "#DCEAE7";
const amber = "#D98B3F";
const amberSoft = "#F5E3CB";
const red = "#C1443C";
const redSoft = "#F3DBD8";
const blue = "#4F6C8C";

// ---------- Templates (static, ships in the app, no network dependency) ----------
const TEMPLATES = [
  {
    id: "cold-flu",
    label: "Cold / Flu",
    category: ["Common Illnesses"],
    searchTerms: ["cough", "runny nose", "sore throat", "flu", "cold", "congestion"],
    description: "Temperature, cough, sore throat, congestion",
    trackers: [
      { name: "Temperature", type: "temperature", unit: "Â°F" },
      { name: "Cough", type: "scale", scaleMax: 5 },
      { name: "Sore throat", type: "scale", scaleMax: 5 },
      { name: "Congestion", type: "scale", scaleMax: 5 },
    ],
  },
  {
    id: "stomach-bug",
    label: "Stomach bug",
    category: ["Common Illnesses"],
    searchTerms: ["vomit", "throw up", "nausea", "diarrhea", "stomach"],
    description: "Nausea, vomiting, diarrhea, appetite",
    trackers: [
      { name: "Nausea", type: "scale", scaleMax: 5 },
      { name: "Vomiting", type: "boolean" },
      { name: "Diarrhea", type: "boolean" },
      { name: "Appetite", type: "scale", scaleMax: 5 },
    ],
  },
  {
    id: "migraine",
    label: "Migraine",
    category: ["Common Illnesses"],
    searchTerms: ["headache", "migraine", "light sensitivity", "aura"],
    description: "Headache severity, light sensitivity, nausea",
    trackers: [
      { name: "Headache", type: "scale", scaleMax: 5 },
      { name: "Light sensitivity", type: "boolean" },
      { name: "Nausea", type: "scale", scaleMax: 5 },
    ],
  },
  {
    id: "allergic-reaction",
    label: "Allergic reaction",
    category: ["Common Illnesses"],
    searchTerms: ["rash", "hives", "itchy", "swelling", "allergy"],
    description: "Rash/hives, swelling, itchiness",
    trackers: [
      { name: "Rash / hives", type: "boolean" },
      { name: "Swelling", type: "scale", scaleMax: 5 },
      { name: "Itchiness", type: "scale", scaleMax: 5 },
    ],
  },
  {
    id: "ear-infection",
    label: "Ear infection",
    category: ["Common Illnesses"],
    searchTerms: ["ear pain", "earache", "ear infection"],
    description: "Ear pain, temperature, fussiness",
    trackers: [
      { name: "Ear pain", type: "scale", scaleMax: 5 },
      { name: "Temperature", type: "temperature", unit: "Â°F" },
      { name: "Fussiness", type: "scale", scaleMax: 5 },
    ],
  },
  {
    id: "post-procedure",
    label: "Recovering from a procedure",
    category: ["Common Illnesses"],
    searchTerms: ["surgery", "recovery", "incision", "pain", "procedure"],
    description: "Pain level, incision site, temperature",
    trackers: [
      { name: "Pain", type: "scale", scaleMax: 5 },
      { name: "Incision looks okay", type: "boolean" },
      { name: "Temperature", type: "temperature", unit: "Â°F" },
    ],
  },
  {
    id: "multiple-sclerosis",
    label: "Multiple Sclerosis",
    // Genuinely has both physical and cognitive/emotional symptoms â tagged under
    // both categories rather than forced into one, per the multi-category decision.
    category: ["Physical Health & Illnesses", "Mental Health & Illnesses"],
    searchTerms: ["ms", "multiple sclerosis", "fatigue", "relapse", "flare", "numbness", "spasticity"],
    description: "Fatigue, mobility, cognitive fog, and more â verified against National MS Society, MS Society UK, and NINDS",
    trackers: [
      // Core three first, so they're what auto-preselects on the free tier â
      // the most prevalent symptoms per every source checked.
      { name: "Fatigue", type: "scale", scaleMax: 5 },
      { name: "Mobility / balance", type: "scale", scaleMax: 5 },
      { name: "Cognitive fog", type: "scale", scaleMax: 5 },
      // Common, well-documented.
      { name: "Pain", type: "scale", scaleMax: 5 },
      { name: "Spasticity / muscle stiffness", type: "scale", scaleMax: 5 },
      { name: "Bladder symptoms", type: "scale", scaleMax: 5 },
      { name: "Bowel symptoms", type: "scale", scaleMax: 5 },
      { name: "Vision problems", type: "boolean" }, // often episodic rather than a steady daily severity
      { name: "Sleep quality", type: "scale", scaleMax: 5 },
      { name: "Falls", type: "number" }, // count per day â frequency matters more than yes/no
      // Depression: a plain 0-10 self-report scale for now, not a scored clinical
      // instrument â PHQ-9 (public domain, cleared) or a licensed Goldberg
      // adaptation could replace this later via the questionnaire tracker type,
      // but this needs nothing pending on licensing and works today.
      { name: "Depression", type: "scale", scaleMax: 10 },
      // Less common, still worth offering.
      { name: "Dizziness / vertigo", type: "boolean" },
      { name: "Tremor", type: "boolean" },
      { name: "Speech difficulty", type: "boolean" },
      { name: "Swallowing difficulty", type: "boolean" },
    ],
  },
];

// Display order for browse-view category headers. A template can belong to more
// than one category and will render under each â category is a discovery aid, not
// an exclusive clinical classification.
const CATEGORY_ORDER = ["Common Illnesses", "Physical Health & Illnesses", "Mental Health & Illnesses"];

// ---------- Questionnaire tracker type ----------
// Generic infrastructure for score-based, multi-question clinical instruments
// (PHQ-9, GAD-7, a licensed Goldberg adaptation, etc.). No real instrument content
// lives here yet â PHQ-9/GAD-7 are licensing-cleared but not yet built in, and the
// Goldberg adaptation is still blocked on an unresolved licensing question (see
// licensing-log.md). Nothing with licenseStatus "needs-review" is selectable â
// that's enforced in code below, not just written down as a policy.
//
// The one entry here is a deliberately generic placeholder: entirely original text,
// not resembling any real instrument, included only so this mechanism is actually
// testable rather than dormant and invisible. Replace/remove once real content ships.
const QUESTIONNAIRES = [
  {
    id: "example-checkin",
    name: "Example Check-In (test placeholder â not a real clinical instrument)",
    description: "Demonstration only. Swap for a real, licensed instrument before this is meant for real use.",
    licenseStatus: "original-work", // genuinely original placeholder text, not derived from any real instrument
    attribution: "Placeholder content for testing the questionnaire mechanism only.",
    questions: [
      { id: "q1", text: "Example question one", isSafetyCritical: false },
      { id: "q2", text: "Example question two", isSafetyCritical: false },
      { id: "q3", text: "Example question three", isSafetyCritical: false },
    ],
    scale: { min: 0, max: 3, labels: ["Not at all", "Several days", "More than half the days", "Nearly every day"] },
    bands: [
      { min: 0, max: 2, label: "Minimal" },
      { min: 3, max: 5, label: "Mild" },
      { min: 6, max: 7, label: "Moderate" },
      { min: 8, max: 9, label: "Elevated" },
    ],
  },
];

const availableQuestionnaires = QUESTIONNAIRES.filter((q) => q.licenseStatus !== "needs-review");

function questionnaireMaxScore(q) {
  return q.questions.length * q.scale.max;
}

function scoreQuestionnaire(questionnaire, responses) {
  const score = Object.values(responses).reduce((sum, v) => sum + v, 0);
  const band = (questionnaire.bands.find((b) => score >= b.min && score <= b.max) || {}).label || "";
  return { score, band };
}

// ---------- Crypto helpers ----------
function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function b64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
async function deriveKey(passcode, saltB64, iterations) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(passcode), { name: "PBKDF2" }, false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: b64ToBuf(saltB64), iterations, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
async function encryptJSON(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder();
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: bufToB64(iv), ciphertext: bufToB64(ciphertext) };
}
async function decryptJSON(key, ivB64, ciphertextB64) {
  const iv = new Uint8Array(b64ToBuf(ivB64));
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, b64ToBuf(ciphertextB64));
  return JSON.parse(new TextDecoder().decode(plainBuf));
}
function uid() {
  return Math.random().toString(36).slice(2, 10);
}
function fmtTime(iso) {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function fmtTimeShort(iso) {
  return new Date(iso).toLocaleString(undefined, { hour: "numeric", minute: "2-digit" });
}
function nowForInput() {
  return isoToLocalInput(new Date().toISOString());
}
function isoToLocalInput(iso) {
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 16);
}
// Groups meds that display at the same minute (e.g. two given together) into one
// row instead of repeating the timestamp â "3:15 PM â Ibuprofen 200mg, Tylenol 500mg"
// rather than two separate lines. Grouping by the *displayed* time (not raw timestamp)
// means it works even if the two were logged a few seconds apart in separate taps.
function groupMedsByDisplayTime(sortedMeds) {
  const groups = [];
  for (const m of sortedMeds) {
    const label = fmtTime(m.timestamp);
    const last = groups[groups.length - 1];
    if (last && last.label === label) {
      last.items.push(m);
    } else {
      groups.push({ label, items: [m] });
    }
  }
  return groups;
}
function medLabel(m) {
  return m.name + (m.dose ? ` ${m.dose}` : "");
}
// Deterministic color per medication name â same drug always gets the same color,
// across sessions and re-renders, without needing to track any assignment order.
const MED_COLOR_PALETTE = ["#2563EB", "#9333EA", "#D97706", "#16A34A", "#DB2777", "#4F46E5", "#0D9488", "#EA580C", "#C026D3", "#65A30D"];
function medColorForName(name) {
  const key = (name || "").trim().toLowerCase();
  // FNV-1a â the previous simple polynomial hash (hash*31+char) distributes poorly
  // when reduced with a small modulus like the palette length, since 31 â¡ -1 (mod 8)
  // makes the low bits cycle instead of spreading out â that's what caused the
  // reported collisions (three different drugs landing on the same color).
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return MED_COLOR_PALETTE[hash % MED_COLOR_PALETTE.length];
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------- Lightweight sparkline (no chart library â fast load) ----------
function Sparkline({ points, kind, unitSystem, scaleMax, meds, treatments, flaggedPeriods, domain, onViewChange }) {
  const svgRef = useRef(null);
  const gestureRef = useRef(null);
  const [showMedList, setShowMedList] = useState(false);
  const [showMedMarkers, setShowMedMarkers] = useState(true);
  const width = 260, height = 100, pad = 8;
  const chartLeft = 34; // reserve space for axis labels
  const plotWidth = width - chartLeft;
  if (!points || points.length === 0) {
    return <div style={{ fontSize: 12, color: inkSoft, padding: "18px 0" }}>No readings yet</div>;
  }
  const display = kind === "temperature" ? points.map((p) => ({ t: p.t, v: displayTemp(p.v, unitSystem) })) : points;
  let minY, maxY;
  if (kind === "temperature") {
    minY = unitSystem === "imperial" ? 95 : 35;
    maxY = unitSystem === "imperial" ? 106 : 41;
  } else if (kind === "number") {
    // No fixed range for a general numeric tracker (unlike severity's fixed 0-max) â
    // scale to the actual logged values, with padding so the line isn't pinned to the edges.
    const vals = points.map((p) => p.v);
    const dataMin = Math.min(...vals);
    const dataMax = Math.max(...vals);
    const rangePad = Math.max((dataMax - dataMin) * 0.15, 1);
    minY = dataMin - rangePad;
    maxY = dataMax + rangePad;
  } else {
    minY = 0;
    maxY = scaleMax || 5;
  }
  const feverLine = kind === "temperature" ? displayTemp(FEVER_C, unitSystem) : null;
  const lowGradeLine = kind === "temperature" ? displayTemp(LOW_GRADE_C, unitSystem) : null;
  const elevatedLine = kind === "temperature" ? displayTemp(ELEVATED_C, unitSystem) : null;
  const unit = kind === "temperature" ? tempUnitLabel(unitSystem) : "";
  const xs = display.map((p) => p.t);
  // Prefer the shared domain (same timeline across every tracker + med chart) â fall
  // back to this chart's own data only if no shared domain was supplied.
  const minX = domain ? domain.minX : Math.min(...xs);
  const maxX = domain ? domain.maxX : Math.max(...xs);
  const scaleX = (t) => ((t - minX) / (maxX - minX || 1)) * (plotWidth - pad * 2) + pad + chartLeft;
  const scaleY = (v) => height - pad - ((v - minY) / (maxY - minY)) * (height - pad * 2);
  const d = display.map((p, i) => `${i === 0 ? "M" : "L"} ${scaleX(p.t).toFixed(1)} ${scaleY(p.v).toFixed(1)}`).join(" ");
  const last = display[display.length - 1];
  const axisLabelStyle = { fontSize: 9, fill: inkSoft, fontFamily: "-apple-system, sans-serif" };
  const span = maxX - minX;

  // Flagged periods (relapses, flares, etc.) that overlap this chart's visible range,
  // rendered as a shaded background band spanning their date range. An open-ended
  // period (no end date yet) is drawn out to the right edge of the visible chart.
  const flaggedPeriodBands = (flaggedPeriods || [])
    .map((p) => {
      const startT = new Date(p.startDate + "T00:00:00").getTime();
      const endT = p.endDate ? new Date(p.endDate + "T23:59:59").getTime() : maxX;
      return { ...p, startT, endT };
    })
    .filter((p) => p.endT >= minX && p.startT <= maxX)
    .map((p) => ({
      ...p,
      x1: scaleX(Math.max(p.startT, minX)),
      x2: scaleX(Math.min(p.endT, maxX)),
    }));

  function fmtAxisTime(t) {
    const dt = new Date(t);
    return span <= 48 * 3600 * 1000
      ? dt.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
      : dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  // Midnight (local time) boundaries within the visible range, so a new day is
  // visually obvious on a multi-day chart. Capped â past a certain point the lines
  // would sit close enough together to be visual noise rather than a useful cue,
  // so this quietly steps back to relying on the start/end axis labels instead.
  const MAX_DAY_LINES = 10;
  const dayBoundaries = [];
  {
    const firstMidnight = new Date(minX);
    firstMidnight.setHours(24, 0, 0, 0); // the *next* midnight after minX, not minX's own day
    for (let t = firstMidnight.getTime(); t < maxX; t += 24 * 3600 * 1000) {
      dayBoundaries.push(t);
      if (dayBoundaries.length > MAX_DAY_LINES) break;
    }
  }
  const showDayLines = dayBoundaries.length > 0 && dayBoundaries.length <= MAX_DAY_LINES;
  // Alternating background shading between days â every other day segment (using
  // the same boundaries as the dotted lines) gets a faint neutral tint, giving a
  // "zebra stripe" rhythm across the timeline without needing any text labels.
  const daySegments = showDayLines
    ? [minX, ...dayBoundaries, maxX].slice(0, -1).map((t, i, arr) => ({
        x1: scaleX(t),
        x2: scaleX(i + 1 < arr.length ? arr[i + 1] : maxX),
        shaded: i % 2 === 1,
      }))
    : [];

  // ---------- Pinch-to-zoom / drag-to-pan ----------
  // Uses refs (not state) to track an in-progress gesture so intermediate touchmove
  // events don't each trigger a full re-render â only the resulting domain change does,
  // via onViewChange, which is owned by the parent so every chart stays in sync.
  function touchDistance(t0, t1) {
    const dx = t0.clientX - t1.clientX;
    const dy = t0.clientY - t1.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function handleTouchStart(e) {
    if (!onViewChange || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (e.touches.length === 2) {
      const [t0, t1] = e.touches;
      gestureRef.current = {
        mode: "pinch", rect, startMinX: minX, startMaxX: maxX,
        startDist: touchDistance(t0, t1),
        centerClientX: (t0.clientX + t1.clientX) / 2,
      };
    } else if (e.touches.length === 1) {
      gestureRef.current = { mode: "pan", rect, startMinX: minX, startMaxX: maxX, startClientX: e.touches[0].clientX };
    }
  }
  function handleTouchMove(e) {
    const g = gestureRef.current;
    if (!g || !onViewChange) return;
    try { e.preventDefault(); } catch (_) {}
    const cssScale = g.rect.width / width || 1;
    const span = g.startMaxX - g.startMinX;
    if (g.mode === "pan" && e.touches.length === 1) {
      const dxLogical = (e.touches[0].clientX - g.startClientX) / cssScale;
      const pxToTime = span / plotWidth;
      const shift = -dxLogical * pxToTime;
      onViewChange({ minX: g.startMinX + shift, maxX: g.startMaxX + shift });
    } else if (g.mode === "pinch" && e.touches.length === 2) {
      const [t0, t1] = e.touches;
      const dist = touchDistance(t0, t1);
      const ratio = Math.max(dist / (g.startDist || 1), 0.05);
      const newSpan = span / ratio;
      const anchorLogicalX = (g.centerClientX - g.rect.left) / cssScale;
      const anchorFraction = Math.min(Math.max((anchorLogicalX - chartLeft) / plotWidth, 0), 1);
      const anchorTime = g.startMinX + anchorFraction * span;
      const newMin = anchorTime - anchorFraction * newSpan;
      onViewChange({ minX: newMin, maxX: newMin + newSpan });
    }
  }
  function handleTouchEnd() {
    gestureRef.current = null;
  }

  // Medications logged within this chart's visible time range, shown as a bullet
  // with a diagonal label rising from it. Grouped by displayed minute first (same
  // grouping used in the medication list) so two meds given together produce one
  // combined label instead of two overlapping ones. Markers that still land close
  // together in pixel space (different times, similar chart position) get staggered
  // vertically so their diagonal lines don't run through each other.
  const medSpan = Math.max(maxX - minX, 1);
  const medPad = medSpan * 0.05;
  // Medications and treatments share one timeline of "clinical events" â same
  // positioning, staggering, and per-name coloring, distinguished only by marker
  // shape (diamond vs. circle) since they're conceptually the same shape of thing
  // (something administered at a point in time), just self-taken vs. clinic-given.
  const medsInRange = [
    ...(meds || []).map((m) => ({ ...m, itemKind: "medication" })),
    ...(treatments || []).map((t) => ({ ...t, itemKind: "treatment" })),
  ]
    .map((m) => ({ ...m, t: new Date(m.timestamp).getTime() }))
    .filter((m) => m.t >= minX - medPad && m.t <= maxX + medPad)
    .sort((a, b) => a.t - b.t);
  // Chart markers: one marker per individual dose/session, never merged â two things
  // taken together are still two separate events and get two separate, differently-
  // colored markers, even though they're staggered close together for visibility. The
  // grouped/combined version (chartMedGroups below) is only used for the readable
  // tap-to-expand list, where combining same-time events onto one line is purely a
  // display convenience, not a change to the underlying data.
  const chartMedGroups = groupMedsByDisplayTime(medsInRange).map((g) => ({
    label: g.items.map(medLabel).join(", "),
    t: g.items[0].t,
    id: g.items[0].id,
  }));
  // Medication/treatment markers get their own row below the plot, not inside the
  // temperature/value range â this keeps them visually distinct from real data
  // points regardless of how low a reading happens to be.
  const MED_ROW_GAP = 10;
  const medBaseY = height + MED_ROW_GAP;
  const MIN_MARKER_GAP_PX = 14;
  let lastX = -Infinity;
  let stagger = 0;
  const staggeredMeds = medsInRange.map((m) => {
    const x = scaleX(m.t);
    stagger = x - lastX < MIN_MARKER_GAP_PX ? stagger + 1 : 0;
    lastX = x;
    return { ...m, x, extraLift: stagger * 7, color: medColorForName(m.name) };
  });
  // Bounded label set so the chart stays clean at every zoom level, not just some of
  // them. When there's room, label every point. When zoomed out to many points, don't
  // go silent â always surface the most recent reading and the peak, tagged so it's
  // clear why those two specifically are called out.
  const MAX_LABEL_ALL = 8;
  let valueLabels = [];
  function withCollisionAvoidance(points) {
    let lastLabelX = -Infinity;
    let labelBelow = false;
    return points.map((p) => {
      const x = scaleX(p.t);
      labelBelow = x - lastLabelX < 26 ? !labelBelow : false;
      lastLabelX = x;
      return { x, y: scaleY(p.v), value: p.v, below: labelBelow, tag: p.tag };
    });
  }
  if (kind === "temperature" && display.length > 0) {
    if (display.length <= MAX_LABEL_ALL) {
      valueLabels = withCollisionAvoidance(display);
    } else {
      const latest = display[display.length - 1];
      const peak = display.reduce((a, b) => (b.v > a.v ? b : a), display[0]);
      const chosen = [{ ...latest, tag: "Now" }];
      if (peak.t !== latest.t) chosen.push({ ...peak, tag: "Peak" });
      chosen.sort((a, b) => a.t - b.t);
      valueLabels = withCollisionAvoidance(chosen);
    }
  }

  const AXIS_ROW_HEIGHT = 14;
  const medRowHeight = showMedMarkers && staggeredMeds.length ? MED_ROW_GAP + 8 + Math.max(...staggeredMeds.map((m) => m.extraLift), 0) : 0;
  const chartHeight = height + medRowHeight + AXIS_ROW_HEIGHT;
  const sortedMedList = groupMedsByDisplayTime(medsInRange); // grouped-by-time, for the readable list only
  const xAxisY = chartHeight - 2;

  return (
    <div>
      <svg
        ref={svgRef}
        width={width}
        height={chartHeight}
        style={{ overflow: "visible", touchAction: "none" }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        role="img"
        aria-label={`Trend chart from ${fmtAxisTime(minX)} to ${fmtAxisTime(maxX)}, scale ${minY} to ${maxY}${unit}, latest value ${last.v.toFixed(1)}${unit}${staggeredMeds.length ? `. Medications in range: ${staggeredMeds.map(medLabel).join("; ")}` : ""}${flaggedPeriodBands.length ? `. Flagged periods: ${flaggedPeriodBands.map((p) => p.label).join("; ")}` : ""}`}>
        {/* Alternating day shading renders first, as the bottom-most layer â a faint
            neutral rhythm marking calendar days, never competing with the fever band,
            flagged periods, or the data itself for visual attention. */}
        {daySegments.map((s, i) =>
          s.shaded ? (
            <rect key={i} x={s.x1} y={pad} width={Math.max(s.x2 - s.x1, 0)} height={height - pad * 2} fill={border} opacity={0.25} />
          ) : null
        )}
        {/* Flagged periods (relapses, flares, etc.) render next, as a background band
            behind everything else â a labeled stretch of time, not a specific reading. */}
        {flaggedPeriodBands.map((p) => (
          <g key={p.id}>
            <rect x={p.x1} y={pad} width={Math.max(p.x2 - p.x1, 2)} height={height - pad * 2} fill={amberSoft} opacity={0.6} />
            <text x={p.x1 + 3} y={pad + 9} fontSize={8} fontWeight={700} fill="#8A6D2B" fontFamily="-apple-system, sans-serif">
              {p.label}
            </text>
          </g>
        ))}
        {/* Dotted lines mark the exact day boundary, on top of the shading but still
            behind the actual data line and points. */}
        {showDayLines && dayBoundaries.map((t) => (
          <line
            key={t}
            x1={scaleX(t)} y1={pad} x2={scaleX(t)} y2={height - pad}
            stroke={inkSoft} strokeWidth={1} strokeDasharray="2 3" opacity={0.6}
          />
        ))}
        {kind === "temperature" && (
          <>
            <rect x={chartLeft} y={scaleY(lowGradeLine)} width={plotWidth} height={Math.max(scaleY(elevatedLine) - scaleY(lowGradeLine), 0)} fill={elevatedYellowSoft} opacity={0.5} />
            <rect x={chartLeft} y={scaleY(feverLine)} width={plotWidth} height={Math.max(scaleY(lowGradeLine) - scaleY(feverLine), 0)} fill={lowGradeOrangeSoft} opacity={0.5} />
            <rect x={chartLeft} y={scaleY(maxY)} width={plotWidth} height={Math.max(scaleY(feverLine) - scaleY(maxY), 0)} fill={redSoft} opacity={0.5} />
          </>
        )}
        <text x={0} y={scaleY(maxY) + 3} style={axisLabelStyle}>{maxY.toFixed(0)}{unit}</text>
        <text x={0} y={scaleY(minY) - 1} style={axisLabelStyle}>{minY.toFixed(0)}{unit}</text>
        {kind === "temperature" && (
          <text x={0} y={scaleY(feverLine) + 3} style={{ ...axisLabelStyle, fill: red, fontWeight: 700 }}>{feverLine.toFixed(1)}</text>
        )}
        <line x1={chartLeft} y1={pad} x2={chartLeft} y2={height - pad} stroke={border} strokeWidth={1} />
        <text x={chartLeft} y={xAxisY} textAnchor="start" style={axisLabelStyle}>{fmtAxisTime(minX)}</text>
        <text x={width} y={xAxisY} textAnchor="end" style={axisLabelStyle}>{fmtAxisTime(maxX)}</text>
        <path d={d} fill="none" stroke={ink} strokeWidth={1.5} />
        {display.map((p, i) => (
          <circle
            key={i} cx={scaleX(p.t)} cy={scaleY(p.v)} r={4}
            fill={
              kind !== "temperature" ? teal
              : p.v >= feverLine ? red
              : p.v >= lowGradeLine ? lowGradeOrange
              : p.v >= elevatedLine ? elevatedYellow
              : teal
            }
          />
        ))}
        {/* Temperature values written next to each point when there's room. Once a
            chart has more points than fit cleanly, it doesn't go silent â it always
            shows the most recent reading and the peak, tagged, so there's never a
            zoom level where the chart has numbers everywhere or nowhere. */}
        {valueLabels.map((l, i) => (
          <g key={i}>
            <text
              x={l.x} y={l.below ? l.y + 14 : l.y - 6} textAnchor="middle"
              fontSize={10} fontWeight={700} fill="none" stroke={card} strokeWidth={3} strokeLinejoin="round"
              fontFamily="-apple-system, sans-serif"
            >
              {l.tag ? `${l.tag} ` : ""}{l.value.toFixed(1)}{l.tag ? unit : ""}
            </text>
            <text
              x={l.x} y={l.below ? l.y + 14 : l.y - 6} textAnchor="middle"
              fontSize={10} fontWeight={700} fill={l.tag === "Peak" ? red : ink}
              fontFamily="-apple-system, sans-serif"
            >
              {l.tag ? `${l.tag} ` : ""}{l.value.toFixed(1)}{l.tag ? unit : ""}
            </text>
          </g>
        ))}
        {/* One marker per individual dose/session, colored by name â two things taken
            together are still two markers, just staggered close together, never
            merged into one. Diamonds are medications, circles are treatments â same
            positioning and coloring, shape is the only difference. Below the plot,
            in their own row, so they can never be confused with the actual data dots.
            The "Medications & treatments in view" list below is the readable source
            for names/details/times; these just mark when/what. */}
        {showMedMarkers && staggeredMeds.map((m) =>
          m.itemKind === "treatment" ? (
            <circle
              key={m.id}
              cx={m.x} cy={medBaseY + m.extraLift} r={4.5}
              fill={m.color} stroke={card} strokeWidth={1.5}
            />
          ) : (
            <rect
              key={m.id}
              x={-4.5} y={-4.5} width={9} height={9} rx={1.5}
              fill={m.color} stroke={card} strokeWidth={1.5}
              transform={`translate(${m.x}, ${medBaseY + m.extraLift}) rotate(45)`}
            />
          )
        )}
      </svg>

      {medsInRange.length > 0 && (
        <div style={{ marginTop: 4, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <button
            onClick={() => setShowMedList((s) => !s)}
            style={{ background: "none", border: "none", color: blue, fontSize: 11, fontWeight: 600, padding: 0, cursor: "pointer" }}
          >
            {showMedList ? "Hide" : `Medications & treatments in view (${medsInRange.length})`}
          </button>
          <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: inkSoft, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={showMedMarkers}
              onChange={(e) => setShowMedMarkers(e.target.checked)}
              style={{ accentColor: blue, width: 14, height: 14 }}
            />
            Show on chart
          </label>
        </div>
      )}
      {medsInRange.length > 0 && (
        <div style={{ marginTop: 4 }}>
          {showMedList && (
            <div style={{ marginTop: 6, background: paper, border: `1px solid ${border}`, borderRadius: 10, padding: "6px 8px" }}>
              {sortedMedList.map((g) => (
                <div key={g.label + g.items[0].id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "5px 0", borderBottom: `1px solid ${paperDark}` }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                    {g.items.map((m, i) => (
                      <span key={m.id} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
                        {i > 0 && <span style={{ color: inkSoft }}>,</span>}
                        <span style={{ width: 8, height: 8, borderRadius: m.itemKind === "treatment" ? "50%" : 2, background: medColorForName(m.name), display: "inline-block", flexShrink: 0 }} />
                        <span style={{ color: ink, fontWeight: 600 }}>{medLabel(m)}</span>
                      </span>
                    ))}
                  </div>
                  <span style={{ color: inkSoft, fontSize: 12, flexShrink: 0 }}>{g.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function CareLog() {
  const [phase, setPhase] = useState("loading"); // loading | setup | locked | ready
  const [errorMsg, setErrorMsg] = useState("");
  const [showForgotPasscode, setShowForgotPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [passcodeConfirm, setPasscodeConfirm] = useState("");

  const [trackers, setTrackers] = useState([]);
  const [entries, setEntries] = useState([]);
  const [meds, setMeds] = useState([]);
  const [concerns, setConcerns] = useState([]); // [{id, name}] â health concerns like "Cold/Flu", "Allergies"
  const [profile, setProfile] = useState({ ageYears: "", ageMonths: "", ethnicity: "", unitSystem: "imperial" });
  const [profileDraft, setProfileDraft] = useState({ ageYears: "", ageMonths: "", ethnicity: "" });

  const [showSettings, setShowSettings] = useState(false);
  const [showEmergencyResources, setShowEmergencyResources] = useState(false);
  const [showRecentlyDeleted, setShowRecentlyDeleted] = useState(false);
  const [showBackup, setShowBackup] = useState(false);
  const [restorePasscode, setRestorePasscode] = useState("");
  const [restoreFile, setRestoreFile] = useState(null);
  const [restoreError, setRestoreError] = useState("");
  const [restoreSuccess, setRestoreSuccess] = useState(false);
  const [setupRestoreMode, setSetupRestoreMode] = useState(false);

  const [view, setView] = useState("dashboard"); // dashboard | templatePicker
  const [templateQuery, setTemplateQuery] = useState("");
  const [openTemplateId, setOpenTemplateId] = useState(null);
  const [selectedTrackerNames, setSelectedTrackerNames] = useState([]);
  const [selectedConcernIds, setSelectedConcernIds] = useState([]);
  const [newConcernName, setNewConcernName] = useState("");
  const [dashboardViewMode, setDashboardViewMode] = useState("all"); // "all" | "byConcern"

  const [customTrackerDefs, setCustomTrackerDefs] = useState([]); // [{id, name, type, scaleMax}] â reusable, not tied to any one addition
  const [flaggedPeriods, setFlaggedPeriods] = useState([]); // [{id, concernId, label, startDate, endDate, deletedAt}] â relapses, flares, or any other labeled period
  const [treatments, setTreatments] = useState([]); // [{id, name, dose, timestamp, deletedAt}] â ECT, ketamine infusions, chemo, physical therapy, etc.; same shape as meds but clinic-administered, not self-taken
  const [treatmentName, setTreatmentName] = useState("");
  const [treatmentDetail, setTreatmentDetail] = useState("");
  const [treatmentMedNames, setTreatmentMedNames] = useState([]); // medications given as part of the treatment being logged
  const [treatmentNewMedName, setTreatmentNewMedName] = useState("");
  const [notes, setNotes] = useState([]); // [{id, text, timestamp, concernIds, deletedAt}] â time-grounded free-text context that doesn't fit a structured tracker
  const [noteText, setNoteText] = useState("");
  const [noteConcernIds, setNoteConcernIds] = useState([]);
  const [noteNewConcernName, setNoteNewConcernName] = useState("");
  const [markPeriodConcernId, setMarkPeriodConcernId] = useState(null); // which concern's "mark a period" form is open
  const [periodLabelInput, setPeriodLabelInput] = useState("Relapse");
  const [periodStartInput, setPeriodStartInput] = useState("");
  const [periodEndInput, setPeriodEndInput] = useState("");
  const [showCustomTrackerForm, setShowCustomTrackerForm] = useState(false);
  const [customTrackerNameInput, setCustomTrackerNameInput] = useState("");
  const [customTrackerType, setCustomTrackerType] = useState("scale");
  const [pendingCustomTracker, setPendingCustomTracker] = useState(null); // {name, type, scaleMax, sourceCustomDefinitionId?}

  const [draftValues, setDraftValues] = useState({});
  const [medName, setMedName] = useState("");
  const [medDose, setMedDose] = useState("");
  const [showReport, setShowReport] = useState(false);
  const [reportCopied, setReportCopied] = useState(false);

  const [saveError, setSaveError] = useState(false);

  const cryptoKeyRef = useRef(null);
  const saltRef = useRef(null);
  const skippedInitialPersist = useRef(false);
  const persistDebounceRef = useRef(null);
  const loadedRef = useRef(false);

  // ---------- Initial load ----------
  useEffect(() => {
    (async () => {
      try {
        const res = await window.storage.get(STORAGE_KEY, false);
        if (res && res.value) {
          const vault = JSON.parse(res.value);
          saltRef.current = vault.saltB64;
          setPhase("locked-waiting"); // vault exists, needs passcode; render locked screen below
          setPhase("locked");
        } else {
          setPhase("setup");
        }
      } catch (e) {
        setPhase("setup");
      }
    })();
  }, []);

  // ---------- Persist (encrypt + save) ----------
  const persist = useCallback(async (nextTrackers, nextEntries, nextMeds, nextProfile, nextConcerns, nextCustomDefs, nextFlaggedPeriods, nextTreatments, nextNotes) => {
    if (!cryptoKeyRef.current) return;
    const payload = { trackers: nextTrackers, entries: nextEntries, meds: nextMeds, profile: nextProfile, concerns: nextConcerns, customTrackerDefs: nextCustomDefs, flaggedPeriods: nextFlaggedPeriods, treatments: nextTreatments, notes: nextNotes };
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { iv, ciphertext } = await encryptJSON(cryptoKeyRef.current, payload);
        const vault = { saltB64: saltRef.current, iterations: PBKDF2_ITERATIONS, iv, ciphertext };
        const result = await window.storage.set(STORAGE_KEY, JSON.stringify(vault), false);
        if (result) {
          setSaveError(false);
          return;
        }
      } catch (e) {
        console.error("care-log: persist failed", { attempt: attempt + 1, error: e });
      }
      if (attempt < 2) await sleep(400 * (attempt + 1));
    }
    setSaveError(true);
  }, []);

  useEffect(() => {
    if (phase !== "ready") return;
    if (!skippedInitialPersist.current) {
      skippedInitialPersist.current = true;
      return;
    }
    // Debounced, not immediate â logging again before a prior save finishes used to
    // start a second, overlapping save. Async writes don't guarantee completion
    // order, so an in-flight older save could finish after a newer one and silently
    // overwrite it with a stale snapshot missing the most recent entry. Waiting for
    // things to settle before writing means only one save ever runs at a time, and
    // it always reflects the truly latest state, not whichever write happened to
    // finish last.
    if (persistDebounceRef.current) clearTimeout(persistDebounceRef.current);
    persistDebounceRef.current = setTimeout(() => {
      persistDebounceRef.current = null;
      persist(trackers, entries, meds, profile, concerns, customTrackerDefs, flaggedPeriods, treatments, notes);
    }, 500);

    // Safety net: an abrupt tab close or app-backgrounding doesn't reliably run
    // effect cleanup, especially on mobile â a pending debounced save could simply
    // never fire, silently losing whatever was logged in the last half-second.
    // visibilitychange (not beforeunload, which mobile Safari especially tends not
    // to fire reliably) flushes any pending save immediately the moment the app
    // stops being visible, using this render's current â and therefore latest â
    // state via closure.
    function flushOnHide() {
      if (document.visibilityState === "hidden" && persistDebounceRef.current) {
        clearTimeout(persistDebounceRef.current);
        persistDebounceRef.current = null;
        persist(trackers, entries, meds, profile, concerns, customTrackerDefs, flaggedPeriods, treatments, notes);
      }
    }
    document.addEventListener("visibilitychange", flushOnHide);

    return () => {
      if (persistDebounceRef.current) clearTimeout(persistDebounceRef.current);
      document.removeEventListener("visibilitychange", flushOnHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackers, entries, meds, profile, concerns, customTrackerDefs, flaggedPeriods, treatments, notes]);

  // ---------- Setup (first run â create passcode) ----------
  async function handleCreatePasscode() {
    setErrorMsg("");
    if (passcodeInput.length < 4) {
      setErrorMsg("Use at least 4 characters.");
      return;
    }
    if (passcodeInput !== passcodeConfirm) {
      setErrorMsg("Passcodes don't match.");
      return;
    }
    const saltBytes = crypto.getRandomValues(new Uint8Array(16));
    const saltB64 = bufToB64(saltBytes.buffer);
    saltRef.current = saltB64;
    const key = await deriveKey(passcodeInput, saltB64, PBKDF2_ITERATIONS);
    cryptoKeyRef.current = key;
    setPasscodeInput("");
    setPasscodeConfirm("");
    setPhase("setup-profile"); // don't persist yet â collect the (mostly optional) profile first
  }

  async function handleSaveProfile() {
    setErrorMsg("");
    const ageYears = profileDraft.ageYears === "" ? null : parseInt(profileDraft.ageYears, 10);
    const ageMonths = profileDraft.ageMonths === "" ? null : parseInt(profileDraft.ageMonths, 10);
    if ((ageYears === null || isNaN(ageYears)) && (ageMonths === null || isNaN(ageMonths))) {
      setErrorMsg("Age is required â years, or months for an infant.");
      return;
    }
    const nextProfile = {
      ageYears: ageYears || 0,
      ageMonths: ageMonths || 0,
      ethnicity: profileDraft.ethnicity.trim(),
      unitSystem: "imperial",
    };
    if (!cryptoKeyRef.current || !saltRef.current) {
      setErrorMsg("Something went wrong setting up encryption â please go back and re-create your passcode.");
      return;
    }
    try {
      const { iv, ciphertext } = await encryptJSON(cryptoKeyRef.current, { trackers: [], entries: [], meds: [], profile: nextProfile, concerns: [], customTrackerDefs: [], flaggedPeriods: [], treatments: [], notes: [] });
      const vault = { saltB64: saltRef.current, iterations: PBKDF2_ITERATIONS, iv, ciphertext };
      const result = await window.storage.set(STORAGE_KEY, JSON.stringify(vault), false);
      if (!result) throw new Error("storage.set returned no result");
      setProfile(nextProfile);
      skippedInitialPersist.current = true;
      setPhase("ready");
    } catch (e) {
      console.error("care-log: failed to save profile", e);
      setErrorMsg("Couldn't save â check your connection and try Continue again.");
    }
  }

  // ---------- Lock screen (unlock) ----------
  async function handleUnlock() {
    setErrorMsg("");
    try {
      const res = await window.storage.get(STORAGE_KEY, false);
      const vault = JSON.parse(res.value);
      const key = await deriveKey(passcodeInput, vault.saltB64, vault.iterations);
      const data = await decryptJSON(key, vault.iv, vault.ciphertext);
      cryptoKeyRef.current = key;
      saltRef.current = vault.saltB64;
      setTrackers(data.trackers || []);
      setEntries(data.entries || []);
      setMeds(data.meds || []);
      setConcerns(data.concerns || []);
      setCustomTrackerDefs(data.customTrackerDefs || []);
      setFlaggedPeriods(data.flaggedPeriods || []);
      setTreatments(data.treatments || []);
      setNotes(data.notes || []);
      setProfile(data.profile || { ageYears: "", ageMonths: "", ethnicity: "", unitSystem: "imperial" });
      skippedInitialPersist.current = true;
      setPasscodeInput("");
      setPhase("ready");
    } catch (e) {
      setErrorMsg("Incorrect passcode. Try again.");
    }
  }

  // A forgotten passcode makes the existing vault permanently unreadable â that's
  // the zero-knowledge design working as intended, not a bug, and nothing here
  // changes that. This just clears the now-inaccessible encrypted data so the app
  // isn't a dead end, and returns to first-run setup for a genuinely new passcode.
  async function startFresh() {
    try {
      await window.storage.delete(STORAGE_KEY, false);
    } catch (e) {
      console.error("care-log: failed to clear vault on start-fresh", e);
    }
    cryptoKeyRef.current = null;
    saltRef.current = null;
    setTrackers([]);
    setEntries([]);
    setMeds([]);
    setConcerns([]);
    setCustomTrackerDefs([]);
    setFlaggedPeriods([]);
    setTreatments([]);
    setNotes([]);
    setProfile({ ageYears: "", ageMonths: "", ethnicity: "", unitSystem: "imperial" });
    setPasscodeInput("");
    setErrorMsg("");
    setShowForgotPasscode(false);
    skippedInitialPersist.current = false;
    setPhase("setup");
  }

  // ---------- Backup export / restore ----------
  async function downloadEncryptedBackup(payload, filenameTag) {
    if (!cryptoKeyRef.current) return;
    const { iv, ciphertext } = await encryptJSON(cryptoKeyRef.current, payload);
    const backup = { formatVersion: 1, saltB64: saltRef.current, iterations: PBKDF2_ITERATIONS, iv, ciphertext, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `care-log-backup-${filenameTag}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function handleExportBackup() {
    await downloadEncryptedBackup({ trackers, entries, meds, profile, concerns, customTrackerDefs, flaggedPeriods, treatments, notes }, "manual");
  }

  async function handleRestoreFromFile(file, passcode, isFirstRun) {
    setRestoreError("");
    setRestoreSuccess(false);
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      const key = await deriveKey(passcode, backup.saltB64, backup.iterations);
      // A successful decrypt IS the integrity check â AES-GCM's auth tag makes a
      // tampered or corrupted file fail here rather than silently restoring bad data.
      // Decrypt and validate the incoming file FIRST, before touching anything â
      // if it's wrong, nothing about the current session has changed yet.
      const data = await decryptJSON(key, backup.iv, backup.ciphertext);

      // Restoring is genuinely destructive â it replaces everything. Before doing
      // that, automatically save a snapshot of what's about to be overwritten, using
      // the CURRENT key/salt (not yet switched to the incoming backup's), so there's
      // always a real, durable way to undo this by re-importing that snapshot later â
      // not just a same-session convenience that's gone the moment the tab closes.
      if (!isFirstRun) {
        await downloadEncryptedBackup(
          { trackers, entries, meds, profile, concerns, customTrackerDefs, flaggedPeriods, treatments, notes },
          "before-restore"
        );
      }

      cryptoKeyRef.current = key;
      saltRef.current = backup.saltB64;
      setTrackers(data.trackers || []);
      setEntries(data.entries || []);
      setMeds(data.meds || []);
      setConcerns(data.concerns || []);
      setCustomTrackerDefs(data.customTrackerDefs || []);
      setFlaggedPeriods(data.flaggedPeriods || []);
      setTreatments(data.treatments || []);
      setNotes(data.notes || []);
      setProfile(data.profile || { ageYears: "", ageMonths: "", ethnicity: "", unitSystem: "imperial" });
      skippedInitialPersist.current = true;
      setRestoreSuccess(true);
      if (isFirstRun) {
        setPhase("ready");
      } else {
        await persist(data.trackers || [], data.entries || [], data.meds || [], data.profile || profile, data.concerns || [], data.customTrackerDefs || [], data.flaggedPeriods || [], data.treatments || [], data.notes || []);
        setShowBackup(false);
      }
    } catch (e) {
      setRestoreError("Couldn't restore â check the file and passcode, or the file may be from a different backup.");
    }
  }

  // ---------- Derived data ----------
  const activeTrackers = useMemo(() => trackers.filter((t) => !t.archived), [trackers]);
  const remainingSlots = MAX_TRACKERS - activeTrackers.length;

  // Soft-deleted entries/meds stay in storage (so they're restorable) but are excluded
  // from every normal read â display, charts, reports, counts. Only the "Recently
  // deleted" recovery panel reads the raw arrays including deleted items.
  const activeEntries = useMemo(() => entries.filter((e) => !e.deletedAt), [entries]);
  const activeMeds = useMemo(() => meds.filter((m) => !m.deletedAt), [meds]);
  const deletedEntries = useMemo(
    () => entries.filter((e) => e.deletedAt).sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt)),
    [entries]
  );
  const deletedMeds = useMemo(
    () => meds.filter((m) => m.deletedAt).sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt)),
    [meds]
  );
  const activeFlaggedPeriods = useMemo(() => flaggedPeriods.filter((p) => !p.deletedAt), [flaggedPeriods]);
  const deletedFlaggedPeriods = useMemo(
    () => flaggedPeriods.filter((p) => p.deletedAt).sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt)),
    [flaggedPeriods]
  );
  const activeTreatments = useMemo(() => treatments.filter((t) => !t.deletedAt), [treatments]);
  const deletedTreatments = useMemo(
    () => treatments.filter((t) => t.deletedAt).sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt)),
    [treatments]
  );
  const activeNotes = useMemo(() => notes.filter((n) => !n.deletedAt), [notes]);
  const deletedNotes = useMemo(
    () => notes.filter((n) => n.deletedAt).sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt)),
    [notes]
  );

  // Absolute bounds â the full span of everything logged. Zoom/pan and range
  // presets are always clamped within this, so you can't pan into empty space.
  const fullDomain = useMemo(() => {
    const times = [];
    activeTrackers.forEach((t) => {
      activeEntries.forEach((e) => {
        const v = e.values[t.id];
        if (v != null && typeof v !== "boolean") times.push(new Date(e.timestamp).getTime());
      });
    });
    activeMeds.forEach((m) => times.push(new Date(m.timestamp).getTime()));
    if (times.length === 0) return null;
    return { minX: Math.min(...times), maxX: Math.max(...times) };
  }, [activeTrackers, activeEntries, activeMeds]);

  const [rangePreset, setRangePreset] = useState("all"); // "24h" | "3d" | "7d" | "all"
  const [customViewDomain, setCustomViewDomain] = useState(null); // set by pinch/drag on any chart

  const presetDomain = useMemo(() => {
    if (rangePreset === "all" || !fullDomain) return null;
    const hours = { "24h": 24, "3d": 72, "7d": 168 }[rangePreset];
    const end = Math.max(Date.now(), fullDomain.maxX);
    return { minX: end - hours * 3600 * 1000, maxX: end };
  }, [rangePreset, fullDomain]);

  // One shared time domain for every chart, so trackers and medications are always
  // plotted on the same timeline and can be visually compared side by side, rather
  // than each card silently picking its own window.
  const chartDomain = customViewDomain || presetDomain || fullDomain;
  const isZoomed = customViewDomain !== null || rangePreset !== "all";

  function selectRangePreset(preset) {
    setRangePreset(preset);
    setCustomViewDomain(null);
  }

  function resetView() {
    setRangePreset("all");
    setCustomViewDomain(null);
  }

  // Called by any chart's pinch/drag gesture. Clamps to fullDomain (with a little
  // outward padding so you can pan slightly past the edges) and enforces a minimum
  // zoomed-in span so the view can never collapse to nothing.
  function handleViewChange(nextDomain) {
    if (!fullDomain) return;
    const MIN_SPAN = 30 * 60 * 1000; // 30 minutes
    let { minX, maxX } = nextDomain;
    if (maxX - minX < MIN_SPAN) {
      const mid = (minX + maxX) / 2;
      minX = mid - MIN_SPAN / 2;
      maxX = mid + MIN_SPAN / 2;
    }
    const pad = Math.max((fullDomain.maxX - fullDomain.minX) * 0.1, MIN_SPAN);
    const lower = fullDomain.minX - pad;
    const upper = fullDomain.maxX + pad;
    if (minX < lower) { maxX += lower - minX; minX = lower; }
    if (maxX > upper) { minX -= maxX - upper; maxX = upper; }
    setCustomViewDomain({ minX: Math.max(minX, lower), maxX: Math.min(maxX, upper) });
  }

  const knownMedNames = useMemo(() => [...new Set(activeMeds.map((m) => m.name.trim().toLowerCase()))], [activeMeds]);
  const medCatalogCount = knownMedNames.length;
  // Original-case distinct medication names (knownMedNames above is lowercased for
  // dedup checks) â used for the treatment-medication-linking picker's display.
  const distinctMedNamesDisplay = useMemo(() => {
    const seen = new Map();
    activeMeds.forEach((m) => {
      const key = m.name.trim().toLowerCase();
      if (!seen.has(key)) seen.set(key, m.name.trim());
    });
    return [...seen.values()];
  }, [activeMeds]);

  const filteredTemplates = useMemo(() => {
    const q = templateQuery.trim().toLowerCase();
    if (!q) return TEMPLATES;
    return TEMPLATES.filter(
      (t) => t.label.toLowerCase().includes(q) || t.searchTerms.some((s) => s.includes(q))
    );
  }, [templateQuery]);

  const filteredCustomDefs = useMemo(() => {
    const q = templateQuery.trim().toLowerCase();
    if (!q) return customTrackerDefs;
    return customTrackerDefs.filter((d) => d.name.toLowerCase().includes(q));
  }, [templateQuery, customTrackerDefs]);

  function trackerSeries(trackerId) {
    const tracker = trackers.find((t) => t.id === trackerId);
    return activeEntries
      .filter((e) => e.values[trackerId] != null && typeof e.values[trackerId] !== "boolean")
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
      .map((e) => {
        const raw = e.values[trackerId];
        const v = tracker && tracker.type === "questionnaire" ? raw.score : raw;
        return { t: new Date(e.timestamp).getTime(), v };
      });
  }

  function latestEntryFor(trackerId) {
    return [...activeEntries]
      .filter((e) => e.values[trackerId] != null)
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];
  }

  // Full history for a tracker (any value type, including booleans) â used by the
  // per-tracker History list, most recent first.
  function entriesForTracker(trackerId) {
    return activeEntries
      .filter((e) => e.values[trackerId] != null)
      .map((e) => ({ id: e.id, timestamp: e.timestamp, value: e.values[trackerId] }))
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }

  function updateEntryValue(entryId, trackerId, newValue, newTimeInput) {
    setEntries((prev) =>
      prev.map((e) => {
        if (e.id !== entryId) return e;
        const timestamp = newTimeInput ? new Date(newTimeInput).toISOString() : e.timestamp;
        return { ...e, timestamp, values: { ...e.values, [trackerId]: newValue } };
      })
    );
  }

  function deleteEntryValue(entryId, trackerId) {
    // Soft delete â every entry created by this app only ever holds one tracker's
    // value, so removing that value is equivalent to removing the whole entry.
    // Marked deleted, not erased, so it can be undone from Recently Deleted.
    setEntries((prev) => prev.map((e) => (e.id === entryId ? { ...e, deletedAt: new Date().toISOString() } : e)));
  }

  function restoreEntry(entryId) {
    setEntries((prev) => prev.map((e) => (e.id === entryId ? { ...e, deletedAt: undefined } : e)));
  }

  // ---------- Actions ----------
  function openTemplate(id) {
    const t = TEMPLATES.find((tt) => tt.id === id);
    if (!t) return;
    const preselect = t.trackers.slice(0, Math.max(remainingSlots, 0)).map((tr) => tr.name);
    setSelectedTrackerNames(preselect);
    // If a concern already exists with this template's name, suggest attaching to it
    // instead of silently creating a duplicate; otherwise suggest creating a new one.
    const existingMatch = concerns.find((c) => c.name.toLowerCase() === t.label.toLowerCase());
    setSelectedConcernIds(existingMatch ? [existingMatch.id] : []);
    setNewConcernName(existingMatch ? "" : t.label);
    setOpenTemplateId(id);
  }

  function toggleTrackerSelection(name) {
    setSelectedTrackerNames((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }

  function toggleConcernSelection(id) {
    setSelectedConcernIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }

  function toggleTreatmentMedName(name) {
    setTreatmentMedNames((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }

  function toggleNoteConcern(id) {
    setNoteConcernIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }

  // Shared by the template-add, custom-tracker, medication, and treatment flows â
  // resolves the selected/typed concerns into a final id list, creating a new
  // Concern only if the typed name doesn't match one that already exists.
  function resolveConcernIds(selectedIds, newName) {
    let finalConcernIds = [...selectedIds];
    const trimmedNew = (newName || "").trim();
    if (trimmedNew) {
      const existing = concerns.find((c) => c.name.toLowerCase() === trimmedNew.toLowerCase());
      if (existing) {
        if (!finalConcernIds.includes(existing.id)) finalConcernIds.push(existing.id);
      } else {
        const newConcern = { id: uid(), name: trimmedNew };
        setConcerns((prev) => [...prev, newConcern]);
        finalConcernIds.push(newConcern.id);
      }
    }
    return finalConcernIds;
  }

  function addSelectedTrackers() {
    const template = TEMPLATES.find((t) => t.id === openTemplateId);
    if (!template) return;
    const toAdd = template.trackers.filter((tr) => selectedTrackerNames.includes(tr.name));
    if (toAdd.length === 0 || toAdd.length > remainingSlots) return;

    // A tracker can end up tagged with multiple concerns â that's the point, since a
    // symptom like a cough can genuinely belong to more than one thing at once.
    const finalConcernIds = resolveConcernIds(selectedConcernIds, newConcernName);

    const newTrackers = toAdd.map((tr) => ({
      id: uid(),
      name: tr.name,
      type: tr.type,
      unit: tr.unit,
      scaleMax: tr.scaleMax || 5,
      sourceTemplateId: template.id,
      concernIds: finalConcernIds,
      archived: false,
    }));
    setTrackers((prev) => [...prev, ...newTrackers]);
    setOpenTemplateId(null);
    setSelectedTrackerNames([]);
    setSelectedConcernIds([]);
    setNewConcernName("");
    setTemplateQuery("");
    setView("dashboard");
  }

  // ---------- Custom tracker flow ----------
  function startCustomTrackerFlow(prefillName) {
    setCustomTrackerNameInput(prefillName || "");
    setCustomTrackerType("scale");
    setShowCustomTrackerForm(true);
  }

  function cancelCustomTrackerForm() {
    setShowCustomTrackerForm(false);
    setCustomTrackerNameInput("");
  }

  function confirmCustomTrackerDetails() {
    const name = customTrackerNameInput.trim();
    if (!name) return;
    const existingMatch = concerns.find((c) => c.name.toLowerCase() === name.toLowerCase());
    setSelectedConcernIds(existingMatch ? [existingMatch.id] : []);
    setNewConcernName("");
    setPendingCustomTracker({ name, type: customTrackerType, scaleMax: 5 });
    setShowCustomTrackerForm(false);
  }

  function selectExistingCustomDef(def) {
    setSelectedConcernIds([]);
    setNewConcernName("");
    setPendingCustomTracker({ name: def.name, type: def.type, scaleMax: def.scaleMax, sourceCustomDefinitionId: def.id });
  }

  function selectQuestionnaire(q) {
    setSelectedConcernIds([]);
    setNewConcernName("");
    setPendingCustomTracker({ name: q.name, type: "questionnaire", scaleMax: questionnaireMaxScore(q), questionnaireId: q.id });
  }

  function cancelPendingCustomTracker() {
    setPendingCustomTracker(null);
    setSelectedConcernIds([]);
    setNewConcernName("");
  }

  function addPendingCustomTracker() {
    if (!pendingCustomTracker || remainingSlots <= 0) return;
    const finalConcernIds = resolveConcernIds(selectedConcernIds, newConcernName);

    // Questionnaires reference a QUESTIONNAIRES entry directly â no separate reusable
    // CustomTrackerDefinition needed, since QUESTIONNAIRES already is that reusable list.
    let defId = pendingCustomTracker.sourceCustomDefinitionId;
    if (!defId && !pendingCustomTracker.questionnaireId) {
      const newDef = { id: uid(), name: pendingCustomTracker.name, type: pendingCustomTracker.type, scaleMax: pendingCustomTracker.scaleMax };
      setCustomTrackerDefs((prev) => [...prev, newDef]);
      defId = newDef.id;
    }

    const newTracker = {
      id: uid(),
      name: pendingCustomTracker.name,
      type: pendingCustomTracker.type,
      scaleMax: pendingCustomTracker.scaleMax,
      sourceCustomDefinitionId: defId,
      questionnaireId: pendingCustomTracker.questionnaireId || undefined,
      concernIds: finalConcernIds,
      archived: false,
    };
    setTrackers((prev) => [...prev, newTracker]);
    setPendingCustomTracker(null);
    setSelectedConcernIds([]);
    setNewConcernName("");
    setTemplateQuery("");
    setView("dashboard");
  }

  function archiveTracker(id) {
    setTrackers((prev) => prev.map((t) => (t.id === id ? { ...t, archived: true } : t)));
  }

  function logValue(trackerId, value, isTemperature, atTime) {
    const timestamp = atTime ? new Date(atTime).toISOString() : new Date().toISOString();
    const stored = isTemperature ? toCelsius(value, profile.unitSystem) : value;
    setEntries((prev) => [...prev, { id: uid(), timestamp, values: { [trackerId]: stored } }]);
    setDraftValues((d) => ({ ...d, [trackerId]: undefined }));
  }

  function addMedication(atTime, concernSelection, newConcernNameInput) {
    const name = medName.trim();
    if (!name) return;
    const isNewDistinct = !knownMedNames.includes(name.toLowerCase());
    if (isNewDistinct && medCatalogCount >= MAX_MEDICATIONS) return;
    const timestamp = atTime ? new Date(atTime).toISOString() : new Date().toISOString();
    const concernIds = resolveConcernIds(concernSelection || [], newConcernNameInput || "");
    setMeds((prev) => [...prev, { id: uid(), name, dose: medDose.trim(), timestamp, concernIds }]);
    setMedName("");
    setMedDose("");
  }

  function deleteMed(id) {
    setMeds((prev) => prev.map((m) => (m.id === id ? { ...m, deletedAt: new Date().toISOString() } : m)));
  }

  function restoreMed(id) {
    setMeds((prev) => prev.map((m) => (m.id === id ? { ...m, deletedAt: undefined } : m)));
  }

  // ---------- Flagged periods (relapses, flares, or any other labeled period) ----------
  function openMarkPeriodForm(concernId) {
    setMarkPeriodConcernId(concernId);
    setPeriodLabelInput("Relapse");
    setPeriodStartInput(new Date().toISOString().slice(0, 10));
    setPeriodEndInput("");
  }

  function cancelMarkPeriodForm() {
    setMarkPeriodConcernId(null);
  }

  function addFlaggedPeriod() {
    const label = periodLabelInput.trim();
    if (!label || !periodStartInput) return;
    const newPeriod = {
      id: uid(),
      concernId: markPeriodConcernId,
      label,
      startDate: periodStartInput,
      endDate: periodEndInput || null, // no end date = ongoing
    };
    setFlaggedPeriods((prev) => [...prev, newPeriod]);
    setMarkPeriodConcernId(null);
  }

  function deleteFlaggedPeriod(id) {
    setFlaggedPeriods((prev) => prev.map((p) => (p.id === id ? { ...p, deletedAt: new Date().toISOString() } : p)));
  }

  function restoreFlaggedPeriod(id) {
    setFlaggedPeriods((prev) => prev.map((p) => (p.id === id ? { ...p, deletedAt: undefined } : p)));
  }

  function updateMed(id, newName, newDose, newTimeInput, newConcernIds) {
    setMeds((prev) =>
      prev.map((m) =>
        m.id === id
          ? { ...m, name: newName, dose: newDose, timestamp: newTimeInput ? new Date(newTimeInput).toISOString() : m.timestamp, concernIds: newConcernIds }
          : m
      )
    );
  }

  // ---------- Treatments (ECT, ketamine infusions, chemo, physical therapy, etc.) ----------
  // Same shape and pattern as medications â clinic-administered rather than self-taken,
  // so kept as a separate list/section rather than mixed into the medication log.
  function addTreatment(atTime, concernSelection, newConcernNameInput) {
    const name = treatmentName.trim();
    if (!name) return;
    const timestamp = atTime ? new Date(atTime).toISOString() : new Date().toISOString();
    // Linked medications: selected known names, plus a typed new one if it doesn't
    // already match an existing name â same resolve-or-create pattern used for
    // concerns, just without needing to persist a new entity (this is a label list).
    const typed = treatmentNewMedName.trim();
    const finalMedNames = [...treatmentMedNames];
    if (typed && !finalMedNames.some((n) => n.toLowerCase() === typed.toLowerCase())) {
      finalMedNames.push(typed);
    }
    const concernIds = resolveConcernIds(concernSelection || [], newConcernNameInput || "");
    setTreatments((prev) => [...prev, { id: uid(), name, dose: treatmentDetail.trim(), timestamp, medicationNames: finalMedNames, concernIds }]);
    setTreatmentName("");
    setTreatmentDetail("");
    setTreatmentMedNames([]);
    setTreatmentNewMedName("");
  }

  function deleteTreatment(id) {
    setTreatments((prev) => prev.map((t) => (t.id === id ? { ...t, deletedAt: new Date().toISOString() } : t)));
  }

  function restoreTreatment(id) {
    setTreatments((prev) => prev.map((t) => (t.id === id ? { ...t, deletedAt: undefined } : t)));
  }

  function updateTreatment(id, newName, newDetail, newTimeInput, newMedicationNames, newConcernIds) {
    setTreatments((prev) =>
      prev.map((t) =>
        t.id === id
          ? { ...t, name: newName, dose: newDetail, timestamp: newTimeInput ? new Date(newTimeInput).toISOString() : t.timestamp, medicationNames: newMedicationNames, concernIds: newConcernIds }
          : t
      )
    );
  }

  // ---------- Notes (time-grounded free-text context) ----------
  function addNote(atTime, concernSelection, newConcernNameInput) {
    const text = noteText.trim();
    if (!text) return;
    const timestamp = atTime ? new Date(atTime).toISOString() : new Date().toISOString();
    const concernIds = resolveConcernIds(concernSelection || [], newConcernNameInput || "");
    setNotes((prev) => [...prev, { id: uid(), text, timestamp, concernIds }]);
    setNoteText("");
    setNoteConcernIds([]);
    setNoteNewConcernName("");
  }

  function deleteNote(id) {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, deletedAt: new Date().toISOString() } : n)));
  }

  function restoreNote(id) {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, deletedAt: undefined } : n)));
  }

  function updateNote(id, newText, newTimeInput, newConcernIds) {
    setNotes((prev) =>
      prev.map((n) =>
        n.id === id
          ? { ...n, text: newText, timestamp: newTimeInput ? new Date(newTimeInput).toISOString() : n.timestamp, concernIds: newConcernIds }
          : n
      )
    );
  }

  const reportText = useMemo(() => {
    const since = new Date(Date.now() - 72 * 3600 * 1000);
    const lines = [`Care Log summary â last 72 hours`, `Generated ${new Date().toLocaleString()}`, ""];
    activeTrackers.forEach((t) => {
      const recent = activeEntries
        .filter((e) => e.values[t.id] != null && new Date(e.timestamp) >= since)
        .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
      lines.push(`${t.name}:`);
      if (recent.length === 0) lines.push("  no readings");
      else recent.forEach((e) => {
        const raw = e.values[t.id];
        const v = t.type === "temperature"
          ? displayTemp(raw, profile.unitSystem).toFixed(1)
          : t.type === "questionnaire"
            ? `${raw.score}/${t.scaleMax} (${raw.band})`
            : raw;
        lines.push(`  ${fmtTime(e.timestamp)} â ${v}${t.type === "temperature" ? tempUnitLabel(profile.unitSystem) : ""}`);
      });
      lines.push("");
    });
    const recentMeds = activeMeds
      .filter((m) => new Date(m.timestamp) >= since)
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    lines.push("Medications:");
    if (recentMeds.length === 0) lines.push("  none logged");
    else groupMedsByDisplayTime(recentMeds).forEach((g) =>
      lines.push(`  ${g.label} â ${g.items.map(medLabel).join(", ")}`)
    );
    lines.push("");
    const recentTreatments = activeTreatments
      .filter((t) => new Date(t.timestamp) >= since)
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    lines.push("Treatments:");
    if (recentTreatments.length === 0) lines.push("  none logged");
    else groupMedsByDisplayTime(recentTreatments).forEach((g) =>
      lines.push(`  ${g.label} â ${g.items.map((t) => `${medLabel(t)}${t.medicationNames && t.medicationNames.length > 0 ? ` (with ${t.medicationNames.join(", ")})` : ""}`).join(", ")}`)
    );
    lines.push("");
    const recentNotes = activeNotes
      .filter((n) => new Date(n.timestamp) >= since)
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    lines.push("Notes:");
    if (recentNotes.length === 0) lines.push("  none logged");
    else recentNotes.forEach((n) => lines.push(`  ${fmtTime(n.timestamp)} â ${n.text}`));
    return lines.join("\n");
  }, [activeTrackers, activeEntries, activeMeds, activeTreatments, activeNotes, profile.unitSystem]);

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(reportText);
      setReportCopied(true);
      setTimeout(() => setReportCopied(false), 2000);
    } catch (e) {
      // clipboard may be blocked; text is still selectable on screen
    }
  }

  // ---------- Render ----------
  if (phase === "loading") {
    return <div style={{ background: paper, minHeight: "100vh" }} />;
  }

  if (phase === "setup") {
    return (
      <Screen title="Set up your passcode">
        <p style={{ fontSize: 14, color: inkSoft, margin: "0 0 10px" }}>
          This locks the app and encrypts everything you log.
        </p>
        <div style={{ background: redSoft, border: `1px solid ${red}`, borderRadius: 12, padding: 12, margin: "0 0 18px" }}>
          <p style={{ fontSize: 14, color: ink, margin: 0, fontWeight: 600 }}>
            There's no account and no password reset. If you forget this passcode, your data can't be recovered â by us or anyone else. Write it down somewhere safe.
          </p>
        </div>
        {!setupRestoreMode ? (
          <>
            <Field label="Passcode">
              <input type="password" value={passcodeInput} onChange={(e) => setPasscodeInput(e.target.value)} style={inputStyle} autoFocus />
            </Field>
            <Field label="Confirm passcode">
              <input type="password" value={passcodeConfirm} onChange={(e) => setPasscodeConfirm(e.target.value)} style={inputStyle} />
            </Field>
            {errorMsg && <div style={errorStyle}>{errorMsg}</div>}
            <button style={primaryBtn} onClick={handleCreatePasscode}>Create passcode</button>
            <button style={linkBtn} onClick={() => setSetupRestoreMode(true)}>Restore from a backup instead</button>
          </>
        ) : (
          <>
            <Field label="Backup file">
              <input type="file" accept="application/json" onChange={(e) => setRestoreFile(e.target.files[0] || null)} style={inputStyle} />
            </Field>
            <Field label="Backup passcode">
              <input type="password" value={restorePasscode} onChange={(e) => setRestorePasscode(e.target.value)} style={inputStyle} />
            </Field>
            {restoreError && <div style={errorStyle}>{restoreError}</div>}
            <button
              style={{ ...primaryBtn, opacity: !restoreFile || !restorePasscode ? 0.5 : 1 }}
              disabled={!restoreFile || !restorePasscode}
              onClick={() => handleRestoreFromFile(restoreFile, restorePasscode, true)}
            >
              Restore
            </button>
            <button style={linkBtn} onClick={() => setSetupRestoreMode(false)}>Set up a new passcode instead</button>
          </>
        )}
      </Screen>
    );
  }

  if (phase === "setup-profile") {
    return (
      <Screen title="About the person you're tracking">
        <p style={{ fontSize: 14, color: inkSoft, margin: "0 0 18px" }}>
          Only age is required. This helps show age-appropriate ranges â it never limits which
          trackers are available to you.
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <Field label="Age (years)">
            <input type="number" min="0" value={profileDraft.ageYears} onChange={(e) => setProfileDraft((p) => ({ ...p, ageYears: e.target.value }))} style={inputStyle} autoFocus />
          </Field>
          <Field label="Or months, if an infant">
            <input type="number" min="0" value={profileDraft.ageMonths} onChange={(e) => setProfileDraft((p) => ({ ...p, ageMonths: e.target.value }))} style={inputStyle} />
          </Field>
        </div>
        <Field label="Ethnic background (optional)">
          <input value={profileDraft.ethnicity} onChange={(e) => setProfileDraft((p) => ({ ...p, ethnicity: e.target.value }))} style={inputStyle} placeholder="Prefer not to say â leave blank" />
        </Field>
        {errorMsg && <div style={errorStyle}>{errorMsg}</div>}
        <button style={primaryBtn} onClick={handleSaveProfile}>Continue</button>
      </Screen>
    );
  }

  if (phase === "locked") {
    return (
      <Screen title="Enter your passcode">
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
          <Lock size={28} color={inkSoft} />
        </div>
        <Field label="Passcode">
          <input
            type="password"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
            style={inputStyle}
            autoFocus
          />
        </Field>
        {errorMsg && <div style={errorStyle}>{errorMsg}</div>}
        <button style={primaryBtn} onClick={handleUnlock}>Unlock</button>

        {!showForgotPasscode ? (
          <button
            onClick={() => setShowForgotPasscode(true)}
            style={{ background: "none", border: "none", color: inkSoft, fontSize: 13, cursor: "pointer", display: "block", margin: "16px auto 0", textDecoration: "underline" }}
          >
            Forgot your passcode?
          </button>
        ) : (
          <div style={{ background: redSoft, border: `1px solid ${red}`, borderRadius: 12, padding: 12, marginTop: 16 }}>
            <p style={{ fontSize: 13, color: ink, margin: "0 0 8px", fontWeight: 600 }}>
              There's no way to recover a forgotten passcode â that's the zero-knowledge design working as intended, not something we can override.
            </p>
            <p style={{ fontSize: 13, color: ink, margin: "0 0 10px" }}>
              Starting fresh only erases Care Log's own data on this device â not your phone, not any other app, nothing else. It's already unreadable without the right passcode, so nothing accessible is being lost, but this makes that permanent and can't be undone.
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={{ ...primaryBtnSmall, background: red }} onClick={startFresh}>
                Erase and start fresh
              </button>
              <button
                onClick={() => setShowForgotPasscode(false)}
                style={{ background: "none", border: "none", color: inkSoft, fontSize: 13, cursor: "pointer" }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Screen>
    );
  }

  // phase === "ready"
  return (
    <div style={{ background: paper, minHeight: "100vh", color: ink }}>
      <GlobalStyle />
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "20px 16px 80px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 18, flexWrap: "wrap", gap: 8 }}>
          <h1 style={{ fontSize: 26, fontWeight: 700, margin: 0, fontFamily: "Georgia, serif" }}>Care Log</h1>
          <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
            <button
              onClick={() => setShowEmergencyResources((s) => !s)}
              style={{ ...linkBtnSmall, color: red, borderColor: red, fontWeight: 700 }}
            >
              Emergency Resources
            </button>
            <button style={linkBtnSmall} onClick={() => setShowSettings((s) => !s)}>Units</button>
            <button style={linkBtnSmall} onClick={() => setShowBackup((s) => !s)}>Backup</button>
            {(deletedEntries.length + deletedMeds.length + deletedFlaggedPeriods.length + deletedTreatments.length + deletedNotes.length > 0) && (
              <button style={linkBtnSmall} onClick={() => setShowRecentlyDeleted((s) => !s)}>
                Recently Deleted ({deletedEntries.length + deletedMeds.length + deletedFlaggedPeriods.length + deletedTreatments.length + deletedNotes.length})
              </button>
            )}
          </div>
        </div>

        {showRecentlyDeleted && (
          <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 14, padding: 14, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Recently deleted</div>
            <p style={{ fontSize: 12, color: inkSoft, margin: "0 0 10px" }}>
              Deleting never happens permanently by accident â anything you've deleted stays here until you restore it.
            </p>
            {deletedEntries.length === 0 && deletedMeds.length === 0 && deletedFlaggedPeriods.length === 0 && deletedTreatments.length === 0 && deletedNotes.length === 0 && (
              <div style={{ fontSize: 13, color: inkSoft }}>Nothing here right now.</div>
            )}
            {deletedEntries.map((e) => {
              const trackerName = trackers.find((t) => t.id === Object.keys(e.values)[0])?.name || "Deleted tracker";
              const trackerId = Object.keys(e.values)[0];
              const value = e.values[trackerId];
              return (
                <div key={e.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${paperDark}` }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{trackerName}</div>
                    <div style={{ fontSize: 12, color: inkSoft }}>
                      {typeof value === "boolean" ? (value ? "Present" : "Absent") : value} Â· {fmtTime(e.timestamp)}
                    </div>
                  </div>
                  <button style={primaryBtnSmall} onClick={() => restoreEntry(e.id)}>Restore</button>
                </div>
              );
            })}
            {deletedMeds.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${paperDark}` }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{medLabel(m)}</div>
                  <div style={{ fontSize: 12, color: inkSoft }}>{fmtTime(m.timestamp)}</div>
                </div>
                <button style={primaryBtnSmall} onClick={() => restoreMed(m.id)}>Restore</button>
              </div>
            ))}
            {deletedTreatments.map((t) => (
              <div key={t.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${paperDark}` }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{medLabel(t)}</div>
                  <div style={{ fontSize: 12, color: inkSoft }}>{fmtTime(t.timestamp)}</div>
                </div>
                <button style={primaryBtnSmall} onClick={() => restoreTreatment(t.id)}>Restore</button>
              </div>
            ))}
            {deletedNotes.map((n) => (
              <div key={n.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${paperDark}` }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{n.text.length > 40 ? `${n.text.slice(0, 40)}â¦` : n.text}</div>
                  <div style={{ fontSize: 12, color: inkSoft }}>{fmtTime(n.timestamp)}</div>
                </div>
                <button style={primaryBtnSmall} onClick={() => restoreNote(n.id)}>Restore</button>
              </div>
            ))}
            {deletedFlaggedPeriods.map((p) => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${paperDark}` }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{p.label}</div>
                  <div style={{ fontSize: 12, color: inkSoft }}>{p.startDate}{p.endDate ? ` â ${p.endDate}` : " (ongoing)"}</div>
                </div>
                <button style={primaryBtnSmall} onClick={() => restoreFlaggedPeriod(p.id)}>Restore</button>
              </div>
            ))}
          </div>
        )}
        {showEmergencyResources && (
          <div style={{ background: redSoft, border: `1px solid ${red}`, borderRadius: 14, padding: 14, marginBottom: 18 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: red, marginBottom: 6 }}>Emergency Resources</div>
            <p style={{ fontSize: 13, color: ink, margin: 0 }}>
              This section is a placeholder â real resource information (crisis lines, poison control,
              and other emergency contacts) hasn't been added yet. Care Log is symptom-tracking software,
              not an emergency or crisis service; in an actual emergency, contact local emergency services directly.
            </p>
          </div>
        )}

        {showSettings && (
          <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 14, padding: 14, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Units</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                style={{ ...toggleBtn, ...(profile.unitSystem === "imperial" ? toggleBtnActive : {}) }}
                onClick={() => setProfile((p) => ({ ...p, unitSystem: "imperial" }))}
              >
                Â°F (imperial)
              </button>
              <button
                style={{ ...toggleBtn, ...(profile.unitSystem === "metric" ? toggleBtnActive : {}) }}
                onClick={() => setProfile((p) => ({ ...p, unitSystem: "metric" }))}
              >
                Â°C (metric)
              </button>
            </div>
          </div>
        )}

        {showBackup && (
          <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 14, padding: 14, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Back up your data</div>
            <p style={{ fontSize: 12, color: inkSoft, margin: "0 0 10px" }}>
              Saves an encrypted file, protected by your app passcode, that you can store anywhere or use to restore on another device.
            </p>
            <button style={primaryBtnSmall} onClick={handleExportBackup}>Download backup</button>

            <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${paperDark}` }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Restore from a backup</div>
              <p style={{ fontSize: 12, color: red, margin: "0 0 8px" }}>This replaces everything currently in the app â before it does, a snapshot of what's here now downloads automatically, so this can always be undone by restoring that file.</p>
              <input type="file" accept="application/json" onChange={(e) => setRestoreFile(e.target.files[0] || null)} style={{ ...inputStyle, marginBottom: 8 }} />
              <input type="password" placeholder="Backup passcode" value={restorePasscode} onChange={(e) => setRestorePasscode(e.target.value)} style={{ ...inputStyle, marginBottom: 8 }} />
              {restoreError && <div style={errorStyle}>{restoreError}</div>}
              {restoreSuccess && <div style={{ ...errorStyle, background: tealSoft, color: teal, borderColor: teal }}>Restored â a snapshot of your previous data was also saved to your downloads, in case you want to undo this.</div>}
              <button
                style={{ ...primaryBtnSmall, opacity: !restoreFile || !restorePasscode ? 0.5 : 1 }}
                disabled={!restoreFile || !restorePasscode}
                onClick={() => handleRestoreFromFile(restoreFile, restorePasscode, false)}
              >
                Restore this backup
              </button>
            </div>
          </div>
        )}

        {view === "templatePicker" ? (
          <TemplatePicker
            query={templateQuery}
            setQuery={setTemplateQuery}
            templates={filteredTemplates}
            remainingSlots={remainingSlots}
            openTemplateId={openTemplateId}
            openTemplate={openTemplate}
            selectedTrackerNames={selectedTrackerNames}
            toggleTrackerSelection={toggleTrackerSelection}
            addSelectedTrackers={addSelectedTrackers}
            onClose={() => { setView("dashboard"); setOpenTemplateId(null); setTemplateQuery(""); cancelCustomTrackerForm(); cancelPendingCustomTracker(); }}
            concerns={concerns}
            selectedConcernIds={selectedConcernIds}
            toggleConcernSelection={toggleConcernSelection}
            newConcernName={newConcernName}
            setNewConcernName={setNewConcernName}
            customDefs={filteredCustomDefs}
            selectExistingCustomDef={selectExistingCustomDef}
            selectQuestionnaire={selectQuestionnaire}
            showCustomTrackerForm={showCustomTrackerForm}
            startCustomTrackerFlow={startCustomTrackerFlow}
            cancelCustomTrackerForm={cancelCustomTrackerForm}
            customTrackerNameInput={customTrackerNameInput}
            setCustomTrackerNameInput={setCustomTrackerNameInput}
            customTrackerType={customTrackerType}
            setCustomTrackerType={setCustomTrackerType}
            confirmCustomTrackerDetails={confirmCustomTrackerDetails}
            pendingCustomTracker={pendingCustomTracker}
            cancelPendingCustomTracker={cancelPendingCustomTracker}
            addPendingCustomTracker={addPendingCustomTracker}
          />
        ) : activeTrackers.length === 0 ? (
          // First-run / zero-active-trackers state: nothing but the one action.
          <div style={{ display: "flex", justifyContent: "center", padding: "20vh 0" }}>
            <button style={bigTrackBtn} onClick={() => setView("templatePicker")}>
              <Plus size={22} style={{ marginRight: 8 }} /> Track a symptom
            </button>
          </div>
        ) : (
          <>
            <button style={{ ...secondaryTrackBtn, marginBottom: 14 }} onClick={() => setView("templatePicker")}>
              <Plus size={18} style={{ marginRight: 6 }} /> Track a symptom
            </button>

            {activeTrackers.length > 0 && chartDomain && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
                {[
                  { key: "24h", label: "24h" },
                  { key: "3d", label: "3 days" },
                  { key: "7d", label: "7 days" },
                  { key: "all", label: "All" },
                ].map((r) => (
                  <button
                    key={r.key}
                    onClick={() => selectRangePreset(r.key)}
                    style={{
                      ...toggleBtn, flex: "0 0 auto", padding: "6px 12px", fontSize: 12,
                      ...(rangePreset === r.key && customViewDomain === null ? toggleBtnActive : {}),
                    }}
                  >
                    {r.label}
                  </button>
                ))}
                {isZoomed && (
                  <button onClick={resetView} style={{ background: "none", border: "none", color: blue, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                    Reset view
                  </button>
                )}
              </div>
            )}

            {(() => {
              const renderCard = (t, keySuffix) => (
                <TrackerCard
                  key={`${t.id}-${keySuffix}`}
                  tracker={t}
                  series={trackerSeries(t.id)}
                  latest={latestEntryFor(t.id)}
                  history={entriesForTracker(t.id)}
                  unitSystem={profile.unitSystem}
                  meds={activeMeds}
                  treatments={activeTreatments}
                  flaggedPeriods={activeFlaggedPeriods}
                  domain={chartDomain}
                  onViewChange={handleViewChange}
                  draftValue={draftValues[t.id]}
                  onDraftChange={(v) => setDraftValues((d) => ({ ...d, [t.id]: v }))}
                  onLog={(v, atTime) => logValue(t.id, v, t.type === "temperature", atTime)}
                  onArchive={() => archiveTracker(t.id)}
                  onUpdateEntry={(entryId, newValue, newTime) => updateEntryValue(entryId, t.id, newValue, newTime)}
                  onDeleteEntry={(entryId) => deleteEntryValue(entryId, t.id)}
                />
              );

              const concernGroups = concerns
                .map((c) => ({ ...c, trackers: activeTrackers.filter((t) => (t.concernIds || []).includes(c.id)) }))
                .filter((g) => g.trackers.length > 0);
              const ungrouped = activeTrackers.filter((t) => !(t.concernIds || []).length);

              if (concernGroups.length === 0) {
                // No concerns in use yet â the toggle would be pointless, just show the flat list.
                return activeTrackers.map((t) => renderCard(t, "flat"));
              }

              return (
                <>
                  <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                    <button
                      onClick={() => setDashboardViewMode("all")}
                      style={{ ...toggleBtn, padding: "6px 12px", fontSize: 12, ...(dashboardViewMode === "all" ? toggleBtnActive : {}) }}
                    >
                      All
                    </button>
                    <button
                      onClick={() => setDashboardViewMode("byConcern")}
                      style={{ ...toggleBtn, padding: "6px 12px", fontSize: 12, ...(dashboardViewMode === "byConcern" ? toggleBtnActive : {}) }}
                    >
                      By health concern
                    </button>
                  </div>

                  {dashboardViewMode === "all"
                    ? activeTrackers.map((t) => renderCard(t, "flat"))
                    : (
                      <>
                        {concernGroups.map((g) => {
                          const periodsForConcern = activeFlaggedPeriods.filter((p) => p.concernId === g.id);
                          return (
                            <div key={g.id} style={{ marginBottom: 16 }}>
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                                <div style={{ fontSize: 14, fontWeight: 700, color: inkSoft, textTransform: "uppercase", letterSpacing: 0.4 }}>
                                  {g.name}
                                </div>
                                <button
                                  onClick={() => openMarkPeriodForm(g.id)}
                                  style={{ background: "none", border: "none", color: blue, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                                >
                                  + Mark a period
                                </button>
                              </div>

                              {periodsForConcern.length > 0 && (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                                  {periodsForConcern.map((p) => (
                                    <span
                                      key={p.id}
                                      style={{
                                        display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12,
                                        background: amberSoft, color: ink, padding: "4px 8px", borderRadius: 999,
                                      }}
                                    >
                                      <strong>{p.label}</strong>: {p.startDate}{p.endDate ? ` â ${p.endDate}` : " (ongoing)"}
                                      <button
                                        aria-label={`Remove ${p.label} period`}
                                        onClick={() => deleteFlaggedPeriod(p.id)}
                                        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", color: inkSoft }}
                                      >
                                        <X size={12} />
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}

                              {markPeriodConcernId === g.id && (
                                <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: 12, marginBottom: 10 }}>
                                  <label style={{ fontSize: 12, fontWeight: 600, color: inkSoft, display: "block", marginBottom: 4 }}>Label</label>
                                  <input
                                    value={periodLabelInput}
                                    onChange={(e) => setPeriodLabelInput(e.target.value)}
                                    placeholder="Relapse, flare-up, etc."
                                    style={{ ...inputStyle, fontSize: 13, padding: "8px 10px", marginBottom: 8 }}
                                  />
                                  <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                                    <div style={{ flex: 1 }}>
                                      <label style={{ fontSize: 12, fontWeight: 600, color: inkSoft, display: "block", marginBottom: 4 }}>Start</label>
                                      <input
                                        type="date"
                                        value={periodStartInput}
                                        onChange={(e) => setPeriodStartInput(e.target.value)}
                                        style={{ ...inputStyle, fontSize: 13, padding: "8px 10px" }}
                                      />
                                    </div>
                                    <div style={{ flex: 1 }}>
                                      <label style={{ fontSize: 12, fontWeight: 600, color: inkSoft, display: "block", marginBottom: 4 }}>End (optional)</label>
                                      <input
                                        type="date"
                                        value={periodEndInput}
                                        onChange={(e) => setPeriodEndInput(e.target.value)}
                                        style={{ ...inputStyle, fontSize: 13, padding: "8px 10px" }}
                                      />
                                    </div>
                                  </div>
                                  <div style={{ display: "flex", gap: 8 }}>
                                    <button
                                      style={{ ...primaryBtnSmall, opacity: periodLabelInput.trim() && periodStartInput ? 1 : 0.5 }}
                                      disabled={!periodLabelInput.trim() || !periodStartInput}
                                      onClick={addFlaggedPeriod}
                                    >
                                      Save
                                    </button>
                                    <button onClick={cancelMarkPeriodForm} style={{ background: "none", border: "none", color: inkSoft, fontSize: 13, cursor: "pointer" }}>
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              )}

                              {g.trackers.map((t) => renderCard(t, g.id))}

                              {(() => {
                                const concernMedNames = [...new Set(activeMeds.filter((m) => (m.concernIds || []).includes(g.id)).map((m) => m.name))];
                                const concernTreatmentNames = [...new Set(activeTreatments.filter((tr) => (tr.concernIds || []).includes(g.id)).map((tr) => tr.name))];
                                const concernNoteCount = activeNotes.filter((n) => (n.concernIds || []).includes(g.id)).length;
                                if (concernMedNames.length === 0 && concernTreatmentNames.length === 0 && concernNoteCount === 0) return null;
                                return (
                                  <div style={{ fontSize: 12, color: inkSoft, marginTop: 4, marginBottom: 4 }}>
                                    {concernMedNames.length > 0 && <div>Medications: {concernMedNames.join(", ")}</div>}
                                    {concernTreatmentNames.length > 0 && <div>Treatments: {concernTreatmentNames.join(", ")}</div>}
                                    {concernNoteCount > 0 && <div>Notes: {concernNoteCount}</div>}
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })}
                        {ungrouped.length > 0 && (
                          <div>
                            <div style={{ fontSize: 14, fontWeight: 700, color: inkSoft, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 8 }}>
                              Other
                            </div>
                            {ungrouped.map((t) => renderCard(t, "other"))}
                          </div>
                        )}
                      </>
                    )}
                </>
              );
            })()}

            <MedicationSection
              meds={activeMeds}
              medName={medName}
              setMedName={setMedName}
              medDose={medDose}
              setMedDose={setMedDose}
              onAdd={addMedication}
              onDelete={deleteMed}
              onUpdate={updateMed}
              catalogCount={medCatalogCount}
              knownMedNames={knownMedNames}
              concerns={concerns}
            />

            <TreatmentSection
              treatments={activeTreatments}
              treatmentName={treatmentName}
              setTreatmentName={setTreatmentName}
              treatmentDetail={treatmentDetail}
              setTreatmentDetail={setTreatmentDetail}
              treatmentMedNames={treatmentMedNames}
              toggleTreatmentMedName={toggleTreatmentMedName}
              treatmentNewMedName={treatmentNewMedName}
              setTreatmentNewMedName={setTreatmentNewMedName}
              knownMedicationNames={distinctMedNamesDisplay}
              onAdd={addTreatment}
              onDelete={deleteTreatment}
              onUpdate={updateTreatment}
              concerns={concerns}
            />

            <NoteSection
              notes={activeNotes}
              noteText={noteText}
              setNoteText={setNoteText}
              noteConcernIds={noteConcernIds}
              toggleNoteConcern={toggleNoteConcern}
              noteNewConcernName={noteNewConcernName}
              setNoteNewConcernName={setNoteNewConcernName}
              onAdd={addNote}
              onDelete={deleteNote}
              onUpdate={updateNote}
              concerns={concerns}
            />

            <ReportSection
              show={showReport}
              setShow={setShowReport}
              text={reportText}
              onCopy={copyReport}
              copied={reportCopied}
            />
          </>
        )}

        {saveError && (
          <div style={{ ...errorStyle, marginTop: 16 }}>
            Couldn't save changes â your entries are still here in this session, but retry saving before closing the app.
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Subcomponents ----------

function Screen({ title, children }) {
  return (
    <div style={{ background: paper, minHeight: "100vh", color: ink, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <GlobalStyle />
      <div style={{ width: "100%", maxWidth: 380, padding: "0 20px" }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 16, fontFamily: "Georgia, serif" }}>{title}</h1>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: inkSoft, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.4 }}>
        {label}
      </label>
      {children}
    </div>
  );
}

function TrackerCard({ tracker, series, latest, history, unitSystem, meds, treatments, flaggedPeriods, domain, onViewChange, draftValue, onDraftChange, onLog, onArchive, onUpdateEntry, onDeleteEntry }) {
  const unitLabel = tracker.type === "temperature" ? tempUnitLabel(unitSystem) : null;
  const [customTime, setCustomTime] = useState(null); // null = log at "now" (the fast default)
  const [showHistory, setShowHistory] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [editValue, setEditValue] = useState(undefined);
  const [editTime, setEditTime] = useState("");
  const [showQuestionnaireForm, setShowQuestionnaireForm] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const logAt = (value) => onLog(value, customTime);

  function startEdit(entry) {
    setEditingEntryId(entry.id);
    setEditValue(entry.value);
    setEditTime(isoToLocalInput(entry.timestamp));
  }
  function cancelEdit() {
    setEditingEntryId(null);
    setEditValue(undefined);
    setEditTime("");
  }
  function saveEdit() {
    if (editValue === undefined || editValue === "") return;
    const value = tracker.type === "boolean" ? editValue : Number(editValue);
    onUpdateEntry(editingEntryId, value, editTime);
    cancelEdit();
  }
  function formatValue(v) {
    if (tracker.type === "questionnaire") return `${v.score}/${tracker.scaleMax} (${v.band})`;
    if (typeof v === "boolean") return v ? "Present" : "Absent";
    if (tracker.type === "temperature") return `${displayTemp(v, unitSystem).toFixed(1)}${unitLabel}`;
    return `${v}`;
  }
  const lastSummary = latest ? `${formatValue(latest.values[tracker.id])}${unitLabel || ""} Â· ${fmtTimeShort(latest.timestamp)}` : "No readings yet";

  const historyShown = showAllHistory ? history : history.slice(0, 6);

  return (
    <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: 14, marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: collapsed ? 0 : 8 }}>
        <button
          onClick={() => setCollapsed((c) => !c)}
          style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}
        >
          <ChevronLeft size={16} color={inkSoft} style={{ transform: collapsed ? "rotate(-90deg)" : "rotate(-90deg) scaleY(-1)", flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{tracker.name}</div>
            {collapsed && <div style={{ fontSize: 12, color: inkSoft }}>{lastSummary}</div>}
          </div>
        </button>
        <button aria-label={`Archive ${tracker.name}`} onClick={onArchive} style={iconBtn}>
          <Trash2 size={16} color={inkSoft} />
        </button>
      </div>

      {!collapsed && (
      <>
      <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
        <Sparkline points={series} kind={tracker.type} unitSystem={unitSystem} scaleMax={tracker.scaleMax} meds={tracker.type !== "boolean" ? meds : null} treatments={tracker.type !== "boolean" ? treatments : null} flaggedPeriods={flaggedPeriods} domain={domain} onViewChange={onViewChange} />
        <div style={{ flex: 1, minWidth: 140 }}>
          {tracker.type === "temperature" && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                placeholder={unitSystem === "imperial" ? "98.6" : "37.0"}
                value={draftValue ?? ""}
                onChange={(e) => onDraftChange(e.target.value === "" ? "" : parseFloat(e.target.value))}
                style={{ ...inputStyle, width: 90 }}
              />
              <span style={{ fontSize: 13, color: inkSoft }}>{unitLabel}</span>
              <button style={primaryBtnSmall} onClick={() => draftValue !== undefined && draftValue !== "" && logAt(draftValue)}>
                Log
              </button>
            </div>
          )}
          {tracker.type === "number" && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                placeholder="0"
                value={draftValue ?? ""}
                onChange={(e) => onDraftChange(e.target.value === "" ? "" : parseFloat(e.target.value))}
                style={{ ...inputStyle, width: 90 }}
              />
              <button style={primaryBtnSmall} onClick={() => draftValue !== undefined && draftValue !== "" && logAt(draftValue)}>
                Log
              </button>
            </div>
          )}
          {tracker.type === "scale" && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {Array.from({ length: (tracker.scaleMax || 5) + 1 }, (_, n) => n).map((n) => (
                <button key={n} style={scaleBtn} onClick={() => logAt(n)}>{n}</button>
              ))}
            </div>
          )}
          {tracker.type === "boolean" && (
            <div style={{ display: "flex", gap: 8 }}>
              <button style={{ ...scaleBtn, width: "auto", padding: "8px 14px" }} onClick={() => logAt(true)}>Present</button>
              <button style={{ ...scaleBtn, width: "auto", padding: "8px 14px" }} onClick={() => logAt(false)}>Absent</button>
            </div>
          )}
          {tracker.type === "questionnaire" && (() => {
            const questionnaire = QUESTIONNAIRES.find((q) => q.id === tracker.questionnaireId);
            if (!questionnaire) return <div style={{ fontSize: 12, color: red }}>Questionnaire not found.</div>;
            return showQuestionnaireForm ? (
              <QuestionnaireForm
                questionnaire={questionnaire}
                onCancel={() => setShowQuestionnaireForm(false)}
                onSubmit={(responses) => {
                  const { score, band } = scoreQuestionnaire(questionnaire, responses);
                  onLog({ score, band, responses }, null);
                  setShowQuestionnaireForm(false);
                }}
              />
            ) : (
              <button style={primaryBtnSmall} onClick={() => setShowQuestionnaireForm(true)}>
                Take questionnaire
              </button>
            );
          })()}

          {tracker.type !== "questionnaire" && (customTime === null ? (
            <button
              onClick={() => setCustomTime(nowForInput())}
              style={{ background: "none", border: "none", color: blue, fontSize: 12, fontWeight: 600, padding: "6px 0 0", cursor: "pointer" }}
            >
              Log for a different time
            </button>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6 }}>
              <input
                type="datetime-local"
                value={customTime}
                onChange={(e) => setCustomTime(e.target.value)}
                style={{ ...inputStyle, padding: "6px 8px", fontSize: 12, flex: 1 }}
              />
              <button onClick={() => setCustomTime(null)} style={{ background: "none", border: "none", color: inkSoft, fontSize: 12, cursor: "pointer" }}>
                Use now
              </button>
            </div>
          ))}

          {latest && (
            <div style={{ fontSize: 12, color: inkSoft, marginTop: 6 }}>
              Last: {tracker.type === "questionnaire"
                ? `${latest.values[tracker.id].score}/${tracker.scaleMax} (${latest.values[tracker.id].band})`
                : typeof latest.values[tracker.id] === "boolean"
                  ? (latest.values[tracker.id] ? "Present" : "Absent")
                  : tracker.type === "temperature"
                    ? displayTemp(latest.values[tracker.id], unitSystem).toFixed(1)
                    : latest.values[tracker.id]}
              {unitLabel || ""} Â· {fmtTimeShort(latest.timestamp)}
            </div>
          )}
        </div>
      </div>

      {history.length > 0 && (
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${paperDark}` }}>
          <button
            onClick={() => setShowHistory((s) => !s)}
            style={{ background: "none", border: "none", color: blue, fontSize: 12, fontWeight: 600, padding: 0, cursor: "pointer" }}
          >
            {showHistory ? "Hide history" : `History (${history.length})`}
          </button>

          {showHistory && (
            <div style={{ marginTop: 8 }}>
              {historyShown.map((entry) => (
                <div key={entry.id} style={{ padding: "6px 0", borderBottom: `1px solid ${paperDark}` }}>
                  {tracker.type === "questionnaire" ? (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", fontSize: 13 }}>
                      <span>{formatValue(entry.value)}</span>
                      <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{ color: inkSoft }}>{fmtTime(entry.timestamp)}</span>
                        <button
                          aria-label="Delete this questionnaire result"
                          onClick={() => onDeleteEntry(entry.id)}
                          style={{ background: "none", border: "none", color: red, fontSize: 12, cursor: "pointer" }}
                        >
                          Delete
                        </button>
                      </span>
                    </div>
                  ) : editingEntryId === entry.id ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {tracker.type === "temperature" && (
                        <input
                          type="number" inputMode="decimal" step="0.1"
                          value={editValue ?? ""}
                          onChange={(e) => setEditValue(e.target.value)}
                          style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, width: 90 }}
                        />
                      )}
                      {tracker.type === "number" && (
                        <input
                          type="number" inputMode="decimal" step="any"
                          value={editValue ?? ""}
                          onChange={(e) => setEditValue(e.target.value)}
                          style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, width: 90 }}
                        />
                      )}
                      {tracker.type === "scale" && (
                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                          {Array.from({ length: (tracker.scaleMax || 5) + 1 }, (_, n) => n).map((n) => (
                            <button
                              key={n}
                              onClick={() => setEditValue(n)}
                              style={{
                                ...scaleBtn, width: 30, height: 30, fontSize: 12,
                                background: editValue === n ? teal : paper,
                                color: editValue === n ? "white" : ink,
                                borderColor: editValue === n ? teal : border,
                              }}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                      )}
                      {tracker.type === "boolean" && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            onClick={() => setEditValue(true)}
                            style={{ ...scaleBtn, width: "auto", padding: "6px 10px", fontSize: 12, background: editValue === true ? teal : paper, color: editValue === true ? "white" : ink, borderColor: editValue === true ? teal : border }}
                          >
                            Present
                          </button>
                          <button
                            onClick={() => setEditValue(false)}
                            style={{ ...scaleBtn, width: "auto", padding: "6px 10px", fontSize: 12, background: editValue === false ? teal : paper, color: editValue === false ? "white" : ink, borderColor: editValue === false ? teal : border }}
                          >
                            Absent
                          </button>
                        </div>
                      )}
                      <input
                        type="datetime-local"
                        value={editTime}
                        onChange={(e) => setEditTime(e.target.value)}
                        style={{ ...inputStyle, padding: "6px 8px", fontSize: 12 }}
                      />
                      <div style={{ display: "flex", gap: 8 }}>
                        <button onClick={saveEdit} style={{ ...primaryBtnSmall, padding: "6px 12px", fontSize: 12 }}>Save</button>
                        <button onClick={cancelEdit} style={{ background: "none", border: "none", color: inkSoft, fontSize: 12, cursor: "pointer" }}>Cancel</button>
                        <button
                          onClick={() => { onDeleteEntry(entry.id); cancelEdit(); }}
                          style={{ background: "none", border: "none", color: red, fontSize: 12, cursor: "pointer", marginLeft: "auto" }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => startEdit(entry)}
                      style={{ display: "flex", justifyContent: "space-between", width: "100%", background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 13 }}
                    >
                      <span>{formatValue(entry.value)}</span>
                      <span style={{ color: inkSoft }}>{fmtTime(entry.timestamp)}</span>
                    </button>
                  )}
                </div>
              ))}
              {!showAllHistory && history.length > 6 && (
                <button
                  onClick={() => setShowAllHistory(true)}
                  style={{ background: "none", border: "none", color: blue, fontSize: 12, fontWeight: 600, padding: "6px 0 0", cursor: "pointer" }}
                >
                  Show {history.length - 6} more
                </button>
              )}
            </div>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
}

function QuestionnaireForm({ questionnaire, onSubmit, onCancel }) {
  const [responses, setResponses] = useState({});
  const allAnswered = questionnaire.questions.every((q) => responses[q.id] !== undefined);

  return (
    <div style={{ background: paper, border: `1px solid ${border}`, borderRadius: 12, padding: 12, marginTop: 8 }}>
      {questionnaire.questions.map((q, i) => (
        <div key={q.id} style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            {i + 1}. {q.text}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {questionnaire.scale.labels.map((label, val) => (
              <button
                key={val}
                onClick={() => setResponses((prev) => ({ ...prev, [q.id]: val }))}
                style={{
                  ...toggleBtn, textAlign: "left", padding: "8px 10px", fontSize: 12,
                  ...(responses[q.id] === val ? toggleBtnActive : {}),
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8 }}>
        <button
          style={{ ...primaryBtnSmall, opacity: allAnswered ? 1 : 0.5 }}
          disabled={!allAnswered}
          onClick={() => onSubmit(responses)}
        >
          Submit
        </button>
        <button onClick={onCancel} style={{ background: "none", border: "none", color: inkSoft, fontSize: 13, cursor: "pointer" }}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function ConcernPicker({ concerns, selectedConcernIds, toggleConcernSelection, newConcernName, setNewConcernName }) {
  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: `1px solid ${paperDark}` }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Health concern (optional)</div>
      <p style={{ fontSize: 12, color: inkSoft, margin: "0 0 8px" }}>
        Group this under a concern so you can view it together with related trackers â a symptom can belong to more than one.
      </p>
      {concerns.length > 0 && (
        <div style={{ marginBottom: 8 }}>
          {concerns.map((c) => (
            <label key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 2px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={selectedConcernIds.includes(c.id)}
                onChange={() => toggleConcernSelection(c.id)}
                style={{ width: 18, height: 18, accentColor: teal }}
              />
              <span style={{ fontSize: 14 }}>{c.name}</span>
            </label>
          ))}
        </div>
      )}
      <input
        placeholder="New concern, e.g. Cold / Flu"
        value={newConcernName}
        onChange={(e) => setNewConcernName(e.target.value)}
        style={{ ...inputStyle, fontSize: 13, padding: "8px 10px" }}
      />
    </div>
  );
}

function TemplatePicker({
  query, setQuery, templates, remainingSlots, openTemplateId, openTemplate, selectedTrackerNames, toggleTrackerSelection, addSelectedTrackers, onClose,
  concerns, selectedConcernIds, toggleConcernSelection, newConcernName, setNewConcernName,
  customDefs, selectExistingCustomDef, selectQuestionnaire,
  showCustomTrackerForm, startCustomTrackerFlow, cancelCustomTrackerForm,
  customTrackerNameInput, setCustomTrackerNameInput, customTrackerType, setCustomTrackerType, confirmCustomTrackerDetails,
  pendingCustomTracker, cancelPendingCustomTracker, addPendingCustomTracker,
}) {
  const activeTemplate = templates.find((t) => t.id === openTemplateId) || TEMPLATES.find((t) => t.id === openTemplateId);

  // ---------- Custom tracker: name + type form ----------
  if (showCustomTrackerForm) {
    const TYPE_OPTIONS = [
      { key: "scale", label: "Rate severity (0â5)" },
      { key: "boolean", label: "Yes / No" },
      { key: "number", label: "Number" },
    ];
    return (
      <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <button aria-label="Back" style={iconBtn} onClick={cancelCustomTrackerForm}>
            <ChevronLeft size={20} />
          </button>
          <div style={{ fontSize: 18, fontWeight: 700 }}>Custom symptom</div>
        </div>
        <div style={{ marginTop: 12 }}>
          <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>Name</label>
          <input
            placeholder="e.g. Joint pain"
            value={customTrackerNameInput}
            onChange={(e) => setCustomTrackerNameInput(e.target.value)}
            style={{ ...inputStyle, marginBottom: 14 }}
            autoFocus
          />
          <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>How should this be logged?</label>
          {TYPE_OPTIONS.map((opt) => (
            <label key={opt.key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 4px", borderBottom: `1px solid ${paperDark}`, cursor: "pointer" }}>
              <input
                type="radio"
                name="customTrackerType"
                checked={customTrackerType === opt.key}
                onChange={() => setCustomTrackerType(opt.key)}
                style={{ width: 18, height: 18, accentColor: teal }}
              />
              <span style={{ fontSize: 15 }}>{opt.label}</span>
            </label>
          ))}
        </div>
        <button
          style={{ ...primaryBtn, marginTop: 16, opacity: customTrackerNameInput.trim() ? 1 : 0.5 }}
          disabled={!customTrackerNameInput.trim()}
          onClick={confirmCustomTrackerDetails}
        >
          Continue
        </button>
      </div>
    );
  }

  // ---------- Custom tracker (new or reused): concern step + add ----------
  if (pendingCustomTracker) {
    const overLimit = remainingSlots <= 0;
    return (
      <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <button aria-label="Back" style={iconBtn} onClick={cancelPendingCustomTracker}>
            <ChevronLeft size={20} />
          </button>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{pendingCustomTracker.name}</div>
        </div>
        <ConcernPicker
          concerns={concerns}
          selectedConcernIds={selectedConcernIds}
          toggleConcernSelection={toggleConcernSelection}
          newConcernName={newConcernName}
          setNewConcernName={setNewConcernName}
        />
        {overLimit && (
          <div style={{ ...errorStyle, marginTop: 10 }}>
            You've reached the free plan's {MAX_TRACKERS}-tracker limit. Archive an existing tracker to add a new one.
          </div>
        )}
        <button
          style={{ ...primaryBtn, marginTop: 14, opacity: overLimit ? 0.5 : 1 }}
          disabled={overLimit}
          onClick={addPendingCustomTracker}
        >
          Add tracker
        </button>
      </div>
    );
  }

  // ---------- Official template: tracker checklist + concern step ----------
  if (openTemplateId && activeTemplate) {
    const overLimit = selectedTrackerNames.length > remainingSlots;
    return (
      <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <button aria-label="Back" style={iconBtn} onClick={() => openTemplate(null)}>
            <ChevronLeft size={20} />
          </button>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{activeTemplate.label}</div>
        </div>
        <p style={{ fontSize: 13, color: inkSoft, margin: "4px 0 12px" }}>Choose which to track â up to {remainingSlots} on the free plan.</p>
        {activeTemplate.trackers.map((tr) => {
          const checked = selectedTrackerNames.includes(tr.name);
          return (
            <label key={tr.name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 4px", borderBottom: `1px solid ${paperDark}`, cursor: "pointer" }}>
              <input type="checkbox" checked={checked} onChange={() => toggleTrackerSelection(tr.name)} style={{ width: 20, height: 20, accentColor: teal }} />
              <span style={{ fontSize: 15 }}>{tr.name}</span>
            </label>
          );
        })}

        <ConcernPicker
          concerns={concerns}
          selectedConcernIds={selectedConcernIds}
          toggleConcernSelection={toggleConcernSelection}
          newConcernName={newConcernName}
          setNewConcernName={setNewConcernName}
        />

        {overLimit && (
          <div style={{ ...errorStyle, marginTop: 10 }}>
            Free plan: {remainingSlots} tracker{remainingSlots === 1 ? "" : "s"} available â uncheck one to continue.
          </div>
        )}
        {remainingSlots === 0 && (
          <div style={{ ...errorStyle, marginTop: 10 }}>
            You've reached the free plan's {MAX_TRACKERS}-tracker limit. Archive an existing tracker to add a new one.
          </div>
        )}
        <button
          style={{ ...primaryBtn, marginTop: 14, opacity: selectedTrackerNames.length === 0 || overLimit || remainingSlots === 0 ? 0.5 : 1 }}
          disabled={selectedTrackerNames.length === 0 || overLimit || remainingSlots === 0}
          onClick={addSelectedTrackers}
        >
          Add {selectedTrackerNames.length || ""} tracker{selectedTrackerNames.length === 1 ? "" : "s"}
        </button>
      </div>
    );
  }

  // ---------- Browse: search, "Your trackers", official templates, add-custom ----------
  const noMatches = templates.length === 0 && customDefs.length === 0;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
        <button aria-label="Close" style={iconBtn} onClick={onClose}>
          <X size={20} />
        </button>
        <div style={{ fontSize: 18, fontWeight: 700 }}>Track a symptom</div>
      </div>
      <div style={{ position: "relative", marginBottom: 14 }}>
        <Search size={16} color={inkSoft} style={{ position: "absolute", left: 12, top: 14 }} />
        <input
          placeholder="Search â cough, rash, headache..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ ...inputStyle, paddingLeft: 34 }}
          autoFocus
        />
      </div>

      {customDefs.length > 0 && (
        <>
          <div style={{ fontSize: 12, fontWeight: 700, color: inkSoft, textTransform: "uppercase", letterSpacing: 0.4, margin: "0 0 8px" }}>
            Your trackers
          </div>
          {customDefs.map((d) => (
            <button key={d.id} style={templateRow} onClick={() => selectExistingCustomDef(d)}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{d.name}</div>
              <div style={{ fontSize: 12, color: inkSoft, marginTop: 2 }}>
                {d.type === "scale" ? `Severity 0â${d.scaleMax || 5}` : d.type === "boolean" ? "Yes / No" : "Number"}
              </div>
            </button>
          ))}
        </>
      )}

      {availableQuestionnaires.length > 0 && (
        <>
          <div style={{ fontSize: 12, fontWeight: 700, color: inkSoft, textTransform: "uppercase", letterSpacing: 0.4, margin: "14px 0 8px" }}>
            Questionnaires
          </div>
          {availableQuestionnaires.map((q) => (
            <button key={q.id} style={templateRow} onClick={() => selectQuestionnaire(q)}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{q.name}</div>
              <div style={{ fontSize: 12, color: inkSoft, marginTop: 2 }}>{q.description}</div>
            </button>
          ))}
        </>
      )}

      {CATEGORY_ORDER.map((cat) => {
        const inCategory = templates.filter((t) => (t.category || []).includes(cat));
        if (inCategory.length === 0) return null;
        return (
          <div key={cat}>
            <div style={{ fontSize: 12, fontWeight: 700, color: inkSoft, textTransform: "uppercase", letterSpacing: 0.4, margin: "14px 0 8px" }}>
              {cat}
            </div>
            {inCategory.map((t) => (
              <button key={`${cat}-${t.id}`} style={templateRow} onClick={() => openTemplate(t.id)}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{t.label}</div>
                <div style={{ fontSize: 12, color: inkSoft, marginTop: 2 }}>{t.description}</div>
              </button>
            ))}
          </div>
        );
      })}

      {noMatches && query.trim() ? (
        <button style={templateRow} onClick={() => startCustomTrackerFlow(query.trim())}>
          <div style={{ fontSize: 15, fontWeight: 700, color: blue }}>No matches for "{query.trim()}"</div>
          <div style={{ fontSize: 12, color: inkSoft, marginTop: 2 }}>Track it as a custom symptom instead</div>
        </button>
      ) : (
        <button
          onClick={() => startCustomTrackerFlow("")}
          style={{ ...linkBtn, marginTop: 10, background: "none", textAlign: "center" }}
        >
          Don't see it? Add a custom symptom
        </button>
      )}
    </div>
  );
}

function MedicationSection({ meds, medName, setMedName, medDose, setMedDose, onAdd, onDelete, onUpdate, catalogCount, knownMedNames, concerns }) {
  const sorted = [...meds].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 6);
  const grouped = groupMedsByDisplayTime(sorted);
  const isNewDistinct = medName.trim() && !knownMedNames.includes(medName.trim().toLowerCase());
  const atCap = isNewDistinct && catalogCount >= MAX_MEDICATIONS;
  const [customTime, setCustomTime] = useState(null); // null = log at "now" (the fast default)
  const [editingMedId, setEditingMedId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editDose, setEditDose] = useState("");
  const [editTime, setEditTime] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [medConcernIds, setMedConcernIds] = useState([]);
  const [medNewConcernName, setMedNewConcernName] = useState("");
  const [editConcernIds, setEditConcernIds] = useState([]);
  const [editNewConcernName, setEditNewConcernName] = useState("");

  function toggleMedConcern(id) {
    setMedConcernIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }
  function toggleEditMedConcern(id) {
    setEditConcernIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }
  function startEdit(m) {
    setEditingMedId(m.id);
    setEditName(m.name);
    setEditDose(m.dose || "");
    setEditTime(isoToLocalInput(m.timestamp));
    setEditConcernIds(m.concernIds || []);
    setEditNewConcernName("");
  }
  function cancelEdit() {
    setEditingMedId(null);
    setEditName("");
    setEditDose("");
    setEditTime("");
    setEditConcernIds([]);
    setEditNewConcernName("");
  }
  function saveEdit() {
    if (!editName.trim()) return;
    onUpdate(editingMedId, editName.trim(), editDose.trim(), editTime, editConcernIds, editNewConcernName);
    cancelEdit();
  }

  return (
    <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: 14, marginTop: 20, marginBottom: 16 }}>
      <button
        onClick={() => setCollapsed((c) => !c)}
        style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", marginBottom: collapsed ? 0 : 10 }}
      >
        <ChevronLeft size={16} color={inkSoft} style={{ transform: collapsed ? "rotate(-90deg)" : "rotate(-90deg) scaleY(-1)", flexShrink: 0 }} />
        <div style={{ fontSize: 16, fontWeight: 700 }}>Medications{collapsed && meds.length > 0 ? ` (${meds.length})` : ""}</div>
      </button>
      {!collapsed && (
      <>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <input placeholder="Ibuprofen" value={medName} onChange={(e) => setMedName(e.target.value)} style={{ ...inputStyle, flex: 1.4 }} />
        <input placeholder="200 mg" value={medDose} onChange={(e) => setMedDose(e.target.value)} style={{ ...inputStyle, flex: 1 }} />
      </div>
      {atCap && (
        <div style={{ ...errorStyle, marginBottom: 8 }}>Free plan: 15 medications tracked. Delete an unused one to add a new name.</div>
      )}
      <ConcernPicker
        concerns={concerns}
        selectedConcernIds={medConcernIds}
        toggleConcernSelection={toggleMedConcern}
        newConcernName={medNewConcernName}
        setNewConcernName={setMedNewConcernName}
      />
      {customTime === null ? (
        <button
          onClick={() => setCustomTime(nowForInput())}
          style={{ background: "none", border: "none", color: blue, fontSize: 12, fontWeight: 600, padding: "0 0 8px", cursor: "pointer", display: "block" }}
        >
          Log for a different time
        </button>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
          <input
            type="datetime-local"
            value={customTime}
            onChange={(e) => setCustomTime(e.target.value)}
            style={{ ...inputStyle, padding: "6px 8px", fontSize: 12, flex: 1 }}
          />
          <button onClick={() => setCustomTime(null)} style={{ background: "none", border: "none", color: inkSoft, fontSize: 12, cursor: "pointer" }}>
            Use now
          </button>
        </div>
      )}
      <button
        style={{ ...primaryBtnSmall, opacity: !medName.trim() || atCap ? 0.5 : 1 }}
        disabled={!medName.trim() || atCap}
        onClick={() => {
          onAdd(customTime, medConcernIds, medNewConcernName);
          setCustomTime(null);
          setMedConcernIds([]);
          setMedNewConcernName("");
        }}
      >
        Add medication
      </button>
      {grouped.length > 0 && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${paperDark}` }}>
          {grouped.map((g) => (
            <div key={g.label + g.items[0].id} style={{ padding: "6px 0" }}>
              <div style={{ color: inkSoft, fontSize: 12, marginBottom: 2 }}>{g.label}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                {g.items.map((m, i) =>
                  editingMedId === m.id ? (
                    <div key={m.id} style={{ width: "100%", background: paper, border: `1px solid ${border}`, borderRadius: 10, padding: 8, marginTop: 4 }}>
                      <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                        <input value={editName} onChange={(e) => setEditName(e.target.value)} style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, flex: 1.4 }} />
                        <input value={editDose} onChange={(e) => setEditDose(e.target.value)} style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, flex: 1 }} />
                      </div>
                      <ConcernPicker
                        concerns={concerns}
                        selectedConcernIds={editConcernIds}
                        toggleConcernSelection={toggleEditMedConcern}
                        newConcernName={editNewConcernName}
                        setNewConcernName={setEditNewConcernName}
                      />
                      <input
                        type="datetime-local"
                        value={editTime}
                        onChange={(e) => setEditTime(e.target.value)}
                        style={{ ...inputStyle, padding: "6px 8px", fontSize: 12, width: "100%", marginTop: 8, marginBottom: 6 }}
                      />
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <button onClick={saveEdit} style={{ ...primaryBtnSmall, padding: "6px 12px", fontSize: 12 }}>Save</button>
                        <button onClick={cancelEdit} style={{ background: "none", border: "none", color: inkSoft, fontSize: 12, cursor: "pointer" }}>Cancel</button>
                        <button
                          onClick={() => { onDelete(m.id); cancelEdit(); }}
                          style={{ background: "none", border: "none", color: red, fontSize: 12, cursor: "pointer", marginLeft: "auto" }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <span key={m.id} style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 14 }}>
                      {i > 0 && <span style={{ color: inkSoft, marginRight: 2 }}>,</span>}
                      <button onClick={() => startEdit(m)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 14, color: ink, textDecoration: "underline", textDecorationColor: border }}>
                        {medLabel(m)}
                      </button>
                    </span>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}

function TreatmentSection({
  treatments, treatmentName, setTreatmentName, treatmentDetail, setTreatmentDetail,
  treatmentMedNames, toggleTreatmentMedName, treatmentNewMedName, setTreatmentNewMedName, knownMedicationNames,
  onAdd, onDelete, onUpdate, concerns,
}) {
  const sorted = [...treatments].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 6);
  const grouped = groupMedsByDisplayTime(sorted); // same time-grouping helper works for any {name, dose, timestamp}-shaped item
  const [customTime, setCustomTime] = useState(null); // null = log at "now" (the fast default)
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editDetail, setEditDetail] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editMedNames, setEditMedNames] = useState([]);
  const [editNewMedName, setEditNewMedName] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [treatmentConcernIds, setTreatmentConcernIds] = useState([]);
  const [treatmentNewConcernName, setTreatmentNewConcernName] = useState("");
  const [editConcernIds, setEditConcernIds] = useState([]);
  const [editNewConcernName, setEditNewConcernName] = useState("");

  function toggleTreatmentConcern(id) {
    setTreatmentConcernIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }
  function toggleEditConcern(id) {
    setEditConcernIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }
  function startEdit(t) {
    setEditingId(t.id);
    setEditName(t.name);
    setEditDetail(t.dose || "");
    setEditTime(isoToLocalInput(t.timestamp));
    setEditMedNames(t.medicationNames || []);
    setEditNewMedName("");
    setEditConcernIds(t.concernIds || []);
    setEditNewConcernName("");
  }
  function cancelEdit() {
    setEditingId(null);
    setEditName("");
    setEditDetail("");
    setEditTime("");
    setEditMedNames([]);
    setEditNewMedName("");
    setEditConcernIds([]);
    setEditNewConcernName("");
  }
  function toggleEditMedName(name) {
    setEditMedNames((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }
  function saveEdit() {
    if (!editName.trim()) return;
    const typed = editNewMedName.trim();
    const finalNames = [...editMedNames];
    if (typed && !finalNames.some((n) => n.toLowerCase() === typed.toLowerCase())) finalNames.push(typed);
    onUpdate(editingId, editName.trim(), editDetail.trim(), editTime, finalNames, editConcernIds, editNewConcernName);
    cancelEdit();
  }

  const medPickerChip = (name, checked, onToggle) => (
    <button
      key={name}
      onClick={onToggle}
      style={{
        ...toggleBtn, padding: "5px 10px", fontSize: 12,
        ...(checked ? toggleBtnActive : {}),
      }}
    >
      {name}
    </button>
  );

  return (
    <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: 14, marginTop: 20, marginBottom: 16 }}>
      <button
        onClick={() => setCollapsed((c) => !c)}
        style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", marginBottom: collapsed ? 0 : 4 }}
      >
        <ChevronLeft size={16} color={inkSoft} style={{ transform: collapsed ? "rotate(-90deg)" : "rotate(-90deg) scaleY(-1)", flexShrink: 0 }} />
        <div style={{ fontSize: 16, fontWeight: 700 }}>Treatments{collapsed && treatments.length > 0 ? ` (${treatments.length})` : ""}</div>
      </button>
      {!collapsed && (
      <>
      <p style={{ fontSize: 12, color: inkSoft, margin: "0 0 10px" }}>
        ECT, ketamine or chemo infusions, physical therapy, or anything else administered rather than self-taken.
      </p>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <input placeholder="Physical therapy" value={treatmentName} onChange={(e) => setTreatmentName(e.target.value)} style={{ ...inputStyle, flex: 1.4 }} />
        <input placeholder="Detail (optional)" value={treatmentDetail} onChange={(e) => setTreatmentDetail(e.target.value)} style={{ ...inputStyle, flex: 1 }} />
      </div>

      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: inkSoft, marginBottom: 4 }}>Medications given (optional)</div>
        {knownMedicationNames.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
            {knownMedicationNames.map((name) =>
              medPickerChip(name, treatmentMedNames.includes(name), () => toggleTreatmentMedName(name))
            )}
          </div>
        )}
        <input
          placeholder="New medication name"
          value={treatmentNewMedName}
          onChange={(e) => setTreatmentNewMedName(e.target.value)}
          style={{ ...inputStyle, fontSize: 13, padding: "6px 8px" }}
        />
      </div>

      <ConcernPicker
        concerns={concerns}
        selectedConcernIds={treatmentConcernIds}
        toggleConcernSelection={toggleTreatmentConcern}
        newConcernName={treatmentNewConcernName}
        setNewConcernName={setTreatmentNewConcernName}
      />

      {customTime === null ? (
        <button
          onClick={() => setCustomTime(nowForInput())}
          style={{ background: "none", border: "none", color: blue, fontSize: 12, fontWeight: 600, padding: "0 0 8px", cursor: "pointer", display: "block" }}
        >
          Log for a different time
        </button>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
          <input
            type="datetime-local"
            value={customTime}
            onChange={(e) => setCustomTime(e.target.value)}
            style={{ ...inputStyle, padding: "6px 8px", fontSize: 12, flex: 1 }}
          />
          <button onClick={() => setCustomTime(null)} style={{ background: "none", border: "none", color: inkSoft, fontSize: 12, cursor: "pointer" }}>
            Use now
          </button>
        </div>
      )}
      <button
        style={{ ...primaryBtnSmall, opacity: !treatmentName.trim() ? 0.5 : 1 }}
        disabled={!treatmentName.trim()}
        onClick={() => {
          onAdd(customTime, treatmentConcernIds, treatmentNewConcernName);
          setCustomTime(null);
          setTreatmentConcernIds([]);
          setTreatmentNewConcernName("");
        }}
      >
        Add treatment
      </button>
      {grouped.length > 0 && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${paperDark}` }}>
          {grouped.map((g) => (
            <div key={g.label + g.items[0].id} style={{ padding: "6px 0" }}>
              <div style={{ color: inkSoft, fontSize: 12, marginBottom: 2 }}>{g.label}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                {g.items.map((t, i) =>
                  editingId === t.id ? (
                    <div key={t.id} style={{ width: "100%", background: paper, border: `1px solid ${border}`, borderRadius: 10, padding: 8, marginTop: 4 }}>
                      <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                        <input value={editName} onChange={(e) => setEditName(e.target.value)} style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, flex: 1.4 }} />
                        <input value={editDetail} onChange={(e) => setEditDetail(e.target.value)} style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, flex: 1 }} />
                      </div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: inkSoft, marginBottom: 4 }}>Medications given</div>
                      {knownMedicationNames.length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                          {knownMedicationNames.map((name) =>
                            medPickerChip(name, editMedNames.includes(name), () => toggleEditMedName(name))
                          )}
                        </div>
                      )}
                      <input
                        placeholder="New medication name"
                        value={editNewMedName}
                        onChange={(e) => setEditNewMedName(e.target.value)}
                        style={{ ...inputStyle, fontSize: 12, padding: "6px 8px", marginBottom: 6 }}
                      />
                      <ConcernPicker
                        concerns={concerns}
                        selectedConcernIds={editConcernIds}
                        toggleConcernSelection={toggleEditConcern}
                        newConcernName={editNewConcernName}
                        setNewConcernName={setEditNewConcernName}
                      />
                      <input
                        type="datetime-local"
                        value={editTime}
                        onChange={(e) => setEditTime(e.target.value)}
                        style={{ ...inputStyle, padding: "6px 8px", fontSize: 12, width: "100%", marginTop: 8, marginBottom: 6 }}
                      />
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <button onClick={saveEdit} style={{ ...primaryBtnSmall, padding: "6px 12px", fontSize: 12 }}>Save</button>
                        <button onClick={cancelEdit} style={{ background: "none", border: "none", color: inkSoft, fontSize: 12, cursor: "pointer" }}>Cancel</button>
                        <button
                          onClick={() => { onDelete(t.id); cancelEdit(); }}
                          style={{ background: "none", border: "none", color: red, fontSize: 12, cursor: "pointer", marginLeft: "auto" }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <span key={t.id} style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 14 }}>
                      {i > 0 && <span style={{ color: inkSoft, marginRight: 2 }}>,</span>}
                      <button onClick={() => startEdit(t)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 14, color: ink, textDecoration: "underline", textDecorationColor: border }}>
                        {medLabel(t)}{t.medicationNames && t.medicationNames.length > 0 ? ` (with ${t.medicationNames.join(", ")})` : ""}
                      </button>
                    </span>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}

function NoteSection({ notes, noteText, setNoteText, noteConcernIds, toggleNoteConcern, noteNewConcernName, setNoteNewConcernName, onAdd, onDelete, onUpdate, concerns }) {
  const sorted = [...notes].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 8);
  const [customTime, setCustomTime] = useState(null); // null = log at "now" (the fast default)
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editConcernIds, setEditConcernIds] = useState([]);
  const [editNewConcernName, setEditNewConcernName] = useState("");
  const [collapsed, setCollapsed] = useState(false);

  function toggleEditConcern(id) {
    setEditConcernIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }
  function startEdit(n) {
    setEditingId(n.id);
    setEditText(n.text);
    setEditTime(isoToLocalInput(n.timestamp));
    setEditConcernIds(n.concernIds || []);
    setEditNewConcernName("");
  }
  function cancelEdit() {
    setEditingId(null);
    setEditText("");
    setEditTime("");
    setEditConcernIds([]);
    setEditNewConcernName("");
  }
  function saveEdit() {
    if (!editText.trim()) return;
    onUpdate(editingId, editText.trim(), editTime, editConcernIds, editNewConcernName);
    cancelEdit();
  }

  return (
    <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: 14, marginTop: 20, marginBottom: 16 }}>
      <button
        onClick={() => setCollapsed((c) => !c)}
        style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", marginBottom: collapsed ? 0 : 4 }}
      >
        <ChevronLeft size={16} color={inkSoft} style={{ transform: collapsed ? "rotate(-90deg)" : "rotate(-90deg) scaleY(-1)", flexShrink: 0 }} />
        <div style={{ fontSize: 16, fontWeight: 700 }}>Notes{collapsed && notes.length > 0 ? ` (${notes.length})` : ""}</div>
      </button>
      {!collapsed && (
      <>
      <p style={{ fontSize: 12, color: inkSoft, margin: "0 0 10px" }}>
        Time-grounded context that doesn't fit a tracker â how the day went, what changed, anything worth remembering later.
      </p>
      <textarea
        placeholder="What's worth noting right now?"
        value={noteText}
        onChange={(e) => setNoteText(e.target.value)}
        rows={2}
        style={{ ...inputStyle, width: "100%", resize: "vertical", marginBottom: 8, fontFamily: "inherit" }}
      />
      <ConcernPicker
        concerns={concerns}
        selectedConcernIds={noteConcernIds}
        toggleConcernSelection={toggleNoteConcern}
        newConcernName={noteNewConcernName}
        setNewConcernName={setNoteNewConcernName}
      />
      {customTime === null ? (
        <button
          onClick={() => setCustomTime(nowForInput())}
          style={{ background: "none", border: "none", color: blue, fontSize: 12, fontWeight: 600, padding: "0 0 8px", cursor: "pointer", display: "block" }}
        >
          Log for a different time
        </button>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
          <input
            type="datetime-local"
            value={customTime}
            onChange={(e) => setCustomTime(e.target.value)}
            style={{ ...inputStyle, padding: "6px 8px", fontSize: 12, flex: 1 }}
          />
          <button onClick={() => setCustomTime(null)} style={{ background: "none", border: "none", color: inkSoft, fontSize: 12, cursor: "pointer" }}>
            Use now
          </button>
        </div>
      )}
      <button
        style={{ ...primaryBtnSmall, opacity: !noteText.trim() ? 0.5 : 1 }}
        disabled={!noteText.trim()}
        onClick={() => { onAdd(customTime, noteConcernIds, noteNewConcernName); setCustomTime(null); }}
      >
        Add note
      </button>
      {sorted.length > 0 && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${paperDark}` }}>
          {sorted.map((n) =>
            editingId === n.id ? (
              <div key={n.id} style={{ background: paper, border: `1px solid ${border}`, borderRadius: 10, padding: 8, marginBottom: 8 }}>
                <textarea
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  rows={2}
                  style={{ ...inputStyle, width: "100%", resize: "vertical", marginBottom: 6, fontFamily: "inherit", fontSize: 13 }}
                />
                <ConcernPicker
                  concerns={concerns}
                  selectedConcernIds={editConcernIds}
                  toggleConcernSelection={toggleEditConcern}
                  newConcernName={editNewConcernName}
                  setNewConcernName={setEditNewConcernName}
                />
                <input
                  type="datetime-local"
                  value={editTime}
                  onChange={(e) => setEditTime(e.target.value)}
                  style={{ ...inputStyle, padding: "6px 8px", fontSize: 12, width: "100%", marginTop: 8, marginBottom: 6 }}
                />
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button onClick={saveEdit} style={{ ...primaryBtnSmall, padding: "6px 12px", fontSize: 12 }}>Save</button>
                  <button onClick={cancelEdit} style={{ background: "none", border: "none", color: inkSoft, fontSize: 12, cursor: "pointer" }}>Cancel</button>
                  <button
                    onClick={() => { onDelete(n.id); cancelEdit(); }}
                    style={{ background: "none", border: "none", color: red, fontSize: 12, cursor: "pointer", marginLeft: "auto" }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ) : (
              <button
                key={n.id}
                onClick={() => startEdit(n)}
                style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: "8px 0", borderBottom: `1px solid ${paperDark}`, cursor: "pointer" }}
              >
                <div style={{ fontSize: 13, color: ink }}>{n.text}</div>
                <div style={{ fontSize: 11, color: inkSoft, marginTop: 2 }}>{fmtTime(n.timestamp)}</div>
              </button>
            )
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
}

function ReportSection({ show, setShow, text, onCopy, copied }) {
  return (
    <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: 14 }}>
      <button style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", cursor: "pointer", padding: 0, fontSize: 16, fontWeight: 700, color: ink }} onClick={() => setShow((s) => !s)}>
        <FileText size={18} /> Report (last 72 hours)
      </button>
      {show && (
        <div style={{ marginTop: 12 }}>
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "monospace", fontSize: 12, background: paper, border: `1px solid ${border}`, borderRadius: 10, padding: 10 }}>
            {text}
          </pre>
          <button style={primaryBtnSmall} onClick={onCopy}>
            <Copy size={14} style={{ marginRight: 6 }} /> {copied ? "Copied" : "Copy report"}
          </button>
        </div>
      )}
    </div>
  );
}

function GlobalStyle() {
  return (
    <style>{`
      * { box-sizing: border-box; }
      body { margin: 0; }
      button, input { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
      button:focus-visible, input:focus-visible { outline: 3px solid ${blue}; outline-offset: 2px; }
      button:active { opacity: 0.85; }
      @media (prefers-reduced-motion: no-preference) { /* intentionally no transitions anywhere */ }
    `}</style>
  );
}

// ---------- Shared inline styles (kept static â no animated properties) ----------
const inputStyle = {
  width: "100%", border: `1px solid ${border}`, borderRadius: 10, padding: "12px 12px",
  fontSize: 16, background: paper, color: ink,
};
const primaryBtn = {
  width: "100%", background: ink, color: paper, border: "none", borderRadius: 12,
  padding: "14px 0", fontSize: 16, fontWeight: 700, cursor: "pointer",
};
const primaryBtnSmall = {
  background: ink, color: paper, border: "none", borderRadius: 10,
  padding: "10px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer",
};
const bigTrackBtn = {
  display: "flex", alignItems: "center", justifyContent: "center",
  background: ink, color: paper, border: "none", borderRadius: 16,
  padding: "22px 32px", fontSize: 19, fontWeight: 700, cursor: "pointer",
};
const secondaryTrackBtn = {
  width: "100%", display: "flex", alignItems: "center", justifyContent: "center",
  background: paperDark, color: ink, border: `1px solid ${border}`, borderRadius: 12,
  padding: "14px 0", fontSize: 15, fontWeight: 700, cursor: "pointer", marginBottom: 8,
};
const scaleBtn = {
  width: 38, height: 38, borderRadius: 8, border: `1px solid ${border}`,
  background: paper, color: ink, fontWeight: 700, fontSize: 14, cursor: "pointer",
};
const iconBtn = {
  background: "none", border: "none", cursor: "pointer", padding: 6, display: "flex", alignItems: "center",
};
const linkBtn = {
  width: "100%", background: "none", border: "none", color: blue, fontSize: 13, fontWeight: 600,
  cursor: "pointer", padding: "10px 0", textAlign: "center",
};
const linkBtnSmall = {
  background: "none", border: `1px solid ${border}`, color: inkSoft, fontSize: 12, fontWeight: 600,
  cursor: "pointer", padding: "6px 10px", borderRadius: 8,
};
const toggleBtn = {
  flex: 1, padding: "9px 0", borderRadius: 9, border: `1px solid ${border}`,
  background: paper, color: ink, fontWeight: 700, fontSize: 13, cursor: "pointer",
};
const toggleBtnActive = {
  background: ink, color: paper, borderColor: ink,
};
const templateRow = {
  width: "100%", textAlign: "left", background: card, border: `1px solid ${border}`,
  borderRadius: 12, padding: "12px 14px", marginBottom: 8, cursor: "pointer",
};
const errorStyle = {
  background: redSoft, color: red, border: `1px solid ${red}`, borderRadius: 10,
  padding: "10px 12px", fontSize: 13, marginBottom: 10,
};
