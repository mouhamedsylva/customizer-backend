import { aCommander, analyserPieces, numerosPieces, resumePieces, texteManches } from '../src/admin/pieces-commande';

/** Lignes comme celles de la commande #22191 : manche puis textile, en alternance. */
const manche = (article: string, couleur: string, qte = 1, manches = 'Une manche') => ({
  title: 'Personnalisation manche',
  variantTitle: couleur,
  quantity: qte,
  properties: [
    { name: 'Article', value: article },
    { name: 'Manches', value: manches },
  ],
});
const textile = (titre: string, variante: string, couleur: string, taille: string, qte = 1) => ({
  title: titre,
  variantTitle: variante,
  quantity: qte,
  properties: [
    { name: 'Détails', value: `Couleur : ${couleur}` },
    { name: 'Taille', value: `Taille : ${taille}` },
    { name: '_Aperçu', value: 'https://res.cloudinary.com/demo/x.png' },
  ],
});

const COMMANDE = [
  manche('T-shirt coton — Taille : L', 'Noir'),
  textile('Textile - T-shirt Coton', 'Noir / Dès 10 pièces', 'Noir', 'L'),
  manche('T-shirt coton — Taille : L', 'Noir'),
  textile('Textile - T-shirt Coton', 'Noir / Dès 10 pièces', 'Noir', 'L'),
  manche('T-shirt polyester — Taille : M', 'Kaki doré'),
  textile('Textile - T-shirt Polyester', 'Kaki doré / Dès 10 pièces', 'Vert militaire', 'M'),
  textile('Textile - Sweatshirt', 'Noir / Dès 15 pièces', 'Noir', 'M'),
  textile('Textile - Sweatshirt', 'Noir / Dès 15 pièces', 'Noir', 'L'),
  { title: 'Patch personnalisé (PVC)', variantTitle: 'Dès 20 pièces', quantity: 20, properties: [] },
];

describe('analyserPieces', () => {
  it('rattache chaque manche à son vêtement et compte les vraies pièces', () => {
    const a = analyserPieces(COMMANDE);
    expect(a.nbPieces).toBe(5);
    expect(a.nbAvecManche).toBe(3);
    expect(a.nbManches).toBe(3);
    expect(a.nbAutres).toBe(20);
    expect([...a.manchesRattachees].sort()).toEqual([0, 2, 4]);
    expect(a.pieces.map((p) => p.manches)).toEqual([1, 1, 1, 0, 0]);
    expect(resumePieces(a, 28)).toBe('5 pièces (dont 3 avec manche) · 20 autres articles');
  });

  it('couleur du configurateur (Détails) plutôt que la variante Shopify', () => {
    const a = analyserPieces(COMMANDE);
    expect(a.pieces[2]).toMatchObject({ produit: 'T-shirt polyester', couleur: 'Vert militaire', taille: 'M' });
  });

  it('liste « À commander » : produit × couleur, quantités par taille, manches', () => {
    const r = aCommander(analyserPieces(COMMANDE).pieces);
    expect(r.tailles).toEqual(['M', 'L']);
    expect(r.lignes).toEqual([
      { produit: 'Sweatshirt', couleur: 'Noir', parTaille: { M: 1, L: 1 }, total: 2, manches: 0 },
      { produit: 'T-shirt coton', couleur: 'Noir', parTaille: { L: 2 }, total: 2, manches: 2 },
      { produit: 'T-shirt polyester', couleur: 'Vert militaire', parTaille: { M: 1 }, total: 1, manches: 1 },
    ]);
    expect([r.total, r.manches]).toEqual([5, 3]);
  });

  it('numérote les pièces et décrit les manches', () => {
    const a = analyserPieces([textile('Textile - T-shirt Coton', 'Noir', 'Noir', 'S', 3), manche('T-shirt coton — Taille : S', 'Noir', 6, 'Gauche + droite')]);
    expect(numerosPieces(a).get(0)).toBe('Pièces 1–3/3');
    expect(texteManches(a.pieces[0])).toBe('+ 6 manches (gauche + droite)');
  });

  it('une manche sans vêtement correspondant reste une ligne à part', () => {
    const a = analyserPieces([manche('Sweatshirt — Taille : XL', 'Noir'), textile('Textile - T-shirt Coton', 'Noir', 'Noir', 'L')]);
    expect(a.manchesRattachees.size).toBe(0);
    expect(a.nbAutres).toBe(1);
  });

  it('commande sans textile : résumé inchangé', () => {
    expect(resumePieces(analyserPieces([{ title: 'Patch', quantity: 50, properties: [] }]), 50)).toBe('50 art.');
  });
});

describe('designCommunPieces', () => {
  const { designCommunPieces } = jest.requireActual('../src/admin/pieces-commande');
  const piece = (nom: string) => ({
    title: 'Textile - T-shirt Coton', quantity: 1,
    properties: [
      { name: 'Taille', value: 'Taille : L' },
      { name: '_Aperçu', value: `https://x/apercu-${nom}.png` },
      { name: '_Logo face', value: 'https://x/brevet.png' },
      { name: '_Logo poitrine', value: `https://x/section-${nom}.png` },
    ],
  });
  it('commun = même fichier sur toutes les pièces ; le reste est propre à chacune', () => {
    const a = analyserPieces([piece('luca'), piece('diez')]);
    const r = designCommunPieces(a.pieces);
    expect(r.communs).toEqual([{ nom: 'Logo face', url: 'https://x/brevet.png' }]);
    expect(r.propres.get(1)).toEqual([{ nom: 'Logo poitrine', url: 'https://x/section-diez.png' }]);
  });
  it('rien de commun si chaque logo a été renvoyé (URL différentes)', () => {
    const p2 = piece('diez');
    p2.properties[2].value = 'https://x/brevet-2.png';
    expect(designCommunPieces(analyserPieces([piece('luca'), p2]).pieces).communs).toEqual([]);
  });
});
