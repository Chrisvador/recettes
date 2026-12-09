// Mes recettes : transforme une photo, un PDF, un lien ou une idée en recette structurée,
// ou fait évoluer une recette existante selon des consignes. Utilise Claude (secret ANTHROPIC_API_KEY).
// Les fichiers sont lus dans le stockage « recettes » avec les droits de l'utilisateur (RLS du foyer).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const CATEGORIES = ["aperitif", "entree", "plat", "accompagnement", "dessert", "pain", "sauce", "boisson", "autre"];
const str = { type: ["string", "null"] };
const int = { type: ["integer", "null"] };
const TOOL = {
  name: "recette",
  description: "Enregistre la recette dans le livre de recettes.",
  input_schema: {
    type: "object",
    properties: {
      titre: { type: "string" },
      description: { ...str, description: "Une ou deux phrases qui donnent envie" },
      categorie: { type: "string", enum: CATEGORIES },
      tags: { type: "array", items: { type: "string" }, description: "3 à 6 mots-clés courts en minuscules (ex. bœuf, big green egg, été, sans gluten, rapide)" },
      portions: { type: "integer", minimum: 1 },
      temps_prep: { ...int, description: "Minutes" },
      temps_cuisson: { ...int, description: "Minutes" },
      temps_repos: { ...int, description: "Minutes (marinade, repos, levée, réfrigération)" },
      difficulte: { type: "integer", minimum: 1, maximum: 3, description: "1 facile, 2 moyen, 3 difficile" },
      ingredients: {
        type: "array",
        items: {
          type: "object",
          properties: {
            groupe: { ...str, description: "Sous-partie de la recette (ex. « Marinade », « Pâte ») ou null" },
            nom: { type: "string" },
            quantite: { type: ["number", "null"], description: "Pour le nombre de portions indiqué" },
            unite: { ...str, description: "g, kg, ml, cl, l, c. à s., c. à c., pincée, tranche, gousse… ou null pour une pièce entière" },
            note: { ...str, description: "Précision courte (ex. « à température ambiante », « finement ciselé »)" },
          },
          required: ["nom"],
        },
      },
      etapes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            titre: { type: "string", description: "2 à 5 mots, ex. « Saisir la viande »" },
            texte: { type: "string" },
            minutes: { ...int, description: "Durée à minuter si l'étape comporte une attente ou une cuisson, sinon null" },
          },
          required: ["titre", "texte"],
        },
      },
      bge: {
        type: ["object", "null"],
        description: "Uniquement si la recette se cuit au Big Green Egg (ou au barbecue/four adaptable au BGE et que les consignes le demandent), sinon null",
        properties: {
          mode: { type: "string", description: "direct, indirect, reverse sear, fumage, plancha, pierre à pizza, cocotte…" },
          convegg: { type: "boolean", description: "convEGGtor (plate setter) en place" },
          temp_dome: { ...int, description: "Température au dôme en °C" },
          temp_coeur: { ...int, description: "Température à cœur visée en °C" },
          bois: { ...str, description: "Bois de fumage éventuel" },
          accessoires: { ...str, description: "Grille, pierre, cocotte en fonte, plancha…" },
          conseils: { ...str, description: "Réglage des clapets, gestion du feu, durée de stabilisation" },
        },
        required: ["mode", "convegg"],
      },
      conseils: { ...str, description: "Astuces, variantes, conservation" },
      source: { ...str, description: "Livre, site ou auteur d'origine s'il est connu" },
      photo: {
        type: ["object", "null"],
        description: "Seulement si les documents fournis contiennent une vraie photo du plat (pas une photo de texte ou de page) : où elle se trouve, sinon null",
        properties: {
          document: { type: "integer", description: "Numéro du document dans l'ordre fourni, à partir de 1" },
          page: { type: "integer", description: "Page du document (1 pour une image)" },
          x: { type: "number", description: "Bord gauche de la photo, en fraction de la largeur de la page (0 à 1)" },
          y: { type: "number", description: "Bord haut, en fraction de la hauteur de la page (0 à 1)" },
          largeur: { type: "number", description: "Largeur en fraction de la largeur de la page" },
          hauteur: { type: "number", description: "Hauteur en fraction de la hauteur de la page" },
        },
        required: ["document", "page", "x", "y", "largeur", "hauteur"],
      },
    },
    required: ["titre", "categorie", "portions", "ingredients", "etapes"],
  },
};

const REGLES = `Règles :
- Écris en français, unités métriques uniquement (g, kg, ml, cl, l, °C, cm). Convertis les cups, oz, lb, °F, pouces.
- Quantités numériques dans « quantite » (ex. 1.5 et « kg »), jamais dans le nom ; elles doivent correspondre au nombre de portions.
- Étapes claires, dans l'ordre, une action principale par étape ; mets les durées et températures dans le texte et la durée à minuter dans « minutes ».
- Le cuisinier possède un Big Green Egg (avec convEGGtor). Remplis « bge » si la cuisson s'y prête et que c'est pertinent ou demandé, avec des réglages réalistes.
- Les consignes du cuisinier priment sur la recette d'origine (nombre de personnes, adaptation, régime, matériel…).
- Si une recette d'origine est fournie, reste fidèle à ses ingrédients et à sa méthode, sauf si les consignes demandent autre chose. N'invente pas d'ingrédients absents de l'original sans raison.
Enregistre le résultat en appelant l'outil « recette » (obligatoire, sans texte autour).`;

type Fichier = { chemin: string };
type Body = {
  ping?: boolean;
  creer?: { consignes?: string; texte?: string; url?: string; fichiers?: Fichier[] };
  modifier?: { recette: Record<string, unknown>; consignes: string };
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ ia: false });
  let body: Body = {};
  try { body = await req.json(); } catch { return json({ error: "Requête invalide" }, 400); }
  const model = Deno.env.get("ANTHROPIC_MODEL_RECETTE") || "claude-sonnet-5-5";

  if (body.ping) {
    const t = await anthropic(key, { model, max_tokens: 5, messages: [{ role: "user", content: "OK" }] });
    const detail = t.ok ? "" : (await t.text()).slice(0, 300);
    return json({ ia: true, ok: t.ok, status: t.status, detail });
  }

  try {
    if (body.modifier) {
      const consignes = String(body.modifier.consignes || "").slice(0, 4000).trim();
      if (!consignes) return json({ error: "Indiquez ce qu'il faut changer" }, 400);
      const r = { ...body.modifier.recette };
      for (const k of ["photo_cadre", "id", "foyer_id", "photo", "source_fichier", "created_by", "created_at", "updated_at", "favori", "accords"]) delete r[k];
      const prompt = `Voici une recette de mon livre de recettes (JSON) :\n${JSON.stringify(r)}\n\nFais-la évoluer selon ces consignes :\n"""${consignes}"""\n\nRends la recette complète mise à jour (pas seulement les changements). Garde tout ce que les consignes ne touchent pas.\n${REGLES}`;
      const out = await claudeOutil(key, model, [{ type: "text", text: prompt }]);
      return json(out.error ? out : { ia: true, recette: out });
    }

    const c = body.creer;
    if (!c) return json({ error: "Requête invalide" }, 400);
    const consignes = String(c.consignes || "").slice(0, 4000).trim();
    const texte = String(c.texte || "").slice(0, 60000).trim();
    const content: unknown[] = [];
    let image: string | null = null, source: string | null = null;

    // Fichiers (photos, PDF) lus dans le stockage avec les droits de l'utilisateur
    const fichiers = (c.fichiers || []).slice(0, 10);
    if (fichiers.length) {
      const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: req.headers.get("Authorization") || "" } }, auth: { persistSession: false },
      });
      let total = 0;
      for (const f of fichiers) {
        const { data, error } = await user.storage.from("recettes").download(f.chemin);
        if (error || !data) return json({ error: `Fichier illisible : ${f.chemin.split("/").pop()}` });
        const buf = new Uint8Array(await data.arrayBuffer());
        total += buf.length;
        if (total > 28_000_000) return json({ error: "Fichiers trop lourds (28 Mo au total)" });
        const b64 = base64(buf);
        const ext = f.chemin.split(".").pop()!.toLowerCase();
        if (ext === "pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } });
        else content.push({ type: "image", source: { type: "base64", media_type: ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg", data: b64 } });
      }
    }

    // Lien vers une page web
    let page = "";
    if (c.url) {
      const p = await lirePage(c.url);
      if (p.error) return json({ error: p.error });
      page = p.texte; image = p.image; source = p.source;
    }

    if (!content.length && !page && !texte && !consignes) return json({ error: "Rien à analyser" }, 400);
    let prompt = "";
    if (content.length) prompt += "Les documents ci-dessus (photos ou PDF) contiennent une recette, éventuellement manuscrite ou sur plusieurs pages : lis-la entièrement et retranscris-la. S'ils contiennent une photo du plat, indique son cadre précis dans « photo ».\n\n";
    if (page) prompt += `Voici le contenu de la page web ${c.url} :\n"""${page}"""\n\nExtrais-en la recette.\n\n`;
    if (texte) prompt += `${content.length || page ? "Texte complémentaire" : "Recette ou idée de recette fournie par le cuisinier"} :\n"""${texte}"""\n\n${content.length || page ? "" : "S'il s'agit d'une idée et non d'une recette complète, crée une recette complète et éprouvée.\n\n"}`;
    if (consignes) prompt += `Consignes du cuisinier (prioritaires) :\n"""${consignes}"""\n\n`;
    else if (!content.length && !page && !texte) prompt += "";
    prompt += REGLES;
    content.push({ type: "text", text: prompt });
    const out = await claudeOutil(key, model, content);
    if (out.error) return json(out);
    if (source && !out.source) out.source = source;
    return json({ ia: true, recette: out, image });
  } catch (e) {
    console.log("erreur", e);
    return json({ error: (e as Error).message || "Erreur inattendue" });
  }
});

function anthropic(key: string, payload: unknown) {
  return fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function claudeOutil(key: string, model: string, content: unknown[]): Promise<Record<string, unknown>> {
  const r = await anthropic(key, { model, max_tokens: 16000, tools: [TOOL], tool_choice: { type: "auto" }, messages: [{ role: "user", content }] });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 300); console.log("recette", r.status, t);
    let msg = t; try { msg = JSON.parse(t).error.message; } catch { /* texte brut */ }
    return { error: /credit|balance/i.test(t) ? "Crédit Anthropic insuffisant" : `Service indisponible (${r.status}) : ${String(msg).slice(0, 200)}` };
  }
  const d = await r.json();
  const use = (d.content || []).find((x: { type: string }) => x.type === "tool_use");
  if (!use || !use.input) { console.log("recette sans outil", d.stop_reason); return { error: "Réponse illisible, réessayez" }; }
  if (d.stop_reason === "max_tokens") return { error: "Recette trop longue, réessayez avec moins de pages" };
  const o = use.input as Record<string, unknown>;
  if (!CATEGORIES.includes(String(o.categorie))) o.categorie = "plat";
  console.log("recette ok", o.titre);
  return o;
}

function base64(buf: Uint8Array) {
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
async function lirePage(url: string): Promise<{ error?: string; texte: string; image: string | null; source: string | null }> {
  let u: URL;
  try { u = new URL(url.trim()); } catch { return { error: "Lien invalide", texte: "", image: null, source: null }; }
  if (!/^https?:$/.test(u.protocol)) return { error: "Lien invalide", texte: "", image: null, source: null };
  const r = await fetch(u, { headers: { "User-Agent": UA, "Accept-Language": "fr-FR,fr;q=0.9" }, redirect: "follow" }).catch(() => null);
  if (!r || !r.ok) return { error: `Page inaccessible${r ? ` (${r.status})` : ""}`, texte: "", image: null, source: null };
  const html = (await r.text()).slice(0, 3_000_000);
  // Données structurées schema.org/Recipe si la page en a
  let ld = "";
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (/"@type"\s*:\s*(\[[^\]]*)?"Recipe"/.test(m[1])) { ld += m[1].trim().slice(0, 40000) + "\n"; }
  }
  const meta = (p: string) => (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]+content=["']([^"']+)`, "i")) || [])[1] || null;
  const titre = meta("og:title") || (html.match(/<title[^>]*>([^<]*)/i) || [])[1] || "";
  const site = meta("og:site_name") || u.hostname.replace(/^www\./, "");
  const texte = html
    .replace(/<(script|style|noscript|svg|header|footer|nav|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&eacute;/g, "é").replace(/&egrave;/g, "è").replace(/&agrave;/g, "à")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, 50000);
  let image: string | null = null;
  const og = meta("og:image");
  if (og) {
    try {
      const ir = await fetch(new URL(og, u), { headers: { "User-Agent": UA } });
      const ct = ir.headers.get("content-type") || "";
      if (ir.ok && /image\/(jpeg|png|webp)/.test(ct)) {
        const b = new Uint8Array(await ir.arrayBuffer());
        if (b.length < 4_000_000) image = `data:${ct.split(";")[0]};base64,${base64(b)}`;
      }
    } catch { /* image facultative */ }
  }
  return { texte: `Titre : ${titre}\n${ld ? "Données structurées :\n" + ld + "\n" : ""}Texte de la page :\n${texte}`, image, source: `${site} — ${u.href}` };
}
