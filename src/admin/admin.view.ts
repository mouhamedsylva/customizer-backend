/**
 * Rendu HTML du dashboard admin (page autonome, styles inline).
 * UI de production : scan rapide des commandes, détail dépliable, dark/light.
 */
import { Order } from '../database/entities/order.entity';
import { Quote } from '../database/entities/quote.entity';
import { Design } from '../database/entities/design.entity';
import { articlesPourChiffrage, regrouperLignes } from '../quotes/articles-devis';
import {
  AnalysePieces,
  SEUIL_VUE_COMPACTE,
  aCommander,
  analyserPieces,
  designCommunPieces,
  numerosPieces,
  plancheDe,
  resumePieces,
  texteManches,
  titrePiece,
} from './pieces-commande';
import {
  cleCatalogue,
  cleDevisSimple,
  cleFamille,
  grilleDe,
  prixEnHt,
  palierDepuisGrille,
  prixArticles,
  prixDevisSimple,
  prixFamille,
} from '../quotes/prix-catalogue';
import type { PricingPayload } from './pricing.service';
import { CONFIGURATOR_PRODUCT_IDS, CONFIGURATOR_PRODUCT_TITLES } from './pricing.service';
import { FAMILLES_ARTICLES, famillesDeCommande } from './familles-articles';
import { documentsDuDevis } from '../quotes/pieces-jointes';
import { FichierJoint, estImageJointe, fichiersJointsValides } from './fichiers-joints';
import { ARTICLES_TEXTILES, CATALOGUE_MANUEL, POLICES_MANUELLES, RE_PROPRIETE_COMMANDE_MANUELLE, STYLES_TEXTE, VUES_MANUELLES, estCommandeManuelle, formulaireDepuisCommande } from './commandes-manuelles';
import {
  aDesTextesRegeneres,
  assetsRattaches,
  logoManquant,
  pngRegeneresSansOrigine,
  pngRegenere,
  proprietesCorrigees,
  svgRegenere,
  svgRegeneresSansOrigine,
} from '../shared/zones-texte';
import { scriptTva, TVA_TAUX_DEFAUT } from '../shared/tva';
import { LigneGroupe, anomaliesGroupe, designCommun, lignesDuGroupe } from './groupe-commande';
import { estUrlFichierStocke, hoteOvh } from '../shared/hotes-fichiers';

/**
 * Échappement HTML.
 *
 * `\` est échappé en plus des cinq caractères habituels. Sans lui, une valeur
 * terminée par un antislash — `nom: "Bob\"` depuis le formulaire PUBLIC de
 * devis — échappait le guillemet fermant d'un argument `onclick="fn('…')"` :
 * la chaîne JavaScript ne se refermait pas et le champ suivant devenait du code
 * exécutable, dans une page sans CSP.
 *
 * Ceci ne rend PAS `esc()` sûr en contexte JavaScript : le parseur HTML décode
 * les entités AVANT que JS ne lise l'attribut. Les valeurs venant de sources
 * non fiables (formulaire de devis, checkout) passent donc par des `data-*`,
 * lus par un écouteur délégué.
 *
 * Quelques `onclick` interpolent encore une valeur, mais UNIQUEMENT des
 * identifiants générés par nous : UUID `char(36)` et `shopifyOrderId` (bigint).
 * Aucun n'est influençable par un tiers. Si un jour un identifiant devient
 * saisissable, il DOIT basculer en `data-*` — l'échappement ne suffira pas.
 */
function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"'\\]/g, (c) =>
    ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
      '\\': '&#92;',
    }[c] as string),
  );
}
/**
 * Hôtes dont les images peuvent être affichées dans le dashboard.
 *
 * Ces URLs viennent des propriétés de commande et du formulaire PUBLIC de
 * devis : elles sont donc contrôlables par un tiers. Or toute URL acceptée est
 * chargée AUTOMATIQUEMENT à l'ouverture de la page — une adresse arbitraire
 * révélait l'IP, l'User-Agent et le Referer de l'admin à un serveur tiers, et
 * servait d'accusé de lecture.
 */
/*
 * Volontairement RESTREINTE aux deux hôtes qui servent les assets de cette
 * application. Une liste plus large avait été essayée puis retirée :
 * `myshopify.com` autorise n'importe quelle boutique — or une boutique de
 * développement se crée gratuitement en deux minutes. Un tiers obtenait ainsi
 * une URL de confiance, chargée AUTOMATIQUEMENT à l'ouverture du dashboard,
 * qui lui révélait l'IP, l'User-Agent et le Referer de l'administrateur.
 * Même raisonnement pour les apex `cloudinary.com` / `shopifycdn.*`.
 */
const IMG_HOSTS = [
  'res.cloudinary.com', 
  'cdn.shopify.com', 
  'massacre-officiel.com'
];

function isAllowedImgHost(u: string): boolean {
  try {
    const { hostname, protocol } = new URL(u);
    if (protocol !== 'https:') return false;
    const h = hostname.toLowerCase();
    // Bucket OVH (hôte EXACT) : fichiers envoyés depuis la bascule.
    if (hoteOvh() && h === hoteOvh()) return true;
    return IMG_HOSTS.some((d) => h === d || h.endsWith('.' + d));
  } catch {
    return false;
  }
}

/**
 * Est-ce une URL d'image affichable ?
 *
 * L'hôte est la vraie garantie ; l'extension n'est qu'un indice. On la teste
 * sur le CHEMIN seul et ancrée en fin : `https://evil.com/a.png/../payload`
 * ne doit pas passer, mais `…/a.png?v=2` doit passer.
 *
 * Une URL SANS extension est acceptée si l'hôte est de confiance : Cloudinary
 * sert des images transformées (`f_auto`, redimensionnements) dont l'URL n'a
 * pas de suffixe. Les rejeter faisait disparaître des visuels du dashboard ET
 * des fiches de production imprimées — l'atelier produisait à l'aveugle, sans
 * le moindre message d'erreur.
 *
 * `.svg` reste exclu : c'est un format XML, et ces URLs sont chargées
 * automatiquement à l'ouverture de la page.
 */
/** Vraie couleur (#hex, rgb/rgba) : seule valeur admise dans un `style`.
    La couleur du texte vient du panier ; sans ce filtre, une valeur comme
    « red;position:fixed;inset:0;background:url(…) » recouvrait la fiche. */
function couleurSure(c: unknown): c is string {
  return typeof c === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(c);
}

function isImg(u: unknown): u is string {
  if (typeof u !== 'string') return false;

  /* Data-URL : c'est le format NOMINAL des aperçus de devis, générés au
     navigateur (cf. create-quote.dto.ts). Les rejeter les faisait disparaître
     du dashboard ET des fiches de production imprimées — et, n'étant ni image
     ni lien, la chaîne base64 de plusieurs Mo était rendue en CLAIR dans le
     HTML de la page. Le type MIME est vérifié, et `svg+xml` exclu comme pour
     les URLs distantes. */
  if (u.startsWith('data:')) {
    return /^data:image\/(png|jpe?g|jpg|webp|gif|avif);base64,/i.test(u);
  }

  if (!isAllowedImgHost(u)) return false;
  let path: string;
  try {
    path = new URL(u).pathname;
  } catch {
    return false;
  }
  if (/\.svg$/i.test(path)) return false;
  // Extension d'image reconnue, ou aucune extension du tout (image transformée).
  return (
    /\.(png|jpe?g|webp|gif|avif)$/i.test(path) || !/\.[a-z0-9]{1,5}$/i.test(path)
  );
}
/** SVG distant sur un hôte d'images autorisé (le fichier de découpe des textes). */
function isSvgUrl(u: unknown): u is string {
  if (typeof u !== 'string' || !isAllowedImgHost(u)) return false;
  try {
    return /\.svg$/i.test(new URL(u).pathname);
  } catch {
    return false;
  }
}
function isUrl(u: unknown): u is string {
  return typeof u === 'string' && /^https?:\/\//i.test(u);
}
function money(amount: unknown): string {
  const n = parseFloat(String(amount ?? ''));
  if (Number.isNaN(n)) return '';
  return n.toFixed(2).replace('.', ',') + ' €';
}

/**
 * Montant ABRÉGÉ pour la carte de statistique : « 12,4 k€ », « 1,05 M€ ».
 *
 * Le montant exact (`money`) est conservé partout ailleurs — sur une commande
 * ou un devis, arrondir serait une perte d'information. Ici la carte a une
 * largeur fixe et le chiffre est un ordre de grandeur : à 1 234 567,89 €, la
 * version longue débordait ou rognait, et forçait toute la rangée à s'élargir.
 *
 * Le seuil est à 10 000 : en dessous, « 9 999,00 € » tient sans gêne et reste
 * plus parlant qu'un « 10,0 k€ » arrondi.
 *
 * @returns le texte affiché et le montant exact, pour l'infobulle
 */
function moneyCompact(amount: unknown): { texte: string; exact: string } {
  const n = parseFloat(String(amount ?? ''));
  if (Number.isNaN(n)) return { texte: '0,00 €', exact: '0,00 €' };

  const exact = money(n);
  const absolu = Math.abs(n);

  /* Une décimale au-delà de 100 (« 124 k€ » plutôt que « 124,3 k€ ») : à cette
     échelle la décimale n'apporte rien et rallonge le chiffre. */
  const abreger = (valeur: number, suffixe: string): string => {
    const reduit = n / valeur;
    const decimales = Math.abs(reduit) >= 100 ? 0 : 1;
    return reduit.toFixed(decimales).replace('.', ',') + ' ' + suffixe;
  };

  /* Seuils légèrement sous le palier : à 999 999 €, arrondir en milliers
     donnerait « 1000 k€ », plus long ET moins juste que « 1,0 M€ ». On bascule
     donc à l'unité supérieure dès que l'arrondi y mènerait. */
  if (absolu >= 999_500_000) return { texte: abreger(1_000_000_000, 'Md€'), exact };
  if (absolu >= 999_500) return { texte: abreger(1_000_000, 'M€'), exact };
  if (absolu >= 10_000) return { texte: abreger(1_000, 'k€'), exact };
  return { texte: exact, exact };
}
function initials(name: unknown): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '·';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}
function fdate(d: Date | string | null | undefined): string {
  if (!d) return '';
  const dt = new Date(d);
  return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}
function ftime(d: Date | string | null | undefined): string {
  if (!d) return '';
  const dt = new Date(d);
  return dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
/** Nombre de jours écoulés depuis une date (0 si aujourd'hui / inconnue). */
function daysSince(d: Date | string | null | undefined): number {
  if (!d) return 0;
  const ms = Date.now() - new Date(d).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}

/**
 * 🆕 Détecte si plusieurs line items partagent le même _sizeGroupSummary
 * (commande groupée par tailles via le modal quantités)
 */
function getSizeGroupSummary(items: any[]): string | null {
  if (!items || items.length === 0) return null;

  /* On balaie TOUS les articles, pas seulement le premier.
     Deux cas échappaient à l'ancienne version :
       - un article hors groupe placé en tête (ajout unitaire) faisait
         retourner null, et le groupe n'était pas détecté du tout ;
       - une commande groupée sur UNE seule taille (une ligne, quantité 3)
         était écartée par le test « plusieurs articles le partagent ».
     La présence de la propriété suffit : elle n'est posée que par la modale
     de commande groupée. */
  for (const it of items) {
    const summary = it?.properties?.find?.(
      (p: any) => p?.name === '_sizeGroupSummary',
    )?.value;
    if (typeof summary === 'string' && summary.trim()) return summary;
  }
  return null;
}

/**
 * 🆕 Génère un tableau HTML récapitulatif des quantités par taille
 * pour les commandes groupées
 */
function renderSizeGroupTable(items: any[], summary: string): string {
  // Compter les quantités par taille
  const sizeQtys: Record<string, number> = {};

  items.forEach((item: any) => {
    /* Seules les lignes DU GROUPE comptent : un article ajouté à l'unité dans
       la même commande porte aussi une taille, et l'inclure ici gonflerait le
       total du groupe. */
    const inGroup =
      item?.properties?.find?.((p: any) => p?.name === '_sizeGroupSummary')?.value === summary;
    if (!inGroup) return;

    const size = item?.properties?.find?.((p: any) => p?.name === 'Taille')?.value;
    if (size && typeof size === 'string') {
      /* `quantity` traverse le webhook puis une colonne JSON sans jamais être
         normalisé : rien ne garantit que ce soit un nombre. Sans `Number()`,
         deux lignes à "2" et "3" donnaient la CHAÎNE "023" — le dashboard
         affichait 23 pièces là où la fiche de production, elle, en comptait 5.
         Même règle que sheetSizeTable() : on ignore 0, les négatifs et
         l'illisible plutôt que de les compter pour 1. */
      const qty = Number(item?.quantity);
      if (Number.isFinite(qty) && qty >= 1) {
        sizeQtys[size] = (sizeQtys[size] || 0) + qty;
      }
    }
  });
  
  if (Object.keys(sizeQtys).length === 0) return '';
  
  // Ordre de tri des tailles
  const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL'];
  
  const rows = Object.entries(sizeQtys)
    .sort(([a], [b]) => {
      const idxA = sizeOrder.indexOf(a);
      const idxB = sizeOrder.indexOf(b);
      // Si les deux sont dans l'ordre, trier normalement
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      // Sinon, mettre les inconnus à la fin
      if (idxA === -1) return 1;
      if (idxB === -1) return -1;
      return 0;
    })
    .map(([size, qty]) => `
      <tr>
        <td><strong>${esc(size)}</strong></td>
        <td class="num">${qty}</td>
      </tr>
    `).join('');
  
  const total = Object.values(sizeQtys).reduce((sum, qty) => sum + qty, 0);
  
  return `
    <div class="size-group-recap">
      <div class="lbl section-lbl">📦 COMMANDE GROUPÉE PAR TAILLES</div>
      <div class="grp-list-wrap">
        <table class="grp-list">
          <thead>
            <tr>
              <th>TAILLE</th>
              <th class="num">QUANTITÉ</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
          <tfoot>
            <tr>
              <td><strong>TOTAL</strong></td>
              <td class="num"><strong>${total} pièce${total > 1 ? 's' : ''}</strong></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;
}

/**
 * Tableau COULEUR × TAILLE pour la FICHE DE PRODUCTION.
 *
 * La fiche est une page autonome (styles en dur, pensée pour l'impression) :
 * elle ne peut pas réutiliser renderSizeGroupTable(), qui dépend des classes
 * et des variables du dashboard. Même donnée, présentation adaptée au papier.
 *
 * @returns '' si la commande n'est pas groupée par tailles.
 */
function sheetSizeTable(items: any[]): string {
  const summary = getSizeGroupSummary(items);
  if (!summary) return '';

  const prop = (it: any, name: string) =>
    it?.properties?.find?.((p: any) => p?.name === name)?.value;

  const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL'];
  const byColor = new Map<string, Record<string, number>>();
  const sizeSet = new Set<string>();

  for (const it of items || []) {
    // Comme dans renderSizeGroupTable : on n'agrège que les lignes du groupe.
    if (prop(it, '_sizeGroupSummary') !== summary) continue;

    const size = String(prop(it, 'Taille') || '?').trim();
    /* La couleur arrive dans la propriété « Détails » (voir la construction du
       panier dans recapitulatif.liquid), sous la forme « Couleur : Black ».
       Replis : « Couleur » si le nom change un jour, puis la variante Shopify,
       qui porte aussi la teinte. */
    const rawColor = String(
      prop(it, 'Détails') || prop(it, 'Couleur') || it?.variantTitle || '—',
    ).trim();
    // On ne garde que la valeur : « Couleur : Black » -> « Black ».
    const color = rawColor.replace(/^couleur\s*:\s*/i, '').trim() || '—';
    const qty = Number(it?.quantity) || 0;
    if (qty < 1) continue;
    sizeSet.add(size);
    if (!byColor.has(color)) byColor.set(color, {});
    const row = byColor.get(color)!;
    row[size] = (row[size] || 0) + qty;
  }

  if (!sizeSet.size) return '';

  const sizes = [...sizeSet].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a);
    const ib = SIZE_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const colTotals: Record<string, number> = {};
  let grand = 0;

  const body = [...byColor.entries()]
    .map(([color, counts]) => {
      const cells = sizes
        .map((sz) => {
          const n = counts[sz] || 0;
          colTotals[sz] = (colTotals[sz] || 0) + n;
          grand += n;
          // Un zéro plein alourdit la lecture : on le laisse en gris pâle.
          return `<td class="num${n ? '' : ' zero'}">${n || '·'}</td>`;
        })
        .join('');
      const rowTotal = sizes.reduce((s, sz) => s + (counts[sz] || 0), 0);
      return `<tr><th scope="row">${esc(color)}</th>${cells}<td class="num tot">${rowTotal}</td></tr>`;
    })
    .join('');

  return `
    <div class="ps-block">
      <div class="ps-lbl">Répartition par taille</div>
      <table class="ps-grid">
        <thead>
          <tr>
            <th scope="col">Couleur</th>
            ${sizes.map((sz) => `<th scope="col" class="num">${esc(sz)}</th>`).join('')}
            <th scope="col" class="num tot">Total</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            ${sizes.map((sz) => `<td class="num">${colTotals[sz] || 0}</td>`).join('')}
            <td class="num tot">${grand}</td>
          </tr>
        </tfoot>
      </table>
    </div>`;
}

/**
 * Réduit une commande groupée par tailles à UNE ligne par design.
 *
 * Shopify crée une ligne par taille (même produit, même visuel) : les lister
 * toutes affichait quatre fois le même sweatshirt. Le détail par taille est
 * déjà porté par renderSizeGroupTable().
 *
 * Les lignes conservées cumulent la quantité du groupe et perdent leurs
 * propriétés propres à une taille (Taille, Ligne n/N), qui n'auraient plus de
 * sens sur une ligne agrégée.
 *
 * @returns les articles à afficher — inchangés si la commande n'est pas groupée.
 */
function collapseSizeGroup(items: any[]): any[] {
  if (!getSizeGroupSummary(items)) return items || [];

  const prop = (it: any, name: string) =>
    it?.properties?.find?.((p: any) => p?.name === name)?.value;

  // Regroupement par design : un même visuel peut couvrir plusieurs tailles.
  // À défaut de visuel identifiable, le titre + la variante font la clé.
  const groups = new Map<string, any>();

  for (const it of items || []) {
    const summary = prop(it, '_sizeGroupSummary');
    if (!summary) {
      // Article hors groupe (ex. ajout unitaire) : conservé tel quel.
      groups.set(`solo:${groups.size}`, it);
      continue;
    }
    const key = [it?.title, it?.variantTitle, summary].join('|');
    const seen = groups.get(key);
    if (!seen) {
      groups.set(key, {
        ...it,
        quantity: Number(it?.quantity) || 1,
        // On retire ce qui ne vaut que pour une taille précise.
        properties: (it?.properties || []).filter(
          (p: any) => p?.name !== 'Taille' && !/^Ligne\b/i.test(String(p?.name || '')),
        ),
      });
    } else {
      seen.quantity = (Number(seen.quantity) || 0) + (Number(it?.quantity) || 1);
    }
  }

  return [...groups.values()];
}

const STYLE = `
:root{
  --paper:#fbfaf8; --surface:#ffffff; --raise:#f6f4f0;
  --ink:#1b1f24; --muted:#8b8478; --faint:#b3ada2;
  --line:#e9e6e0; --line-soft:#f0ede8;
  --accent:#c2410c; --accent-soft:#fbeae1;
  --ok:#3f7d4e; --ok-soft:#e7f0e9;
  --warn:#b45309; --warn-soft:#fbefd9;
  --danger:#c0392b; --danger-soft:#fbe6e3;
  --manuel:#6d4fc2; --manuel-soft:#efeafc;
  --shadow:0 1px 2px rgba(27,31,36,.04),0 8px 24px rgba(27,31,36,.05);
  --shadow-hover:0 2px 4px rgba(27,31,36,.05),0 14px 34px rgba(27,31,36,.10);
  --radius:14px;
}
/* Thème CLAIR par défaut : plus de bascule automatique sur la préférence
   système. Le sombre ne s'applique que si l'utilisateur le choisit
   explicitement (data-theme="dark", mémorisé dans localStorage). */
:root[data-theme="light"]{
  --paper:#fbfaf8; --surface:#ffffff; --raise:#f6f4f0;
  --ink:#1b1f24; --muted:#8b8478; --faint:#b3ada2;
  --line:#e9e6e0; --line-soft:#f0ede8;
  --accent:#c2410c; --accent-soft:#fbeae1;
  --ok:#3f7d4e; --ok-soft:#e7f0e9; --warn:#b45309; --warn-soft:#fbefd9;
  --danger:#c0392b; --danger-soft:#fbe6e3;
  --manuel:#6d4fc2; --manuel-soft:#efeafc;
  --shadow:0 1px 2px rgba(27,31,36,.04),0 8px 24px rgba(27,31,36,.05);
  --shadow-hover:0 2px 4px rgba(27,31,36,.05),0 14px 34px rgba(27,31,36,.10);
}
/* Thème sombre — palette Night Owl (Sarah Drasner, VS Code).
   Bleu nuit profond plutôt que gris neutre, accents saturés froids.
   Couleurs d'origine : fond #011627, panneaux #0b2942, texte #d6deeb,
   accent cyan #7fdbca, bleu #82aaff, orange #f78c6c, rouge #ef5350. */
:root[data-theme="dark"]{
  --paper:#011627; --surface:#0b2942; --raise:#1d3b53;
  --ink:#d6deeb; --muted:#8badc1; --faint:#5f7e97;
  --line:#1d3b53; --line-soft:#122d42;
  --accent:#7fdbca; --accent-soft:#0e3a3a;
  --ok:#addb67; --ok-soft:#16351f;
  --warn:#ecc48d; --warn-soft:#3a2f1c;
  --danger:#ef5350; --danger-soft:#3d1f22;
  --manuel:#c792ea; --manuel-soft:#2c2342;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 12px 30px rgba(0,0,0,.45);
  --shadow-hover:0 2px 6px rgba(0,0,0,.5),0 18px 40px rgba(0,0,0,.6);
}
*{box-sizing:border-box;margin:0;padding:0}
body{
  font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  color:var(--ink);
  -webkit-font-smoothing:antialiased; line-height:1.5;
  /* Même nappe que l'écran de connexion : elle naît hors cadre en bas à
     gauche et se dissipe vers le centre. Les deux pages se répondent.
   *
   * L'attachement FIXE est indispensable ici : le dashboard défile,
   * et sans lui la nappe glisserait avec le contenu — on la verrait passer,
   * puis disparaître. Fixée, elle se comporte comme un décor de fenêtre.
   *
   * Plus discrète que sur la connexion (12% contre 17%) : cette page porte des
   * cartes blanches, des tableaux et du texte dense. Le fond doit se faire
   * oublier. */
  background:
    radial-gradient(95% 70% at 6% 92%,
      color-mix(in srgb, var(--accent) 12%, transparent) 0%,
      color-mix(in srgb, var(--accent) 5%, transparent) 40%,
      transparent 74%),
    radial-gradient(50% 40% at 0% 100%,
      color-mix(in srgb, var(--accent) 15%, transparent) 0%,
      transparent 62%),
    var(--paper);
  background-attachment:fixed;
}
/* Fond nuit : l'accent y est un cyan, et une teinte claire sur fond sombre
   porte bien plus loin. On divise l'intensité. */
:root[data-theme="dark"] body{
  background:
    radial-gradient(95% 70% at 6% 92%,
      color-mix(in srgb, var(--accent) 7%, transparent) 0%,
      transparent 70%),
    radial-gradient(50% 40% at 0% 100%,
      color-mix(in srgb, var(--accent) 9%, transparent) 0%,
      transparent 60%),
    var(--paper);
  background-attachment:fixed;
}
.mono{font-family:ui-monospace,'SF Mono',Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.lbl{font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}

/* Top bar */
.topbar{
  position:sticky;top:0;z-index:20;background:var(--surface);
  border-bottom:1px solid var(--line);
  display:flex;align-items:center;justify-content:space-between;
  padding:0 clamp(16px,4vw,32px);height:60px;
}
.brand{display:flex;align-items:center;gap:12px}
.brand-mark{
  width:34px;height:34px;border-radius:9px;flex-shrink:0;
  background:linear-gradient(135deg,var(--accent),#e2612a);
  display:flex;align-items:center;justify-content:center;color:#fff;font-size:16px;
  box-shadow:0 2px 8px rgba(194,65,12,.3);
}
/* La pastille portait un caractère texte ; elle accueille désormais une icône,
   qui a besoin d'une taille explicite. */
.brand-mark svg{width:18px;height:18px;display:block}
.brand-txt b{font-size:14px;font-weight:800;letter-spacing:-.01em;display:block}
.brand-txt span{font-size:11px;color:var(--muted)}
.topbar-actions{display:flex;align-items:center;gap:14px}
.theme-btn,.logout{
  font-size:12px;color:var(--muted);background:none;border:none;cursor:pointer;
  text-decoration:none;display:inline-flex;align-items:center;gap:6px;padding:7px 10px;border-radius:8px;
}
.theme-btn:hover,.logout:hover{color:var(--ink);background:var(--raise)}
/* Déconnexion : action de sortie, signalée en rouge (règle placée après la
   règle commune .theme-btn,.logout pour l'emporter). */
.logout{color:var(--danger);font-weight:600}
.logout:hover{color:#fff;background:var(--danger)}
.logout svg{flex:none}

/* ── Menu « Paramètres » ─────────────────────────────────────────────────
   Regroupe Prix, Réglages, Admins, Mon compte et Thème. Même vocabulaire
   visuel que le panneau des notifications : même rayon, même ombre, même
   flèche d'ancrage — deux panneaux voisins dans la barre, ils doivent se
   ressembler. */
.menu-wrap{position:relative}
.menu-caret{flex:none;opacity:.6;transition:transform .15s ease}
.menu-wrap.open .menu-caret{transform:rotate(180deg)}
/* Déclencheur ouvert : il reste allumé tant que son panneau l'est. */
.menu-wrap.open #cog-btn{color:var(--ink);background:var(--raise)}
.cog-menu{
  display:none;position:absolute;right:0;top:calc(100% + 10px);z-index:60;
  width:262px;max-width:calc(100vw - 32px);padding:6px;
  background:var(--surface);border:1px solid var(--line);border-radius:14px;
  box-shadow:0 18px 44px rgba(0,0,0,.18);
}
.cog-menu.open{display:block;animation:notifIn .16s ease-out}
.cog-menu::before{
  content:'';position:absolute;top:-6px;right:18px;width:11px;height:11px;
  background:var(--surface);border-left:1px solid var(--line);border-top:1px solid var(--line);
  transform:rotate(45deg);
}
.cog-item{
  position:relative;                        /* passe au-dessus de la flèche */
  display:flex;align-items:center;gap:11px;width:100%;
  padding:9px 10px;border:none;background:none;cursor:pointer;
  font:inherit;color:var(--ink);text-align:left;border-radius:9px;
}
.cog-item:hover{background:var(--paper)}
.cog-item:hover svg{color:var(--accent)}
.cog-item svg{flex:none;color:var(--muted)}
.cog-item span{display:flex;flex-direction:column;gap:1px;min-width:0}
.cog-item b{font-size:13px;font-weight:600}
/* L'adresse e-mail peut être longue : elle se coupe plutôt que d'élargir. */
.cog-item small{
  font-size:11px;color:var(--muted);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.cog-sep{height:1px;background:var(--line-soft);margin:5px 8px}

.wrap{max-width:1080px;margin:0 auto;padding:clamp(20px,4vw,34px) clamp(16px,4vw,32px) 80px}

/* Stat strip */
/* Le minimum de colonne tient compte du plus long libellé (~150px à 10px en
   capitales), du médaillon (42px) et des marges : en dessous, l'étiquette
   serait tronquée avant que la grille ne se réorganise. */
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:14px;margin-bottom:26px}

/* Chaque carte porte sa propre teinte via --t : quatre mesures distinctes se
   reconnaissent alors à la couleur, sans lire le libellé. La teinte est posée
   par les classes .t-* plus bas ; l'orange de la marque reste sur la carte
   « À fabriquer », la seule qui appelle une action. */
.stat{
  --t:var(--accent);
  position:relative;overflow:hidden;
  background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);
  /* Le filet coloré occupe 3px à gauche : le contenu est décalé d'autant. */
  padding:17px 18px 17px 21px;box-shadow:var(--shadow);
  display:flex;align-items:center;justify-content:space-between;gap:12px;
  transition:border-color .16s, transform .16s, box-shadow .16s;
}
/* Filet coloré à gauche : il signe la carte sans peser sur le fond. */
.stat::before{
  content:'';position:absolute;left:0;top:0;bottom:0;width:3px;
  background:var(--t);opacity:.85;
}
.stat:hover{
  border-color:color-mix(in srgb,var(--t) 42%,var(--line));
  transform:translateY(-2px);
  box-shadow:0 10px 26px rgba(0,0,0,.09);
}
/* L'écart sépare le chiffre de son étiquette. Trop serré, les deux se lisent
   comme un seul bloc ; il respire à 9px. */
.stat-body{min-width:0;display:flex;flex-direction:column-reverse;gap:9px}
.stat .num{font-size:27px;font-weight:800;letter-spacing:-.02em;line-height:1.05;color:var(--ink)}
/* Libellé en capitales : il devient une étiquette, le chiffre garde la vedette.

   Taille et espacement sont calés sur le plus long des quatre — « Chiffre
   d'affaires estimé », 25 caractères — pour qu'il tienne sur une seule ligne.
   D'où 10px et un interlettrage réduit, appliqués à TOUTES les cartes : des
   étiquettes de tailles différentes dans une même rangée se verraient. */
.stat .cap{
  color:var(--muted);font-size:10px;font-weight:700;
  letter-spacing:.03em;text-transform:uppercase;line-height:1.35;
  /* Une ligne, toujours. Si la colonne devient trop étroite pour le tenir,
     l'ellipse vaut mieux qu'un débordement hors de la carte. */
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.stat.accent .num{color:var(--t)}

/* Médaillon de l'icône, teinté par la carte. */
.stat-ico{
  flex:none;width:42px;height:42px;border-radius:12px;
  display:grid;place-items:center;
  background:color-mix(in srgb,var(--t) 12%,transparent);
  color:var(--t);
  transition:background .16s, transform .16s;
}
.stat-ico svg{width:20px;height:20px}
.stat:hover .stat-ico{
  background:color-mix(in srgb,var(--t) 19%,transparent);
  transform:scale(1.06);
}

/* Les teintes, calibrées pour le fond clair : assez sombres pour rester
   lisibles sur blanc. */
.stat.t-blue{--t:#2f74d0}
.stat.t-green{--t:#18915f}
.stat.t-violet{--t:#7a5af0}
/* Sur le fond nuit de Night Owl, ces mêmes tons s'éteindraient. On reprend
   les couleurs claires de sa propre palette. */
:root[data-theme="dark"] .stat.t-blue{--t:#82aaff}
:root[data-theme="dark"] .stat.t-green{--t:#addb67}
:root[data-theme="dark"] .stat.t-violet{--t:#c792ea}

/* ── Onglets ──────────────────────────────────────────────────────────────
   La gouttière portait un fond trop proche de celui de la page : elle
   était invisible, et l'onglet inactif — sans bordure ni fond propre —
   flottait dans le vide. Un administrateur n'avait pas vu « Devis », faute de
   quoi que ce soit qui le désigne comme cliquable.

   Le contraste se joue en trois temps : la gouttière se détache de la page,
   la carte active se détache de la gouttière, et l'inactif réagit au survol. */
.tabs{
  display:inline-flex;background:var(--raise);border:1px solid var(--line);
  border-radius:12px;padding:4px;gap:3px;margin-bottom:16px;
}
.tab{
  border:none;background:none;cursor:pointer;font:inherit;
  padding:8px 16px;border-radius:9px;font-size:13px;font-weight:600;color:var(--muted);
  display:inline-flex;align-items:center;gap:8px;transition:.15s;
}
/* L'inactif prend un fond au survol : il se révèle comme bouton avant même
   le clic. Le simple changement de couleur du texte ne suffisait pas. */
.tab:hover:not(.active){background:var(--surface);color:var(--ink)}
.tab.active{
  background:var(--surface);color:var(--ink);
  box-shadow:0 1px 2px rgba(0,0,0,.05),0 2px 6px rgba(0,0,0,.06);
}
/* Icône de l'onglet. Le gap de .tab (8px) sépare bien le compteur du texte,
   mais détacherait trop l'icône de son libellé : elle reprend la main avec
   une marge propre. Elle s'efface légèrement sur l'onglet inactif, et prend
   la couleur d'accent sur l'actif — un repère de plus. */
.tab-ico{width:15px;height:15px;flex:none;margin-right:-2px;opacity:.65;transition:.15s}
.tab:hover .tab-ico{opacity:1}
.tab.active .tab-ico{opacity:1;color:var(--accent)}
.tab .count{font-size:11px;font-weight:700;color:var(--muted)}
.tab.active .count{color:var(--accent)}
/* Compteur non nul : pastille pleine, pour attirer l'oeil là où il y a du
   travail en attente. À zéro, il reste un simple chiffre discret. */
.tab .count.has-items{
  background:var(--accent);color:#fff;
  min-width:17px;height:17px;padding:0 5px;border-radius:9px;
  display:inline-flex;align-items:center;justify-content:center;
  font-size:10.5px;line-height:1;
}
.tab.active .count.has-items{color:#fff}
/* Sur le fond nuit, une ombre noire ne détache rien : la carte active se
   distingue par un contour clair, et la gouttière s'assombrit sous elle.

   La bordure est posée sur TOUS les onglets, transparente par défaut : la
   donner au seul actif décalerait le texte d'un pixel à chaque changement
   d'onglet. */
:root[data-theme="dark"] .tabs{background:var(--paper)}
:root[data-theme="dark"] .tab{border:1px solid transparent}
:root[data-theme="dark"] .tab.active{box-shadow:none;border-color:var(--line)}

/* Toolbar */
.toolbar{display:flex;gap:10px;margin-bottom:18px;flex-wrap:wrap}
/* C'est un <form> (il isole le champ de l'autocomplétion d'identifiants) :
   margin:0 neutralise la marge que certains navigateurs lui donnent. */
.search{position:relative;flex:1;min-width:220px;margin:0}
.search svg{position:absolute;left:13px;top:50%;transform:translateY(-50%);color:var(--faint)}
.search input{
  width:100%;padding:11px 14px 11px 38px;border:1px solid var(--line);border-radius:10px;
  background:var(--surface);color:var(--ink);font:inherit;font-size:13.5px;outline:none;transition:.15s;
}
.search input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.search input::placeholder{color:var(--faint)}
/* type="search" ajoute une croix et une apparence natives : on les neutralise
   pour garder le style du dashboard. */
.search input{-webkit-appearance:none;appearance:none}
.search input::-webkit-search-cancel-button,
.search input::-webkit-search-decoration{-webkit-appearance:none;appearance:none;display:none}
.btn{
  padding:11px 15px;border:1px solid var(--line);background:var(--surface);color:var(--ink);
  border-radius:10px;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;
  text-decoration:none;display:inline-flex;align-items:center;gap:7px;transition:.15s;
}
.btn:hover{border-color:var(--accent);color:var(--accent)}

/* Panels */
.panel{display:none}
.panel.active{display:flex;flex-direction:column;gap:12px}

/* Row card */
.card{
  background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);
  box-shadow:var(--shadow);overflow:hidden;
  /* Survol fluide : soulèvement + ombre + bordure teintée. */
  transition:border-color .2s ease, box-shadow .25s ease, transform .2s ease;
  will-change:transform;
}
.card:hover{
  border-color:var(--accent);
  transform:translateY(-2px);
  box-shadow:var(--shadow-hover);
}
/* La carte dépliée ne « saute » pas au survol : elle reste posée. */
.card.open{border-color:var(--accent);transform:none}
.card.open:hover{transform:none}
.head{
  display:grid;grid-template-columns:auto 1fr auto;gap:16px;align-items:center;
  padding:15px 18px;cursor:pointer;user-select:none;
}
/* La flèche pivote doucement à l'ouverture. */
.caret{transition:transform .2s ease}
.card.open .head .caret{transform:rotate(90deg)}

/* Pagination */
.pager{
  display:flex;align-items:center;justify-content:center;gap:14px;
  margin:18px 0 6px;
}
.pg-btn{
  border:1px solid var(--line);background:var(--surface);color:var(--ink);
  border-radius:9px;padding:8px 14px;font:inherit;font-size:13px;font-weight:600;
  cursor:pointer;transition:border-color .15s, color .15s, background .15s;
}
.pg-btn:hover:not(:disabled){border-color:var(--accent);color:var(--accent)}
.pg-btn:disabled{opacity:.4;cursor:default}
.pg-info{font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}
/* Numéros de page cliquables (pagination standard). */
.pg-nums{display:flex;align-items:center;gap:6px}
.pg-num{
  min-width:34px;border:1px solid var(--line);background:var(--surface);color:var(--ink);
  border-radius:8px;padding:7px 9px;font:inherit;font-size:13px;font-weight:600;
  cursor:pointer;text-align:center;font-variant-numeric:tabular-nums;
  transition:border-color .15s, color .15s, background .15s;
}
.pg-num:hover:not(.active){border-color:var(--accent);color:var(--accent)}
.pg-num.active{background:var(--accent);border-color:var(--accent);color:#fff;cursor:default}
.pg-ellipsis{color:var(--muted);padding:0 2px;font-size:13px;user-select:none}
/* Loader de pagination : voile léger + spinner, sur la zone des cartes. */
.panel{position:relative}
.pg-loader{
  position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;
  background:color-mix(in srgb, var(--bg) 62%, transparent);
  backdrop-filter:blur(1.5px);opacity:0;pointer-events:none;
  transition:opacity .18s ease;
}
.pg-loader.on{opacity:1;pointer-events:auto}
.pg-spinner{
  width:34px;height:34px;border-radius:50%;
  border:3px solid color-mix(in srgb, var(--accent) 24%, transparent);
  border-top-color:var(--accent);
  animation:pgspin .7s linear infinite;
}
@keyframes pgspin{to{transform:rotate(360deg)}}
.avatar{
  width:38px;height:38px;border-radius:10px;flex-shrink:0;
  background:var(--accent-soft);color:var(--accent);
  display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;
}
.head .id{font-size:15px;font-weight:800;letter-spacing:-.01em;display:flex;align-items:center;gap:7px}
.head .sub{color:var(--muted);font-size:12.5px;margin-top:2px}
/* Colonne droite : montant, statuts, date — dans cet ordre de lecture.
   Largeur bornée pour que les trois pastilles ne repoussent pas le titre
   de la commande, et que la date ne vienne pas chevaucher le montant. */
.head .right{
  text-align:right;display:flex;flex-direction:column;align-items:flex-end;
  gap:7px;max-width:340px;flex:none;
}
.amount{font-size:16px;font-weight:800;letter-spacing:-.015em;line-height:1.1}
.when{color:var(--faint);font-size:11px;white-space:nowrap}
.caret{color:var(--faint);transition:transform .2s;flex-shrink:0;margin-left:2px}
.card.open .caret{transform:rotate(90deg);color:var(--accent)}

/* Status pill.
   Une bordure de la même teinte que le texte (transparence) remplace
   l'aplat seul : les trois pastilles côte à côte se distinguent mieux,
   y compris la neutre qui se confondait avec le fond de la carte. */
.pill{
  display:inline-flex;align-items:center;gap:5px;
  font-size:10.5px;font-weight:700;padding:3.5px 9px;
  border-radius:20px;letter-spacing:.01em;line-height:1.35;
  white-space:nowrap;border:1px solid transparent;
}
.pill::before{content:'';width:5.5px;height:5.5px;border-radius:50%;background:currentColor;flex:none}
.pill.ok{background:var(--ok-soft);color:var(--ok);border-color:color-mix(in srgb,var(--ok) 22%,transparent)}
.pill.warn{background:var(--warn-soft);color:var(--warn);border-color:color-mix(in srgb,var(--warn) 22%,transparent)}
.pill.neutral{background:var(--raise);color:var(--muted);border-color:var(--line)}
.pill.danger{background:var(--danger-soft);color:var(--danger);border-color:color-mix(in srgb,var(--danger) 22%,transparent)}

/* Detail body */
.body{display:none;padding:0 18px 18px;border-top:1px solid var(--line-soft)}
.card.open .body{display:block}
.section-lbl{margin:16px 0 10px}
.client{
  background:var(--raise);border-radius:11px;padding:14px 16px;
  display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px 22px;
}
.kv{font-size:13px}
.kv .k{display:block;font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--faint);margin-bottom:1px}
.kv a{color:var(--accent);text-decoration:none}
.kv a:hover{text-decoration:underline}
.kv .empty{color:var(--faint)}

.item{display:grid;grid-template-columns:auto 1fr;gap:16px;padding:14px 0;border-top:1px solid var(--line-soft)}
/* Pièces d'une commande textile (pieces-commande.ts) : numéro de pièce et
   manches rattachées au vêtement, au lieu d'une ligne « manche » à part. */
.piece-num{font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);margin-bottom:3px}
.badge-manche{display:inline-block;margin-left:8px;padding:2px 9px;border-radius:999px;background:var(--accent-soft);
  color:var(--accent);font-size:12px;font-weight:800;vertical-align:2px;white-space:nowrap}
/* Vue compacte d'une grande commande textile : une ligne par pièce. */
.pc-commun{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;margin:0 0 16px}
.pc-svgs{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.pc-table{width:100%;border-collapse:collapse;font-size:13px;margin:0 0 14px}
.pc-table th{text-align:left;font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);
  padding:7px 8px;border-bottom:1px solid var(--line);background:var(--raise)}
.pc-table td{padding:7px 8px;border-bottom:1px solid var(--line-soft);vertical-align:middle}
.pc-table td.num,.pc-table th.num{text-align:center}
.pc-table tr:hover td{background:var(--raise)}
.pc-vis{display:flex;gap:5px;flex-wrap:wrap}
.pc-vis img,.pc-planche{width:46px;height:46px;object-fit:contain;border:1px solid var(--line);border-radius:7px;
  background:repeating-conic-gradient(#f1efeb 0 25%,#fff 0 50%) 0 0/10px 10px;cursor:zoom-in}
.pc-manche{color:var(--accent);font-weight:800;white-space:nowrap}
@media (max-width:620px){.pc-table th:nth-child(5),.pc-table td:nth-child(5){display:none}}
/* Liste d'achat « À commander » : produit × couleur × taille. */
.acmd-wrap{overflow-x:auto;margin:0 0 18px}
.acmd{width:100%;border-collapse:collapse;font-size:13px;background:var(--surface)}
.acmd th,.acmd td{border:1px solid var(--line);padding:7px 10px;text-align:center;white-space:nowrap}
.acmd thead th{background:var(--raise);font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}
.acmd tbody th{text-align:left;font-weight:700}
.acmd td.vide{color:var(--faint)}
.acmd .tot{font-weight:800;background:var(--raise)}
.acmd tfoot th,.acmd tfoot td{background:var(--raise);font-weight:800}
.acmd-note{font-size:12px;color:var(--muted);margin:-10px 0 18px}
.item:first-of-type{border-top:none}
.thumbs{display:flex;gap:8px;flex-wrap:wrap}
/* ── Assets d'un devis : vignette + légende ───────────────────────────────
   Les aperçus partaient en rangée anonyme : impossible de distinguer le rendu
   du fichier client, ni le recto du verso. Chacun porte désormais son
   intitulé. */
.assets{display:flex;gap:10px;flex-wrap:wrap}
.asset{display:flex;flex-direction:column;gap:5px;width:72px;margin:0;position:relative}
/* Même image répétée (une ligne par pièce) : une vignette, et son nombre. */
.asset-n{position:absolute;top:4px;right:4px;background:var(--ink,#1a1a1a);color:#fff;font-size:10px;font-weight:700;line-height:1;padding:3px 5px;border-radius:999px}
/* Devis : vignettes AU-DESSUS des détails. Côte à côte, une longue rangée de
   vignettes réduisait la colonne des détails à quelques pixels. */
.item.item-devis{grid-template-columns:1fr}
.asset figcaption{
  font-size:10px;line-height:1.25;color:var(--muted);text-align:center;
  /* Deux lignes au plus : « Visuel client — VERSO » tient, sans étirer la
     rangée quand un libellé est plus long que les autres. */
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
}
/* Le fichier source est ce que l'atelier cherche en priorité : un liseré
   d'accent le distingue du rendu au premier coup d'oeil. */
.asset.is-source .thumb{border-color:color-mix(in srgb,var(--accent) 45%,var(--line))}
.asset.is-source figcaption{color:var(--accent);font-weight:600}
.thumb{
  width:72px;height:72px;border-radius:10px;border:1px solid var(--line);object-fit:contain;
  /* Damier gris clair : un asset transparent (ex. texte blanc) reste visible,
     alors qu'un fond blanc uni le rendrait invisible. */
  background-color:#d4d4d8;
  background-image:
    linear-gradient(45deg,#bcbcc2 25%,transparent 25%,transparent 75%,#bcbcc2 75%),
    linear-gradient(45deg,#bcbcc2 25%,transparent 25%,transparent 75%,#bcbcc2 75%);
  background-size:14px 14px;
  background-position:0 0,7px 7px;
  cursor:zoom-in;transition:.15s;
}
.thumb:hover{border-color:var(--accent);transform:scale(1.03)}
.no-thumb{
  width:72px;height:72px;border-radius:10px;border:1px dashed var(--line);
  display:flex;align-items:center;justify-content:center;color:var(--faint);font-size:10px;text-align:center;padding:6px;
}
.item-body .title{font-size:14px;font-weight:700}
.item-body .title .qty{color:var(--muted);font-weight:600}
.specs{margin-top:6px;display:flex;flex-wrap:wrap;gap:5px 6px}
.spec{
  font-size:11.5px;background:var(--raise);border-radius:6px;padding:3px 8px;color:var(--ink);
}
.spec b{color:var(--muted);font-weight:600}
.dl{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--accent);text-decoration:none;
  border:1px solid var(--line);border-radius:6px;padding:3px 8px;margin:4px 4px 0 0}
.dl:hover{background:var(--accent-soft)}

/* Fichiers joints par l'admin */
.fj{display:flex;flex-direction:column;gap:8px;margin-bottom:6px}
.fj-ligne{display:flex;align-items:center;gap:10px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;transition:opacity .2s}
.fj-ligne.fj-retrait{opacity:.4}
.fj-vignette{width:44px;height:44px;object-fit:contain;border-radius:6px;background:var(--raise);cursor:zoom-in}
.fj-ico{width:44px;text-align:center;font-size:22px}
.fj-infos{flex:1;min-width:0;display:flex;flex-direction:column}
.fj-lien{font-size:13px;font-weight:600;color:var(--accent);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fj-lien:hover{text-decoration:underline}
.fj-meta{font-size:11px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fj-suppr{border:0;background:none;cursor:pointer;font-size:15px;padding:4px 6px;border-radius:6px}
.fj-suppr:hover{background:var(--accent-soft)}
.fj-ajout{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.fj-libelle{flex:1;min-width:180px;font:inherit;font-size:12.5px;padding:6px 9px;border:1px solid var(--line);border-radius:6px;background:var(--paper);color:var(--ink);outline:none}
.fj-libelle:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.fj-btn{cursor:pointer}
.fj.fj-envoi .fj-btn{opacity:.5;pointer-events:none}
.fj-barre{height:4px;border-radius:2px;background:var(--raise);overflow:hidden}
.fj-barre span{display:block;height:100%;width:0;background:var(--accent);transition:width .15s}

/* Empty */
.empty-state{text-align:center;padding:70px 24px;color:var(--muted)}
.empty-state .ico{font-size:34px;margin-bottom:12px;opacity:.5}
.empty-state p{font-size:14px}
.empty-state small{display:block;margin-top:6px;color:var(--faint);font-size:12px}

/* Suivi de production.
   Les pastilles restent sur UNE ligne et ne se replient jamais : trois
   éléments qui passent à la ligne déséquilibraient la hauteur des cartes
   d'une commande à l'autre. Elles défilent plutôt que de déborder. */
.pills{
  display:flex;gap:5px;justify-content:flex-end;align-items:center;
  flex-wrap:nowrap;max-width:100%;
}
.pill.prod::before{width:5.5px;height:5.5px}
.pill.prod.todo{background:var(--raise);color:var(--muted);border-color:var(--line)}
.pill.prod.doing{background:var(--warn-soft);color:var(--warn);border-color:color-mix(in srgb,var(--warn) 22%,transparent)}
.pill.prod.ready{background:#e6eefc;color:#2b57c4;border-color:rgba(43,87,196,.22)}
.pill.prod.done{background:var(--ok-soft);color:var(--ok);border-color:color-mix(in srgb,var(--ok) 22%,transparent)}
:root[data-theme="dark"] .pill.prod.ready{background:#12314f;color:#82aaff;border-color:rgba(130,170,255,.28)}

.steps{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px}
.step{
  border:1px solid var(--line);background:var(--surface);color:var(--muted);
  border-radius:9px;padding:8px 14px;font:inherit;font-size:12.5px;font-weight:600;
  cursor:pointer;transition:.15s;display:inline-flex;align-items:center;gap:6px;
}
.step::before{content:'';width:7px;height:7px;border-radius:50%;background:var(--line);transition:.15s}
.step:hover{border-color:var(--accent);color:var(--ink)}
.step.active{border-color:currentColor;font-weight:700}
.step.active.todo{color:var(--muted)}
.step.active.doing{color:var(--warn);background:var(--warn-soft)}
.step.active.ready{color:#2b57c4;background:#e6eefc}
.step.active.done{color:var(--ok);background:var(--ok-soft)}
.step.active::before{background:currentColor}
.step:disabled{opacity:.6;cursor:wait}

/* Note interne */
.note-input{
  width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:9px;
  background:var(--paper);color:var(--ink);font:inherit;font-size:13px;
  outline:none;resize:vertical;line-height:1.5;
}
.note-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}

/* Actions d'une commande */
.order-actions{display:flex;gap:10px;flex-wrap:wrap;
  margin-top:16px;padding-top:14px;border-top:1px solid var(--line-soft)}

/* Sous-filtres (onglet Devis) */
/* Ligne de filtres de la liste : statut + période, alignés côte à côte. */
.subfilters{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:14px}
.chip-filter{
  border:1px solid var(--line);background:var(--surface);color:var(--muted);
  border-radius:20px;padding:6px 14px;font:inherit;font-size:12.5px;font-weight:600;
  cursor:pointer;display:inline-flex;align-items:center;gap:7px;transition:.15s;
}
.chip-filter:hover{border-color:var(--accent);color:var(--ink)}
.chip-filter.active{background:var(--accent);border-color:var(--accent);color:#fff}
.chip-filter .count{font-size:11px;font-weight:700;opacity:.75}
.chip-filter.active .count{opacity:.9}

/* Filtres serveur (période, paiement, tri) */
.filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
/* ── Menu déroulant personnalisé (remplace <select>) ──
   Le menu natif est dessiné par l'OS par-dessus la page : impossible de
   contrôler sa largeur, il débordait de l'écran sur mobile. Ici, tout est
   rendu DANS la page, donc entièrement maîtrisé. */
.dd{position:relative;display:inline-block;min-width:0}
.dd-btn{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  width:100%;max-width:100%;
  border:1px solid var(--line);background:var(--surface);color:var(--ink);
  border-radius:10px;padding:10px 12px;font:inherit;font-size:13px;font-weight:600;
  cursor:pointer;outline:none;transition:border-color .15s;
}
.dd-btn:hover{border-color:var(--accent)}
.dd.open .dd-btn{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
/* Le libellé se tronque proprement plutôt que d'élargir le bouton. */
.dd-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.dd-caret{flex:none;color:var(--muted);transition:transform .18s}
.dd.open .dd-caret{transform:rotate(180deg)}
/* ── Retour visuel des filtres ──
   Filtres dans la page (statut, article) : halo sur le menu, cartes en fondu
   et en cascade. Filtre serveur (période) :
   spinner sur le menu et liste estompée jusqu'au rechargement. */
@keyframes fPulse{
  0%{box-shadow:0 0 0 0 color-mix(in srgb, var(--accent) 55%, transparent)}
  100%{box-shadow:0 0 0 10px transparent}
}
@keyframes fIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.dd.f-pulse .dd-btn{border-color:var(--accent);animation:fPulse .6s ease-out}
.card.f-in{animation:fIn .32s ease-out both}
.dd.f-loading .dd-caret{
  width:14px;height:14px;border-radius:50%;
  border:2px solid color-mix(in srgb, var(--accent) 25%, transparent);
  border-top-color:var(--accent);animation:pgspin .7s linear infinite;
}
.dd.f-loading .dd-caret path{display:none}
.panel.f-attente{opacity:.45;pointer-events:none;transition:opacity .2s}
/* Changement d'onglet : sortie puis entrée, en fondu + glissement latéral. */
@keyframes tabOutG{to{opacity:0;transform:translateX(-16px)}}
@keyframes tabOutD{to{opacity:0;transform:translateX(16px)}}
@keyframes tabInD{from{opacity:0;transform:translateX(16px)}to{opacity:1;transform:none}}
@keyframes tabInG{from{opacity:0;transform:translateX(-16px)}to{opacity:1;transform:none}}
.panel.tab-out-gauche{animation:tabOutG .14s ease-in forwards}
.panel.tab-out-droite{animation:tabOutD .14s ease-in forwards}
.panel.tab-in-droite{animation:tabInD .25s ease-out}
.panel.tab-in-gauche{animation:tabInG .25s ease-out}
@media (prefers-reduced-motion: reduce){
  .panel.tab-out-gauche,.panel.tab-out-droite,.panel.tab-in-droite,.panel.tab-in-gauche{animation:none}
  .dd.f-pulse .dd-btn,.card.f-in{animation:none}
  .dd.f-loading .dd-caret{animation:none}
  .panel.f-attente{transition:none}
}

.dd-menu{
  position:absolute;z-index:60;top:calc(100% + 6px);left:0;
  /* Jamais plus large que le déclencheur : le menu ne peut pas déborder. */
  min-width:100%;max-width:100%;
  background:var(--surface);border:1px solid var(--line);border-radius:12px;
  box-shadow:0 16px 40px rgba(0,0,0,.18);
  padding:5px;display:none;
  max-height:min(300px,60vh);overflow-y:auto;overscroll-behavior:contain;
}
.dd.open .dd-menu{display:block}
/* Près du bord droit : on aligne le menu à droite (posé en JS). */
.dd.to-left .dd-menu{left:auto;right:0}

.dd-item{
  display:block;width:100%;text-align:left;
  border:none;background:none;color:var(--ink);
  font:inherit;font-size:13px;font-weight:500;
  padding:9px 10px;border-radius:8px;cursor:pointer;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.dd-item:hover{background:var(--raise)}
.dd-item.on{background:var(--accent-soft);color:var(--accent);font-weight:700}
.chip-clear{
  color:var(--muted);font-size:12.5px;font-weight:600;text-decoration:none;
  padding:8px 10px;border-radius:8px;
}
.chip-clear:hover{color:var(--accent);background:var(--surface)}
.filter-note{
  background:var(--surface);border:1px solid var(--line);border-left:3px solid var(--accent);
  border-radius:8px;padding:10px 14px;margin-bottom:16px;font-size:13px;color:var(--muted);
}

/* Menu d'export */
/* Tri + export : deux boutons icônes carrés, accolés en un seul groupe. */
.outils-icones{display:inline-flex;align-items:stretch}
.outils-icones .dd-btn,.outils-icones .btn-icone{
  width:44px;height:44px;padding:0;justify-content:center;color:var(--ink);
}
.outils-icones .dd .dd-btn{border-radius:10px 0 0 10px}
.outils-icones .export-wrap .btn-icone{border-radius:0 10px 10px 0;margin-left:-1px}
.outils-icones .dd-btn:hover,.outils-icones .btn-icone:hover{position:relative;z-index:1;color:var(--accent)}
.outils-icones .dd-caret{display:none}
/* Le déclencheur est étroit : le menu prend sa propre largeur, aligné à droite. */
.dd.dd-icone .dd-menu{min-width:190px;max-width:none;left:auto;right:0}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.export-wrap{position:relative}
.export-menu{
  display:none;position:absolute;right:0;top:calc(100% + 6px);z-index:40;min-width:230px;
  background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:6px;
  box-shadow:0 12px 32px rgba(0,0,0,.14);
}
.export-menu.open{display:block}
.export-menu a{
  display:block;padding:10px 12px;border-radius:8px;color:var(--ink);
  text-decoration:none;font-size:13.5px;font-weight:600;
}
.export-menu a:hover{background:var(--paper);color:var(--accent)}
.export-menu small{display:block;padding:6px 12px 4px;color:var(--faint);font-size:11.5px}

/* Notifications */
.bell-wrap{position:relative}
#bell-btn{position:relative}
/* Pastille de comptage.
 *
 * ANCRÉE DANS LE BOUTON, pas en dehors. Elle était posée en top:-3px /
 * right:-3px : elle débordait donc du bouton, et la barre ne lui laissant
 * aucune marge en haut, elle se retrouvait rognée contre le bord.
 *
 * Le bouton a 7px de padding vertical et 10px horizontal : la pastille s'y
 * loge sans jamais sortir, tout en restant collée au coin supérieur droit de
 * la cloche. Le liseré de la couleur de la barre la détache du tracé. */
.bell-dot{
  position:absolute;top:2px;right:4px;
  min-width:15px;height:15px;padding:0 3px;
  background:var(--accent);color:#fff;border-radius:8px;
  border:2px solid var(--surface);
  font-size:9.5px;font-weight:800;line-height:13px;text-align:center;
  font-variant-numeric:tabular-nums;
  /* Au-dessus du tracé de la cloche, jamais dessous. */
  z-index:1;
}
/* Sans contenu, min-width laissait un disque nu de la taille du badge —
   visible alors qu'il n'y a rien à signaler. */
.bell-dot:empty{display:none}
/* Rappel visuel quand une nouvelle commande arrive (badge live). */
@keyframes bellRing{
  0%,100%{transform:rotate(0)}
  20%{transform:rotate(-13deg)}40%{transform:rotate(11deg)}
  60%{transform:rotate(-7deg)}80%{transform:rotate(4deg)}
}

/* Panneau déroulant, ancré sous la cloche */
.notif-pop{
  display:none;position:absolute;right:0;top:calc(100% + 10px);z-index:60;
  width:360px;max-width:calc(100vw - 32px);
  background:var(--surface);border:1px solid var(--line);border-radius:14px;
  box-shadow:0 18px 44px rgba(0,0,0,.18);overflow:hidden;
}
.notif-pop.open{display:block;animation:notifIn .16s ease-out}
@keyframes notifIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
/* Petite flèche vers la cloche */
.notif-pop::before{
  content:'';position:absolute;top:-6px;right:16px;width:11px;height:11px;
  background:var(--surface);border-left:1px solid var(--line);border-top:1px solid var(--line);
  transform:rotate(45deg);
}
.notif-head{
  display:flex;align-items:center;justify-content:space-between;gap:10px;
  padding:13px 15px;border-bottom:1px solid var(--line-soft);
}
.notif-head b{font-size:13.5px}
.notif-clear{
  border:none;background:none;cursor:pointer;font:inherit;
  color:var(--accent);font-size:12px;font-weight:600;padding:2px 4px;border-radius:6px;
}
.notif-clear:hover{text-decoration:underline}
.notif-list{max-height:340px;overflow-y:auto}
.notif{
  display:flex;align-items:center;gap:11px;padding:11px 15px;cursor:pointer;
  border-bottom:1px solid var(--line-soft);text-decoration:none;color:var(--ink);
}
.notif:last-child{border-bottom:none}
.notif:hover{background:var(--paper)}
.notif-ico{
  flex:none;width:32px;height:32px;border-radius:9px;
  display:grid;place-items:center;font-size:14px;background:var(--raise);
}
.notif-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.notif-txt b{font-size:13px;font-weight:700}
.notif-txt small{color:var(--muted);font-size:11.5px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.notif-when{flex:none;color:var(--faint);font-size:11px}
.notif-empty{padding:30px 18px;text-align:center;color:var(--muted)}
.notif-empty .ico{font-size:26px;margin-bottom:8px;color:var(--accent)}
.notif-empty p{font-size:13.5px;font-weight:600;margin-bottom:4px}
.notif-empty small{font-size:11.5px;color:var(--faint)}
/* Carte mise en avant quand on arrive depuis une notification */
.card.flash{animation:flash 1.6s ease-out}
@keyframes flash{
  0%,100%{box-shadow:var(--shadow)}
  15%,60%{box-shadow:0 0 0 3px rgba(194,65,12,.35)}
}
.badge-new{
  display:inline-block;vertical-align:middle;margin-left:7px;
  background:var(--accent);color:#fff;border-radius:20px;padding:2px 8px;
  font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;
}
/* Badge « Groupe » sur une carte devis de commande groupée. */
/* Commande saisie à la main : seul le badge la distingue (carte identique aux autres). */
.badge-manuelle{
  display:inline-block;vertical-align:middle;margin-left:7px;
  background:var(--manuel-soft);color:var(--manuel);border-radius:20px;padding:2px 8px;
  font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;
}
.pill.manuelle{background:var(--manuel-soft);color:var(--manuel)}
/* ── Formulaire de commande manuelle : deux étapes ──
   En-tête (titre + étapes) et pied (actions) fixes, contenu défilant entre
   les deux : les boutons restent toujours visibles. */
.modal-box.mn-box{width:min(96vw,760px);padding:0;display:flex;flex-direction:column;overflow:hidden}
.mn-tete{padding:22px 26px 0;border-bottom:1px solid var(--line-soft);background:var(--surface)}
.mn-tete h3{margin-bottom:2px}
.mn-tete p.sub{margin-bottom:14px}
.mn-etapes{display:flex;gap:6px;margin:0 -2px}
.mn-etape{
  flex:1;display:flex;align-items:center;gap:10px;padding:10px 4px 12px;
  border:0;border-bottom:3px solid transparent;background:none;color:var(--muted);
  font:inherit;font-size:13px;font-weight:700;text-align:left;cursor:default;
}
.mn-etape .num{
  width:26px;height:26px;border-radius:50%;flex:none;display:inline-flex;align-items:center;justify-content:center;
  background:var(--raise);color:var(--muted);font-size:12px;font-weight:800;transition:.2s;
}
.mn-etape small{display:block;font-size:11px;font-weight:500;color:var(--faint)}
.mn-etape.on{color:var(--ink);border-bottom-color:var(--manuel)}
.mn-etape.on .num{background:var(--manuel);color:#fff}
.mn-etape.fait .num{background:var(--manuel-soft);color:var(--manuel)}
.mn-corps{padding:18px 26px 6px;overflow-y:auto;flex:1;min-height:0;background:var(--paper)}
.mn-page[hidden]{display:none}
.mn-page{animation:mnIn .22s ease-out}
@keyframes mnIn{from{opacity:0;transform:translateX(10px)}to{opacity:1;transform:none}}
.mn-carte{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px 18px 18px;margin-bottom:14px}
.mn-carte-titre{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.mn-carte-titre .ico{
  width:30px;height:30px;border-radius:8px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  background:var(--manuel-soft);color:var(--manuel);
}
.mn-carte-titre b{font-size:14px;font-weight:800;display:block}
.mn-carte-titre small{font-size:11.5px;color:var(--muted)}
.mn-grille{display:grid;grid-template-columns:1fr 1fr;gap:12px 14px}
.mn-grille.trois{grid-template-columns:1fr 1.4fr 1fr}
.mn-grille .plein{grid-column:1/-1}
.mn-champ label{display:block;font-size:12px;font-weight:600;color:var(--ink);margin-bottom:5px;letter-spacing:0;text-transform:none}
.mn-champ label .opt{font-size:11px}
/* Astérisque rouge des champs obligatoires. */
.mn-box .req{color:var(--danger);font-weight:800;margin-left:2px}
.mn-legende{font-size:11.5px;color:var(--muted);margin:-4px 0 12px}
.mn-titre-wrap{flex:1;min-width:0;position:relative}
.mn-titre-wrap .req{position:absolute;top:3px;right:30px;pointer-events:none;z-index:1}
/* Choix de l'article : menu déroulant (catalogue fermé, aucune saisie). */
.mn-titre-wrap .dd{display:block;width:100%}
.mn-titre-wrap .dd-btn{height:40px;border-radius:9px;font-size:13.5px;font-weight:600;padding:0 12px}
.mn-titre-wrap .dd[data-value=""] .dd-txt{color:var(--faint);font-weight:500}
.mn-titre-wrap .dd.open .dd-btn,.mn-titre-wrap .dd-btn:hover{border-color:var(--manuel)}
.mn-titre-wrap .dd.open .dd-btn{box-shadow:0 0 0 3px var(--manuel-soft)}
.mn-titre-wrap .dd.erreur .dd-btn{border-color:var(--danger);box-shadow:0 0 0 3px var(--danger-soft)}
/* Menu à défilement propre : hauteur bornée, barre de défilement toujours
   visible (sinon le dernier article, Sweatshirt, semblait absent). */
.mn-titre-wrap .dd-menu{max-height:260px;overflow-y:scroll;overscroll-behavior:contain;padding:6px;scrollbar-width:thin;scrollbar-color:var(--manuel) transparent}
.mn-titre-wrap .dd-menu::-webkit-scrollbar{width:8px}
.mn-titre-wrap .dd-menu::-webkit-scrollbar-thumb{background:var(--manuel-soft);border-radius:8px;border:2px solid var(--surface)}
.mn-titre-wrap .dd-menu:hover::-webkit-scrollbar-thumb{background:var(--manuel)}
.mn-titre-wrap .dd-groupe{
  font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);
  padding:9px 10px 4px;
}
.mn-titre-wrap .dd-groupe:first-child{padding-top:3px}
.mn-titre-wrap .dd-item{display:flex;align-items:center;gap:10px;padding:6px 10px}
.mn-titre-wrap .dd-item .ico-art{
  width:26px;height:26px;border-radius:7px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  background:var(--manuel-soft);font-size:14px;
}
.mn-titre-wrap .dd-item.on{background:var(--manuel-soft);color:var(--manuel)}
/* Prix unitaire de l'article (entre le choix et la quantité) : prérempli
   depuis la grille de prix, modifiable. */
.mn-prix-wrap{display:flex;align-items:center;gap:6px;flex:none}
.mn-prix-wrap span{font-size:12px;color:var(--muted);font-weight:600;white-space:nowrap}
.mn-prix-wrap .mn-prix{width:104px;text-align:right}
.mn-prix-wrap .mn-prix.auto{background:var(--manuel-soft);border-color:color-mix(in srgb,var(--manuel) 30%,var(--line))}
.mn-prix-aide{font-size:11.5px;color:var(--muted);margin:6px 0 0 32px}
.mn-prix-aide b{color:var(--ink)}
.mn-total-calcule{background:var(--raise);font-weight:800;cursor:default}
.mn-reglement{
  display:flex;align-items:center;height:40px;padding:0 14px;border-radius:9px;
  background:var(--manuel-soft);color:var(--manuel);font-size:13px;font-weight:700;
}
/* Étape 3 : lignes de facture (articles de l'étape 2) + totaux HT / TVA / TTC. */
.mn-table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px}
.mn-table{width:100%;border-collapse:collapse;font-size:13px;min-width:520px}
.mn-table th{
  text-align:right;font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;
  color:var(--muted);background:var(--raise);padding:9px 12px;white-space:nowrap;
}
.mn-table th:first-child,.mn-table td:first-child{text-align:left}
.mn-table td{padding:10px 12px;border-top:1px solid var(--line-soft);text-align:right;vertical-align:middle;white-space:nowrap}
.mn-table td:first-child{white-space:normal}
.mn-table td b{display:block;font-size:13px}
.mn-table td small{display:block;color:var(--muted);font-size:11.5px;margin-top:2px}
.mn-table .mn-ht{width:96px;height:34px;text-align:right;padding:0 8px}
.mn-table .mn-q{width:76px;height:34px;text-align:right;padding:0 8px}
.mn-table .mn-ht.a-saisir{border-color:var(--warn);box-shadow:0 0 0 3px var(--warn-soft)}
.mn-table .badge-saisie{display:inline-block;font-size:10px;font-weight:800;color:var(--warn);background:var(--warn-soft);border-radius:20px;padding:1px 7px;margin-top:3px}
.mn-table tfoot td{border-top:1px solid var(--line);background:var(--paper);padding:7px 12px;font-size:12.5px;color:var(--muted)}
.mn-table tfoot td:first-child{text-align:right}
.mn-table tfoot tr.mn-ttc td{font-size:15px;font-weight:800;color:var(--ink);padding:11px 12px}
.mn-table .vide{color:var(--faint)}
/* Manches personnalisées d'un textile (étape 3). */
.mn-manches{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:6px}
.modal-box .mn-table .mn-manches label{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--ink);cursor:pointer;margin:0}
.mn-manches input{width:15px;height:15px;accent-color:var(--manuel);cursor:pointer}
.mn-manches .px{color:var(--muted);font-weight:500}
@media (max-width:640px){
  .mn-article-haut{flex-wrap:wrap}
  .mn-titre-wrap{flex-basis:calc(100% - 70px)}
  .mn-prix-aide{margin-left:0}
}
/* Design de l'article : zone de dépôt bien visible sous ses détails, c'est le
   fichier principal de l'article. */
.mn-design{
  margin-top:10px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  min-height:120px;padding:22px 16px;text-align:center;
  border:2px dashed var(--line);border-radius:12px;background:var(--surface);
  color:var(--muted);font-size:12.5px;cursor:pointer;transition:.15s;
}
.mn-design:hover,.mn-design.survol{border-color:var(--manuel);background:var(--manuel-soft);color:var(--manuel)}
.mn-design .ico{width:44px;height:44px;border-radius:12px;flex:none;display:inline-flex;align-items:center;justify-content:center;background:var(--manuel-soft);color:var(--manuel);font-size:20px}
.mn-design b{display:block;color:var(--ink);font-weight:700;font-size:14px;margin-bottom:2px}
/* Détails de l'article : 2 lignes suffisent (le champ s'agrandit à la main).
   Sans cette règle, la hauteur minimale des textarea de modale (120 px) s'appliquait. */
.modal-box .mn-article textarea.mn-input{min-height:48px;height:56px}
.mn-design-liste{display:flex;flex-direction:column;gap:6px;margin-top:6px}
.mn-design-liste:empty{display:none}
.mn-input{
  width:100%;height:40px;padding:0 12px;border:1px solid var(--line);border-radius:9px;
  background:var(--surface);color:var(--ink);font:inherit;font-size:13.5px;font-weight:500;outline:none;
  transition:border-color .15s, box-shadow .15s;
}
textarea.mn-input{height:auto;min-height:64px;padding:9px 12px;line-height:1.45;resize:vertical}
.mn-input::placeholder{color:var(--faint);font-weight:400}
.mn-input:focus{border-color:var(--manuel);box-shadow:0 0 0 3px var(--manuel-soft)}
.mn-input.erreur{border-color:var(--danger);box-shadow:0 0 0 3px var(--danger-soft)}
/* Articles */
.mn-article{border:1px solid var(--line);border-radius:10px;padding:12px;margin-bottom:10px;background:var(--paper)}
.mn-article-haut{display:flex;gap:8px;align-items:center}
.mn-article-haut .num-art{
  width:24px;height:24px;border-radius:6px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  background:var(--ink);color:var(--surface);font-size:11.5px;font-weight:800;
}
.mn-article-haut .mn-titre{flex:1;min-width:0}
.mn-qte-wrap{display:flex;align-items:center;gap:6px;flex:none}
.mn-qte-wrap span{font-size:12px;color:var(--muted);font-weight:600}
.mn-qte-wrap .mn-qte{width:84px;text-align:right}
.mn-article textarea{margin-top:8px}
.mn-retirer{border:0;background:none;cursor:pointer;font-size:14px;color:var(--muted);width:32px;height:32px;border-radius:8px;flex:none}
.mn-retirer:hover{background:var(--danger-soft);color:var(--danger)}
.mn-ajout{
  width:100%;justify-content:center;border-style:dashed;color:var(--manuel);background:transparent;
}
.mn-ajout:hover{border-color:var(--manuel);color:var(--manuel);background:var(--manuel-soft)}
/* Étape 2 : dépôt de fichiers */
.mn-categories{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.mn-cat{
  border:1px solid var(--line);background:var(--surface);color:var(--muted);border-radius:20px;
  padding:6px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;transition:.15s;
}
.mn-cat:hover{border-color:var(--manuel);color:var(--manuel)}
.mn-cat.on{background:var(--manuel);border-color:var(--manuel);color:#fff}
.mn-depot{
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;
  border:2px dashed var(--line);border-radius:12px;padding:28px 16px;cursor:pointer;
  background:var(--paper);color:var(--muted);transition:.15s;
}
.mn-depot:hover,.mn-depot.survol{border-color:var(--manuel);background:var(--manuel-soft);color:var(--manuel)}
.mn-depot .ico{width:44px;height:44px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;background:var(--surface);color:var(--manuel);box-shadow:var(--shadow)}
.mn-depot b{font-size:14px;color:var(--ink)}
.mn-depot small{font-size:11.5px}
.mn-fichiers{margin-top:12px;display:flex;flex-direction:column;gap:8px}
.mn-fichier{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
.mn-fichier .vignette{width:42px;height:42px;border-radius:8px;flex:none;object-fit:contain;background:var(--raise);display:inline-flex;align-items:center;justify-content:center;font-size:20px}
.mn-fichier .infos{flex:1;min-width:0}
.mn-fichier .infos b{display:block;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mn-fichier .infos small{display:block;font-size:11.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mn-fichier .infos small.err{color:var(--danger);font-weight:600}
.mn-fichier .barre{height:4px;border-radius:2px;background:var(--raise);overflow:hidden;margin-top:5px}
.mn-fichier .barre span{display:block;height:100%;width:0;background:var(--manuel);transition:width .15s}
.mn-fichiers-vide{font-size:12.5px;color:var(--faint);text-align:center;padding:6px 0}
/* Pied */
.mn-pied{display:flex;align-items:center;gap:10px;padding:14px 26px;border-top:1px solid var(--line-soft);background:var(--surface)}
.mn-pied .hint{flex:1;min-width:0;margin:0}
.mn-pied .btn{flex:none}
.mn-pied .btn.primary{background:var(--manuel);border-color:var(--manuel);color:#fff}
.mn-pied .btn.primary:hover{filter:brightness(1.08);color:#fff}
/* Étape 2 : sections repliables (articles & designs, textes & logos). */
.mn-pli{background:var(--surface);border:1px solid var(--line);border-radius:12px;margin-bottom:14px;overflow:hidden}
.mn-pli > summary{
  list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:14px 18px;user-select:none;
}
.mn-pli > summary::-webkit-details-marker{display:none}
.mn-pli > summary:hover{background:var(--raise)}
.mn-pli > summary .ico{
  width:30px;height:30px;border-radius:8px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  background:var(--manuel-soft);color:var(--manuel);
}
.mn-pli-titre{flex:1;min-width:0}
.mn-pli-titre b{font-size:14px;font-weight:800;display:block}
.mn-pli-titre small{font-size:11.5px;color:var(--muted)}
.mn-pli-chevron{color:var(--muted);transition:transform .2s;font-size:14px}
.mn-pli[open] .mn-pli-chevron{transform:rotate(180deg)}
.mn-pli-corps{padding:4px 18px 18px;border-top:1px solid var(--line-soft)}
.mn-sous-titre{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:16px 0 8px}
.mn-oui-non{display:inline-flex;background:var(--raise);border-radius:9px;padding:3px;gap:2px}
.mn-oui-non button{border:0;background:none;border-radius:7px;padding:8px 22px;font:inherit;font-size:13px;font-weight:700;color:var(--muted);cursor:pointer}
.mn-oui-non button.on{background:var(--surface);color:var(--manuel);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.mn-texte{border:1px solid var(--line);border-radius:10px;padding:12px;margin:10px 0;background:var(--paper)}
.mn-texte-haut{display:flex;gap:8px;align-items:center}
.mn-texte-haut .mn-t-texte{flex:1;min-width:0}
.mn-texte-haut .mn-t-art{width:auto;max-width:220px}
.mn-texte-bas{display:grid;grid-template-columns:1fr 1.4fr 1fr 110px;gap:8px;margin-top:10px}
.modal-box .mn-t-champ{display:flex;flex-direction:column;gap:4px;margin:0}
.mn-t-champ > span{font-size:11.5px;font-weight:600;color:var(--muted)}
.mn-t-unite{display:flex;align-items:center;gap:6px}
.mn-t-unite span{font-size:12px;color:var(--muted)}
.mn-logo-choix{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px}
.mn-logo-choix .mn-t-champ{min-width:180px}
@media (max-width:640px){ .mn-texte-bas{grid-template-columns:1fr 1fr} }
/* Confirmation de suppression : au-dessus du formulaire (z-index 110). */
.modal.mn-suppr-modal{z-index:120}
.mn-suppr-modal .modal-box{text-align:center;animation:mnSupprIn .2s ease-out}
.mn-suppr-modal h3{margin-top:4px}
.mn-suppr-ico{
  width:56px;height:56px;margin:2px auto 12px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;
  background:var(--danger-soft);color:var(--danger);
}
.mn-suppr-modal #mn-suppr-statut:empty{display:none}
@keyframes mnSupprIn{from{opacity:0;transform:scale(.95)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){ .mn-suppr-modal .modal-box{animation:none} }
.mn-suppr{color:var(--danger);border-color:var(--danger-soft)}
.mn-suppr:hover{background:var(--danger-soft);color:var(--danger);border-color:var(--danger)}
/* [hidden] perd contre .btn{display:inline-flex} : on le rétablit. */
.mn-box [hidden]{display:none !important}
.mn-etape{cursor:pointer}
.mn-ouvrir{display:inline-flex;align-items:center;justify-content:center;text-decoration:none}
.mn-recap-liste{display:grid;grid-template-columns:110px 1fr;gap:8px 14px;margin:0;font-size:13px}
.mn-recap-liste dt{color:var(--muted);font-weight:600}
.mn-recap-liste dd{margin:0;color:var(--ink);overflow-wrap:anywhere}
@media (max-width:640px){
  .mn-tete,.mn-corps,.mn-pied{padding-left:16px;padding-right:16px}
  .mn-grille,.mn-grille.trois{grid-template-columns:1fr}
  .mn-etape small{display:none}
  .mn-pied{flex-wrap:wrap}
  .mn-pied .hint{flex-basis:100%;order:-1}
}
.badge-group{
  display:inline-block;vertical-align:middle;margin-left:7px;
  background:var(--ok-soft);color:var(--ok);border-radius:20px;padding:2px 8px;
  font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;
}
/* Tableau de la liste des personnes (commande de groupe). */
.grp-list-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;margin-top:6px}
/* ── Commande de groupe compacte ─────────────────────────────────────────
   Le tableau défile dans son cadre, en-tête figé : 30 personnes tiennent
   sur un écran au lieu de 30 blocs répétés. */
.grp-scroll{max-height:480px;overflow:auto}
.grp-scroll thead th{position:sticky;top:0;z-index:1;background:var(--raise,#f6f4f1)}
.grp-recap{margin-top:6px;max-width:100%;overflow-x:auto}
.grp-agg{min-width:0;width:auto;border:1px solid var(--line);border-radius:10px}
.grp-design{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:16px;align-items:start;margin-top:6px}
@media (max-width:760px){.grp-design{grid-template-columns:1fr}}
.grp-svgs{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.grp-typo{margin-top:10px;font-size:12.5px}
.grp-typo .k{font-weight:700;color:var(--muted);margin-right:6px}
.grp-viewer{border:1px solid var(--line);border-radius:10px;padding:10px;background:var(--raise,#f6f4f1)}
.grp-viewer-bar{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;margin-bottom:8px;flex-wrap:wrap}
.grp-viewer-bar select{flex:1;min-width:140px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit;font-weight:500}
.grp-planche{display:block;width:100%;height:auto;border-radius:8px;background:#fff;cursor:zoom-in}
.grp-filtre{width:100%;max-width:360px;margin-top:6px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit}
/* Visuel du nom sur DAMIER, comme les vignettes .thumb et l'agrandissement :
   un fond gris foncé rendait illisible un texte noir ; le damier convient au
   noir comme au blanc. */
.grp-texte{height:32px;max-width:120px;object-fit:contain;border:1px solid var(--line);border-radius:5px;padding:2px 5px;cursor:zoom-in;
  background-color:#d4d4d8;
  background-image:
    linear-gradient(45deg,#bcbcc2 25%,transparent 25%,transparent 75%,#bcbcc2 75%),
    linear-gradient(45deg,#bcbcc2 25%,transparent 25%,transparent 75%,#bcbcc2 75%);
  background-size:10px 10px;
  background-position:0 0,5px 5px}
.grp-ok{color:#1f8a4c;font-weight:700}
/* Contrôles de groupe en AMBRE, pas en rouge : ce sont des points à
   vérifier, pas des erreurs bloquantes. */
.grp-ko{display:inline-block;color:#92400e;background:#fef3c7;border:1px solid #fcd34d;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;margin:1px 0}
.grp-list tr.grp-alerte td{background:#fffbeb}
.badge-alerte{display:inline-block;margin-left:6px;padding:2px 8px;border-radius:999px;background:#fef3c7;border:1px solid #fcd34d;color:#92400e;font-size:10.5px;font-weight:800;letter-spacing:.02em;vertical-align:middle}
/* Autorisation photos : discrète, verte si autorisée. */
.badge-photos{display:inline-block;margin-left:6px;padding:2px 8px;border-radius:999px;background:var(--raise);border:1px solid var(--line);color:var(--muted);font-size:10.5px;font-weight:700;vertical-align:middle;font-family:inherit}
.badge-photos.is-ok{background:color-mix(in srgb,#1f8a4c 12%,transparent);border-color:color-mix(in srgb,#1f8a4c 35%,transparent);color:#1f8a4c}
:root[data-theme="dark"] .grp-ko,
:root[data-theme="dark"] .badge-alerte{color:#fbbf24;background:rgba(251,191,36,.14);border-color:rgba(251,191,36,.35)}
:root[data-theme="dark"] .grp-list tr.grp-alerte td{background:rgba(251,191,36,.06)}
.btn-mini{padding:4px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit;font-size:12px;cursor:pointer}
.btn-mini:hover{border-color:var(--accent,#e2541b)}
.grp-detail{margin-top:8px;border:1px dashed var(--line);border-radius:10px;padding:8px 12px}
.grp-detail summary{cursor:pointer;font-weight:700;font-size:12.5px}
.grp-list{width:100%;border-collapse:collapse;font-size:12.5px;min-width:420px}
.grp-list th{
  text-align:left;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;
  color:var(--muted);padding:8px 10px;background:var(--raise);border-bottom:1px solid var(--line);
}
.grp-list td{padding:7px 10px;border-bottom:1px solid var(--line-soft)}
.grp-list tr:last-child td{border-bottom:none}
.grp-list .num{text-align:right;font-variant-numeric:tabular-nums}
/* Colonne typographie : police et corps du texte floqué, avec sa couleur. */
.typo-cell{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--muted)}
.typo-dot{
  width:11px;height:11px;border-radius:50%;flex:none;
  border:1px solid rgba(0,0,0,.18);box-shadow:inset 0 0 0 1px rgba(255,255,255,.35);
}

/* Upload de fichiers dans le modal de devis/facturation */
.attach-section{margin-top:16px}
.drop-zone{
  border:2px dashed var(--line);border-radius:12px;padding:32px 20px;
  background:var(--paper);cursor:pointer;transition:all .2s ease;
  text-align:center;margin-top:8px;
}
.drop-zone:hover{border-color:var(--accent);background:var(--accent-soft)}
.drop-zone.drag-over{border-color:var(--accent);background:var(--accent-soft);transform:scale(1.02)}
.drop-content{pointer-events:none}
.files-list{margin-top:12px;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.file-item{
  display:flex;align-items:center;gap:12px;padding:12px 14px;
  border-bottom:1px solid var(--line-soft);background:var(--surface);
}
.file-item:last-child{border-bottom:none}
.file-item.uploading{background:var(--warn-soft)}
.file-item.uploaded{background:var(--ok-soft)}
.file-item.error{background:var(--danger-soft)}
.file-icon{
  flex:none;width:24px;height:24px;display:grid;place-items:center;
  background:var(--line);border-radius:6px;font-size:12px;color:var(--surface);
}
.file-icon.pdf{background:#e53e3e;color:#fff}
.file-icon.doc{background:#2b6cb0;color:#fff}
.file-icon.xls{background:#38a169;color:#fff}
.file-icon.img{background:#805ad5;color:#fff}
.file-info{flex:1;min-width:0}
.file-name{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.file-size{font-size:11px;color:var(--muted);margin-top:2px}
.file-actions{flex:none;display:flex;gap:8px}
.file-remove{
  width:28px;height:28px;border:none;background:var(--danger);color:#fff;
  border-radius:6px;cursor:pointer;display:grid;place-items:center;
  font-size:16px;line-height:1;transition:.2s;
}
.file-remove:hover{background:#c53030}
.upload-progress{
  width:100%;height:3px;background:var(--line-soft);border-radius:2px;
  margin-top:6px;overflow:hidden;
}
.upload-bar{
  height:100%;background:var(--accent);border-radius:2px;
  transition:width .3s ease;transform-origin:left;
}
.grp-list tfoot td{font-weight:800;background:var(--raise)}
.grp-list .empty{color:var(--faint)}
/* 🆕 Récap commande groupée par tailles (modal quantités) */
.size-group-recap{background:var(--accent-soft);border:1px solid var(--accent);border-radius:12px;padding:16px;margin:16px 0}
.size-group-recap .lbl{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--accent);margin-bottom:10px}
/* Pastille de couleur devant le nom de la teinte.
   Bordure semi-opaque : sans elle, White et Ash disparaissent sur fond clair. */
.color-cell{display:inline-flex;align-items:center;gap:7px;white-space:nowrap}
.color-dot{
  width:13px;height:13px;border-radius:50%;flex:0 0 13px;
  border:1px solid rgba(0,0,0,.22);
  box-shadow:inset 0 1px 2px rgba(0,0,0,.12);
  -webkit-print-color-adjust:exact;print-color-adjust:exact
}

/* Récap agrégé couleur × taille (production). */
.grp-agg-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;margin-top:6px}
.grp-agg{width:100%;border-collapse:collapse;font-size:12.5px;min-width:360px}
.grp-agg th{
  font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;
  color:var(--muted);padding:8px 10px;background:var(--raise);border-bottom:1px solid var(--line);
  text-align:left;
}
.grp-agg th.num, .grp-agg td.num{text-align:center;font-variant-numeric:tabular-nums;min-width:38px}
.grp-agg td{padding:7px 10px;border-bottom:1px solid var(--line-soft)}
.grp-agg td:first-child{font-weight:600}
.grp-agg td.zero{color:var(--faint)}
.grp-agg td.tot{font-weight:800}
.grp-agg tfoot td{background:var(--raise);font-weight:800;border-bottom:none}

/* Liste des flocages. */
.grp-flocks{margin-top:10px}
.grp-flocks-lbl{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:var(--muted);margin-bottom:6px}
.grp-flock-list{display:flex;flex-wrap:wrap;gap:6px}
.grp-flock{
  font-size:12px;background:var(--raise);border:1px solid var(--line);border-radius:7px;
  padding:5px 9px;display:inline-flex;align-items:center;gap:5px;
}
.grp-flock em{color:var(--faint);font-style:normal;font-size:11px}

/* Modale de réglages */
.set-block{
  border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:16px;
  background:var(--paper);
}

/* ── Modale de maintenance ────────────────────────────────────────────────
   Fermer le configurateur coupe les commandes : l'écran doit dire l'état
   courant AVANT la commande qui le change, et prévenir des conséquences au
   moment où on bascule. D'où trois zones : en-tete, bandeau d'état, et un
   avertissement qui n'apparait qu'à l'activation.

   Toutes les couleurs passent par les jetons de thème, jamais en dur : le
   bandeau doit rester lisible en sombre comme en clair. */
.mnt-head{
  display:flex;align-items:flex-start;gap:13px;margin-bottom:18px;
  padding-bottom:18px;border-bottom:1px solid var(--line);
}
.mnt-head-ico{
  flex:none;width:42px;height:42px;border-radius:11px;
  display:flex;align-items:center;justify-content:center;
  background:var(--warn-soft);color:var(--warn);
}
.mnt-head-ico svg{width:21px;height:21px}
.mnt-head-txt{flex:1;min-width:0}
.mnt-head-txt h3{margin-bottom:3px}
.mnt-head-txt p{font-size:13px;color:var(--muted);margin:0}
/* Croix de fermeture : bouton réel, donc au clavier et aux lecteurs d'écran. */
.mnt-close{
  flex:none;border:0;background:none;padding:4px;margin:-4px -4px 0 0;
  color:var(--faint);cursor:pointer;border-radius:8px;line-height:0;
  transition:color .15s ease,background .15s ease;
}
.mnt-close:hover{color:var(--ink);background:var(--raise)}
.mnt-close:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.mnt-close svg{width:18px;height:18px}

/* Bandeau d'état — vert au repos, rouge en maintenance. */
.mnt-state{
  display:flex;align-items:flex-start;gap:12px;
  padding:14px 15px;border-radius:12px;
  border:1px solid color-mix(in srgb, var(--ok) 26%, transparent);
  background:var(--ok-soft);
  transition:background .2s ease,border-color .2s ease;
}
.mnt-state-ico{
  flex:none;width:27px;height:27px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;
  background:var(--ok);color:#fff;
}
.mnt-state-ico svg{width:15px;height:15px}
.mnt-state-txt{flex:1;min-width:0}
.mnt-state-txt strong{display:block;font-size:13.5px;font-weight:700;color:var(--ok);margin-bottom:2px}
.mnt-state-txt span{font-size:12.5px;color:var(--muted);line-height:1.45}
/* État actif : un seul attribut sur le bandeau fait basculer toute la zone. */
.mnt-state[data-on="1"]{
  background:var(--danger-soft);
  border-color:color-mix(in srgb, var(--danger) 26%, transparent);
}
.mnt-state[data-on="1"] .mnt-state-ico{background:var(--danger)}
.mnt-state[data-on="1"] .mnt-state-txt strong{color:var(--danger)}

/* Ligne de bascule : intitulé à gauche, interrupteur à droite. */
.mnt-row{
  display:flex;align-items:center;gap:16px;
  padding:17px 0;margin-top:4px;
  border-top:1px solid var(--line);border-bottom:1px solid var(--line);
}
.mnt-row-txt{flex:1;min-width:0}
.mnt-row-txt strong{display:block;font-size:14.5px;font-weight:700;margin-bottom:2px}
.mnt-row-txt span{font-size:12.5px;color:var(--muted);line-height:1.45}
/* L'interrupteur seul, sans libellé : le texte vit dans la colonne de gauche.
   La règle .switch generique garde son gap, neutralisé ici. */
.mnt-row .switch{gap:0;flex:none}
/* En maintenance, l'interrupteur vire au rouge et non à l'accent : il signale
   une coupure, pas une option activée. */
.mnt-row .switch input:checked{background:var(--danger);border-color:var(--danger)}
.mnt-row .switch input:focus-visible{
  box-shadow:0 0 0 3px color-mix(in srgb, var(--danger) 25%, transparent);
}

/* Avertissement — masqué tant que la maintenance est éteinte. */
.mnt-warn{
  display:none;align-items:flex-start;gap:11px;
  margin-top:16px;padding:13px 14px;border-radius:11px;
  background:var(--warn-soft);
  border:1px solid color-mix(in srgb, var(--warn) 24%, transparent);
}
.mnt-warn.show{display:flex}
.mnt-warn-ico{
  flex:none;width:21px;height:21px;border-radius:50%;margin-top:1px;
  display:flex;align-items:center;justify-content:center;
  background:var(--warn);color:#fff;font-size:13px;font-weight:800;
}
.mnt-warn-txt{flex:1;min-width:0}
.mnt-warn-txt strong{display:block;font-size:13px;font-weight:700;color:var(--warn);margin-bottom:3px}
.mnt-warn-txt span{font-size:12.5px;color:var(--muted);line-height:1.5}
.mnt-warn-txt code{
  font-size:12px;padding:1px 5px;border-radius:5px;
  background:var(--surface);border:1px solid var(--line);
}
@media (prefers-reduced-motion: reduce){
  .mnt-state{transition:none}
}
/* ── Interrupteur ─────────────────────────────────────────────────────────
   Une case à cocher dit « je coche une option » ; un interrupteur dit
   « j'allume ou j'éteins quelque chose ». Le mode maintenance ferme le
   configurateur aux clients : l'état doit se lire d'un coup d'oeil, sans
   chercher une coche.

   La case native reste dans le DOM, masquée : elle porte l'état, reçoit le
   clavier et déclenche les événements. Seule son apparence change — le
   JavaScript et le HTML existants continuent de fonctionner tels quels. */
.switch{display:flex;align-items:center;gap:11px;cursor:pointer;font-size:14px;font-weight:600}
.switch input{
  /* La propriété appearance neutralise le rendu natif sans retirer
     l'élément : il reste focusable et actionnable à la barre d'espace. */
  appearance:none;-webkit-appearance:none;margin:0;flex:none;cursor:pointer;
  position:relative;width:40px;height:23px;border-radius:12px;
  /* Piste eteinte assombrie : la variable --line seule se confondait avec le
     fond du panneau en theme clair, l'interrupteur passait inapercu.
     color-mix suit les deux themes sans dupliquer la regle. */
  background:color-mix(in srgb, var(--line) 55%, var(--muted));
  border:1px solid color-mix(in srgb, var(--line) 40%, var(--muted));
  transition:background .18s ease,border-color .18s ease;
}
/* La pastille, qui glisse d'un bord à l'autre. */
.switch input::after{
  content:'';position:absolute;top:2px;left:2px;width:17px;height:17px;
  border-radius:50%;background:#fff;
  box-shadow:0 1px 3px rgba(0,0,0,.28);
  transition:transform .18s cubic-bezier(.3,.8,.4,1);
}
.switch input:checked{background:var(--accent);border-color:var(--accent)}
.switch input:checked::after{transform:translateX(17px)}
.switch input:focus-visible{box-shadow:0 0 0 3px var(--accent-soft)}
.switch input:disabled{opacity:.5;cursor:not-allowed}
/* Le mouvement n'est qu'un agrément : on le retire si l'utilisateur le
   demande, l'état restant lisible par la couleur et la position. */
@media (prefers-reduced-motion: reduce){
  .switch input,.switch input::after{transition:none}
}
.mail-row{display:flex;gap:8px;align-items:stretch}
.mail-row .price-input{flex:1;min-width:0}
.mail-row .btn{flex:none;white-space:nowrap}

/* ── Modale Messages ──────────────────────────────────────────────────────
   Un seul écran : le texte s'édite sur place, l'aperçu vit dessous. Remplace
   les cartes de modèles, leurs badges et leurs boutons d'action — la gestion
   multi-modèles a disparu, un seul texte par type étant jamais envoyé. */
.msg-editor{
  /* Le reste est hérité de la règle .modal-box textarea : bordure, fond,
     focus. L'ancien champ redéclarait tout en style inline, à l'identique. */
  min-height:190px;
}
/* Jetons cliquables : un clic insère la variable au curseur. */
.msg-vars{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.msg-var{
  border:1px solid var(--line);background:var(--surface);color:var(--muted);
  border-radius:6px;padding:3px 8px;cursor:pointer;transition:.15s;
  font-family:ui-monospace,'SF Mono',Menlo,Consolas,monospace;font-size:11.5px;
}
.msg-var:hover{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}
.msg-preview-lbl{margin-top:16px;margin-bottom:6px;display:block}
/* Aperçu : le texte tel que le client le lira, variables remplacées. */
.msg-preview{
  background:var(--surface);border:1px solid var(--line-soft);border-radius:10px;
  padding:13px 15px;font-size:13px;line-height:1.55;color:var(--ink);
  white-space:pre-line;max-height:170px;overflow-y:auto;
}
.msg-preview.is-empty{color:var(--faint);font-style:italic}

/* ── Modale Prix ── */
.price-line{
  display:flex;align-items:center;justify-content:space-between;gap:14px;
  padding:10px 0;border-bottom:1px solid var(--line-soft);
}
.price-line:last-child{border-bottom:none}
.price-line label{font-size:13.5px;font-weight:600;margin:0}
.price-lbl{display:flex;flex-direction:column;gap:2px;min-width:0}
/* Précision sous le nom du produit (ex. « toutes couleurs et tailles »). */
.price-note{font-size:11px;color:var(--faint);font-weight:500}
/* Avertissement de troncature : discret, mais au-dessus des onglets — c'est là
   que l'opérateur lit les compteurs qu'il croirait sinon exhaustifs. */
.trunc-note{margin:0 0 12px;padding:8px 12px;border-left:3px solid var(--accent);
  border-top:1px solid var(--line);border-right:1px solid var(--line);
  border-bottom:1px solid var(--line);font-size:12.5px;color:var(--muted);
  border-radius:0 4px 4px 0}
/* ── Délais de production ───────────────────────────────────────────
   Une carte par produit, regroupées par famille. Le délai standard est
   toujours visible ; le délai « grande quantité » se déplie sur demande. */
/* ── Chiffre d'affaires par mois / par jour ─────────────────────────── */
.stat-clic{cursor:pointer}
/* Indice « Détail par mois › » sous le libellé de la carte cliquable. */
.stat-lien{font-size:11px;font-weight:700;color:var(--t);line-height:1;white-space:nowrap;
  margin-top:-3px;transition:letter-spacing .16s}
.stat-clic:hover .stat-lien,.stat-clic:focus-visible .stat-lien{text-decoration:underline;letter-spacing:.01em}
.stat-clic:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
#ca-modal .modal-box{width:min(96vw,860px);max-height:92vh;display:flex;flex-direction:column}
.ca-tete{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.ca-tete h3{margin:0}
.ca-vues{display:inline-flex;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.ca-vues button{border:none;background:transparent;padding:7px 16px;font:inherit;font-size:13px;font-weight:700;color:var(--muted);cursor:pointer}
.ca-vues button.on{background:var(--accent);color:#fff}
.ca-outils{display:flex;align-items:center;gap:10px;margin:14px 0 10px;flex-wrap:wrap}
.ca-outils select{padding:7px 10px;border:1px solid var(--line);border-radius:8px;font:inherit;font-size:13.5px;background:var(--surface);color:var(--ink)}
.ca-outils .btn{margin-left:auto;text-decoration:none}
.ca-retour{border:none;background:none;color:var(--accent);font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:0}
.ca-resume{display:flex;gap:22px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-bottom:12px}
.ca-resume b{display:block;color:var(--ink);font-size:19px;font-weight:800}
.ca-resume .ca-up,.ca-resume .ca-down{font-weight:700}
.ca-graph{display:flex;align-items:flex-end;gap:3px;height:170px;padding:6px 2px 0;border-bottom:1px solid var(--line)}
.ca-col{flex:1;min-width:0;height:100%;display:flex;align-items:flex-end;justify-content:center}
.ca-col.clic{cursor:pointer}
.ca-barre{width:100%;max-width:40px;min-height:2px;border-radius:5px 5px 0 0;background:var(--ok);opacity:.55;transition:opacity .15s}
.ca-col.courant .ca-barre{background:var(--accent);opacity:1}
.ca-col.futur .ca-barre{background:var(--line);opacity:1}
.ca-col.clic:hover .ca-barre{opacity:.9}
.ca-axe{display:flex;gap:3px;padding:4px 2px 0}
.ca-axe span{flex:1;min-width:0;text-align:center;font-size:10.5px;color:var(--muted);white-space:nowrap;overflow:hidden}
.ca-axe span.courant{color:var(--accent);font-weight:800}
.ca-scroll{overflow-y:auto;margin-top:14px;min-height:0}
.ca-table{width:100%;border-collapse:collapse;font-size:13px}
.ca-table th{position:sticky;top:0;background:var(--surface);text-align:right;font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);padding:6px 8px;border-bottom:1px solid var(--line)}
.ca-table th:first-child,.ca-table td:first-child{text-align:left}
.ca-table td{text-align:right;padding:7px 8px;border-bottom:1px solid var(--line-soft);font-variant-numeric:tabular-nums}
.ca-table tr.clic{cursor:pointer}
.ca-table tr.clic:hover td{background:var(--raise)}
.ca-table tr.futur td{color:var(--faint)}
.ca-table tr.courant td:first-child{color:var(--accent);font-weight:800}
.ca-table tr.total td{font-weight:800;border-top:2px solid var(--line);border-bottom:none}
.ca-up{color:var(--ok)}
.ca-down{color:var(--danger)}
.ca-note{margin:10px 0 0}
@media (max-width:560px){
  .ca-graph{height:120px}
  .ca-table th:nth-child(4),.ca-table td:nth-child(4){display:none}
  .ca-outils .btn{margin-left:0}
}
#delais-modal .modal-box{max-width:600px;max-height:92vh;display:flex;flex-direction:column}
#delais-modal .dl-scroll{overflow-y:auto;margin:0 -4px;padding:0 4px}
.dl-group{margin-top:18px}
.dl-group:first-child{margin-top:4px}
.dl-group-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;
  margin:0 0 8px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.dl-group-title{font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.dl-group-note{font-size:11.5px;color:var(--faint)}
.dl-card{padding:12px 0;border-bottom:1px solid var(--line-soft)}
.dl-card:last-child{border-bottom:none}
.dl-main{display:flex;align-items:center;justify-content:space-between;gap:16px}
.dl-name{font-size:14px;font-weight:700;color:var(--ink)}
.dl-field{display:flex;align-items:center;gap:8px;flex:none}

.dl-toggle{display:inline-flex;align-items:center;gap:8px;margin-top:8px;font-size:12.5px;
  color:var(--muted);cursor:pointer;user-select:none}
.dl-toggle input{width:15px;height:15px;accent-color:var(--accent);margin:0 4px 0 0;cursor:pointer;flex:none}
.dl-big{display:none;align-items:center;gap:8px;flex-wrap:nowrap;white-space:nowrap;margin-top:8px;padding:10px 12px;
  background:var(--paper);border:1px solid var(--line-soft);border-radius:10px;font-size:13px;color:var(--muted)}
.dl-big.on{display:flex}
.dl-big .price-input{font-size:13.5px}
/* Durée : un seul bloc visuel — le nombre à gauche, l'unité (liste grisée) à
   droite. L'unité ne peut plus être effacée par mégarde en tapant. */
.dl-dur{display:flex;align-items:stretch;border:1px solid var(--line);border-radius:10px;
  background:#fff;overflow:hidden;transition:border-color .15s,box-shadow .15s}
.dl-dur:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px rgba(194,65,12,.12)}
.dl-dur input{border:none;outline:none;background:transparent;min-width:0;flex:1;
  padding:9px 12px;font:inherit;font-size:14px;font-weight:600;color:var(--ink)}
.dl-dur select{border:none;border-left:1px solid var(--line);outline:none;cursor:pointer;
  background:var(--paper);color:var(--muted);font:inherit;font-size:13px;font-weight:600;
  padding:0 10px}
.dl-field .dl-dur{width:230px}
.dl-big .dl-dur{width:190px;margin-left:auto}
.dl-big .dl-seuil{width:64px;text-align:center;padding-left:6px;padding-right:6px}
.dl-err{border-color:var(--danger)!important;box-shadow:0 0 0 3px rgba(220,38,38,.12)}
.dl-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}
@media (max-width:560px){
  .dl-big{flex-wrap:wrap;white-space:normal}
  .dl-big .dl-dur{width:100%;margin-left:0}
  .dl-main{flex-direction:column;align-items:stretch;gap:6px}
  .dl-field .dl-dur{width:100%}
}
.price-field{display:flex;align-items:center;gap:8px;flex:none}
.price-field .price-input{width:110px;text-align:right;font-size:14px}
.price-cur{font-size:11.5px;color:var(--faint);font-weight:700;min-width:34px}

/* ── Tarifs dégressifs ────────────────────────────────────────────
   Bloc repliable sous chaque produit. La ligne de prix perd sa bordure
   quand un bloc la suit : c'est le bloc qui ferme le groupe. */
.price-line:has(+ .tier-block){border-bottom:none;padding-bottom:4px}
.tier-block{
  padding:0 0 12px;margin-bottom:2px;
  border-bottom:1px solid var(--line-soft);
}
.tier-sum{
  display:flex;align-items:center;gap:7px;
  list-style:none;cursor:pointer;user-select:none;
  font-size:11.5px;font-weight:700;color:var(--muted);
  padding:5px 0;
}
.tier-sum::-webkit-details-marker{display:none}
.tier-sum:hover{color:var(--ink)}
.tier-caret{width:12px;height:12px;flex:none;transition:transform .18s}
.tier-block[open] .tier-caret{transform:rotate(90deg);color:var(--accent)}
/* Compteur : pousse à droite, sert de résumé quand le bloc est replié. */
.tier-count{
  margin-left:auto;font-weight:600;font-size:11px;color:var(--faint);
  background:var(--raise);border-radius:20px;padding:2px 9px;
}

.tier-rows{display:flex;flex-direction:column;gap:6px;margin:8px 0 4px}
.tier-row{
  display:flex;align-items:center;gap:7px;
  background:var(--raise);border-radius:9px;padding:6px 8px;
}
.tier-from,.tier-unit,.tier-cur{font-size:11px;color:var(--faint);font-weight:600;flex:none}
.tier-row input{
  border:1px solid var(--line);border-radius:7px;
  background:var(--surface);color:var(--ink);
  font:inherit;font-size:12.5px;padding:5px 8px;text-align:right;outline:none;
  transition:border-color .15s,box-shadow .15s;
}
.tier-row input:focus{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-soft)}
.tier-min{width:62px}
.tier-price{width:76px}
/* Le prix est poussé à droite : les colonnes s'alignent d'un palier à l'autre. */
.tier-price{margin-left:auto}
.tier-del{
  width:24px;height:24px;flex:none;display:grid;place-items:center;
  border:none;border-radius:6px;background:none;color:var(--faint);
  cursor:pointer;transition:color .15s,background .15s;
}
.tier-del:hover{color:var(--danger);background:var(--danger-soft)}
.tier-del svg{width:13px;height:13px}

.tier-add{
  border:1px dashed var(--line);border-radius:8px;background:none;
  color:var(--muted);font:inherit;font-size:11.5px;font-weight:700;
  padding:6px 11px;cursor:pointer;transition:all .15s;
}
.tier-add:hover{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}

/* Écrans étroits : le palier passe sur deux lignes plutôt que de comprimer
   les champs au point de les rendre illisibles. */
@media (max-width:520px){
  .tier-row{flex-wrap:wrap}
  .tier-price{margin-left:0}
}

/* ── Modale Administrateurs ── */
.adm-row{
  display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--line);
  border-radius:12px;background:var(--surface);margin-bottom:8px;
}
.adm-row.is-blocked{opacity:.62}
.adm-av{
  width:36px;height:36px;flex:none;border-radius:50%;display:flex;align-items:center;
  justify-content:center;background:var(--accent-soft);color:var(--accent);
  font-size:12px;font-weight:800;letter-spacing:.02em;
}
.adm-main{flex:1;min-width:0}
.adm-mail{
  font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;
  text-overflow:ellipsis;display:flex;align-items:center;gap:6px;
}
.adm-you{
  font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;
  background:var(--raise);color:var(--muted);padding:2px 6px;border-radius:5px;
}
.adm-meta{
  font-size:11.5px;color:var(--faint);margin-top:3px;display:flex;
  align-items:center;gap:8px;flex-wrap:wrap;
}
.adm-shop{
  font-weight:700;color:var(--ok,#16a34a);
}
.adm-side{display:flex;flex-direction:column;align-items:flex-end;gap:7px;flex:none}
.adm-acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.btn.adm-mini{padding:5px 9px;font-size:11.5px;border-radius:8px}

/* Bloc identifiants générés */
.adm-cred-box{
  margin-top:12px;background:var(--raise);border:1px solid var(--line);
  border-radius:12px;padding:14px;
}
.adm-cred-line{
  display:flex;gap:8px;font-size:12.5px;padding:5px 0;align-items:baseline;
}
.adm-cred-line span{color:var(--faint);flex:none;min-width:86px}
.adm-cred-line b{word-break:break-all;user-select:all}

@media (max-width:560px){
  .dl-big{flex-wrap:wrap;white-space:normal}
  .dl-big .dl-dur{width:100%;margin-left:0}
  .adm-row{flex-wrap:wrap}
  .adm-side{width:100%;align-items:flex-start;flex-direction:row;justify-content:space-between}
}
.opt{font-weight:500;color:var(--faint);text-transform:none;letter-spacing:0}

/* Message éphémère (confirmation d'expédition) */
.toast{
  position:fixed;left:50%;bottom:28px;transform:translate(-50%,20px);z-index:90;
  background:var(--ink);color:var(--paper);border-radius:10px;
  padding:12px 20px;font-size:13.5px;font-weight:600;max-width:90vw;
  box-shadow:0 12px 30px rgba(0,0,0,.25);
  opacity:0;pointer-events:none;transition:opacity .2s, transform .2s;
}
.toast.show{opacity:1;transform:translate(-50%,0)}

/* ── Modale de confirmation (style « SweetAlert ») ──
   Affichée au-dessus des autres modales (z-index > .modal). */
.alert-modal{
  position:fixed;inset:0;background:rgba(10,10,12,.55);backdrop-filter:blur(3px);
  display:none;align-items:center;justify-content:center;z-index:200;padding:24px;
}
.alert-modal.open{display:flex}
.alert-box{
  background:var(--surface);border:1px solid var(--line);border-radius:18px;
  width:min(92vw,380px);padding:30px 26px 22px;text-align:center;
  box-shadow:0 30px 70px rgba(0,0,0,.32);
  animation:alertPop .22s cubic-bezier(.2,1.3,.5,1);
}
@keyframes alertPop{from{opacity:0;transform:scale(.88)}to{opacity:1;transform:scale(1)}}
/* Pastille de l'icône : verte (succès) ou rouge (erreur). */
.alert-ico{
  width:66px;height:66px;margin:0 auto 16px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;
  background:var(--ok-soft);color:var(--ok);
}
.alert-modal.is-error .alert-ico{background:var(--danger-soft);color:var(--danger)}
/* Le trait de la coche se dessine à l'ouverture. */
.alert-ico svg{stroke-dasharray:32;stroke-dashoffset:32;animation:alertDraw .4s .12s ease forwards}
@keyframes alertDraw{to{stroke-dashoffset:0}}
.alert-box h4{font-size:17px;font-weight:800;letter-spacing:-.01em;margin-bottom:6px}
.alert-box p{font-size:13px;color:var(--muted);line-height:1.5;margin-bottom:20px}
.alert-box .btn{width:100%;justify-content:center}
@media (prefers-reduced-motion:reduce){
  .alert-box,.alert-ico svg{animation:none}
  .alert-ico svg{stroke-dashoffset:0}
}
.set-block code{
  background:var(--surface);border:1px solid var(--line);border-radius:5px;
  padding:1px 5px;font-size:12px;
}

/* Actions sur un devis */
.quote-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;
  margin-top:14px;padding-top:14px;border-top:1px solid var(--line-soft)}
.btn.primary{background:var(--accent);color:#fff;border-color:var(--accent)}
.btn.primary:hover{background:#a83809;border-color:#a83809;color:#fff}
/* « + Nouvelle commande » flottant (en bas à droite, pendant le défilement). */
.fab-commande{
  position:fixed;right:24px;bottom:24px;z-index:80;
  display:inline-flex;align-items:center;gap:8px;padding:13px 20px 13px 16px;
  border:0;border-radius:999px;background:var(--accent);color:#fff;
  font:inherit;font-size:14px;font-weight:700;cursor:pointer;
  box-shadow:0 10px 28px color-mix(in srgb,var(--accent) 45%,transparent),0 2px 6px rgba(0,0,0,.12);
  opacity:0;transform:translateY(18px) scale(.92);pointer-events:none;
  transition:opacity .25s ease, transform .25s ease, background .15s;
}
.fab-commande.visible{opacity:1;transform:none;pointer-events:auto}
.fab-commande:hover{background:#a83809;transform:translateY(-2px)}
.fab-commande .fab-plus{
  width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
  background:rgba(255,255,255,.22);font-size:18px;line-height:1;
}
@media (max-width:560px){
  .dl-big{flex-wrap:wrap;white-space:normal}
  .dl-big .dl-dur{width:100%;margin-left:0}
  .fab-commande{right:16px;bottom:16px;padding:12px 16px 12px 12px;font-size:13px}
}
@media (prefers-reduced-motion: reduce){ .fab-commande{transition:none} }
.btn.danger{background:var(--danger);color:#fff;border-color:var(--danger);text-decoration:none}
.btn.danger:hover{filter:brightness(.9);color:#fff}
.btn:disabled{opacity:.55;cursor:not-allowed}
.hint{font-size:12px;color:var(--muted)}
.hint.ok{color:var(--ok);font-weight:600}
.hint.err{color:var(--accent);font-weight:600}

/* Lightbox */
.lightbox{position:fixed;inset:0;background:rgba(10,10,12,.86);display:none;align-items:center;justify-content:center;z-index:100;padding:30px;cursor:zoom-out}
.lightbox.open{display:flex}
.lightbox img{max-width:92vw;max-height:88vh;border-radius:10px;box-shadow:0 30px 80px rgba(0,0,0,.5);
  /* Damier : un aperçu transparent (texte blanc) reste lisible en grand. */
  background-color:#d4d4d8;
  background-image:
    linear-gradient(45deg,#bcbcc2 25%,transparent 25%,transparent 75%,#bcbcc2 75%),
    linear-gradient(45deg,#bcbcc2 25%,transparent 25%,transparent 75%,#bcbcc2 75%);
  background-size:22px 22px;background-position:0 0,11px 11px}
/* SVG de découpe : un vectoriel s'affiche à sa taille intrinsèque, que
   max-width ne fait que borner — il restait en timbre-poste au centre de
   l'écran. On l'étire à la largeur disponible, proportions conservées. */
.lightbox img.svg{width:min(92vw,1100px);height:auto;object-fit:contain;padding:24px}

/* Modale : envoi de facture */
.modal{position:fixed;inset:0;background:rgba(10,10,12,.6);backdrop-filter:blur(3px);
  display:none;align-items:center;justify-content:center;z-index:110;padding:24px;
  overflow-y:auto}
.modal.open{display:flex}
/* Une modale longue ne doit jamais dépasser l'écran : on borne sa hauteur et on
   fait défiler son contenu à l'intérieur. */
.modal-box{background:var(--surface);border:1px solid var(--line);border-radius:16px;
  width:min(94vw,480px);padding:24px;box-shadow:0 30px 70px rgba(0,0,0,.3);
  max-height:calc(100vh - 48px);overflow-y:auto;overscroll-behavior:contain}
.modal-box::-webkit-scrollbar{width:8px}
.modal-box::-webkit-scrollbar-thumb{background:var(--line);border-radius:8px}
.modal-box h3{font-size:17px;font-weight:800;letter-spacing:-.01em;margin-bottom:4px}
.modal-box p.sub{font-size:13px;color:var(--muted);margin-bottom:16px}
.modal-box label{display:block;margin-bottom:6px}
.modal-box textarea{width:100%;min-height:120px;padding:11px 13px;border:1px solid var(--line);
  border-radius:10px;background:var(--paper);color:var(--ink);font:inherit;font-size:13.5px;
  outline:none;resize:vertical;line-height:1.5}
.modal-box textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.modal-actions{display:flex;gap:10px;margin-top:18px}
.modal-actions .btn{flex:1;justify-content:center}
/* Ligne prix unitaire + total */
/* ── Chiffrage par famille (devis multi-produits) ───────────────────────── */
/* Total général, en tête de modale : le dernier chiffre que l'admin vérifie
   avant d'envoyer, et celui que le client verra. */
.inv-grand{
  display:flex;align-items:center;justify-content:space-between;gap:14px;
  background:var(--accent-soft);border:1px solid color-mix(in srgb,var(--accent) 25%,transparent);
  border-radius:12px;padding:11px 16px;margin-bottom:14px;
}
.inv-grand strong{font-size:22px;font-weight:800;letter-spacing:-.02em;color:var(--accent)}
/* Détail de la TVA : discret, sous le total. C'est une information de
   contrôle pour l'opérateur, pas un montant à saisir — d'où la taille
   réduite et la couleur atténuée, qui la distinguent des champs actifs. */
.inv-tva{
  margin:-8px 0 14px;padding:0 16px;
  font-size:12.5px;color:var(--muted);text-align:right;
}
.inv-tva strong{font-weight:700;color:var(--ink)}
.inv-tva em{font-style:normal;opacity:.8}
/* Marqueur TTC : sans lui, le détail de la TVA juste en dessous serait
   incompréhensible — on ne saurait pas de quoi elle est extraite. */
.inv-ttc{
  font-size:11px;font-weight:700;letter-spacing:.03em;
  color:var(--muted);margin-left:3px;
}
/* ── Fenêtre de chiffrage : tableau aligné ──────────────────────────────────
   Une ligne = Article | Prix unitaire (+ HT/TTC) | Qté | Total TTC. Les
   champs étaient empilés et le total flottait : on ne voyait ni ce qui
   restait à saisir, ni ce qui était HT ou TTC. */
#inv-modal .modal-box{width:min(96vw,840px);padding-bottom:0}
.inv-section{margin-top:14px}
.inv-section h4{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;
  letter-spacing:.04em;text-transform:uppercase;color:var(--muted);margin:0 0 6px}
.inv-section h4 .inv-compte{text-transform:none;letter-spacing:0;font-weight:700;font-size:11px;
  padding:2px 8px;border-radius:999px;background:var(--accent-soft);color:var(--accent)}
.inv-section h4 .inv-compte.is-ok{background:color-mix(in srgb,#1f8a4c 14%,transparent);color:#1f8a4c}
.inv-section.is-catalogue{opacity:.92}
.inv-tete,.inv-fam{display:grid;grid-template-columns:minmax(0,1fr) 128px 78px 104px 96px;gap:10px;align-items:center}
.inv-actions{text-align:right}
.inv-tete{font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;
  color:var(--faint);padding:0 4px 4px;border-bottom:1px solid var(--line)}
.inv-tete span:nth-child(n+2){text-align:right}
.inv-fam{padding:9px 4px;border-bottom:1px solid var(--line-soft);border-radius:8px}
.inv-fam:last-child{border-bottom:none}
.inv-fam.is-vide{background:color-mix(in srgb,var(--accent) 7%,transparent)}
.inv-fam-nom{min-width:0;font-size:13px;font-weight:700}
.inv-fam-nom small{display:block;font-weight:500;color:var(--muted);font-size:11.5px;margin-top:1px}
.inv-fam-nom .inv-palier{color:var(--accent);font-weight:600}
.inv-prix{display:flex;align-items:center;justify-content:flex-end;gap:5px}
.inv-unite{flex:none;font-size:10px;font-weight:800;letter-spacing:.04em;padding:3px 6px;border-radius:6px;
  background:var(--raise);color:var(--muted)}
.inv-unite.is-ht{background:var(--accent-soft);color:var(--accent)}
.inv-fam input{
  width:100%;min-width:0;padding:8px 9px;border:1px solid var(--line);border-radius:9px;
  background:var(--paper);color:var(--ink);font:inherit;font-size:14px;font-weight:700;
  outline:none;text-align:right;
}
.inv-fam.is-vide input[data-fam]{border-color:var(--accent)}
.inv-fam input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.inv-qte{text-align:right}
.inv-qte small{display:block;font-size:10.5px;color:var(--warn,#b45309);margin-top:2px;min-height:0}
.inv-fam-total{text-align:right;font-size:13.5px;font-weight:700;white-space:nowrap}
.inv-fam-total.is-empty{color:var(--faint);font-weight:500}
.inv-fam-ttc{display:block;font-size:11.5px;font-weight:600;color:var(--muted);margin-top:2px}
/* Retirer un article (le client s'est trompé). */
.inv-retirer{display:inline-flex;align-items:center;gap:4px;padding:6px 10px;border:1px solid #fcd34d;border-radius:8px;
  background:#fffbeb;color:#92400e;font:inherit;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}
.inv-retirer:hover:not(:disabled){background:#fef3c7;border-color:#f59e0b}
:root[data-theme="dark"] .inv-retirer{background:rgba(251,191,36,.12);border-color:rgba(251,191,36,.4);color:#fbbf24}
.inv-retirer:disabled{opacity:.45;cursor:not-allowed}
.inv-fam.is-retire{opacity:.55;background:transparent}
.inv-fam.is-retire .inv-fam-nom{text-decoration:line-through}
.inv-fam.is-retire .inv-retirer{text-decoration:none;opacity:1;color:var(--accent);border-color:var(--accent)}
.inv-retraits{margin:4px 0 0;padding:0 4px;text-align:right;font-size:12.5px;font-weight:700;color:#b45309}
/* Chiffrage en cours (enregistré automatiquement, pas encore envoyé). */
.inv-encours{margin:0 0 12px;padding:8px 12px;border-radius:10px;background:var(--raise);border:1px solid var(--line);font-size:12.5px;color:var(--muted)}
.inv-encours b{color:var(--ink)}
.inv-encours button{border:none;background:none;padding:0;margin-left:6px;font:inherit;font-weight:700;color:var(--accent);text-decoration:underline;cursor:pointer}
/* Ajouter un article au devis (libellé libre, design optionnel). */
.inv-ajout{margin-top:12px}
.inv-ajout-btn{width:100%;justify-content:center;border-style:dashed}
.inv-ajout-form{margin-top:10px;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--raise)}
.inv-ajout-form h4{margin:0 0 10px;font-size:13.5px}
.inv-aj-grille{display:grid;grid-template-columns:1.4fr 1.4fr .6fr .8fr;gap:10px;align-items:end}
.inv-aj-grille label,.inv-aj-fichier{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:700;color:var(--muted)}
.inv-aj-grille input{width:100%;min-width:0;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font:inherit;font-size:13.5px;background:var(--panel,#fff);color:var(--ink)}
.inv-aj-fichier{margin-top:10px}
.inv-aj-fichier input{font-size:12.5px;font-weight:500}
.inv-aj-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}
.inv-aj-design{display:inline-block;margin-top:3px;font-size:11.5px;font-weight:600;color:var(--accent)}
.inv-badge-ajout{display:inline-block;margin-right:6px;padding:1px 6px;border-radius:6px;background:var(--accent);color:#fff;font-size:10px;font-weight:800;letter-spacing:.03em;vertical-align:1px}
@media (max-width:620px){.inv-aj-grille{grid-template-columns:1fr 1fr}}
@media (max-width:620px){
  .inv-tete{display:none}
  .inv-fam{grid-template-columns:1fr 1fr;row-gap:6px}
  .inv-fam-nom{grid-column:1/-1}
}
/* Message au client, replié par défaut. */
.inv-msg-bloc{margin-top:16px;border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.inv-msg-bloc summary{cursor:pointer;font-size:12.5px;font-weight:700}
.inv-msg-bloc summary span{color:var(--muted);font-weight:500}
.inv-msg-bloc textarea{margin-top:10px}
/* Pied FIXE : total, TVA, reste à saisir et envoi restent visibles. */
.inv-pied{position:sticky;bottom:0;z-index:2;margin:16px -24px 0;padding:12px 24px 14px;
  background:var(--surface);border-top:1px solid var(--line);box-shadow:0 -10px 24px rgba(0,0,0,.06)}
.inv-pied .inv-grand{margin-bottom:6px}
.inv-pied .inv-tva{margin:0 0 4px;padding:0 4px}
.inv-pied .modal-actions{margin-top:8px}
.inv-reste{margin:4px 0 0;padding:0 4px;text-align:right;font-size:12.5px;font-weight:700;color:var(--accent)}
.price-row{display:flex;gap:14px;align-items:flex-end}
.price-row>div:first-child{flex:1}
.price-input{width:100%;padding:11px 13px;border:1px solid var(--line);border-radius:10px;
  background:var(--paper);color:var(--ink);font:inherit;font-size:16px;font-weight:700;outline:none}
.price-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.price-total{background:var(--raise);border-radius:10px;padding:9px 14px;text-align:right;min-width:150px}
.price-total strong{display:block;font-size:19px;font-weight:800;letter-spacing:-.02em;margin-top:2px}

@media (max-width:640px){
  /* Carte commande / devis : le bloc de droite passe sous le titre.
     Grille 2 lignes : les pastilles occupent la 1re (sinon « Shopify : Non
     traitée » se comprimait sur 3 lignes), prix et date se partagent la 2e. */
  .head{grid-template-columns:auto 1fr;gap:12px}
  /* Flex + wrap plutôt qu'une grille : les cartes COMMANDE ont un conteneur
     .pills, les cartes DEVIS une pastille directe. Le flex gère les deux. */
  .head .right{
    grid-column:1/-1;width:100%;max-width:none;text-align:left;
    flex-direction:row;flex-wrap:wrap;align-items:center;
    justify-content:flex-start;gap:8px;
  }
  /* Les pastilles prennent toute la ligne, puis s'enroulent entre elles. */
  .head .right .pills{
    flex:1 0 100%;
    display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-start;
  }
  /* Chaque pastille garde sa largeur naturelle, sur une seule ligne de texte
     (« Shopify : Non traitée » se comprimait sur 3 lignes). */
  .head .right .pill{flex:none;white-space:nowrap}
  /* Devis : la pastille est un enfant DIRECT (pas de .pills). Elle ouvre la
     ligne, le prix la suit. */
  .head .right > .pill{align-self:flex-start}
  /* Prix, puis date poussée à droite. Le 2e .when (« Brouillon #… ») passe
     à la ligne suivante plutôt que d'être collé à la date. */
  .head .right .amount{white-space:nowrap}
  .head .right .when{white-space:nowrap}
  .head .right .amount ~ .when:first-of-type{margin-left:auto;text-align:right}
  /* En colonne étroite, les pastilles reprennent la 1re ligne : le DOM les
     place désormais APRÈS le montant (ordre de lecture du bureau), on
     rétablit ici la disposition mobile d'origine. */
  .head .right .pills{order:-1}
}

/* ══════════════════ MOBILE ══════════════════ */
@media (max-width:760px){
  /* Filet de sécurité : la page ne défile jamais horizontalement. */
  html,body{max-width:100%;overflow-x:hidden}

  /* — Barre du haut : hauteur libre, actions sur une 2e ligne défilante — */
  .topbar{
    height:auto;flex-wrap:wrap;gap:8px;padding:10px 14px;
    align-items:center;
  }
  .brand{flex:1;min-width:0}                 /* min-width:0 => l'ellipse marche */
  .brand-txt{min-width:0}
  .brand-txt b{
    font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  }
  /* Le sous-titre passait sur 3 lignes : on le masque, il n'apporte rien ici. */
  .brand-txt span{display:none}

  .topbar-actions{
    order:3;
    /* width:100% ne suffit pas : sans min-width:0 ni max-width, la ligne de
       boutons s'étire au-delà de l'écran et pousse toute la page en largeur. */
    width:100%;min-width:0;max-width:100%;
    gap:4px;
    overflow-x:auto;                          /* si trop de boutons : défilement */
    -webkit-overflow-scrolling:touch;
    scrollbar-width:none;
    padding-bottom:2px;
  }
  .topbar-actions::-webkit-scrollbar{display:none}
  .theme-btn,.logout{
    font-size:11.5px;padding:6px 8px;gap:4px;white-space:nowrap;flex:none;
  }
  /* La cloche reste en tête de ligne, toujours accessible. */
  .bell-wrap{order:-1}

  /* La barre défile horizontalement (overflow-x:auto) : un panneau en
     position:absolute y serait rogné. On le sort du flux de la barre et on
     l'ancre au bord droit de l'écran. La barre a ici une hauteur libre
     (deux lignes) : le décalage vertical est mesuré à l'ouverture et posé
     dans --cog-top plutôt que deviné. */
  .cog-menu{
    position:fixed;top:var(--cog-top,60px);right:12px;
    width:auto;min-width:242px;
  }
  .cog-menu::before{display:none}

  /* — Stats : 2 colonnes. Le chiffre est réduit et ne se coupe plus
       (« 4510,60 € » passait sur 2 lignes). — */
  .stats{grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:20px}
  /* Le filet coloré occupe 3px à gauche : on décale le contenu d'autant. */
  .stat{padding:13px 13px 13px 15px;gap:8px}
  /* Cartes plus compactes ici : un écart intermédiaire, sinon elles s'étirent. */
  .stat-body{min-width:0;gap:7px}
  .stat .num{font-size:19px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  /* Deux colonnes étroites ne peuvent pas tenir 25 caractères sur une ligne :
     l'ellipse du desktop couperait « estimé ». Ici on laisse le libellé se
     replier — mieux vaut deux lignes lisibles qu'un mot amputé. */
  .stat .cap{
    font-size:9.5px;letter-spacing:.02em;line-height:1.3;
    white-space:normal;overflow:visible;text-overflow:clip;
  }
  .stat-ico{width:34px;height:34px;flex:none}

  /* — Barre d'outils : recherche pleine largeur — */
  .toolbar{flex-direction:column;align-items:stretch;gap:8px}
  .toolbar .search{width:100%}
  .filters{width:100%}
  .filters .dd{flex:1;min-width:0;display:block}
  .export-wrap{width:100%}
  .export-wrap .btn{width:100%;justify-content:center}
  /* Boutons icônes : gardent leur taille, à droite de la ligne. */
  .filters .outils-icones{margin-left:auto}
  .outils-icones .dd{flex:none}
  .outils-icones .export-wrap{width:auto}
  .outils-icones .export-wrap .btn{width:44px}
  #btn-nouvelle-commande{justify-content:center}

  /* — Filtres de liste : un menu par ligne, pleine largeur.
       Côte à côte, « Tous les statuts (30) » était tronqué. — */
  .subfilters{gap:8px;flex-direction:column;align-items:stretch}
  .subfilters .dd{width:100%;min-width:0;display:block}

  /* — Modales : plein écran utile — */
  .modal{padding:12px}
  .modal-box{padding:18px;max-height:calc(100vh - 24px)}
  .inv-pied{margin:16px -18px 0;padding:10px 18px 12px}
  .modal-actions{flex-direction:column-reverse;gap:8px}
  .modal-actions .btn{width:100%}

  /* — Prix : label au-dessus du champ — */
  .price-line{flex-direction:column;align-items:stretch;gap:6px}
  .price-field{justify-content:space-between}
  .price-field .price-input{flex:1;width:auto}
}

/* Très petits écrans : une stat par ligne plutôt que des chiffres tronqués. */
@media (max-width:400px){
  .stats{grid-template-columns:1fr}
  .stat .num{font-size:22px}
}

/* ═══════════════════════════════════════════════════════════════
   PAGE DE CONNEXION
   Écran isolé (pas de nav, pas de contenu) : la carte porte seule
   la hiérarchie. Fond travaillé pour éviter l'aplat de gris.
   ═══════════════════════════════════════════════════════════════ */
.lg-wrap{
  min-height:100vh; display:flex; flex-direction:column;
  align-items:center; justify-content:center; gap:18px; padding:24px;
  position:relative;
  /* Nappe orangée montant du bord gauche, sur fond clair.
   *
   * Les deux halos précédents, centrés en haut et en bas, restaient
   * symétriques et discrets. Celui-ci est volontairement ASYMÉTRIQUE : il
   * naît hors cadre en bas à gauche et se dissipe vers le centre, ce qui
   * donne une direction au fond au lieu d'un simple voile.
   *
   * Trois couches superposées, de la plus large à la plus concentrée : une
   * diffusion très étendue pour la teinte générale, un cœur plus dense pour
   * l'intensité, et une touche chaude qui déborde vers le haut. Aucune image,
   * donc rien à charger — et les couleurs suivent le thème.
   *
   * Les unités sont en % de la fenêtre : la nappe garde ses proportions quelle
   * que soit la taille de l'écran, là où les unités ch variaient avec la
   * police. */
  background:
    radial-gradient(95% 75% at 8% 88%,
      color-mix(in srgb, var(--accent) 17%, transparent) 0%,
      color-mix(in srgb, var(--accent) 7%, transparent) 38%,
      transparent 72%),
    radial-gradient(55% 45% at 2% 96%,
      color-mix(in srgb, var(--accent) 22%, transparent) 0%,
      transparent 60%),
    radial-gradient(70% 55% at 22% 58%,
      color-mix(in srgb, var(--accent) 9%, transparent) 0%,
      transparent 65%),
    var(--paper);
}
/* Sur le fond nuit, l'accent est un cyan et non l'orange : la nappe garde donc
   la teinte du thème. On l'atténue de moitié — une couleur claire sur fond
   sombre porte bien plus loin que l'inverse, et la même intensité y paraîtrait
   laiteuse. */
:root[data-theme="dark"] .lg-wrap{
  background:
    radial-gradient(95% 75% at 8% 88%,
      color-mix(in srgb, var(--accent) 9%, transparent) 0%,
      color-mix(in srgb, var(--accent) 4%, transparent) 38%,
      transparent 72%),
    radial-gradient(55% 45% at 2% 96%,
      color-mix(in srgb, var(--accent) 12%, transparent) 0%,
      transparent 60%),
    var(--paper);
}
.lg-theme{
  position:absolute; top:20px; right:20px;
  width:38px; height:38px; display:grid; place-items:center;
  border:1px solid var(--line); border-radius:11px;
  background:var(--surface); color:var(--muted);
  cursor:pointer; transition:color .15s, border-color .15s, transform .15s;
}
.lg-theme:hover{color:var(--ink); border-color:var(--faint); transform:translateY(-1px)}
.lg-theme svg{width:17px;height:17px}

.lg-card{
  width:100%; max-width:400px;
  background:var(--surface); border:1px solid var(--line);
  border-radius:20px; padding:36px 32px 32px;
  /* Ombre en TROIS couches plutôt qu'une : un trait de lumière en haut, un
     contact rapproché, une portée large. C'est ce qui donne à la carte
     l'impression de reposer sur la page au lieu d'y être collée. */
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.7),
    0 1px 2px rgba(27,31,36,.05),
    0 12px 32px rgba(27,31,36,.07);
  /* Entrée discrète : la page de connexion est la première chose que voit
     l'équipe, un surgissement brut la rend abrupte. */
  animation:lg-in .32s cubic-bezier(.22,1,.36,1);
}
:root[data-theme="dark"] .lg-card{
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.04),
    0 1px 2px rgba(0,0,0,.3),
    0 12px 36px rgba(0,0,0,.35);
}
@keyframes lg-in{
  from{opacity:0; transform:translateY(8px) scale(.99)}
  to{opacity:1; transform:none}
}
/* Le mouvement est un confort : qui l'a désactivé au niveau du système ne
   doit pas le subir ici. */
@media (prefers-reduced-motion:reduce){
  .lg-card{animation:none}
}

/* Marque : le logo passe en pastille pleine — c'est le seul élément
   coloré avec le bouton, il ancre le regard en haut de carte.

   Séparée du titre par un filet : l'identité de l'outil et l'action demandée
   sont deux choses distinctes, et la carte gagne en structure. */
.lg-brand{
  display:flex; align-items:center; gap:12px;
  padding-bottom:22px; margin-bottom:24px;
  border-bottom:1px solid var(--line);
}
.lg-mark{
  width:42px; height:42px; flex:none; display:grid; place-items:center;
  border-radius:13px; background:var(--accent); color:#fff;
  /* Dégradé très léger : une pastille en aplat paraît plate à cette taille. */
  background-image:linear-gradient(160deg, rgba(255,255,255,.18), transparent 60%);
  box-shadow:0 4px 14px rgba(194,65,12,.3), inset 0 1px 0 rgba(255,255,255,.25);
}
.lg-mark svg{width:21px; height:21px; display:block}
:root[data-theme="dark"] .lg-mark{
  color:#05202b; box-shadow:0 4px 16px rgba(127,219,202,.24);
}
.lg-brand-txt{display:flex; flex-direction:column; gap:2px; min-width:0}
.lg-brand-txt b{font-size:15px; font-weight:800; letter-spacing:-.015em}
.lg-brand-txt span{font-size:11.5px; color:var(--muted); letter-spacing:.01em}

.lg-title{font-size:22px; font-weight:800; letter-spacing:-.028em; margin-bottom:6px}
.lg-sub{font-size:13px; color:var(--muted); margin-bottom:24px; line-height:1.5}

/* Messages d'erreur : barre latérale colorée plutôt qu'un aplat, plus
   lisible et moins agressif que le bloc plein d'origine. */
.lg-alert{
  display:flex; align-items:flex-start; gap:9px;
  padding:11px 13px; border-radius:10px; margin-bottom:18px;
  font-size:12.5px; line-height:1.45;
}
.lg-alert svg{width:16px; height:16px; flex:none; margin-top:1px}
.lg-alert.is-error{
  background:var(--accent-soft); color:var(--accent);
  border-left:3px solid var(--accent);
}
.lg-alert.is-blocked{
  background:var(--danger-soft); color:var(--danger);
  border-left:3px solid var(--danger);
}

.lg-form{display:flex; flex-direction:column; gap:15px}
.lg-field{display:flex; flex-direction:column; gap:8px}
.lg-lbl{
  font-size:10.5px; font-weight:700; letter-spacing:.07em;
  text-transform:uppercase; color:var(--muted);
  transition:color .15s;
}
/* L'étiquette s'allume avec son champ : le regard sait où il est, même sur
   un formulaire de deux lignes. */
.lg-field:focus-within .lg-lbl{color:var(--accent)}

/* Champ + icône : l'icône est posée DANS le champ, d'où le padding
   gauche de l'input et le positionnement absolu. */
.lg-input-wrap{position:relative; display:flex; align-items:center}
.lg-icon{
  position:absolute; left:13px; width:16px; height:16px;
  color:var(--faint); pointer-events:none; transition:color .15s;
}
.lg-input-wrap input{
  width:100%; padding:14px 14px 14px 42px;
  border:1px solid var(--line); border-radius:12px;
  background:var(--paper); color:var(--ink);
  font:inherit; font-size:14.5px; outline:none;
  transition:border-color .16s, box-shadow .16s, background .16s;
}
.lg-input-wrap input::placeholder{color:var(--faint)}
.lg-input-wrap input:hover{border-color:var(--faint)}
.lg-input-wrap input:focus{
  border-color:var(--accent); background:var(--surface);
  /* Anneau plus large qu'un simple trait : à 3 px il se confondait avec la
     bordure, à 4 il se lit franchement — y compris pour qui distingue mal
     les nuances de couleur. */
  box-shadow:0 0 0 4px var(--accent-soft);
}
.lg-input-wrap input:focus + .lg-icon,
.lg-input-wrap:focus-within .lg-icon{color:var(--accent)}

/* Le champ mot de passe réserve la place du bouton « œil ». */
#lg-pass{padding-right:44px}
.lg-eye{
  position:absolute; right:6px;
  width:32px; height:32px; display:grid; place-items:center;
  border:none; border-radius:8px; background:none;
  color:var(--faint); cursor:pointer; transition:color .15s, background .15s;
}
.lg-eye:hover{color:var(--ink); background:var(--raise)}
.lg-eye svg{width:16px; height:16px}
/* Mot de passe visible : l'œil est barré et prend la couleur d'accent. */
.lg-eye.is-on{color:var(--accent)}
.lg-eye.is-on::after{
  content:''; position:absolute; left:7px; right:7px; top:50%;
  height:1.6px; background:currentColor; border-radius:2px;
  transform:rotate(-45deg);
}

/* Autofill : Chrome impose son bleu et écrase le fond du champ. On le
   neutralise par une ombre interne de la taille du champ (seul moyen
   fiable), et on force la couleur du texte. */
.lg-input-wrap input:-webkit-autofill,
.lg-input-wrap input:-webkit-autofill:hover,
.lg-input-wrap input:-webkit-autofill:focus{
  -webkit-box-shadow:0 0 0 100px var(--paper) inset;
  box-shadow:0 0 0 100px var(--paper) inset;
  -webkit-text-fill-color:var(--ink);
  caret-color:var(--ink);
}

.lg-submit{
  margin-top:8px; width:100%; padding:14px;
  border:none; border-radius:12px;
  background:var(--accent); color:#fff;
  /* Même dégradé que la pastille de marque : les deux seuls éléments colorés
     de la page se répondent. */
  background-image:linear-gradient(180deg, rgba(255,255,255,.14), transparent 55%);
  font:inherit; font-size:14.5px; font-weight:700; letter-spacing:.01em;
  cursor:pointer; transition:filter .15s, transform .12s, box-shadow .15s;
  box-shadow:0 4px 14px rgba(194,65,12,.26), inset 0 1px 0 rgba(255,255,255,.2);
}
.lg-submit:hover{filter:brightness(1.06); transform:translateY(-1px);
  box-shadow:0 7px 20px rgba(194,65,12,.32), inset 0 1px 0 rgba(255,255,255,.2)}
.lg-submit:active{transform:translateY(0); filter:brightness(.98)}
/* Anneau de focus visible au clavier : le bouton est la seule action de la
   page, on ne doit jamais perdre sa trace en tabulant. */
.lg-submit:focus-visible{
  outline:none; box-shadow:0 0 0 4px var(--accent-soft), 0 4px 14px rgba(194,65,12,.26);
}
:root[data-theme="dark"] .lg-submit{
  color:#05202b; box-shadow:0 4px 14px rgba(127,219,202,.2);
}
:root[data-theme="dark"] .lg-submit:hover{box-shadow:0 6px 18px rgba(127,219,202,.26)}

.lg-foot{font-size:11px; color:var(--faint); text-align:center}

/* Écrans étroits : la carte occupe la largeur, sans marge inutile. */
@media (max-width:430px){
  .lg-wrap{padding:16px}
  .lg-card{padding:26px 20px 24px; border-radius:16px}
  .lg-theme{top:12px; right:12px}
}

/* ═══════════════════════════════════════════════════════════════
   BANDEAU « NOUVELLES DONNÉES »
   Remplace le rechargement automatique, qui coupait la lecture et la
   saisie. L'utilisateur actualise quand il le décide.
   ═══════════════════════════════════════════════════════════════ */
.refresh-bar{
  position:fixed;left:50%;bottom:22px;transform:translateX(-50%);
  z-index:4000;display:flex;align-items:center;gap:10px;
  padding:12px 14px 12px 16px;border-radius:999px;
  background:var(--ink);color:var(--paper);
  box-shadow:0 8px 28px rgba(0,0,0,.28);
  font-size:13px;font-weight:600;
  max-width:calc(100vw - 40px);
  min-width:320px;
  animation:refreshIn .22s ease;
}
@keyframes refreshIn{from{opacity:0;transform:translateX(-50%) translateY(8px)}}
.refresh-bar>svg{width:16px;height:16px;flex:none;opacity:.8}
.refresh-bar>span{
  white-space:nowrap;
  overflow:visible;
  text-overflow:clip;
  flex:1;
  min-width:0;
}
.refresh-bar button{
  flex:none;border:none;border-radius:999px;cursor:pointer;
  font:inherit;font-size:12px;font-weight:700;
  padding:6px 13px;background:var(--accent);color:#fff;
  transition:filter .15s;
}
.refresh-bar button:hover{filter:brightness(1.08)}
:root[data-theme="dark"] .refresh-bar button{color:#05202b}
/* Croix « ignorer » : discrète, elle ne concurrence pas l'action principale. */
.refresh-bar .refresh-bar-x{
  background:none;color:var(--paper);opacity:.55;
  padding:0;width:24px;height:24px;display:grid;place-items:center;
}
.refresh-bar .refresh-bar-x:hover{opacity:1;filter:none}
.refresh-bar .refresh-bar-x svg{width:13px;height:13px}

/* Étroit : le bandeau occupe la largeur. Pas de redéfinition de refreshIn ici —
   une @keyframes dans un @media écrase la règle globale selon l'ordre de
   cascade, ce qui casserait l'animation sur grand écran. L'animation part
   simplement de l'état translaté du bandeau plein format. */
@media (max-width:520px){
  .refresh-bar{
    left:12px;right:12px;bottom:12px;border-radius:12px;
    transform:none;animation:none;
    min-width:auto;
    padding:12px 14px;
  }
  .refresh-bar>span{
    white-space:normal;
    line-height:1.3;
  }
}

@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;

function shell(body: string, nonce = ''): string {
  const n = nonce ? ` nonce="${nonce}"` : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Administration du configurateur — Massacre</title>
<style${n}>${STYLE}</style></head><body>${body}
<script${n}>
(function(){
  // Thème mémorisé
  var KEY='ct_admin_theme';
  try{var t=localStorage.getItem(KEY);if(t)document.documentElement.setAttribute('data-theme',t);}catch(e){}
  window.toggleTheme=function(){
    var cur=document.documentElement.getAttribute('data-theme');
    // Défaut = clair : un premier clic passe donc au sombre, quelle que
    // soit la préférence système.
    var next = (cur === 'dark') ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme',next);
    try{localStorage.setItem(KEY,next);}catch(e){}
  };
})();
</script></body></html>`;
}

/** Page de connexion. */
/**
 * Page de connexion.
 * @param error  identifiants refusés
 * @param reason 'blocked' : la session a été coupée (compte bloqué/supprimé),
 *               d'où un message dédié plutôt qu'un écran de login muet.
 */
export function loginPage(
  error?: boolean,
  reason?: 'blocked',
  nonce = '',
): string {
  const alert = error
    ? `<div class="lg-alert is-error" role="alert">
         <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
           <circle cx="12" cy="12" r="9"/><path d="M12 7v6"/><circle cx="12" cy="16.5" r=".9" fill="currentColor" stroke="none"/>
         </svg>
         <span>E-mail ou mot de passe incorrect, ou compte bloqué.</span>
       </div>`
    : reason === 'blocked'
      ? `<div class="lg-alert is-blocked" role="alert">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
             <rect x="4" y="10.5" width="16" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>
           </svg>
           <span>Votre session a pris fin : votre accès a été suspendu. Contactez l’administrateur principal.</span>
         </div>`
      : '';

  return shell(`
  <div class="lg-wrap">
    <!-- Bascule de thème : la page de connexion précède le dashboard, elle
         doit pouvoir passer en sombre sans s'authentifier d'abord. -->
    <button type="button" class="lg-theme" onclick="toggleTheme()" title="Changer de thème" aria-label="Changer de thème">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>
      </svg>
    </button>

    <main class="lg-card">
      <div class="lg-brand">
        <!-- UN VÊTEMENT, ET LE MÊME QUE DANS LE CONFIGURATEUR.

             Le tracé est repris tel quel des onglets de vue du configurateur
             (sections/configurateur.liquid) : les deux interfaces pilotent le
             même atelier, elles doivent parler le même langage visuel. Une
             étoile, puis des curseurs de réglage, ne disaient ni l'un ni
             l'autre ce que cet espace administre. -->
        <div class="lg-mark">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
               stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 3 4 5.5 5.5 10 7 9.5V21h10V9.5L18.5 10 20 5.5 15 3"/>
            <path d="M9 3a3 3 0 0 0 6 0"/>
          </svg>
        </div>
        <div class="lg-brand-txt">
          <b>Administration</b>
          <span>Configurateur Massacre</span>
        </div>
      </div>

      <h1 class="lg-title">Connexion</h1>
      <p class="lg-sub">Accès réservé à l'équipe.</p>

      ${alert}

      <form method="post" action="/api/admin/login" class="lg-form">
        <div class="lg-field">
          <label class="lg-lbl" for="lg-email">E-mail</label>
          <div class="lg-input-wrap">
            <svg class="lg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>
            </svg>
            <input id="lg-email" name="email" type="email" autocomplete="username"
                   placeholder="vous@exemple.com" required autofocus>
          </div>
        </div>

        <div class="lg-field">
          <label class="lg-lbl" for="lg-pass">Mot de passe</label>
          <div class="lg-input-wrap">
            <svg class="lg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <rect x="4" y="10.5" width="16" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>
            </svg>
            <input id="lg-pass" name="password" type="password" autocomplete="current-password"
                   placeholder="••••••••" required>
            <!-- Révéler le mot de passe : une saisie masquée à l'aveugle est
                 la première cause d'échec de connexion. -->
            <button type="button" class="lg-eye" onclick="lgToggle(this)" aria-label="Afficher le mot de passe">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>
              </svg>
            </button>
          </div>
        </div>

        <button type="submit" class="lg-submit">Se connecter</button>
      </form>
    </main>

    <p class="lg-foot">Administration du configurateur · Massacre Officiel</p>
  </div>

  <script${nonce ? ` nonce="${nonce}"` : ''}>
    /* Bascule masqué/visible du mot de passe. L'icône passe en « œil barré »
       quand le texte est lisible, pour que l'état soit explicite. */
    function lgToggle(btn){
      var i = document.getElementById('lg-pass');
      if(!i) return;
      var show = i.type === 'password';
      i.type = show ? 'text' : 'password';
      btn.classList.toggle('is-on', show);
      btn.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
      i.focus();
    }
  </script>`, nonce);
}

/**
 * Pastille du statut Shopify, en français.
 * Déduite du suivi de production, qui est tenu aligné sur Shopify dans les
 * deux sens (voir shipping-status.ts). « Prête » n'existe pas chez Shopify :
 * la commande y est « en préparation ».
 */
function shipPill(o: Order): string {
  // Commande manuelle : absente de Shopify, aucun statut Shopify à montrer.
  if (estCommandeManuelle(o.shopifyOrderId)) {
    return `<span class="pill manuelle" title="Commande saisie à la main, déjà payée, absente de Shopify">Hors Shopify</span>`;
  }
  const prod = o.productionStatus || 'to_produce';
  const map: Record<string, [string, string]> = {
    to_produce: ['Non traitée', 'neutral'],
    producing: ['En préparation', 'warn'],
    ready: ['En préparation', 'warn'],
    shipped: ['Traitée', 'ok'],
  };
  let [label, cls] = map[prod] || map.to_produce;

  // Expédition partielle : Shopify a traité une partie des articles. Le suivi
  // de production ne sait pas l'exprimer (`fromShopify` laisse volontairement
  // l'atelier décider), donc sans ce cas la commande s'affichait « Non
  // traitée » alors qu'un colis est déjà parti.
  if (o.fulfillmentStatus === 'partial' && prod !== 'shipped') {
    label = 'Partiellement traitée';
    cls = 'warn';
  }

  const t = o.trackingNumber ? ` title="Suivi : ${esc(o.trackingNumber)}"` : '';
  return `<span class="pill ${cls}"${t}>Shopify : ${esc(label)}</span>`;
}

function statusPill(status: string | null): string {
  const s = (status || '').toLowerCase();
  if (s === 'paid') return `<span class="pill ok">Payé</span>`;
  if (s === 'pending') return `<span class="pill warn" title="pending">En attente</span>`;
  if (s === 'authorized') return `<span class="pill warn" title="authorized">Autorisé</span>`;
  return `<span class="pill neutral">${esc(status || '—')}</span>`;
}

/**
 * Typo du texte choisie par le client (police, taille, gras, italique,
 * couleur…), en pastilles lisibles sur la carte de commande.
 *
 * Lit les propriétés `_Texte*` écrites par le thème (recapitulatif.liquid),
 * les mêmes que la fiche de production (`blocTypoFiche`). Affichées brutes,
 * elles donnaient une vingtaine de pastilles « _TexteFontFamily »,
 * « _TexteDataMaxFit »… illisibles pour l'atelier.
 */
/**
 * Typo RETROUVÉE depuis le SVG (anciennes commandes, `Order.typoRetrouvee`),
 * convertie en pseudo-propriétés `_Texte*` : dashboard et fiche l'affichent
 * avec le même code que les propriétés envoyées par le thème. Une liste par
 * zone, face d'abord.
 */
function proprietesRetrouvees(parZone: any): Array<Array<{ name: string; value: string }>> {
  if (!parZone || typeof parZone !== 'object') return [];
  return ['f', 'fr', 'b']
    .filter((z) => parZone[z] && typeof parZone[z] === 'object')
    .map((z) => {
      const t = parZone[z];
      return [
        { name: '_TexteContenu', value: String(t.texte ?? '') },
        { name: '_TexteFontFamily', value: String(t.police ?? '') },
        { name: '_TexteFontSize', value: t.taillePx ? `${t.taillePx}px` : '' },
        { name: '_TexteColor', value: String(t.couleur ?? '') },
        { name: '_TexteDecoration', value: t.souligne ? 'underline' : 'none' },
        { name: '_TexteZone', value: z },
        { name: '_TexteSource', value: 'svg' },
      ].filter((p) => p.value);
    });
}

/**
 * Propriétés typo d'une ligne : celles du thème, PLUS celles retrouvées pour
 * les AUTRES zones. Une ligne de groupe porte la typo du surnom (face) ; le
 * texte commun du dos, rattaché après coup, était masqué par elle.
 */
function typosDeLigne(li: any): Array<Array<{ name: string; value: string }>> {
  const props: Array<{ name: string; value: string }> = Array.isArray(li?.properties) ? li.properties : [];
  const envoyees = props.filter((p) => /^_Texte[A-Z]/.test(String(p.name || '')));
  const retrouvees = proprietesRetrouvees(li?.__typoRetrouvee);
  if (!envoyees.length) return retrouvees;
  const zoneEnvoyee = String(envoyees.find((p) => p.name === '_TexteZone')?.value || 'f');
  const autres = retrouvees.filter((g) => g.find((p) => p.name === '_TexteZone')?.value !== zoneEnvoyee);
  return [envoyees, ...autres];
}

/** Attache à chaque ligne sa typo retrouvée, AVANT collapseSizeGroup (qui perd l'index). */
function avecTypoRetrouvee(o: Order, items: any[]): any[] {
  const t: any = (o as any).typoRetrouvee;
  if (!t) return items;
  /* Fichiers remplacés ou masqués après coup (`__remplace`) : appliqués ICI,
     une seule fois, pour la carte comme pour la fiche de production. */
  return items.map((li, i) =>
    t[i]
      ? {
          ...li,
          properties: Array.isArray(li?.properties) ? proprietesCorrigees(li.properties, t[i]) : li?.properties,
          __typoRetrouvee: t[i],
        }
      : li,
  );
}

function specsTypo(props: Array<{ name: string; value: string }>): string {
  const val = (nom: string) => {
    const p = props.find((x) => x.name === nom);
    return p ? String(p.value ?? '').trim() : '';
  };
  const police = val('_TexteFontFamily').split(',')[0].replace(/['"]/g, '').trim();
  if (!police && !val('_TexteFontSize')) return '';

  const graisse = parseInt(val('_TexteFontWeight'), 10);
  const deco = val('_TexteDecoration');
  const couleur = val('_TexteColor');
  const ZONES: Record<string, string> = { f: 'Face', fr: 'Poitrine droite', b: 'Dos' };

  const contenu = val('_TexteContenu');
  const bouts: Array<[string, string]> = [
    ['Texte', contenu ? `« ${contenu} »` : ''],
    ['Police', police],
    ['Taille', val('_TexteFontSize')],
    ['Gras', Number.isFinite(graisse) ? (graisse >= 600 ? 'oui' : 'non') : ''],
    ['Italique', val('_TexteFontStyle') ? (val('_TexteFontStyle') === 'italic' ? 'oui' : 'non') : ''],
    ['Souligné', deco ? (deco.includes('underline') ? 'oui' : 'non') : ''],
    ['Emplacement', ZONES[val('_TexteZone')] || val('_TexteZone')],
    ['Courbé', val('_TexteCurved') === 'true' ? 'oui' : ''],
  ];

  const pastilles = bouts
    .filter(([, v]) => v)
    .map(([k, v]) => `<span class="spec"><b>${esc(k)}</b> ${esc(v)}</span>`);
  if (couleur) {
    /* La valeur vient du panier : seule une vraie couleur entre dans `style`,
       jamais une déclaration CSS arbitraire (« red;background:url(…) »). */
    const sure = couleurSure(couleur);
    const point = sure ? `<span class="typo-dot" style="background:${esc(couleur)}"></span> ` : '';
    pastilles.push(`<span class="spec"><b>Couleur texte</b> ${point}${esc(couleur)}</span>`);
  }
  /* Typo reconstituée depuis le SVG (ancienne commande) : l'atelier doit
     savoir que le gras et l'italique n'ont pas pu être retrouvés. */
  if (val('_TexteSource') === 'svg') {
    pastilles.push(
      `<span class="spec" title="Commande antérieure à l'enregistrement de la typo : texte, police, taille et couleur relus dans le fichier de découpe."><b>Origine</b> retrouvé depuis le SVG — gras/italique inconnus</span>`,
    );
  }
  return `<div class="specs">${pastilles.join('')}</div>`;
}

/**
 * Lignes d'un produit du CONFIGURATEUR arrivées sans AUCUNE propriété : achetées
 * depuis la page produit, hors configurateur (ex. #21695). Le configurateur
 * pose toujours au moins « Détails », « Taille » ou « _Aperçu » — et
 * « Article » / « Manches » sur un supplément manche. Une telle ligne n'a donc
 * aucun design à produire : il faut contacter le client.
 *
 * Commandes manuelles et devis payés exclus : ils suivent leur propre chemin.
 */
export function lignesSansDesign(o: { shopifyOrderId?: string | null; quoteId?: string | null; lineItems?: unknown }): any[] {
  if (o.quoteId || estCommandeManuelle(String(o.shopifyOrderId || ''))) return [];
  const items: any[] = Array.isArray(o.lineItems) ? o.lineItems : [];
  return items.filter((li) => {
    const duConfigurateur =
      (li?.productId != null && CONFIGURATOR_PRODUCT_IDS.includes(String(li.productId))) ||
      CONFIGURATOR_PRODUCT_TITLES.includes(String(li?.title || ''));
    const props = Array.isArray(li?.properties) ? li.properties : [];
    return duConfigurateur && props.length === 0 && !(li?.__typoRetrouvee && Object.keys(li.__typoRetrouvee).length);
  });
}

function bandeauSansDesign(o: Order): string {
  const lignes = lignesSansDesign(o);
  if (!lignes.length) return '';
  return `<div class="spec" style="display:block;margin:6px 0 12px;padding:10px 12px;border-radius:8px;background:#fdecee;color:var(--danger);border:1px solid var(--danger)">
    ⚠ <b>Commande passée hors configurateur</b> : aucun design transmis pour ${lignes.length > 1 ? lignes.length + ' articles' : 'cet article'}
    (${esc(lignes.map((l) => l.title).join(', '))}). Contacter le client pour obtenir son design.
  </div>`;
}

/**
 * Liste d'achat « À commander » d'une commande textile : une ligne par
 * produit × couleur, les quantités par taille, et les manches à personnaliser.
 * `fiche` : variante de la fiche de production imprimée.
 */
function blocACommander(a: AnalysePieces, fiche = false): string {
  if (!a.nbPieces) return '';
  const r = aCommander(a.pieces);
  const cls = fiche ? 'ps-grid' : 'acmd';
  const cellule = (n: number | undefined) =>
    n ? `<td class="num">${n}</td>` : `<td class="num ${fiche ? 'zero' : 'vide'}">—</td>`;
  const corps = r.lignes
    .map(
      (l) => `<tr><th>${esc(l.produit)} · ${esc(l.couleur)}</th>${r.tailles.map((t) => cellule(l.parTaille[t])).join('')}<td class="num tot">${l.total}</td><td class="num">${l.manches || '—'}</td></tr>`,
    )
    .join('');
  const totTailles = r.tailles
    .map((t) => `<td class="num">${r.lignes.reduce((s, l) => s + (l.parTaille[t] || 0), 0) || '—'}</td>`)
    .join('');
  const table = `<table class="${cls}">
      <thead><tr><th>Produit · couleur</th>${r.tailles.map((t) => `<th class="num">${esc(t)}</th>`).join('')}<th class="num">Total</th><th class="num">Manches</th></tr></thead>
      <tbody>${corps}</tbody>
      <tfoot><tr><th>Total</th>${totTailles}<td class="num">${r.total}</td><td class="num">${r.manches || '—'}</td></tr></tfoot>
    </table>`;
  const note = a.nbAutres
    ? `+ ${a.nbAutres} autre${a.nbAutres > 1 ? 's' : ''} article${a.nbAutres > 1 ? 's' : ''} (patchs, coins…) : voir la liste ci-dessous.`
    : '';
  if (fiche) {
    return `<div class="ps-block"><div class="ps-lbl">À commander — ${r.total} pièce${r.total > 1 ? 's' : ''}${r.manches ? `, ${r.manches} manche${r.manches > 1 ? 's' : ''} à personnaliser` : ''}</div>${table}${note ? `<p class="ps-muted" style="margin-top:6px">${note}</p>` : ''}</div>`;
  }
  return `<div class="section-lbl lbl">À commander — ${r.total} pièce${r.total > 1 ? 's' : ''}${r.manches ? `, ${r.manches} manche${r.manches > 1 ? 's' : ''} à personnaliser` : ''}</div>
    <div class="acmd-wrap">${table}</div>${note ? `<p class="acmd-note">${note}</p>` : ''}`;
}

/**
 * VUE COMPACTE d'une grande commande textile (même esprit que la vue des
 * commandes de groupe) : le design commun une seule fois, puis une ligne par
 * pièce avec son visuel propre et sa planche ; le détail complet est replié.
 * Les autres articles (patchs, manches non rattachées…) restent affichés.
 */
function vueCompactePieces(items: any[], a: AnalysePieces): string {
  const { communs, propres } = designCommunPieces(a.pieces);
  const nums = numerosPieces(a);
  const vignette = (f: { nom: string; url: string }, cls = '') =>
    `<img class="${cls} js-zoom" src="${esc(f.url)}" data-zoom="${esc(f.url)}" alt="${esc(f.nom)}" title="${esc(f.nom)}">`;
  const lienSvg = (f: { nom: string; url: string }) =>
    `<a class="dl" href="${esc(f.url)}" target="_blank" rel="noopener">↓ ${esc(f.nom)}</a>`;

  const communImgs = communs.filter((f) => isImg(f.url));
  const communSvgs = communs.filter((f) => !isImg(f.url) && isUrl(f.url));
  const blocCommun = communs.length
    ? `<div class="section-lbl lbl">Design commun à toutes les pièces</div>
       <div class="pc-commun">${communImgs
         .map((f) => `<figure class="asset">${vignette(f, 'thumb')}<figcaption>${esc(f.nom)}</figcaption></figure>`)
         .join('')}</div>
       ${communSvgs.length ? `<div class="pc-svgs">${communSvgs.map(lienSvg).join('')}</div>` : ''}`
    : '';

  const lignes = a.pieces
    .map((p) => {
      const siens = propres.get(p.index) || [];
      const imgs = siens.filter((f) => isImg(f.url));
      const svgs = siens.filter((f) => !isImg(f.url) && isUrl(f.url));
      const planche = plancheDe(p.li);
      return `<tr>
        <td class="num mono">${esc((nums.get(p.index) || '').replace(/^Pièces? /, '').replace(/\/\d+$/, ''))}</td>
        <td><b>${esc(p.produit)}</b> · ${esc(p.couleur)}</td>
        <td class="num"><b>${esc(p.taille)}</b></td>
        <td class="num mono">${p.qty}</td>
        <td>${p.manches ? `<span class="pc-manche">${esc(texteManches(p))}</span>` : '<span class="empty">—</span>'}</td>
        <td><div class="pc-vis">${imgs.map((f) => vignette(f)).join('') || '<span class="empty">—</span>'}</div>${
          svgs.length ? `<div class="pc-svgs">${svgs.map(lienSvg).join('')}</div>` : ''
        }</td>
        <td>${planche ? vignette({ nom: 'Planche', url: planche }, 'pc-planche') : '<span class="empty">—</span>'}</td>
      </tr>`;
    })
    .join('');

  const pieceDe = new Set(a.pieces.map((p) => p.index));
  const autres = items
    .map((li, i) => (pieceDe.has(i) || a.manchesRattachees.has(i) ? '' : itemRow(li)))
    .join('');

  return `${blocCommun}
    <div class="section-lbl lbl">Pièces — une ligne par vêtement</div>
    <div class="acmd-wrap"><table class="pc-table">
      <thead><tr><th class="num">N°</th><th>Vêtement</th><th class="num">Taille</th><th class="num">Qté</th><th>Manche</th><th>Visuel propre</th><th>Planche</th></tr></thead>
      <tbody>${lignes}</tbody>
    </table></div>
    ${autres ? `<div class="section-lbl lbl">Autres articles</div>${autres}` : ''}
    <details class="grp-detail"><summary>Voir le détail pièce par pièce (${a.pieces.length})</summary>${lignesAvecPieces(
      items.filter((_li, i) => pieceDe.has(i) || a.manchesRattachees.has(i)),
      (li, piece) => itemRow(li, piece),
    )}</details>`;
}

/** Lignes d'une commande : manches rattachées masquées, pièces numérotées. */
function lignesAvecPieces(items: any[], rendu: (li: any, piece?: { num?: string; manches?: string; titre?: string }, i?: number) => string): string {
  const a = analyserPieces(items);
  if (!a.nbPieces) return items.map((li, i) => rendu(li, undefined, i)).join('');
  const nums = numerosPieces(a);
  const parIndex = new Map(a.pieces.map((p) => [p.index, p]));
  return items
    .map((li, i) => {
      if (a.manchesRattachees.has(i)) return '';
      const p = parIndex.get(i);
      return rendu(li, p ? { num: nums.get(i), manches: texteManches(p), titre: titrePiece(p) } : undefined, i);
    })
    .join('');
}

function itemRow(li: any, piece?: { num?: string; manches?: string; titre?: string }): string {
  const props: Array<{ name: string; value: string }> = Array.isArray(li.properties) ? li.properties : [];
  /* + fichiers rattachés après coup (scripts/retrouver-logos-commande). */
  const imgs = props
    .filter((p) => isImg(p.value))
    .concat(assetsRattaches(li.__typoRetrouvee).map((a) => ({ name: `_${a.label} (retrouvé)`, value: a.url })))
    .concat(
      pngRegeneresSansOrigine(li.__typoRetrouvee, props.map((p) => p.name)).map((t) => ({ name: `_${t.libelle}`, value: t.url })),
    );
  const links = props.filter((p) => !isImg(p.value) && isUrl(p.value));
  /* Les `_Texte*` sont regroupés par specsTypo — même test que la fiche. */
  const estTypo = (p: { name: string }) => /^_Texte[A-Z]/.test(String(p.name || ''));
  /* « Logo … (manquant) » masqué une fois le fichier rattaché après coup. */
  const rattaches = assetsRattaches(li.__typoRetrouvee).map((r) => r.label);
  const texts = props.filter(
    (p) =>
      !isUrl(p.value) && !estTypo(p) && !rattaches.includes(logoManquant(p.name) ?? '') &&
      // Repère technique du brouillon d'une commande manuelle : pas une spec.
      !RE_PROPRIETE_COMMANDE_MANUELLE.test(String(p.name || '')),
  );
  /* Visuel de texte REDESSINÉ dans la bonne police (scripts/corriger-texte-
     commande) : il remplace l'original, sorti en police par défaut. */
  const thumbs = imgs.length
    ? `<div class="thumbs">${imgs
        .map((p) => {
          const src = pngRegenere(li.__typoRetrouvee, p.name) || p.value;
          const titre = src !== p.value ? `${p.name} — redessiné dans la bonne police` : p.name;
          return `<img class="thumb js-zoom" src="${esc(src)}" title="${esc(titre)}" data-zoom="${esc(src)}" alt="${esc(p.name)}">`;
        })
        .join('')}</div>`
    : `<div class="no-thumb">Sans aperçu</div>`;
  /* La planche d'aperçu est une image figée : elle garde l'ancienne police. */
  const avertPlanche = aDesTextesRegeneres(li.__typoRetrouvee)
    ? `<div class="spec" style="color:var(--danger)">⚠ Aperçu : police du texte incorrecte sur la planche — se fier au visuel et au SVG du texte.</div>`
    : '';
  const specs =
    (texts.length
      ? `<div class="specs">${texts.map((p) => `<span class="spec"><b>${esc(p.name)}</b> ${esc(p.value)}</span>`).join('')}</div>`
      : '') + typosDeLigne(li).map(specsTypo).join('');
  /* « Voir le SVG » : le fichier de découpe, affiché en <img> — un SVG n'y
     exécute aucun script — et seulement AU CLIC, jamais à l'ouverture de la
     page (d'où son exclusion d'isImg). Hôtes d'images autorisés seulement. */
  const dls = links
    .map((p) => {
      /* SVG corrompu (NaN, avant septembre 2026) remplacé par sa version
         régénérée : l'atelier ne doit plus pouvoir télécharger l'original. */
      const regenere = svgRegenere(li.__typoRetrouvee, p.name);
      const url = regenere || p.value;
      const nom = p.name.replace(/^_/, '') + (regenere ? ' — régénéré, gras/italique inconnus' : '');
      const lien = `<a class="dl" href="${esc(url)}" target="_blank" rel="noopener">↓ ${esc(nom)}</a>`;
      const svg = isSvgUrl(url)
        ? `<a class="dl js-zoom" href="${esc(url)}" data-zoom="${esc(url)}" onclick="return false">👁 Voir le SVG</a>`
        : '';
      return lien + svg;
    })
    .concat(
      /* SVG régénéré sans propriété « (SVG) » d'origine : ajouté ici. */
      svgRegeneresSansOrigine(li.__typoRetrouvee, props.map((p) => p.name)).map(
        (r) =>
          `<a class="dl" href="${esc(r.url)}" target="_blank" rel="noopener">↓ ${esc(r.libelle)} — régénéré</a>` +
          `<a class="dl js-zoom" href="${esc(r.url)}" data-zoom="${esc(r.url)}" onclick="return false">👁 Voir le SVG</a>`,
      ),
    )
    .join('');
  return `<div class="item">
    ${thumbs}
    <div class="item-body">
      ${piece?.num ? `<div class="piece-num">${esc(piece.num)}</div>` : ''}
      <div class="title">${piece?.titre ? esc(piece.titre) : `${esc(li.title)}${li.variantTitle ? ` · ${esc(li.variantTitle)}` : ''}`} <span class="qty mono">× ${esc(li.quantity)}</span>${piece?.manches ? `<span class="badge-manche">${esc(piece.manches)}</span>` : ''}</div>
      ${avertPlanche}
      ${specs}
      ${dls ? `<div>${dls}</div>` : ''}
    </div>
  </div>`;
}

function clientBlock(o: Order): string {
  const info: any = o.customerInfo || {};
  const s = info.shipping || info.billing || {};
  const addrParts = [s.address1, s.address2, [s.zip, s.city].filter(Boolean).join(' '), s.province, s.country].filter(Boolean);
  const addr = addrParts.map(esc).join(', ');
  const name = o.customerName || s.name || '';
  const email = o.customerEmail || info.email || '';
  const phone = o.customerPhone || info.phone || s.phone || '';
  const kv = (k: string, v: string) => `<div class="kv"><span class="k">${k}</span>${v || '<span class="empty">—</span>'}</div>`;
  const hasAny = name || email || phone || addr;
  if (!hasAny) {
    return `<div class="section-lbl lbl">Client & livraison</div>
      <div class="client"><div class="kv" style="grid-column:1/-1"><span class="empty">Coordonnées non communiquées pour cette commande.</span></div></div>`;
  }
  return `<div class="section-lbl lbl">Client & livraison</div>
    <div class="client">
      ${kv('Nom', esc(name))}
      ${kv('Email', email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : '')}
      ${kv('Téléphone', phone ? `<a href="tel:${esc(phone)}">${esc(phone)}</a>` : '')}
      ${s.company ? kv('Société', esc(s.company)) : ''}
      ${addr ? `<div class="kv" style="grid-column:1/-1"><span class="k">Adresse de livraison</span>${addr}</div>` : ''}
      ${info.note ? `<div class="kv" style="grid-column:1/-1"><span class="k">Note du client</span>${esc(info.note)}</div>` : ''}
      ${kv('Photos réseaux sociaux', esc(textePhotos(info.photos)))}
    </div>`;
}

/** Autorisation de publier les photos de la commande, en clair. */
function textePhotos(v: unknown): string {
  if (v === 'oui') return 'Oui, autorisé';
  if (v === 'non') return 'Non, refusé';
  return 'Non renseigné';
}

/** Pastille d'en-tête de carte ; rien sans réponse (anciennes commandes). */
function pastillePhotos(o: Order): string {
  const v = ((o.customerInfo || {}) as any).photos;
  if (v === 'oui') return '<span class="badge-photos is-ok" title="Le client autorise la publication des photos de sa commande">📷 Photos : OK</span>';
  if (v === 'non') return '<span class="badge-photos" title="Le client refuse la publication des photos de sa commande">📷 Pas de photos</span>';
  return '';
}

/* Icônes des cartes de statistiques (contour, hérite de la couleur). */
const svg = (d: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
     stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

/* Ces icônes sont lues à 20 px. Une machine à coudre détaillée y devient une
   tache : chaque tracé ci-dessous reste lisible à cette taille. */

/** À fabriquer : le vêtement de l'atelier, celui de la marque. */
const ICO_MAKE = svg(
  '<path d="M9 3 4 5.5 5.5 10 7 9.5V21h10V9.5L18.5 10 20 5.5 15 3"/><path d="M9 3a3 3 0 0 0 6 0"/>',
);
/** Commandes reçues : carton d'expédition. */
const ICO_BOX = svg(
  '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
);
/** Chiffre d'affaires : courbe ascendante — la progression, pas l'unité,
    déjà portée par le « € » du chiffre lui-même. */
const ICO_EURO = svg(
  '<path d="M3 17l5.5-5.5 3.5 3.5L21 6"/><path d="M15 6h6v6"/>',
);
/** Devis à traiter : document chiffré. L'enveloppe d'avant disait « e-mail ». */
const ICO_QUOTE = svg(
  '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
);

/** Carte du bandeau de statistiques : valeur, libellé et icône. */
function statCard(
  value: string | number,
  caption: string,
  icon: string,
  cls = '',
  titre = '',
): string {
  /* Le libellé passe AVANT le chiffre : on lit d'abord ce qu'on mesure, puis
     la valeur. L'ordre visuel est rétabli en CSS (flex-direction:column-reverse),
     pour que l'ordre du DOM — celui qu'entend un lecteur d'écran — reste juste. */

  /* `titre` porte la valeur exacte quand l'affichage est abrégé : le montant
     complet reste accessible au survol, sans élargir la carte. */
  const infobulle = titre ? ` title="${esc(titre)}"` : '';
  return `<div class="stat ${cls}">
    <div class="stat-body">
      <div class="cap">${caption}</div>
      <div class="num mono"${infobulle}>${value}</div>
    </div>
    <div class="stat-ico" aria-hidden="true">${icon}</div>
  </div>`;
}

/** Étapes du suivi de production (interne à l'atelier). */
const PROD_STEPS: Array<{ key: string; label: string; cls: string }> = [
  { key: 'to_produce', label: 'À produire',    cls: 'todo' },
  { key: 'producing',  label: 'En production', cls: 'doing' },
  { key: 'ready',      label: 'Prête',         cls: 'ready' },
  { key: 'shipped',    label: 'Expédiée',      cls: 'done' },
];

function prodPill(status: string): string {
  const st = PROD_STEPS.find((s) => s.key === status) || PROD_STEPS[0];
  return `<span class="pill prod ${st.cls}">${st.label}</span>`;
}

/* Bloc « liste des personnes » sur une carte COMMANDE.
   Une commande de groupe naît d'un devis : la liste (tailles, couleurs, noms
   floqués) vit dans quoteData.group, pas dans la commande Shopify. Sans ce
   rappel, l'atelier devrait rouvrir le devis d'origine pour produire.
   Rendu identique à la carte devis — mêmes helpers, pas de duplication. */
/** Lit une propriété de line item par nom (insensible à la casse). */
function propVal(li: any, name: string): string {
  const props: Array<{ name: string; value: string }> = Array.isArray(li?.properties) ? li.properties : [];
  const p = props.find((x) => String(x.name).toLowerCase() === name.toLowerCase());
  return p ? String(p.value) : '';
}

/**
 * Reconstruit les lignes d'une commande de groupe à partir des line items.
 * Les groupes passent désormais par le PANIER (plus par un devis) : chaque
 * ligne porte les propriétés Personne / Liste / Ligne posées au checkout.
 * On détecte un groupe dès qu'au moins un item porte la propriété « Liste ».
 */
function groupRowsFromItems(items: any[]): { rows: any[]; label: string } | null {
  const rows: any[] = [];
  let label = '';
  for (const li of items) {
    const liste = propVal(li, 'Liste');
    if (!liste) continue; // item hors groupe (ex. add-on manche)
    if (!label) label = liste;
    
    // 🆕 RECONSTRUCTION DES PROPRIÉTÉS TYPOGRAPHIQUES COMPLÈTES
    const textProperties: any = {};
    
    // Récupérer toutes les propriétés de texte personnalisé
    const textProps = [
      'TexteFontFamily', 'TexteFontSize', 'TexteFontWeight', 'TexteFontStyle',
      'TexteColor', 'TexteDecoration', 'TexteAlign', 'TexteLineHeight',
      'TexteLetterSpacing', 'TexteTransform', 'TexteLeft', 'TexteTop',
      'TexteWidth', 'TexteHeight', 'TexteMaxWidth', 'TexteDataW',
      'TexteDataWantedSize', 'TexteDataMaxFit', 'TexteZone', 'TexteCurved'
    ];
    
    let hasTextProps = false;
    textProps.forEach(prop => {
      const value = propVal(li, '_' + prop); // Propriétés préfixées par "_"
      if (value) {
        hasTextProps = true;
        /* Convertir les noms de propriétés en camelCase.

           L'ordre comptait : `charAt(0).toLowerCase()` consommait déjà le T,
           si bien que `.replace('Texte','')` ne trouvait plus rien dans
           « exteFontFamily ». Les 20 clés sortaient en « texteFontFamily », et
           le test sur `.curved` juste en dessous ne se déclenchait jamais.
           On retire donc le préfixe AVANT de passer en minuscule. */
        const sansPrefixe = prop.replace(/^Texte/, '');
        const key = sansPrefixe.charAt(0).toLowerCase() + sansPrefixe.slice(1);
        textProperties[key] = value;
      }
    });
    
    // Convertir 'curved' en booléen
    if (textProperties.curved) {
      textProperties.curved = textProperties.curved === 'true';
    }

    rows.push({
      name: propVal(li, 'Personne') || '—',
      size: propVal(li, 'Taille'),
      // Détails = « Couleur : X » côté panier ; on isole le nom lisible.
      color: (propVal(li, 'Détails') || '').replace(/^\s*couleur\s*:\s*/i, ''),
      flock: propVal(li, 'Personne'), // nom floqué = identifiant de la ligne
      // 🆕 PROPRIÉTÉS TYPOGRAPHIQUES COMPLÈTES
      textProperties: hasTextProps ? textProperties : null,
      qty: Number(li.quantity) || 1,
    });
  }
  return rows.length ? { rows, label } : null;
}

/**
 * Bloc COMPACT d'une commande de groupe : récapitulatif tailles × couleurs,
 * design commun affiché une seule fois, planche consultable pour n'importe
 * quel nom, et tableau des personnes avec contrôles automatiques.
 *
 * Remplace la répétition, personne par personne, de toutes les vignettes :
 * 30 blocs identiques à faire défiler, où une erreur (#21189, « MOMO » sur la
 * ligne d'AITO) passait inaperçue. Logique dans groupe-commande.ts.
 *
 * @param lignes   sortie de `lignesDuGroupe` (items corrigés)
 * @param alertes  sortie de `anomaliesGroupe`
 * @param typos    `groupRowsFromItems(...).rows`, même ordre que `lignes`
 */
function blocGroupeCompact(
  lignes: LigneGroupe[],
  alertes: Map<number, string[]>,
  typos: any[],
  libelle: string,
): string {
  const total = lignes.reduce((s, l) => s + (l.qty || 0), 0);
  const nbAlertes = alertes.size;

  // 1) Récapitulatif tailles × couleurs (même tableau croisé que la fiche).
  const agg = groupAggregate(lignes.map((l) => ({ size: l.taille, color: l.couleur, qty: l.qty })));
  const recap = agg.matrix.length
    ? `<div class="grp-recap"><table class="grp-list grp-agg">
        <thead><tr><th>Couleur</th>${agg.sizes.map((s) => `<th class="num">${esc(s)}</th>`).join('')}<th class="num">Total</th></tr></thead>
        <tbody>${agg.matrix
          .map(
            (m) =>
              `<tr><td>${colorCell(m.color)}</td>${agg.sizes
                .map((s) => `<td class="num">${m.counts[s] || '<span class="empty">·</span>'}</td>`)
                .join('')}<td class="num"><b>${m.total}</b></td></tr>`,
          )
          .join('')}</tbody>
      </table></div>`
    : '';

  // 2) Design commun + visualiseur de planche.
  const commun = designCommun(lignes);
  const vignettes = commun.images
    .map(
      (f) => `<figure class="asset">
        <img class="thumb js-zoom" src="${esc(f.url)}" data-zoom="${esc(f.url)}" alt="${esc(f.nom)}" title="${esc(f.nom)}">
        <figcaption>${esc(f.nom)}</figcaption>
      </figure>`,
    )
    .join('');
  const svgs = commun.svgs
    .map((f) => `<a class="dl" href="${esc(f.url)}" target="_blank" rel="noopener" download>↓ ${esc(f.nom)}</a>`)
    .join('');
  const typo0 = typos.find((r) => r && r.textProperties);
  const avecPlanche = lignes.filter((l) => l.apercu);
  const premiere = avecPlanche[0];
  const viewer = premiere
    ? `<div class="grp-viewer">
        <label class="grp-viewer-bar">Voir le design avec le nom
          <select class="js-grp-select">${avecPlanche
            .map((l) => `<option value="${esc(l.apercu)}">${esc(l.nom || '—')}${l.taille ? ' · ' + esc(l.taille) : ''}</option>`)
            .join('')}</select>
        </label>
        <img class="grp-planche js-zoom" src="${esc(premiere.apercu)}" data-zoom="${esc(premiere.apercu)}" alt="Planche de ${esc(premiere.nom)}">
      </div>`
    : '';

  const designHtml = `<div class="grp-design">
      <div class="grp-design-fichiers">
        ${vignettes ? `<div class="assets">${vignettes}</div>` : '<span class="empty">Aucun fichier commun.</span>'}
        ${svgs ? `<div class="grp-svgs">${svgs}</div>` : ''}
        ${typo0 ? `<div class="grp-typo"><span class="k">Typo du nom</span> ${typoCell(typo0.textProperties)}</div>` : ''}
      </div>
      ${viewer}
    </div>`;

  // 3) Tableau des personnes.
  const avecTypo = typos.some((r) => r && r.textProperties);
  const corps = lignes
    .map((l, i) => {
      const al = alertes.get(l.index) || [];
      const recherche = [l.nom, l.taille, l.couleur].join(' ').toLowerCase();
      return `<tr data-q="${esc(recherche)}"${al.length ? ' class="grp-alerte"' : ''}>
        <td>${l.nom ? esc(l.nom) : '<span class="empty">—</span>'}</td>
        <td>${esc(l.taille || '')}</td>
        <td>${colorCell(l.couleur || '')}</td>
        ${avecTypo ? `<td>${typoCell(typos[i] && typos[i].textProperties)}</td>` : ''}
        <td class="num">${esc(l.qty)}</td>
        <td>${
          l.texte && isImg(l.texte)
            ? `<img class="grp-texte js-zoom" src="${esc(l.texte)}" data-zoom="${esc(l.texte)}" alt="Texte ${esc(l.nom)}">`
            : l.nom ? '<span class="grp-ko">manquant</span>' : '<span class="empty">—</span>'
        }</td>
        <td>${
          l.apercu
            ? `<button type="button" class="btn-mini js-grp-voir" data-apercu="${esc(l.apercu)}" data-nom="${esc(l.nom)}">Voir</button>`
            : '<span class="empty">—</span>'
        }</td>
        <td>${al.length ? al.map((a) => `<span class="grp-ko">⚠ ${esc(a)}</span>`).join(' ') : '<span class="grp-ok">✓</span>'}</td>
      </tr>`;
    })
    .join('');

  return `<div class="grp-bloc">
    <div class="section-lbl lbl">
      Commande de groupe · ${esc(libelle)}
      <span class="badge-group">Groupe</span>
      ${nbAlertes ? `<span class="badge-alerte">⚠ ${nbAlertes} à vérifier</span>` : ''}
    </div>
    ${recap}
    <div class="section-lbl lbl">Design commun</div>
    ${designHtml}
    <div class="section-lbl lbl">Personnes (${lignes.length} lignes · ${total} pièces)</div>
    <input type="search" class="grp-filtre js-grp-filtre" placeholder="Rechercher un nom, une taille, une couleur…" aria-label="Filtrer la liste">
    <div class="grp-list-wrap grp-scroll">
      <table class="grp-list">
        <thead><tr><th>Nom floqué</th><th>Taille</th><th>Couleur</th>${avecTypo ? '<th>Typo</th>' : ''}<th class="num">Qté</th><th>Texte</th><th>Planche</th><th>Contrôle</th></tr></thead>
        <tbody>${corps}</tbody>
      </table>
    </div>
  </div>`;
}

function groupBlockForOrder(q?: Quote, items?: any[]): string {
  // 1) Source privilégiée : les line items de la commande (flux panier actuel).
  let rows: any[] = [];
  let productLabel = 'Textile';
  let quoteLink = '';

  const fromItems = Array.isArray(items) ? groupRowsFromItems(items) : null;
  if (fromItems) {
    rows = fromItems.rows;
    productLabel = fromItems.label || 'Groupe';
  } else if (q) {
    // 2) Repli : ancien flux devis (commandes de groupe historiques).
    const d: any = q.quoteData || {};
    const group: any = d.group || null;
    rows = group && Array.isArray(group.rows) ? group.rows : [];
    if (rows.length) {
      productLabel = group.productLabel || 'Textile';
      quoteLink = `<a class="mono" style="float:right;font-size:10px;cursor:pointer"
         onclick="gotoCard('quotes','quote-${esc(q.id)}')">Devis d'origine ›</a>`;
    }
  }
  if (!rows.length) return '';

  const total = rows.reduce((s: number, r: any) => s + (Number(r.qty) || 0), 0);

  /* La colonne typographie n'apparaît que si au moins une ligne la porte :
     une commande sans texte floqué n'a pas à traîner une colonne vide. */
  const avecTypo = rows.some((r: any) => r.textProperties);

  return `<div class="section-lbl lbl">
      Commande de groupe · ${esc(productLabel)}
      <span class="badge-group">Groupe</span>
      ${quoteLink}
    </div>
    <div class="grp-list-wrap">
      <table class="grp-list">
        <thead><tr><th>Nom floqué</th><th>Taille</th><th>Couleur</th>${
          avecTypo ? '<th>Typo</th>' : ''
        }<th class="num">Qté</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `<tr>
                <td>${r.name ? esc(r.name) : '<span class="empty">—</span>'}</td>
                <td>${esc(r.size || '')}</td>
                <td>${colorCell(r.color || '')}</td>
                ${avecTypo ? `<td>${typoCell(r.textProperties)}</td>` : ''}
                <td class="num">${esc(r.qty || 1)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
        <tfoot><tr><td colspan="${avecTypo ? 4 : 3}">Total</td><td class="num">${total}</td></tr></tfoot>
      </table>
    </div>`;
}

/**
 * Résumé typographique d'une ligne : police, corps et pastille de couleur.
 *
 * Ces données étaient collectées puis abandonnées — `textProperties` n'était lu
 * nulle part dans le rendu. L'atelier ne savait donc pas en quelle police
 * flocker, alors que l'information voyageait jusqu'ici.
 *
 * Volontairement court : le détail complet (position, dimensions) est sur la
 * fiche de production, c'est là qu'on en a besoin.
 */
/**
 * Bloc typographique de la fiche de production.
 *
 * L'atelier a la fiche sous les yeux en produisant : il lui faut la police
 * exacte, son corps, sa couleur et sa position. Ces propriétés étaient rendues
 * en vrac parmi les spécifications, avec leur nom technique brut
 * (« _TexteFontFamily ») et leur préfixe « _ ».
 *
 * @param props les propriétés `_TexteXxx` de la ligne
 */
function blocTypoFiche(props: Array<{ name: string; value: string }>): string {
  /* Nom technique -> libellé d'atelier. Les propriétés absentes de cette table
     (données de repositionnement, sans usage en production) sont écartées :
     une fiche imprimée doit tenir sur une page. */
  const LIBELLES: Record<string, string> = {
    _TexteContenu: 'Texte',
    _TexteFontFamily: 'Police',
    _TexteFontSize: 'Corps',
    _TexteFontWeight: 'Graisse',
    _TexteFontStyle: 'Style',
    _TexteColor: 'Couleur',
    _TexteDecoration: 'Décoration',
    _TexteAlign: 'Alignement',
    _TexteTransform: 'Casse',
    _TexteLetterSpacing: 'Interlettrage',
    _TexteLeft: 'Position X',
    _TexteTop: 'Position Y',
    _TexteWidth: 'Largeur',
    _TexteZone: 'Zone',
    _TexteCurved: 'Courbé',
    _TexteSource: 'Origine',
  };

  const lignes = props
    .filter((p) => LIBELLES[p.name] && String(p.value || '').trim())
    .map((p) => {
      let valeur = String(p.value).trim();

      // La police arrive en pile CSS : seule la première s'applique.
      if (p.name === '_TexteFontFamily') {
        valeur = valeur.split(',')[0].replace(/['"]/g, '').trim();
      }
      if (p.name === '_TexteCurved') {
        valeur = valeur === 'true' ? 'oui' : 'non';
      }
      if (p.name === '_TexteSource') {
        valeur = 'retrouvé depuis le SVG — gras/italique inconnus';
      }

      const pastille =
        p.name === '_TexteColor' && couleurSure(valeur)
          ? `<span class="ps-typo-dot" style="background:${esc(valeur)}"></span>`
          : '';

      return `<div><b>${esc(LIBELLES[p.name])}</b><span>${pastille}${esc(valeur)}</span></div>`;
    });

  if (!lignes.length) return '';

  return `<div class="ps-typo">
    <div class="ps-typo-lbl">Texte à flocker</div>
    <div class="ps-typo-grid">${lignes.join('')}</div>
  </div>`;
}

function typoCell(tp: any): string {
  if (!tp) return '<span class="empty">—</span>';

  /* La police arrive sous forme de pile CSS (« 'Anton', Impact, sans-serif ») :
     on ne garde que la première, la seule réellement appliquée. */
  const police = String(tp.fontFamily || '')
    .split(',')[0]
    .replace(/['"]/g, '')
    .trim();

  const corps = String(tp.fontSize || '').trim();
  const couleur = String(tp.color || '').trim();

  const bouts: string[] = [];
  if (police) bouts.push(esc(police));
  if (corps) bouts.push(esc(corps));

  const pastille = couleurSure(couleur)
    ? `<span class="typo-dot" style="background:${esc(couleur)}" title="${esc(couleur)}"></span>`
    : '';

  if (!bouts.length && !pastille) return '<span class="empty">—</span>';
  return `<span class="typo-cell">${pastille}${bouts.join(' · ')}</span>`;
}

/* @param srcQuote  Devis à l'origine de la commande, s'il y en a un
     (rapproché via Quote.paidOrderId). Sert à afficher la liste des personnes
     d'une commande de groupe : sans ce lien, l'atelier devrait retrouver le
     devis à la main pour connaître les tailles et les noms floqués. */
/**
 * Documents joints au devis d'origine (BAT, maquette…) : images en vignettes
 * cliquables, PDF et autres en liens. '' s'il n'y en a pas.
 * @param fiche  rendu de la fiche de production (classes ps-*, sans zoom).
 */
function blocDocumentsDevis(srcQuote: Quote | null | undefined, fiche = false): string {
  const docs = documentsDuDevis(srcQuote);
  if (!docs.length) return '';
  const images = docs.filter((d) => d.estImage);
  if (fiche) {
    const autres = docs.filter((d) => !d.estImage);
    return `<div class="ps-block"><div class="ps-lbl">Documents du devis (BAT…)</div>
      ${images.length ? `<div class="ps-visuals">${images.map((d) => `<figure><img src="${esc(d.url)}" alt="${esc(d.name)}"><figcaption>${esc(d.name)}</figcaption></figure>`).join('')}</div>` : ''}
      ${autres.map((d) => `<div>📄 <a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.name)}</a></div>`).join('')}
    </div>`;
  }
  return `<div class="section-lbl lbl">Documents du devis (BAT…)</div>
    <div class="item">
      ${images.length ? `<div class="thumbs">${images.map((d) => `<img class="thumb js-zoom" src="${esc(d.url)}" title="${esc(d.name)}" data-zoom="${esc(d.url)}" alt="${esc(d.name)}">`).join('')}</div>` : ''}
      <div class="item-body">${docs
        .map((d) => `<a class="dl" href="${esc(d.url)}" target="_blank" rel="noopener">${d.estImage ? '🖼' : '📄'} ${esc(d.name)}</a>`)
        .join('')}</div>
    </div>`;
}

/** Lien d'ouverture : passe par le backend (API signée de Cloudinary), qui
 *  sert les PDF même si leur livraison publique est bloquée (401). */
function lienFichierJoint(orderId: string, f: FichierJoint): string {
  return `/api/admin/orders/${encodeURIComponent(orderId)}/fichiers/${encodeURIComponent(f.id)}`;
}

/** « ajouté par x le 15/10/2026 à 14:02 ». */
function mentionAjout(f: FichierJoint): string {
  const d = new Date(f.ajouteLe);
  const quand = isNaN(d.getTime())
    ? ''
    : ` le ${d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })} à ${d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })}`;
  return `ajouté par ${esc(f.ajoutePar)}${quand}`;
}

/**
 * Liste des fichiers joints par l'admin, pour la CARTE (vignette ou 📄, lien,
 * auteur, 🗑). Exportée : les routes d'ajout et de retrait la renvoient, la page
 * remplace la liste sans se recharger.
 */
export function listeFichiersJoints(brut: unknown, orderId: string): string {
  const fichiers = fichiersJointsValides(brut);
  if (!fichiers.length) return '<span class="hint">Aucun fichier joint.</span>';
  return fichiers
    .map(
      (f) => `<div class="fj-ligne">
        ${estImageJointe(f) ? `<img class="fj-vignette js-zoom" src="${esc(f.url)}" data-zoom="${esc(f.url)}" alt="${esc(f.libelle)}">` : '<span class="fj-ico">📄</span>'}
        <div class="fj-infos">
          <a class="fj-lien" href="${esc(lienFichierJoint(orderId, f))}" target="_blank" rel="noopener">${esc(f.libelle)}</a>
          <span class="fj-meta">${f.libelle !== f.nom ? esc(f.nom) + ' · ' : ''}${mentionAjout(f)}</span>
        </div>
        <button type="button" class="fj-suppr" title="Retirer ce fichier" data-order="${esc(orderId)}" data-fichier="${esc(f.id)}" data-libelle="${esc(f.libelle)}">🗑</button>
      </div>`,
    )
    .join('');
}

/** Bloc « Fichiers joints » de la carte : liste + ajout. */
function blocFichiersJointsCarte(o: Order): string {
  const id = esc(o.shopifyOrderId);
  return `<div class="section-lbl lbl">Fichiers joints (BAT signé, maquette…)</div>
    <div class="fj" data-order="${id}">
      <div class="fj-liste" id="fj-liste-${id}">${listeFichiersJoints(o.fichiersJoints, o.shopifyOrderId)}</div>
      <div class="fj-ajout">
        <input type="text" class="fj-libelle" id="fj-libelle-${id}" maxlength="80" placeholder="Libellé (facultatif) : BAT signé, consignes…">
        <label class="btn fj-btn">+ Joindre un fichier<input type="file" class="fj-file" data-order="${id}" hidden
          accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.txt"></label>
      </div>
      <div class="fj-barre" id="fj-barre-${id}" hidden><span></span></div>
      <span class="hint" id="fj-statut-${id}"></span>
    </div>`;
}

/** Bloc « Fichiers joints » de la fiche de production (lecture seule, en grand). */
function blocFichiersJointsFiche(o: Order): string {
  const fichiers = fichiersJointsValides(o.fichiersJoints);
  if (!fichiers.length) return '';
  const images = fichiers.filter(estImageJointe);
  const autres = fichiers.filter((f) => !estImageJointe(f));
  return `<div class="ps-block"><div class="ps-lbl">Fichiers joints</div>
      ${images.length ? `<div class="ps-visuals">${images.map((f) => `<figure><img src="${esc(f.url)}" alt="${esc(f.libelle)}"><figcaption>${esc(f.libelle)}</figcaption></figure>`).join('')}</div>` : ''}
      ${autres.map((f) => `<div>📄 <a href="${esc(lienFichierJoint(o.shopifyOrderId, f))}" target="_blank" rel="noopener">${esc(f.libelle)}</a>${f.libelle !== f.nom ? ` <span class="ps-muted">(${esc(f.nom)})</span>` : ''}</div>`).join('')}
    </div>`;
}

function orderCard(o: Order, srcQuote?: Quote): string {
  const items = Array.isArray(o.lineItems) ? o.lineItems : [];
  const nbItems = items.reduce((s: number, li: any) => s + (li.quantity || 0), 0);
  /* Pièces textiles, manches rattachées (pieces-commande.ts) : « 39 pièces
     (dont 24 avec manche) » et non « 78 art. ». */
  const analyse = analyserPieces(items);
  /* Résumé : les vêtements (« T-shirt coton, Sweatshirt »), sans les lignes
     de supplément manche ni la variante de palier. */
  const productNames = analyse.nbPieces
    ? [...new Set(analyse.pieces.map((p) => p.produit))]
    : items.map((li: any) => li.title).filter(Boolean);
  const summary = productNames.length
    ? productNames.slice(0, 2).join(', ') + (productNames.length > 2 ? `…` : '')
    : `${nbItems} article(s)`;
  const search = esc([o.orderNumber, o.customerName, o.customerEmail, ...productNames].join(' ').toLowerCase());
  const prod = o.productionStatus || 'to_produce';
  const id = esc(o.shopifyOrderId);

  // Un groupe est détecté si une ligne porte la propriété « Liste » (flux
  // panier), ou via l'ancien devis source. Sert au filtre + badge.
  /* Lignes CORRIGÉES (fichiers remplacés, textes redessinés) : le bloc de
     groupe et ses contrôles reflètent les réparations faites depuis le VPS. */
  const itemsCorr = avecTypoRetrouvee(o, items);
  const lignesGrp = lignesDuGroupe(itemsCorr);
  const alertesGrp = anomaliesGroupe(lignesGrp);
  const groupBlock = lignesGrp.length
    ? blocGroupeCompact(
        lignesGrp,
        alertesGrp,
        (groupRowsFromItems(itemsCorr) || { rows: [] }).rows,
        (groupRowsFromItems(itemsCorr) || { label: '' }).label || 'Groupe',
      )
    : groupBlockForOrder(srcQuote, items);
  const isGroup = !!groupBlock;

  // Familles d'articles (patchs, textiles…) : filtre « par article ».
  const familles = famillesDeCommande(items).join(' ');

  // Commande saisie à la main (reçue par e-mail) : distinguée visuellement,
  // modifiable et supprimable — voir commandes-manuelles.ts.
  const manuelle = estCommandeManuelle(o.shopifyOrderId);

  return `<div class="card${manuelle ? ' card-manuelle' : ''}" data-search="${search}${manuelle ? ' saisie manuelle' : ''}" data-prod="${esc(prod)}" data-group="${isGroup}" data-manuelle="${manuelle}" data-articles="${esc(familles)}" id="card-${id}">
    <div class="head" onclick="toggleCard(this)">
      <div class="avatar">${esc(initials(o.customerName))}</div>
      <div>
        <div class="id mono">${esc(o.orderNumber || '#' + o.shopifyOrderId)}
          ${o.seen ? '' : '<span class="badge-new">nouveau</span>'}
          ${manuelle ? '<span class="badge-manuelle" title="Commande saisie à la main dans le dashboard, absente de Shopify">Saisie manuelle</span>' : ''}
          ${isGroup ? '<span class="badge-group">Groupe</span>' : ''}
          ${pastillePhotos(o)}
          ${alertesGrp.size ? `<span class="badge-alerte" title="Contrôles automatiques de la commande de groupe">⚠ ${alertesGrp.size} à vérifier</span>` : ''}
          <svg class="caret" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 6l6 6-6 6"/></svg></div>
        <div class="sub">${esc(o.customerName || 'Client')} · ${esc(summary)} · ${esc(resumePieces(analyse, Number(nbItems) || 0))}</div>
      </div>
      <div class="right">
        <!-- Montant en tête : c'est l'information qu'on scanne en premier
             dans une liste de commandes. Les statuts viennent ensuite, la
             date en dernier. -->
        <div class="amount mono">${money(o.totalPrice)}</div>
        <div class="pills">${prodPill(prod)}${shipPill(o)}${statusPill(o.financialStatus)}</div>
        <div class="when mono">${fdate(o.shopifyCreatedAt)} · ${ftime(o.shopifyCreatedAt)}</div>
      </div>
    </div>

    <div class="body">
      ${groupBlock}
      <!-- Suivi de production -->
      <div class="section-lbl lbl">Suivi de production</div>
      <div class="steps" id="steps-${id}">
        ${PROD_STEPS.map(
          (s) => `<button class="step ${s.cls}${s.key === prod ? ' active' : ''}"
                    data-step="${s.key}"
                    onclick="setProdStatus('${id}','${s.key}',this)">${s.label}</button>`,
        ).join('')}
      </div>

      ${clientBlock(o)}

      ${(() => {
        const sizeGroupSummary = getSizeGroupSummary(items);
        return sizeGroupSummary ? renderSizeGroupTable(items, sizeGroupSummary) : '';
      })()}

      ${
        /* Liste d'achat : hors commande groupée par tailles et commande de
           groupe, qui ont déjà leur tableau taille × couleur. */
        !getSizeGroupSummary(items) && !lignesGrp.length ? blocACommander(analyse) : ''
      }

      <div class="section-lbl lbl">Articles à produire</div>
      ${bandeauSansDesign(o)}
      ${(() => {
        /* Commande groupée par tailles : Shopify crée une ligne par taille,
           toutes portant le MÊME design. Les afficher toutes répétait quatre
           fois le même article — le détail des tailles est déjà donné par le
           tableau récapitulatif juste au-dessus. On n'en montre donc qu'une,
           avec la quantité totale. */
        /* Commande de groupe : le design commun et le tableau des personnes
           sont déjà en tête. Le détail ligne par ligne est replié ; seuls les
           articles hors groupe (supplément manche…) restent dépliés. */
        if (lignesGrp.length) {
          const duGroupe = new Set(lignesGrp.map((l) => l.index));
          const hors = itemsCorr.filter((_li: any, i: number) => !duGroupe.has(i));
          const dedans = itemsCorr.filter((_li: any, i: number) => duGroupe.has(i));
          return (
            collapseSizeGroup(hors).map((li: any) => itemRow(li)).join('') +
            `<details class="grp-detail"><summary>Voir le détail ligne par ligne (${dedans.length})</summary>${collapseSizeGroup(dedans)
              .map((li: any) => itemRow(li))
              .join('')}</details>`
          );
        }
        /* Commande groupée par tailles : lignes regroupées par design. Sinon,
           chaque vêtement porte son numéro de pièce et ses manches. */
        /* Grande commande textile (≥ SEUIL_VUE_COMPACTE pièces) : vue compacte,
           comme les commandes de groupe. */
        if (!getSizeGroupSummary(itemsCorr)) {
          const aCorr = analyserPieces(itemsCorr);
          if (aCorr.nbPieces >= SEUIL_VUE_COMPACTE) return vueCompactePieces(itemsCorr, aCorr);
        }
        const rows = getSizeGroupSummary(itemsCorr)
          ? collapseSizeGroup(itemsCorr).map((li) => itemRow(li)).join('')
          : lignesAvecPieces(itemsCorr, (li, piece) => itemRow(li, piece));
        return rows || '<div class="kv"><span class="empty">Aucun article.</span></div>';
      })()}

      ${blocDocumentsDevis(srcQuote)}

      ${blocFichiersJointsCarte(o)}

      <!-- Note interne -->
      <div class="section-lbl lbl">Note interne</div>
      <textarea class="note-input" id="note-${id}" rows="2"
        placeholder="Visible uniquement par votre équipe…"
        onblur="saveNote('${id}')">${esc(o.internalNote || '')}</textarea>
      <span class="hint" id="note-status-${id}"></span>

      <!-- Actions -->
      <div class="order-actions">
        <a class="btn primary" href="/api/admin/orders/${id}/sheet" target="_blank" rel="noopener">
          🖨 Fiche de production
        </a>
        <a class="btn" href="/api/admin/orders/${id}/assets.zip">
          ↓ Tous les fichiers (ZIP)
        </a>
        ${
          manuelle
            ? `<button type="button" class="btn js-modifier-manuelle" data-order="${id}" data-numero="${esc(o.orderNumber || '')}" data-form="${esc(JSON.stringify(formulaireDepuisCommande(o)))}" data-fichiers="${esc(JSON.stringify(fichiersJointsValides(o.fichiersJoints).map((f) => ({ id: f.id, libelle: f.libelle, nom: f.nom, image: estImageJointe(f), url: estImageJointe(f) ? f.url : lienFichierJoint(o.shopifyOrderId, f) }))))}">✎ Modifier la commande</button>`
            : ''
        }
      </div>
    </div>
  </div>`;
}

/**
 * Statut lisible d'un devis + pastille.
 *
 * `failed` — la création du brouillon Shopify a échoué — tombait jusqu'ici dans
 * le cas par défaut et s'affichait « À chiffrer », strictement comme un devis
 * sain. L'équipe cliquait « Envoyer la facture » pour découvrir seulement là
 * qu'aucun brouillon n'existe, sans savoir qu'un rattrapage automatique est en
 * cours.
 */
function quoteStatus(q: Quote): { key: string; pill: string } {
  const s = q.draftStatus || 'open';
  if (s === 'completed') {
    return { key: 'paid', pill: `<span class="pill ok">Payé</span>` };
  }
  if (s === 'invoice_sent') {
    return { key: 'sent', pill: `<span class="pill warn">Facture envoyée</span>` };
  }
  if (s === 'failed') {
    return {
      key: 'failed',
      pill: `<span class="pill danger" title="La création du brouillon Shopify a échoué. Une nouvelle tentative a lieu automatiquement toutes les 10 minutes.">Brouillon en échec</span>`,
    };
  }
  return { key: 'open', pill: `<span class="pill neutral">À chiffrer</span>` };
}

/**
 * Couleurs textiles : nom affiché -> code hex, pour la pastille de couleur.
 *
 * Les lignes d'une commande de groupe ne stockent que le NOM de la couleur
 * (ex. « Noir ») : ce nom est la clé, il doit correspondre au caractère près,
 * accents compris.
 *
 * SOURCE DE VÉRITÉ : `assets/conf-palettes.js` du thème, qui porte les trois
 * palettes vêtement sous la forme { nom, hex, slug }. Les pastilles ne vivent
 * plus dans `sections/configurateur.liquid` — elles y sont injectées par
 * conf-palette-render.js, et ce fichier ne contient donc plus aucune couleur.
 *
 * Toute couleur ajoutée là-bas doit l'être ici, sinon la pastille retombe sur
 * un gris neutre : le nom reste lisible, mais l'information de teinte est
 * perdue, à l'écran comme sur la fiche de production imprimée.
 */
const COLOR_HEX: Record<string, string> = {
  Ash: '#eff1f0',
  Apricot: '#f5a623',
  Atoll: '#3bb9e0',
  Black: '#0a0a0a',
  'Bottle Green': '#143f2e',
  Brown: '#3a3130',
  Burgundy: '#3d1f35',
  Chocolate: '#4a3830',
  'Cobalt Blue': '#1e32e6',
  'Dark Grey': '#2e3944',
  'Diva Blue': '#1e6b78',
  'Fire Red': '#e01e1e',
  Gold: '#f5c518',
  'Kelly Green': '#2fa84f',
  'Millennial Lilac': '#6e7bd8',
  'Millennial Mint': '#9ee5c4',
  Natural: '#e8e2d0',
  Navy: '#1a2438',
  'Navy Blue': '#1b2a5b',
  Orange: '#f0500a',
  'Orchid Green': '#7de01e',
  'Orchid Pink': '#f5c8dc',
  'Pacific Grey': '#8a8d91',
  'Pixel Lime': '#a8e020',
  'Radiant Purple': '#3a1e9e',
  Red: '#a81e32',
  'Royal Blue': '#1e4be0',
  Sand: '#c4b49a',
  Sky: '#9ed8f0',
  'Solar Yellow': '#f5e518',
  Sorbet: '#b01e78',
  'Sport Grey': '#8a9499',
  'Stone Blue': '#3e6b85',
  'Sunset Orange': '#f5455e',
  'Swimming Pool': '#5ed0c4',
  'Urban Khaki': '#3a4130',
  'Urban Orange': '#c43418',
  'Urban Purple': '#1e1e6e',
  'Used Black': '#2e3438',
  White: '#ffffff',

  /* ── COULEURS ACTUELLES, EN FRANÇAIS ──────────────────────────────────────
     Les 40 entrées ci-dessus sont ANGLAISES et correspondent à
     `TEXTILE_HISTORIQUE` (conf-palettes.js), une palette qu'aucun produit
     vivant n'utilise plus. Les trois palettes en service — sweatshirt,
     t-shirt coton, t-shirt polyester — portent des noms FRANÇAIS, et c'est ce
     nom qui voyage dans `GroupRowDto.color`.

     Les deux vocabulaires n'avaient AUCUN nom en commun : chaque ligne de
     commande de groupe retombait donc sur le gris de repli. La colonne
     annonçait « Noir » à côté d'une pastille gris clair — y compris sur la
     fiche de production imprimée, dont le CSS force pourtant l'impression des
     aplats pour que l'atelier ne reçoive pas de pastilles blanches.

     Les anglaises sont CONSERVÉES : d'anciennes commandes peuvent encore les
     porter, et aucun nom ne se chevauche entre les deux jeux. Noter que
     `Noir` (#020204) n'est pas `Black` (#0a0a0a) — deux palettes distinctes,
     deux entrées distinctes.

     UN MÊME NOM, PARFOIS DEUX CODES. 20 noms varient légèrement d'un textile à
     l'autre (« Jaune vif » vaut #fee400 sur sweatshirt, #fce614 sur
     polyester). On retient la première palette où le nom apparaît : l'écart
     est de quelques unités, invisible sur une pastille de 13 px, et indexer
     par produit alourdirait la table comme la signature de `colorCell` sans
     bénéfice perceptible. */
  'Beige taupe': '#9a8a70',
  Blanc: '#fefefd',
  'Blanc / Transparent': '#f0ecec',
  'Blanc cassé': '#ededed',
  'Blanc rosé': '#f0e6e5',
  'Bleu ardoise': '#4d6884',
  'Bleu azur': '#50b0d9',
  'Bleu ciel': '#4987bc',
  'Bleu ciel pâle': '#c6def1',
  'Bleu cyan': '#0291c1',
  'Bleu gris': '#a0a9bd',
  'Bleu marine': '#3f516c',
  'Bleu marine foncé': '#021f44',
  'Bleu roi': '#0461ab',
  'Bleu turquoise': '#04a1d2',
  Bordeaux: '#8d1713',
  Camel: '#c09f80',
  Caramel: '#bc7a2c',
  Corail: '#fb8b89',
  'Gris anthracite': '#5e5c68',
  'Gris ardoise': '#587283',
  'Gris ardoise foncé': '#374047',
  'Gris bleuté': '#6d7880',
  'Gris clair': '#cececd',
  'Gris perle': '#b4afab',
  'Jaune citron': '#ebe567',
  'Jaune vif': '#fee400',
  'Kaki doré': '#938e50',
  'Kaki foncé': '#535f49',
  'Marron chocolat': '#683d2f',
  'Mauve foncé': '#a4767e',
  'Mauve orchidée': '#c57bb0',
  Noir: '#020204',
  Noyer: '#6c614d', // t-shirt coton, ex-« Vert olive »
  'Plomb foncé': '#464d41', // t-shirt polyester, ex-« Vert militaire »
  'Orange vif': '#f08927',
  Prune: '#875560',
  'Rose fuchsia': '#d93280',
  'Rose pâle': '#f7d7db',
  'Rose taupe': '#d9b8a7',
  'Rouge cerise': '#d3315c',
  'Rouge écarlate': '#dc0431',
  Taupe: '#b7a298',
  'Taupe rosé': '#e0cbc0',
  'Vert amande': '#d4dcc4',
  'Vert anis': '#9abf11',
  'Vert anis clair': '#c2d786',
  'Vert émeraude': '#078d19',
  'Vert kaki': '#7f8783',
  'Vert militaire': '#484e42',
  'Vert olive': '#766e4a', // anciennes commandes (t-shirt coton, avant le 02/10/2026)
  'Vert pomme': '#80b95b',
  'Vert prairie': '#559f2a',
  'Vert sapin': '#004238',
  'Violet aubergine': '#760e67',
  'Violet indigo': '#49378a',
};

/**
 * Nom de couleur précédé de sa pastille.
 * Couleur inconnue -> pastille grise + le nom reste lisible (pas de perte
 * d'information si le configurateur ajoute une teinte non répertoriée ici).
 */
function colorCell(name: string): string {
  if (!name) return '<span class="empty">—</span>';
  const hex = COLOR_HEX[name] || '#d4d4d4';
  return `<span class="color-cell"><span class="color-dot" style="background:${esc(
    hex,
  )}"></span>${esc(name)}</span>`;
}

/**
 * Agrège les lignes d'une commande de groupe en un tableau croisé
 * COULEUR × TAILLE (avec totaux) + la liste des flocages.
 * Sert au récap dans la carte devis ET à la fiche de production.
 */
function groupAggregate(rows: any[]): {
  sizes: string[];
  matrix: Array<{ color: string; counts: Record<string, number>; total: number }>;
  colTotals: Record<string, number>;
  grandTotal: number;
  flocks: Array<{ name: string; size: string; color: string; text: string }>;
} {
  // Ordre de tailles usuel ; les tailles inconnues sont ajoutées à la fin.
  const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL'];
  const sizeSet = new Set<string>();
  const byColor = new Map<string, Record<string, number>>();

  rows.forEach((r) => {
    const size = String(r.size || '?').trim();
    const color = String(r.color || '?').trim();
    const qty = Number(r.qty) || 0;
    if (qty < 1) return;
    sizeSet.add(size);
    if (!byColor.has(color)) byColor.set(color, {});
    const row = byColor.get(color)!;
    row[size] = (row[size] || 0) + qty;
  });

  const sizes = [...sizeSet].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a);
    const ib = SIZE_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const colTotals: Record<string, number> = {};
  let grandTotal = 0;
  const matrix = [...byColor.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([color, counts]) => {
      let total = 0;
      sizes.forEach((s) => {
        const n = counts[s] || 0;
        total += n;
        colTotals[s] = (colTotals[s] || 0) + n;
      });
      grandTotal += total;
      return { color, counts, total };
    });

  const flocks = rows
    .filter((r) => r.flock && String(r.flock).trim())
    .map((r) => ({
      name: String(r.name || '').trim(),
      size: String(r.size || '').trim(),
      color: String(r.color || '').trim(),
      text: String(r.flock).trim(),
    }));

  return { sizes, matrix, colTotals, grandTotal, flocks };
}

/**
 * Détails d'un devis, lignes IDENTIQUES additionnées — pour l'affichage.
 *
 * Une répartition par tailles envoyait une ligne par pièce : 33 fois
 * « 1× T-shirt coton — Couleur : Camel — M ». Même texte après « N× » : une
 * seule pastille « 33× … », à la place de la première occurrence. Les lignes
 * sans quantité (résumé « Commande sur devis : … ») restent telles quelles.
 * Les données enregistrées ne changent pas. Même règle que la fenêtre de
 * chiffrage et le brouillon Shopify : `regrouperLignes` (articles-devis.ts).
 */
/** « Chiffrage en cours » sous le bouton de chiffrage : saisi, pas encore envoyé. */
export function texteChiffrageEnCours(c: any): string {
  if (!c || typeof c !== 'object') return '';
  const n = Array.isArray(c.ajouts) ? c.ajouts.length : 0;
  const quand = c.date ? new Date(c.date).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return ` <b style="color:var(--accent)">· Chiffrage en cours${n ? ` (${n} article${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''})` : ''}</b>` +
    `${c.admin || quand ? ` — ${esc(String(c.admin || ''))}${quand ? ' le ' + esc(quand) : ''}` : ''}, non envoyé.`;
}

/** Designs des articles AJOUTÉS par l'admin (fenêtre de chiffrage), sous le détail du devis. */
export function designsArticlesAjoutes(quoteData: any): string {
  const liste: any[] = Array.isArray(quoteData?.articlesAjoutes) ? quoteData.articlesAjoutes : [];
  const avec = liste.filter((a) => a?.fichier?.url && isUrl(a.fichier.url));
  if (!avec.length) return '';
  return `<div class="specs" style="margin-top:6px">${avec
    .map((a) => {
      const url = String(a.fichier.url);
      const titre = `${a.libelle}${a.options ? ' — ' + a.options : ''}`;
      return isImg(url)
        ? `<span class="spec">Design « ${esc(titre)} » <img class="thumb js-zoom" src="${esc(url)}" data-zoom="${esc(url)}" alt="design" style="max-width:48px;max-height:48px;vertical-align:middle;cursor:zoom-in"></span>`
        : `<span class="spec">Design « ${esc(titre)} » <a href="${esc(url)}" target="_blank" rel="noopener">📎 ${esc(a.fichier.name || 'fichier')}</a></span>`;
    })
    .join('')}</div>`;
}

export function detailsRegroupes(details: unknown[]): string[] {
  return regrouperLignes(details);
}


function quoteCard(
  q: Quote,
  shopDomain: string,
  pricing?: PricingPayload,
): string {
  const d: any = q.quoteData || {};
  const c = d.customer || {};
  const coin = d.coin || {};
  const group: any = d.group || null;
  const groupRows: any[] = group && Array.isArray(group.rows) ? group.rows : [];
  /* APERÇUS ET ASSETS, DISTINGUÉS.
   *
   * Les deux images partaient à plat dans une même rangée anonyme : l'atelier
   * voyait deux vignettes sans savoir laquelle était le rendu et laquelle le
   * fichier à floquer — ni, pour un coin, si elle regardait le recto ou le
   * verso. Chaque aperçu porte pourtant un `label` (RECTO, VERSO, PATCH) que
   * le rendu jetait.
   *
   *   base  = le rendu composé (forme + couleur + logo incrusté)
   *   logo  = le FICHIER du client, celui que l'atelier utilise pour produire
   *
   * Le même vocabulaire que les commandes : vignette titrée au survol,
   * agrandissable au clic (js-zoom). */
  const previews: any[] = Array.isArray(coin.previews) ? coin.previews : [];

  const vignette = (url: string, titre: string, cls = '', n = 1) =>
    `<figure class="asset${cls ? ' ' + cls : ''}">
       <img class="thumb js-zoom" src="${esc(url)}" title="${esc(titre)}"
            data-zoom="${esc(url)}" alt="${esc(titre)}">
       ${n > 1 ? `<span class="asset-n" title="${n} lignes portent cette image">×${n}</span>` : ''}
       <figcaption>${esc(titre)}</figcaption>
     </figure>`;

  /* UNE VIGNETTE PAR IMAGE. Une répartition par tailles envoyait une ligne —
     donc un aperçu — par pièce : 66 vignettes identiques pour 2 t-shirts
     réels. Même URL et même libellé : une seule, avec son nombre. */
  const vues: Array<{ url: string; titre: string; cls: string; n: number }> = [];
  const ajouterVue = (url: string, titre: string, cls = '') => {
    const deja = vues.find((v) => v.url === url && v.titre === titre);
    if (deja) deja.n += 1;
    else vues.push({ url, titre, cls, n: 1 });
  };
  previews.forEach((p) => {
    const face = String(p?.label || '').trim();
    if (isImg(p?.base)) {
      ajouterVue(p.base, face ? `Rendu — ${face}` : 'Rendu');
    }
    if (isImg(p?.logo)) {
      /* Le fichier source est marqué : c'est lui qui part en production, et
         c'est celui que l'atelier cherche en priorité. */
      ajouterVue(p.logo, face ? `Visuel client — ${face}` : 'Visuel client', 'is-source');
    }
  });
  const blocs = vues.map((v) => vignette(v.url, v.titre, v.cls, v.n));

  const thumbs = blocs.length
    ? `<div class="assets">${blocs.join('')}</div>`
    : `<div class="no-thumb">Sans aperçu</div>`;
  const details: string[] = detailsRegroupes(Array.isArray(coin.details) ? coin.details : []);
  const search = esc([c.nom, c.email, coin.name].join(' ').toLowerCase());
  const st = quoteStatus(q);
  const isPaid = st.key === 'paid';
  const isGroup = !!group;
  return `<div class="card" data-search="${search}" data-qstatus="${st.key}" data-group="${isGroup}" id="quote-${esc(q.id)}">
    <div class="head" onclick="toggleCard(this)">
      <div class="avatar">${esc(initials(c.nom))}</div>
      <div>
        <div class="id">${esc(group ? group.productLabel || 'Commande de groupe' : coin.name || 'Devis')}
          ${group ? '<span class="badge-group">Groupe</span>' : ''}
          ${q.seen ? '' : '<span class="badge-new">nouveau</span>'}
          <svg class="caret" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 6l6 6-6 6"/></svg></div>
        <div class="sub">${esc(c.nom || 'Client')}${c.email ? ' · ' + esc(c.email) : ''} · ${
          group
            ? `${group.pieces || 0} pièce(s) · ${groupRows.length} ligne(s)`
            : 'Qté ' + esc(coin.qty || '') +
              /* Quantité corrigée par l'admin : on garde la trace de la demande. */
              (coin.qtyDemandee !== undefined && Number(coin.qtyDemandee) !== Number(coin.qty)
                ? ` <span class="spec" title="Corrigée depuis le dashboard">modifiée · demandé : ${esc(coin.qtyDemandee)}</span>`
                : '')
        }</div>
      </div>
      <div class="right">
        ${st.pill}
        ${q.totalPrice ? `<div class="amount mono">${money(q.totalPrice)}</div>` : ''}
        <div class="when mono">${fdate(q.createdAt)} · ${ftime(q.createdAt)}</div>
        ${
          isPaid && q.paidOrderId
            ? `<div class="when mono">Commande #${esc(q.paidOrderId)}</div>`
            : q.draftOrderId
              ? `<div class="when mono">Brouillon #${esc(q.draftOrderId)}</div>`
              : ''
        }
      </div>
    </div>
    <div class="body">
      ${(c.telephone || c.entreprise || c.message) ? `<div class="section-lbl lbl">Contact</div>
      <div class="client">
        ${c.telephone ? `<div class="kv"><span class="k">Téléphone</span><a href="tel:${esc(c.telephone)}">${esc(c.telephone)}</a></div>` : ''}
        ${c.entreprise ? `<div class="kv"><span class="k">Société</span>${esc(c.entreprise)}</div>` : ''}
        ${c.message ? `<div class="kv" style="grid-column:1/-1"><span class="k">Message</span>${esc(c.message)}</div>` : ''}
          ${
            /* Fichier joint par le client (logo, visuel de reference).
               Deux rendus selon le type, car cette route accepte aussi le PDF :
                 - image        -> vignette cliquable, avec le zoom deja en place
                                   (classe js-zoom + data-zoom, comme `thumbs`)
                 - PDF ou autre -> lien d ouverture, une vignette serait vide.
               isImg() filtre l URL, esc() echappe : memes garde-fous que
               partout ailleurs dans cette vue. */
            /* Lien affiché seulement vers Cloudinary en https (même règle que le
               DTO) : un ancien devis au lien arbitraire (javascript:, phishing)
               n'est pas cliquable. */
            c.fichierUrl && !estUrlFichierStocke(String(c.fichierUrl))
              ? `<div class="kv" style="grid-column:1/-1"><span class="k">Fichier joint</span><span class="mono">lien non vérifié : ${esc(c.fichierUrl)}</span></div>`
            : c.fichierUrl
              ? (isImg(c.fichierUrl)
                  ? `<div class="kv" style="grid-column:1/-1"><span class="k">Fichier joint</span><img class="thumb js-zoom" src="${esc(c.fichierUrl)}" data-zoom="${esc(c.fichierUrl)}" alt="fichier joint" style="max-width:120px;max-height:120px;cursor:zoom-in;vertical-align:middle"><a href="${esc(c.fichierUrl)}" target="_blank" rel="noopener" style="margin-left:10px">${esc(c.fichierNom || 'Telecharger')}</a></div>`
                  : `<div class="kv" style="grid-column:1/-1"><span class="k">Fichier joint</span><a href="${esc(c.fichierUrl)}" target="_blank" rel="noopener">📎 ${esc(c.fichierNom || 'Ouvrir le fichier')}</a></div>`)
              : ''
          }
      </div>` : ''}
      <div class="section-lbl lbl">${group ? 'Design commun' : 'Détail du produit'}</div>
      <div class="item item-devis">
        ${thumbs}
        <div class="item-body">
          <div class="specs">${details.map((x) => `<span class="spec">${esc(x)}</span>`).join('') || '<span class="empty">—</span>'}</div>
          ${designsArticlesAjoutes(q.quoteData)}
        </div>
      </div>
      ${
        group && groupRows.length
          ? `<div class="section-lbl lbl">Liste détaillée (${group.hasFlock ? 'flocage à chiffrer' : 'sans flocage'})</div>
      <div class="grp-list-wrap">
        <table class="grp-list">
          <thead><tr><th>Nom / réf.</th><th>Taille</th><th>Couleur</th><th>Floquage</th><th class="num">Qté</th></tr></thead>
          <tbody>
            ${groupRows
              .map(
                (r) => `<tr>
                  <td>${esc(r.name || '—')}</td>
                  <td>${esc(r.size || '')}</td>
                  <td>${colorCell(r.color || '')}</td>
                  <td>${r.flock ? esc(r.flock) : '<span class="empty">—</span>'}</td>
                  <td class="num">${esc(r.qty || 1)}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
          <tfoot><tr><td colspan="4">Total</td><td class="num">${group.pieces || 0}</td></tr></tfoot>
        </table>
      </div>`
          : ''
      }
      <div class="quote-actions">
        ${
          group
            ? `<a class="btn" href="/api/admin/quotes/${esc(q.id)}/sheet" target="_blank" rel="noopener">🖨 Fiche production</a>`
            : ''
        }
        ${
          !q.draftOrderId
            ? `<span class="hint">Aucun brouillon Shopify associé : facture indisponible.</span>`
            : isPaid
              ? `<span class="hint ok">✓ Devis réglé par le client${q.totalPrice ? ` — ${money(q.totalPrice)}` : ''}.</span>`
              : `<button class="btn primary js-invoice"
                     data-qid="${esc(q.id)}"
                     data-email="${esc(c.email || '')}"
                     data-nom="${esc(c.nom || '')}"
                     data-produit="${esc(group ? group.productLabel || 'Commande de groupe' : coin.name || '')}"
                     data-qty="${group ? Number(group.pieces) || groupRows.reduce((s: number, r: any) => s + (Number(r.qty) || 0), 0) : Number(coin.qty) || 1}"
                     data-flock="${group ? groupRows.filter((r: any) => r.flock).reduce((s: number, r: any) => s + (Number(r.qty) || 0), 0) : 0}"
                     ${
                       /* Chiffrage en cours (non envoyé) : pré-remplit la fenêtre. */
                       q.quoteData?.chiffrageEnCours
                         ? `data-chiffrage="${esc(JSON.stringify(q.quoteData.chiffrageEnCours))}"`
                         : ''
                     }
                     ${
                       Array.isArray(coin.familles) && coin.familles.length
                         ? `data-familles="${esc(
                             JSON.stringify(
                               coin.familles.map((f: any) => {
                                 const prix = pricing ? prixFamille(f, pricing) : null;
                                 return {
                                   libelle: String(f.libelle || ''),
                                   qty: Number(f.qty) || 0,
                                   ...(prix != null
                                     ? (prixEnHt(cleFamille(f)) ? { prixHt: prix } : { prixTtc: prix })
                                     : {}),
                                 };
                               }),
                             ),
                           )}"`
                         : ''
                     }
                     ${
                       /* Un prix PAR ARTICLE : prioritaire sur les familles, et
                          disponible aussi pour les devis d'avant les familles. */
                       (() => {
                         const articles = group ? null : articlesPourChiffrage(q.quoteData);
                         if (!articles) return '';
                         const prixes = pricing ? prixArticles(articles, pricing) : articles;
                         /* + clé et grille du produit : la fenêtre recalcule le
                            palier quand l'admin corrige une quantité. */
                         const json = prixes.map((a: any) => {
                           const cle = cleCatalogue(a.libelle);
                           /* Patchs : prix catalogue HT (TVA à ajouter), pas TTC. */
                           const { prixTtc, ...reste } = a;
                           const prix = prixTtc != null
                             ? (prixEnHt(cle) ? { prixHt: prixTtc } : { prixTtc })
                             : {};
                           return { ...reste, ...prix, ...(cle ? { cle } : {}), ...(cle && pricing ? { grille: grilleDe(cle, pricing) } : {}) };
                         });
                         return `data-articles="${esc(JSON.stringify(json))}"`;
                       })()
                     }
                     ${
                       /* Prix catalogue TTC du mode à prix unique (un seul
                          produit, ou commande de groupe). */
                       (() => {
                         const prix = pricing ? prixDevisSimple(q.quoteData, pricing) : null;
                         if (prix == null) return '';
                         // Patchs : prix catalogue HT (TVA ajoutée par la fenêtre).
                         return prixEnHt(cleDevisSimple(q.quoteData)) ? `data-prix-ht="${prix}"` : `data-prix-ttc="${prix}"`;
                       })()
                     }
                     ${
                       /* CORRECTION DE QUANTITÉ (hors commande de groupe) :
                          quantité demandée à l'origine, et grille du produit
                          unique pour recalculer son palier. */
                       (() => {
                         if (group) return '';
                         const cle = cleDevisSimple(q.quoteData);
                         const grille = cle && pricing ? grilleDe(cle, pricing) : null;
                         return `data-qte-modifiable="1" data-qty-demandee="${Number(coin.qtyDemandee ?? coin.qty) || 1}"` +
                           (grille ? ` data-grille="${esc(JSON.stringify(grille))}"` : '');
                       })()
                     }>
                   ✉ ${st.key === 'sent' ? 'Corriger le prix et renvoyer' : 'Chiffrer et envoyer la facture'}
                 </button>
                 ${
                   st.key === 'sent'
                     ? `<button class="btn" onclick="remindQuote('${esc(q.id)}',this)">🔔 Relancer le client</button>`
                     : ''
                 }
                 <span class="hint">${
                   st.key === 'sent'
                     ? `Facture envoyée${daysSince(q.invoiceSentAt || q.createdAt) ? ` il y a ${daysSince(q.invoiceSentAt || q.createdAt)} j` : ''} — en attente de paiement.` +
                       (q.remindersSent
                         ? ` ${q.remindersSent} relance(s) automatique(s) envoyée(s).`
                         : '')
                     : 'Vous fixez le prix et envoyez la facture au client, sans quitter cette page.'
                 }${texteChiffrageEnCours(q.quoteData?.chiffrageEnCours)}</span>`
        }
      </div>
    </div>
  </div>`;
}

function designCard(d: Design, frontendUrl: string): string {
  const url = `${frontendUrl}/pages/configurateur?design=${d.id}`;
  const search = esc([d.productType, d.id].join(' ').toLowerCase());
  return `<div class="card" data-search="${search}">
    <div class="head" style="cursor:default">
      <div class="avatar">✎</div>
      <div>
        <div class="id">${esc(d.productType || 'Design')}</div>
        <div class="sub mono">${esc(d.id)}</div>
      </div>
      <div class="right">
        <a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Ouvrir ↗</a>
        <div class="when mono">${fdate(d.createdAt)} · ${ftime(d.createdAt)}</div>
      </div>
    </div>
  </div>`;
}

/* ════════════ FICHE DE PRODUCTION (imprimable A4) ════════════ */
export function productionSheetPage(o: Order, nonce = '', srcQuote?: Quote | null): string {
  const items = Array.isArray(o.lineItems) ? o.lineItems : [];
  const info: any = o.customerInfo || {};
  const s = info.shipping || info.billing || {};
  const addr = [s.address1, s.address2, [s.zip, s.city].filter(Boolean).join(' '), s.country]
    .filter(Boolean)
    .map(esc)
    .join(', ');

  /* Commande groupée : une seule ligne par design, comme dans le dashboard.
     Le détail par taille est donné par le tableau ci-dessous — répéter le même
     sweatshirt une fois par taille allongeait la fiche sans rien apporter à
     l'atelier. */
  const groupeTailles = !!getSizeGroupSummary(items);
  const sheetItems = groupeTailles ? collapseSizeGroup(avecTypoRetrouvee(o, items)) : avecTypoRetrouvee(o, items);
  /* Pièces textiles et manches rattachées (pieces-commande.ts). */
  const analyse = analyserPieces(items);
  const numeros = numerosPieces(analyse);
  const pieceDe = new Map(analyse.pieces.map((p) => [p.index, p]));

  let rang = 0;
  const itemsHtml = sheetItems
    .map((li: any, idx: number) => {
      // Manche rattachée à son vêtement : annoncée sur la pièce, pas répétée.
      if (!groupeTailles && analyse.manchesRattachees.has(idx)) return '';
      rang++;
      const piece = groupeTailles ? undefined : pieceDe.get(idx);
      const mancheTxt = piece ? texteManches(piece) : '';
      const props: Array<{ name: string; value: string }> = Array.isArray(li.properties) ? li.properties : [];
      /* + fichiers rattachés après coup (scripts/retrouver-logos-commande). */
  const imgs = props
    .filter((p) => isImg(p.value))
    .concat(assetsRattaches(li.__typoRetrouvee).map((a) => ({ name: `_${a.label} (retrouvé)`, value: a.url })))
    .concat(
      pngRegeneresSansOrigine(li.__typoRetrouvee, props.map((p) => p.name)).map((t) => ({ name: `_${t.libelle}`, value: t.url })),
    );
      /* Les _Texte* sont sorties du lot : mêlées aux spécifications, elles
         noyaient couleur et taille sous vingt lignes techniques, préfixe « _ »
         apparent. Elles ont leur bloc, juste en dessous. */
      const estTypo = (p: { name: string }) =>
        /^_Texte[A-Z]/.test(String(p.name || ''));
      /* « Logo … (manquant) » masqué une fois le fichier rattaché après coup. */
  const rattaches = assetsRattaches(li.__typoRetrouvee).map((r) => r.label);
  const texts = props.filter(
    (p) =>
      !isUrl(p.value) && !estTypo(p) && !rattaches.includes(logoManquant(p.name) ?? '') &&
      // Repère technique du brouillon d'une commande manuelle : pas une spec.
      !RE_PROPRIETE_COMMANDE_MANUELLE.test(String(p.name || '')),
  );
      const typo = props.filter((p) => !isUrl(p.value) && estTypo(p));

      return `<section class="ps-item">
        <div class="ps-item-head">
          <span class="ps-num">${rang}</span>
          <h2>${piece ? `<small class="ps-piece">${esc(numeros.get(idx) || '')}</small>${esc(titrePiece(piece))}` : `${esc(li.title)}${li.variantTitle ? ` · ${esc(li.variantTitle)}` : ''}`}</h2>
          <span class="ps-qty">× ${esc(li.quantity)}</span>
        </div>
        ${mancheTxt ? `<div class="ps-manche">${esc(mancheTxt)} à personnaliser</div>` : ''}
        <div class="ps-specs">
          ${texts.map((p) => `<div><b>${esc(p.name)}</b><span>${esc(p.value)}</span></div>`).join('') || '<div><span>Aucune spécification.</span></div>'}
        </div>
        ${typo.length ? blocTypoFiche(typo) : typosDeLigne(li).map(blocTypoFiche).join('')}
        <div class="ps-visuals">
          ${
            imgs.length
              ? imgs
                  .map(
                    (p) => `<figure><img src="${esc(pngRegenere(li.__typoRetrouvee, p.name) || p.value)}" alt="${esc(p.name)}"><figcaption>${esc(p.name.replace(/^_/, ''))}${pngRegenere(li.__typoRetrouvee, p.name) ? ' (redessiné)' : ''}</figcaption></figure>`,
                  )
                  .join('')
              : '<p class="ps-none">Aucun visuel fourni.</p>'
          }
        </div>
      </section>`;
    })
    .join('');

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fiche de production ${esc(o.orderNumber || o.shopifyOrderId)}</title>
<style${nonce ? ` nonce="${nonce}"` : ''}>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:ui-sans-serif,system-ui,'Segoe UI',Roboto,sans-serif;color:#1b1f24;background:#eceae6;padding:24px}
  .mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
  .sheet{max-width:820px;margin:0 auto;background:#fff;padding:34px 38px;box-shadow:0 8px 30px rgba(0,0,0,.1)}
  .toolbar{max-width:820px;margin:0 auto 14px;display:flex;gap:10px;justify-content:flex-end}
  .toolbar button,.toolbar a{padding:9px 16px;border:1px solid #d6d2cb;background:#fff;color:#1b1f24;
    border-radius:9px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none}
  .toolbar button{background:#c2410c;border-color:#c2410c;color:#fff}
  header.ps-head{display:flex;justify-content:space-between;align-items:flex-start;
    border-bottom:2px solid #1b1f24;padding-bottom:14px;margin-bottom:20px}
  .ps-title{font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8b8478}
  .ps-order{font-size:26px;font-weight:800;letter-spacing:-.02em;margin-top:2px}
  .ps-meta{text-align:right;font-size:12px;color:#6b665e;line-height:1.7}
  .ps-block{margin-bottom:20px}
  .ps-lbl{font-size:10px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#8b8478;margin-bottom:7px}
  .ps-client{display:grid;grid-template-columns:repeat(3,1fr);gap:6px 18px;font-size:13px;
    background:#f6f4f0;border-radius:9px;padding:13px 16px}
  .ps-client b{display:block;font-size:9.5px;font-weight:800;letter-spacing:.07em;
    text-transform:uppercase;color:#a29a8e;margin-bottom:1px}
  .ps-client .wide{grid-column:1/-1}
  .ps-note{background:#fdf6ec;border-left:3px solid #c2410c;padding:11px 14px;font-size:13px;border-radius:0 8px 8px 0}
  .ps-item{border:1px solid #e4e0d9;border-radius:11px;padding:16px 18px;margin-bottom:14px;page-break-inside:avoid}
  .ps-item-head{display:flex;align-items:center;gap:10px;margin-bottom:12px}
  .ps-num{width:24px;height:24px;border-radius:6px;background:#1b1f24;color:#fff;
    display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;flex-shrink:0}
  .ps-item-head h2{font-size:16px;font-weight:800;flex:1}
  .ps-qty{font-size:15px;font-weight:800;font-family:ui-monospace,monospace}
  .ps-piece{display:block;font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#8b8478}
  .ps-manche{display:inline-block;margin:-4px 0 12px;padding:4px 11px;border-radius:999px;border:1.5px solid #c2410c;
    color:#c2410c;font-size:12.5px;font-weight:800}
  .ps-specs{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:14px}
  .ps-specs>div{background:#f6f4f0;border-radius:7px;padding:5px 11px;font-size:12.5px}
  .ps-specs b{color:#8b8478;font-weight:700;margin-right:5px}
  /* Texte à flocker : encadré pour se distinguer des spécifications, avec un
     filet à gauche. À l'impression, l'atelier doit le repérer d'un coup d'oeil. */
  .ps-typo{border-left:3px solid #c2410c;background:#fdf8f5;border-radius:0 8px 8px 0;
    padding:10px 13px;margin-bottom:14px}
  .ps-typo-lbl{font-size:10px;font-weight:700;text-transform:uppercase;
    letter-spacing:.5px;color:#c2410c;margin-bottom:7px}
  .ps-typo-grid{display:flex;flex-wrap:wrap;gap:6px 14px}
  .ps-typo-grid>div{font-size:12.5px}
  .ps-typo-grid b{color:#8b8478;font-weight:700;margin-right:5px}
  .ps-typo-grid span{display:inline-flex;align-items:center;gap:5px}
  .ps-typo-dot{width:11px;height:11px;border-radius:50%;border:1px solid rgba(0,0,0,.2)}
  .ps-visuals{display:flex;gap:14px;flex-wrap:wrap}
  .ps-muted{color:#8a857c;font-size:.9em}
  .ps-visuals figure{width:190px}
  .ps-visuals img{width:100%;height:190px;object-fit:contain;border:1px solid #e4e0d9;
    border-radius:8px;background:#faf9f7}
  .ps-visuals figcaption{font-size:10.5px;color:#8b8478;text-align:center;margin-top:5px;font-weight:600}
  .ps-none{font-size:12.5px;color:#a29a8e}
  /* Tableau couleur × taille. Bordures franches : la fiche est imprimée, un
     simple fond gris ne ressort pas toujours au noir et blanc. */
  .ps-grid{width:100%;border-collapse:collapse;font-size:12.5px}
  .ps-grid th,.ps-grid td{border:1px solid #ddd8d0;padding:7px 9px;text-align:left}
  .ps-grid thead th{background:#f6f4f0;font-size:10.5px;font-weight:800;
    letter-spacing:.05em;text-transform:uppercase;color:#6b665e}
  .ps-grid tbody th{font-weight:700}
  .ps-grid .num{text-align:center;font-family:ui-monospace,Menlo,Consolas,monospace;
    font-variant-numeric:tabular-nums}
  .ps-grid .zero{color:#c8c2b8}
  .ps-grid .tot{font-weight:800;background:#faf9f7}
  .ps-grid tfoot th,.ps-grid tfoot td{background:#f6f4f0;font-weight:800}
  footer.ps-foot{margin-top:22px;padding-top:12px;border-top:1px solid #e4e0d9;
    font-size:11px;color:#a29a8e;display:flex;justify-content:space-between}
  @media print{
    body{background:#fff;padding:0}
    .toolbar{display:none}
    /* Le tableau ne doit pas se couper entre deux pages. */
    .ps-grid{page-break-inside:avoid}
    .sheet{box-shadow:none;max-width:none;padding:0}
    .ps-visuals img{height:150px}
  }
</style></head><body>
  <div class="toolbar">
    <a href="/api/admin">← Retour</a>
    <a href="/api/admin/orders/${esc(o.shopifyOrderId)}/assets.zip">↓ Fichiers (ZIP)</a>
    <button onclick="window.print()">Imprimer</button>
  </div>

  <div class="sheet">
    <header class="ps-head">
      <div>
        <div class="ps-title">Fiche de production</div>
        <div class="ps-order mono">${esc(o.orderNumber || '#' + o.shopifyOrderId)}</div>
      </div>
      <div class="ps-meta">
        <div>Commandé le ${fdate(o.shopifyCreatedAt)}</div>
        <div class="mono">${money(o.totalPrice)}</div>
        <div>${esc(resumePieces(analyse, Number(items.reduce((n: number, li: any) => n + (li.quantity || 0), 0)) || 0))}</div>
      </div>
    </header>

    <div class="ps-block">
      <div class="ps-lbl">Client &amp; livraison</div>
      <div class="ps-client">
        <div><b>Nom</b>${esc(o.customerName || '—')}</div>
        <div><b>Email</b>${esc(o.customerEmail || '—')}</div>
        <div><b>Téléphone</b>${esc(o.customerPhone || info.phone || '—')}</div>
        ${addr ? `<div class="wide"><b>Adresse</b>${addr}</div>` : ''}
        <div class="wide"><b>Photos réseaux sociaux</b>${esc(textePhotos(info.photos))}</div>
      </div>
    </div>

    ${blocDocumentsDevis(srcQuote, true)}

    ${blocFichiersJointsFiche(o)}

    ${
      o.internalNote
        ? `<div class="ps-block"><div class="ps-lbl">Note interne</div>
           <div class="ps-note">${esc(o.internalNote)}</div></div>`
        : ''
    }

    <!-- Répartition par taille : placée AVANT les articles, c'est ce que
         l'atelier lit en premier pour préparer les pièces. -->
    ${sheetSizeTable(items)}
    ${groupeTailles ? '' : blocACommander(analyse, true)}

    <div class="ps-block">
      <div class="ps-lbl">À produire</div>
      ${itemsHtml || '<p class="ps-none">Aucun article.</p>'}
    </div>

    <footer class="ps-foot">
      <span>Custom Textile — fiche de production</span>
      <span class="mono">${esc(o.orderNumber || o.shopifyOrderId)}</span>
    </footer>
  </div>
</body></html>`;
}

/**
 * Fiche de production d'une COMMANDE DE GROUPE (devis textile).
 * Design commun en grand + récap taille/couleur + liste des flocages + liste
 * détaillée. Même charte que la fiche commande, imprimable A4.
 */
export function groupSheetPage(q: Quote, nonce = ''): string {
  const d: any = q.quoteData || {};
  const c = d.customer || {};
  const group: any = d.group || {};
  const rows: any[] = Array.isArray(group.rows) ? group.rows : [];
  const coin: any = d.coin || {};
  const previews: any[] = Array.isArray(coin.previews) ? coin.previews : [];
  /* Rendu et fichier source, nommés. Ils partaient tous deux sous la légende
     « Design » : sur une fiche imprimée, l'atelier ne pouvait pas savoir
     laquelle des deux images il devait reproduire. */
  const designImgs: Array<{ url: string; titre: string }> = [];
  previews.forEach((p) => {
    const face = String(p?.label || '').trim();
    if (isImg(p?.base)) {
      designImgs.push({ url: p.base, titre: face ? `Rendu — ${face}` : 'Rendu' });
    }
    if (isImg(p?.logo)) {
      designImgs.push({
        url: p.logo,
        titre: face ? `Visuel client — ${face}` : 'Visuel client',
      });
    }
  });

  const ref = String(q.id).slice(0, 8).toUpperCase();
  const created = fdate(q.createdAt) + ' · ' + ftime(q.createdAt);

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fiche groupe ${esc(ref)}</title>
<style${nonce ? ` nonce="${nonce}"` : ''}>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:ui-sans-serif,system-ui,'Segoe UI',Roboto,sans-serif;color:#1b1f24;background:#eceae6;padding:24px}
  .mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
  .sheet{max-width:820px;margin:0 auto;background:#fff;padding:34px 38px;box-shadow:0 8px 30px rgba(0,0,0,.1)}
  .toolbar{max-width:820px;margin:0 auto 14px;display:flex;gap:10px;justify-content:flex-end}
  .toolbar button,.toolbar a{padding:9px 16px;border:1px solid #d6d2cb;background:#fff;color:#1b1f24;
    border-radius:9px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none}
  .toolbar button{background:#c2410c;border-color:#c2410c;color:#fff}
  header.ps-head{display:flex;justify-content:space-between;align-items:flex-start;
    border-bottom:2px solid #1b1f24;padding-bottom:14px;margin-bottom:20px}
  .ps-title{font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8b8478}
  .ps-order{font-size:24px;font-weight:800;letter-spacing:-.02em;margin-top:2px}
  .ps-badge{display:inline-block;margin-left:8px;background:#e7f0e9;color:#3f7d4e;
    border-radius:20px;padding:2px 10px;font-size:11px;font-weight:800;vertical-align:middle}
  .ps-meta{text-align:right;font-size:12px;color:#6b665e;line-height:1.7}
  .ps-block{margin-bottom:20px}
  .ps-lbl{font-size:10px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#8b8478;margin-bottom:7px}
  .ps-client{display:grid;grid-template-columns:repeat(3,1fr);gap:6px 18px;font-size:13px;
    background:#f6f4f0;border-radius:9px;padding:13px 16px}
  .ps-client b{display:block;font-size:9.5px;font-weight:800;letter-spacing:.07em;
    text-transform:uppercase;color:#a29a8e;margin-bottom:1px}
  .ps-visuals{display:flex;gap:14px;flex-wrap:wrap}
  .ps-muted{color:#8a857c;font-size:.9em}
  .ps-visuals figure{width:200px}
  .ps-visuals img{width:100%;height:200px;object-fit:contain;border:1px solid #e4e0d9;border-radius:8px;background:#faf9f7}
  .ps-visuals figcaption{font-size:10.5px;color:#8b8478;text-align:center;margin-top:5px;font-weight:600}
  .ps-none{font-size:12.5px;color:#a29a8e}
  /* Tableaux */
  table{width:100%;border-collapse:collapse;font-size:13px}
  .agg th,.agg td{border:1px solid #e4e0d9;padding:8px 10px;text-align:center}
  .agg th{background:#f6f4f0;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#8b8478}
  .agg td:first-child,.agg th:first-child{text-align:left;font-weight:700}
  .agg tfoot td{background:#f6f4f0;font-weight:800}
  .agg .tot{font-weight:800}
  .lst th,.lst td{border-bottom:1px solid #eee;padding:7px 10px;text-align:left;font-size:12.5px}
  .lst th{font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;color:#8b8478;border-bottom:1px solid #e4e0d9}
  .lst .num{text-align:right}
  .flk{display:flex;flex-wrap:wrap;gap:7px}
  .flk span{background:#f6f4f0;border:1px solid #e4e0d9;border-radius:7px;padding:5px 10px;font-size:12.5px}
  .flk em{color:#a29a8e;font-style:normal;font-size:11px}
  /* Pastille de couleur. Le récap croisé centre ses cellules : la pastille
     s'aligne à gauche avec le nom, comme dans la liste détaillée. */
  .color-cell{display:inline-flex;align-items:center;gap:7px;white-space:nowrap}
  .color-dot{
    width:12px;height:12px;border-radius:50%;flex:0 0 12px;
    border:1px solid rgba(0,0,0,.25);
    /* print-color-adjust : sans cela le navigateur retire les aplats à
       l'impression et l'atelier reçoit des pastilles blanches. */
    -webkit-print-color-adjust:exact;print-color-adjust:exact
  }
  footer.ps-foot{margin-top:22px;padding-top:12px;border-top:1px solid #e4e0d9;
    font-size:11px;color:#a29a8e;display:flex;justify-content:space-between}
  @media print{ body{background:#fff;padding:0} .toolbar{display:none}
    .sheet{box-shadow:none;max-width:none;padding:0} .ps-visuals img{height:160px} }
</style></head><body>
  <div class="toolbar">
    <a href="/api/admin">← Retour</a>
    <button onclick="window.print()">Imprimer</button>
  </div>

  <div class="sheet">
    <header class="ps-head">
      <div>
        <div class="ps-title">Fiche de production — groupe</div>
        <div class="ps-order mono">${esc(group.productLabel || 'Textile')}<span class="ps-badge">${group.pieces || rows.reduce((s, r) => s + (Number(r.qty) || 0), 0)} pièces</span></div>
      </div>
      <div class="ps-meta">
        Réf. ${esc(ref)}<br>${esc(created)}
      </div>
    </header>

    <div class="ps-block">
      <div class="ps-lbl">Client</div>
      <div class="ps-client">
        <div><b>Nom</b>${esc(c.nom || '—')}</div>
        <div><b>E-mail</b>${esc(c.email || '—')}</div>
        <div><b>Téléphone</b>${esc(c.telephone || '—')}</div>
        ${c.entreprise ? `<div><b>Société</b>${esc(c.entreprise)}</div>` : ''}
        ${c.message ? `<div class="wide" style="grid-column:1/-1"><b>Message</b>${esc(c.message)}</div>` : ''}
      </div>
    </div>

    <div class="ps-block">
      <div class="ps-lbl">Design commun</div>
      <div class="ps-visuals">
        ${
          designImgs.length
            ? designImgs
                .map((a) => `<figure><img src="${esc(a.url)}" alt="${esc(a.titre)}"><figcaption>${esc(a.titre)}</figcaption></figure>`)
                .join('')
            : '<p class="ps-none">Aucun visuel fourni.</p>'
        }
      </div>
    </div>

    <div class="ps-block">
      <div class="ps-lbl">Récap production — quantités par taille / couleur</div>
      ${groupSheetAggHtml(rows)}
    </div>

    ${
      rows.some((r) => r.flock)
        ? `<div class="ps-block">
             <div class="ps-lbl">Flocages à réaliser</div>
             <div class="flk">
               ${rows
                 .filter((r) => r.flock)
                 .map(
                   (r) =>
                     `<span>${r.name ? esc(r.name) + ' → ' : ''}<strong>${esc(r.flock)}</strong> <em>${esc(r.size)}/${esc(r.color)}</em></span>`,
                 )
                 .join('')}
             </div>
           </div>`
        : ''
    }

    <div class="ps-block">
      <div class="ps-lbl">Liste détaillée</div>
      <table class="lst">
        <thead><tr><th>#</th><th>Nom / réf.</th><th>Taille</th><th>Couleur</th><th>Floquage</th><th class="num">Qté</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (r, i) =>
                `<tr><td>${i + 1}</td><td>${esc(r.name || '—')}</td><td>${esc(r.size || '')}</td><td>${colorCell(r.color || '')}</td><td>${r.flock ? esc(r.flock) : '—'}</td><td class="num">${esc(r.qty || 1)}</td></tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>

    <footer class="ps-foot">
      <span>Custom Textile — commande de groupe</span>
      <span class="mono">Réf. ${esc(ref)}</span>
    </footer>
  </div>
</body></html>`;
}

/** Tableau croisé couleur × taille pour la fiche (classe .agg). */
function groupSheetAggHtml(rows: any[]): string {
  const agg = groupAggregate(rows);
  if (!agg.matrix.length) return '<p class="ps-none">Aucune ligne.</p>';
  const head =
    `<tr><th>Couleur</th>${agg.sizes.map((s) => `<th>${esc(s)}</th>`).join('')}<th>Total</th></tr>`;
  const body = agg.matrix
    .map(
      (m) =>
        `<tr><td>${colorCell(m.color)}</td>${agg.sizes
          .map((s) => `<td>${m.counts[s] || '·'}</td>`)
          .join('')}<td class="tot">${m.total}</td></tr>`,
    )
    .join('');
  const foot =
    `<tr><td>Total</td>${agg.sizes.map((s) => `<td class="tot">${agg.colTotals[s] || 0}</td>`).join('')}<td class="tot">${agg.grandTotal}</td></tr>`;
  return `<table class="agg"><thead>${head}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table>`;
}

/** Filtres actifs, tels que reçus en query string. */
export interface DashboardFilters {
  period: string;
  payment: string;
  production: string;
  sort: string;
}

/** Périodes proposées dans la barre de filtres. */
const PERIODS: Array<[string, string]> = [
  ['all', 'Toute la période'],
  ['7d', '7 derniers jours'],
  ['30d', '30 derniers jours'],
  ['month', 'Ce mois-ci'],
  // Périodes CLOSES : seul moyen d'exporter un mois ou une année terminés.
  ['prev_month', 'Mois précédent'],
  ['quarter', 'Ce trimestre'],
  ['year', 'Cette année'],
  ['prev_year', 'Année précédente'],
];
const SORTS: Array<[string, string]> = [
  ['date_desc', 'Plus récentes'],
  ['date_asc', 'Plus anciennes'],
  ['amount_desc', 'Montant décroissant'],
  ['amount_asc', 'Montant croissant'],
];

/** <select> d'une barre de filtres. */
/**
 * Menu déroulant PERSONNALISÉ (div), pas un <select> natif.
 *
 * Le menu natif est dessiné par le système par-dessus la page : sa largeur et
 * son placement échappent totalement au CSS, et il débordait de l'écran sur
 * mobile. Ici tout est rendu dans la page, donc maîtrisé.
 *
 * @param name    clé de filtre (period, sort…) ; '' = filtre client (pas d'URL)
 * @param options [valeur, libellé]
 * @param current valeur sélectionnée
 * @param opts    onPick : fonction JS appelée à la sélection (filtres client)
 */
function selectFilter(
  name: string,
  options: Array<[string, string]>,
  current: string,
  /* icone : SVG affiché seul dans le déclencheur ; le libellé courant passe en
     infobulle et reste lu par les lecteurs d'écran. */
  opts: { id?: string; onPick?: string; label?: string; icone?: string } = {},
): string {
  const sel = options.find(([v]) => v === current) || options[0];
  if (opts.icone) {
    const titre = esc(`${opts.label || ''} : ${sel[1]}`);
    const itemsIcone = options
      .map(
        ([v, l]) =>
          `<button type="button" class="dd-item${v === current ? ' on' : ''}"
             role="option" aria-selected="${v === current}"
             data-value="${esc(v)}" onclick="ddPick(this)">${esc(l)}</button>`,
      )
      .join('');
    return `<div class="dd dd-icone"${opts.id ? ` id="${opts.id}"` : ''} data-name="${esc(name)}" data-value="${esc(sel[0])}" data-onpick="${esc(opts.onPick || 'applyFilters')}" aria-label="${esc(opts.label || '')}">
    <button type="button" class="dd-btn" onclick="ddToggle(this)" aria-haspopup="listbox" aria-expanded="false" title="${titre}">
      ${opts.icone}<span class="dd-txt sr-only">${esc(sel[1])}</span>
    </button>
    <div class="dd-menu" role="listbox">${itemsIcone}</div>
  </div>`;
  }
  const id = opts.id ? ` id="${opts.id}"` : '';
  const onPick = opts.onPick || 'applyFilters';
  const aria = opts.label ? ` aria-label="${esc(opts.label)}"` : '';

  const items = options
    .map(
      ([v, l]) =>
        `<button type="button" class="dd-item${v === current ? ' on' : ''}"
           role="option" aria-selected="${v === current}"
           data-value="${esc(v)}" onclick="ddPick(this)">${esc(l)}</button>`,
    )
    .join('');

  return `<div class="dd"${id} data-name="${esc(name)}" data-value="${esc(sel[0])}" data-onpick="${esc(onPick)}"${aria}>
    <button type="button" class="dd-btn" onclick="ddToggle(this)" aria-haspopup="listbox" aria-expanded="false">
      <span class="dd-txt">${esc(sel[1])}</span>
      <svg class="dd-caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    <div class="dd-menu" role="listbox">${items}</div>
  </div>`;
}

export function dashboardPage(
  orders: Order[],
  quotes: Quote[],
  designs: Design[],
  frontendUrl: string,
  shopDomain = '',
  extra: {
    filters?: DashboardFilters;
    /** Admin connecté : seul l'owner voit la gestion des comptes. */
    me?: { id: string; email: string; role: 'owner' | 'admin' };
    /** TOUS les devis, payés compris.  n'en contient que les non-payés
        (ils deviennent des commandes) : il faut cette liste complète pour
        rattacher une commande à son devis d'origine. */
    allQuotes?: Quote[];
    /** Nonce CSP de la requête : autorise les blocs inline de CETTE réponse. */
    nonce?: string;
    /** Plafonds appliqués aux listes : sert à signaler une troncature. */
    limits?: { orders: number; quotes: number };
    /** Prix catalogue TTC : pré-remplissent la fenêtre de chiffrage. */
    pricing?: PricingPayload;
    /** Compteurs de /api/admin/status au moment du rendu : référence de
        l'auto-rafraîchissement (même mesure que le sondage). */
    etat?: { orders: number; quotes: number; designs: number; newOrders: number; newQuotes: number };
  } = {},
): string {
  const nonce = extra.nonce || '';
  const me = extra.me;
  const isOwner = me?.role === 'owner';

  /* Liste servie « pleine à ras bord » = très probablement tronquée. Le CSV
     avertissait déjà de ce plafond, mais le dashboard, lui, se taisait : au-delà
     de 300 commandes, les suivantes n'existaient tout simplement plus pour
     l'opérateur, et le pagineur affichait un total rassurant mais faux. */
  const truncated: string[] = [];
  if (extra.limits) {
    if (orders.length >= extra.limits.orders) {
      truncated.push(`les ${extra.limits.orders} commandes les plus récentes`);
    }
    if (quotes.length >= extra.limits.quotes) {
      truncated.push(`les ${extra.limits.quotes} devis les plus récents`);
    }
  }
  const f: DashboardFilters = extra.filters || {
    period: 'all',
    payment: 'all',
    production: 'all',
    sort: 'date_desc',
  };
  const filtered =
    f.period !== 'all' || f.payment !== 'all' || f.production !== 'all';

  // Notifications : éléments jamais ouverts par l'équipe.
  const newOrders = orders.filter((o) => !o.seen);
  const newQuotes = quotes.filter((q) => !q.seen);
  const nbNew = newOrders.length + newQuotes.length;
  const seenPayload = JSON.stringify({
    orders: newOrders.map((o) => String(o.shopifyOrderId)),
    quotes: newQuotes.map((q) => q.id),
  });

  // Contenu du panneau de notifications : les plus récentes d'abord.
  type Notif = { at: Date | null; html: string };
  const notifs: Notif[] = [
    ...newOrders.map((o) => ({
      at: o.shopifyCreatedAt,
      html: `<a class="notif" onclick="gotoCard('orders','card-${esc(o.shopifyOrderId)}')">
        <span class="notif-ico order">📦</span>
        <span class="notif-txt">
          <b>Nouvelle commande ${esc(o.orderNumber || '#' + o.shopifyOrderId)}</b>
          <small>${esc(o.customerName || 'Client')} · ${money(o.totalPrice)}</small>
        </span>
        <span class="notif-when mono">${fdate(o.shopifyCreatedAt)}</span>
      </a>`,
    })),
    ...newQuotes.map((q) => {
      const d: any = q.quoteData || {};
      const c = d.customer || {};
      const coin = d.coin || {};
      return {
        at: q.createdAt,
        html: `<a class="notif" onclick="gotoCard('quotes','quote-${esc(q.id)}')">
          <span class="notif-ico quote">✉️</span>
          <span class="notif-txt">
            <b>Nouvelle demande de devis</b>
            <small>${esc(c.nom || 'Client')} · ${esc(coin.name || 'Devis')}${coin.qty ? ` · Qté ${esc(coin.qty)}` : ''}</small>
          </span>
          <span class="notif-when mono">${fdate(q.createdAt)}</span>
        </a>`,
      };
    }),
  ].sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime());

  const notifList = notifs.length
    ? notifs.map((n) => n.html).join('')
    : `<div class="notif-empty">
         <div class="ico">✓</div>
         <p>Rien de nouveau.</p>
         <small>Les commandes et devis arrivés depuis votre dernière visite s'afficheront ici.</small>
       </div>`;

  /* Index devis payé -> commande. La liste des personnes d'une commande de
     groupe vit dans le devis (quoteData.group) : cet index permet de l'afficher
     directement sur la carte commande, sans requête ni recherche à la main.
     NB : les devis payés sont exclus de la liste servie au dashboard
     (getQuotes includePaid=false), on interroge donc allQuotes. */
  const quoteByPaidOrder = new Map<string, Quote>();
  /* Second index, par UUID de devis : il sert la colonne `Order.quoteId`,
     renseignée à l'enregistrement de la commande depuis la propriété
     « Référence devis ».

     Les deux index coexistent à dessein. Celui par UUID est le chemin direct,
     disponible dès l'arrivée de la commande. Celui par paidOrderId dépend de
     la synchro périodique des devis, mais il couvre TOUT L'HISTORIQUE, dont
     les commandes enregistrées avant l'ajout de la colonne : le retirer
     ferait disparaître la liste des personnes sur les anciennes commandes de
     groupe. */
  const quoteById = new Map<string, Quote>();
  (extra.allQuotes || quotes).forEach((q) => {
    if (q.paidOrderId) quoteByPaidOrder.set(String(q.paidOrderId), q);
    if (q.id) quoteById.set(String(q.id), q);
  });

  /** Devis d'une commande : lien direct d'abord, repli sur l'index historique. */
  const devisDeLaCommande = (o: Order): Quote | undefined =>
    (o.quoteId ? quoteById.get(String(o.quoteId)) : undefined) ||
    quoteByPaidOrder.get(String(o.shopifyOrderId));

  /* Commande MANUELLE pas encore payée (facture envoyée, en attente) : son
     montant n'est qu'une promesse, il n'entre pas dans le chiffre d'affaires.
     Une fois payée, elle est remplacée par la commande Shopify, qui compte. */
  const revenue = orders.reduce(
    (s, o) =>
      estCommandeManuelle(o.shopifyOrderId) && o.financialStatus !== 'paid'
        ? s
        : s + (parseFloat(String(o.totalPrice || '')) || 0),
    0,
  );
  const isGroupQuote = (q: Quote): boolean => {
    const d: any = q.quoteData || {};
    return d.group !== null && d.group !== undefined;
  };
  // Les devis payés sont exclus en amont (AdminService.getQuotes, includePaid
  // = false) : devenus des commandes, ils vivent désormais dans l'onglet
  // Commandes. Tout ce qui arrive ici est donc « à traiter ».
  const nbOpen = quotes.length;
  // Commandes de groupe : comptage séparé pour affichage distinct.
  const nbGroup = quotes.filter(isGroupQuote).length;
  // Commandes : comptage par étape de production (pour les filtres).
  const prodCounts: Record<string, number> = {};
  orders.forEach((o) => {
    const k = o.productionStatus || 'to_produce';
    prodCounts[k] = (prodCounts[k] || 0) + 1;
  });
  // Commandes de groupe (flux panier) : au moins une ligne porte « Liste ».
  const orderIsGroup = (o: Order): boolean => {
    const items = Array.isArray(o.lineItems) ? o.lineItems : [];
    return items.some((li: any) => {
      const props = Array.isArray(li?.properties) ? li.properties : [];
      return props.some((p: any) => String(p.name).toLowerCase() === 'liste' && p.value);
    });
  };
  const nbOrderGroup = orders.filter(orderIsGroup).length;
  const nbManuelles = orders.filter((o) => estCommandeManuelle(o.shopifyOrderId)).length;
  // Commandes par famille d'article (une commande mixte compte dans chacune).
  const articleCounts: Record<string, number> = {};
  orders.forEach((o) => {
    for (const fam of famillesDeCommande(o.lineItems)) articleCounts[fam] = (articleCounts[fam] || 0) + 1;
  });
  // Commandes encore à fabriquer (indicateur du bandeau de stats).
  const nbToMake = orders.filter(
    (o) => (o.productionStatus || 'to_produce') !== 'shipped',
  ).length;
  const emptyOrders = `<div class="empty-state"><div class="ico">📦</div><p>Aucune commande pour l'instant.</p><small>Les commandes payées s'afficheront ici automatiquement.</small></div>`;
  const emptyQuotes = `<div class="empty-state"><div class="ico">✉️</div><p>Aucune demande de devis.</p></div>`;
  const emptyDesigns = `<div class="empty-state"><div class="ico">🎨</div><p>Aucun design sauvegardé.</p></div>`;

  return shell(`
  <div class="topbar">
    <div class="brand">
      <!-- Même vêtement que sur l'écran de connexion et dans le configurateur :
           une seule marque pour tout l'atelier. -->
      <div class="brand-mark">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
             stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9 3 4 5.5 5.5 10 7 9.5V21h10V9.5L18.5 10 20 5.5 15 3"/>
          <path d="M9 3a3 3 0 0 0 6 0"/>
        </svg>
      </div>
      <div class="brand-txt"><b>Administration</b><span>Configurateur Massacre</span></div>
    </div>
    <div class="topbar-actions">
      <div class="bell-wrap">
        <button class="theme-btn" id="bell-btn" onclick="toggleNotifs(event)" title="Nouveautés depuis votre dernière visite">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0"/></svg>
          <span class="bell-dot" id="bell-dot"${nbNew ? '' : ' style="display:none"'}>${nbNew || ''}</span>
        </button>
        <div class="notif-pop" id="notif-pop">
          <div class="notif-head">
            <b>Notifications</b>
            ${nbNew ? `<button class="notif-clear" onclick="markSeen()">Tout marquer comme lu</button>` : ''}
          </div>
          <div class="notif-list" id="notif-list">${notifList}</div>
        </div>
      </div>
      <!-- Réglages regroupés : Prix, Paramètres, Admins, Mon compte et Thème
           vivaient côte à côte dans la barre. Cinq boutons pour des actions
           occasionnelles, quand seules la cloche et la sortie servent au
           quotidien. Ils passent sous un seul déclencheur. -->
      <div class="menu-wrap">
        <button class="theme-btn" id="cog-btn" onclick="toggleCog(event)"
                aria-haspopup="true" aria-expanded="false" aria-controls="cog-menu"
                title="Prix, réglages, compte et thème">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="3"/>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
          </svg>
          Paramètres
          <svg class="menu-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <div class="cog-menu" id="cog-menu" role="menu" aria-labelledby="cog-btn">
          <button class="cog-item" role="menuitem" onclick="fromCog(openPricing)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 7a6 6 0 1 0 0 10"/><path d="M6 10h8"/><path d="M6 14h8"/>
            </svg>
            <span><b>Prix</b><small>Tarifs du configurateur</small></span>
          </button>
          <button class="cog-item" role="menuitem" onclick="fromCog(openCa)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>
            </svg>
            <span><b>Chiffre d'affaires</b><small>Par mois ou par jour</small></span>
          </button>
          <button class="cog-item" role="menuitem" onclick="fromCog(openDelais)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>
            </svg>
            <span><b>Délais de production</b><small>Délais affichés aux clients</small></span>
          </button>
          <button class="cog-item" role="menuitem" onclick="fromCog(openMessages)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
            <span><b>Messages</b><small>Personnaliser les e-mails de facturation</small></span>
          </button>
          <button class="cog-item" role="menuitem" onclick="fromCog(reevaluerCommandes)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>
            </svg>
            <span><b>Retrouver des commandes</b><small>Rendre visibles celles qui manquent</small></span>
          </button>
          ${
            isOwner
              ? `<button class="cog-item" role="menuitem" onclick="fromCog(openAdmins)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>
            <span><b>Admins</b><small>Gérer les accès</small></span>
          </button>`
              : ''
          }
          <div class="cog-sep"></div>
          <button class="cog-item" role="menuitem" onclick="fromCog(openSettings)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
            <span><b>Mode maintenance</b><small>Ouvrir ou fermer le configurateur</small></span>
          </button>
          <button class="cog-item" role="menuitem" onclick="fromCog(openAccount)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            <span><b>Mon compte</b><small>${esc(me?.email || 'Changer mon mot de passe')}</small></span>
          </button>
          <button class="cog-item" role="menuitem" onclick="fromCog(toggleTheme)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
            <span><b>Thème</b><small>Basculer clair / sombre</small></span>
          </button>
        </div>
      </div>
      <a class="logout" href="/api/admin/logout" title="Se déconnecter" onclick="return openLogout(event)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>
        Déconnexion
      </a>
    </div>
  </div>

  <div class="wrap">
    <div class="stats">
      ${statCard(nbToMake, 'À fabriquer', ICO_MAKE, 'accent')}
      ${statCard(orders.length, 'Commandes reçues', ICO_BOX, 't-blue')}
      ${(() => {
        /* Abrégé pour tenir dans la carte, exact au survol. */
        const ca = moneyCompact(revenue);
        const bulle = ca.texte === ca.exact ? '' : ca.exact;
        /* Cliquable : ouvre le chiffre d'affaires par mois / par jour. */
        /* Indice VISIBLE en permanence (« Détail par mois › ») : un effet au
           survol seul passe inaperçu, et n'existe pas sur tablette. Placé en
           tête du DOM de .stat-body (colonne inversée) : il s'affiche en bas. */
        return statCard(ca.texte, "Chiffre d'affaires estimé", ICO_EURO, 't-green', bulle)
          .replace(
            '<div class="stat t-green">',
            '<div class="stat t-green stat-clic" role="button" tabindex="0" onclick="openCa()" ' +
              'onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();openCa()}" ' +
              'title="Cliquer pour voir le chiffre d’affaires par mois et par jour" ' +
              'aria-label="Voir le chiffre d’affaires par mois et par jour">',
          )
          .replace(
            '<div class="stat-body">',
            '<div class="stat-body"><span class="stat-lien" aria-hidden="true">Détail par mois ›</span>',
          );
      })()}
      ${statCard(nbOpen, 'Devis à traiter', ICO_QUOTE, 't-violet')}
    </div>

    ${
      truncated.length
        ? `<p class="trunc-note">Cette page affiche ${truncated.join(' et ')}.
           Utilisez les filtres de période, ou l'export CSV, pour atteindre les plus anciens.</p>`
        : ''
    }

    <div class="tabs">
      <!-- Les icônes reprennent celles des cartes de statistiques : le carton
           pour les commandes, le document chiffré pour les devis. Même objet,
           même signe, d'un bout à l'autre du dashboard. -->
      <button class="tab active" data-tab="orders">
        <svg class="tab-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>
        </svg>
        <!-- LES NOUVEAUTÉS, PAS LES TOTAUX.
             Les cartes du dessus annoncent déjà « 14 commandes reçues » : le
             répéter ici n'apprenait rien. Le compteur signale donc ce qu'elles
             ne disent pas — ce qui n'a pas encore été ouvert. Rien de neuf, pas
             de pastille : l'onglet reste sobre. -->
        Commandes${newOrders.length ? ` <span class="count mono has-items" title="${newOrders.length} nouvelle(s) commande(s) non consultée(s)">${newOrders.length}</span>` : ''}
      </button>
      <button class="tab" data-tab="quotes">
        <svg class="tab-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>
        </svg>
        Devis${newQuotes.length ? ` <span class="count mono has-items" title="${newQuotes.length} nouveau(x) devis non consulté(s)">${newQuotes.length}</span>` : ''}
      </button>
      <!-- Onglet « Designs » masqué à la demande. Le panneau #p-designs et tout
           son code restent en place : seul le bouton d'accès est retiré, donc
           il suffit de rétablir cette ligne pour le faire revenir. -->
    </div>

    <div class="toolbar">
      <!-- Ce <form> ne sert qu a ISOLER le champ. Sans lui, le navigateur
           rattache tout champ libre au document entier : voyant les champs mot
           de passe de la modale « Mon compte », il classait la page en ecran de
           connexion et posait l identifiant memorise ici, premier champ texte
           du document.

           Les deux formulaires se referment l un sur l autre : celui de la
           modale retient l autocompletion, celui-ci la refuse.

           onsubmit="return false" : sans lui, Entree rechargerait la page. -->
      <form class="search" autocomplete="off" onsubmit="return false" role="search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <!-- data-lpignore / data-1p-ignore visent LastPass et 1Password, qui
             ont leur propre heuristique et ignorent autocomplete. -->
        <input id="search" type="search" name="q"
               autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
               data-form-type="other" data-lpignore="true" data-1p-ignore="true"
               aria-label="Rechercher une commande, un client, un produit"
               placeholder="Rechercher une commande, un client, un produit…" oninput="filterCards(true)">
      </form>

      <div class="filters" id="filters">
        ${filtered ? `<a class="chip-clear" href="/api/admin">✕ Réinitialiser</a>` : ''}
        <!-- Tri et export : deux boutons icônes accolés (libellé en infobulle
             et pour les lecteurs d'écran). -->
        <div class="outils-icones">
          ${selectFilter('sort', SORTS, f.sort, {
            label: 'Trier',
            icone: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4"/><path d="M17 20V4M13 8l4-4 4 4"/></svg>',
          })}
          <div class="export-wrap">
            <button type="button" class="btn btn-icone" onclick="toggleExport()" title="Exporter (CSV)" aria-label="Exporter (CSV)">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>
            </button>
        <div class="export-menu" id="export-menu">
          <a href="#" onclick="return exportCsv('orders')">Commandes (détaillé)</a>
          <a href="#" onclick="return exportCsv('quotes')">Devis</a>
          <a href="#" onclick="return exportCsv('accounting')">Comptabilité (payées)</a>
          <small>Respecte les filtres ci-contre.</small>
        </div>
          </div>
        </div>
      </div>

      <button type="button" class="btn primary" id="btn-nouvelle-commande" onclick="ouvrirManuelle()"
              title="Saisir une commande reçue par e-mail ou par téléphone (hors boutique)">+ Nouvelle commande</button>
    </div>

    ${
      filtered
        ? `<div class="filter-note">
             Vue filtrée : <strong>${orders.length}</strong> commande(s) et
             <strong>${quotes.length}</strong> devis correspondent.
           </div>`
        : ''
    }

    <div class="panel active" id="p-orders">
      ${
        orders.length
          ? `<div class="subfilters" id="order-filters">
               <!-- Statut de production : filtre CLIENT (pas de rechargement),
                    d'où onPick=filterOrders au lieu du applyFilters par défaut. -->
               ${selectFilter(
                 '',
                 [
                   ['all', `Tous les statuts (${orders.length})`],
                   ...PROD_STEPS.map(
                     (s) =>
                       [s.key, `${s.label} (${prodCounts[s.key] || 0})`] as [
                         string,
                         string,
                       ],
                   ),
                   ['group', `🎯 Commandes de groupe (${nbOrderGroup})`] as [string, string],
                   ['manuelle', `✍ Saisies manuelles (${nbManuelles})`] as [string, string],
                 ],
                 'all',
                 {
                   id: 'order-status',
                   onPick: 'filterOrders',
                   label: 'Filtrer par statut de production',
                 },
               )}
               <!-- Article (patchs, textiles…) : filtre CLIENT, combiné au statut. -->
               ${selectFilter(
                 '',
                 [
                   ['all', `Tous les articles (${orders.length})`],
                   ...FAMILLES_ARTICLES.map(
                     (fam) => [fam.cle, `${fam.libelle} (${articleCounts[fam.cle] || 0})`] as [string, string],
                   ),
                   ...(articleCounts.autre
                     ? [['autre', `Autres (${articleCounts.autre})`] as [string, string]]
                     : []),
                 ],
                 'all',
                 {
                   id: 'order-article',
                   onPick: 'filterArticles',
                   label: 'Filtrer par article',
                 },
               )}
               <!-- Période : filtre serveur, aligné avec le statut. -->
               ${selectFilter('period', PERIODS, f.period, {
                 label: 'Filtrer par période',
               })}
             </div>
             ${orders.map((o) => orderCard(o, devisDeLaCommande(o))).join('')}
             <div class="empty-state" id="orders-none" style="display:none">
               <div class="ico">✓</div><p>Aucune commande dans cette catégorie.</p>
             </div>`
          : emptyOrders
      }
    </div>
    <div class="panel" id="p-quotes">
      ${
        quotes.length
          ? `<div class="subfilters" id="quote-filters">
               <button class="chip-filter active" data-qf="open" onclick="filterQuotes(this)">
                 À traiter <span class="count mono">${nbOpen}</span>
               </button>
               <button class="chip-filter" data-qf="group" onclick="filterQuotes(this)">
                 🎯 Commandes de groupe <span class="count mono">${nbGroup}</span>
               </button>
               <button class="chip-filter" data-qf="all" onclick="filterQuotes(this)">
                 Tous <span class="count mono">${quotes.length}</span>
               </button>
             </div>
             ${quotes.map((q) => quoteCard(q, shopDomain, extra.pricing)).join('')}
             <div class="empty-state" id="quotes-none" style="display:none">
               <div class="ico">✓</div><p>Aucun devis dans cette catégorie.</p>
             </div>`
          : emptyQuotes
      }
    </div>
    <div class="panel" id="p-designs">${designs.length ? designs.map((d) => designCard(d, frontendUrl)).join('') : emptyDesigns}</div>
  </div>

  <div class="lightbox" id="lb" onclick="this.classList.remove('open')"><img id="lb-img" src="" alt="Aperçu agrandi"></div>

  <!-- Modale : chiffrer le devis et envoyer la facture -->
  <div class="modal" id="inv-modal" onclick="if(event.target===this)closeInvoice()">
    <div class="modal-box">
      <h3>Chiffrer et envoyer la facture</h3>
      <p class="sub" id="inv-sub"></p>
      <!-- Chiffrage en cours : repris / enregistré automatiquement, non envoyé. -->
      <p class="inv-encours" id="inv-encours" style="display:none"></p>

      <!-- MULTI-PRODUITS : une ligne de prix par famille.
           Un panier mêlant patchs, coins et textiles partait sur un prix unique
           appliqué à toutes les pièces — un patch à 2 € et un sweatshirt à 40 €
           recevaient le même tarif. Chaque famille a désormais le sien. -->
      <div id="inv-familles-block" style="display:none">
        <label class="lbl" id="inv-familles-lbl">Prix unitaire HT par type de produit</label>
        <div id="inv-familles"></div>
      </div>

      <!-- MONO-PRODUIT : le champ unique d'origine. Conservé tel quel — c'est
           le chemin des devis de patch, de coin, et de TOUS les devis déjà en
           base, qui ne portent pas de familles. -->
      <div class="price-row" id="inv-simple-block">
        <div>
          <label class="lbl" id="inv-price-lbl">Prix unitaire HT (€)</label>
          <input type="number" id="inv-price" min="0.01" step="0.01" placeholder="0,00"
                 oninput="invPrixManuel=true;updateInvoiceTotal()" class="price-input mono">
          <!-- Quantité corrigeable (le client s'est trompé), SOUS le prix
               unitaire : placée à côté, dans la même rangée que le total, elle
               était trop étroite et coupait les nombres (100 lu « 10 »).
               Hors commande de groupe. Le prix du palier suit, sauf s'il a été
               saisi à la main. -->
          <div id="inv-qte-bloc" style="display:none;margin-top:10px">
            <label class="lbl" for="inv-qte">Quantité</label>
            <input type="number" id="inv-qte" min="1" max="100000" step="1"
                   oninput="changerQuantiteSimple()" class="price-input mono">
            <small id="inv-qte-note" class="hint" style="display:block"></small>
          </div>
        </div>
        <div class="price-total">
          <span class="lbl">Total (<span id="inv-qty" class="mono">1</span> unités) <small class="inv-ttc">TTC</small></span>
          <strong id="inv-total" class="mono">—</strong>
        </div>
      </div>

      <!-- Chiffrage assisté pour les commandes de groupe avec flocage. -->
      <div id="inv-flock-block" style="display:none;margin-top:12px;background:var(--raise);border-radius:10px;padding:12px 14px">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <div style="flex:1;min-width:150px">
            <label class="lbl">Prix par flocage HT (€)</label>
            <input type="number" id="inv-flock-price" min="0" step="0.01" placeholder="0,00"
                   oninput="updateInvoiceTotal()" class="price-input mono">
          </div>
          <div class="hint" id="inv-flock-info" style="align-self:flex-end;padding-bottom:10px"></div>
        </div>
        <p class="hint" id="inv-breakdown" style="margin-top:8px"></p>
        <p class="hint" style="margin-top:4px">
          ⚠️ Shopify facture un <strong>prix unitaire × quantité</strong>. Le total ci-dessus
          (base + flocages) est réparti en un prix unitaire moyen — vous pouvez l'ajuster.
        </p>
      </div>

      <!-- AJOUTER UN ARTICLE au devis : libellé libre, prix HT, design
           optionnel (fichier permanent, transmis à la production). Hors
           commande de groupe et hors ancien chiffrage par famille. -->
      <div class="inv-ajout" id="inv-ajout-block" style="display:none">
        <button type="button" class="btn inv-ajout-btn" id="inv-ajout-ouvrir" onclick="ouvrirAjoutArticle()">+ Ajouter un article</button>
        <div class="inv-ajout-form" id="inv-ajout-form" style="display:none">
          <h4>Nouvel article</h4>
          <div class="inv-aj-grille">
            <label>Article<input id="inv-aj-libelle" maxlength="120" placeholder="ex. Patch brodé 8 cm"></label>
            <label>Options <span style="font-weight:500">(facultatif)</span><input id="inv-aj-options" maxlength="300" placeholder="ex. Couleur : noir · Taille : M"></label>
            <label>Quantité<input id="inv-aj-qty" type="number" min="1" max="100000" step="1" value="1"></label>
            <label>Prix unitaire HT (€)<input id="inv-aj-prix" type="number" min="0.01" step="0.01" placeholder="0,00"></label>
          </div>
          <label class="inv-aj-fichier">Design pour la production <span style="font-weight:500">(facultatif — image ou PDF, 10 MB max)</span>
            <input type="file" id="inv-aj-file" accept=".pdf,.jpg,.jpeg,.png,.webp,.gif" onchange="televerserDesignAjout(this)">
          </label>
          <p class="hint" id="inv-aj-statut" style="margin:6px 0 0"></p>
          <div class="inv-aj-actions">
            <button type="button" class="btn" onclick="fermerAjoutArticle()">Annuler</button>
            <button type="button" class="btn primary" id="inv-aj-ok" onclick="validerAjoutArticle()">Ajouter à la facture</button>
          </div>
        </div>
      </div>

      <!-- Message pré-rédigé, REPLIÉ : la fenêtre se concentre sur les prix. -->
      <details class="inv-msg-bloc">
        <summary>Message au client <span>(modifier)</span></summary>
        <textarea id="inv-msg"></textarea>
      </details>

      <!-- Section pièces jointes -->
      <div class="attach-section" style="margin-top:16px">
        <label class="lbl">Pièces jointes <span style="color:var(--muted);font-weight:400">(optionnel, max 5 fichiers)</span></label>
        
        <!-- Zone de drop pour upload -->
        <div id="inv-drop-zone" class="drop-zone" onclick="document.getElementById('inv-file-input').click()"
             ondrop="handleFileDrop(event)" ondragover="handleDragOver(event)" ondragleave="handleDragLeave(event)">
          <div class="drop-content">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" style="color:var(--muted);margin-bottom:8px">
              <path d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"/>
            </svg>
            <p style="margin:0 0 4px;font-size:13px;font-weight:600">Glisser-déposer ou cliquer</p>
            <p style="margin:0;font-size:11px;color:var(--muted)">PDF, DOC, XLS, images (max 10 MB par fichier)</p>
          </div>
          <input type="file" id="inv-file-input" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.webp,.gif" 
                 style="display:none" onchange="handleFileSelect(event)">
        </div>

        <!-- Liste des fichiers sélectionnés -->
        <div id="inv-files-list" class="files-list" style="display:none"></div>
        
        <!-- Status upload -->
        <p id="inv-upload-status" class="hint" style="margin-top:8px;display:none"></p>
      </div>

      <!-- PIED FIXE : le total client, son détail TVA et le bouton d'envoi
           restent visibles pendant qu'on fait défiler les articles. -->
      <div class="inv-pied">
        <div class="inv-grand" id="inv-grand-block" style="display:none">
          <span class="lbl">Total client <small class="inv-ttc">TTC</small></span>
          <strong id="inv-grand" class="mono">—</strong>
        </div>
        <p class="inv-tva" id="inv-tva" style="display:none"></p>
        <p class="inv-retraits" id="inv-retraits" style="display:none"></p>
        <p class="inv-reste" id="inv-reste" style="display:none"></p>
        <div class="modal-actions">
          <button class="btn" onclick="closeInvoice()">Annuler</button>
          <button class="btn primary" id="inv-send" onclick="sendInvoice()">Envoyer la facture</button>
        </div>
        <p class="hint" id="inv-status" style="margin-top:8px"></p>
      </div>
    </div>
  </div>

  <!-- Confirmation : retirer / rétablir un article du devis. Au-dessus de la
       fenêtre de chiffrage (même habillage que la suppression d'une commande
       manuelle). -->
  <div class="modal mn-suppr-modal" id="inv-conf-modal" onclick="if(event.target===this)fermerConfRetrait()">
    <div class="modal-box" style="max-width:440px" role="alertdialog" aria-modal="true" aria-labelledby="inv-conf-titre" aria-describedby="inv-conf-texte">
      <div class="mn-suppr-ico inv-conf-ico" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
      </div>
      <h3 id="inv-conf-titre">Retirer cet article ?</h3>
      <p class="sub" id="inv-conf-texte"></p>
      <div class="modal-actions">
        <button type="button" class="btn" onclick="fermerConfRetrait()">Annuler</button>
        <button type="button" class="btn primary" id="inv-conf-ok" onclick="validerConfRetrait()">Retirer</button>
      </div>
    </div>
  </div>

  <!-- Modale de confirmation (succès / erreur), réutilisable -->
  <div class="alert-modal" id="alert-modal" onclick="if(event.target===this)closeAlert()">
    <div class="alert-box">
      <div class="alert-ico" id="alert-ico"></div>
      <h4 id="alert-title">Enregistré</h4>
      <!-- pre-line : le texte est pose via textContent (jamais innerHTML, pour
           ne pas exposer une injection depuis un message serveur), or un saut
           de ligne y serait sinon replie. Le compte a rebours de deconnexion
           apres changement de mot de passe occupe ainsi sa propre ligne. -->
      <p id="alert-text" style="white-space:pre-line"></p>
      <button class="btn primary" onclick="closeAlert()">OK</button>
    </div>
  </div>

  <!-- Modale : mon compte (changement de mot de passe) -->
  <div class="modal" id="acc-modal" onclick="if(event.target===this)closeAccount()">
    <div class="modal-box" style="max-width:420px">
      <h3>Mon compte</h3>
      <p class="sub">${esc(me?.email || '')}</p>

      <!-- Ce <form> ne soumet rien : les boutons appellent saveOwnPassword() en
           JS. Il delimite le CONTEXTE pour le navigateur.

           Sans lui, Chrome voyait un champ current-password hors formulaire,
           en deduisait un ecran de connexion, et cherchait dans TOUT le
           document ou poser l identifiant memorise. Il tombait sur le champ de
           recherche du tableau de bord, seul champ texte avant celui-ci.

           onsubmit="return false" est indispensable : sans lui, Entree dans un
           champ rechargerait la page. -->
      <form class="set-block" autocomplete="off" onsubmit="return false">
        <!-- Champ d identifiant, cache mais PRESENT. Contre-intuitif et
             pourtant necessaire : prive de cible, Chrome en invente une ;
             pourvu d une, il s y tient. C est la methode recommandee pour un
             formulaire de changement de mot de passe. -->
        <input type="text" name="username" autocomplete="username"
               value="${esc(me?.email || '')}" readonly tabindex="-1"
               aria-hidden="true" style="display:none">

        <label class="lbl" for="acc-cur">Mot de passe actuel</label>
        <input type="password" id="acc-cur" name="current-password" class="price-input"
               autocomplete="current-password" style="width:100%;text-align:left">

        <!-- minlength double le controle JS de saveOwnPassword() : le
             navigateur signale la saisie trop courte des la frappe, sans
             attendre le clic. Les deux restent necessaires : la soumission
             etant neutralisee, cet attribut ne bloque rien, et le JS seul ne
             previent qu apres coup. Le serveur revalide de toute facon
             (admin-auth.service.ts:475). -->
        <label class="lbl" style="margin-top:12px" for="acc-new">Nouveau mot de passe</label>
        <input type="password" id="acc-new" name="new-password" class="price-input"
               autocomplete="new-password" minlength="8" required
               style="width:100%;text-align:left">
        <p class="hint">8 caractères minimum.</p>

        <label class="lbl" style="margin-top:12px" for="acc-new2">Confirmer le nouveau mot de passe</label>
        <input type="password" id="acc-new2" name="confirm-password" class="price-input"
               autocomplete="new-password" minlength="8" required
               style="width:100%;text-align:left">
      </form>

      <div class="modal-actions">
        <button class="btn" onclick="closeAccount()">Annuler</button>
        <button class="btn primary" id="acc-save" onclick="saveOwnPassword()">Changer</button>
      </div>
    </div>
  </div>

  <!-- Modale : prix du configurateur -->
  <div class="modal" id="price-modal" onclick="if(event.target===this)closePricing()">
    <div class="modal-box" style="max-width:620px">
      <h3>Prix du configurateur</h3>
      <!-- TTC, et non HT : ces prix sont servis TELS QUELS au configurateur,
           qui les affiche « Taxes incluses » d'un bout à l'autre du parcours,
           et la boutique est réglée en prix taxe comprise. Le libellé « HT »
           qui figurait ici désignait donc les mêmes nombres sous un régime
           inverse : un administrateur saisissant un tarif s'est trompé de
           20 % tant que cette mention est restée. -->
      <p class="sub">Prix unitaires TTC et tarifs dégressifs par quantité.</p>

      <div class="set-block">
        <div id="price-list"><p class="hint">Chargement…</p></div>
        <p class="hint" style="margin-top:12px">
          Le prix d'un textile s'applique à <strong>toutes ses couleurs et
          tailles</strong> : un seul prix par article.
        </p>
        <p class="hint" style="margin-top:6px">
          <strong>Tarifs dégressifs</strong> : chaque palier indique la quantité
          minimale et le prix unitaire appliqué à partir de celle-ci. Le premier
          palier devrait commencer à 1 pour couvrir les petites commandes.
        </p>
        <p class="hint" style="margin-top:6px">
          À l'enregistrement, le prix de base est aussi mis à jour dans Shopify.
          Les remises par quantité restent à créer côté Shopify
          (« réductions automatiques ») pour être <em>facturées</em> : ici, elles
          pilotent l'affichage du configurateur. Les <strong>Coins</strong>
          passent par un devis chiffré à la main, leur prix n'est qu'indicatif.
        </p>
      </div>

      <div class="modal-actions">
        <button class="btn" onclick="closePricing()">Annuler</button>
        <button class="btn primary" id="price-save" onclick="savePricing()">Enregistrer</button>
      </div>
      <p class="hint" id="price-status" style="margin-top:12px"></p>
    </div>
  </div>

  <!-- Modale : chiffre d'affaires par mois ou par jour -->
  <div class="modal" id="ca-modal" onclick="if(event.target===this)closeCa()">
    <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="ca-titre">
      <div class="ca-tete">
        <h3 id="ca-titre">Chiffre d'affaires</h3>
        <div class="ca-vues" role="group" aria-label="Affichage">
          <button type="button" id="ca-vue-mois" class="on" onclick="caVue('mois')">Par mois</button>
          <button type="button" id="ca-vue-jour" onclick="caVue('jour')">Par jour</button>
        </div>
      </div>
      <div class="ca-outils">
        <button type="button" class="ca-retour" id="ca-retour" style="display:none" onclick="caVue('mois')">← Retour à l'année</button>
        <select id="ca-periode" aria-label="Période" onchange="caChoix(this.value)"></select>
        <a class="btn" id="ca-csv" href="#" download>Exporter (CSV)</a>
      </div>
      <div class="ca-resume" id="ca-resume"></div>
      <div class="ca-graph" id="ca-graph"></div>
      <div class="ca-axe" id="ca-axe"></div>
      <div class="ca-scroll"><table class="ca-table" id="ca-table"></table></div>
      <p class="hint ca-note">Montants TTC des commandes du configurateur (commandes manuelles non payées exclues), remboursements non déduits. Dates en heure de Paris.</p>
      <div class="dl-actions"><button class="btn" onclick="closeCa()">Fermer</button></div>
    </div>
  </div>

  <!-- Modale : délais de production (affichés par le configurateur) -->
  <div class="modal" id="delais-modal" onclick="if(event.target===this)closeDelais()">
    <div class="modal-box">
      <h3>Délais de production</h3>
      <p class="sub">Délais annoncés aux clients dans le configurateur, le panier et le récapitulatif.
        Les changements s'appliquent sur le site dès l'enregistrement.</p>
      <div class="dl-scroll">
        <div id="delais-list"><p class="hint">Chargement…</p></div>
        <p class="hint" style="margin-top:14px">
          Pour une commande de plusieurs articles, le client voit le délai le plus long.
        </p>
      </div>
      <p class="hint" id="delais-status" style="margin:10px 0 0"></p>
      <div class="dl-actions">
        <button class="btn" onclick="closeDelais()">Annuler</button>
        <button class="btn primary" id="delais-save" onclick="saveDelais()">Enregistrer</button>
      </div>
    </div>
  </div>

  <!-- Modale : réglages de l'atelier -->
  <div class="modal" id="set-modal" onclick="if(event.target===this)closeSettings()">
    <div class="modal-box" style="max-width:540px">
      <div class="mnt-head">
        <div class="mnt-head-ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
        </div>
        <div class="mnt-head-txt">
          <h3>Mode maintenance</h3>
          <p>Contrôlez la disponibilité de votre configurateur.</p>
        </div>
        <button class="mnt-close" type="button" onclick="closeSettings()" aria-label="Fermer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>

      <!-- Bandeau d'état : reflète ce qui est ENREGISTRÉ au chargement, puis
           suit l'interrupteur pour montrer ce que l'enregistrement produira. -->
      <div class="mnt-state" id="mnt-state" data-on="0">
        <div class="mnt-state-ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
               stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </div>
        <div class="mnt-state-txt">
          <strong id="mnt-state-title">Configurateur actuellement ouvert</strong>
          <span id="mnt-state-desc">Les clients peuvent personnaliser et commander normalement.</span>
        </div>
      </div>

      <div class="mnt-row">
        <div class="mnt-row-txt">
          <strong>Mode maintenance</strong>
          <span id="mnt-row-desc">Le configurateur est accessible aux clients.</span>
        </div>
        <label class="switch">
          <input type="checkbox" id="set-maintenance" aria-describedby="mnt-row-desc">
        </label>
      </div>

      <div class="mnt-warn" id="mnt-warn">
        <div class="mnt-warn-ico" aria-hidden="true">!</div>
        <div class="mnt-warn-txt">
          <strong>Attention</strong>
          <span>
            Les visiteurs verront un écran d'attente à la place du
            configurateur, et <strong>aucune personnalisation ne pourra être
            commandée</strong>. Le reste de la boutique continue de
            fonctionner : catalogue, panier et règlement des commandes déjà
            composées. Les clients déjà sur la page basculent en moins d'une
            minute, sans recharger. Pour y travailler malgré la fermeture,
            ajoutez <code>?apercu=1</code> à l'adresse de la page.
          </span>
        </div>
      </div>

      <div class="modal-actions">
        <button class="btn" onclick="closeSettings()">Annuler</button>
        <button class="btn primary" id="set-save" onclick="saveSettingsModal()">Enregistrer</button>
      </div>
      <p class="hint" id="set-status" style="margin-top:12px"></p>
    </div>
  </div>

  <!-- Modale : messages envoyés aux clients.
       UNE seule modale, là où trois s'empilaient (liste, édition, aperçu). Le
       texte s'édite sur place et l'aperçu vit sous le champ : plus de couches,
       plus d'allers-retours.

       Un seul modèle par type, parce que c'est tout ce que le système sait
       consommer — getDefaultTemplate() ne lit jamais que celui marqué par
       défaut. Créer, dupliquer ou désactiver d'autres modèles ne faisait
       qu'administrer des textes qui ne partiraient jamais. -->
  <div class="modal" id="msg-modal" onclick="if(event.target===this)closeMessages()">
    <div class="modal-box" style="width:min(94vw,640px)">
      <h3>Messages clients</h3>
      <p class="sub">Le texte envoyé avec vos devis et vos relances.</p>

      <!-- Pas de data-tab : cet attribut est réservé aux onglets de la barre
           principale, dont le gestionnaire global cherche un panneau associé. -->
      <div class="tabs" style="margin-top:4px">
        <button class="tab active" id="tab-invoice"
                onclick="switchMessageType('invoice')">Devis</button>
        <button class="tab" id="tab-reminder"
                onclick="switchMessageType('reminder')">Relance</button>
      </div>

      <div class="set-block">
        <label class="lbl" for="msg-content" id="msg-label">Message envoyé avec le devis</label>
        <textarea id="msg-content" class="msg-editor" spellcheck="true"
                  oninput="majApercu()"
                  placeholder="Bonjour {nom}, ..."></textarea>

        <!-- Jetons CLIQUABLES : un clic les insère au curseur. C'est le gain de
             temps réel — auparavant il fallait les recopier depuis une légende. -->
        <div class="msg-vars" id="msg-vars">
          <button type="button" class="msg-var" onclick="insertVar('{nom}')"
                  title="Nom du client">{nom}</button>
          <button type="button" class="msg-var" onclick="insertVar('{produit}')"
                  title="Nom du produit">{produit}</button>
          <button type="button" class="msg-var" onclick="insertVar('{quantite}')"
                  title="Quantité commandée">{quantite}</button>
          <button type="button" class="msg-var" onclick="insertVar('{total}')"
                  title="Montant total">{total}</button>
          <button type="button" class="msg-var" onclick="insertVar('{entreprise}')"
                  title="Entreprise du client">{entreprise}</button>
        </div>

        <!-- Aperçu sous le champ, mis à jour à la frappe : les valeurs
             d'exemple sont connues du navigateur, aucune requête n'est utile. -->
        <div class="msg-preview-lbl lbl">Aperçu</div>
        <div class="msg-preview" id="msg-preview"></div>
      </div>

      <div class="modal-actions">
        <button class="btn" onclick="closeMessages()">Fermer</button>
        <button class="btn primary" id="msg-save" onclick="saveMessage()">Enregistrer</button>
      </div>
      <p class="hint" id="msg-status" style="margin-top:12px"></p>
    </div>
  </div>

  ${
    isOwner
      ? `
  <!-- Modale : gestion des administrateurs (owner uniquement) -->
  <div class="modal" id="adm-modal" onclick="if(event.target===this)closeAdmins()">
    <div class="modal-box" style="max-width:560px">
      <h3>Administrateurs</h3>
      <p class="sub">Invitez votre équipe et gérez les accès au dashboard.</p>

      <div class="set-block">
        <label class="lbl">Inviter un administrateur</label>
        <div class="mail-row">
          <!-- autocomplete="off" : sans lui, le navigateur propose ici
               l adresse de l admin connecte, alors qu on invite un collegue. -->
          <input type="email" id="adm-email" class="price-input" autocomplete="off"
                 data-lpignore="true" data-1p-ignore="true"
                 placeholder="collegue@exemple.com">
          <button class="btn primary" id="adm-add" onclick="inviteAdmin()">Générer le mot de passe</button>
        </div>
        <p class="hint">
          Un mot de passe de 8 caractères est généré automatiquement. Il ne s'affiche
          qu'une seule fois : partagez-le aussitôt.
        </p>
        <p class="hint" id="adm-status"></p>

        <!-- Identifiants fraîchement générés + partage -->
        <div id="adm-cred" class="adm-cred-box" style="display:none">
          <div class="lbl" style="margin-bottom:8px">Identifiants à transmettre</div>
          <div class="mono" id="adm-cred-txt"></div>
          <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
            <button class="btn primary" onclick="shareCreds()">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>
              Partager
            </button>
            <button class="btn" onclick="copyCreds()">Copier</button>
          </div>
          <p class="hint" id="adm-share-hint" style="margin-top:8px"></p>
        </div>
      </div>

      <div class="set-block">
        <label class="lbl">Comptes existants <span id="adm-count" class="opt"></span></label>
        <div id="adm-list" style="margin-top:10px">
          <p class="hint">Chargement…</p>
        </div>
      </div>

      <div class="modal-actions">
        <button class="btn" onclick="closeAdmins()">Fermer</button>
      </div>
    </div>
  </div>`
      : ''
  }

  <!-- Modale : expédier (répercuté dans Shopify, e-mail envoyé au client) -->
  <div class="modal" id="ship-modal" onclick="if(event.target===this)closeShip()">
    <div class="modal-box">
      <h3>Marquer comme expédiée</h3>
      <p class="sub" id="ship-sub">
        La commande sera marquée comme traitée dans Shopify, et
        <strong>le client recevra son e-mail d'expédition</strong>. Cette action
        n'est pas réversible depuis ce tableau de bord.
      </p>

      <label class="lbl" style="margin-top:16px">Numéro de suivi <span class="opt">(facultatif)</span></label>
      <input type="text" id="ship-num" class="price-input mono" placeholder="Ex. 6A123456789">

      <label class="lbl" style="margin-top:12px">Transporteur <span class="opt">(facultatif)</span></label>
      <input type="text" id="ship-carrier" class="price-input" placeholder="Ex. Colissimo, DHL, Chronopost">
      <p class="hint">S'ils sont renseignés, Shopify les inclut dans l'e-mail au client.</p>

      <div class="modal-actions">
        <button class="btn" onclick="closeShip()">Annuler</button>
        <button class="btn primary" id="ship-go" onclick="confirmShip()">Expédier et prévenir le client</button>
      </div>
      <p class="hint" id="ship-status" style="margin-top:12px"></p>
    </div>
  </div>

  <!-- Modale : commande MANUELLE (reçue par e-mail, hors boutique), en trois
       étapes : 1. client, 2. articles & design, 3. paiement. Rien n'est
       enregistré avant la dernière étape : la commande est alors créée (ou
       mise à jour), puis les fichiers déposés lui sont joints.
       Dashboard seulement : rien n'est créé sur Shopify.
       autocomplete="off" : voir le formulaire de recherche. -->
  <!-- « + Nouvelle commande » FLOTTANT : apparaît en bas à droite dès que le
       bouton de la barre d'outils sort de l'écran (défilement de la liste). -->
  <button type="button" class="fab-commande" id="fab-nouvelle-commande" onclick="ouvrirManuelle()"
          aria-hidden="true" tabindex="-1" title="Saisir une commande reçue par e-mail ou par téléphone">
    <span class="fab-plus" aria-hidden="true">+</span><span>Nouvelle commande</span>
  </button>

  <div class="modal" id="manuelle-modal" onclick="if(event.target===this)fermerManuelle()">
    <form class="modal-box mn-box" autocomplete="off" onsubmit="return false" aria-labelledby="mn-titre">
      <div class="mn-tete">
        <h3 id="mn-titre">Nouvelle commande</h3>
        <p class="sub">Commande <strong>déjà payée</strong> (virement, chèque, bon de commande…), reçue par e-mail ou par téléphone.
          Elle est enregistrée dans ce tableau de bord uniquement : <strong>rien n'est créé sur Shopify</strong> et aucun e-mail n'est envoyé au client.</p>
        <div class="mn-etapes" role="tablist">
          <button type="button" class="mn-etape on" id="mn-etape-1" role="tab" onclick="mnCliquerEtape(1)">
            <span class="num">1</span><span>Client<small>Coordonnées, livraison</small></span>
          </button>
          <button type="button" class="mn-etape" id="mn-etape-2" role="tab" onclick="mnCliquerEtape(2)">
            <span class="num">2</span><span>Articles &amp; design<small>Articles, maquettes, logos, assets</small></span>
          </button>
          <button type="button" class="mn-etape" id="mn-etape-3" role="tab" onclick="mnCliquerEtape(3)">
            <span class="num">3</span><span>Paiement<small>Montant, statut, note</small></span>
          </button>
        </div>
      </div>

      <div class="mn-corps" id="mn-corps">
        <!-- ── Étape 1 : client ── -->
        <div class="mn-page" id="mn-page-1">
          <p class="mn-legende"><span class="req">*</span> Champ obligatoire</p>
          <section class="mn-carte">
            <div class="mn-carte-titre">
              <span class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg></span>
              <span><b>Client</b><small>Le nom est obligatoire</small></span>
            </div>
            <div class="mn-grille">
              <div class="mn-champ"><label for="mn-nom">Nom du contact <span class="req" aria-hidden="true">*</span></label><input id="mn-nom" aria-required="true" class="mn-input" maxlength="120" placeholder="Ex. Julien Lucas"></div>
              <div class="mn-champ"><label for="mn-email">E-mail <span class="opt">(facultatif)</span></label><input id="mn-email" type="email" class="mn-input" maxlength="200" placeholder="nom@exemple.fr"></div>
              <div class="mn-champ"><label for="mn-tel">Téléphone <span class="opt">(facultatif)</span></label><input id="mn-tel" type="tel" class="mn-input" maxlength="40" placeholder="06 12 34 56 78"></div>
            </div>
          </section>

          <section class="mn-carte">
            <div class="mn-carte-titre">
              <span class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg></span>
              <span><b>Livraison</b><small>Facultatif : laissez vide pour un retrait sur place</small></span>
            </div>
            <div class="mn-grille">
              <div class="mn-champ plein"><label for="mn-adr1">Adresse</label><input id="mn-adr1" class="mn-input" maxlength="200" placeholder="N° et rue"></div>
            </div>
            <div class="mn-grille trois" style="margin-top:12px">
              <div class="mn-champ"><label for="mn-cp">Code postal</label><input id="mn-cp" class="mn-input" maxlength="20" inputmode="numeric"></div>
              <div class="mn-champ"><label for="mn-ville">Ville</label><input id="mn-ville" class="mn-input" maxlength="100"></div>
              <div class="mn-champ"><label for="mn-pays">Pays</label><input id="mn-pays" class="mn-input" maxlength="60"></div>
            </div>
          </section>
        </div>

        <!-- ── Étape 2 : articles & design ── -->
        <div class="mn-page" id="mn-page-2" hidden>
          <p class="mn-legende"><span class="req">*</span> Champ obligatoire</p>

          <!-- Section repliable 1 : articles, quantités, détails, designs. -->
          <details class="mn-pli" id="mn-pli-articles" open>
            <summary>
              <span class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg></span>
              <span class="mn-pli-titre"><b>Articles &amp; designs</b><small>Article, quantité, détails et design de chaque article</small></span>
              <span class="mn-pli-chevron" aria-hidden="true">▾</span>
            </summary>
            <div class="mn-pli-corps">
              <!-- Catalogue FERMÉ (commandes-manuelles.ts) : lu par le JS, qui
                   construit le menu de chaque article. -->
              <div id="mn-articles" data-catalogue="${esc(JSON.stringify(CATALOGUE_MANUEL))}"
                   data-textiles="${esc(JSON.stringify(ARTICLES_TEXTILES))}"></div>
              <button type="button" class="btn mn-ajout" onclick="ajouterArticleManuel()">+ Ajouter un article</button>
            </div>
          </details>

          <!-- Section repliable 2 : textes à marquer (si oui) et logos. -->
          <details class="mn-pli" id="mn-pli-tl">
            <summary>
              <span class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/></svg></span>
              <span class="mn-pli-titre"><b>Textes &amp; logos</b><small>Facultatif : recopiez les textes présents sur les designs, et joignez les logos</small></span>
              <span class="mn-pli-chevron" aria-hidden="true">▾</span>
            </summary>
            <div class="mn-pli-corps">
              <div class="mn-sous-titre">Textes</div>
              <div class="mn-champ">
                <label>Y a-t-il des textes sur les designs ?</label>
                <div class="mn-oui-non" id="mn-textes-oui-non" role="radiogroup" aria-label="Textes à marquer">
                  <button type="button" data-v="non" class="on" aria-checked="true">Non</button>
                  <button type="button" data-v="oui" aria-checked="false">Oui</button>
                </div>
              </div>
              <div id="mn-textes-zone" hidden>
                <div id="mn-textes"
                     data-vues="${esc(JSON.stringify(VUES_MANUELLES))}"
                     data-polices="${esc(JSON.stringify(POLICES_MANUELLES))}"
                     data-styles="${esc(JSON.stringify(STYLES_TEXTE))}"></div>
                <button type="button" class="btn mn-ajout" id="mn-ajout-texte">+ Ajouter un texte</button>
              </div>

              <div class="mn-sous-titre">Logos <span class="opt">(facultatif)</span></div>
              <div class="mn-logo-choix">
                <label class="mn-t-champ"><span>Emplacement du logo</span>
                  <select id="mn-logo-vue" class="mn-input">${VUES_MANUELLES.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}</select>
                </label>
                <label class="mn-t-champ" id="mn-logo-art"><span>Article</span></label>
              </div>
              <label class="mn-design" id="mn-logo-depot">
                <span class="ico">🏷</span>
                <span><b>Logo</b>Glissez le fichier ici, ou cliquez pour le choisir · PNG, JPG, PDF… 10 Mo max</span>
                <input type="file" id="mn-logo-file" multiple hidden accept=".png,.jpg,.jpeg,.webp,.gif,.pdf">
              </label>
              <div class="mn-design-liste" id="mn-logos"></div>
            </div>
          </details>
        </div>

        <!-- ── Étape 3 : paiement ── -->
        <div class="mn-page" id="mn-page-3" hidden>
          <p class="mn-legende"><span class="req">*</span> Champ obligatoire</p>
          <!-- Articles choisis à l'étape 2 (rempli par le DOM, mnLignesFacture) :
               quantités modifiables, manches des textiles. Aucun prix. -->
          <section class="mn-carte">
            <div class="mn-carte-titre">
              <span class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/></svg></span>
              <span><b>Articles commandés</b><small>Vérifiez les articles, leurs quantités et les manches des textiles</small></span>
            </div>
            <div id="mn-lignes"></div>
          </section>

          <section class="mn-carte">
            <div class="mn-carte-titre">
              <span class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg></span>
              <span><b>Paiement</b><small>Montant encaissé et date de la commande</small></span>
            </div>
            <div class="mn-grille">
              <div class="mn-champ"><label for="mn-date">Date de commande <span class="req" aria-hidden="true">*</span></label><input id="mn-date" type="date" class="mn-input"></div>
<div class="mn-champ"><label for="mn-total">Montant total TTC (€) <span class="req" aria-hidden="true">*</span></label><input id="mn-total" class="mn-input mono" inputmode="decimal" placeholder="0,00" aria-required="true"></div>
              <div class="mn-champ plein"><label>Règlement</label>
                <div class="mn-reglement">✓ Payée (hors boutique)</div>
              </div>
            </div>
            <div class="mn-champ" id="mn-note-wrap" style="margin-top:12px">
              <label for="mn-note">Note interne <span class="opt">(facultatif, visible de votre équipe uniquement)</span></label>
              <textarea id="mn-note" class="mn-input" maxlength="2000" rows="2" placeholder="Ex. Reçue par e-mail le 14/10, livraison souhaitée avant le 30"></textarea>
            </div>
          </section>

          <!-- Client, livraison, fichiers, règlement (rempli par le DOM). -->
          <section class="mn-carte mn-recap" id="mn-recap"></section>
        </div>
      </div>

      <div class="mn-pied">
        <button type="button" class="btn mn-suppr" id="mn-suppr" onclick="supprimerManuelle()" hidden>Supprimer</button>
        <p class="hint" id="mn-statut" role="status"></p>
        <button type="button" class="btn" id="mn-retour" onclick="mnRetour()">Annuler</button>
        <button type="button" class="btn primary" id="mn-go" onclick="mnSuivant()">Suivant →</button>
      </div>
    </form>
  </div>

  <!-- Modale : confirmer la déconnexion (un clic égaré sur le bouton rouge de
       l'en-tête fermait la session sans prévenir). -->
  <div class="modal" id="logout-modal" onclick="if(event.target===this)closeLogout()">
    <div class="modal-box" style="max-width:420px" role="dialog" aria-modal="true" aria-labelledby="logout-title">
      <h3 id="logout-title">Se déconnecter ?</h3>
      <p class="sub">
        Vous devrez saisir à nouveau vos identifiants pour accéder au tableau de bord.
      </p>
      <div class="modal-actions">
        <button class="btn" id="logout-cancel" onclick="closeLogout()">Annuler</button>
        <a class="btn danger" href="/api/admin/logout">Se déconnecter</a>
      </div>
    </div>
  </div>

  <!-- Confirmation de suppression d'une commande manuelle : au-dessus du
       formulaire de modification (z-index plus élevé). -->
  <div class="modal mn-suppr-modal" id="mn-suppr-modal" onclick="if(event.target===this)fermerSuppressionManuelle()">
    <div class="modal-box" style="max-width:440px" role="alertdialog" aria-modal="true" aria-labelledby="mn-suppr-titre" aria-describedby="mn-suppr-texte">
      <div class="mn-suppr-ico" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
      </div>
      <h3 id="mn-suppr-titre">Supprimer la commande ?</h3>
      <p class="sub" id="mn-suppr-texte">
        Cette action est <strong>définitive</strong> : la commande, ses designs et ses fichiers joints seront supprimés.
      </p>
      <p class="hint" id="mn-suppr-statut" role="status"></p>
      <div class="modal-actions">
        <button type="button" class="btn" id="mn-suppr-annuler" onclick="fermerSuppressionManuelle()">Annuler</button>
        <button type="button" class="btn danger" id="mn-suppr-go" onclick="confirmerSuppressionManuelle()">Supprimer définitivement</button>
      </div>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script${nonce ? ` nonce="${nonce}"` : ''}>
    var UNSEEN=${seenPayload};

    /* ═══════════ Menus déroulants personnalisés (.dd) ═══════════
       Remplacent les <select> natifs, dont le menu (dessiné par l'OS) débordait
       de l'écran sur mobile sans qu'aucun CSS ne puisse l'en empêcher. */

    function ddCloseAll(except){
      document.querySelectorAll('.dd.open').forEach(function(d){
        if(d===except) return;
        d.classList.remove('open');
        var b=d.querySelector('.dd-btn');
        if(b) b.setAttribute('aria-expanded','false');
      });
    }

    function ddToggle(btn){
      var dd=btn.closest('.dd');
      var willOpen=!dd.classList.contains('open');
      ddCloseAll(dd);
      dd.classList.toggle('open', willOpen);
      btn.setAttribute('aria-expanded', willOpen?'true':'false');
      if(!willOpen) return;

      /* Si le menu déborderait à droite, on l'aligne sur le bord droit du
         bouton. (Le CSS le borne déjà en largeur ; ceci gère le placement.) */
      dd.classList.remove('to-left');
      var m=dd.querySelector('.dd-menu');
      if(m && m.getBoundingClientRect().right > document.documentElement.clientWidth-4){
        dd.classList.add('to-left');
      }
      // Amène l'option courante dans le champ de vision.
      var on=m && m.querySelector('.dd-item.on');
      if(on) on.scrollIntoView({block:'nearest'});
    }

    /* Sélection d'une option : met à jour le libellé, puis déclenche l'action
       associée (rechargement serveur, ou filtre client). */
    function ddPick(item){
      var dd=item.closest('.dd');
      var val=item.getAttribute('data-value');
      dd.setAttribute('data-value', val);
      var txt=dd.querySelector('.dd-txt');
      if(txt) txt.textContent=item.textContent.trim();
      /* Menu en icône : le libellé courant vit dans l'infobulle. */
      if(dd.classList.contains('dd-icone')){
        var bi=dd.querySelector('.dd-btn');
        if(bi) bi.title=(dd.getAttribute('aria-label')||'')+' : '+item.textContent.trim();
      }

      dd.querySelectorAll('.dd-item').forEach(function(i){
        var on=i===item;
        i.classList.toggle('on', on);
        i.setAttribute('aria-selected', on?'true':'false');
      });
      ddCloseAll();

      var fn=window[dd.getAttribute('data-onpick')||'applyFilters'];
      if(typeof fn==='function') fn(dd);
    }

    /* Clic à l'extérieur, ou Échap : on referme. */
    document.addEventListener('click', function(e){
      if(!e.target.closest('.dd')) ddCloseAll();
    });
    document.addEventListener('keydown', function(e){
      if(e.key==='Escape') ddCloseAll();
    });

    /* ─────────── Auto-rafraîchissement du dashboard ───────────
       On interroge périodiquement /api/admin/status (léger : juste des
       compteurs). Si l'état a changé (nouvelle commande/devis, etc.), on recharge
       la page — SAUF si l'utilisateur est occupé (champ en cours de saisie, menu
       ou modale ouverte), pour ne rien interrompre. */
    /* Référence = les MÊMES compteurs que /api/admin/status, lus au rendu.
       Comparer le sondage (tous les devis, sans filtre de période) aux
       longueurs des listes affichées (filtrées, sans devis payés) donnait un
       écart permanent : la bannière « nouvelles données » revenait toutes les
       5 s dès qu'un devis était payé ou qu'un filtre était actif. */
    var DASH_STATE=${JSON.stringify(extra.etat || {
      orders: orders.length,
      quotes: quotes.length,
      designs: designs.length,
      newOrders: newOrders.length,
      newQuotes: newQuotes.length,
    })};
    /* Fréquence de vérification : 5 s (était 20 s).

       Le webhook orders/create fait entrer la commande en base immédiatement,
       mais l'atelier ne la voyait qu'au tick suivant — jusqu'à 20 s d'attente
       devant un écran qui semblait figé.

       Le coût reste négligeable : /api/admin/status ne renvoie que cinq
       compteurs, et dashCheck() s'abstient dès que l'onglet passe en
       arrière-plan (document.hidden). */
    var AUTO_REFRESH_MS=5000;

    /* dashBusy() a été retiré avec le rechargement automatique : il servait à
       repérer les moments « occupés » (champ focalisé, modale ouverte) pour
       différer un reload. La page ne se recharge plus d'elle-même — voir
       showRefreshBanner(). */

    function dashChanged(s){
      return s.orders!==DASH_STATE.orders || s.quotes!==DASH_STATE.quotes ||
             s.designs!==DASH_STATE.designs || s.newOrders!==DASH_STATE.newOrders ||
             s.newQuotes!==DASH_STATE.newQuotes;
    }

    var dashPending=false;   // un changement a été détecté (bandeau affiché)
    async function dashCheck(){
      // Ne vérifie pas si l'onglet est en arrière-plan (économie).
      if(document.hidden) return;
      try{
        var r=await fetch('/api/admin/status',{headers:{'Accept':'application/json'},credentials:'same-origin'});
        // 401 = session finie (déconnexion ailleurs, ou compte bloqué par
        // l'admin principal). On recharge : la page de connexion s'affiche avec
        // l'explication, au lieu de laisser un dashboard figé et inutilisable.
        if(r.status===401){ location.reload(); return; }
        if(!r.ok) return;
        var s=await r.json();
        if(!s||!s.ok) return;
        if(dashChanged(s)){
          dashPending=true;
          // Badge IMMÉDIAT : dès qu'une nouvelle commande/devis est détecté,
          // la cloche se met à jour.
          bumpBell(s);
          /* PAS de location.reload() ici.
             Le rechargement automatique coupait la lecture d'une commande, la
             saisie d'une note ou un simple défilement : dashBusy() ne couvrait
             que les champs focalisés et les modales, pas le fait de consulter
             la page. On signale la nouveauté et l'utilisateur rafraîchit quand
             il le décide. */
          showRefreshBanner();
        }
      }catch(e){/* réseau indisponible : on réessaiera au prochain tick */}
    }

    /* Bandeau « nouvelles données » : invite à rafraîchir, sans l'imposer.
       Affiché une seule fois, il reste jusqu'au clic ou au rechargement. */
    function showRefreshBanner(){
      if(document.getElementById('dash-refresh-bar')) return;
      var bar=document.createElement('div');
      bar.id='dash-refresh-bar';
      bar.className='refresh-bar';
      bar.innerHTML=
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">'+
          '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>'+
        '</svg>'+
        '<span>De nouvelles données sont disponibles.</span>'+
        '<button type="button" onclick="location.reload()">Actualiser</button>'+
        '<button type="button" class="refresh-bar-x" onclick="this.parentNode.remove()" aria-label="Ignorer">'+
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>'+
        '</button>';
      document.body.appendChild(bar);
    }

    /* Met à jour la pastille de la cloche en direct, sans recharger la page.
       Reflète le total (commandes + devis) non vus renvoyé par /status. */
    function bumpBell(s){
      var total=(Number(s.newOrders)||0)+(Number(s.newQuotes)||0);
      var dot=document.getElementById('bell-dot');
      if(!dot) return;
      if(total>0){
        dot.textContent=total;
        dot.style.display='';
        // Petit rappel visuel que quelque chose est arrivé.
        var btn=document.getElementById('bell-btn');
        /* L'animation porte sur l'ICÔNE, pas sur le bouton : faire pivoter le
           bouton emportait la pastille avec lui, et elle sortait de la barre
           le temps du mouvement. La cloche sonne, le compteur reste en place. */
        var ico=btn?btn.querySelector('svg'):null;
        if(ico){ ico.style.animation='none'; void ico.getBoundingClientRect(); ico.style.animation='bellRing .5s ease'; }
      }else{
        dot.style.display='none';
      }
      // Mémorise les nouveaux compteurs pour ne pas re-sonner au tick suivant.
      DASH_STATE.newOrders=Number(s.newOrders)||0;
      DASH_STATE.newQuotes=Number(s.newQuotes)||0;
    }
    setInterval(dashCheck, AUTO_REFRESH_MS);
    // Vérifie aussi quand l'utilisateur revient sur l'onglet.
    document.addEventListener('visibilitychange',function(){ if(!document.hidden) dashCheck(); });

    /* LIMITÉ AUX ONGLETS PORTANT data-tab.

       Le sélecteur balayait TOUS les .tab du document, y compris ceux des
       modales. Cliquer « Relances » dans la modale des messages exécutait donc
       ce gestionnaire : son data-tab étant absent, la recherche du panneau
       correspondant levait une TypeError — et la barre principale se
       retrouvait sans onglet actif, tous ses panneaux masqués. */
    var tabs=document.querySelectorAll('.tab[data-tab]');
    /* Changement d'onglet ANIMÉ : l'ancien contenu sort en glissant vers le
       côté opposé, le nouveau entre du côté de l'onglet choisi (Commandes →
       Devis : sortie à gauche, entrée par la droite ; l'inverse au retour).
       Sans animation pour un clic programmé (restauration de la vue au
       chargement : event.isTrusted faux) et si « réduire les animations ». */
    var ongletAnime=0;
    var sansAnim=window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function afficherOnglet(t){
      tabs.forEach(function(x){x.classList.remove('active')});t.classList.add('active');
      document.querySelectorAll('.panel').forEach(function(p){
        p.classList.remove('active','tab-in-droite','tab-in-gauche','tab-out-gauche','tab-out-droite');
      });
      document.getElementById('p-'+t.dataset.tab).classList.add('active');
      var s=document.getElementById('search');s.value='';filterCards(true);
    }
    tabs.forEach(function(t){t.addEventListener('click',function(ev){
      var actuel=document.querySelector('.tab[data-tab].active');
      var ancien=document.querySelector('.panel.active');
      if(actuel===t) return;
      if(!ev || !ev.isTrusted || sansAnim || !ancien || !actuel){ afficherOnglet(t); return; }

      var liste=Array.prototype.slice.call(tabs);
      var versDroite=liste.indexOf(t) > liste.indexOf(actuel);
      var jeton=++ongletAnime;
      ancien.classList.add(versDroite ? 'tab-out-gauche' : 'tab-out-droite');
      setTimeout(function(){
        if(jeton!==ongletAnime) return;   // un autre clic a pris le relais
        afficherOnglet(t);
        var nouveau=document.getElementById('p-'+t.dataset.tab);
        if(nouveau) nouveau.classList.add(versDroite ? 'tab-in-droite' : 'tab-in-gauche');
        setTimeout(function(){
          if(nouveau) nouveau.classList.remove('tab-in-droite','tab-in-gauche');
        }, 300);
      }, 140);
    });});
    /* Filtre courant de l'onglet Devis : 'open' (à traiter), 'group', 'all'. */
    var quoteFilter='open';
    /* Filtre courant de l'onglet Commandes (étape de production). */
    var orderFilter='all';

    function filterQuotes(btn){
      quoteFilter=btn.getAttribute('data-qf');
      document.querySelectorAll('#quote-filters .chip-filter')
        .forEach(function(b){b.classList.toggle('active',b===btn);});
      filterCards(true);
    }

    /* Statut de production : appelé par le menu .dd (data-value = le filtre). */
    function filterOrders(dd){
      orderFilter=(dd && dd.getAttribute('data-value')) || 'all';
      signalerFiltre(dd);
      filterCards(true, true);
    }

    /* Halo bref sur le menu choisi : le filtre a bien été pris en compte. */
    function signalerFiltre(dd){
      if(!dd) return;
      dd.classList.remove('f-pulse'); void dd.offsetWidth;
      dd.classList.add('f-pulse');
      setTimeout(function(){ dd.classList.remove('f-pulse'); }, 700);
    }


    /* Famille d'article (patchs, textiles…) : combinée au statut. */
    var articleFilter='all';
    function filterArticles(dd){
      articleFilter=(dd && dd.getAttribute('data-value')) || 'all';
      signalerFiltre(dd);
      filterCards(true, true);
    }

    /* ── Suivi de production ── */
    var PROD_CLS={to_produce:'todo',producing:'doing',ready:'ready',shipped:'done'};
    var PROD_LBL={to_produce:'À produire',producing:'En production',ready:'Prête',shipped:'Expédiée'};

    /* « Expédiée » n'est pas un simple clic : Shopify enverra un e-mail au
       client. On demande confirmation et on propose un n° de suivi. */
    var shipCtx=null;
    function setProdStatus(orderId,status,btn){
      if(status==='shipped'){
        shipCtx={orderId:orderId,btn:btn};
        document.getElementById('ship-num').value='';
        document.getElementById('ship-carrier').value='';
        document.getElementById('ship-status').textContent='';
        /* Commande manuelle (identifiant négatif) : hors Shopify, aucun e-mail
           ne part. La modale le dit, au lieu d'annoncer l'e-mail Shopify. */
        var sub=document.getElementById('ship-sub');
        var go=document.getElementById('ship-go');
        if(!sub.dataset.defaut) sub.dataset.defaut=sub.innerHTML;
        if(!go.dataset.defaut) go.dataset.defaut=go.textContent;
        if(String(orderId).charAt(0)==='-'){
          sub.textContent="Commande saisie à la main : elle sera marquée expédiée dans ce tableau de bord seulement. Aucun e-mail n'est envoyé : prévenez le client vous-même.";
          go.textContent='Marquer expédiée';
        } else {
          sub.innerHTML=sub.dataset.defaut;
          go.textContent=go.dataset.defaut;
        }
        document.getElementById('ship-modal').classList.add('open');
        return;
      }
      doProdStatus(orderId,status,btn,null);
    }

    /* ── Commande manuelle (reçue par e-mail, hors boutique) : trois étapes ──
       1. Client ; 2. Articles & design ; 3. Paiement.
       Commande DÉJÀ PAYÉE, enregistrée dans le dashboard seulement : rien
       n'est créé sur Shopify, aucun e-mail n'est envoyé. Montant total saisi
       par l'admin (aucun calcul). Rien n'est enregistré avant le bouton final :
       création de la commande, puis envoi des fichiers déposés à l'étape 2.
       En MODIFICATION (bouton « ✎ Modifier » d'une carte), le même formulaire
       s'ouvre prérempli : « Enregistrer » remplace la saisie, les designs et
       fichiers déjà joints sont conservés (ou retirés un à un), et
       « Supprimer » efface la commande.
       Les lignes (articles, fichiers) sont construites par le DOM : jamais
       d'innerHTML avec une valeur saisie. */
    var mnCtx={id:null, numero:'', edition:false, etape:1, enregistre:false, aRecharger:false, envoi:false, file:[], textesOui:false, logosGardes:[], logoCible:null};
    function mnVal(id){ var e=document.getElementById(id); return e?e.value:''; }
    function mnSet(id,v){ var e=document.getElementById(id); if(e) e.value=(v==null?'':String(v)); }
    function mnStatut(msg, err){
      var st=document.getElementById('mn-statut');
      st.className=err?'hint err':'hint'; st.textContent=msg||'';
    }
    function mnEl(tag, cls, txt){
      var e=document.createElement(tag);
      if(cls) e.className=cls;
      if(txt!=null) e.textContent=txt;
      return e;
    }
    function mnLibelleFinal(){
      if(mnCtx.enregistre) return 'Réessayer';
      return mnCtx.edition ? 'Enregistrer' : 'Créer la commande';
    }
    function mnNumeroterArticles(){
      document.querySelectorAll('#mn-articles .mn-article').forEach(function(b,i){
        var n=b.querySelector('.num-art'); if(n) n.textContent=String(i+1);
      });
    }
    /* Catalogue fermé des articles (commandes-manuelles.ts), posé en data-*. */
    function mnCatalogue(){
      try{ return JSON.parse(document.getElementById('mn-articles').getAttribute('data-catalogue')||'[]'); }
      catch(e){ return []; }
    }
    /* Article choisi dans un bloc ('' tant qu'aucun). */
    function mnTitre(bloc){
      var dd=bloc.querySelector('.dd');
      return dd ? (dd.getAttribute('data-value')||'') : '';
    }
    /* Appelé par ddPick après un choix (data-onpick). */
    function mnArticleChoisi(dd){
      dd.classList.remove('erreur'); mnStatut('');
      /* Nouvel article : ses manches (textiles seulement) repartent de zéro. */
      var b=dd.closest('.mn-article');
      if(b) b.dataset.manches='';
    }
    function mnNombre(v){
      var n=Number(String(v||'').replace(/ /g,'').replace(',','.'));
      return isFinite(n) ? n : NaN;
    }
    /* ── Manches personnalisées (textiles) : information pour l'atelier ── */
    function mnEstTextile(titre){
      try{ return JSON.parse(document.getElementById('mn-articles').getAttribute('data-textiles')||'[]').indexOf(titre)!==-1; }
      catch(e){ return false; }
    }
    function mnManches(b){
      if(!mnEstTextile(mnTitre(b))) return [];
      return String(b.dataset.manches||'').split(',').filter(function(m){ return m==='droite' || m==='gauche'; });
    }
    /* ── Étape 3 : articles commandés ──
       Une ligne par article de l'étape 2 : quantité modifiable (même champ
       que l'étape 2) et, pour un textile, les manches personnalisées. Aucun
       prix : le montant total est saisi plus bas. */
    function mnLignesFacture(){
      var zone=document.getElementById('mn-lignes'); zone.textContent='';
      var blocs=mnBlocsEnvoyes();
      if(!blocs.length){ zone.appendChild(mnEl('p','hint',"Aucun article : revenez à l'étape 2.")); return; }
      var wrap=mnEl('div','mn-table-wrap'), t=mnEl('table','mn-table mn-table-simple');
      var th=mnEl('thead'), tr=mnEl('tr');
      ['Article','Qté'].forEach(function(h){ tr.appendChild(mnEl('th',null,h)); });
      th.appendChild(tr); t.appendChild(th);
      var tb=mnEl('tbody');
      blocs.forEach(function(b, k){
        var row=mnEl('tr');
        var c1=mnEl('td');
        c1.appendChild(mnEl('b',null,mnTitre(b)||'—'));
        var det=b.querySelector('textarea').value.split(String.fromCharCode(10))
          .map(function(x){ return x.trim(); }).filter(Boolean).join(' · ');
        if(det) c1.appendChild(mnEl('small',null,det));
        if(mnEstTextile(mnTitre(b))){
          var mz=mnEl('div','mn-manches');
          ['droite','gauche'].forEach(function(cote){
            var lab=mnEl('label'), cb=document.createElement('input');
            cb.type='checkbox'; cb.checked=mnManches(b).indexOf(cote)!==-1;
            cb.addEventListener('change', function(){
              var ms=mnManches(b).filter(function(m){ return m!==cote; });
              if(cb.checked) ms.push(cote);
              b.dataset.manches=ms.join(',');
            });
            lab.appendChild(cb);
            lab.appendChild(document.createTextNode('Manche '+cote));
            mz.appendChild(lab);
          });
          c1.appendChild(mz);
        }
        var qteArt=b.querySelector('.mn-qte');
        var c2=mnEl('td');
        var qIn=mnEl('input','mn-input mono mn-q');
        qIn.type='number'; qIn.min='1'; qIn.step='1';
        qIn.value=qteArt.value;
        qIn.setAttribute('data-ligne', String(k));
        qIn.setAttribute('aria-label','Quantité de '+(mnTitre(b)||"l'article"));
        qIn.addEventListener('input', function(){
          var v=parseInt(qIn.value,10);
          if(!(v>=1 && v<=1000000)){ qIn.classList.add('erreur'); return; }
          qIn.classList.remove('erreur');
          qteArt.value=String(v);
        });
        c2.appendChild(qIn);
        row.appendChild(c1); row.appendChild(c2);
        tb.appendChild(row);
      });
      t.appendChild(tb); wrap.appendChild(t); zone.appendChild(wrap);
    }
    /* Menu de choix de l'article : même composant .dd que les filtres
       (ddToggle / ddPick), construit par le DOM, groupé par famille. */
    function mnChoixArticle(valeur){
      var dd=mnEl('div','dd');
      dd.setAttribute('data-value', valeur||'');
      dd.setAttribute('data-onpick','mnArticleChoisi');
      dd.setAttribute('aria-label','Article');
      var btn=mnEl('button','dd-btn');
      btn.type='button'; btn.setAttribute('aria-haspopup','listbox'); btn.setAttribute('aria-expanded','false');
      btn.addEventListener('click', function(){ ddToggle(btn); });
      btn.appendChild(mnEl('span','dd-txt', valeur||'Choisir un article…'));
      btn.appendChild(mnEl('span','dd-caret','▾'));
      var menu=mnEl('div','dd-menu'); menu.setAttribute('role','listbox');
      mnCatalogue().forEach(function(g){
        menu.appendChild(mnEl('div','dd-groupe', g.famille));
        (g.articles||[]).forEach(function(a){
          var it=mnEl('button','dd-item'+(a===valeur?' on':''));
          it.type='button'; it.setAttribute('role','option'); it.setAttribute('data-value', a);
          it.appendChild(mnEl('span','ico-art', g.icone));
          it.appendChild(mnEl('span',null,' '+a));
          it.addEventListener('click', function(){ ddPick(it); });
          menu.appendChild(it);
        });
      });
      dd.appendChild(btn); dd.appendChild(menu);
      return dd;
    }
    function ajouterArticleManuel(a){
      a=a||{};
      var bloc=mnEl('div','mn-article');
      var haut=mnEl('div','mn-article-haut');
      var num=mnEl('span','num-art');
      var tw=mnEl('div','mn-titre-wrap');
      tw.appendChild(mnChoixArticle(a.titre||''));
      var tr=mnEl('span','req','*'); tr.setAttribute('aria-hidden','true'); tw.appendChild(tr);
      var qw=mnEl('div','mn-qte-wrap');
      var qte=mnEl('input','mn-input mono mn-qte');
      qte.type='number'; qte.min='1'; qte.step='1';
      qte.setAttribute('aria-label','Quantité'); qte.setAttribute('aria-required','true');
      qte.value=a.quantite||1;
      var ql=mnEl('span',null,'Qté'); var qr=mnEl('span','req','*'); qr.setAttribute('aria-hidden','true'); ql.appendChild(qr);
      qw.appendChild(ql); qw.appendChild(qte);
      var x=mnEl('button','mn-retirer','✕');
      x.type='button'; x.title='Retirer cet article';
      x.addEventListener('click', function(){
        if(mnCtx.envoi) return;
        /* Ses designs en attente partent avec lui. */
        mnCtx.file=mnCtx.file.filter(function(j){ return j.bloc!==bloc; });
        bloc.remove();
        if(!document.querySelector('#mn-articles .mn-article')) ajouterArticleManuel();
        mnNumeroterArticles();
      });
      haut.appendChild(num); haut.appendChild(tw); haut.appendChild(qw); haut.appendChild(x);
      var det=mnEl('textarea','mn-input');
      det.maxLength=3000; det.rows=2;
      det.placeholder='Détails, un par ligne : Taille : 8 cm / Format : Rond / Finition : PVC…';
      det.setAttribute('aria-label',"Détails de l'article");
      det.value=a.details||'';
      /* Design de l'article : petite zone de dépôt, fichiers en file jusqu'à
         l'enregistrement (envoyés ensuite sur la ligne de l'article). */
      var dz=mnEl('label','mn-design');
      dz.appendChild(mnEl('span','ico','🖼'));
      var dt=mnEl('span');
      dt.appendChild(mnEl('b',null,"Design de l'article"));
      dt.appendChild(document.createTextNode('Glissez le fichier ici, ou cliquez pour le choisir · PDF, PNG, JPG… 10 Mo max'));
      dz.appendChild(dt);
      var inp=document.createElement('input');
      inp.type='file'; inp.multiple=true; inp.hidden=true;
      inp.accept='.pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.txt';
      dz.appendChild(inp);
      var dl=mnEl('div','mn-design-liste');
      inp.addEventListener('change', function(){ mnAjouterDesigns(bloc, dl, inp.files||[]); inp.value=''; });
      ['dragenter','dragover'].forEach(function(t){
        dz.addEventListener(t, function(e){ e.preventDefault(); dz.classList.add('survol'); });
      });
      ['dragleave','drop'].forEach(function(t){
        dz.addEventListener(t, function(e){ e.preventDefault(); dz.classList.remove('survol'); });
      });
      dz.addEventListener('drop', function(e){
        if(e.dataTransfer && e.dataTransfer.files) mnAjouterDesigns(bloc, dl, e.dataTransfer.files);
      });
      bloc.appendChild(haut); bloc.appendChild(det); bloc.appendChild(dz); bloc.appendChild(dl);
      /* Modification : manches cochées et designs DÉJÀ joints (conservés tant
         qu'on ne les retire pas). */
      if(Array.isArray(a.manches)) bloc.dataset.manches=a.manches.join(',');
      bloc._designs=[];
      (Array.isArray(a.designs)?a.designs:[]).forEach(function(url){
        var d={url:String(url||'')};
        if(!d.url) return;
        bloc._designs.push(d);
        var nomF=decodeURIComponent(d.url.split('/').pop()||'Design');
        var estImg=/[.](png|jpe?g|webp|gif)$/i.test(d.url);
        var row=mnLigne(nomF, 'Déjà joint', estImg, estImg?d.url:'', dl);
        var ouvrir=mnEl('a','mn-retirer mn-ouvrir','↗');
        ouvrir.href=d.url; ouvrir.target='_blank'; ouvrir.rel='noopener'; ouvrir.title='Ouvrir';
        row.appendChild(ouvrir);
        var del=mnEl('button','mn-retirer','✕');
        del.type='button'; del.title="Retirer ce design (à l'enregistrement)";
        del.addEventListener('click', function(){
          if(mnCtx.envoi) return;
          bloc._designs=bloc._designs.filter(function(x){ return x!==d; });
          row.remove();
        });
        row.appendChild(del);
      });
      document.getElementById('mn-articles').appendChild(bloc);
      mnNumeroterArticles();
      return bloc;
    }
    /* Blocs qui deviennent des lignes de commande, dans l'ordre : ceux qui ont
       un article ou des détails (le serveur ignore les blocs vides). L'index
       d'un bloc dans cette liste est celui de sa ligne en base. */
    function mnBlocsEnvoyes(){
      return Array.prototype.filter.call(document.querySelectorAll('#mn-articles .mn-article'), function(b){
        return mnTitre(b) || b.querySelector('textarea').value.trim();
      });
    }

    /* ── Navigation ── */
    function mnAller(n){
      mnCtx.etape=n;
      for(var i=1;i<=3;i++){
        document.getElementById('mn-page-'+i).hidden=i!==n;
        var e=document.getElementById('mn-etape-'+i);
        e.classList.toggle('on', i===n); e.classList.toggle('fait', i<n);
        e.setAttribute('aria-selected', i===n?'true':'false');
      }
      var go=document.getElementById('mn-go'), ret=document.getElementById('mn-retour');
      ret.textContent = n===1 ? 'Annuler' : '← Retour';
      go.textContent = n<3 ? 'Suivant →' : mnLibelleFinal();
      if(n===2) mnMajArticlesTL();
      document.getElementById('mn-suppr').hidden=!(mnCtx.edition && n===1 && !mnCtx.enregistre);
      /* La note se modifie depuis la carte : ici, seulement à la création. */
      document.getElementById('mn-note-wrap').hidden=mnCtx.edition;
      if(n===3){ mnLignesFacture(); mnRecap(); }
      document.getElementById('mn-corps').scrollTop=0;
    }
    /* Contrôle de l'étape (le serveur revalide tout) : on montre le champ fautif. */
    function mnVerifier(n){
      document.querySelectorAll('.mn-input.erreur,.mn-titre-wrap .dd.erreur').forEach(function(i){ i.classList.remove('erreur'); });
      function faute(el,msg){ mnAller(n); if(el){ el.classList.add('erreur'); el.focus(); } mnStatut(msg,true); return false; }
      if(n===1){
        if(!mnVal('mn-nom').trim())
          return faute(document.getElementById('mn-nom'),"Indiquez le nom du client.");
        var em=mnVal('mn-email').trim();
        if(em && !/^[^ @]+@[^ @]+[.][^ @]+$/.test(em)) return faute(document.getElementById('mn-email'),'Adresse e-mail invalide.');
      }
      if(n===2){
        var arts=document.querySelectorAll('#mn-articles .mn-article'), unArticle=false;
        for(var i=0;i<arts.length;i++){
          var t=arts[i].querySelector('.dd'), q=arts[i].querySelector('.mn-qte');
          var d=arts[i].querySelector('textarea');
          if(!mnTitre(arts[i]) && !d.value.trim()) continue;
          if(!mnTitre(arts[i])) return faute(t,"Choisissez l'article dans la liste.");
          if(!(parseInt(q.value,10)>=1)) return faute(q,'Quantité invalide.');
          unArticle=true;
        }
        if(!unArticle) return faute(arts[0]&&arts[0].querySelector('.dd'),"Choisissez au moins un article.");
        if(mnCtx.textesOui){
          var tl=document.querySelectorAll('#mn-textes .mn-texte');
          if(!tl.length){ mnOuvrirPli('mn-pli-tl'); return faute(document.getElementById('mn-ajout-texte'),'Ajoutez un texte, ou répondez « Non ».'); }
          for(var m=0;m<tl.length;m++){
            var ti=tl[m].querySelector('.mn-t-texte'), tt=tl[m].querySelector('.mn-t-taille');
            if(!ti.value.trim()){ mnOuvrirPli('mn-pli-tl'); return faute(ti,'Recopiez le texte présent sur le design.'); }
            if(tt.value.trim() && !(mnNombre(tt.value)>0)){ mnOuvrirPli('mn-pli-tl'); return faute(tt,'Taille invalide (en cm).'); }
          }
        }
      }
      if(n===3){
        var envoyes=mnBlocsEnvoyes();
        for(var k=0;k<envoyes.length;k++){
          if(!(parseInt(envoyes[k].querySelector('.mn-qte').value,10)>=1)){
            mnAller(3);
            var qK=document.querySelector('#mn-lignes .mn-q[data-ligne="'+k+'"]');
            if(qK){ qK.classList.add('erreur'); qK.focus(); }
            mnStatut('Quantité invalide pour « '+mnTitre(envoyes[k])+' ».', true);
            return false;
          }
        }
        if(!(mnNombre(mnVal('mn-total'))>0)) return faute(document.getElementById('mn-total'),'Indiquez le montant total TTC.');
      }
      mnStatut('');
      return true;
    }
    /* Clic sur une étape de l'en-tête : retour libre, avance après contrôle. */
    function mnCliquerEtape(n){
      if(mnCtx.envoi || n===mnCtx.etape) return;
      if(n>mnCtx.etape){
        for(var i=mnCtx.etape;i<n;i++) if(!mnVerifier(i)) return;
      }
      mnStatut('');
      mnAller(n);
    }
    function mnRetour(){
      if(mnCtx.envoi) return;
      if(mnCtx.etape>1){ mnStatut(''); mnAller(mnCtx.etape-1); return; }
      fermerManuelle();
    }
    function mnSuivant(){
      if(mnCtx.envoi) return;
      if(mnCtx.etape<3){
        if(mnVerifier(mnCtx.etape)) mnAller(mnCtx.etape+1);
        return;
      }
      if(!mnCtx.enregistre && (!mnVerifier(1) || !mnVerifier(2) || !mnVerifier(3))) return;
      mnEnregistrer();
    }
    /* @param id, numero, f, fichiers  modification : commande, numéro M-…,
       formulaire (formulaireDepuisCommande) et fichiers joints existants. */
    function ouvrirManuelle(id, numero, f, fichiers){
      f=f||{};
      var c=f.client||{}, ad=f.adresse||{};
      var cible=mnCtx.logoCible;
      mnCtx={id:null, numero:'', edition:false, etape:1, enregistre:false, aRecharger:false, envoi:false, file:[], textesOui:false, logosGardes:[], logoCible:cible};
      if(id){ mnCtx.id=id; mnCtx.numero=numero||''; mnCtx.edition=true; }
      mnSet('mn-nom',c.nom); mnSet('mn-email',c.email); mnSet('mn-tel',c.telephone);
      mnSet('mn-adr1',ad.ligne1); mnSet('mn-cp',ad.codePostal); mnSet('mn-ville',ad.ville);
      mnSet('mn-pays', id ? ad.pays : (ad.pays||'France'));
      mnSet('mn-total', f.total ? String(f.total).replace('.',',') : '');
      mnSet('mn-note','');
      mnSet('mn-date', f.date || new Date().toLocaleDateString('sv-SE'));
      document.getElementById('mn-articles').textContent='';
      var arts=Array.isArray(f.articles)&&f.articles.length?f.articles:[{}];
      arts.forEach(function(a){ ajouterArticleManuel(a); });
      /* Textes et logos (déjà joints en modification), rangés par article. */
      document.getElementById('mn-textes').textContent='';
      document.getElementById('mn-logos').textContent='';
      mnCtx.logosGardes=[];
      var blocsOuverts=document.querySelectorAll('#mn-articles .mn-article'), nbTextes=0;
      arts.forEach(function(a, i){
        var b=blocsOuverts[i];
        (Array.isArray(a.textes)?a.textes:[]).forEach(function(t){ ajouterTexteManuel(t, b); nbTextes++; });
        (Array.isArray(a.logos)?a.logos:[]).forEach(function(l){ mnLogoGarde(l, b); });
      });
      mnChoisirTextes(nbTextes>0);
      document.getElementById('mn-pli-articles').open=true;
      document.getElementById('mn-pli-tl').open=nbTextes>0 || mnCtx.logosGardes.length>0;
      document.querySelectorAll('.mn-input.erreur').forEach(function(i){ i.classList.remove('erreur'); });
      document.getElementById('mn-titre').textContent=id ? 'Modifier la commande '+(numero||'') : 'Nouvelle commande';
      mnStatut('');
      document.getElementById('mn-go').disabled=false;
      mnAller(1);
      document.getElementById('manuelle-modal').classList.add('open');
      setTimeout(function(){ var n=document.getElementById('mn-nom'); if(n) n.focus(); },30);
    }
    function fermerManuelle(){
      if(mnCtx.envoi){ mnStatut('Envoi en cours : patientez…', true); return; }
      if(mnCtx.file.length && !mnCtx.enregistre &&
         !window.confirm('Fermer sans enregistrer ? Les informations saisies et les fichiers déposés seront perdus.')) return;
      document.getElementById('manuelle-modal').classList.remove('open');
      /* Commande enregistrée (envoi partiel), ou fichier retiré : la liste doit
         la montrer à jour. */
      if((mnCtx.enregistre || mnCtx.aRecharger) && mnCtx.id){ mnMontrerCommande(mnCtx.id, ''); return; }
      mnCtx={id:null, numero:'', edition:false, etape:1, enregistre:false, aRecharger:false, envoi:false, file:[], textesOui:false, logosGardes:[], logoCible:mnCtx.logoCible};
    }

    /* ── Étape 3 : récapitulatif ── */
    function mnRecap(){
      var r=document.getElementById('mn-recap'); r.textContent='';
      var t=mnEl('div','mn-carte-titre');
      var tt=mnEl('span'); tt.appendChild(mnEl('b',null,'Récapitulatif')); tt.appendChild(mnEl('small',null,mnCtx.edition?'Vérifiez avant d’enregistrer':'Vérifiez avant de créer la commande'));
      t.appendChild(tt); r.appendChild(t);
      var client=mnVal('mn-nom').trim();
      var lignes=[
        ['Client', [client, mnVal('mn-email').trim(), mnVal('mn-tel').trim()].filter(Boolean).join(' · ')||'—'],
        ['Livraison', [mnVal('mn-adr1').trim(), [mnVal('mn-cp').trim(), mnVal('mn-ville').trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ')||'Aucune adresse'],
        ['Designs', (function(){ var n=mnCtx.file.filter(function(j){ return j.bloc && !j.logo; }).length; return n ? n+' à joindre aux articles' : 'Aucun nouveau design'; })()],
        ['Textes', (function(){ var n=mnCtx.textesOui ? document.querySelectorAll('#mn-textes .mn-texte').length : 0; return n ? n+' texte(s)' : 'Aucun texte'; })()],
        ['Logos', (function(){ var n=mnCtx.file.filter(function(j){ return j.logo; }).length+mnCtx.logosGardes.length; return n ? n+' logo(s)' : 'Aucun logo'; })()],
        ['Montant', (mnVal('mn-total').trim()||'—')+' € TTC'],
        ['Règlement', 'Déjà payée, hors boutique (aucun e-mail envoyé)']
      ];
      var dl=mnEl('dl','mn-recap-liste');
      lignes.forEach(function(l){ dl.appendChild(mnEl('dt',null,l[0])); dl.appendChild(mnEl('dd',null,l[1])); });
      r.appendChild(dl);
    }

    /* ── Enregistrement final, puis envoi des fichiers ── */
    function mnRequete(methode, url, corps){
      return fetch(url,{
        method:methode, credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body: corps ? JSON.stringify(corps) : undefined
      })
      .then(function(r){
        if(r.status===401) throw new Error('Session expirée : reconnectez-vous.');
        return r.json().catch(function(){ throw new Error('Le serveur a répondu '+r.status+'.'); });
      })
      .then(function(res){
        if(!res || !res.ok) throw new Error((res&&res.error)||"Échec de l'enregistrement.");
        return res;
      });
    }
    function mnEnregistrer(){
      var go=document.getElementById('mn-go'); go.disabled=true;
      mnCtx.envoi=true;
      /* Reprise après un échec d'envoi de fichier : la commande est déjà
         enregistrée, on reprend où l'on en était. */
      if(mnCtx.enregistre){ mnEnvoyerFichiers(0, 0); return; }
      var articles=[];
      mnBlocsEnvoyes().forEach(function(b){
        articles.push({
          titre: mnTitre(b),
          quantite: parseInt(b.querySelector('.mn-qte').value,10)||0,
          manches: mnManches(b),
          designs: (b._designs||[]).map(function(d){ return d.url; }),
          textes: mnTextesDe(b),
          logos: mnCtx.logosGardes.filter(function(l){ return mnBlocDe(l)===b; }).map(function(l){ return {url:l.url, vue:l.vue}; }),
          details: b.querySelector('textarea').value
        });
      });
      var corps={
        client:{ nom:mnVal('mn-nom'), email:mnVal('mn-email'), telephone:mnVal('mn-tel') },
        adresse:{ ligne1:mnVal('mn-adr1'), codePostal:mnVal('mn-cp'), ville:mnVal('mn-ville'), pays:mnVal('mn-pays') },
        articles:articles,
        date:mnVal('mn-date'), total:mnVal('mn-total'),
        note: mnCtx.edition ? undefined : mnVal('mn-note')
      };
      mnStatut(mnCtx.edition ? 'Enregistrement…' : 'Création de la commande…');
      var url = mnCtx.edition
        ? '/api/admin/orders/'+encodeURIComponent(mnCtx.id)+'/manuelle'
        : '/api/admin/orders/manuelles';
      mnRequete('POST', url, corps)
        .then(function(res){
          mnCtx.id=res.id; mnCtx.enregistre=true;
          if(!mnCtx.numero) mnCtx.numero='M-'+(1000+Math.abs(parseInt(res.id,10)));
          mnEnvoyerFichiers(0, 0);
        })
        .catch(function(e){
          mnCtx.envoi=false; go.disabled=false;
          mnStatut(e.message||'Erreur réseau.', true);
        });
    }
    /* Fin : commande créée, fichiers envoyés → on l'ouvre dans la liste. */
    function mnTerminer(echecsFichiers){
      mnCtx.envoi=false;
      if(!echecsFichiers){ mnMontrerCommande(mnCtx.id, 'Commande '+mnCtx.numero+(mnCtx.edition?' enregistrée.':' créée.')); return; }
      var go=document.getElementById('mn-go');
      go.disabled=false; go.textContent='Réessayer';
      mnStatut('Commande '+mnCtx.numero+(mnCtx.edition?' enregistrée':' créée')+', mais '+echecsFichiers+" fichier(s) n'ont pas pu être joints (voir l'étape 2).", true);
    }
    /* Envoie la file des fichiers, un par un ; les échecs restent dans la file
       (nouvelle tentative au prochain clic). */
    /* Ferme la modale, puis recharge la liste sur la commande, ouverte et
       mise en évidence (restaurerVue). La carte est rendue par le serveur,
       d'où le rechargement. On force l'onglet Commandes et l'on retire les
       filtres de la page, qui pourraient masquer la nouvelle commande. */
    function mnMontrerCommande(id, message){
      document.getElementById('manuelle-modal').classList.remove('open');
      if(message) toast(message+' Ouverture…');
      /* memoriserVue relit l'onglet actif et les filtres (et pagehide la
         rappelle au départ de la page) : c'est donc l'état de la page qu'on
         règle, pas seulement la vue mémorisée. */
      var t=document.querySelector('.tab[data-tab="orders"]');
      if(t && !t.classList.contains('active')) t.click();
      orderFilter='all'; articleFilter='all';
      var s=document.getElementById('search'); if(s) s.value='';
      memoriserVue('card-'+id);
      mnCtx={id:null, numero:'', edition:false, etape:1, enregistre:false, aRecharger:false, envoi:false, file:[], textesOui:false, logosGardes:[], logoCible:mnCtx.logoCible};
      setTimeout(function(){ location.reload(); }, message ? 450 : 0);
    }
    function mnEnvoyerFichiers(i, echecs){
      if(i>=mnCtx.file.length){
        mnCtx.file=mnCtx.file.filter(function(j){ return !j.fait; });
        mnCtx.envoi=false;
        mnTerminer(echecs);
        return;
      }
      var job=mnCtx.file[i];
      if(job.fait){ mnEnvoyerFichiers(i+1, echecs); return; }
      mnStatut('Envoi des fichiers : '+(i+1)+' / '+mnCtx.file.length+' — '+job.fichier.name);
      job.sous.className=''; job.sous.textContent=job.fichier.name+' · envoi…';
      var fd=new FormData(); fd.append('file', job.fichier);
      var url='/api/admin/orders/'+encodeURIComponent(mnCtx.id)+'/fichiers';
      if(job.logo) job.bloc=mnBlocDe(job);
      if(job.bloc){
        var ligne=mnBlocsEnvoyes().indexOf(job.bloc);
        if(ligne<0){ job.fait=true; mnEnvoyerFichiers(i+1, echecs); return; }   // article vidé entre-temps
        fd.append('ligne', String(ligne));
        if(job.logo) fd.append('logo', job.logo);
        url='/api/admin/orders/'+encodeURIComponent(mnCtx.id)+'/manuelle/design';
      } else {
        fd.append('libelle', job.cat);
      }
      var xhr=new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.withCredentials=true;
      xhr.upload.onprogress=function(e){ if(e.lengthComputable) job.barre.style.width=Math.round(e.loaded*100/e.total)+'%'; };
      xhr.onload=function(){
        var res=fjReponse(xhr);
        if(res.ok){ job.fait=true; job.sous.textContent=job.bloc?"Joint à l'article":'Joint à la commande'; mnEnvoyerFichiers(i+1, echecs); }
        else { job.sous.className='err'; job.sous.textContent=job.fichier.name+' : '+(res.error||"échec de l'envoi."); mnEnvoyerFichiers(i+1, echecs+1); }
      };
      xhr.onerror=function(){ job.sous.className='err'; job.sous.textContent=job.fichier.name+' : erreur réseau.'; mnEnvoyerFichiers(i+1, echecs+1); };
      xhr.send(fd);
    }

    /* ── Étape 2 : fichiers ── */
    function mnFichiersVide(){
      var fl=document.getElementById('mn-fichiers');
      if(!fl) return;
      var vide=fl.querySelector('.mn-fichiers-vide');
      var n=fl.querySelectorAll('.mn-fichier').length;
      if(!n && !vide) fl.appendChild(mnEl('div','mn-fichiers-vide','Aucun fichier pour le moment.'));
      if(n && vide) vide.remove();
    }
    function mnLigne(libelle, sousTexte, image, url, conteneur){
      var row=mnEl('div','mn-fichier');
      var vig;
      if(image && url){ vig=mnEl('img','vignette'); vig.src=url; vig.alt=''; }
      else vig=mnEl('span','vignette','📄');
      var infos=mnEl('div','infos');
      infos.appendChild(mnEl('b',null,libelle));
      infos.appendChild(mnEl('small',null,sousTexte||''));
      row.appendChild(vig); row.appendChild(infos);
      (conteneur||document.getElementById('mn-fichiers')).appendChild(row);
      if(!conteneur) mnFichiersVide();
      return row;
    }
    /* ── Étape 2, section « Textes & logos » ──
       Chaque texte et chaque logo est rattaché à un ARTICLE (sélecteur affiché
       quand la commande en compte plusieurs) : il devient une propriété de sa
       ligne (« Texte 1 », « Logo dos »), visible sur la carte et la fiche. */
    function mnListe(attr){
      try{ return JSON.parse(document.getElementById('mn-textes').getAttribute(attr)||'[]'); }
      catch(e){ return []; }
    }
    function mnOuvrirPli(id){ var p=document.getElementById(id); if(p) p.open=true; }
    function mnChoisirTextes(oui){
      mnCtx.textesOui=!!oui;
      document.querySelectorAll('#mn-textes-oui-non button').forEach(function(b){
        var on=(b.getAttribute('data-v')==='oui')===mnCtx.textesOui;
        b.classList.toggle('on', on); b.setAttribute('aria-checked', on?'true':'false');
      });
      document.getElementById('mn-textes-zone').hidden=!mnCtx.textesOui;
      if(mnCtx.textesOui && !document.querySelector('#mn-textes .mn-texte')) ajouterTexteManuel({});
    }
    /* Bloc d'article d'un texte ou d'un logo : le sien s'il est toujours là,
       sinon le premier article de la commande. */
    function mnBlocDe(x){
      var blocs=mnBlocsEnvoyes();
      return blocs.indexOf(x.bloc)!==-1 ? x.bloc : (blocs[0]||null);
    }
    function mnSelectArticle(x){
      var sel=mnEl('select','mn-input mn-t-art');
      sel.setAttribute('aria-label','Article concerné');
      sel.addEventListener('change', function(){ x.bloc=mnBlocsEnvoyes()[parseInt(sel.value,10)]||null; });
      x.sel=sel;
      return sel;
    }
    /* Options « 1 · Patch personnalisé (PVC) »… ; masqué s'il n'y a qu'un article. */
    function mnMajArticlesTL(){
      var blocs=mnBlocsEnvoyes();
      var cibles=[mnCtx.logoCible].concat(Array.prototype.map.call(document.querySelectorAll('#mn-textes .mn-texte'), function(r){ return r._x; }))
        .concat(mnCtx.logosGardes||[]);
      cibles.forEach(function(x){
        if(!x || !x.sel) return;
        x.bloc=mnBlocDe(x);
        x.sel.textContent='';
        blocs.forEach(function(b, i){
          var o=document.createElement('option');
          o.value=String(i); o.textContent=(i+1)+' · '+(mnTitre(b)||'Article');
          if(b===x.bloc) o.selected=true;
          x.sel.appendChild(o);
        });
        x.sel.hidden=blocs.length<2;
      });
    }
    function ajouterTexteManuel(t, bloc){
      t=t||{};
      var x={bloc:bloc||null};
      var row=mnEl('div','mn-texte'); row._x=x;
      var haut=mnEl('div','mn-texte-haut');
      var txt=mnEl('input','mn-input mn-t-texte');
      txt.maxLength=200; txt.placeholder='Recopiez ici le texte présent sur le design'; txt.setAttribute('aria-label','Texte présent sur le design');
      txt.value=t.texte||'';
      var x2=mnEl('button','mn-retirer','✕');
      x2.type='button'; x2.title='Retirer ce texte';
      x2.addEventListener('click', function(){
        row.remove();
        if(mnCtx.textesOui && !document.querySelector('#mn-textes .mn-texte')) mnChoisirTextes(false);
      });
      haut.appendChild(mnSelectArticle(x)); haut.appendChild(txt); haut.appendChild(x2);
      var bas=mnEl('div','mn-texte-bas');
      function champ(lib, el){ var c=mnEl('label','mn-t-champ'); c.appendChild(mnEl('span',null,lib)); c.appendChild(el); return c; }
      function liste(cls, valeurs, val, vide){
        var s=mnEl('select','mn-input '+cls);
        if(vide){ var o0=document.createElement('option'); o0.value=''; o0.textContent=vide; s.appendChild(o0); }
        valeurs.forEach(function(v){ var o=document.createElement('option'); o.value=v; o.textContent=v; if(v===val) o.selected=true; s.appendChild(o); });
        return s;
      }
      var vue=liste('mn-t-vue', mnListe('data-vues'), t.vue||'Face');
      var police=liste('mn-t-police', mnListe('data-polices'), t.police||'', 'Police libre');
      var style=liste('mn-t-style', mnListe('data-styles'), t.style||'Normal');
      var taille=mnEl('input','mn-input mono mn-t-taille');
      taille.inputMode='decimal'; taille.placeholder='—';
      taille.value=t.taille ? String(t.taille).replace('.',',') : '';
      var tw=mnEl('span','mn-t-unite'); tw.appendChild(taille); tw.appendChild(mnEl('span',null,'cm'));
      bas.appendChild(champ('Vue', vue)); bas.appendChild(champ('Police', police));
      bas.appendChild(champ('Style', style)); bas.appendChild(champ('Taille', tw));
      row.appendChild(haut); row.appendChild(bas);
      document.getElementById('mn-textes').appendChild(row);
      mnMajArticlesTL();
      return row;
    }
    function mnTextesDe(b){
      if(!mnCtx.textesOui) return [];
      var out=[];
      document.querySelectorAll('#mn-textes .mn-texte').forEach(function(r){
        if(mnBlocDe(r._x)!==b) return;
        out.push({
          texte: r.querySelector('.mn-t-texte').value,
          vue: r.querySelector('.mn-t-vue').value,
          police: r.querySelector('.mn-t-police').value,
          style: r.querySelector('.mn-t-style').value,
          taille: r.querySelector('.mn-t-taille').value
        });
      });
      return out;
    }
    /* Logo déjà joint (modification) : gardé tant qu'on ne le retire pas. */
    function mnLogoGarde(l, bloc){
      var x={url:String(l.url||''), vue:l.vue||'Face', bloc:bloc||null};
      if(!x.url) return;
      mnCtx.logosGardes.push(x);
      var nomF=decodeURIComponent(x.url.split('/').pop()||'Logo');
      var estImg=/[.](png|jpe?g|webp|gif)$/i.test(x.url);
      var row=mnLigne('Logo · '+x.vue, nomF+' · déjà joint', estImg, estImg?x.url:'', document.getElementById('mn-logos'));
      var ouvrir=mnEl('a','mn-retirer mn-ouvrir','↗');
      ouvrir.href=x.url; ouvrir.target='_blank'; ouvrir.rel='noopener'; ouvrir.title='Ouvrir';
      row.appendChild(ouvrir);
      var del=mnEl('button','mn-retirer','✕');
      del.type='button'; del.title="Retirer ce logo (à l'enregistrement)";
      del.addEventListener('click', function(){
        if(mnCtx.envoi) return;
        mnCtx.logosGardes=mnCtx.logosGardes.filter(function(y){ return y!==x; });
        row.remove();
      });
      row.appendChild(del);
    }
    /* Logos déposés : en file, envoyés sur la ligne de leur article à l'enregistrement. */
    function mnAjouterLogos(liste){
      var vue=document.getElementById('mn-logo-vue').value||'Face', refus=0;
      var bloc=mnBlocDe(mnCtx.logoCible||{});
      for(var i=0;i<liste.length;i++){
        var f=liste[i];
        if(f.size>10*1024*1024){ refus++; continue; }
        var estImage=/^image[/]/.test(f.type||'');
        var lib='Logo · '+vue+(mnBlocsEnvoyes().length>1 && bloc ? ' · '+(mnTitre(bloc)||'Article') : '');
        var row=mnLigne(lib, f.name+" · sera joint à l'enregistrement", estImage, estImage?URL.createObjectURL(f):'', document.getElementById('mn-logos'));
        var barre=mnEl('div','barre'), bs=mnEl('span'); barre.appendChild(bs); row.querySelector('.infos').appendChild(barre);
        var job={fichier:f, cat:'Logo', fait:false, sous:row.querySelector('small'), barre:bs, bloc:bloc, logo:vue};
        mnCtx.file.push(job);
        (function(job, row){
          var del=mnEl('button','mn-retirer','✕');
          del.type='button'; del.title='Ne pas joindre ce logo';
          del.addEventListener('click', function(){
            if(mnCtx.envoi) return;
            mnCtx.file=mnCtx.file.filter(function(j){ return j!==job; });
            row.remove();
          });
          row.appendChild(del);
        })(job, row);
      }
      mnStatut(refus ? refus+' fichier(s) refusé(s) : 10 Mo maximum.' : '', !!refus);
    }
    (function(){
      var depot=document.getElementById('mn-logo-depot'), input=document.getElementById('mn-logo-file');
      if(!depot) return;
      /* Sélecteur « article » du prochain logo déposé. */
      mnCtx.logoCible={bloc:null};
      document.getElementById('mn-logo-art').appendChild(mnSelectArticle(mnCtx.logoCible));
      input.addEventListener('change', function(){ mnAjouterLogos(input.files||[]); input.value=''; });
      ['dragenter','dragover'].forEach(function(t){
        depot.addEventListener(t, function(e){ e.preventDefault(); depot.classList.add('survol'); });
      });
      ['dragleave','drop'].forEach(function(t){
        depot.addEventListener(t, function(e){ e.preventDefault(); depot.classList.remove('survol'); });
      });
      depot.addEventListener('drop', function(e){
        if(e.dataTransfer && e.dataTransfer.files) mnAjouterLogos(e.dataTransfer.files);
      });
      document.getElementById('mn-textes-oui-non').addEventListener('click', function(e){
        var b=e.target.closest('button'); if(!b) return;
        mnChoisirTextes(b.getAttribute('data-v')==='oui');
      });
      document.getElementById('mn-ajout-texte').addEventListener('click', function(){ ajouterTexteManuel({}); });
      document.getElementById('mn-pli-tl').addEventListener('toggle', function(){ if(this.open) mnMajArticlesTL(); });
    })();
    /* Fichier déjà joint (modification) : ouvrir, ou retirer tout de suite. */
    function mnLigneExistante(x){
      var row=mnLigne(x.libelle||x.nom||'Fichier', (x.libelle&&x.nom&&x.libelle!==x.nom)?x.nom+' · déjà joint':'Déjà joint', x.image, x.url);
      if(x.url){
        var ouvrir=mnEl('a','mn-retirer mn-ouvrir','↗');
        ouvrir.href=x.url; ouvrir.target='_blank'; ouvrir.rel='noopener'; ouvrir.title='Ouvrir';
        row.appendChild(ouvrir);
      }
      var del=mnEl('button','mn-retirer','✕');
      del.type='button'; del.title='Retirer ce fichier de la commande';
      del.addEventListener('click', function(){
        if(!window.confirm('Retirer « '+(x.libelle||x.nom||'ce fichier')+' » de la commande ?')) return;
        del.disabled=true; row.style.opacity='.45';
        mnRequete('DELETE','/api/admin/orders/'+encodeURIComponent(mnCtx.id)+'/fichiers/'+encodeURIComponent(x.id))
          .then(function(){ row.remove(); mnFichiersVide(); mnCtx.aRecharger=true; })
          .catch(function(e){ del.disabled=false; row.style.opacity=''; mnStatut(e.message,true); });
      });
      row.appendChild(del);
    }
    /* Suppression d'une commande manuelle (modification, étape 1) : fenêtre
       de confirmation dédiée (#mn-suppr-modal), au-dessus du formulaire. */
    function supprimerManuelle(){
      if(!mnCtx.id || !mnCtx.edition || mnCtx.envoi) return;
      document.getElementById('mn-suppr-titre').textContent='Supprimer la commande '+(mnCtx.numero||'')+' ?';
      var st=document.getElementById('mn-suppr-statut'); st.className='hint'; st.textContent='';
      var go=document.getElementById('mn-suppr-go'); go.disabled=false; go.textContent='Supprimer définitivement';
      document.getElementById('mn-suppr-modal').classList.add('open');
      setTimeout(function(){ var a=document.getElementById('mn-suppr-annuler'); if(a) a.focus(); },30);
    }
    function fermerSuppressionManuelle(){
      var go=document.getElementById('mn-suppr-go');
      if(go && go.disabled) return;   // suppression en cours
      document.getElementById('mn-suppr-modal').classList.remove('open');
    }
    function confirmerSuppressionManuelle(){
      var go=document.getElementById('mn-suppr-go'), st=document.getElementById('mn-suppr-statut');
      go.disabled=true; go.textContent='Suppression…';
      mnRequete('DELETE', '/api/admin/orders/'+encodeURIComponent(mnCtx.id)+'/manuelle')
        .then(function(){
          document.getElementById('mn-suppr-modal').classList.remove('open');
          document.getElementById('manuelle-modal').classList.remove('open');
          toast('Commande '+(mnCtx.numero||'')+' supprimée.');
          memoriserVue();
          setTimeout(function(){ location.reload(); }, 450);
        })
        .catch(function(e){
          go.disabled=false; go.textContent='Supprimer définitivement';
          st.className='hint err'; st.textContent=e.message||'Erreur réseau.';
        });
    }
    /* Échap ferme la confirmation (sans fermer le formulaire derrière). */
    document.addEventListener('keydown', function(e){
      if(e.key==='Escape' && document.getElementById('mn-suppr-modal').classList.contains('open')){
        e.stopPropagation(); fermerSuppressionManuelle();
      }
    }, true);
    /* Bouton « ✎ Modifier » d'une carte : formulaire et fichiers en data-*. */
    document.addEventListener('click', function(ev){
      var b=ev.target&&ev.target.closest?ev.target.closest('.js-modifier-manuelle'):null;
      if(!b) return;
      var f={}, fichiers=[];
      try{ f=JSON.parse(b.getAttribute('data-form')||'{}'); }catch(e){}
      try{ fichiers=JSON.parse(b.getAttribute('data-fichiers')||'[]'); }catch(e){}
      ouvrirManuelle(b.getAttribute('data-order')||'', b.getAttribute('data-numero')||'', f, fichiers);
    });
    /* Designs d'un article : en file comme les autres fichiers, liés à son bloc. */
    function mnAjouterDesigns(bloc, conteneur, liste){
      var refus=0, deja=mnCtx.file.filter(function(j){ return j.bloc===bloc && !j.logo; }).length+((bloc._designs||[]).length);
      for(var i=0;i<liste.length;i++){
        var f=liste[i];
        if(f.size>10*1024*1024 || deja>=5){ refus++; continue; }
        deja++;
        var estImage=/^image[/]/.test(f.type||'');
        var row=mnLigne(f.name, "sera joint à l'article à l'enregistrement", estImage, estImage?URL.createObjectURL(f):'', conteneur);
        var barre=mnEl('div','barre'), bs=mnEl('span'); barre.appendChild(bs); row.querySelector('.infos').appendChild(barre);
        var job={fichier:f, cat:'Design', fait:false, sous:row.querySelector('small'), barre:bs, bloc:bloc};
        mnCtx.file.push(job);
        (function(job, row){
          var del=mnEl('button','mn-retirer','✕');
          del.type='button'; del.title='Ne pas joindre ce design';
          del.addEventListener('click', function(){
            if(mnCtx.envoi) return;
            mnCtx.file=mnCtx.file.filter(function(j){ return j!==job; });
            row.remove();
          });
          row.appendChild(del);
        })(job, row);
      }
      mnStatut(refus ? refus+' fichier(s) refusé(s) : 10 Mo et 5 designs maximum par article.' : '', !!refus);
    }
    function mnCategorie(){
      var on=document.querySelector('#mn-categories .mn-cat.on');
      return on ? on.getAttribute('data-cat')||'' : '';
    }
    /* Fichiers déposés : mis en file, envoyés à l'enregistrement de la commande. */
    function mnAjouterFichiers(liste){
      var cat=mnCategorie(), refus=0;
      for(var i=0;i<liste.length;i++){
        var f=liste[i];
        if(f.size>10*1024*1024){ refus++; continue; }
        var estImage=/^image[/]/.test(f.type||'');
        var row=mnLigne(cat||f.name, (cat?f.name+' · ':'')+'sera joint à l’enregistrement', estImage, estImage?URL.createObjectURL(f):'');
        var infos=row.querySelector('.infos');
        var barre=mnEl('div','barre'), bs=mnEl('span'); barre.appendChild(bs); infos.appendChild(barre);
        var job={fichier:f, cat:cat, fait:false, sous:row.querySelector('small'), barre:bs};
        mnCtx.file.push(job);
        (function(job, row){
          var del=mnEl('button','mn-retirer','✕');
          del.type='button'; del.title='Ne pas joindre ce fichier';
          del.addEventListener('click', function(){
            if(mnCtx.envoi) return;
            mnCtx.file=mnCtx.file.filter(function(j){ return j!==job; });
            row.remove(); mnFichiersVide();
          });
          row.appendChild(del);
        })(job, row);
      }
      mnStatut(refus ? refus+' fichier(s) refusé(s) : 10 Mo maximum.' : '', !!refus);
    }
    (function(){
      var depot=document.getElementById('mn-depot'), input=document.getElementById('mn-file');
      if(!depot) return;
      input.addEventListener('change', function(){ mnAjouterFichiers(input.files||[]); input.value=''; });
      ['dragenter','dragover'].forEach(function(t){
        depot.addEventListener(t, function(e){ e.preventDefault(); depot.classList.add('survol'); });
      });
      ['dragleave','drop'].forEach(function(t){
        depot.addEventListener(t, function(e){ e.preventDefault(); depot.classList.remove('survol'); });
      });
      depot.addEventListener('drop', function(e){
        if(e.dataTransfer && e.dataTransfer.files) mnAjouterFichiers(e.dataTransfer.files);
      });
      document.getElementById('mn-categories').addEventListener('click', function(e){
        var b=e.target.closest('.mn-cat'); if(!b) return;
        this.querySelectorAll('.mn-cat').forEach(function(x){ x.classList.toggle('on', x===b); });
      });
    })();

    /* Déconnexion confirmée. Le lien de l'en-tête garde son href : sans JS,
       il déconnecte directement ; avec JS, on demande d'abord confirmation. */
    function openLogout(e){
      if(e && (e.ctrlKey || e.metaKey || e.shiftKey)) return true;
      if(e) e.preventDefault();
      document.getElementById('logout-modal').classList.add('open');
      var b=document.getElementById('logout-cancel'); if(b) b.focus();
      return false;
    }
    function closeLogout(){
      document.getElementById('logout-modal').classList.remove('open');
    }
    document.addEventListener('keydown',function(e){
      if(e.key==='Escape') closeLogout();
    });

    function closeShip(){
      document.getElementById('ship-modal').classList.remove('open');
      shipCtx=null;
    }
    function confirmShip(){
      if(!shipCtx) return;
      var st=document.getElementById('ship-status');
      var go=document.getElementById('ship-go');
      go.disabled=true; st.className='hint'; st.textContent='Expédition dans Shopify…';
      doProdStatus(shipCtx.orderId,'shipped',shipCtx.btn,{
        tracking:document.getElementById('ship-num').value.trim(),
        carrier:document.getElementById('ship-carrier').value.trim()
      },function(res){
        go.disabled=false;
        if(res && res.ok){ closeShip(); }
        else { st.className='hint err'; st.textContent=(res&&res.error)||'Échec.'; }
      });
    }

    function doProdStatus(orderId,status,btn,extra,done){
      var steps=document.getElementById('steps-'+orderId);
      if(steps) steps.querySelectorAll('.step').forEach(function(b){b.disabled=true;});

      var payload={status:status};
      if(extra){ payload.tracking=extra.tracking; payload.carrier=extra.carrier; }

      fetch('/api/admin/orders/'+encodeURIComponent(orderId)+'/status',{
        method:'POST',
        credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload)
      })
      .then(function(r){
        /* Le contrôleur répond en JSON même sur 400/502 (refus Shopify), et ce
           message est utile : on le laisse passer. En revanche une 401 ou une
           erreur générée par le proxy renvoie du HTML — r.json() lèverait
           alors une erreur de parsing incompréhensible à la place de la cause.
           Cette route déclenche le mail de confirmation au client : un
           diagnostic exact compte ici plus que partout ailleurs. */
        if(r.status===401) throw new Error('Session expirée : reconnectez-vous.');
        var ct=r.headers.get('content-type')||'';
        if(ct.indexOf('application/json')===-1){
          throw new Error('Le serveur a répondu ' + r.status + '.');
        }
        return r.json();
      })
      .then(function(res){
        if(!res.ok){
          /* Shopify a refusé : on NE marque PAS la commande expédiée, sinon le
             dashboard mentirait (le client n'a rien reçu). */
          if(done){ done(res); return; }
          throw new Error(res.error||'Échec');
        }
        // Étape active
        if(steps) steps.querySelectorAll('.step').forEach(function(b){
          b.classList.toggle('active', b===btn);
        });
        // Pastille de l'en-tête
        var card=document.getElementById('card-'+orderId);
        if(card){
          card.setAttribute('data-prod',status);
          var pill=card.querySelector('.pill.prod');
          if(pill){
            pill.className='pill prod '+(PROD_CLS[status]||'todo');
            pill.textContent=PROD_LBL[status]||status;
          }
        }
        filterCards();
        if(res.shopify) toast(res.shopify);
        // Shopify ne sait pas revenir en arrière : la synchro rétablira le
        // statut précédent. On le dit plutôt que de laisser la correction
        // disparaître silencieusement deux minutes plus tard.
        if(res.notice) toast(res.notice);
        if(done) done(res);
      })
      .catch(function(e){
        if(done) done({ok:false,error:e.message});
        else alert('Impossible de changer le statut : '+e.message);
      })
      .finally(function(){
        if(steps) steps.querySelectorAll('.step').forEach(function(b){b.disabled=false;});
      });
    }

    /* Message éphémère (confirmation d'expédition). */
    function toast(msg){
      var t=document.getElementById('toast');
      t.textContent=msg; t.classList.add('show');
      setTimeout(function(){t.classList.remove('show');},4500);
    }

    /* ── Note interne ── */
    function saveNote(orderId){
      var input=document.getElementById('note-'+orderId);
      var st=document.getElementById('note-status-'+orderId);
      if(!input) return;
      /* Verrou anti double-envoi : sans lui, deux clics rapides lançaient deux
         POST concurrents et le dernier arrivé écrasait l'autre. */
      if(input.dataset.saving==='1') return;
      input.dataset.saving='1';
      st.className='hint'; st.textContent='Enregistrement…';
      fetch('/api/admin/orders/'+encodeURIComponent(orderId)+'/note',{
        method:'POST',
        credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({note:input.value})
      })
      .then(function(r){
        /* fetch ne rejette PAS sur une erreur HTTP : sans ce test, une 401
           (session expirée) ou une 502 du proxy tombait dans .catch en
           essayant de parser du HTML, et le message affiché devenait
           « Erreur réseau » — un diagnostic faux, qui envoyait chercher le
           problème du mauvais côté. */
        if(r.status===401) throw new Error('Session expirée : reconnectez-vous.');
        if(!r.ok) throw new Error('Le serveur a répondu ' + r.status + '.');
        return r.json();
      })
      .then(function(res){
        if(res.ok){ st.className='hint ok'; st.textContent='Note enregistrée.'; }
        else { st.className='hint err'; st.textContent=res.error||"Échec de l'enregistrement."; }
        setTimeout(function(){st.textContent='';},2200);
      })
      .catch(function(e){
        st.className='hint err';
        st.textContent=e.message||'Erreur réseau.';
      })
      .then(function(){ input.dataset.saving=''; });
    }

    /* ── Fichiers joints (BAT signé, maquette…) ──
       XMLHttpRequest et non fetch : seul lui donne la progression de l'envoi.
       Le serveur renvoie la liste déjà rendue (html), remplacée sur place. */
    function fjStatut(orderId, msg, err){
      var st=document.getElementById('fj-statut-'+orderId);
      if(!st) return;
      st.className=err?'hint err':'hint ok'; st.textContent=msg||'';
      if(!err&&msg) setTimeout(function(){ if(st.textContent===msg) st.textContent=''; },2600);
    }
    function fjReponse(xhr){
      var res=null;
      try{ res=JSON.parse(xhr.responseText); }catch(e){}
      if(xhr.status===401) return {ok:false,error:'Session expirée : reconnectez-vous.'};
      if(xhr.status===413) return {ok:false,error:'Fichier trop lourd (10 Mo maximum).'};
      if(!res) return {ok:false,error:'Le serveur a répondu '+xhr.status+'.'};
      if(xhr.status>=400&&res.ok!==false) res.ok=false;
      if(!res.ok&&!res.error&&res.message) res.error=String(res.message);
      return res;
    }
    function fjEnvoyer(orderId, fichier){
      var bloc=document.querySelector('.fj[data-order="'+orderId+'"]');
      var barre=document.getElementById('fj-barre-'+orderId);
      var lib=document.getElementById('fj-libelle-'+orderId);
      if(!bloc||bloc.classList.contains('fj-envoi')) return;
      if(fichier.size>10*1024*1024){ fjStatut(orderId,'Fichier trop lourd (10 Mo maximum).',true); return; }
      var fd=new FormData();
      fd.append('file',fichier);
      fd.append('libelle',lib?lib.value:'');
      bloc.classList.add('fj-envoi');
      if(barre){ barre.hidden=false; barre.firstChild.style.width='0%'; }
      fjStatut(orderId,'Envoi de « '+fichier.name+' »…',false);
      var xhr=new XMLHttpRequest();
      xhr.open('POST','/api/admin/orders/'+encodeURIComponent(orderId)+'/fichiers');
      xhr.withCredentials=true;
      xhr.upload.onprogress=function(e){
        if(e.lengthComputable&&barre) barre.firstChild.style.width=Math.round(e.loaded*100/e.total)+'%';
      };
      xhr.onload=function(){
        var res=fjReponse(xhr);
        if(res.ok){
          var liste=document.getElementById('fj-liste-'+orderId);
          if(liste&&res.html) liste.innerHTML=res.html;
          if(lib) lib.value='';
          fjStatut(orderId,'Fichier joint.',false);
        } else fjStatut(orderId,res.error||"Échec de l'envoi.",true);
      };
      xhr.onerror=function(){ fjStatut(orderId,'Erreur réseau : fichier non envoyé.',true); };
      xhr.onloadend=function(){
        bloc.classList.remove('fj-envoi');
        if(barre) barre.hidden=true;
      };
      xhr.send(fd);
    }
    function fjRetirer(btn){
      var orderId=btn.getAttribute('data-order')||'';
      var fichierId=btn.getAttribute('data-fichier')||'';
      if(!window.confirm('Retirer « '+(btn.getAttribute('data-libelle')||'ce fichier')+' » de la commande ?\\nLe fichier sera supprimé définitivement.')) return;
      var ligne=btn.closest('.fj-ligne');
      if(ligne) ligne.classList.add('fj-retrait');
      btn.disabled=true;
      var xhr=new XMLHttpRequest();
      xhr.open('DELETE','/api/admin/orders/'+encodeURIComponent(orderId)+'/fichiers/'+encodeURIComponent(fichierId));
      xhr.withCredentials=true;
      xhr.onload=function(){
        var res=fjReponse(xhr);
        if(res.ok){
          var liste=document.getElementById('fj-liste-'+orderId);
          if(liste&&res.html) liste.innerHTML=res.html;
          fjStatut(orderId,'Fichier retiré.',false);
        } else {
          if(ligne) ligne.classList.remove('fj-retrait');
          btn.disabled=false;
          fjStatut(orderId,res.error||'Échec du retrait.',true);
        }
      };
      xhr.onerror=function(){
        if(ligne) ligne.classList.remove('fj-retrait');
        btn.disabled=false;
        fjStatut(orderId,'Erreur réseau : fichier non retiré.',true);
      };
      xhr.send();
    }
    document.addEventListener('change', function(ev){
      var t=ev.target;
      if(!t||!t.classList||!t.classList.contains('fj-file')) return;
      var f=t.files&&t.files[0];
      if(f) fjEnvoyer(t.getAttribute('data-order')||'', f);
      t.value='';
    });
    document.addEventListener('click', function(ev){
      var b=ev.target&&ev.target.closest?ev.target.closest('.fj-suppr'):null;
      if(b){ ev.preventDefault(); fjRetirer(b); }
    });

    /* ── Relance d'un devis impayé ── */
    function remindQuote(quoteId,btn){
      var original=btn.textContent;
      btn.disabled=true; btn.textContent='Envoi…';
      fetch('/api/admin/quotes/'+encodeURIComponent(quoteId)+'/remind',{method:'POST'})
      .then(function(r){return r.json();})
      .then(function(res){
        if(res.ok){
          btn.textContent='Relance envoyée';
          setTimeout(function(){btn.disabled=false;btn.textContent=original;},2500);
        }else{
          btn.disabled=false; btn.textContent=original;
          alert('Relance impossible : '+(res.error||''));
        }
      })
      .catch(function(e){
        btn.disabled=false; btn.textContent=original;
        alert('Erreur réseau : '+e.message);
      });
    }

    /* Filtres SERVEUR (période, tri) : ils rechargent la page avec la query.
       On lit tous les .filter-sel de la page, car ils ne sont plus tous dans
       #filters (la période est descendue près du filtre de statut). Le select de
       statut n'a pas d'attribut name : il est purement client, donc ignoré. */
    function applyFilters(dd){
      /* Filtre SERVEUR (période…) : la page se recharge. En attendant, spinner
         sur le menu et liste estompée — sinon rien ne bouge pendant le
         chargement et le clic semble ignoré. */
      if(dd && dd.classList) dd.classList.add('f-loading');
      var actif=document.querySelector('.panel.active');
      if(actif) actif.classList.add('f-attente');
      var p=new URLSearchParams();
      // Les menus .dd portent leur clé (data-name) et leur valeur (data-value).
      // Ceux sans data-name sont des filtres client : on les ignore ici.
      document.querySelectorAll('.dd[data-name]').forEach(function(d){
        var name=d.getAttribute('data-name');
        var val=d.getAttribute('data-value');
        if(!name) return;
        if(val && val!=='all' && val!=='date_desc') p.set(name,val);
      });
      var qs=p.toString();
      window.location.href='/api/admin'+(qs?('?'+qs):'');
    }

    /* ── Export CSV : reprend les filtres affichés ── */
    function toggleExport(){
      document.getElementById('export-menu').classList.toggle('open');
    }
    document.addEventListener('click',function(e){
      var w=document.querySelector('.export-wrap');
      if(w && !w.contains(e.target))
        document.getElementById('export-menu').classList.remove('open');
    });
    function exportCsv(type){
      var p=new URLSearchParams(window.location.search);
      p.set('type',type);
      window.location.href='/api/admin/export.csv?'+p.toString();
      document.getElementById('export-menu').classList.remove('open');
      return false;
    }

    /* ── Menu « Paramètres » : Prix, Réglages, Admins, Compte, Thème ── */
    function closeCog(){
      var m=document.getElementById('cog-menu');
      if(!m) return;
      m.classList.remove('open');
      m.parentNode.classList.remove('open');
      document.getElementById('cog-btn').setAttribute('aria-expanded','false');
    }
    function toggleCog(e){
      e.stopPropagation();                              // sinon le doc referme aussitôt
      var m=document.getElementById('cog-menu');
      var ouvert=m.classList.toggle('open');
      m.parentNode.classList.toggle('open',ouvert);
      document.getElementById('cog-btn').setAttribute('aria-expanded',ouvert?'true':'false');
      /* En mobile le panneau est en position:fixed et la barre a une hauteur
         libre (deux lignes) : on mesure plutôt que de supposer. Inutilisé sur
         grand écran, où le panneau est ancré sur son bouton. */
      if(ouvert){
        var bar=document.querySelector('.topbar');
        if(bar) m.style.setProperty('--cog-top',(bar.getBoundingClientRect().bottom+8)+'px');
      }
      /* Un seul panneau ouvert à la fois dans la barre. */
      document.getElementById('notif-pop').classList.remove('open');
    }
    /* Toute entrée du menu referme d'abord : sans quoi le panneau resterait
       ouvert derrière la modale, et réapparaîtrait à sa fermeture. */
    function fromCog(action){ closeCog(); action(); }

    /* ── Notifications : panneau déroulant sous la cloche ── */
    function toggleNotifs(e){
      e.stopPropagation();                              // sinon le doc referme aussitôt
      document.getElementById('notif-pop').classList.toggle('open');
      document.getElementById('export-menu').classList.remove('open');
      closeCog();
    }
    /* Clic à l'extérieur, ou Échap : on referme. */
    document.addEventListener('click',function(e){
      var w=document.querySelector('.bell-wrap');
      if(w && !w.contains(e.target))
        document.getElementById('notif-pop').classList.remove('open');
      var c=document.querySelector('.menu-wrap');
      if(c && !c.contains(e.target)) closeCog();
    });
    document.addEventListener('keydown',function(e){
      if(e.key==='Escape'){
        document.getElementById('notif-pop').classList.remove('open');
        closeCog();
      }
    });

    /* Depuis une notification : ouvrir le bon onglet, dérouler la carte. */
    function gotoCard(tab,cardId){
      document.getElementById('notif-pop').classList.remove('open');
      var t=document.querySelector('.tab[data-tab="'+tab+'"]');
      if(t) t.click();
      /* Onglet Devis : le sous-filtre « à traiter » masque les devis payés. */
      if(tab==='quotes'){
        var all=document.querySelector('#quote-filters .chip-filter[data-qf="all"]');
        if(all) filterQuotes(all);
      }
      var card=document.getElementById(cardId);
      if(!card) return;
      card.classList.add('open');
      card.scrollIntoView({behavior:'smooth',block:'center'});
      card.classList.remove('flash');
      void card.offsetWidth;                            // relance l'animation
      card.classList.add('flash');
      /* Ouverte depuis une notification : elle est lue immédiatement aussi. */
      markCardSeen(card);
    }

    /* Marquer toutes les nouveautés comme lues. */
    function markSeen(){
      var bell=document.getElementById('bell-btn');
      var dot=bell.querySelector('.bell-dot');
      if(!dot) return;                                  // rien de neuf
      fetch('/api/admin/seen',{
        method:'POST',
        credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(UNSEEN)
      }).then(function(r){
        /* fetch ne rejette PAS sur un 401 ou un 500 : sans ce test, l'UI
           retirait les badges et affichait « Vous êtes à jour » alors que le
           serveur avait refusé. Une session expirée pendant la nuit suffisait :
           l'admin croyait avoir traité des commandes qu'il ne reverrait plus. */
        if(!r.ok) throw new Error('HTTP '+r.status);
        dot.remove();
        document.querySelectorAll('.badge-new').forEach(function(b){b.remove();});
        var clear=document.querySelector('.notif-clear');
        if(clear) clear.remove();
        document.getElementById('notif-list').innerHTML=
          '<div class="notif-empty"><div class="ico">&#10003;</div>'+
          '<p>Rien de nouveau.</p><small>Vous êtes à jour.</small></div>';
      }).catch(function(){
        /* On ne touche à RIEN : les badges restent, l'état affiché continue de
           refléter la base. */
        showAlert('Marquage impossible',
          'Les nouveautés restent non lues. Rechargez la page et réessayez.',
          'error');
      });
    }

    /* ═══════════════ Modale de confirmation (succès / erreur) ═══════════════ */

    var ICO_OK='<svg width="34" height="34" viewBox="0 0 24 24" fill="none" '+
      'stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">'+
      '<path d="M20 6L9 17l-5-5"/></svg>';
    var ICO_ERR='<svg width="34" height="34" viewBox="0 0 24 24" fill="none" '+
      'stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">'+
      '<path d="M18 6L6 18M6 6l12 12"/></svg>';

    /**
     * Affiche une confirmation centrée.
     * @param title  titre court
     * @param text   détail (optionnel)
     * @param type   'success' (défaut) ou 'error'
     */
    function showAlert(title, text, type){
      var m=document.getElementById('alert-modal');
      if(!m) return;
      var isErr = type==='error';
      m.classList.toggle('is-error', isErr);
      document.getElementById('alert-ico').innerHTML = isErr ? ICO_ERR : ICO_OK;
      document.getElementById('alert-title').textContent = title || (isErr?'Échec':'Enregistré');
      var p=document.getElementById('alert-text');
      p.textContent = text || '';
      p.style.display = text ? '' : 'none';
      m.classList.add('open');
    }
    function closeAlert(){
      var m=document.getElementById('alert-modal');
      if(m) m.classList.remove('open');
    }
    /* Échap ferme la confirmation. */
    document.addEventListener('keydown',function(e){
      if(e.key==='Escape') closeAlert();
    });

    /* ═══════════════ Mon compte : changer mon mot de passe ═══════════════ */

    function openAccount(){
      ['acc-cur','acc-new','acc-new2'].forEach(function(id){
        var el=document.getElementById(id); if(el) el.value='';
      });
      document.getElementById('acc-modal').classList.add('open');
      var f=document.getElementById('acc-cur'); if(f) f.focus();
    }
    function closeAccount(){
      document.getElementById('acc-modal').classList.remove('open');
    }

    async function saveOwnPassword(){
      var cur=document.getElementById('acc-cur').value;
      var pwd=document.getElementById('acc-new').value;
      var pwd2=document.getElementById('acc-new2').value;
      var btn=document.getElementById('acc-save');

      // Contrôles côté client : messages immédiats, sans aller-retour serveur.
      if(!cur){ showAlert('Champ manquant','Saisissez votre mot de passe actuel.','error');
        document.getElementById('acc-cur').focus(); return; }
      if(pwd.length<8){ showAlert('Mot de passe trop court',
        'Le nouveau mot de passe doit faire au moins 8 caractères.','error');
        document.getElementById('acc-new').focus(); return; }
      if(pwd!==pwd2){ showAlert('Confirmation différente',
        'Les deux nouveaux mots de passe ne correspondent pas.','error');
        document.getElementById('acc-new2').focus(); return; }

      btn.disabled=true;
      try{
        var r=await fetch('/api/admin/me/password',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          credentials:'same-origin',
          body:JSON.stringify({currentPassword:cur,newPassword:pwd})
        });
        var d=await r.json();
        btn.disabled=false;
        if(!d.ok){ showAlert('Échec', d.error||'Le mot de passe n\\'a pas été changé.','error'); return; }
        closeAccount();

        /* Déconnexion après changement de mot de passe.

           La session en cours reste techniquement valide, mais elle a été
           ouverte avec l'ANCIEN mot de passe : la garder revient à laisser
           active une authentification que l'admin vient justement de révoquer.
           C'est le comportement attendu partout ailleurs, et il compte
           doublement si le changement fait suite à une compromission.

           5 secondes affichées plutôt qu'une redirection sèche : l'admin doit
           voir que l'opération a réussi avant de se retrouver sur l'écran de
           connexion — sinon le retour au login se lit comme un échec. */
        var reste = 5;
        var msg = function () {
          return 'Utilisez le nouveau mot de passe à votre prochaine connexion.\\n' +
                 'Déconnexion dans ' + reste + ' seconde' + (reste > 1 ? 's' : '') + '…';
        };
        showAlert('Mot de passe changé', msg());

        /* Le bouton de la modale d'alerte fermerait la fenêtre sans annuler le
           compte à rebours : on le neutralise, la déconnexion étant de toute
           façon inévitable. */
        var btnAlert = document.querySelector('#alert-modal .btn');
        if (btnAlert) { btnAlert.disabled = true; btnAlert.style.opacity = '.5'; }

        var tic = setInterval(function () {
          reste--;
          if (reste > 0) { showAlert('Mot de passe changé', msg()); return; }
          clearInterval(tic);
          /* Même route que le lien « Déconnexion » de l'en-tête : elle supprime
             le cookie côté serveur puis redirige vers l'écran de connexion. */
          window.location.href = '/api/admin/logout';
        }, 1000);
      }catch(e){
        btn.disabled=false;
        showAlert('Erreur réseau', e.message, 'error');
      }
    }

    /* ═══════════════════ Prix du configurateur ═══════════════════ */

    var PRICE_KEYS=[];   // ordre des produits, fourni par le serveur
    var PRICE_TIERS={};  // grilles dégressives chargées, par produit
    var PRICE_QUOTE_ONLY=[]; // produits sur devis : ni champ, ni grille

    /* ═══════════════════ Chiffre d'affaires par mois / par jour ═══════════════════
       GET /api/admin/ca (ca-periodes.ts). En vue par mois, cliquer un mois
       ouvre ses jours ; « Retour à l'année » revient. L'état reste tant que la
       page est ouverte. */
    var caEtat = { vue: 'mois', annee: null, mois: null };
    var CA_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    var CA_MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    function caEuro(n){
      return Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
    }
    function caEl(tag, cls, texte){
      var el = document.createElement(tag);
      if (cls) el.className = cls;
      if (texte !== undefined) el.textContent = texte;
      return el;
    }
    function openCa(){
      document.getElementById('ca-modal').classList.add('open');
      chargerCa();
    }
    function closeCa(){
      document.getElementById('ca-modal').classList.remove('open');
    }
    function caVue(v){
      caEtat.vue = v;
      if (v === 'mois') caEtat.mois = null;
      chargerCa();
    }
    function caChoix(val){
      if (caEtat.vue === 'mois') { caEtat.annee = Number(val); }
      else { var p = String(val).split('-'); caEtat.annee = Number(p[0]); caEtat.mois = Number(p[1]); }
      chargerCa();
    }
    function caUrl(base){
      var p = '?vue=' + caEtat.vue;
      if (caEtat.annee) p += '&annee=' + caEtat.annee;
      if (caEtat.vue === 'jour' && caEtat.mois) p += '&mois=' + caEtat.mois;
      return base + p;
    }
    function caEvolution(e){
      if (e === null || e === undefined) return caEl('span', '', '—');
      return caEl('span', e >= 0 ? 'ca-up' : 'ca-down', (e > 0 ? '+' : '') + String(e).replace('.', ',') + ' %');
    }
    function chargerCa(){
      var graph = document.getElementById('ca-graph');
      graph.innerHTML = '<p class="hint">Chargement…</p>';
      fetch(caUrl('/api/admin/ca'), { credentials: 'same-origin' })
        .then(function(r){ return r.json(); })
        .then(function(d){
          if (!d || !d.ok) { graph.innerHTML = ''; graph.appendChild(caEl('p', 'hint', (d && d.error) || 'Chiffre d’affaires indisponible.')); return; }
          caEtat.vue = d.vue; caEtat.annee = d.annee; caEtat.mois = d.mois;
          afficherCa(d);
        })
        .catch(function(){ graph.innerHTML = ''; graph.appendChild(caEl('p', 'hint', 'Le serveur n’a pas répondu.')); });
    }
    function afficherCa(d){
      var parMois = d.vue === 'mois';
      document.getElementById('ca-vue-mois').className = parMois ? 'on' : '';
      document.getElementById('ca-vue-jour').className = parMois ? '' : 'on';
      document.getElementById('ca-retour').style.display = parMois ? 'none' : '';
      document.getElementById('ca-csv').setAttribute('href', caUrl('/api/admin/ca.csv'));

      /* Période : années (par mois) ou mois de ces années (par jour), sans futur. */
      var sel = document.getElementById('ca-periode');
      sel.innerHTML = '';
      var auj = new Date();
      (d.annees || [d.annee]).forEach(function(a){
        if (parMois) {
          var o = caEl('option', '', String(a)); o.value = String(a);
          if (a === d.annee) o.selected = true;
          sel.appendChild(o);
          return;
        }
        for (var m = 12; m >= 1; m--) {
          if (a === auj.getFullYear() && m > auj.getMonth() + 1) continue;
          var om = caEl('option', '', CA_MOIS[m - 1] + ' ' + a); om.value = a + '-' + m;
          if (a === d.annee && m === d.mois) om.selected = true;
          sel.appendChild(om);
        }
      });

      /* Résumé. */
      var res = document.getElementById('ca-resume');
      res.innerHTML = '';
      var bloc = function(titre, valeur, extra){
        var dv = caEl('div', '');
        dv.appendChild(caEl('b', '', valeur));
        dv.appendChild(document.createTextNode(titre));
        if (extra) { dv.appendChild(document.createTextNode(' · ')); dv.appendChild(extra); }
        res.appendChild(dv);
      };
      var t = d.bilan.total;
      var titrePeriode = parMois ? 'Total ' + d.annee : 'Total ' + CA_MOIS[d.mois - 1] + ' ' + d.annee;
      var comp = null;
      if (parMois && d.precedent && d.precedent.caTtc > 0) {
        var e = Math.round((t.caTtc - d.precedent.caTtc) / d.precedent.caTtc * 1000) / 10;
        comp = caEvolution(e);
      }
      bloc(titrePeriode + ' (TTC)', caEuro(t.caTtc), comp);
      bloc('Commandes', String(t.nbCommandes));
      bloc('Panier moyen', caEuro(t.panierMoyen));
      if (parMois && d.precedent) bloc('Année ' + (d.annee - 1), caEuro(d.precedent.caTtc));

      /* Graphique en barres. */
      var graph = document.getElementById('ca-graph');
      var axe = document.getElementById('ca-axe');
      graph.innerHTML = ''; axe.innerHTML = '';
      var max = 0;
      d.bilan.lignes.forEach(function(l){ if (l.caTtc > max) max = l.caTtc; });
      var libelle = function(l){ return parMois ? CA_MOIS[l.numero - 1] + ' ' + d.annee : l.numero + ' ' + CA_MOIS[d.mois - 1]; };
      var ouvrirMois = function(l){
        return function(){ if (!l.futur) { caEtat.vue = 'jour'; caEtat.mois = l.numero; chargerCa(); } };
      };
      d.bilan.lignes.forEach(function(l){
        var col = caEl('div', 'ca-col' + (l.courant ? ' courant' : '') + (l.futur ? ' futur' : '') + (parMois && !l.futur ? ' clic' : ''));
        col.title = libelle(l) + ' : ' + caEuro(l.caTtc) + ' (' + l.nbCommandes + ' commande' + (l.nbCommandes > 1 ? 's' : '') + ')';
        var barre = caEl('div', 'ca-barre');
        barre.style.height = (max > 0 ? Math.max(1, Math.round(l.caTtc / max * 100)) : 1) + '%';
        col.appendChild(barre);
        if (parMois) col.addEventListener('click', ouvrirMois(l));
        graph.appendChild(col);
        var lab = parMois ? CA_MOIS_COURT[l.numero - 1] : ((l.numero === 1 || l.numero % 5 === 0 || l.courant) ? String(l.numero) : '');
        axe.appendChild(caEl('span', l.courant ? 'courant' : '', lab));
      });

      /* Tableau. */
      var tab = document.getElementById('ca-table');
      tab.innerHTML = '';
      var tete = caEl('tr', '');
      [parMois ? 'Mois' : 'Jour', 'Commandes', 'CA TTC', 'Panier moyen'].concat(parMois ? ['Évolution'] : []).forEach(function(x){ tete.appendChild(caEl('th', '', x)); });
      var thead = caEl('thead', ''); thead.appendChild(tete); tab.appendChild(thead);
      var tbody = caEl('tbody', '');
      d.bilan.lignes.forEach(function(l){
        var tr = caEl('tr', (l.courant ? 'courant ' : '') + (l.futur ? 'futur ' : '') + (parMois && !l.futur ? 'clic' : ''));
        tr.appendChild(caEl('td', '', parMois ? CA_MOIS[l.numero - 1].charAt(0).toUpperCase() + CA_MOIS[l.numero - 1].slice(1) : libelle(l)));
        tr.appendChild(caEl('td', '', l.futur ? '' : String(l.nbCommandes)));
        tr.appendChild(caEl('td', '', l.futur ? '' : caEuro(l.caTtc)));
        tr.appendChild(caEl('td', '', l.futur || !l.nbCommandes ? '' : caEuro(l.panierMoyen)));
        if (parMois) { var te = caEl('td', ''); if (!l.futur) te.appendChild(caEvolution(l.evolution)); tr.appendChild(te); }
        if (parMois) tr.addEventListener('click', ouvrirMois(l));
        tbody.appendChild(tr);
      });
      var tot = caEl('tr', 'total');
      tot.appendChild(caEl('td', '', 'Total'));
      tot.appendChild(caEl('td', '', String(t.nbCommandes)));
      tot.appendChild(caEl('td', '', caEuro(t.caTtc)));
      tot.appendChild(caEl('td', '', t.nbCommandes ? caEuro(t.panierMoyen) : ''));
      if (parMois) tot.appendChild(caEl('td', ''));
      tbody.appendChild(tot);
      tab.appendChild(tbody);
    }
    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape' && document.getElementById('ca-modal').classList.contains('open')) closeCa();
    });

    /* ═══════════════════ Délais de production ═══════════════════ */
    var delaisProduits = [];
    function openDelais(){
      document.getElementById('delais-modal').classList.add('open');
      loadDelais();
    }
    function closeDelais(){
      document.getElementById('delais-modal').classList.remove('open');
    }
    function delaisEsc(v){
      return String(v == null ? '' : v).split('&').join('&amp;').split('<').join('&lt;')
        .split('>').join('&gt;').split('"').join('&quot;');
    }
    var DELAIS_GROUPES = [
      { titre: 'Textiles', note: 'Délai selon la quantité commandée', produits: ['sweatshirt', 'tshirt', 'tshirt_polyester'] },
      { titre: 'Atelier', note: 'Patchs, coins et drapeaux', produits: ['patches', 'coins', 'drapeaux'] }
    ];
    /* « 2-3 semaines » -> { n: '2-3', u: 'semaines' } ; unité par défaut : semaines. */
    var DELAIS_UNITES = ['jours', 'semaines', 'mois'];
    function delaisDecouper(txt){
      var t = String(txt || '').trim();
      var m = t.match(/^(.*?)[ ]*(jours?|semaines?|mois)$/i);
      if(!m) return { n: t, u: 'semaines' };
      var u = m[2].toLowerCase();
      if(u === 'jour') u = 'jours';
      if(u === 'semaine') u = 'semaines';
      return { n: m[1].trim(), u: u };
    }
    function delaisChamp(id, txt, exemple){
      var d = delaisDecouper(txt);
      return '<div class="dl-dur" id="' + id + '">' +
          '<input id="' + id + '-n" maxlength="20" inputmode="text" placeholder="' + exemple + '" value="' + delaisEsc(d.n) + '">' +
          '<select id="' + id + '-u" aria-label="Unité">' +
            DELAIS_UNITES.map(function(u){ return '<option value="' + u + '"' + (u === d.u ? ' selected' : '') + '>' + u + '</option>'; }).join('') +
          '</select>' +
        '</div>';
    }
    /* Relit un champ durée. '' si le nombre est vide ou sans chiffre.
       Une seule unité -> singulier (« 1 semaine »). */
    function delaisLire(id){
      var n = document.getElementById(id + '-n').value.trim();
      var u = document.getElementById(id + '-u').value;
      if(!n || !/[0-9]/.test(n)) return '';
      if(n === '1' && u !== 'mois') u = u.slice(0, -1);
      return n + ' ' + u;
    }
    function delaisBascule(p, on){
      document.getElementById('dl-big-' + p).classList.toggle('on', on);
    }
    function delaisCarte(p, nom, x){
      var avecGrand = x.seuil != null && x.grand;
      return '<div class="dl-card">' +
          '<div class="dl-main">' +
            '<label class="dl-name" for="dl-delai-' + p + '">' + delaisEsc(nom) + '</label>' +
            '<div class="dl-field">' +
              delaisChamp('dl-delai-' + p, x.delai, 'ex. 2-3') +
            '</div>' +
          '</div>' +
          '<label class="dl-toggle">' +
            '<input type="checkbox" id="dl-on-' + p + '" data-p="' + p + '"' + (avecGrand ? ' checked' : '') +
              ' onchange="delaisBascule(this.dataset.p, this.checked)">' +
            'Délai différent pour les grandes commandes' +
          '</label>' +
          '<div class="dl-big' + (avecGrand ? ' on' : '') + '" id="dl-big-' + p + '">' +
            'Au-delà de' +
            '<input class="price-input mono dl-seuil" id="dl-seuil-' + p + '" type="number" min="1" step="1" value="' + delaisEsc(x.seuil == null ? 10 : x.seuil) + '">' +
            'pièces :' +
            delaisChamp('dl-grand-' + p, x.grand || '', 'ex. 3-4') +
          '</div>' +
        '</div>';
    }
    async function loadDelais(){
      var box = document.getElementById('delais-list');
      document.getElementById('delais-status').textContent = '';
      box.innerHTML = '<p class="hint">Chargement…</p>';
      try{
        var r = await fetch('/api/admin/delais', { credentials: 'same-origin' });
        var d = await r.json();
        if(!d.ok){ box.innerHTML = '<p class="hint">Impossible de charger les délais.</p>'; return; }
        delaisProduits = d.produits || [];
        box.innerHTML = DELAIS_GROUPES.map(function(g){
          var cartes = g.produits.filter(function(p){ return delaisProduits.indexOf(p) !== -1; })
            .map(function(p){ return delaisCarte(p, d.libelles[p] || p, d.delais[p] || {}); }).join('');
          return '<div class="dl-group"><div class="dl-group-head">' +
              '<span class="dl-group-title">' + delaisEsc(g.titre) + '</span>' +
              '<span class="dl-group-note">' + delaisEsc(g.note) + '</span>' +
            '</div>' + cartes + '</div>';
        }).join('');
      }catch(e){
        box.innerHTML = '<p class="hint">Impossible de charger les délais.</p>';
      }
    }
    async function saveDelais(){
      var btn = document.getElementById('delais-save');
      var st = document.getElementById('delais-status');
      var body = {}, manque = 0;
      document.querySelectorAll('#delais-list .dl-err').forEach(function(el){ el.classList.remove('dl-err'); });
      delaisProduits.forEach(function(p){
        var delai = delaisLire('dl-delai-' + p);
        var on = document.getElementById('dl-on-' + p).checked;
        var seuil = document.getElementById('dl-seuil-' + p);
        var grand = on ? delaisLire('dl-grand-' + p) : '';
        if(!delai){ document.getElementById('dl-delai-' + p).classList.add('dl-err'); manque++; }
        if(on && !grand){ document.getElementById('dl-grand-' + p).classList.add('dl-err'); manque++; }
        if(on && !(Number(seuil.value) >= 1)){ seuil.classList.add('dl-err'); manque++; }
        body[p] = {
          delai: delai,
          seuil: on ? Number(seuil.value) : null,
          grand: on ? grand : null
        };
      });
      if(manque){
        st.className = 'hint'; st.style.color = 'var(--danger)';
        st.textContent = 'Complétez les champs en rouge avant d’enregistrer.';
        return;
      }
      st.style.color = ''; btn.disabled = true; st.className = 'hint'; st.textContent = 'Enregistrement…';
      try{
        var r = await fetch('/api/admin/delais', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(body)
        });
        var d = await r.json();
        btn.disabled = false; st.textContent = '';
        if(!d.ok){
          showAlert('Délais non enregistrés', d.error || "Les délais n'ont pas pu être enregistrés.", 'error');
          return;
        }
        closeDelais();
        showAlert('Délais mis à jour', 'Les nouveaux délais sont affichés dans le configurateur.');
      }catch(e){
        btn.disabled = false; st.textContent = '';
        showAlert('Erreur', "Le serveur n'a pas répondu. Réessayez.", 'error');
      }
    }

    function openPricing(){
      document.getElementById('price-modal').classList.add('open');
      loadPricing();
    }
    function closePricing(){
      document.getElementById('price-modal').classList.remove('open');
    }

    /* ── Réglages de l'atelier ─────────────────────────────────────────────
       Nommée saveSettingsModal et non saveSettings : ce script est inline et
       vit dans la portée globale de la page, où un nom générique finit par
       rencontrer son homonyme. Le suffixe dit d'où vient la fonction.

       (Aucun accent grave dans ce fichier : tout le dashboard est un template
       string TypeScript, une paire de backticks y refermerait la chaîne.) */
    function openSettings(){
      document.getElementById('set-modal').classList.add('open');
      /* Remise à zéro avant l'appel réseau : si le chargement échoue, la
         modale afficherait sinon l'état de l'ouverture précédente. */
      var box=document.getElementById('set-maintenance');
      if(box) box.checked=false;
      refreshMaintenanceUI();
      loadSettings();
    }
    function closeSettings(){
      document.getElementById('set-modal').classList.remove('open');
    }

    /* Aligne le bandeau, la description et l'avertissement sur la position de
       l'interrupteur. Appelée au chargement ET à chaque bascule : l'écran
       montre alors ce que l'enregistrement VA produire, pas l'état enregistré
       — sans quoi on lirait "ouvert" en poussant l'interrupteur sur fermé. */
    function refreshMaintenanceUI(){
      var box=document.getElementById('set-maintenance');
      var state=document.getElementById('mnt-state');
      var title=document.getElementById('mnt-state-title');
      var desc=document.getElementById('mnt-state-desc');
      var row=document.getElementById('mnt-row-desc');
      var warn=document.getElementById('mnt-warn');
      if(!box||!state) return;
      var on=!!box.checked;
      state.setAttribute('data-on', on?'1':'0');
      if(title) title.textContent = on
        ? 'Maintenance actuellement activée'
        : 'Configurateur actuellement ouvert';
      if(desc) desc.textContent = on
        ? "Les visiteurs voient l'écran d'attente à la place du configurateur."
        : 'Les clients peuvent personnaliser et commander normalement.';
      if(row) row.textContent = on
        ? 'Le configurateur est temporairement fermé.'
        : 'Le configurateur est accessible aux clients.';
      if(warn) warn.classList.toggle('show', on);
    }

    async function loadSettings(){
      var box=document.getElementById('set-maintenance');
      var st=document.getElementById('set-status');
      if(st) st.textContent='';
      if(!box) return;
      /* Désactivée le temps du chargement : cocher avant que l'état réel soit
         connu aurait enregistré une valeur devinée. */
      box.disabled=true;
      /* Branché une seule fois, même si la modale est rouverte dix fois : sans
         ce garde, chaque ouverture ajouterait un écouteur de plus. */
      if(!box.dataset.mntBound){
        box.addEventListener('change', refreshMaintenanceUI);
        box.dataset.mntBound='1';
      }
      try{
        var r=await fetch('/api/admin/settings',{credentials:'same-origin'});
        var d=await r.json();
        if(!d.ok||!d.settings){ if(st) st.textContent=d.error||'Réglages indisponibles.'; return; }
        box.checked=!!d.settings.maintenanceEnabled;
        box.disabled=false;
        refreshMaintenanceUI();
      }catch(e){
        if(st) st.textContent='Réglages indisponibles — vérifiez la connexion.';
      }
    }

    async function saveSettingsModal(){
      var box=document.getElementById('set-maintenance');
      var btn=document.getElementById('set-save');
      var st=document.getElementById('set-status');
      if(!box) return;
      if(btn){ btn.disabled=true; btn.textContent='Enregistrement…'; }
      if(st) st.textContent='';
      try{
        /* SEUL le mode maintenance est transmis : le point d'entrée n'écrit
           que les clés reçues, les relances de devis restent donc intactes. */
        var r=await fetch('/api/admin/settings',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          credentials:'same-origin',
          body:JSON.stringify({ maintenanceEnabled: box.checked })
        });
        var d=await r.json();
        if(!d.ok){ showAlert('Enregistrement impossible', d.error||'Erreur inconnue.', 'error'); return; }
        closeSettings();
        showAlert(
          box.checked ? 'Configurateur fermé' : 'Configurateur rouvert',
          box.checked
            ? "Les visiteurs voient désormais l'écran de maintenance. Les clients déjà sur la page basculeront en moins d'une minute."
            : 'Le configurateur est de nouveau accessible.'
        );
      }catch(e){
        showAlert('Enregistrement impossible', 'Le serveur ne répond pas.', 'error');
      }finally{
        if(btn){ btn.disabled=false; btn.textContent='Enregistrer'; }
      }
    }

    async function loadPricing(){
      var box=document.getElementById('price-list');
      var st=document.getElementById('price-status');
      if(st) st.textContent='';
      box.innerHTML='<p class="hint">Chargement…</p>';
      try{
        var r=await fetch('/api/admin/pricing',{credentials:'same-origin'});
        var d=await r.json();
        if(!d.ok){ box.innerHTML='<p class="hint">'+admEsc(d.error||'Erreur')+'</p>'; return; }
        PRICE_KEYS=d.keys||[];
        PRICE_TIERS=d.tiers||{};
        var multi=d.multiVariant||[];
        // Produits sur devis : le serveur REJETTE leur prix. Afficher un champ
        // de saisie promettait une action impossible — la modale annonçait
        // « Prix mis à jour » alors que la valeur était jetée.
        PRICE_QUOTE_ONLY=d.quoteOnly||[];
        box.innerHTML=PRICE_KEYS.map(function(k){
          var quoteOnly=PRICE_QUOTE_ONLY.indexOf(k)!==-1;
          var noVariant=!d.variants||!d.variants[k];
          // Textiles : le prix couvre toutes les couleurs/tailles -> on le dit
          // sur la ligne, là où l'admin saisit la valeur.
          var note = quoteOnly
            ? '<span class="price-note">chiffré à la main sur chaque devis</span>'
            : (multi.indexOf(k)!==-1
              ? '<span class="price-note">toutes couleurs et tailles</span>'
              : (noVariant ? '<span class="price-note">devis — indicatif</span>' : ''));
          var tiers = PRICE_TIERS[k]||[];
          // Ni champ ni grille pour un produit sur devis : rien à enregistrer.
          var field = quoteOnly
            ? '<div class="price-field"><span class="price-note">sur devis</span></div>'
            : '<div class="price-field">'+
                '<input type="number" id="price-'+k+'" class="price-input mono" '+
                  'step="0.01" min="0" value="'+Number(d.prices[k]).toFixed(2)+'">'+
                '<span class="price-cur">€ TTC</span>'+
              '</div>';
          return '<div class="price-line">'+
                   '<div class="price-lbl">'+
                     '<label for="price-'+k+'">'+admEsc(d.labels[k]||k)+'</label>'+
                     note+
                   '</div>'+
                   field+
                 '</div>'+
                 (quoteOnly ? '' : tierBlock(k, tiers));
        }).join('');
      }catch(e){
        box.innerHTML='<p class="hint">Erreur de chargement.</p>';
      }
    }

    /* Bloc « tarifs dégressifs » d'un produit : liste repliable des paliers.
       Replié par défaut — la modale afficherait sinon six grilles ouvertes. */
    function tierBlock(key, tiers){
      var n = tiers.length;
      var summary = n
        ? n+' palier'+(n>1?'s':'')
        : 'aucun palier';
      return '<details class="tier-block" id="tier-block-'+key+'"'+(n?'':'')+'>'+
               '<summary class="tier-sum">'+
                 '<svg class="tier-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 6l6 6-6 6"/></svg>'+
                 '<span>Tarifs dégressifs</span>'+
                 '<span class="tier-count">'+summary+'</span>'+
               '</summary>'+
               '<div class="tier-rows" id="tier-rows-'+key+'">'+
                 tiers.map(function(t){ return tierRow(t.min, t.price); }).join('')+
               '</div>'+
               '<button type="button" class="tier-add" onclick="addTier(\\''+key+'\\')">+ Ajouter un palier</button>'+
             '</details>';
    }

    /* Une ligne de palier. Les valeurs sont lues au moment d'enregistrer :
       pas d'état JS intermédiaire à tenir synchronisé avec le DOM. */
    function tierRow(min, price){
      return '<div class="tier-row">'+
               '<span class="tier-from">à partir de</span>'+
               '<input type="number" class="tier-min mono" min="1" step="1" value="'+(min||1)+'">'+
               '<span class="tier-unit">art.</span>'+
               '<input type="number" class="tier-price mono" min="0" step="0.01" value="'+Number(price||0).toFixed(2)+'">'+
               '<span class="tier-cur">€ TTC</span>'+
               '<button type="button" class="tier-del" onclick="delTier(this)" aria-label="Supprimer ce palier">'+
                 '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>'+
               '</button>'+
             '</div>';
    }

    /** Ajoute un palier vide au produit. */
    function addTier(key){
      var rows=document.getElementById('tier-rows-'+key);
      if(!rows) return;
      var d=document.createElement('div');
      d.innerHTML=tierRow(1,0);
      rows.appendChild(d.firstChild);
      refreshTierCount(key);
      var last=rows.querySelector('.tier-row:last-child .tier-min');
      if(last) last.focus();
    }

    /** Retire un palier. */
    function delTier(btn){
      var row=btn.closest('.tier-row');
      var block=btn.closest('.tier-block');
      if(row) row.remove();
      if(block) refreshTierCount(block.id.replace('tier-block-',''));
    }

    /** Met à jour le compteur affiché dans l'en-tête repliable. */
    function refreshTierCount(key){
      var rows=document.getElementById('tier-rows-'+key);
      var block=document.getElementById('tier-block-'+key);
      if(!rows||!block) return;
      var n=rows.querySelectorAll('.tier-row').length;
      var el=block.querySelector('.tier-count');
      if(el) el.textContent = n ? n+' palier'+(n>1?'s':'') : 'aucun palier';
    }

    /* Lit les paliers saisis pour un produit.
       @returns {Array|null} null si une valeur est invalide (l'appelant
       interrompt alors l'enregistrement et signale le champ fautif). */
    function collectTiers(key){
      var rows=document.getElementById('tier-rows-'+key);
      if(!rows) return [];
      var out=[];
      var els=rows.querySelectorAll('.tier-row');
      for(var i=0;i<els.length;i++){
        var minEl=els[i].querySelector('.tier-min');
        var prEl=els[i].querySelector('.tier-price');
        var min=parseInt(minEl.value,10);
        var pr=parseFloat(prEl.value);
        if(isNaN(min)||min<1){ minEl.focus(); return null; }
        if(isNaN(pr)||pr<0){ prEl.focus(); return null; }
        out.push({min:min, price:pr});
      }
      return out;
    }

    async function savePricing(){
      var st=document.getElementById('price-status');
      var btn=document.getElementById('price-save');
      if(!PRICE_KEYS.length) return;

      var body={};
      var tiers={};
      for(var i=0;i<PRICE_KEYS.length;i++){
        var k=PRICE_KEYS[i];
        var el=document.getElementById('price-'+k);
        if(!el) continue;
        var v=parseFloat(el.value);
        if(isNaN(v)||v<0){
          showAlert('Prix invalide',
            'Vérifiez la valeur saisie : elle doit être un nombre positif.', 'error');
          el.focus();
          return;
        }
        body[k]=v;

        // Paliers du produit. collectTiers() met le focus sur le champ fautif
        // et renvoie null : on interrompt sans rien enregistrer.
        var t=collectTiers(k);
        if(t===null){
          showAlert('Palier invalide',
            'Chaque palier demande une quantité entière (≥ 1) et un prix positif.',
            'error');
          return;
        }
        tiers[k]=t;
      }
      body.tiers=tiers;

      btn.disabled=true; st.className='hint'; st.textContent='Enregistrement…';
      try{
        var r=await fetch('/api/admin/pricing',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          credentials:'same-origin',
          body:JSON.stringify(body)
        });
        var d=await r.json();
        btn.disabled=false;
        if(!d.ok){
          st.textContent='';
          showAlert('Échec', d.error||'Les prix n\\'ont pas pu être enregistrés.', 'error');
          return;
        }

        st.textContent='';
        // Shopify a pu refuser certaines mises à jour : l'enregistrement local a
        // bien eu lieu, mais on ne peut pas parler de succès complet.
        if(d.warnings&&d.warnings.length){
          showAlert('Enregistré, mais…',
            'Shopify n\\'a pas suivi pour : '+d.warnings.join(' ; '), 'error');
        }else{
          closePricing();
          showAlert('Prix mis à jour',
            'Les nouveaux prix sont appliqués dans le configurateur et sur Shopify.');
        }
      }catch(e){
        btn.disabled=false;
        st.textContent='';
        showAlert('Erreur réseau', e.message, 'error');
      }
    }

    /* ═══════════════ Gestion des administrateurs (owner) ═══════════════ */

    var LAST_CREDS=null;   // derniers identifiants générés (pour le partage)

    function openAdmins(){
      var m=document.getElementById('adm-modal');
      if(!m) return;
      m.classList.add('open');
      loadAdmins();
    }
    function closeAdmins(){
      var m=document.getElementById('adm-modal');
      if(m) m.classList.remove('open');
    }

    function admEsc(s){
      return String(s==null?'':s).replace(/[&<>"']/g,function(c){
        return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
      });
    }

    /* Liste des comptes + actions bloquer/débloquer. */
    async function loadAdmins(){
      var box=document.getElementById('adm-list');
      if(!box) return;
      box.innerHTML='<p class="hint">Chargement…</p>';
      try{
        var r=await fetch('/api/admin/admins',{credentials:'same-origin'});
        var d=await r.json();
        if(!d.ok){box.innerHTML='<p class="hint">'+admEsc(d.error||'Erreur')+'</p>';return;}
        if(!d.admins.length){box.innerHTML='<p class="hint">Aucun compte.</p>';return;}

        // Compteur à côté du titre de la section.
        var cnt=document.getElementById('adm-count');
        if(cnt) cnt.textContent='('+d.admins.length+')';

        box.innerHTML=d.admins.map(function(a){
          var isMe=d.me&&a.id===d.me.id;
          var owner=a.role==='owner';
          var tag=owner
            ? '<span class="pill ok">Principal</span>'
            : (a.blocked?'<span class="pill neutral">Bloqué</span>':'<span class="pill ok">Actif</span>');
          var last=a.lastLoginAt
            ? 'Dernière connexion : '+new Date(a.lastLoginAt).toLocaleString('fr-FR')
            : 'Jamais connecté';
          // Rattachement Shopify (client créé à l'invitation).
          var shop=a.shopifyCustomerId
            ? '<span class="adm-shop" title="Client Shopify rattaché">Shopify ✓</span>'
            : '';
          // L'owner et soi-même ne peuvent pas être bloqués.
          var actions=(owner||isMe)
            ? ''
            : '<button class="btn adm-mini" onclick="toggleBlock(\\''+a.id+'\\','+(!a.blocked)+')">'+
              (a.blocked?'Débloquer':'Bloquer')+'</button>'+
              '<button class="btn adm-mini" onclick="resetPass(\\''+a.id+'\\')">Nouveau mot de passe</button>';
          // Initiales pour l'avatar.
          var ini=(a.email||'?').trim().slice(0,2).toUpperCase();
          return '<div class="adm-row'+(a.blocked?' is-blocked':'')+'">'+
                 '<div class="adm-av">'+admEsc(ini)+'</div>'+
                 '<div class="adm-main">'+
                   '<div class="adm-mail">'+admEsc(a.email)+
                     (isMe?' <span class="adm-you">vous</span>':'')+'</div>'+
                   '<div class="adm-meta">'+last+shop+'</div>'+
                 '</div>'+
                 '<div class="adm-side">'+tag+
                   (actions?'<div class="adm-acts">'+actions+'</div>':'')+
                 '</div>'+
                 '</div>';
        }).join('');
      }catch(e){
        box.innerHTML='<p class="hint">Erreur de chargement.</p>';
      }
    }

    /* Invite : e-mail -> mot de passe généré côté serveur. */
    async function inviteAdmin(){
      var input=document.getElementById('adm-email');
      var btn=document.getElementById('adm-add');
      var status=document.getElementById('adm-status');
      var email=(input.value||'').trim();
      if(!email){status.textContent='Renseignez un e-mail.';return;}

      btn.disabled=true;status.textContent='Création…';
      try{
        var r=await fetch('/api/admin/admins',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          credentials:'same-origin',
          body:JSON.stringify({email:email})
        });
        var d=await r.json();
        if(!d.ok){status.textContent=d.error||'Erreur.';btn.disabled=false;return;}

        // Le rattachement Shopify est un complément : on informe sans bloquer.
        status.textContent='Compte créé.'+(d.shopify&&d.shopify.note?' '+d.shopify.note:'');
        input.value='';
        showCreds(d.admin.email,d.password);
        loadAdmins();
      }catch(e){
        status.textContent='Erreur réseau.';
      }
      btn.disabled=false;
    }

    /* Régénère le mot de passe d'un compte existant. */
    async function resetPass(id){
      var status=document.getElementById('adm-status');
      status.textContent='Génération…';
      try{
        var r=await fetch('/api/admin/admins/'+id+'/password',{
          method:'POST',credentials:'same-origin'
        });
        var d=await r.json();
        if(!d.ok){status.textContent=d.error||'Erreur.';return;}
        status.textContent='Nouveau mot de passe généré.';
        showCreds(d.email,d.password);
      }catch(e){status.textContent='Erreur réseau.';}
    }

    /* Bloque / débloque un compte. */
    async function toggleBlock(id,blocked){
      var status=document.getElementById('adm-status');
      try{
        var r=await fetch('/api/admin/admins/'+id+'/blocked',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          credentials:'same-origin',
          body:JSON.stringify({blocked:blocked})
        });
        var d=await r.json();
        if(!d.ok){status.textContent=d.error||'Erreur.';return;}
        status.textContent=blocked?'Compte bloqué.':'Compte débloqué.';
        loadAdmins();
      }catch(e){status.textContent='Erreur réseau.';}
    }

    /* Affiche les identifiants générés + prépare le partage. */
    function showCreds(email,password){
      var url=location.origin+'/api/admin';
      LAST_CREDS={
        email:email,
        password:password,
        text:'Accès administrateur Custom Textile\\n'+
             'Lien : '+url+'\\n'+
             'E-mail : '+email+'\\n'+
             'Mot de passe : '+password
      };
      var box=document.getElementById('adm-cred');
      document.getElementById('adm-cred-txt').innerHTML=
        '<div class="adm-cred-line"><span>Lien</span><b>'+admEsc(url)+'</b></div>'+
        '<div class="adm-cred-line"><span>E-mail</span><b>'+admEsc(email)+'</b></div>'+
        '<div class="adm-cred-line"><span>Mot de passe</span><b>'+admEsc(password)+'</b></div>';
      box.style.display='block';
      document.getElementById('adm-share-hint').textContent='';
    }

    /* VRAI panneau de partage du système (Web Share API) : ouvre le sélecteur
       d'applications natif (WhatsApp, Gmail, Messages…). Repli : copie. */
    async function shareCreds(){
      if(!LAST_CREDS) return;
      var hint=document.getElementById('adm-share-hint');
      if(navigator.share){
        try{
          await navigator.share({
            title:'Accès administrateur — Custom Textile',
            text:LAST_CREDS.text
          });
          hint.textContent='Partagé.';
          return;
        }catch(e){
          // L'utilisateur a annulé : on ne fait rien de plus.
          if(e && e.name==='AbortError'){hint.textContent='';return;}
        }
      }
      // Navigateur sans panneau natif (souvent desktop) : on copie.
      copyCreds();
      hint.textContent='Partage natif indisponible ici : identifiants copiés.';
    }

    function copyCreds(){
      if(!LAST_CREDS) return;
      var hint=document.getElementById('adm-share-hint');
      navigator.clipboard.writeText(LAST_CREDS.text).then(function(){
        hint.textContent='Identifiants copiés.';
      }).catch(function(){
        hint.textContent='Copie impossible : sélectionnez le texte manuellement.';
      });
    }
    /* Pagination : nb d'éléments par page, et page courante par panel. */
    var PAGE_SIZE=10;
    var pageByPanel={ 'p-orders':1, 'p-quotes':1, 'p-designs':1 };

    function filterCards(resetPage, anime){
      var q=document.getElementById('search').value.toLowerCase().trim();
      var panel=document.querySelector('.panel.active');
      var isQuotes = panel.id==='p-quotes';
      var isOrders = panel.id==='p-orders';

      // Un changement de filtre/recherche renvoie à la page 1.
      if(resetPage) pageByPanel[panel.id]=1;

      // 1) Détermine les cartes qui PASSENT les filtres (avant pagination).
      var matched=[];
      panel.querySelectorAll('.card').forEach(function(c){
        var hay=c.getAttribute('data-search')||'';
        var matchText = !q || hay.indexOf(q)!==-1;

        var matchStatus = true;
        if(isQuotes && quoteFilter!=='all'){
          var isGrp=c.getAttribute('data-group')==='true';
          // Plus de filtre « payés » : un devis payé est devenu une commande
          // et n'est plus servi ici (getQuotes, includePaid=false). Reste
          // « groupe » (raccourci) et « à traiter » (= tout le reste).
          matchStatus = (quoteFilter==='group') ? isGrp : true;
        }
        if(isOrders && orderFilter!=='all'){
          if(orderFilter==='group'){
            matchStatus = c.getAttribute('data-group')==='true';
          } else if(orderFilter==='manuelle'){
            matchStatus = c.getAttribute('data-manuelle')==='true';
          } else {
            matchStatus = (c.getAttribute('data-prod')||'to_produce')===orderFilter;
          }
        }
        var matchArticle = true;
        if(isOrders && articleFilter!=='all'){
          var fams=' '+(c.getAttribute('data-articles')||'')+' ';
          matchArticle = fams.indexOf(' '+articleFilter+' ')!==-1;
        }
        if(matchText && matchStatus && matchArticle) matched.push(c); else c.style.display='none';
      });

      // 2) Pagination sur les cartes filtrées.
      var total=matched.length;
      var pages=Math.max(1, Math.ceil(total/PAGE_SIZE));
      var page=Math.min(pageByPanel[panel.id]||1, pages);
      pageByPanel[panel.id]=page;
      var start=(page-1)*PAGE_SIZE, end=start+PAGE_SIZE;
      matched.forEach(function(c,i){ c.style.display=(i>=start && i<end)?'':'none'; });

      /* Animation de retour, seulement sur un CHANGEMENT DE FILTRE (pas à la
         frappe, ni à la pagination, ni au chargement) : cartes en fondu, en
         cascade sur les 12 premières. */
      if(anime){
        var visibles=matched.slice(start,end);
        visibles.forEach(function(c,i){
          c.classList.remove('f-in'); void c.offsetWidth;
          c.style.animationDelay=(Math.min(i,12)*30)+'ms';
          c.classList.add('f-in');
        });
      }

      // 3) Barre de pagination.
      renderPager(panel.id, page, pages, total);

      // Messages « aucun élément dans cette catégorie ».
      var noneQ=document.getElementById('quotes-none');
      if(noneQ) noneQ.style.display = (isQuotes && total===0) ? '' : 'none';
      var noneO=document.getElementById('orders-none');
      if(noneO) noneO.style.display = (isOrders && total===0) ? '' : 'none';
    }

    /* Construit/actualise la barre de pagination d'un panel. */
    function renderPager(panelId, page, pages, total){
      var panel=document.getElementById(panelId);
      var pager=panel.querySelector('.pager');
      if(pages<=1){ if(pager) pager.remove(); return; }
      if(!pager){
        pager=document.createElement('div');
        pager.className='pager';
        panel.appendChild(pager);
      }
      // Liste des numéros à afficher, avec ellipses si beaucoup de pages :
      // toujours 1 et la dernière, + une fenêtre autour de la page courante.
      var nums=[];
      var win=1; // pages de part et d'autre de la courante
      for(var p=1;p<=pages;p++){
        if(p===1 || p===pages || (p>=page-win && p<=page+win)) nums.push(p);
        else if(nums[nums.length-1]!=='…') nums.push('…');
      }
      var numsHtml=nums.map(function(n){
        if(n==='…') return '<span class="pg-ellipsis">…</span>';
        return '<button class="pg-num'+(n===page?' active':'')+'" data-page="'+n+'"'+
               (n===page?' disabled':'')+'>'+n+'</button>';
      }).join('');

      // Flèches + numéros de page cliquables (pagination standard).
      pager.innerHTML=
        '<button class="pg-btn" data-pg="prev" '+(page<=1?'disabled':'')+'>‹ Précédent</button>'+
        '<div class="pg-nums">'+numsHtml+'</div>'+
        '<button class="pg-btn" data-pg="next" '+(page>=pages?'disabled':'')+'>Suivant ›</button>';

      var prev=pager.querySelector('[data-pg="prev"]');
      var next=pager.querySelector('[data-pg="next"]');
      if(prev) prev.onclick=function(){ gotoPage(panelId, page-1); };
      if(next) next.onclick=function(){ gotoPage(panelId, page+1); };
      pager.querySelectorAll('.pg-num[data-page]').forEach(function(b){
        b.onclick=function(){ gotoPage(panelId, parseInt(b.getAttribute('data-page'),10)); };
      });
    }

    /* Affiche un loader (voile + spinner) sur le panel le temps du changement
       de page, puis le retire une fois les cartes rendues. La pagination est
       instantanée (côté client) : un court délai rend la transition fluide et
       professionnelle plutôt qu'un saut brutal. */
    function showPageLoader(panelId){
      var panel=document.getElementById(panelId);
      if(!panel) return null;
      var ld=panel.querySelector('.pg-loader');
      if(!ld){
        ld=document.createElement('div');
        ld.className='pg-loader';
        ld.innerHTML='<div class="pg-spinner"></div>';
        panel.appendChild(ld);
      }
      // Force le reflow pour que la transition d'opacité s'applique.
      void ld.offsetWidth;
      ld.classList.add('on');
      return ld;
    }
    function hidePageLoader(panelId){
      var panel=document.getElementById(panelId);
      var ld=panel && panel.querySelector('.pg-loader');
      if(ld) ld.classList.remove('on');
    }

    function gotoPage(panelId, page){
      showPageLoader(panelId);
      // Laisse le voile apparaître (~220ms) avant de basculer les cartes.
      setTimeout(function(){
        pageByPanel[panelId]=page;
        filterCards();
        var panel=document.getElementById(panelId);
        if(panel) panel.scrollIntoView({behavior:'smooth', block:'start'});
        hidePageLoader(panelId);
      }, 220);
    }
    /* Ouvre/ferme une carte. À l'OUVERTURE d'une carte encore marquée « nouveau »,
       on la marque IMMÉDIATEMENT comme lue (serveur + interface). */
    function toggleCard(head){
      var card=head.parentElement;
      var wasClosed=!card.classList.contains('open');
      card.classList.toggle('open');
      if(wasClosed) markCardSeen(card);
    }

    /* Marque UNE carte (commande ou devis) comme lue : appel serveur, puis mise à
       jour de l'interface (badge « nouveau », pastille de la cloche, liste des
       notifications). Sans effet si la carte n'était pas « nouvelle ». */
    function markCardSeen(card){
      if(!card) return;
      var badge=card.querySelector('.badge-new');
      if(!badge) return;                                  // déjà lue

      var id=card.id||'';
      var payload={orders:[],quotes:[]};
      if(id.indexOf('card-')===0){                        // commande
        payload.orders=[id.slice(5)];
      }else if(id.indexOf('quote-')===0){                 // devis
        payload.quotes=[id.slice(6)];
      }else{
        return;
      }

      fetch('/api/admin/seen',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        credentials:'same-origin',
        body:JSON.stringify(payload)
      }).then(function(r){
        /* Un 401/500 passait par ce then (fetch ne rejette que sur erreur
           réseau) : le badge disparaissait et DASH_STATE était décrémenté alors
           que la base n'avait pas bougé. L'écart désactivait en prime la
           détection de nouveautés de l'auto-refresh. */
        if(!r.ok) throw new Error('HTTP '+r.status);
        badge.remove();                                   // retire « nouveau »

        // Retire l'entrée correspondante de la liste des notifications.
        var list=document.getElementById('notif-list');
        if(list){
          var links=list.querySelectorAll('.notif');
          for(var i=0;i<links.length;i++){
            var oc=links[i].getAttribute('onclick')||'';
            if(oc.indexOf("'"+id+"'")!==-1){ links[i].remove(); break; }
          }
        }

        // Retire l'id de la liste des non-lus (pour « Tout marquer comme lu »).
        if(typeof UNSEEN==='object'&&UNSEEN){
          UNSEEN.orders=(UNSEEN.orders||[]).filter(function(x){return payload.orders.indexOf(String(x))===-1;});
          UNSEEN.quotes=(UNSEEN.quotes||[]).filter(function(x){return payload.quotes.indexOf(String(x))===-1;});
        }

        // Plus aucun « nouveau » ? -> pastille de la cloche + état vide.
        if(!document.querySelector('.badge-new')){
          var bell=document.getElementById('bell-btn');
          var dot=bell?bell.querySelector('.bell-dot'):null;
          if(dot) dot.remove();
          var clear=document.querySelector('.notif-clear');
          if(clear) clear.remove();
          if(list) list.innerHTML=
            '<div class="notif-empty"><div class="ico">&#10003;</div>'+
            '<p>Rien de nouveau.</p><small>Vous êtes à jour.</small></div>';
        }

        // L'état local suit, pour que l'auto-refresh ne recharge pas inutilement.
        if(typeof DASH_STATE==='object'&&DASH_STATE){
          if(payload.orders.length&&DASH_STATE.newOrders>0) DASH_STATE.newOrders--;
          if(payload.quotes.length&&DASH_STATE.newQuotes>0) DASH_STATE.newQuotes--;
        }
      }).catch(function(){
        /* Marquage refusé : on laisse le badge en place. L'écart avec la base
           se résorbe au prochain chargement, sans intervention. Pas de modale
           ici : l'action est implicite (ouverture d'une carte), une alerte
           serait intrusive alors que rien n'est perdu. */
      });
    }
    function zoom(u){var lb=document.getElementById('lb');var im=document.getElementById('lb-img');im.classList.toggle('svg',/\\.svg(\\?|#|$)/i.test(u));im.src=u;lb.classList.add('open');}

    /* ── Commande de groupe : planche d'une personne, recherche ─────────────
       Les URL viennent d'attributs data-* échappés côté serveur. */
    function grpAfficher(bloc, url, nom){
      if(!bloc || !url) return;
      var planche = bloc.querySelector('.grp-planche');
      if(planche){
        planche.setAttribute('src', url);
        planche.setAttribute('data-zoom', url);
        planche.setAttribute('alt', 'Planche de ' + nom);
      }
      var sel = bloc.querySelector('.js-grp-select');
      if(sel) sel.value = url;
    }
    document.addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t || !t.classList || !t.classList.contains('js-grp-select')) return;
      var opt = t.options[t.selectedIndex];
      grpAfficher(t.closest('.grp-bloc'), t.value, opt ? opt.text : '');
    });
    document.addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t || !t.classList || !t.classList.contains('js-grp-filtre')) return;
      var bloc = t.closest('.grp-bloc');
      if (!bloc) return;
      var q = String(t.value || '').toLowerCase().trim();
      var lignes = bloc.querySelectorAll('tr[data-q]');
      for (var i = 0; i < lignes.length; i++) {
        var txt = lignes[i].getAttribute('data-q') || '';
        lignes[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
      }
    });

    /* ── Écouteurs délégués : les données ne transitent plus par onclick ──
       Un attribut onclick est du CODE : y interpoler une valeur venant du
       formulaire public de devis permettait, avec un simple antislash final,
       de refermer la chaîne JS et d'exécuter du script arbitraire dans une
       page sans CSP. Les mêmes valeurs passent maintenant par des data-*,
       où l'échappement HTML est réellement suffisant, et sont lues ici. */
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;

      var img = t.closest('.js-zoom');
      if (img) { zoom(img.getAttribute('data-zoom') || ''); return; }

      /* Commande de groupe : « Voir » la planche d'une personne. */
      var gv = t.closest('.js-grp-voir');
      if (gv) {
        var blocV = gv.closest('.grp-bloc');
        grpAfficher(blocV, gv.getAttribute('data-apercu') || '', gv.getAttribute('data-nom') || '');
        var vw = blocV && blocV.querySelector('.grp-viewer');
        if (vw && vw.scrollIntoView) vw.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }

      var inv = t.closest('.js-invoice');
      if (inv) {
        openInvoice(
          inv.getAttribute('data-qid') || '',
          inv.getAttribute('data-email') || '',
          inv.getAttribute('data-nom') || '',
          inv.getAttribute('data-produit') || '',
          inv.getAttribute('data-qty') || '1',
          inv.getAttribute('data-flock') || '0',
          inv.getAttribute('data-familles') || '',
          inv.getAttribute('data-articles') || '',
          inv.getAttribute('data-prix-ttc') || '',
          {
            modifiable: inv.getAttribute('data-qte-modifiable') === '1',
            demandee: parseInt(inv.getAttribute('data-qty-demandee') || '', 10) || null,
            prixHt: inv.getAttribute('data-prix-ht') || '',
            grille: inv.getAttribute('data-grille') || '',
            chiffrage: inv.getAttribute('data-chiffrage') || ''
          }
        );
      }
    });

    /* ── Chiffrage du devis + envoi de la facture ── */
    var invQuoteId=null, invQty=1;
    function euro(n){return n.toFixed(2).replace('.',',')+' €';}

    /* ── TVA : les prix sont SAISIS HORS TAXE ──

       L'opérateur chiffre en HT (10 € la pièce × 200 = 2000 € HT) et la TVA
       s'AJOUTE : 2000 € HT + 400 € de TVA = 2400 € TTC payés par le client.

       La modale extrayait auparavant la TVA du montant saisi, le prenant pour
       du TTC : 2000 € devenaient 1666,67 € HT + 333,33 € de TVA, et le client
       payait 2000 € au lieu de 2400 €. L'entreprise perdait toute la TVA.

       Ce qui part à Shopify dépend du réglage de la boutique :
       - prix taxes incluses (cas normal) : on envoie le prix TTC, et Shopify
         en extrait lui-même la TVA sur la facture ;
       - prix hors taxe : on envoie le prix HT, et Shopify ajoute la TVA ;
       - client exonéré : on envoie le prix HT, aucune TVA n'est due. */

    /* Taux de REPLI, utilisé seulement tant que Shopify n'a pas répondu, ou
       s'il n'expose aucune ligne de taxe (brouillon encore à 0 €). Le détail
       est alors marqué « taux estimé ». */
    var TVA_TAUX_DEFAUT = ${TVA_TAUX_DEFAUT};

    /* Réglages de TVA du brouillon, lus UNE fois à l'ouverture de la modale
       (GET /quotes/:id/tax) : le recalcul à chaque frappe reste local.
       - rate          : taux appliqué par Shopify (null = inconnu → repli)
       - taxesIncluded : true = boutique en prix TTC ; null = pas encore lu,
                         traité comme true (réglage attendu de la boutique)
       - taxExempt     : client exonéré, aucune TVA facturée */
    var invTaxe = { rate: null, taxesIncluded: null, taxExempt: false };

    /* Total TTC AFFICHÉ à l'opérateur, tenu à jour par updateInvoiceTotal et
       envoyé avec la facture : le serveur le compare au total que Shopify
       facturera réellement, et refuse l'envoi s'ils diffèrent. */
    var invTtcAffiche = null;

    /* CALCUL DE TVA : src/shared/tva.ts, injecté tel quel — le code exécuté
       ici est exactement celui que test/tva.spec.ts vérifie. Les fonctions
       ci-dessous ne font que lui passer les réglages du devis ouvert. */
    var TVA = (function(){
      ${scriptTva()}
      return { tauxTva: tauxTva, envoiEnTtc: envoiEnTtc, arrondi: arrondiTva,
               prixUnitaireEnvoye: prixUnitaireEnvoye, ttcLigne: ttcLigne };
    })();

    function tauxTva(){ return TVA.tauxTva(invTaxe); }
    function envoiEnTtc(){ return TVA.envoiEnTtc(invTaxe); }
    function arrondi(n){ return TVA.arrondi(n); }
    function prixUnitaireEnvoye(unitHt){ return TVA.prixUnitaireEnvoye(unitHt, invTaxe); }
    function ttcLigne(unitHt, qty){ return TVA.ttcLigne(unitHt, qty, invTaxe); }

    /* ── Prix CATALOGUE : déjà TTC, aucune TVA ne s'y ajoute ──

       Sweatshirts, t-shirts, patchs et drapeaux arrivent pré-remplis avec le
       prix public du configurateur, TAXES INCLUSES. Le client doit payer
       exactement ce prix : on n'y ajoute rien.
       - boutique TTC : ce prix part tel quel, Shopify en extrait la TVA ;
       - boutique HT ou client exonéré : on envoie le HT correspondant
         (TTC ÷ (1 + taux)), sur lequel Shopify ajoute — ou non — la TVA. */
    function tauxCatalogue(){
      return invTaxe.rate === null ? TVA_TAUX_DEFAUT : invTaxe.rate;
    }
    function htDepuisTtc(unitTtc){
      return unitTtc / (1 + tauxCatalogue());
    }
    function envoyeDepuisTtc(unitTtc){
      return envoiEnTtc() ? arrondi(unitTtc) : arrondi(htDepuisTtc(unitTtc));
    }

    function tauxTexte(r){
      return String(Math.round(r * 1000) / 10).replace('.', ',');
    }

    /* Affiche le passage HT → TTC sous le total. Un total vide masque la
       ligne : « TVA 0,00 € » sous un total vide n'apprendrait rien. */
    function afficherTva(ht, ttc){
      var el = document.getElementById('inv-tva');
      if (!el) return;
      if (!(ht > 0)) { el.style.display = 'none'; el.textContent = ''; return; }

      if (invTaxe.taxExempt) {
        el.innerHTML = 'HT : ' + euro(ht) + ' · Client <strong>exonéré de TVA</strong> (Shopify)';
        el.style.display = '';
        return;
      }

      var estime = invTaxe.rate === null;
      el.innerHTML =
        'HT : ' + euro(ht) + ' + TVA ' + tauxTexte(tauxTva()) + ' % : <strong>' +
        euro(ttc - ht) + '</strong>' +
        /* Taux SUPPOSÉ (brouillon encore à 0 € : Shopify n'a rien calculé).
           Dit clairement : le total affiché peut différer du montant facturé,
           que le serveur vérifie avant tout envoi. */
        (estime
          ? '<br><span style="color:var(--warn)">TVA supposée ' + tauxTexte(tauxTva()) +
            ' % : le montant exact sera vérifié par Shopify avant l\\'envoi.</span>'
          : '');
      el.style.display = '';
    }

    /* Récapitulatif d'un devis MULTI-ARTICLES, en deux lignes :
       - articles au prix catalogue : déjà TTC, aucune TVA ajoutée ;
       - articles sans prix unitaire : HT saisi + TVA = TTC.
       Le « HT : … + TVA » global laissait croire que la TVA s'ajoutait aussi
       aux t-shirts, dont le prix public est pourtant taxes incluses. */
    function afficherTvaFamilles(lu){
      var el = document.getElementById('inv-tva');
      if (!el) return;
      if (!(lu.total > 0)) { el.style.display = 'none'; el.textContent = ''; return; }
      var lignes = [];
      if (lu.catalogueTtc > 0) {
        lignes.push('Articles au prix catalogue : <strong>' + euro(lu.catalogueTtc) +
                    ' TTC</strong> (TVA incluse, rien d’ajouté)');
      }
      if (lu.saisiHt > 0) {
        lignes.push(invTaxe.taxExempt
          ? 'Articles sans prix unitaire : <strong>' + euro(lu.saisiHt) + ' HT</strong> · client <strong>exonéré de TVA</strong>'
          : 'Articles sans prix unitaire : ' + euro(lu.saisiHt) + ' HT + TVA ' + tauxTexte(tauxTva()) +
            ' % (' + euro(lu.saisiTtc - lu.saisiHt) + ') = <strong>' + euro(lu.saisiTtc) + ' TTC</strong>');
      }
      if (lu.saisiHt > 0 && !invTaxe.taxExempt && invTaxe.rate === null) {
        lignes.push('<span style="color:var(--warn)">TVA supposée ' + tauxTexte(tauxTva()) +
                    ' % : le montant exact sera vérifié par Shopify avant l’envoi.</span>');
      }
      el.innerHTML = lignes.join('<br>');
      el.style.display = lignes.length ? '' : 'none';
    }

    /* Charge les réglages de TVA du devis ouvert. La réponse est ignorée si
       l'opérateur a entre-temps ouvert un AUTRE devis : sans cette garde, le
       taux d'un client s'afficherait sous le total d'un autre. */
    function chargerTaxes(quoteId){
      invTaxe = { rate: null, taxesIncluded: null, taxExempt: false };
      if (!quoteId) return;
      fetch('/api/admin/quotes/' + encodeURIComponent(quoteId) + '/tax',
            { credentials: 'same-origin' })
        .then(function(r){ return r.json(); })
        .then(function(d){
          if (invQuoteId !== quoteId || !d || !d.ok) return;
          invTaxe = {
            rate: typeof d.rate === 'number' ? d.rate : null,
            taxesIncluded: typeof d.taxesIncluded === 'boolean' ? d.taxesIncluded : null,
            taxExempt: d.taxExempt === true
          };
          updateInvoiceTotal();
        })
        .catch(function(e){
          /* Non bloquant : le détail reste affiché au taux de repli, marqué
             « estimé ». Le garde-fou serveur protège quand même l'envoi. */
          console.warn('Réglages de TVA Shopify indisponibles :', e);
        });
    }

    var invFlockCount = 0;   // nombre de pièces floquées (commande de groupe)

    /* Familles du devis en cours : [{libelle, qty}]. Vide pour un devis
       mono-produit et pour TOUS les devis antérieurs à cette fonctionnalité —
       la modale retombe alors sur son champ unique. */
    var invFamilles = [];

    /* Vrai quand les lignes de invFamilles sont des ARTICLES (un prix par
       article, apparié par position côté serveur) et non des familles. Les
       deux partagent l'affichage ; seuls l'envoi et les libellés diffèrent. */
    var invParArticle = false;

    /* Prix catalogue TTC du mode à prix unique, ou null : le champ #inv-price
       est alors saisi TTC, sans TVA ajoutée (voir envoyeDepuisTtc). */
    var invPrixTtc = null;

    /* CORRECTION DE QUANTITÉ (le client s'est trompé), hors commande de groupe.
       - invQteModifiable : le devis l'autorise (pas une commande de groupe) ;
       - invQtyDemandee   : quantité demandée à l'origine, rappelée à l'admin ;
       - invQtyOuverture  : quantité(s) à l'ouverture, pour n'envoyer que si
                            quelque chose a changé ;
       - invGrille        : grille du produit unique, pour recalculer le palier ;
       - invPrixManuel    : prix saisi à la main — jamais écrasé par le palier. */
    var invQteModifiable = false, invQtyDemandee = null, invGrille = null;
    var invPrixManuel = false, invQtyOuverture = null;

    /* Palier de prix : src/quotes/prix-catalogue.ts (palierDepuisGrille),
       injecté tel quel — même règle que le serveur et le configurateur. */
    ${String(palierDepuisGrille)}

    function lireGrille(v){
      if (!v) return null;
      if (typeof v === 'object') return v;
      try { return JSON.parse(v); } catch (e) { return null; }
    }

    /* Un prix catalogue exploitable, ou null. Il vient d'un attribut HTML :
       on ne lui fait pas confiance au-delà d'un nombre positif. */
    function prixCatalogue(v){
      var n = Number(v);
      return isFinite(n) && n > 0 ? arrondi(n) : null;
    }

    /* ── AJOUT D'ARTICLES (libellé libre, design optionnel) ──
       Un article ajouté rejoint invFamilles avec ajout: true, APRÈS les
       articles d'origine : leurs positions (retraits, quantités) ne bougent
       pas. Un devis à produit unique passe d'abord en mode « par article »,
       son produit devenant l'article 1 (base: true) — même découpage que le
       serveur (src/quotes/ajout-articles.ts). */
    var invProduit = '', invPrixHtCatalogue = null;
    var invAjoutFichier = null, invAjoutEnvoi = false;

    function ajoutPossible(){
      return invQteModifiable && (invParArticle || !invFamilles.length);
    }
    function majBlocAjout(){
      var bloc = document.getElementById('inv-ajout-block');
      if (bloc) bloc.style.display = ajoutPossible() ? '' : 'none';
      var btn = document.getElementById('inv-ajout-ouvrir');
      var n = invFamilles.filter(function(f){ return f.ajout; }).length;
      if (btn) {
        btn.disabled = n >= 10;
        btn.title = btn.disabled ? '10 articles ajoutés au plus' : '';
      }
    }
    function ouvrirAjoutArticle(){
      var form = document.getElementById('inv-ajout-form');
      var btn = document.getElementById('inv-ajout-ouvrir');
      if (!form) return;
      form.style.display = '';
      if (btn) btn.style.display = 'none';
      var lib = document.getElementById('inv-aj-libelle');
      if (lib) lib.focus();
    }
    function fermerAjoutArticle(){
      var form = document.getElementById('inv-ajout-form');
      var btn = document.getElementById('inv-ajout-ouvrir');
      if (form) form.style.display = 'none';
      if (btn) btn.style.display = '';
      ['inv-aj-libelle', 'inv-aj-options', 'inv-aj-prix', 'inv-aj-file'].forEach(function(id){
        var el = document.getElementById(id); if (el) el.value = '';
      });
      var q = document.getElementById('inv-aj-qty'); if (q) q.value = '1';
      var st = document.getElementById('inv-aj-statut'); if (st) { st.textContent = ''; st.className = 'hint'; }
      invAjoutFichier = null; invAjoutEnvoi = false;
      var ok = document.getElementById('inv-aj-ok'); if (ok) ok.disabled = false;
    }

    /* Design téléversé DÈS le choix du fichier, dans un dossier permanent. */
    function televerserDesignAjout(input){
      var st = document.getElementById('inv-aj-statut');
      var ok = document.getElementById('inv-aj-ok');
      invAjoutFichier = null;
      var file = input && input.files && input.files[0];
      if (!file) { if (st) st.textContent = ''; return; }
      if (file.size > 10 * 1024 * 1024) {
        if (st) { st.className = 'hint err'; st.textContent = 'Fichier trop volumineux (10 MB max).'; }
        input.value = '';
        return;
      }
      var fd = new FormData();
      fd.append('file', file);
      fd.append('quoteId', invQuoteId || '');
      invAjoutEnvoi = true;
      if (ok) ok.disabled = true;
      if (st) { st.className = 'hint'; st.textContent = 'Téléversement de « ' + file.name + ' »…'; }
      fetch('/api/uploads/design-article', { method: 'POST', body: fd, credentials: 'same-origin' })
        .then(function(r){ return r.json().then(function(j){ return { ok: r.ok, body: j }; }); })
        .then(function(res){
          invAjoutEnvoi = false;
          if (ok) ok.disabled = false;
          if (!res.ok || !res.body || !res.body.url) {
            if (st) { st.className = 'hint err'; st.textContent = (res.body && res.body.message) || 'Le design n’a pas pu être téléversé.'; }
            input.value = '';
            return;
          }
          invAjoutFichier = { name: res.body.name || file.name, url: res.body.url, type: res.body.type || file.type };
          if (st) { st.className = 'hint ok'; st.textContent = '✓ Design prêt : ' + invAjoutFichier.name; }
        })
        .catch(function(e){
          invAjoutEnvoi = false;
          if (ok) ok.disabled = false;
          if (st) { st.className = 'hint err'; st.textContent = 'Erreur réseau : ' + e.message; }
          input.value = '';
        });
    }

    /* Les prix saisis vivent dans le DOM : on les garde avant de reconstruire
       la liste, sans quoi ajouter ou supprimer une ligne les effacerait. */
    function memoriserSaisies(){
      invFamilles.forEach(function(f, i){
        var champ = document.querySelector('#inv-familles [data-fam="' + i + '"]');
        if (champ) f.valeur = champ.value;
      });
    }

    /* Devis à produit unique : son produit devient l'article 1. */
    function convertirEnArticles(){
      if (invFamilles.length) return;
      var champ = document.getElementById('inv-price');
      invFamilles = [{
        libelle: 'Article 1 — ' + (invProduit || 'Article'),
        options: '',
        qty: invQty,
        qtyInitiale: invQtyOuverture ? invQtyOuverture[0] : invQty,
        prixTtc: invPrixTtc,
        prixHt: invPrixTtc === null ? invPrixHtCatalogue : null,
        cle: null,
        grille: null,
        prixManuel: true,
        valeur: champ ? champ.value : '',
        base: true
      }];
      invParArticle = true;
    }

    function validerAjoutArticle(){
      var st = document.getElementById('inv-aj-statut');
      var lib = (document.getElementById('inv-aj-libelle').value || '').trim();
      var opt = (document.getElementById('inv-aj-options').value || '').trim();
      var q = parseInt(document.getElementById('inv-aj-qty').value, 10);
      var p = parseFloat(document.getElementById('inv-aj-prix').value);
      var erreur = '';
      if (invAjoutEnvoi) erreur = 'Patientez : le design est en cours de téléversement.';
      else if (!lib) erreur = 'Indiquez le nom de l’article.';
      else if (!(q >= 1 && q <= 100000)) erreur = 'Indiquez une quantité entière entre 1 et 100 000.';
      else if (!(isFinite(p) && p > 0)) erreur = 'Indiquez un prix unitaire HT supérieur à 0.';
      if (erreur) { if (st) { st.className = 'hint err'; st.textContent = erreur; } return; }
      memoriserSaisies();
      convertirEnArticles();
      invFamilles.push({
        libelle: lib,
        nom: lib,
        options: opt,
        qty: q,
        qtyInitiale: q,
        prixTtc: null,
        prixHt: null,
        cle: null,
        grille: null,
        prixManuel: true,
        valeur: p.toFixed(2),
        ajout: true,
        fichier: invAjoutFichier
      });
      fermerAjoutArticle();
      construireLignesFamilles();
      updateInvoiceTotal();
      majBlocAjout();
    }

    /* ── CHIFFRAGE EN COURS, enregistré dans le devis (non envoyé) ──
       Chaque modification est enregistrée 0,9 s après la dernière frappe
       (POST /quotes/:id/chiffrage). Rouvrir la fenêtre, recharger la page ou
       changer d'admin la retrouve telle quelle. L'envoi de la facture la rend
       définitive et l'efface côté serveur. */
    var invChiffrageEtat = null, invChiffrageTimer = null, invChiffrageActif = false;

    function etatChiffrage(){
      if (!invParArticle || !invFamilles.length) return null;
      memoriserSaisies();
      return JSON.stringify({
        lignes: invFamilles.filter(function(f){ return !f.ajout; }).map(function(f){
          return { qty: f.qty, valeur: f.valeur || '', retire: !!f.retire };
        }),
        ajouts: invFamilles.filter(function(f){ return f.ajout; }).map(function(f){
          return { libelle: f.nom, options: f.options || '', qty: f.qty, valeur: f.valeur || '', fichier: f.fichier || undefined };
        })
      });
    }
    function bandeauChiffrage(texte){
      var el = document.getElementById('inv-encours');
      if (!el) return;
      el.style.display = texte ? '' : 'none';
      el.innerHTML = '';
      if (!texte) return;
      var b = document.createElement('b'); b.textContent = texte;
      el.appendChild(b);
      el.appendChild(document.createTextNode(' Rien n’est envoyé au client avant « Envoyer la facture ».'));
      var lien = document.createElement('button');
      lien.type = 'button'; lien.textContent = 'Repartir du devis d’origine';
      lien.addEventListener('click', repartirDevisOrigine);
      el.appendChild(lien);
    }
    function boutonDevis(id){
      var tous = document.querySelectorAll('.js-invoice');
      for (var k = 0; k < tous.length; k++) if (tous[k].getAttribute('data-qid') === id) return tous[k];
      return null;
    }
    function planifierSauvegarde(){
      if (!invChiffrageActif || !invQuoteId) return;
      if (invChiffrageTimer) clearTimeout(invChiffrageTimer);
      invChiffrageTimer = setTimeout(sauverChiffrage, 900);
    }
    function sauverChiffrage(){
      invChiffrageTimer = null;
      var id = invQuoteId;
      var etat = etatChiffrage();
      if (!id || etat === null || etat === invChiffrageEtat) return;
      fetch('/api/admin/quotes/' + encodeURIComponent(id) + '/chiffrage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ chiffrage: JSON.parse(etat) })
      })
        .then(function(r){ return r.json(); })
        .then(function(d){
          if (!d || !d.ok) {
            if (invQuoteId === id) bandeauChiffrage('Chiffrage NON enregistré' + (d && d.error ? ' : ' + d.error : '') + '.');
            return;
          }
          if (invQuoteId === id) invChiffrageEtat = etat;
          var btn = boutonDevis(id);
          if (btn) {
            if (d.chiffrage) btn.setAttribute('data-chiffrage', JSON.stringify(d.chiffrage));
            else btn.removeAttribute('data-chiffrage');
          }
          if (invQuoteId === id) bandeauChiffrage(d.chiffrage ? 'Chiffrage en cours enregistré ✓' : '');
        })
        .catch(function(){
          if (invQuoteId === id) bandeauChiffrage('Chiffrage NON enregistré (réseau).');
        });
    }
    /* Reprend le chiffrage enregistré : prix, quantités, retraits, ajouts.
       Lignes ignorées si les articles d'origine ont changé depuis. */
    function restaurerChiffrage(json){
      if (!json) return;
      var c;
      try { c = JSON.parse(json); } catch (e) { return; }
      if (!c || (invFamilles.length && !invParArticle)) return;
      var lignes = Array.isArray(c.lignes) ? c.lignes : [];
      if (lignes.length && lignes.length === invFamilles.length) {
        lignes.forEach(function(l, i){
          var f = invFamilles[i];
          if (Number(l.qty) >= 1) f.qty = Number(l.qty);
          if (l.valeur !== '' && l.valeur !== undefined) { f.valeur = String(l.valeur); f.prixManuel = true; }
          f.retire = l.retire === true;
        });
      }
      var ajouts = Array.isArray(c.ajouts) ? c.ajouts : [];
      if (ajouts.length && ajoutPossible()) {
        convertirEnArticles();
        ajouts.forEach(function(a){
          invFamilles.push({
            libelle: String(a.libelle || 'Article'), nom: String(a.libelle || 'Article'),
            options: String(a.options || ''), qty: Number(a.qty) || 1, qtyInitiale: Number(a.qty) || 1,
            prixTtc: null, prixHt: null, cle: null, grille: null, prixManuel: true,
            valeur: a.valeur ? String(a.valeur) : '', ajout: true, fichier: a.fichier || null
          });
        });
      }
      var quand = '';
      try { quand = c.date ? new Date(c.date).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; } catch (e) {}
      bandeauChiffrage('Chiffrage en cours repris' + (c.admin ? ' (' + c.admin + (quand ? ', ' + quand : '') + ')' : '') + '.');
    }
    function repartirDevisOrigine(){
      var id = invQuoteId;
      if (!id) return;
      confirmerChiffrage(
        'Repartir du devis d’origine ?',
        'Le chiffrage en cours (prix saisis, quantités corrigées, articles ajoutés) sera effacé pour tous les admins. Le devis du client, lui, ne change pas.',
        'Effacer le chiffrage',
        function(){ effacerChiffrageEnCours(id); }
      );
    }
    function effacerChiffrageEnCours(id){
      if (invChiffrageTimer) { clearTimeout(invChiffrageTimer); invChiffrageTimer = null; }
      invChiffrageActif = false;
      fetch('/api/admin/quotes/' + encodeURIComponent(id) + '/chiffrage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ chiffrage: null })
      })
        .then(function(r){ return r.json(); })
        .then(function(d){
          if (!d || !d.ok) { showAlert('Erreur', (d && d.error) || 'Le chiffrage n’a pas pu être effacé.', 'error'); invChiffrageActif = true; return; }
          var btn = boutonDevis(id);
          if (btn) { btn.removeAttribute('data-chiffrage'); btn.click(); }
        })
        .catch(function(){ showAlert('Erreur', 'Le serveur n’a pas répondu.', 'error'); invChiffrageActif = true; });
    }

    function supprimerAjout(i){
      var f = invFamilles[i];
      if (!f || !f.ajout) return;
      var libelle = '« ' + f.qty + '× ' + f.nom + (f.options ? ' — ' + f.options : '') + ' »';
      confirmerChiffrage(
        'Supprimer cet article ?',
        libelle + ' sera retiré de la facture. Il n’a pas encore été envoyé au client : vous pourrez l’ajouter à nouveau si besoin.',
        'Supprimer',
        function(){
          memoriserSaisies();
          invFamilles.splice(i, 1);
          construireLignesFamilles();
          updateInvoiceTotal();
          majBlocAjout();
        }
      );
    }

    function openInvoice(id,email,nom,produit,qty,flockCount,famillesJson,articlesJson,prixTtc,qte){
      invQuoteId=id;
      invProduit = String(produit || '');
      invQty=Math.max(1,parseInt(qty,10)||1);
      invFlockCount=Math.max(0,parseInt(flockCount,10)||0);
      invPrixTtc = prixCatalogue(prixTtc);
      qte = qte || {};
      invQteModifiable = !!qte.modifiable;
      invQtyDemandee = qte.demandee || null;
      invGrille = lireGrille(qte.grille);
      invPrixManuel = false;

      invFamilles = [];
      invParArticle = false;
      if (articlesJson) {
        try {
          var articles = JSON.parse(articlesJson);
          if (Array.isArray(articles) && articles.length >= 1) {
            invFamilles = articles.map(function(a, i){
              return {
                libelle: 'Article ' + (i + 1) + ' — ' + String(a.libelle || 'Article'),
                options: String(a.options || ''),
                qty: Number(a.qty) || 0,
                qtyInitiale: (articles.length === 1 && qte && qte.demandee) ? qte.demandee : (Number(a.qty) || 0),
                prixTtc: prixCatalogue(a.prixTtc),
                prixHt: prixCatalogue(a.prixHt),   // patchs : catalogue HT
                // Palier : clé et grille du produit (plusieurs lignes d'un même
                // produit se cumulent, comme dans le configurateur).
                cle: a.cle ? String(a.cle) : null,
                grille: lireGrille(a.grille),
                prixManuel: false
              };
            });
            invParArticle = true;
          }
        } catch (e) {
          console.warn('Articles du devis illisibles, chiffrage par famille :', e);
        }
      }
      if (!invParArticle && famillesJson) {
        try {
          var lues = JSON.parse(famillesJson);
          if (Array.isArray(lues)) {
            invFamilles = lues.filter(function(f){
              return f && f.libelle && (Number(f.qty) || 0) > 0;
            }).map(function(f){
              return { libelle: f.libelle, qty: f.qty, prixTtc: prixCatalogue(f.prixTtc), prixHt: prixCatalogue(f.prixHt) };
            });
          }
        } catch (e) {
          /* Attribut illisible : on ne bloque pas le chiffrage, on retombe sur
             le champ unique. Mieux vaut un devis chiffré grossièrement qu'un
             devis impossible à envoyer. */
          console.warn('Familles du devis illisibles, chiffrage global :', e);
        }
      }

      document.getElementById('inv-sub').textContent =
        email ? ('Destinataire : '+email) : 'Aucune adresse e-mail renseignée pour ce client.';
      document.getElementById('inv-qty').textContent = invQty;
      /* Prix catalogue connu : pré-rempli, et saisi TTC. Sinon, saisie HT.
         Exception, les PATCHS : leur prix catalogue est HT (affiché HT dans
         le configurateur) — pré-rempli dans le champ HT, TVA ajoutée. */
      var prixHtSimple = invPrixTtc === null ? prixCatalogue(qte.prixHt) : null;
      invPrixHtCatalogue = prixHtSimple;
      document.getElementById('inv-price').value = invPrixTtc !== null
        ? invPrixTtc.toFixed(2)
        : (prixHtSimple !== null ? prixHtSimple.toFixed(2) : '');
      var lblPrix = document.getElementById('inv-price-lbl');
      if (lblPrix) {
        lblPrix.textContent = invPrixTtc !== null
          ? 'Prix unitaire TTC catalogue (€)'
          : (prixHtSimple !== null ? 'Prix unitaire HT catalogue (€)' : 'Prix unitaire HT (€)');
      }
      document.getElementById('inv-total').textContent='—';

      /* Quantité corrigeable, en mode prix unique. */
      invQtyOuverture = invParArticle
        ? invFamilles.map(function(f){ return f.qty; })
        : [invQty];
      var blocQte = document.getElementById('inv-qte-bloc');
      if (blocQte) {
        var qteSimple = invQteModifiable && !invFamilles.length;
        blocQte.style.display = qteSimple ? '' : 'none';
        var champQte = document.getElementById('inv-qte');
        if (champQte) champQte.value = String(invQty);
        noteQuantite(invQty);
      }

      /* Remise à zéro : sans elle, la modale rouverte sur un AUTRE devis
         afficherait encore la TVA du précédent, sous un total vide. */
      chargerTaxes(invQuoteId);
      afficherTva(0);

      invChiffrageActif = false;
      if (invChiffrageTimer) { clearTimeout(invChiffrageTimer); invChiffrageTimer = null; }
      bandeauChiffrage('');
      restaurerChiffrage(qte.chiffrage);

      construireLignesFamilles();

      // Bloc « chiffrage assisté » : visible seulement si des pièces sont floquées.
      var fb=document.getElementById('inv-flock-block');
      if(fb){
        fb.style.display = invFlockCount>0 ? 'block' : 'none';
        var fp=document.getElementById('inv-flock-price'); if(fp) fp.value='';
        var fi=document.getElementById('inv-flock-info');
        if(fi) fi.textContent = invFlockCount+' pièce(s) à floquer';
        var bd=document.getElementById('inv-breakdown'); if(bd) bd.textContent='';
      }
      /* Des prix catalogue ont pu être pré-remplis : le total s'affiche dès
         l'ouverture, sans attendre une frappe. */
      updateInvoiceTotal();
      /* Message provisoire, le temps que le serveur rende le vrai. Il évite un
         champ vide pendant la requête, et sert de repli si elle échoue. */
      document.getElementById('inv-msg').value =
        'Bonjour '+(nom||'')+',\\n\\n'+
        'Voici votre devis pour '+(produit||'votre commande personnalisée')+'. '+
        'Vous pouvez le régler directement via le lien ci-dessous.\\n\\n'+
        'Merci de votre confiance.\\nL\\'équipe Massacre Officiel';

      /* LE MESSAGE RÉEL, rendu par le serveur avec les données de CE devis.
         Ce qui s'affiche ici est exactement ce que recevra le client.

         Remplace un montage qui demandait l'APERÇU (avec ses variables
         d'exemple : Jean Dupont, 125,00 €…) puis tentait d'y substituer les
         vraies valeurs par recherche-remplacement. Un remplacement global du
         chiffre 5 par la quantité touchait TOUT le message : « 125,00 € » devenait
         « 123,00 € » pour une quantité de 3. Et faute de total réel, le montant
         d'exemple partait tel quel au client. */
      if (invQuoteId) {
        fetch('/api/admin/message-templates/render/'+encodeURIComponent(invQuoteId),
              {credentials:'same-origin'})
          .then(function(r){return r.json();})
          .then(function(d){
            if(d.ok && d.message) document.getElementById('inv-msg').value = d.message;
          })
          .catch(function(){
            /* Le message provisoire reste en place : l'admin peut l'ajuster et
               envoyer. Ne jamais bloquer la facturation pour un pré-remplissage. */
          });
      }
      var st=document.getElementById('inv-status');
      st.textContent=''; st.className='hint';
      var btn=document.getElementById('inv-send');
      btn.disabled=false; btn.textContent='Envoyer la facture';
      /* Prix manquants : bouton bloqué et compteur, dès l'ouverture. */
      var resteEl = document.getElementById('inv-reste');
      if (resteEl) { resteEl.style.display = 'none'; resteEl.textContent = ''; }
      if (invFamilles.length) majResteASaisir();
      var msgBloc = document.querySelector('#inv-modal .inv-msg-bloc');
      if (msgBloc) msgBloc.open = false;
      fermerAjoutArticle();
      majBlocAjout();
      /* État de référence : seules les modifications APRÈS l'ouverture
         déclenchent un enregistrement du chiffrage en cours. */
      invChiffrageEtat = etatChiffrage();
      invChiffrageActif = true;
      document.getElementById('inv-modal').classList.add('open');
      setTimeout(function(){
        /* Le premier champ à remplir, selon le mode : en multi-familles le
           champ de prix unique est masqué, le focus y serait invisible. */
        /* Priorité au premier champ VIDE : les prix catalogue sont déjà là. */
        var premier = invFamilles.length
          ? (document.querySelector('#inv-familles input:placeholder-shown')
             || document.querySelector('#inv-familles input'))
          : document.getElementById('inv-price');
        if (premier) premier.focus();
      },60);
    }

    /* Rappel de la quantité demandée à l'origine, sous le champ. */
    function noteQuantite(q){
      var note = document.getElementById('inv-qte-note');
      if (!note) return;
      note.textContent = invQtyDemandee && q !== invQtyDemandee
        ? 'demandé : ' + invQtyDemandee
        : '';
    }

    /* Mode prix unique : l'admin corrige la quantité. Le prix catalogue du
       nouveau palier est proposé — sauf si l'admin a saisi le prix lui-même. */
    function changerQuantiteSimple(){
      var champ = document.getElementById('inv-qte');
      var q = champ ? parseInt(champ.value, 10) : NaN;
      if (!(q >= 1 && q <= 100000)) return; // saisie en cours : on attend
      invQty = q;
      document.getElementById('inv-qty').textContent = invQty;
      noteQuantite(q);
      if (invGrille && !invPrixManuel) {
        var p = palierDepuisGrille(q, invGrille);
        var prix = document.getElementById('inv-price');
        var lbl = document.getElementById('inv-price-lbl');
        if (p !== null && invGrille.enHt) {
          // Patchs : prix catalogue HT, TVA ajoutée (champ en HT).
          invPrixTtc = null;
          if (prix) prix.value = p.toFixed(2);
          if (lbl) lbl.textContent = 'Prix unitaire HT catalogue (€)';
        } else if (p !== null) {
          invPrixTtc = p;
          if (prix) prix.value = p.toFixed(2);
          if (lbl) lbl.textContent = 'Prix unitaire TTC catalogue (€)';
        } else {
          // Au-delà du dernier palier (patchs ≥ 100 : « sur demande ») : à saisir.
          invPrixTtc = null;
          if (prix) prix.value = '';
          if (lbl) lbl.textContent = 'Prix unitaire HT (€) — sur demande à cette quantité';
        }
      }
      updateInvoiceTotal();
    }

    /* Mode par article : l'admin corrige la quantité d'une ligne. Le palier se
       lit sur la quantité TOTALE du produit dans le devis (deux lignes de 10
       patchs = 20 patchs) : toutes les lignes du même produit sont revues,
       sauf celles dont l'admin a saisi le prix à la main. */
    function changerQuantiteArticle(i, valeur){
      var q = parseInt(valeur, 10);
      if (!(q >= 1 && q <= 100000)) return;
      invFamilles[i].qty = q;
      var pieces = document.querySelector('#inv-familles [data-fam-pieces="' + i + '"]');
      if (pieces) pieces.textContent = pieces.textContent.replace(/^\\d+/, String(q));
      var note = document.querySelector('#inv-familles [data-fam-note="' + i + '"]');
      if (note) {
        var f0 = invFamilles[i];
        note.textContent = q !== f0.qtyInitiale ? 'demandé : ' + f0.qtyInitiale : '';
      }
      var cle = invFamilles[i].cle;
      if (cle) {
        var total = 0;
        invFamilles.forEach(function(f){ if (f.cle === cle) total += f.qty; });
        invFamilles.forEach(function(f, j){
          if (f.cle !== cle || f.prixManuel || !f.grille) return;
          var p = palierDepuisGrille(total, f.grille);
          var champ = document.querySelector('#inv-familles [data-fam="' + j + '"]');
          if (!champ) return;
          if (p !== null && f.grille.enHt) {
            // Patchs : prix catalogue HT, TVA ajoutée.
            f.prixHt = p; f.prixTtc = null;
            champ.value = p.toFixed(2);
            champ.removeAttribute('data-ttc');
          } else if (p !== null) {
            f.prixTtc = p;
            champ.value = p.toFixed(2);
            champ.setAttribute('data-ttc', '1');
          } else if (f.prixTtc !== null || f.prixHt !== null) {
            f.prixTtc = null; f.prixHt = null;
            champ.value = '';
            champ.removeAttribute('data-ttc');
            champ.placeholder = 'sur demande';
          }
        });
        /* Le palier et l'étiquette HT / TTC suivent la nouvelle quantité. */
        invFamilles.forEach(function(f, j){
          if (f.cle !== cle) return;
          var champJ = document.querySelector('#inv-familles [data-fam="' + j + '"]');
          var pal = document.querySelector('#inv-familles [data-fam-palier="' + j + '"]');
          if (pal) pal.textContent = texteDePalier(total, f.grille, !!(champJ && champJ.getAttribute('data-ttc') === '1') || (f.prixHt !== null && f.prixHt !== undefined));
          majUniteLigne(j);
        });
      }
      updateInvoiceTotal();
    }

    /**
     * Construit les lignes de prix par famille, ou bascule en mode simple.
     *
     * Les deux modes s'excluent : un devis a des familles, ou n'en a pas. Les
     * afficher ensemble laisserait croire que les deux prix s'additionnent.
     */
    function construireLignesFamilles(){
      var blocFam = document.getElementById('inv-familles-block');
      var blocSimple = document.getElementById('inv-simple-block');
      var blocGrand = document.getElementById('inv-grand-block');
      var liste = document.getElementById('inv-familles');
      if (!blocFam || !blocSimple || !liste) return;

      var multi = invFamilles.length > 0;
      blocFam.style.display = multi ? 'block' : 'none';
      blocSimple.style.display = multi ? 'none' : 'flex';
      if (blocGrand) blocGrand.style.display = multi ? 'flex' : 'none';

      liste.innerHTML = '';
      var titre = document.getElementById('inv-familles-lbl');
      if (titre) {
        var avecCatalogue = invFamilles.some(function(f){
          return (f.prixTtc !== null && f.prixTtc !== undefined) || (f.prixHt !== null && f.prixHt !== undefined);
        });
        titre.textContent = avecCatalogue
          ? (invParArticle
              ? 'Prix unitaire par article — TTC catalogue pré-rempli, HT à saisir pour les autres'
              : 'Prix unitaire par type de produit — TTC catalogue pré-rempli, HT à saisir pour les autres')
          : (invParArticle
              ? 'Prix unitaire HT par article — total TTC de chaque ligne'
              : 'Prix unitaire HT par type de produit');
      }
      if (!multi) return;

      /* Palier de quantité appliqué au prix catalogue, à partir du total du
         même produit dans le devis (même règle que palierDepuisGrille). */
      var totauxParCle = {};
      invFamilles.forEach(function(f){ if (f.cle) totauxParCle[f.cle] = (totauxParCle[f.cle] || 0) + f.qty; });

      var estCatalogue = function(f){
        return (f.prixTtc !== null && f.prixTtc !== undefined) || (f.prixHt !== null && f.prixHt !== undefined);
      };
      var aChiffrer = [], auCatalogue = [];
      invFamilles.forEach(function(f, i){ (estCatalogue(f) ? auCatalogue : aChiffrer).push(i); });

      var creer = function(tag, cls, texte){
        var el = document.createElement(tag);
        if (cls) el.className = cls;
        if (texte !== undefined) el.textContent = texte;
        return el;
      };
      var entete = function(){
        var t = creer('div', 'inv-tete');
        ['Article', 'Prix unitaire', 'Qté', 'Total', invParArticle ? 'Actions' : ''].forEach(function(x){ t.appendChild(creer('span', '', x)); });
        return t;
      };

      var construireLigne = function(i){
        var f = invFamilles[i];
        var ligne = creer('div', 'inv-fam');
        ligne.setAttribute('data-fam-ligne', String(i));

        /* textContent et non innerHTML : le libellé vient des données du
           devis, donc du client. */
        var nom = creer('div', 'inv-fam-nom', f.libelle);
        if (f.ajout) nom.insertBefore(creer('span', 'inv-badge-ajout', 'AJOUT'), nom.firstChild);
        if (f.options) nom.appendChild(creer('small', '', f.options));
        if (f.ajout && f.fichier && f.fichier.url) {
          var lien = creer('a', 'inv-aj-design', '📎 ' + (f.fichier.name || 'Design'));
          lien.href = f.fichier.url; lien.target = '_blank'; lien.rel = 'noopener';
          nom.appendChild(lien);
        }
        var catalogue = f.prixTtc !== null && f.prixTtc !== undefined;
        var catalogueHt = !catalogue && f.prixHt !== null && f.prixHt !== undefined;
        var pieces = creer('small', '', f.qty + ' pièce(s)' +
          (catalogue ? ' · prix catalogue TTC' : (catalogueHt ? ' · prix catalogue HT' : ' · prix à saisir HT')));
        pieces.setAttribute('data-fam-pieces', String(i));
        nom.appendChild(pieces);
        var palier = creer('small', 'inv-palier', texteDePalier(totauxParCle[f.cle] || f.qty, f.grille, catalogue || catalogueHt));
        palier.setAttribute('data-fam-palier', String(i));
        nom.appendChild(palier);

        var champ = document.createElement('input');
        champ.type = 'number';
        champ.min = '0.01';
        champ.step = '0.01';
        champ.placeholder = '0,00';
        champ.setAttribute('data-fam', String(i));
        if (catalogue) {
          champ.value = f.prixTtc.toFixed(2);
          champ.setAttribute('data-ttc', '1');
        } else if (catalogueHt) {
          // Patchs : prix catalogue HT, saisie HT — la TVA s'ajoute.
          champ.value = f.prixHt.toFixed(2);
        }
        /* Saisie mémorisée (liste reconstruite après un ajout) : prioritaire. */
        if (f.valeur !== undefined && f.valeur !== '') champ.value = f.valeur;
        champ.setAttribute('aria-label',
          (catalogue ? 'Prix unitaire TTC catalogue — ' : 'Prix unitaire HT — ') + f.libelle);
        champ.addEventListener('input', function(){
          f.prixManuel = true; // saisi à la main : le palier ne l'écrase plus
          updateInvoiceTotal();
        });
        var prix = creer('div', 'inv-prix');
        prix.appendChild(champ);
        var unite = creer('span', 'inv-unite');
        unite.setAttribute('data-fam-unite', String(i));
        prix.appendChild(unite);

        var qte = creer('div', 'inv-qte');
        /* Quantité corrigeable, par article (hors commande de groupe). */
        if (invParArticle && invQteModifiable) {
          var champQte = document.createElement('input');
          champQte.type = 'number';
          champQte.min = '1';
          champQte.max = '100000';
          champQte.step = '1';
          champQte.value = String(f.qty);
          champQte.setAttribute('data-fam-qty', String(i));
          champQte.setAttribute('aria-label', 'Quantité — ' + f.libelle);
          champQte.addEventListener('input', function(){ changerQuantiteArticle(i, champQte.value); });
          qte.appendChild(champQte);
        } else {
          qte.appendChild(creer('span', 'mono', String(f.qty)));
        }
        var noteQte = creer('small', '');
        noteQte.setAttribute('data-fam-note', String(i));
        qte.appendChild(noteQte);

        var total = creer('div', 'inv-fam-total is-empty', '—');
        total.setAttribute('data-fam-total', String(i));

        /* Colonne ACTIONS : retirer l'article (le client s'est trompé). Il
           disparaîtra du devis et de la facture à l'envoi ; réversible
           jusque-là. */
        var actions = creer('div', 'inv-actions');
        if (f.ajout) {
          /* Article ajouté : simplement supprimé de la liste (rien d'enregistré). */
          var suppr = creer('button', 'inv-retirer', '✕ Supprimer');
          suppr.type = 'button';
          suppr.addEventListener('click', function(){ supprimerAjout(i); });
          actions.appendChild(suppr);
        } else if (invParArticle && !f.base) {
          var retirer = creer('button', 'inv-retirer', '🗑 Retirer');
          retirer.type = 'button';
          retirer.setAttribute('data-fam-retirer', String(i));
          retirer.addEventListener('click', function(){ demanderRetrait(i); });
          actions.appendChild(retirer);
        }

        ligne.appendChild(nom);
        ligne.appendChild(prix);
        ligne.appendChild(qte);
        ligne.appendChild(total);
        ligne.appendChild(actions);
        return ligne;
      };

      var section = function(titre, indices, cls, compteId){
        if (!indices.length) return;
        var bloc = creer('div', 'inv-section' + (cls ? ' ' + cls : ''));
        var h = creer('h4', '', titre);
        if (compteId) {
          var compte = creer('span', 'inv-compte');
          compte.id = compteId;
          h.appendChild(compte);
        }
        bloc.appendChild(h);
        bloc.appendChild(entete());
        indices.forEach(function(i){ bloc.appendChild(construireLigne(i)); });
        liste.appendChild(bloc);
      };
      /* À CHIFFRER d'abord : c'est là que l'admin a du travail. */
      section('À chiffrer', aChiffrer, 'is-a-chiffrer', 'inv-a-chiffrer-n');
      section('Prix catalogue', auCatalogue, 'is-catalogue', '');
      invFamilles.forEach(function(f, i){ majUniteLigne(i); });
      majRetraits();

      /* ENTRÉE : passe au prix suivant à saisir (puis au bouton d'envoi). */
      if (liste.getAttribute('data-entree') !== '1') {
        liste.setAttribute('data-entree', '1');
        liste.addEventListener('keydown', function(ev){
          if (ev.key !== 'Enter') return;
          var cible = ev.target;
          if (!cible || cible.tagName !== 'INPUT') return;
          ev.preventDefault();
          var champs = Array.prototype.slice.call(liste.querySelectorAll('input[data-fam]:not([disabled])'));
          var vide = function(c){ return !(parseFloat(c.value) > 0); };
          var apres = champs.slice(champs.indexOf(cible) + 1);
          var suivant = apres.filter(vide)[0] || champs.filter(vide)[0] || apres[0];
          var envoi = document.getElementById('inv-send');
          if (suivant && suivant !== cible) suivant.focus();
          else if (envoi && !envoi.disabled) envoi.focus();
        });
      }
    }

    /* « Palier 20–49 pièces » sous un prix catalogue : d'où vient le prix. */
    function texteDePalier(qty, grille, catalogue){
      if (!catalogue || !grille || !grille.tiers || !grille.tiers.length) return '';
      var t = grille.tiers;   // triés par min décroissant
      for (var k = 0; k < t.length; k++) {
        if (t[k].min <= qty) {
          var haut = k > 0 ? t[k - 1].min - 1 : 0;
          if (haut > t[k].min) return 'Palier ' + t[k].min + '–' + haut + ' pièces';
          if (haut === t[k].min) return 'Palier ' + t[k].min + ' pièces';
          return 'Palier ' + t[k].min + ' pièces et plus';
        }
      }
      return '';
    }

    /* CONFIRMATION avant de retirer — ou de rétablir — un article : un clic
       malheureux ne doit pas faire disparaître un article de la facture. */
    var invConfIndex = -1;
    /* Action à exécuter sur « OK » de la modale de confirmation (null = retrait
       ou rétablissement de invConfIndex, le cas historique). */
    var invConfAction = null;

    /* Même modale de confirmation que « Retirer », pour toute action de la
       fenêtre de chiffrage : jamais l'alerte du navigateur. */
    function confirmerChiffrage(titreTxt, texteTxt, libelleOk, action){
      invConfIndex = -1;
      invConfAction = action;
      var titre = document.getElementById('inv-conf-titre');
      var texte = document.getElementById('inv-conf-texte');
      var ok = document.getElementById('inv-conf-ok');
      if (titre) titre.textContent = titreTxt;
      if (texte) texte.textContent = texteTxt;
      if (ok) { ok.textContent = libelleOk; ok.className = 'btn danger'; }
      var m = document.getElementById('inv-conf-modal');
      if (m) m.classList.add('open');
      setTimeout(function(){ if (ok) ok.focus(); }, 40);
    }

    function demanderRetrait(i){
      invConfAction = null;
      var f = invFamilles[i];
      if (!f) return;
      var restants = invFamilles.filter(function(x){ return !x.retire && !x.ajout; }).length;
      if (!f.retire && restants <= 1) return;
      invConfIndex = i;
      var libelle = '« ' + f.qty + '× ' + f.libelle + (f.options ? ' — ' + f.options : '') + ' »';
      var titre = document.getElementById('inv-conf-titre');
      var texte = document.getElementById('inv-conf-texte');
      var ok = document.getElementById('inv-conf-ok');
      if (f.retire) {
        if (titre) titre.textContent = 'Rétablir cet article ?';
        if (texte) texte.textContent = libelle + ' sera de nouveau facturé. Pensez à vérifier son prix avant l’envoi.';
        if (ok) { ok.textContent = 'Rétablir'; ok.className = 'btn primary'; }
      } else {
        if (titre) titre.textContent = 'Retirer cet article ?';
        if (texte) texte.textContent = libelle + ' sera supprimé du devis et de la facture à l’envoi. Vous pourrez le rétablir tant que la facture n’est pas envoyée.';
        if (ok) { ok.textContent = 'Retirer'; ok.className = 'btn danger'; }
      }
      var m = document.getElementById('inv-conf-modal');
      if (m) m.classList.add('open');
      setTimeout(function(){ if (ok) ok.focus(); }, 40);
    }
    function fermerConfRetrait(){
      var m = document.getElementById('inv-conf-modal');
      if (m) m.classList.remove('open');
      var i = invConfIndex;
      invConfIndex = -1;
      // Le focus revient sur le bouton de la ligne : on garde sa place.
      var b = i >= 0 ? document.querySelector('#inv-familles [data-fam-retirer="' + i + '"]') : null;
      if (b) b.focus();
    }
    function validerConfRetrait(){
      var i = invConfIndex;
      var action = invConfAction;
      invConfAction = null;
      fermerConfRetrait();
      if (action) action();
      else if (i >= 0) basculerRetrait(i);
    }

    /* Retire (ou rétablit) un article. Ligne barrée, champs désactivés, hors
       des totaux et des prix à saisir. Le DERNIER article restant ne peut pas
       être retiré : une facture doit garder au moins une ligne. */
    function basculerRetrait(i){
      var f = invFamilles[i];
      if (!f) return;
      var restants = invFamilles.filter(function(x){ return !x.retire && !x.ajout; }).length;
      if (!f.retire && restants <= 1) return;
      f.retire = !f.retire;
      majRetraits();
      updateInvoiceTotal();
    }
    function majRetraits(){
      var restants = invFamilles.filter(function(x){ return !x.retire && !x.ajout; }).length;
      var nbRetires = invFamilles.filter(function(x){ return x.retire; }).length;
      invFamilles.forEach(function(f, i){
        var ligne = document.querySelector('#inv-familles [data-fam-ligne="' + i + '"]');
        if (!ligne) return;
        ligne.classList.toggle('is-retire', !!f.retire);
        var champs = ligne.querySelectorAll('input');
        for (var k = 0; k < champs.length; k++) champs[k].disabled = !!f.retire;
        var b = ligne.querySelector('[data-fam-retirer]');
        if (b) {
          b.textContent = f.retire ? '↺ Rétablir' : '🗑 Retirer';
          b.disabled = !f.retire && restants <= 1;
          b.title = b.disabled ? 'Il doit rester au moins un article sur la facture' : '';
        }
      });
      var el = document.getElementById('inv-retraits');
      if (el) {
        el.textContent = nbRetires
          ? nbRetires + (nbRetires > 1 ? ' articles retirés : ils seront supprimés' : ' article retiré : il sera supprimé') +
            ' du devis et de la facture'
          : '';
        el.style.display = nbRetires ? '' : 'none';
      }
    }

    /* Prix manquants : lignes surlignées, compteur « À chiffrer », et envoi
       bloqué tant qu'il en reste — avec le nombre, pour que l'admin sache
       pourquoi le bouton ne répond pas. */
    function majResteASaisir(){
      var lignes = document.querySelectorAll('#inv-familles .inv-fam');
      var reste = 0, aChiffrerReste = 0;
      for (var k = 0; k < lignes.length; k++) {
        if (lignes[k].classList.contains('is-retire')) { lignes[k].classList.remove('is-vide'); continue; }
        var champ = lignes[k].querySelector('input[data-fam]');
        var vide = !(champ && parseFloat(champ.value) > 0);
        lignes[k].classList.toggle('is-vide', vide);
        if (vide) {
          reste++;
          if (lignes[k].closest('.is-a-chiffrer')) aChiffrerReste++;
        }
      }
      var compte = document.getElementById('inv-a-chiffrer-n');
      if (compte) {
        compte.textContent = aChiffrerReste
          ? aChiffrerReste + ' prix à saisir'
          : 'tous saisis ✓';
        compte.className = 'inv-compte' + (aChiffrerReste ? '' : ' is-ok');
      }
      var el = document.getElementById('inv-reste');
      if (el) {
        el.textContent = reste ? 'Reste ' + reste + ' prix à saisir avant l’envoi' : '';
        el.style.display = reste ? '' : 'none';
      }
      var btn = document.getElementById('inv-send');
      if (btn && btn.textContent === 'Envoyer la facture') btn.disabled = reste > 0;
    }

    /* Étiquette HT / TTC collée au champ de prix d'une ligne. */
    function majUniteLigne(i){
      var champ = document.querySelector('#inv-familles [data-fam="' + i + '"]');
      var u = document.querySelector('#inv-familles [data-fam-unite="' + i + '"]');
      if (!champ || !u) return;
      var ttc = champ.getAttribute('data-ttc') === '1';
      u.textContent = ttc ? 'TTC' : 'HT';
      u.className = 'inv-unite' + (ttc ? '' : ' is-ht');
    }

    /**
     * Les prix HT saisis par famille, et ce qu'ils deviennent chez Shopify.
     * - total   : total HT (somme prix HT × quantité)
     * - ttc     : total que paiera le client
     * - tarifs  : prix unitaires À ENVOYER, indexés par libellé (TTC en
     *             boutique TTC, HT sinon — voir prixUnitaireEnvoye)
     * @returns {{tarifs:Object, total:number, ttc:number, complet:boolean}}
     */
    function lireTarifsFamilles(){
      var tarifs = {}, parIndex = [], total = 0, ttc = 0, complet = true;
      /* Totaux SÉPARÉS : les prix catalogue sont déjà TTC (rien ne s'y
         ajoute) ; seuls les articles sans prix unitaire, saisis HT, portent
         une TVA. Le récapitulatif sous le total les distingue. */
      var catalogueTtc = 0, saisiHt = 0, saisiTtc = 0;
      invFamilles.forEach(function(f, i){
        var champ = document.querySelector('#inv-familles [data-fam="'+i+'"]');
        var v = champ ? parseFloat(champ.value) : NaN;
        var cellule = document.querySelector('#inv-familles [data-fam-total="'+i+'"]');
        /* Article RETIRÉ : hors totaux, sans prix exigé ; le serveur le
           supprime du devis et du brouillon. */
        if (f.retire) {
          parIndex[i] = null;
          if (cellule) { cellule.textContent = 'retiré'; cellule.className = 'inv-fam-total is-empty'; }
          return;
        }
        if (isFinite(v) && v > 0) {
          var enTtc = !!(champ && champ.getAttribute('data-ttc') === '1');
          var envoye, sousTotal, ttcL;
          if (enTtc) {
            /* Prix catalogue TTC : le client paie v × qté, sans TVA ajoutée.
               Le HT n'en est qu'une lecture, pour le détail sous le total. */
            envoye = envoyeDepuisTtc(v);
            ttcL = envoiEnTtc() ? envoye * f.qty : ttcLigne(envoye, f.qty);
            sousTotal = envoiEnTtc() ? htDepuisTtc(v) * f.qty : envoye * f.qty;
          } else {
            envoye = prixUnitaireEnvoye(v);
            sousTotal = v * f.qty;
            ttcL = ttcLigne(v, f.qty);
          }
          tarifs[f.libelle] = envoye;
          /* Par article : le prix à envoyer, dans l'ORDRE des articles — deux
             articles identiques peuvent porter deux prix différents. */
          parIndex[i] = envoye;
          total += sousTotal;
          ttc += ttcL;
          if (enTtc) { catalogueTtc += ttcL; }
          else { saisiHt += sousTotal; saisiTtc += ttcL; }
          /* Famille : sous-total HT, il répond au prix HT saisi à côté — ou
             TTC pour une ligne au prix catalogue, saisie TTC.
             Article : total TTC de la ligne, qui s'additionne au total en tête. */
          if (cellule) {
            /* Ligne saisie HT : le total HT d'abord (ce que l'admin vient de
               saisir), et SOUS lui ce qu'il devient TTC — la TVA ne tombe pas
               d'un coup dans le total. Ligne catalogue : déjà TTC. */
            if (!enTtc) {
              cellule.textContent = euro(sousTotal) + ' HT';
              var sousTtc = document.createElement('small');
              sousTtc.className = 'inv-fam-ttc';
              sousTtc.textContent = '→ ' + euro(ttcL) + ' TTC';
              cellule.appendChild(sousTtc);
            } else {
              cellule.textContent = euro(ttcL) + ' TTC';
            }
            cellule.className = 'inv-fam-total';
          }
        } else {
          complet = false;
          parIndex[i] = null;
          if (cellule) { cellule.textContent = '—'; cellule.className = 'inv-fam-total is-empty'; }
        }
      });
      return { tarifs: tarifs, parIndex: parIndex, total: arrondi(total), ttc: arrondi(ttc), complet: complet,
               catalogueTtc: arrondi(catalogueTtc), saisiHt: arrondi(saisiHt), saisiTtc: arrondi(saisiTtc) };
    }

    function updateInvoiceTotal(){
      /* MULTI-FAMILLES : la somme des lignes, rien d'autre. Pas de prix moyen
         à calculer ni d'écart d'arrondi à expliquer — chaque ligne porte son
         tarif exact chez Shopify. */
      if (invFamilles.length) {
        var lu = lireTarifsFamilles();
        var grandEl = document.getElementById('inv-grand');
        // En tête : le TTC, c'est-à-dire ce que le client paiera.
        if (grandEl) grandEl.textContent = lu.total > 0 ? euro(lu.ttc) : '—';
        afficherTvaFamilles(lu);
        majResteASaisir();
        invTtcAffiche = lu.total > 0 ? lu.ttc : null;
        planifierSauvegarde();
        return;
      }

      var p=parseFloat(document.getElementById('inv-price').value);
      var saisi=(isFinite(p) && p>0) ? p*invQty : 0;   // dans l'unité du champ
      /* Prix catalogue : le champ est TTC, la base HT n'en est qu'une lecture.
         Sinon le champ est HT, comme toujours. */
      var catalogue = invPrixTtc !== null;
      var base = catalogue ? htDepuisTtc(saisi > 0 ? p : 0) * invQty : saisi;   // HT

      // Chiffrage assisté : ajoute (prix flocage × nb de pièces floquées).
      var flockTotal=0, flockUnit=0;
      if(invFlockCount>0){
        var fp=document.getElementById('inv-flock-price');
        flockUnit=fp ? parseFloat(fp.value) : NaN;
        if(isFinite(flockUnit) && flockUnit>=0) flockTotal=flockUnit*invFlockCount;
      }

      var grand=base+flockTotal;   // total HT (articles + flocages)

      /* Montant transmis à Shopify, réparti ensuite en prix unitaires au
         centime par le serveur : TTC en boutique TTC, HT sinon. */
      var envoye = envoiEnTtc() ? arrondi(grand*(1+tauxTva())) : grand;
      /* Prix catalogue en boutique TTC : la base part TELLE QUELLE (déjà TTC),
         seule la part flocage, saisie HT, prend la TVA. */
      if (catalogue && envoiEnTtc()) envoye = arrondi(saisi + flockTotal*(1+tauxTva()));
      var ttc = envoiEnTtc() ? envoye : arrondi(grand*(1+tauxTva()));

      var totalEl=document.getElementById('inv-total');
      totalEl.textContent = base>0 ? euro(ttc) : '—';
      invTtcAffiche = base>0 ? ttc : null;

      /* Le flocage est compris dans le total soumis à la TVA : c'est une
         prestation facturée au même titre que l'article. */
      afficherTva(base>0 ? grand : 0, ttc);

      // Détail du calcul (transparence).
      var bd=document.getElementById('inv-breakdown');
      if(bd && invFlockCount>0){
        if(base>0){
          var unitAvg = envoye/invQty;              // prix unitaire moyen envoyé
          var unitRounded = Math.round(unitAvg*100)/100;
          var shopifyTotal = unitRounded*invQty;    // ce que Shopify facturera
          var diff = Math.round((shopifyTotal-envoye)*100)/100;
          bd.innerHTML='Base : '+euro(p||0)+' × '+invQty+' = <strong>'+euro(catalogue ? saisi : base)+'</strong>'+
            (catalogue ? ' (TTC catalogue)' : '')+
            (flockTotal>0 ? ' · Flocage : '+euro(flockUnit)+' × '+invFlockCount+' = <strong>'+euro(flockTotal)+'</strong>' : '')+
            ' → Prix unitaire facturé'+(envoiEnTtc()?' TTC':'')+' : <strong>'+euro(unitRounded)+'</strong>'+
            (Math.abs(diff)>=0.01 ? ' <span style="color:var(--warn)">(total facturé '+euro(shopifyTotal)+', soit '+(diff>0?'+':'')+euro(diff)+' d\\'arrondi)</span>' : '');
        } else {
          bd.textContent='Saisissez le prix unitaire pour calculer le total.';
        }
      }

      // Prix unitaire moyen mémorisé pour l'envoi (Shopify facture unit × qty).
      window._invUnitToSend = (base>0) ? (envoye/invQty) : 0;
    }

    function closeInvoice(){
      if (invChiffrageTimer) { clearTimeout(invChiffrageTimer); sauverChiffrage(); }
      invChiffrageActif = false;
      document.getElementById('inv-modal').classList.remove('open');
      // Nettoie les pièces jointes temporaires
      window.invoiceAttachments = [];
      updateAttachmentsList();
      invQuoteId=null;
      fermerAjoutArticle();
    }

    /* ── Gestion des pièces jointes ── */
    window.invoiceAttachments = [];  // Stockage des fichiers uploadés

    function formatFileSize(bytes) {
      if (bytes === 0) return '0 B';
      const k = 1024;
      const sizes = ['B', 'KB', 'MB', 'GB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    }

    function getFileIcon(type) {
      if (type.startsWith('image/')) return 'img';
      if (type === 'application/pdf') return 'pdf';
      if (type.includes('word') || type.includes('document')) return 'doc';
      if (type.includes('sheet') || type.includes('excel')) return 'xls';
      return 'file';
    }

    function updateAttachmentsList() {
      const list = document.getElementById('inv-files-list');
      const status = document.getElementById('inv-upload-status');
      
      if (!window.invoiceAttachments || window.invoiceAttachments.length === 0) {
        list.style.display = 'none';
        status.style.display = 'none';
        return;
      }

      list.style.display = 'block';
      list.innerHTML = window.invoiceAttachments.map((file, index) => {
        const icon = getFileIcon(file.type);
        const statusClass = file.error ? 'error' : (file.uploaded ? 'uploaded' : 'uploading');
        
        return [
          '<div class="file-item ' + statusClass + '">',
          '  <div class="file-icon ' + icon + '">' + icon.toUpperCase()[0] + '</div>',
          '  <div class="file-info">',
          '    <div class="file-name" title="' + escapeHtml(file.name) + '">' + escapeHtml(file.name) + '</div>',
          '    <div class="file-size">' + formatFileSize(file.size || 0) + (file.error ? ' - ' + escapeHtml(file.error) : '') + '</div>',
          '    ' + (!file.uploaded && !file.error ? '<div class="upload-progress"><div class="upload-bar" style="width:' + (file.progress || 0) + '%"></div></div>' : ''),
          '  </div>',
          '  <div class="file-actions">',
          '    <button type="button" class="file-remove" onclick="removeAttachment(' + index + ')" title="Supprimer">×</button>',
          '  </div>',
          '</div>'
        ].join('');
      }).join('');

      // Status global
      const uploaded = window.invoiceAttachments.filter(f => f.uploaded).length;
      const total = window.invoiceAttachments.length;
      const errors = window.invoiceAttachments.filter(f => f.error).length;
      
      if (errors > 0) {
        status.className = 'hint err';
        status.textContent = errors + ' fichier' + (errors > 1 ? 's' : '') + ' en erreur sur ' + total;
        status.style.display = 'block';
      } else if (uploaded === total && total > 0) {
        status.className = 'hint ok';
        status.textContent = uploaded + ' fichier' + (uploaded > 1 ? 's' : '') + ' prêt' + (uploaded > 1 ? 's' : '') + ' à envoyer';
        status.style.display = 'block';
      } else if (uploaded < total) {
        status.className = 'hint';
        status.textContent = 'Upload en cours... ' + uploaded + '/' + total;
        status.style.display = 'block';
      } else {
        status.style.display = 'none';
      }
    }

    function removeAttachment(index) {
      if (window.invoiceAttachments && window.invoiceAttachments[index]) {
        window.invoiceAttachments.splice(index, 1);
        updateAttachmentsList();
      }
    }

    async function uploadFile(file) {
      // Validation côté client
      if (file.size > 10 * 1024 * 1024) {
        return { error: 'Fichier trop volumineux (max 10 MB)' };
      }

      const allowedTypes = [
        'image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'application/pdf', 'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain'
      ];
      
      if (!allowedTypes.includes(file.type)) {
        return { error: 'Type de fichier non autorisé' };
      }

      const formData = new FormData();
      formData.append('file', file);

      try {
        const response = await fetch('/api/uploads/quote-attachment', {
          method: 'POST',
          body: formData
        });

        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          return { error: error.message || "Erreur d'upload" };
        }

        const result = await response.json();
        return {
          name: result.name || file.name,
          url: result.url,
          type: result.type || file.type,
          size: result.size || file.size
        };
      } catch (e) {
        return { error: 'Erreur réseau: ' + e.message };
      }
    }

    async function handleFiles(files) {
      if (!files || files.length === 0) return;

      // Limite à 5 fichiers au total
      const currentCount = window.invoiceAttachments ? window.invoiceAttachments.length : 0;
      const filesToProcess = Array.from(files).slice(0, 5 - currentCount);
      
      if (filesToProcess.length < files.length) {
        document.getElementById('inv-upload-status').textContent = 'Maximum 5 fichiers autorisés';
        document.getElementById('inv-upload-status').className = 'hint err';
        document.getElementById('inv-upload-status').style.display = 'block';
      }

      for (const file of filesToProcess) {
        const fileObj = {
          name: file.name,
          type: file.type,
          size: file.size,
          progress: 0,
          uploaded: false,
          error: null
        };

        window.invoiceAttachments.push(fileObj);
        updateAttachmentsList();

        // Upload async
        const result = await uploadFile(file);
        const index = window.invoiceAttachments.length - 1;
        
        if (result.error) {
          window.invoiceAttachments[index].error = result.error;
        } else {
          window.invoiceAttachments[index] = {
            ...window.invoiceAttachments[index],
            ...result,
            uploaded: true,
            progress: 100
          };
        }
        
        updateAttachmentsList();
      }
    }

    function handleFileSelect(event) {
      handleFiles(event.target.files);
      event.target.value = ''; // Reset pour permettre le même fichier
    }

    function handleDragOver(event) {
      event.preventDefault();
      event.stopPropagation();
      document.getElementById('inv-drop-zone').classList.add('drag-over');
    }

    function handleDragLeave(event) {
      event.preventDefault();
      event.stopPropagation();
      document.getElementById('inv-drop-zone').classList.remove('drag-over');
    }

    function handleFileDrop(event) {
      event.preventDefault();
      event.stopPropagation();
      document.getElementById('inv-drop-zone').classList.remove('drag-over');
      handleFiles(event.dataTransfer.files);
    }

    function sendInvoice(){
      if(!invQuoteId) return;
      if (invChiffrageTimer) { clearTimeout(invChiffrageTimer); invChiffrageTimer = null; }
      var btn=document.getElementById('inv-send');
      var st=document.getElementById('inv-status');
      var price=parseFloat(document.getElementById('inv-price').value);

      /* MULTI-FAMILLES : chaque ligne doit porter un prix. En laisser une vide
         enverrait une facture où un article est offert — au client de s'en
         apercevoir, ce qui n'arrive jamais. */
      var tarifs, prixArticles;
      if (invFamilles.length) {
        var lu = lireTarifsFamilles();
        if (!lu.complet) {
          st.className='hint err';
          st.textContent = invParArticle
            ? 'Indiquez un prix pour chaque article.'
            : 'Indiquez un prix pour chaque type de produit.';
          var manquant = document.querySelector('#inv-familles input:placeholder-shown')
                      || document.querySelector('#inv-familles input');
          if (manquant) manquant.focus();
          return;
        }
        if (invParArticle) prixArticles = lu.parIndex;   // dans l'ordre des articles
        else tarifs = lu.tarifs;   // déjà convertis (TTC en boutique TTC)
        /* Le prix unique part quand même : il sert de repli serveur si une
           ligne du brouillon ne correspond à aucune famille (devis retouché
           dans Shopify). On envoie la moyenne, cohérente avec le total. */
        var piecesTotal = invFamilles.reduce(function(s, f){ return s + (f.retire ? 0 : (Number(f.qty) || 0)); }, 0);
        price = (envoiEnTtc() ? lu.ttc : lu.total) / Math.max(1, piecesTotal || invQty);
      }

      /* QUANTITÉS CORRIGÉES : envoyées seulement si l'admin en a changé une.
         Le serveur les applique au devis ET au brouillon, puis renvoie la
         facture — ou défait tout si un garde-fou bloque l'envoi. */
      var quantites;
      if (invQteModifiable) {
        if (!invFamilles.length) {
          var qSaisie = parseInt((document.getElementById('inv-qte') || {}).value, 10);
          if (!(qSaisie >= 1 && qSaisie <= 100000)) {
            st.className='hint err';
            st.textContent='Indiquez une quantité entière entre 1 et 100 000.';
            return;
          }
        }
        /* Articles D'ORIGINE seulement : les ajoutés partent avec leur
           quantité dans articlesAjoutes. */
        var actuelles = invParArticle
          ? invFamilles.filter(function(f){ return !f.ajout; }).map(function(f){ return f.qty; })
          : (invFamilles.length ? null : [invQty]);
        if (actuelles && invQtyOuverture &&
            actuelles.some(function(q, i){ return q !== invQtyOuverture[i]; })) {
          quantites = actuelles;
        }
      }
      /* Articles RETIRÉS : positions dans la liste d'origine. Les prix (null
         pour un retiré) et les quantités restent alignés sur cette liste ; le
         serveur les filtre lui-même. */
      var articlesRetires = invParArticle
        ? invFamilles.map(function(f, i){ return f.retire ? i : -1; }).filter(function(i){ return i >= 0; })
        : [];
      if (articlesRetires.length && invParArticle && invQteModifiable) {
        quantites = invFamilles.filter(function(f){ return !f.ajout; }).map(function(f){ return f.qty; });
      }
      /* ARTICLES AJOUTÉS : en fin de liste, leurs prix en fin de prixParArticle. */
      var articlesAjoutes = invFamilles.filter(function(f){ return f.ajout; }).map(function(f){
        return { libelle: f.nom, options: f.options || '', qty: f.qty, fichier: f.fichier || undefined };
      });

      if(!isFinite(price) || price<=0){
        st.className='hint err';
        st.textContent='Indiquez un prix unitaire supérieur à 0.';
        var champPrix = document.getElementById('inv-price');
        if (champPrix && !invFamilles.length) champPrix.focus();
        return;
      }

      // Mode simple : le prix saisi est HT, on envoie le prix unitaire calculé
      // par updateInvoiceTotal (converti en TTC en boutique TTC, et incluant
      // les flocages répartis sur toutes les pièces le cas échéant).
      var unitToSend = price;
      if(!invFamilles.length){
        updateInvoiceTotal();
        if(window._invUnitToSend>0) unitToSend = window._invUnitToSend;
      }

      btn.disabled=true; btn.textContent='Envoi…';
      st.className='hint'; st.textContent='Application du prix, puis envoi…';

      fetch('/api/admin/quotes/'+encodeURIComponent(invQuoteId)+'/invoice',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          unitPrice:unitToSend,
          /* Un prix par famille, indexé par libellé — c'est lui qui titre la
             ligne du brouillon, donc l'appariement est stable. Omis pour un
             devis mono-produit : le serveur applique alors le prix unique. */
          prixParFamille: tarifs || undefined,
          /* Un prix par article, apparié PAR POSITION : le serveur recalcule
             la liste des articles et refuse un décalage. */
          prixParArticle: prixArticles || undefined,
          quantites: quantites,
          articlesRetires: articlesRetires.length ? articlesRetires : undefined,
          articlesAjoutes: articlesAjoutes.length ? articlesAjoutes : undefined,
          /* Le réglage Shopify sur lequel la conversion HT → prix envoyé
             s'est fondée. Le serveur refuse l'envoi s'il a changé entre-temps :
             le client paierait alors un autre montant que celui affiché. */
          taxesIncluses: invTaxe.taxesIncluded !== false,
          /* Le TTC que l'opérateur a sous les yeux : le serveur refuse
             l'envoi si Shopify facturerait autre chose (taux différent). */
          totalAffiche: (updateInvoiceTotal(), invTtcAffiche === null ? undefined : invTtcAffiche),
          message:document.getElementById('inv-msg').value,
          attachments: window.invoiceAttachments || []
        })
      })
      .then(function(r){return r.json().then(function(j){return {ok:r.ok,body:j};});})
      .then(function(res){
        if(res.ok && res.body.ok){
          st.className='hint ok';
          st.textContent='Facture envoyée'+(res.body.to?(' à '+res.body.to):'')+
            (res.body.total?(' — total '+String(res.body.total).replace('.',',')+' €'):'')+
            /* TVA OFFICIELLE, calculée par Shopify : c'est elle qui figure sur
               la facture, pas l'estimation affichée pendant la saisie. */
            (res.body.totalTax?(' dont TVA '+String(res.body.totalTax).replace('.',',')+' €'):'')+'.';
          btn.textContent='Envoyée';
          /* Rechargement pour afficher le nouveau statut — en revenant sur CE
             devis, dans l'onglet et à la page où l'admin se trouvait. */
          var idCarte='quote-'+invQuoteId;
          setTimeout(function(){closeInvoice();memoriserVue(idCarte);location.reload();},1800);
        }else if(res.body && res.body.ecartTva){
          /* ÉCART DE TVA : rien n'est parti. Le serveur renvoie le vrai taux
             du brouillon chiffré ; on recalcule avec lui pour que l'opérateur
             voie enfin le montant réel avant de renvoyer. */
          invTaxe = {
            rate: typeof res.body.rate === 'number' ? res.body.rate : invTaxe.rate,
            taxesIncluded: typeof res.body.taxesIncluded === 'boolean' ? res.body.taxesIncluded : invTaxe.taxesIncluded,
            taxExempt: res.body.taxExempt === true
          };
          updateInvoiceTotal();
          st.className='hint err';
          st.textContent=res.body.error;
          btn.disabled=false; btn.textContent='Vérifier et renvoyer';
        }else{
          st.className='hint err';
          st.textContent=(res.body && res.body.error) || "L'envoi a échoué.";
          btn.disabled=false; btn.textContent='Réessayer';
        }
      })
      .catch(function(e){
        st.className='hint err';
        st.textContent='Erreur réseau : '+e.message;
        btn.disabled=false; btn.textContent='Réessayer';
      });
    }

    document.addEventListener('keydown',function(e){
      if(e.key==='Escape'){
        /* Confirmation de retrait ouverte : Échap ne ferme QU'ELLE, la
           fenêtre de chiffrage (et ses prix saisis) reste en place. */
        var conf = document.getElementById('inv-conf-modal');
        if (conf && conf.classList.contains('open')) { fermerConfRetrait(); return; }
        document.getElementById('lb').classList.remove('open');
        closeInvoice();
      }
    });

    /* Filet de securite pour le champ de recherche.

       La cause du pre-remplissage est traitee dans le HTML : le champ et les
       champs mot de passe de la modale « Mon compte » vivent desormais chacun
       dans leur propre <form>, ce qui empeche le navigateur de les associer.

       Ce qui suit ne couvre plus que le cas residuel : une valeur restauree
       au retour arriere, ou un gestionnaire tiers qui ignore autocomplete.

       Remplacait une pile bien plus lourde (readonly leve apres 1 s, name
       aleatoire, MutationObserver, intervalle de 200 ms) qui traitait le
       symptome sans jamais l atteindre. L observateur, en particulier,
       surveillait l attribut value alors que le navigateur ecrit la propriete :
       il ne s est jamais declenche. */
    (function(){
      var s=document.getElementById('search');
      if(!s) return;

      /* Vrai des que l utilisateur a saisi quelque chose. Pas d ecouteur
         'input' : le navigateur le declenche AUSSI pour son autocompletion,
         ce qui desarmait le nettoyage. */
      var typed=false;
      s.addEventListener('keydown', function(e){
        if(e.key && e.key.length===1) typed=true;
        else if(e.key==='Backspace'||e.key==='Delete') typed=true;
      });
      s.addEventListener('paste',            function(){ typed=true; });
      s.addEventListener('compositionstart', function(){ typed=true; });

      var clear=function(){
        if(!typed && s.value){ s.value=''; filterCards(true); }
      };

      clear();
      /* pageshow couvre le retour arriere : le navigateur restaure alors les
         valeurs de formulaire, y compris celles qu on vient d effacer. */
      window.addEventListener('pageshow', function(){ typed=false; clear(); });
    })();

    /* ── Rester où l'on était après un rechargement ──────────────────────
       Envoyer une facture, cliquer « Actualiser » ou changer la période
       rechargent la page. L'onglet, les filtres, la page de la liste et les
       cartes ouvertes ne vivaient qu'en mémoire : on repartait sur
       « Commandes », page 1, et il fallait retrouver le devis à traiter.

       La vue est mémorisée au départ de la page (pagehide) dans
       sessionStorage — propre à cet onglet du navigateur — et restaurée au
       chargement SUIVANT uniquement : elle est effacée aussitôt lue. */
    var CLE_VUE='admin-vue';

    /* @param mettreEnAvant id d'une carte à remontrer (devis tout juste traité) */
    function memoriserVue(mettreEnAvant){
      try{
        var onglet=document.querySelector('.tab[data-tab].active');
        var ouvertes=[];
        document.querySelectorAll('.card.open[id]').forEach(function(c){ ouvertes.push(c.id); });
        var prec=null;
        try{ prec=JSON.parse(sessionStorage.getItem(CLE_VUE)||'null'); }catch(e){}
        sessionStorage.setItem(CLE_VUE, JSON.stringify({
          onglet: onglet ? onglet.getAttribute('data-tab') : null,
          quoteFilter: quoteFilter,
          orderFilter: orderFilter,
          articleFilter: articleFilter,
          pages: pageByPanel,
          ouvertes: ouvertes,
          scrollY: window.scrollY || 0,
          // pagehide suit l'appel explicite : on ne perd pas la carte à remontrer.
          enAvant: mettreEnAvant || (prec && prec.enAvant) || null
        }));
      }catch(e){ /* stockage indisponible (navigation privée) : vue par défaut */ }
    }
    window.addEventListener('pagehide', function(){ memoriserVue(); });
    /* Retour arrière (page restaurée depuis le cache du navigateur) : on retire
       l'état « chargement » laissé par applyFilters. */
    window.addEventListener('pageshow', function(){
      document.querySelectorAll('.f-loading').forEach(function(d){ d.classList.remove('f-loading'); });
      document.querySelectorAll('.f-attente').forEach(function(d){ d.classList.remove('f-attente'); });
    });

    function restaurerVue(){
      var v=null;
      try{
        v=JSON.parse(sessionStorage.getItem(CLE_VUE)||'null');
        sessionStorage.removeItem(CLE_VUE);
      }catch(e){}
      if(!v){ filterCards(true); return; }

      var onglet=v.onglet && document.querySelector('.tab[data-tab="'+v.onglet+'"]');
      if(onglet) onglet.click();

      if(v.quoteFilter){
        var chip=document.querySelector('#quote-filters .chip-filter[data-qf="'+v.quoteFilter+'"]');
        if(chip){ quoteFilter=v.quoteFilter; chip.parentNode.querySelectorAll('.chip-filter')
          .forEach(function(b){ b.classList.toggle('active', b===chip); }); }
      }
      if(v.orderFilter && v.orderFilter!=='all'){
        var opt=document.querySelector('.dd[data-onpick="filterOrders"] .dd-item[data-value="'+v.orderFilter+'"]');
        if(opt) ddPick(opt);
      }
      if(v.articleFilter && v.articleFilter!=='all'){
        var optA=document.querySelector('.dd[data-onpick="filterArticles"] .dd-item[data-value="'+v.articleFilter+'"]');
        if(optA) ddPick(optA);
      }
      if(v.pages && typeof v.pages==='object'){
        Object.keys(pageByPanel).forEach(function(k){
          var p=parseInt(v.pages[k],10);
          if(p>=1) pageByPanel[k]=p;
        });
      }
      filterCards(false);   // false : on garde la page mémorisée

      (v.ouvertes||[]).forEach(function(id){
        var c=document.getElementById(id);
        if(c) c.classList.add('open');
      });

      var cible=v.enAvant && document.getElementById(v.enAvant);
      if(cible){
        /* La carte traitée peut être sur une autre page de la liste. */
        var panel=cible.closest('.panel');
        if(cible.style.display==='none' && panel && panel.classList.contains('active') && panel.id in pageByPanel){
          /* On parcourt les pages de la liste filtrée depuis la 1re ;
             filterCards borne la page au maximum, d'où l'arrêt quand elle
             n'avance plus. */
          pageByPanel[panel.id]=1;
          filterCards(false);
          for(var essai=0; essai<200 && cible.style.display==='none'; essai++){
            var avant=pageByPanel[panel.id];
            pageByPanel[panel.id]=avant+1;
            filterCards(false);
            if(pageByPanel[panel.id]===avant) break;
          }
        }
        cible.classList.add('open');
        cible.scrollIntoView({block:'center'});
        cible.classList.remove('flash'); void cible.offsetWidth; cible.classList.add('flash');
      } else if(v.scrollY){
        window.scrollTo(0, v.scrollY);
      }
    }

    restaurerVue();

    /* Bouton flottant « + Nouvelle commande » : visible seulement quand le
       bouton de la barre d'outils est sorti de l'écran PAR LE HAUT (l'admin a
       défilé vers le bas). Les deux ne s'affichent jamais ensemble. */
    (function(){
      var fixe=document.getElementById('btn-nouvelle-commande');
      var fab=document.getElementById('fab-nouvelle-commande');
      if(!fixe || !fab || !('IntersectionObserver' in window)) return;
      new IntersectionObserver(function(entrees){
        var e=entrees[0];
        var montrer=!e.isIntersecting && e.boundingClientRect.top<0;
        fab.classList.toggle('visible', montrer);
        fab.setAttribute('aria-hidden', montrer?'false':'true');
        fab.tabIndex = montrer ? 0 : -1;
      }).observe(fixe);
    })();

    /* ── Messages clients ───────────────────────────────────────────────
       Un modèle par type, édité sur place. Remplace douze fonctions et trois
       modales imbriquées qui administraient des modèles multiples dont un seul
       partait jamais (celui marqué par défaut, seul lu par getDefaultTemplate).

       Le parcours passe de six à neuf clics à trois : ouvrir, éditer,
       enregistrer. */
    var currentMessageType = 'invoice';

    /* Le texte tel qu'il est en base, par type. Évite de relire le serveur à
       chaque bascule d'onglet — et permet de savoir si quelque chose a changé. */
    var messagesCharges = {};

    /* Valeurs d'exemple de l'aperçu. Côté navigateur : l'aperçu suit la frappe,
       aucune requête n'est utile. Elles doivent rester alignées sur celles du
       serveur (admin.controller.ts, route preview). */
    var EXEMPLE_VARS = {
      '{nom}': 'Jean Dupont',
      '{produit}': 'T-shirt Coton personnalisé',
      '{quantite}': '50',
      '{total}': '625,00 €',
      '{entreprise}': 'Massacre Officiel'
    };

    /* Réévalue la reconnaissance des commandes déjà enregistrées.

       Le marqueur « vient du configurateur » est calculé une seule fois, à
       l'arrivée de la commande. Une commande reçue avant que les critères ne
       soient complétés reste donc invisible définitivement — et si elle vient
       d'un devis payé, elle ne figure NI dans Devis (masquée car payée) NI
       dans Commandes (non reconnue).

       Aucun appel à Shopify : tout est relu depuis la base. */
    async function reevaluerCommandes(){
      try{
        var r=await fetch('/api/admin/reevaluer-commandes',{
          method:'POST',
          credentials:'same-origin'
        });
        var d=await r.json();
        if(!d.ok){
          showAlert('Réévaluation impossible', d.error||'Erreur inconnue.', 'error');
          return;
        }
        if(!d.corrigees && !d.rattachees){
          showAlert(
            'Aucune commande manquante',
            d.examinees + ' commande(s) examinée(s) : toutes celles du ' +
            'configurateur sont déjà visibles.'
          );
          return;
        }
        var txt='';
        if(d.corrigees){
          txt += d.corrigees + ' commande(s) rendue(s) visible(s)';
          if(d.numeros && d.numeros.length) txt += ' : ' + d.numeros.join(', ');
          txt += '. ';
        }
        if(d.rattachees){
          txt += d.rattachees + ' commande(s) rattachée(s) à leur devis. ';
        }
        txt += 'Rechargez la page pour les voir.';
        showAlert('Commandes retrouvées', txt);
      }catch(e){
        showAlert('Réévaluation impossible', 'Le serveur ne répond pas.', 'error');
      }
    }

    function openMessages(){
      document.getElementById('msg-modal').classList.add('open');
      switchMessageType(currentMessageType);
    }

    function closeMessages(){
      document.getElementById('msg-modal').classList.remove('open');
    }

    function switchMessageType(type){
      currentMessageType = type;

      var onglets = document.querySelectorAll('#msg-modal .tab');
      for (var i = 0; i < onglets.length; i++){
        onglets[i].classList.toggle('active', onglets[i].id === 'tab-' + type);
      }

      document.getElementById('msg-label').textContent =
        type === 'invoice' ? 'Message envoyé avec le devis'
                           : 'Message de relance, si le devis reste impayé';

      var st = document.getElementById('msg-status');
      st.textContent = ''; st.className = 'hint';

      var champ = document.getElementById('msg-content');

      /* Déjà chargé : on repose le texte sans requête. */
      if (typeof messagesCharges[type] === 'string'){
        champ.value = messagesCharges[type];
        majApercu();
        return;
      }

      champ.value = '';
      document.getElementById('msg-preview').textContent = 'Chargement…';

      fetch('/api/admin/message-templates/' + type, {credentials:'same-origin'})
        .then(function(r){ return r.json(); })
        .then(function(d){
          if(!d.ok) throw new Error(d.error || 'Chargement impossible.');
          var liste = d.templates || [];
          /* Le modèle par défaut est le seul que le serveur envoie jamais :
             c'est donc lui qu'on édite. À défaut, le premier venu. */
          var modele = null;
          for (var i = 0; i < liste.length; i++){
            if (liste[i].isDefault){ modele = liste[i]; break; }
          }
          if (!modele && liste.length) modele = liste[0];

          messagesCharges[type] = modele ? (modele.content || '') : '';
          if (modele && modele.id) messagesCharges[type + ':id'] = modele.id;
          if (modele && modele.name) messagesCharges[type + ':nom'] = modele.name;

          if (currentMessageType === type){
            champ.value = messagesCharges[type];
            majApercu();
          }
        })
        .catch(function(e){
          if (currentMessageType !== type) return;
          document.getElementById('msg-preview').textContent = '';
          st.textContent = 'Chargement impossible : ' + e.message;
          st.className = 'hint err';
        });
    }

    /** Insère une variable au curseur, puis rend la main au champ. */
    function insertVar(jeton){
      var champ = document.getElementById('msg-content');
      var debut = champ.selectionStart || 0;
      var fin = champ.selectionEnd || 0;
      champ.value = champ.value.slice(0, debut) + jeton + champ.value.slice(fin);
      /* Le curseur se replace APRÈS le jeton : on continue de taper dans la
         foulée, sans reprendre la souris. */
      var pos = debut + jeton.length;
      champ.focus();
      champ.setSelectionRange(pos, pos);
      majApercu();
    }

    /** Remplace les variables par leurs valeurs d'exemple, sous le champ. */
    function majApercu(){
      var texte = document.getElementById('msg-content').value || '';
      for (var jeton in EXEMPLE_VARS){
        if (!Object.prototype.hasOwnProperty.call(EXEMPLE_VARS, jeton)) continue;
        texte = texte.split(jeton).join(EXEMPLE_VARS[jeton]);
      }
      var vue = document.getElementById('msg-preview');
      vue.textContent = texte.trim() || 'Le message est vide.';
      vue.classList.toggle('is-empty', !texte.trim());
    }

    function saveMessage(){
      var type = currentMessageType;
      var contenu = (document.getElementById('msg-content').value || '').trim();
      var st = document.getElementById('msg-status');
      var btn = document.getElementById('msg-save');

      if(!contenu){
        st.textContent = 'Le message ne peut pas être vide.';
        st.className = 'hint err';
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Enregistrement…';

      var charge = {
        type: type,
        name: messagesCharges[type + ':nom'] ||
              (type === 'invoice' ? 'Message de devis' : 'Message de relance'),
        content: contenu,
        isActive: true,
        /* Toujours par défaut : c'est le seul modèle du type, et getDefaultTemplate
           ne lit que celui-là. Un modèle non-défaut ne partirait jamais. */
        isDefault: true
      };
      if (messagesCharges[type + ':id']) charge.id = messagesCharges[type + ':id'];

      fetch('/api/admin/message-templates', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(charge)
      })
        .then(function(r){ return r.json(); })
        .then(function(d){
          if(!d.ok) throw new Error(d.error || 'Enregistrement refusé.');
          messagesCharges[type] = contenu;
          if (d.template && d.template.id) messagesCharges[type + ':id'] = d.template.id;
          st.textContent = 'Message enregistré.';
          st.className = 'hint ok';
        })
        .catch(function(e){
          st.textContent = e.message;
          st.className = 'hint err';
        })
        .finally(function(){
          btn.disabled = false;
          btn.textContent = 'Enregistrer';
        });
    }

    /* Conservée : utilisée aussi par la liste des pièces jointes d'un devis. */
    /* Guillemets compris : le résultat sert aussi dans des ATTRIBUTS
       (title="…" de la liste des pièces jointes), où un " non échappé
       fermait l'attribut. */
    function escapeHtml(text){
      var div=document.createElement('div');
      div.textContent=(text==null?'':String(text));
      return div.innerHTML.replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    }
  </script>`, nonce);
}
