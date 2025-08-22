import React, { useMemo, useState, useEffect } from "react";

// --- Utilities ---
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const toHex = (n) => n.toString(16).padStart(2, "0");
const hexToRgb = (hex) => {
  const clean = hex.replace("#", "");
  const bigint = parseInt(clean.length === 3 ? clean.split("").map(c=>c+c).join("") : clean, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return { r, g, b };
};
const rgbToHex = ({ r, g, b }) => `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();

const rgbToHsl = ({ r, g, b }) => {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h, s, l = (max + min) / 2;
  if (max === min) { h = s = 0; }
  else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4;
    }
    h *= 60;
  }
  return { h: (h + 360) % 360, s: s * 100, l: l * 100 };
};

const relLum = ({ r, g, b }) => {
  // sRGB to relative luminance (WCAG)
  const srgb = [r, g, b].map(v => v / 255).map(v => v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4));
  return 0.2126*srgb[0] + 0.7152*srgb[1] + 0.0722*srgb[2];
};
const contrastRatio = (rgb1, rgb2) => {
  const L1 = relLum(rgb1), L2 = relLum(rgb2);
  const [a,b] = L1 >= L2 ? [L1,L2] : [L2,L1];
  return (a + 0.05) / (b + 0.05);
};
const gradeWCAG = (cr, font = "large") => {
  // font: "large" (>=18pt/14pt bold) or "normal"
  if (font === "normal") {
    if (cr >= 7) return "AAA";
    if (cr >= 4.5) return "AA";
    return "Fail";
  } else {
    if (cr >= 4.5) return "AAA";
    if (cr >= 3) return "AA";
    return "Fail";
  }
};

const pickText = (bg) => {
  const black = { r:0,g:0,b:0 }, white = { r:255,g:255,b:255 };
  const crBlack = contrastRatio(bg, black);
  const crWhite = contrastRatio(bg, white);
  return crBlack > crWhite ? { color: black, ratio: crBlack, label: "Black" } : { color: white, ratio: crWhite, label: "White" };
};

// Simple set of named colors for nearest-color lookup (subset for speed)
const NAMED = [
  ["Black",   "#000000"],["White",   "#FFFFFF"],["Gray",    "#808080"],["Silver",  "#C0C0C0"],
  ["Red",     "#FF0000"],["Maroon",  "#800000"],["Orange",  "#FFA500"],["Brown",   "#8B4513"],
  ["Yellow",  "#FFFF00"],["Olive",   "#808000"],["Lime",    "#00FF00"],["Green",   "#008000"],
  ["Cyan",    "#00FFFF"],["Teal",    "#008080"],["Blue",    "#0000FF"],["Navy",    "#000080"],
  ["Purple",  "#800080"],["Magenta", "#FF00FF"],["Pink",    "#FFC0CB"],["Coral",   "#FF7F50"],
  ["Tomato",  "#FF6347"],["Gold",    "#FFD700"],["Khaki",   "#F0E68C"],["Turquoise","#40E0D0"],
  ["SkyBlue", "#87CEEB"],["RoyalBlue","#4169E1"],["Indigo",  "#4B0082"],["Violet",  "#EE82EE"],
  ["Lavender","#E6E6FA"],["Beige",   "#F5F5DC"],["Mint",    "#98FF98"],["Salmon",  "#FA8072"],
];
const nearestName = (rgb) => {
  let best = { name: "—", dist: Infinity, hex: "#000000" };
  for (const [name, hex] of NAMED) {
    const c = hexToRgb(hex);
    const d = Math.pow(rgb.r - c.r, 2) + Math.pow(rgb.g - c.g, 2) + Math.pow(rgb.b - c.b, 2);
    if (d < best.dist) best = { name, dist: d, hex };
  }
  return best;
};

const hueBand = (h) => {
  if (h < 15 || h >= 345) return "red";
  if (h < 45) return "orange";
  if (h < 70) return "yellow";
  if (h < 170) return "green";
  if (h < 200) return "cyan";
  if (h < 255) return "blue";
  if (h < 290) return "indigo";
  if (h < 345) return "magenta";
  return "color";
};

const satWord = (s) => s < 8 ? "grayish" : s < 25 ? "muted" : s < 60 ? "medium" : s < 85 ? "vivid" : "intense";
const lightWord = (l) => l < 10 ? "very dark" : l < 30 ? "dark" : l < 45 ? "dim" : l < 60 ? "mid" : l < 75 ? "light" : l < 90 ? "very light" : "near white";

// Color vision deficiency simulation using simple matrices (Machado approximations)
const cvdMatrix = {
  Protanopia: [
    [0.56667, 0.43333, 0.00000],
    [0.55833, 0.44167, 0.00000],
    [0.00000, 0.24167, 0.75833]
  ],
  Deuteranopia: [
    [0.62500, 0.37500, 0.00000],
    [0.70000, 0.30000, 0.00000],
    [0.00000, 0.30000, 0.70000]
  ],
  Tritanopia: [
    [0.95000, 0.05000, 0.00000],
    [0.00000, 0.43333, 0.56667],
    [0.00000, 0.47500, 0.52500]
  ]
};
const applyMatrix = (rgb, M) => {
  const r = rgb.r/255, g = rgb.g/255, b = rgb.b/255;
  const rn = clamp01(M[0][0]*r + M[0][1]*g + M[0][2]*b);
  const gn = clamp01(M[1][0]*r + M[1][1]*g + M[1][2]*b);
  const bn = clamp01(M[2][0]*r + M[2][1]*g + M[2][2]*b);
  return { r: Math.round(rn*255), g: Math.round(gn*255), b: Math.round(bn*255) };
};

const patternSuggestion = (hueWord) => {
  // pair safe patterns for common conflict sets
  if (["red","green"].includes(hueWord)) return "Use stripes vs dots to distinguish from red/green peers.";
  if (["blue","purple","indigo"].includes(hueWord)) return "Pair with a square or cross-hatch pattern.";
  if (["yellow","orange"].includes(hueWord)) return "Use diagonal lines; avoid relying on brightness alone.";
  return "Add a distinct shape or texture in addition to color.";
};

const describe = (hex) => {
  const rgb = hexToRgb(hex);
  const hsl = rgbToHsl(rgb);
  const hue = hueBand(hsl.h);
  const sw = satWord(hsl.s);
  const lw = lightWord(hsl.l);
  const nearest = nearestName(rgb);
  const pick = pickText(rgb);
  const crAgainstPick = pick.ratio;
  const crAlt = contrastRatio(rgb, pick.label === "Black" ? {r:255,g:255,b:255} : {r:0,g:0,b:0});
  const summary = `${lw}, ${sw} ${hue}`;
  const long = `Looks ${lw} and ${sw}; primarily ${hue}. Closest common name: ${nearest.name}. For text, ${pick.label} works best.`;
  return { rgb, hsl, hue, summary, long, nearest, textChoice: pick, altContrast: crAlt };
};

const Chip = ({ label, hex, text="#000000" }) => (
  <div className="flex items-center gap-3">
    <div className="w-10 h-10 rounded-xl shadow" style={{ backgroundColor: hex }} />
    <div className="text-sm"><span className="font-medium">{label}:</span> <code className="px-1 py-0.5 rounded bg-gray-100">{hex}</code></div>
  </div>
);

export default function ColorDescriberApp() {
  const [hex, setHex] = useState("#2F7CF1");
  const [desc, setDesc] = useState(describe("#2F7CF1"));
  const [speakOn, setSpeakOn] = useState(false);

  useEffect(()=>{ setDesc(describe(hex)); }, [hex]);

  useEffect(()=>{
    if (!speakOn) return;
    const utter = new SpeechSynthesisUtterance(`Color: ${desc.summary}. Recommended text color: ${desc.textChoice.label}. Contrast ratio ${desc.textChoice.ratio.toFixed(2)} to 1.`);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    return () => window.speechSynthesis.cancel();
  }, [desc, speakOn]);

  const textHex = rgbToHex(desc.textChoice.color);
  const altTextHex = desc.textChoice.label === "Black" ? "#FFFFFF" : "#000000";
  const cvd = useMemo(()=>{
    const out = [];
    for (const k of Object.keys(cvdMatrix)) {
      const sim = applyMatrix(desc.rgb, cvdMatrix[k]);
      out.push({ name: k, hex: rgbToHex(sim) });
    }
    return out;
  }, [desc.rgb]);

  const copy = (text) => navigator.clipboard?.writeText(text);

  return (
    <div className="min-h-screen w-full bg-gray-50 px-6 py-8">
      <div className="max-w-5xl mx-auto">
        <header className="mb-6">
          <h1 className="text-3xl font-bold tracking-tight">Color Describer <span className="text-gray-500">for Color‑Blind Accessibility</span></h1>
          <p className="text-gray-600 mt-2">Pick a color and get a friendly, speech-ready description, safe text color, WCAG contrast, and simulated views for common color‑vision profiles.</p>
        </header>

        <div className="grid md:grid-cols-2 gap-6">
          {/* Left: Inputs & main swatch */}
          <section className="bg-white rounded-2xl shadow p-5 flex flex-col gap-4">
            <label className="text-sm font-medium">Choose a color</label>
            <div className="flex items-center gap-3">
              <input aria-label="Color picker" type="color" value={hex} onChange={(e)=>setHex(e.target.value.toUpperCase())} className="h-12 w-16 rounded-lg border" />
              <input aria-label="HEX input" value={hex} onChange={(e)=> setHex(e.target.value.replace(/[^#0-9A-Fa-f]/g, '').toUpperCase())} className="flex-1 h-12 px-3 rounded-xl border focus:outline-none focus:ring" placeholder="#RRGGBB" />
              <button onClick={()=>copy(hex)} className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-sm">Copy</button>
            </div>

            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-2xl overflow-hidden border">
                <div className="p-4 flex items-center justify-between" style={{ backgroundColor: hex, color: textHex }}>
                  <div>
                    <div className="text-sm opacity-80">Preview</div>
                    <div className="text-xl font-semibold">{desc.summary}</div>
                  </div>
                  <div className="text-xs opacity-75">{hex}</div>
                </div>
                <div className="p-4 bg-white">
                  <div className="text-sm text-gray-600">Long description</div>
                  <div className="text-gray-900 mt-1">{desc.long}</div>
                  <div className="mt-3 flex gap-2">
                    <button onClick={()=>copy(desc.long)} className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-sm">Copy description</button>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" className="accent-black" checked={speakOn} onChange={(e)=>setSpeakOn(e.target.checked)} />
                      Speak description
                    </label>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border p-4 bg-white">
                <div className="text-sm text-gray-600 mb-2">Text color & contrast</div>
                <div className="space-y-3">
                  <Chip label={`Recommended text (${desc.textChoice.label})`} hex={textHex}/>
                  <div className="text-sm">Contrast: <span className="font-semibold">{desc.textChoice.ratio.toFixed(2)}:1</span> — <span className="px-2 py-0.5 rounded bg-gray-100">Large: {gradeWCAG(desc.textChoice.ratio, "large")}</span> <span className="px-2 py-0.5 rounded bg-gray-100 ml-1">Normal: {gradeWCAG(desc.textChoice.ratio, "normal")}</span></div>
                  <Chip label={`Alternate text (${desc.textChoice.label === 'Black' ? 'White' : 'Black'})`} hex={altTextHex}/>
                  <div className="text-sm">Contrast: <span className="font-semibold">{desc.altContrast.toFixed(2)}:1</span> — <span className="px-2 py-0.5 rounded bg-gray-100">Large: {gradeWCAG(desc.altContrast, "large")}</span> <span className="px-2 py-0.5 rounded bg-gray-100 ml-1">Normal: {gradeWCAG(desc.altContrast, "normal")}</span></div>
                </div>
              </div>
            </div>
          </section>

          {/* Right: Details, CVD sims, guidance */}
          <section className="bg-white rounded-2xl shadow p-5 flex flex-col gap-4">
            <div>
              <div className="text-sm text-gray-600">Closest named color</div>
              <div className="mt-1 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl shadow" style={{ backgroundColor: nearestName(desc.rgb).hex }} />
                <div>
                  <div className="text-lg font-semibold">{desc.nearest.name}</div>
                  <div className="text-sm text-gray-600">{nearestName(desc.rgb).hex}</div>
                </div>
              </div>
            </div>

            <div>
              <div className="text-sm text-gray-600 mb-2">Color values</div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="p-3 rounded-xl bg-gray-50">RGB: <span className="font-mono">{desc.rgb.r}, {desc.rgb.g}, {desc.rgb.b}</span></div>
                <div className="p-3 rounded-xl bg-gray-50">HSL: <span className="font-mono">{desc.hsl.h.toFixed(0)}°, {desc.hsl.s.toFixed(0)}%, {desc.hsl.l.toFixed(0)}%</span></div>
              </div>
            </div>

            <div>
              <div className="text-sm text-gray-600 mb-2">How it may look with color‑vision differences</div>
              <div className="grid grid-cols-3 gap-3">
                {cvd.map(sim => (
                  <div key={sim.name} className="rounded-xl overflow-hidden border">
                    <div className="h-14" style={{ backgroundColor: sim.hex }} />
                    <div className="p-2 text-xs flex items-center justify-between">
                      <span className="font-medium">{sim.name}</span>
                      <code className="bg-gray-100 px-1 py-0.5 rounded">{sim.hex}</code>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
              <div className="text-sm font-semibold text-amber-900">Pattern/shape suggestion</div>
              <div className="text-sm text-amber-900/90">{patternSuggestion(desc.hue)}</div>
            </div>

            <div className="text-xs text-gray-500 leading-relaxed">
              Tips: Always pair color with labels or icons. Check contrast for all UI states. Test with real users when possible.
            </div>
          </section>
        </div>

        {/* Footer */}
        <footer className="mt-8 text-xs text-gray-500">
          Built with web speech (if available), WCAG contrast rules, and basic CVD simulations. This is a starting point—extend with camera/live sampling and haptics on mobile.
        </footer>
      </div>
    </div>
  );
}
