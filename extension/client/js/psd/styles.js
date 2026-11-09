/*
 * SIMING : styles de calque Photoshop (bloc lfx2) en JSON simple. Ni navigateur ni Node :
 * testé tel quel, sans After Effects.
 *
 *   SIMING.psd.styles(lfx2) -> Style[] | null
 *
 * lfx2 : le descripteur décodé par SIMING.psd.read (layer.blocks.lfx2), ou undefined.
 * Retour : [] si le calque n'a aucun style actif (lfx2 absent, interrupteur général coupé,
 * styles décochés) ; null si un style actif ne peut pas être reproduit : motif, lueur ou contour
 * au dégradé, dégradé qui n'est ni linéaire ni radial, couleur qui n'est pas RVB (HSB, CMJN,
 * gris, nuancier). L'appelant ne recrée alors pas la forme.
 *
 * Échelle des effets : Photoshop enregistre les tailles « brutes » et, à part, lfx2['Scl ']
 * (« Mettre à l'échelle les effets », en %). Les grandeurs en pixels (distance, size, soften,
 * épaisseur du contour) sont déjà multipliées par Scl / 100 ici, et le pourcentage est repris
 * dans `scale` de chaque style. Les pourcentages (opacity, range, jitter, noise, depth, spread,
 * échelle du dégradé) ne sont jamais mis à l'échelle.
 *
 * Style : { kind, scale, blend, color [r, g, b] (0-1), opacity (0-100), … } avec kind parmi
 *   dropShadow, innerShadow     angle, useGlobalLight, distance, size, spread, noise,
 *                               layerConceals (dropShadow seulement : le calque creuse l'ombre)
 *   outerGlow, innerGlow        technique (softer | precise), size, spread, range, jitter, noise ;
 *                               innerGlow : source (center | edge)
 *   bevelEmboss                 style (inner | outer | emboss | pillow | strokeEmboss),
 *                               technique (smooth | chiselHard | chiselSoft), direction (up | down),
 *                               angle, altitude, useGlobalLight, size, depth, soften,
 *                               shadowBlend, shadowColor, shadowOpacity (blend, color, opacity = lumière)
 *   satin                       angle, distance, size, invert (contour et anticrénelage non repris)
 *   colorOverlay                (valeurs communes)
 *   gradientOverlay             angle, reverse, gradientType (linear | radial), gradientScale (%),
 *                               align, offset [x, y] (%), stops [{ location 0-1, color }],
 *                               opacityStops [{ pos 0-1, opacity 0-100 }]
 *   stroke                      size, position (outside | inside | center)
 * `spread` (Ckmt) est un pourcentage (« Étendue » / « Bouchage » de l'interface), même si le
 * descripteur le marque en pixels : ne pas le traiter comme des pixels.
 * La forme simple (DrSh…) et les listes (dropShadowMulti[]…) sont lues de la même façon.
 */
(function (global) {
    'use strict';

    const SIMING = global.SIMING = global.SIMING || {};
    const GRADIENT_SCALE = 4096;     // positions d'un dégradé : 0 à 4096

    const num = (u, fallback) => {
        if (u === undefined || u === null) return fallback;
        const v = typeof u === 'object' ? u.v : u;
        return typeof v === 'number' ? v : fallback;
    };
    const clamp01 = (n) => Math.min(1, Math.max(0, n));
    const enumValue = (e) => (e && typeof e === 'object' ? e.v : undefined);
    const blendOf = (e, fallback) => enumValue(e) || fallback;

    /** Couleur RGBC : 0-255 (`Rd  `, `Grn `, `Bl  `) ou 0-1 (`redFloat`…) -> [r, g, b] entre 0 et 1. */
    function color(c) {
        if (!c || typeof c !== 'object') return null;
        if (typeof c.redFloat === 'number') {
            return [clamp01(c.redFloat), clamp01(c.greenFloat), clamp01(c.blueFloat)];
        }
        if (typeof c['Rd  '] === 'number') {
            return [clamp01(c['Rd  '] / 255), clamp01(c['Grn '] / 255), clamp01(c['Bl  '] / 255)];
        }
        return null;
    }

    /** Couleur d'une clé absente = défaut ; présente mais pas RVB = null (style non reproductible). */
    function colorOr(c, fallback) {
        return c === undefined ? fallback : color(c);
    }

    // Énumérations de Photoshop -> mots lisibles.
    const GLOW_TECHNIQUES = { SfBL: 'softer', PrBL: 'precise' };
    const GLOW_SOURCES = { SrcC: 'center', SrcE: 'edge' };
    const BEVEL_STYLES = { OtrB: 'outer', InrB: 'inner', Embs: 'emboss', PlEb: 'pillow', strokeEmboss: 'strokeEmboss' };
    const BEVEL_TECHNIQUES = { SfBL: 'smooth', PrBL: 'chiselHard', Slmt: 'chiselSoft' };
    const BEVEL_DIRECTIONS = { 'In  ': 'up', 'Out ': 'down' };
    const GRADIENT_TYPES = { 'Lnr ': 'linear', 'Rdl ': 'radial' };
    const STROKE_POSITIONS = { OutF: 'outside', InsF: 'inside', CtrF: 'center' };

    /** Style commun (fusion, couleur, opacité) ; null si la couleur n'est pas RVB. */
    function common(kind, d, k) {
        const c = colorOr(d['Clr '], [0, 0, 0]);
        if (!c) return null;
        return { kind, scale: k * 100, blend: blendOf(d['Md  '], 'normal'), color: c, opacity: num(d.Opct, 100) };
    }

    // Chaque convertisseur reçoit le descripteur et le facteur d'échelle k (Scl / 100).
    const shadow = (kind) => (d, k) => {
        const s = common(kind, d, k);
        if (!s) return null;
        Object.assign(s, {
            angle: num(d.lagl, 0),
            useGlobalLight: d.uglg === true,
            distance: num(d.Dstn, 0) * k,
            size: num(d.blur, 0) * k,
            spread: num(d.Ckmt, 0),
            noise: num(d.Nose, 0),
        });
        if (kind === 'dropShadow') s.layerConceals = d.layerConceals === true;
        return s;
    };

    // Une lueur au dégradé (clé Grad) ou sans couleur unie n'est pas reproductible.
    const glow = (kind) => (d, k) => {
        if (d.Grad || !d['Clr ']) return null;
        const s = common(kind, d, k);
        if (!s) return null;
        Object.assign(s, {
            technique: GLOW_TECHNIQUES[enumValue(d.GlwT)] || 'softer',
            size: num(d.blur, 0) * k,
            spread: num(d.Ckmt, 0),
            range: num(d.Inpr, 50),
            jitter: num(d.ShdN, 0),
            noise: num(d.Nose, 0),
        });
        if (kind === 'innerGlow') s.source = GLOW_SOURCES[enumValue(d.glwS)] || 'edge';
        return s;
    };

    function bevelEmboss(d, k) {
        const light = colorOr(d.hglC, [1, 1, 1]);
        const dark = colorOr(d.sdwC, [0, 0, 0]);
        if (!light || !dark) return null;
        return {
            kind: 'bevelEmboss',
            scale: k * 100,
            style: BEVEL_STYLES[enumValue(d.bvlS)] || 'inner',
            technique: BEVEL_TECHNIQUES[enumValue(d.bvlT)] || 'smooth',
            direction: BEVEL_DIRECTIONS[enumValue(d.bvlD)] || 'up',
            blend: blendOf(d.hglM, 'screen'),
            color: light,
            opacity: num(d.hglO, 75),
            shadowBlend: blendOf(d.sdwM, 'multiply'),
            shadowColor: dark,
            shadowOpacity: num(d.sdwO, 75),
            angle: num(d.lagl, 120),
            altitude: num(d.Lald, 30),
            useGlobalLight: d.uglg === true,
            size: num(d.blur, 5) * k,
            depth: num(d.srgR, 100),
            soften: num(d.Sftn, 0) * k,
        };
    }

    function satin(d, k) {
        const s = common('satin', d, k);
        if (!s) return null;
        return Object.assign(s, {
            angle: num(d.lagl, 19),
            distance: num(d.Dstn, 11) * k,
            size: num(d.blur, 14) * k,
            invert: d.Invr === true,
        });
    }

    const colorOverlay = (d, k) => common('colorOverlay', d, k);

    function gradientOverlay(d, k) {
        const g = d.Grad;
        if (!g || !Array.isArray(g.Clrs)) return null;
        const type = GRADIENT_TYPES[enumValue(d.Type) || 'Lnr '];
        if (!type) return null;             // angulaire, réfléchi, en losange : non reproductibles
        const stops = [];
        for (const s of g.Clrs) {
            const c = color(s['Clr ']);
            if (!c) return null;            // arrêt « couleur de premier plan » ou autre : non reproductible
            stops.push({ location: clamp01(num(s.Lctn, 0) / GRADIENT_SCALE), color: c });
        }
        const opacityStops = Array.isArray(g.Trns) && g.Trns.length
            ? g.Trns.map((t) => ({ pos: clamp01(num(t.Lctn, 0) / GRADIENT_SCALE), opacity: num(t.Opct, 100) }))
            : [{ pos: 0, opacity: 100 }, { pos: 1, opacity: 100 }];
        const offset = d.Ofst || {};
        return {
            kind: 'gradientOverlay',
            scale: k * 100,
            blend: blendOf(d['Md  '], 'normal'),
            opacity: num(d.Opct, 100),
            angle: num(d.Angl, 90),
            reverse: d.Rvrs === true,
            gradientType: type,
            gradientScale: num(d['Scl '], 100),
            align: d.Algn !== false,
            offset: [num(offset.Hrzn, 0), num(offset.Vrtc, 0)],
            stops,
            opacityStops,
        };
    }

    function stroke(d, k) {
        if (d.PntT && d.PntT.v !== 'SClr') return null;     // contour au dégradé ou au motif
        const c = color(d['Clr ']);
        if (!c) return null;
        return {
            kind: 'stroke',
            scale: k * 100,
            blend: blendOf(d['Md  '], 'normal'),
            color: c,
            opacity: num(d.Opct, 100),
            size: num(d['Sz  '], 3) * k,
            position: STROKE_POSITIONS[enumValue(d.Styl)] || 'outside',
        };
    }

    // Clé de la forme simple, clé de la liste, convertisseur. L'ordre est celui des styles rendus.
    // Un convertisseur renvoie null pour un style actif qu'on ne sait pas reproduire.
    const EFFECTS = [
        ['DrSh', 'dropShadowMulti', shadow('dropShadow')],
        ['IrSh', 'innerShadowMulti', shadow('innerShadow')],
        ['OrGl', null, glow('outerGlow')],
        ['IrGl', null, glow('innerGlow')],
        ['ebbl', null, bevelEmboss],
        ['ChFX', null, satin],
        ['SoFi', 'solidFillMulti', colorOverlay],
        ['GrFl', 'gradientFillMulti', gradientOverlay],
        ['FrFX', 'frameFXMulti', stroke],
        ['patternFill', 'patternFillMulti', () => null],
    ];

    function styles(lfx2) {
        if (!lfx2 || typeof lfx2 !== 'object' || lfx2.masterFXSwitch === false) return [];
        const k = num(lfx2['Scl '], 100) / 100;
        const out = [];
        for (const [single, multi, convert] of EFFECTS) {
            // Si la liste existe, elle fait foi ; sinon la forme simple.
            const items = multi && Array.isArray(lfx2[multi]) ? lfx2[multi] : (lfx2[single] ? [lfx2[single]] : []);
            for (const d of items) {
                if (!d || d.enab !== true) continue;
                const style = convert(d, k);
                if (style === null) return null;
                out.push(style);
            }
        }
        return out;
    }

    SIMING.psd = SIMING.psd || {};
    SIMING.psd.styles = styles;
    SIMING.psd.color = color;        // partagé avec shapes.js : une seule conversion RGBC -> [r, g, b]
    if (typeof module !== 'undefined' && module.exports) module.exports = styles;
})(typeof window !== 'undefined' ? window : globalThis);
