/**
 * PIÈCES D'UNE COMMANDE TEXTILE — lecture « atelier » des lignes Shopify.
 *
 * Pour chaque vêtement à manche personnalisée, le panier envoie DEUX lignes
 * (recapitulatif.liquid, buildShopifyItems) : le textile, puis un article
 * « Personnalisation manche » — le supplément doit être un vrai article pour
 * être facturé. Affichées telles quelles, 1 t-shirt + 1 manche faisaient
 * « 2 articles », et une commande de 39 vêtements en annonçait 78, lignes
 * manche et textile entremêlées.
 *
 * Ce module ne change RIEN aux commandes : il rattache chaque ligne manche à
 * son vêtement, compte les vraies pièces, et calcule la liste d'achat
 * « À commander » (produit × couleur × taille).
 */

type Prop = { name?: unknown; value?: unknown };

const prop = (li: any, nom: string): string => {
  const p = (Array.isArray(li?.properties) ? li.properties : []).find((x: Prop) => x?.name === nom);
  return p ? String(p.value ?? '').trim() : '';
};
const quantite = (li: any): number => Math.max(0, Number(li?.quantity) || 0);
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** Ligne « Personnalisation manche » (supplément facturé). */
export function estSupplementManche(li: any): boolean {
  return /^personnalisation manche/i.test(String(li?.title || '')) || (!!prop(li, 'Manches') && !!prop(li, 'Article'));
}

/** Ligne textile du configurateur (t-shirt, sweatshirt…). */
export function estTextile(li: any): boolean {
  if (estSupplementManche(li)) return false;
  const t = String(li?.title || '');
  return /^textile\b/i.test(t) || /\b(t-?shirt|sweat)/i.test(t);
}

/** « Textile - T-shirt Coton » → « T-shirt coton ». */
export function produitDe(li: any): string {
  const t = String(li?.title || 'Textile').replace(/^textile\s*[-–—:]\s*/i, '').trim() || 'Textile';
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

/** « Taille : L » → « L ». */
export function tailleDe(li: any): string {
  return prop(li, 'Taille').replace(/^taille\s*:\s*/i, '').trim() || '—';
}

/** Couleur choisie dans le configurateur (« Détails : Couleur : Noir »), sinon la variante. */
export function couleurDe(li: any): string {
  const d = (prop(li, 'Détails') || prop(li, 'Couleur')).replace(/^couleur\s*:\s*/i, '').trim();
  if (d) return d;
  return String(li?.variantTitle || '').split(' / ')[0].trim() || '—';
}

export interface Piece {
  /** Position de la ligne dans la commande. */
  index: number;
  li: any;
  produit: string;
  couleur: string;
  taille: string;
  qty: number;
  /** Nombre de manches à personnaliser pour cette ligne (toutes pièces confondues). */
  manches: number;
  /** « Une manche », « Gauche + droite »… ; '' sans manche. */
  libelleManches: string;
}

export interface AnalysePieces {
  pieces: Piece[];
  /** Index des lignes manche rattachées à une pièce (à ne plus afficher seules). */
  manchesRattachees: Set<number>;
  /** Pièces textiles (somme des quantités). */
  nbPieces: number;
  /** Pièces ayant au moins une manche. */
  nbAvecManche: number;
  /** Manches à personnaliser (somme). */
  nbManches: number;
  /** Autres articles (patchs, coins…), manches non rattachées comprises. */
  nbAutres: number;
}

/**
 * Rattache chaque ligne manche à son vêtement : même produit (« Article :
 * T-shirt coton — Taille : L ») et même taille, la ligne la plus PROCHE dans
 * la commande d'abord (le panier les pose côte à côte). Une ligne manche sans
 * vêtement correspondant reste affichée seule.
 */
export function analyserPieces(items: any[]): AnalysePieces {
  const lignes = Array.isArray(items) ? items : [];
  const pieces: Piece[] = [];
  lignes.forEach((li, index) => {
    if (!estTextile(li)) return;
    pieces.push({
      index,
      li,
      produit: produitDe(li),
      couleur: couleurDe(li),
      taille: tailleDe(li),
      qty: quantite(li),
      manches: 0,
      libelleManches: '',
    });
  });

  const manchesRattachees = new Set<number>();
  const prises = new Set<number>();
  lignes.forEach((li, i) => {
    if (!estSupplementManche(li)) return;
    const [article, ...reste] = prop(li, 'Article').split(' — ');
    const taille = reste.join(' — ').replace(/^taille\s*:\s*/i, '').trim();
    const cible = norm(article || '');
    let meilleure: Piece | null = null;
    for (const p of pieces) {
      if (prises.has(p.index)) continue;
      const produitOk = cible && (norm(p.produit).includes(cible) || cible.includes(norm(p.produit)));
      const tailleOk = !taille || p.taille === taille;
      if (!produitOk || !tailleOk) continue;
      if (!meilleure || Math.abs(p.index - i) < Math.abs(meilleure.index - i)) meilleure = p;
    }
    if (!meilleure) return;
    prises.add(meilleure.index);
    manchesRattachees.add(i);
    meilleure.manches += quantite(li);
    meilleure.libelleManches = prop(li, 'Manches') || 'Manche';
  });

  const nbPieces = pieces.reduce((s, p) => s + p.qty, 0);
  const nbAvecManche = pieces.reduce((s, p) => s + (p.manches > 0 ? p.qty : 0), 0);
  const nbManches = pieces.reduce((s, p) => s + p.manches, 0);
  const nbAutres = lignes.reduce(
    (s, li, i) => s + (estTextile(li) || manchesRattachees.has(i) ? 0 : quantite(li)),
    0,
  );
  return { pieces, manchesRattachees, nbPieces, nbAvecManche, nbManches, nbAutres };
}

/** Résumé d'en-tête : « 39 pièces (dont 24 avec manche) · 2 autres articles ». */
export function resumePieces(a: AnalysePieces, nbLignesTotal: number): string {
  if (!a.nbPieces) return `${nbLignesTotal} art.`;
  const s = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  return (
    s(a.nbPieces, 'pièce') +
    (a.nbAvecManche ? ` (dont ${a.nbAvecManche} avec manche)` : '') +
    (a.nbAutres ? ` · ${a.nbAutres} ${a.nbAutres > 1 ? 'autres articles' : 'autre article'}` : '')
  );
}

const ORDRE_TAILLES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL'];

export interface LigneACommander {
  produit: string;
  couleur: string;
  parTaille: Record<string, number>;
  total: number;
  manches: number;
}

/** Liste d'achat : une ligne par produit × couleur, quantités par taille. */
export function aCommander(pieces: Piece[]): { tailles: string[]; lignes: LigneACommander[]; total: number; manches: number } {
  const parCle = new Map<string, LigneACommander>();
  const tailles = new Set<string>();
  for (const p of pieces) {
    const cle = `${p.produit}|${p.couleur}`;
    let l = parCle.get(cle);
    if (!l) {
      l = { produit: p.produit, couleur: p.couleur, parTaille: {}, total: 0, manches: 0 };
      parCle.set(cle, l);
    }
    l.parTaille[p.taille] = (l.parTaille[p.taille] || 0) + p.qty;
    l.total += p.qty;
    l.manches += p.manches;
    tailles.add(p.taille);
  }
  const rang = (t: string) => {
    const i = ORDRE_TAILLES.indexOf(t.toUpperCase());
    return i < 0 ? 100 : i;
  };
  const lignes = [...parCle.values()].sort(
    (a, b) => a.produit.localeCompare(b.produit, 'fr') || a.couleur.localeCompare(b.couleur, 'fr'),
  );
  return {
    tailles: [...tailles].sort((a, b) => rang(a) - rang(b) || a.localeCompare(b, 'fr')),
    lignes,
    total: lignes.reduce((s, l) => s + l.total, 0),
    manches: lignes.reduce((s, l) => s + l.manches, 0),
  };
}

/** Numéro des pièces d'une ligne : « Pièce 4/39 » ou « Pièces 4–6/39 ». */
export function numerosPieces(a: AnalysePieces): Map<number, string> {
  const out = new Map<number, string>();
  let n = 1;
  for (const p of a.pieces) {
    const q = Math.max(1, p.qty);
    out.set(p.index, q === 1 ? `Pièce ${n}/${a.nbPieces}` : `Pièces ${n}–${n + q - 1}/${a.nbPieces}`);
    n += q;
  }
  return out;
}

/** À partir de ce nombre de pièces textiles, la carte passe en vue compacte. */
export const SEUIL_VUE_COMPACTE = 6;

export interface FichierPiece {
  nom: string;
  url: string;
}

/** Fichiers d'une ligne (propriétés « _… » en https), planche `_Aperçu` exclue. */
export function fichiersDe(li: any): FichierPiece[] {
  return (Array.isArray(li?.properties) ? li.properties : [])
    .filter((p: Prop) => {
      const nom = String(p?.name ?? '');
      return nom.startsWith('_') && nom !== '_Aperçu' && /^https:\/\//i.test(String(p?.value ?? ''));
    })
    .map((p: Prop) => ({ nom: String(p.name).replace(/^_/, ''), url: String(p.value) }));
}

/**
 * Design COMMUN des pièces : fichiers (même URL) présents sur TOUTES les
 * pièces. Le reste de chaque pièce est son « visuel propre » (le logo au nom
 * de la personne, par exemple). Un logo renvoyé à chaque ajout au panier a une
 * URL différente à chaque fois : il reste alors dans les visuels propres.
 */
export function designCommunPieces(pieces: Piece[]): { communs: FichierPiece[]; propres: Map<number, FichierPiece[]> } {
  const propres = new Map<number, FichierPiece[]>();
  if (!pieces.length) return { communs: [], propres };
  const urlsDe = pieces.map((p) => new Set(fichiersDe(p.li).map((f) => f.url)));
  const communs = pieces.length > 1
    ? fichiersDe(pieces[0].li).filter((f) => urlsDe.every((s) => s.has(f.url)))
    : [];
  const urlsCommunes = new Set(communs.map((f) => f.url));
  for (const p of pieces) propres.set(p.index, fichiersDe(p.li).filter((f) => !urlsCommunes.has(f.url)));
  return { communs, propres };
}

/** Planche `_Aperçu` d'une ligne, ou ''. */
export function plancheDe(li: any): string {
  const v = prop(li, '_Aperçu');
  return /^https:\/\//i.test(v) ? v : '';
}

/**
 * Titre lisible d'une pièce : « T-shirt coton · Noir · Taille L ». Remplace le
 * titre Shopify « Textile - T-shirt Coton · Noir / Dès 10 pièces », dont la
 * variante mêle le palier de prix et, pour le polyester renommé, l'ancien nom
 * de couleur (« Kaki doré » pour le vert militaire).
 */
export function titrePiece(p: Piece): string {
  return `${p.produit} · ${p.couleur}${p.taille && p.taille !== '—' ? ` · Taille ${p.taille}` : ''}`;
}

/** « + 1 manche » / « + 2 manches (gauche + droite) ». */
export function texteManches(p: Piece): string {
  if (!p.manches) return '';
  const deux = /gauche\s*\+\s*droite/i.test(p.libelleManches);
  return `+ ${p.manches} manche${p.manches > 1 ? 's' : ''}${deux ? ' (gauche + droite)' : ''}`;
}
