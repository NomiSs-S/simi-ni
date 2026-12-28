/*
 * Simi-ni : avancement d'un rendu (render_status), lu sur le disque.
 *
 * Pendant rq.render(), ExtendScript est bloqué : After Effects ne dit rien. Et le .mp4 demandé
 * n'existe qu'à la toute fin : After écrit d'abord l'image et le son à côté, sous le même nom suivi
 * de numéros (« KIA_V02.57932.59644.m4v » et « .aac »), puis les réunit. C'est pour cela que
 * render_status disait « 0 octet » du début à la fin (RADISSON_01, 28/12/2026).
 *
 * Le .m4v est un flux H.264 ou HEVC brut : chaque image y commence par un code de départ
 * (00 00 01) suivi de son type. On compte donc les images écrites, en ne lisant à chaque fois que
 * ce qui a été ajouté. Lecture seule : rien n'est verrouillé ni modifié.
 *
 *   SIMINI.mcp.renderProgress({ fs, path }, file, startedAt) -> { read() -> { bytes, frames } }
 *   frames vaut null tant qu'on ne sait pas compter (autre format, fichier pas encore là).
 */
(function (global) {
    'use strict';

    const mcp = global.SIMINI.mcp;

    const CHUNK = 4 * 1024 * 1024;
    const HEAD = 6;                 // octets lus à partir d'un code de départ : 00 00 01, l'en-tête, le début de la tranche
    const CLOCK_SLACK = 3000;       // exFAT ne date qu'à deux secondes près

    /** 'h264' ou 'hevc', d'après le premier en-tête du flux ; '' s'il n'est ni l'un ni l'autre. */
    function codecOf(b0, b1) {
        const hevc = (b0 >> 1) & 63;
        if (b1 === 1 && (hevc === 32 || hevc === 33 || hevc === 35)) return 'hevc';
        const h264 = b0 & 31;
        return (b0 & 0x80) === 0 && (h264 === 7 || h264 === 9) ? 'h264' : '';
    }

    /** Une image commence-t-elle ici ? Une image peut avoir plusieurs tranches : seule la première compte. */
    function startsFrame(codec, b0, b1, b2) {
        if (codec === 'h264') {
            const type = b0 & 31;
            return (type === 1 || type === 5) && (b1 & 0x80) !== 0;
        }
        return ((b0 >> 1) & 63) < 32 && (b2 & 0x80) !== 0;
    }

    /** Compte les images d'un flux donné morceau par morceau. push(buf) rend le nombre d'octets à relire
     *  au morceau suivant (un code de départ peut être coupé en deux). */
    mcp.frameCounter = function () {
        const counter = { codec: null, frames: 0 };
        counter.push = function (buf) {
            const last = buf.length - HEAD;   // dernière position où tout l'en-tête est là
            let i = 0;
            while (i <= last) {
                // Un code de départ : deux octets nuls, puis 1
                const one = buf.indexOf(1, i + 2);
                if (one < 0 || one - 2 > last) break;
                i = one - 2;
                if (buf[i] === 0 && buf[i + 1] === 0) {
                    const b0 = buf[i + 3], b1 = buf[i + 4], b2 = buf[i + 5];
                    if (counter.codec === null) counter.codec = codecOf(b0, b1);
                    if (counter.codec && startsFrame(counter.codec, b0, b1, b2)) counter.frames++;
                }
                i++;
            }
            return Math.min(buf.length, HEAD - 1);
        };
        return counter;
    };

    mcp.renderProgress = function (env, file, startedAt) {
        const fs = env.fs, path = env.path;
        const dir = path.dirname(file);
        const name = path.basename(file);
        const stem = name.slice(0, name.length - path.extname(name).length);
        let video = null;       // { path, offset, counter }
        let best = null;        // images vues : le compte ne recule pas quand After réunit l'image et le son

        const sizeOf = (p) => { try { return fs.statSync(p).size; } catch (e) { return 0; } };

        /** Les fichiers provisoires de ce rendu-ci : « <nom>.<numéros>.<ext> », pas ceux d'un rendu coupé avant. */
        function parts() {
            let names = [];
            try { names = fs.readdirSync(dir); } catch (e) { return []; }
            return names
                .filter((n) => n.startsWith(stem + '.') && /^(\d+\.)+[a-z0-9]+$/i.test(n.slice(stem.length + 1)))
                .map((n) => path.join(dir, n))
                .filter((p) => { try { return fs.statSync(p).mtimeMs >= startedAt - CLOCK_SLACK; } catch (e) { return false; } });
        }

        /** Lit ce qui a été ajouté au flux depuis la dernière fois. */
        function count(p) {
            if (!video || video.path !== p) video = { path: p, offset: 0, counter: mcp.frameCounter() };
            let fd = null;
            try {
                fd = fs.openSync(p, 'r');
                const buf = new Uint8Array(CHUNK);   // pas Buffer : il n'est pas global dans CEP
                for (;;) {
                    const n = fs.readSync(fd, buf, 0, CHUNK, video.offset);
                    if (n < HEAD) break;
                    video.offset += n - video.counter.push(buf.subarray(0, n));
                    if (n < CHUNK || video.counter.codec === '') break;
                }
            } catch (e) { /* fichier parti ou refusé : le compte reste ce qu'il est */
            } finally {
                if (fd !== null) { try { fs.closeSync(fd); } catch (e) { /* déjà fermé */ } }
            }
            return video.counter.codec ? video.counter.frames : null;
        }

        return {
            read() {
                const temp = parts();
                const stream = temp.find((p) => /\.(m4v|h264|264|hevc|h265|265)$/i.test(p));
                const frames = stream ? count(stream) : null;
                if (frames !== null) best = Math.max(best || 0, frames);
                return { bytes: temp.reduce((sum, p) => sum + sizeOf(p), sizeOf(file)), frames: best };
            },
        };
    };
})(window);
