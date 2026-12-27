// api/_video-rendu.js — 27/12/2026
// Vidéo de téléphone → vidéo verticale 1080×1920 avec accroche, métier + ville, puis nom + téléphone à la fin.
import { spawn } from "node:child_process";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ffmpeg = createRequire(import.meta.url)("ffmpeg-static");
const POLICE = path.join(path.dirname(fileURLToPath(import.meta.url)), "_fonts", "Inter-Bold.otf");
const DUREE_MAX = 60;

function lancer(args, cwd, delai) {
  return new Promise((ok) => {
    const p = spawn(ffmpeg, args, { cwd }); let s = "";
    const t = setTimeout(() => { s += "\ndelai depasse"; p.kill("SIGKILL"); }, delai);
    p.stderr.on("data", (d) => { s = (s + d).slice(-20000); });
    p.on("error", (e) => { clearTimeout(t); ok({ code: -1, s: e.message }); });
    p.on("close", (code) => { clearTimeout(t); ok({ code, s }); });
  });
}

// Texte sans danger pour le format ASS (accolades = commandes, barre oblique inverse = échappement) ; la police n'a pas d'emoji
const propre = (t) => String(t || "").replace(/[{}\\]/g, "").replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "").replace(/\s+/g, " ").trim();
const h = (s) => { const c = Math.max(0, Math.round(s * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, "0")}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`; };
const tel = (t) => { const n = String(t || "").replace(/\D/g, "").replace(/^33(?=\d{9}$)/, "0"); return /^0\d{9}$/.test(n) ? n.replace(/(\d\d)(?=\d)/g, "$1 ") : ""; };

export async function habiller({ entree, sortie, dossier, accroche, suite, bandeau, nom, telephone }) {
  const infos = (await lancer(["-hide_banner", "-i", entree], dossier, 20000)).s;
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(infos);
  if (!d || !/Video:/.test(infos)) throw new Error("Ce fichier n'est pas une vidéo lisible. Choisissez-en une autre.");
  const total = +d[1] * 3600 + +d[2] * 60 + +d[3];
  if (total < 4) throw new Error("Vidéo trop courte : filmez au moins 4 secondes.");
  const duree = Math.min(total, DUREE_MAX), fin = duree >= 8 ? duree - 3 : duree - 1.5;
  const a = propre(accroche), b = propre(suite), bas = bandeau.map(propre).filter(Boolean).join("\\N"), n = propre(nom), t = tel(telephone);
  const bascule = b ? Math.min(4, fin / 2) : fin;

  await mkdir(path.join(dossier, "polices"), { recursive: true });
  await copyFile(POLICE, path.join(dossier, "polices", "Inter-Bold.otf"));
  const ligne = (de, a2, style, texte) => (texte ? `Dialogue: 0,${h(de)},${h(a2)},${style},,0,0,0,,{\\fad(200,150)}${texte}\n` : "");
  // Style 3 = texte sur fond sombre ; les marges gardent le texte hors des boutons d'Instagram
  await writeFile(path.join(dossier, "texte.ass"), `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Haut,Inter,92,&H00FFFFFF,&H00FFFFFF,&H301B1816,&H301B1816,-1,0,0,0,100,100,0,0,3,20,0,8,110,110,330,1
Style: Bas,Inter,54,&H0005B7F2,&H0005B7F2,&H301B1816,&H301B1816,-1,0,0,0,100,100,0,0,3,20,0,2,110,150,440,1
Style: Nom,Inter,104,&H0005B7F2,&H0005B7F2,&H001B1816,&H001B1816,-1,0,0,0,100,100,0,0,1,3,0,2,90,90,1000,1
Style: Tel,Inter,92,&H00FFFFFF,&H00FFFFFF,&H001B1816,&H001B1816,-1,0,0,0,100,100,0,0,1,3,0,8,90,90,990,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${ligne(0, bascule, "Haut", a)}${ligne(bascule, fin, "Haut", b)}${ligne(0, fin, "Bas", bas)}${ligne(fin, duree + 1, "Nom", n)}${ligne(fin, duree + 1, "Tel", (t ? t + "\\N" : "") + "Devis gratuit")}`);

  // Les vidéos iPhone en HDR paraissent délavées sans cette conversion
  const hdr = /arib-std-b67|smpte2084/.test(infos) ? ",zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv" : "";
  const filtre = `[0:v]fps=30,scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2${hdr},format=yuv420p,setsar=1,split[x][y];` +
    `[x]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=12:2,scale=1080:1920,setsar=1[fond];` +
    `[fond][y]overlay=(W-w)/2:(H-h)/2,drawbox=w=iw:h=ih:color=0x16181b@0.8:t=fill:enable='gte(t,${fin.toFixed(2)})',ass=texte.ass:fontsdir=polices[v]`;
  const r = await lancer(["-hide_banner", "-y", "-t", String(duree), "-i", entree, "-filter_complex", filtre, "-map", "[v]", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
    "-maxrate", "8M", "-bufsize", "16M", "-pix_fmt", "yuv420p", "-g", "60", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2", "-map_metadata", "-1", "-movflags", "+faststart", sortie], dossier, 200000);
  if (r.code !== 0) { console.error("ffmpeg:", r.s.slice(-1200)); throw new Error(/delai depasse/.test(r.s) ? "Vidéo trop lourde à préparer : essayez avec 30 secondes maximum." : "Cette vidéo n'a pas pu être préparée. Essayez avec une autre."); }
  return { duree };
}

export async function videoEssai(sortie) { // ESSAI TEMPORAIRE
  const r = await lancer(["-y", "-f", "lavfi", "-i", "testsrc2=s=1080x1920:r=30:d=30", "-f", "lavfi", "-i", "sine=300:d=30", "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "15M", "-c:a", "aac", "-f", "mp4", sortie], "/tmp", 100000);
  if (r.code !== 0) throw new Error("essai: " + r.s.slice(-250));
}
