/*
 * SIMING : styles de calque Photoshop (bloc lfx2) en JSON simple. Ni navigateur ni Node :
 * testé tel quel, sans After Effects.
 *
 *   SIMING.psd.styles(lfx2) -> Style[] | null
 *
 * lfx2 : le descripteur décodé par SIMING.psd.read (layer.blocks.lfx2), ou undefined.
 * Retour : [] si le calque n'a aucun style actif (lfx2 absent, interrupteur général coupé,
 * styles décochés) ; null si un style actif ne peut pas être reproduit (motif, dégradé de
 * lueur ou de contour) : l'appelant ne recrée alors pas la forme.
 *
 * Style : { kind, blend, color [r, g, b] (0-1), opacity (0-100), … } avec kind parmi
 *   dropShadow, innerShadow     angle, useGlobalLight, distance, size, spread, noise
 *   outerGlow, innerGlow        size, spread, noise
 *   bevelEmboss                 angle, useGlobalLight, size, depth, soften,
 *                               shadowBlend, shadowColor, shadowOpacity (blend, color, opacity = lumière)
 *   satin                       angle, distance, size, invert
 *   colorOverlay                (valeurs communes)
 *   gradientOverlay             angle, reverse, gradientType, stops [{ location 0-1, color }]
 *   stroke                      size, position (outside | inside | center)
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

    function common(d) {
        return {
            blend: (d['Md  '] && d['Md  '].v) || 'normal',
            color: color(d['Clr ']) || [0, 0, 0],
            opacity: num(d.Opct, 100),
        };
    }

    const shadow = (kind) => (d) => Object.assign({ kind }, common(d), {
        angle: num(d.lagl, 0),
        useGlobalLight: d.uglg === true,
        distance: num(d.Dstn, 0),
        size: num(d.blur, 0),
        spread: num(d.Ckmt, 0),
        noise: num(d.Nose, 0),
    });

    // Une lueur au dégradé (pas de couleur unie) n'est pas reproductible.
    const glow = (kind) => (d) => (d['Clr '] ? Object.assign({ kind }, common(d), {
        size: num(d.blur, 0),
        spread: num(d.Ckmt, 0),
        noise: num(d.Nose, 0),
    }) : null);

    function bevelEmboss(d) {
        return {
            kind: 'bevelEmboss',
            blend: (d.hglM && d.hglM.v) || 'screen',
            color: color(d.hglC) || [1, 1, 1],
            opacity: num(d.hglO, 75),
            shadowBlend: (d.sdwM && d.sdwM.v) || 'multiply',
            shadowColor: color(d.sdwC) || [0, 0, 0],
            shadowOpacity: num(d.sdwO, 75),
            angle: num(d.lagl, 120),
            useGlobalLight: d.uglg === true,
            size: num(d.blur, 5),
            depth: num(d.srgR, 100),
            soften: num(d.Sftn, 0),
        };
    }

    const satin = (d) => Object.assign({ kind: 'satin' }, common(d), {
        angle: num(d.lagl, 19),
        distance: num(d.Dstn, 11),
        size: num(d.blur, 14),
        invert: d.Invr === true,
    });

    const colorOverlay = (d) => Object.assign({ kind: 'colorOverlay' }, common(d));

    function gradientOverlay(d) {
        const g = d.Grad;
        if (!g || !Array.isArray(g.Clrs)) return null;
        const stops = [];
        for (const s of g.Clrs) {
            const c = color(s['Clr ']);
            if (!c) return null;      // arrêt « couleur de premier plan » ou autre : non reproductible
            stops.push({ location: clamp01(num(s.Lctn, 0) / GRADIENT_SCALE), color: c });
        }
        return {
            kind: 'gradientOverlay',
            blend: (d['Md  '] && d['Md  '].v) || 'normal',
            opacity: num(d.Opct, 100),
            angle: num(d.Angl, 90),
            reverse: d.Rvrs === true,
            gradientType: (d.Type && d.Type.v) || 'Lnr ',
            stops,
        };
    }

    const STROKE_POSITIONS = { OutF: 'outside', InsF: 'inside', CtrF: 'center' };

    function stroke(d) {
        if (d.PntT && d.PntT.v !== 'SClr') return null;     // contour au dégradé ou au motif
        const c = color(d['Clr ']);
        if (!c) return null;
        return {
            kind: 'stroke',
            blend: (d['Md  '] && d['Md  '].v) || 'normal',
            color: c,
            opacity: num(d.Opct, 100),
            size: num(d['Sz  '], 3),
            position: STROKE_POSITIONS[d.Styl && d.Styl.v] || 'outside',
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
        const out = [];
        for (const [single, multi, convert] of EFFECTS) {
            // Si la liste existe, elle fait foi ; sinon la forme simple.
            const items = multi && Array.isArray(lfx2[multi]) ? lfx2[multi] : (lfx2[single] ? [lfx2[single]] : []);
            for (const d of items) {
                if (!d || d.enab !== true) continue;
                const style = convert(d);
                if (style === null) return null;
                out.push(style);
            }
        }
        return out;
    }

    SIMING.psd = SIMING.psd || {};
    SIMING.psd.styles = styles;
    if (typeof module !== 'undefined' && module.exports) module.exports = styles;
})(typeof window !== 'undefined' ? window : globalThis);
