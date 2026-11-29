import { fmtT, LABEL, type Analysis, type Interval, type Skill } from './analyzer';
import { esc } from './util';

interface Lane {
  name: string;
  short: string;
  iv?: Interval[];
  color?: string;
  casts?: Skill[];
  cc?: boolean;
}

let observer: ResizeObserver | null = null;

/** Draws the fight timeline (modelled energy + uptime lanes + cast ticks) into `fig`, redrawing on resize. */
export function drawTimeline(fig: HTMLElement, a: Analysis): void {
  const svg = fig.querySelector('svg') as SVGSVGElement;
  const tip = fig.querySelector('.tip') as HTMLElement;
  const S = a.fight.start;
  const dur = a.fight.duration;
  const lanes: Lane[] = [
    { name: 'Savage Roar', short: 'S. Roar', iv: a.intervals.roar, color: '#c9a24a', casts: ['roar'] },
    { name: 'Rip', short: 'Rip', iv: a.intervals.rip, color: 'var(--red)', casts: ['rip'] },
    { name: 'Rake', short: 'Rake', iv: a.intervals.rake, color: 'var(--red)', casts: ['rake'] },
    { name: 'Mangle', short: 'Mangle', iv: a.intervals.mangle, color: 'var(--red)', casts: ['mangle'] },
    { name: 'Clearcasting', short: 'CC', iv: a.intervals.cc, color: 'var(--blue)', cc: true },
    { name: 'Shred', short: 'Shred', casts: ['shred'] },
    { name: 'Faerie Fire', short: 'FF', casts: ['ff'] },
    { name: 'Bite', short: 'Bite', casts: ['bite'] },
    { name: 'TF / Berserk', short: 'TF/Bers.', iv: [...a.intervals.tf, ...a.intervals.berserk], color: '#c9a24a', casts: ['tf', 'berserk'] },
    { name: 'Haste effects', short: 'Haste', iv: a.intervals.haste, color: 'var(--violet)' },
  ];
  const trace = a.energy.trace;

  const draw = () => {
    const W = svg.clientWidth;
    const H = svg.clientHeight;
    if (!W || !H) return;
    const narrow = W < 520;
    const L = narrow ? 64 : 104;
    const R = 10;
    const top = 8;
    const eH = Math.max(110, H * 0.3);
    const laneTop = top + eH + 26;
    const lh = Math.max(16, (H - laneTop - 22) / lanes.length);
    const x = (t: number) => L + (t / dur) * (W - L - R);
    const y = (e: number) => top + eH - (e / 100) * eH;
    let s = '';

    for (const e of [0, 50, 100]) {
      s += `<line x1="${L}" x2="${W - R}" y1="${y(e)}" y2="${y(e)}" stroke="#2b3d30"/>`;
      s += `<text x="${L - 6}" y="${y(e) + 4}" text-anchor="end" fill="#a3b5a6" font-size="12">${e}</text>`;
    }
    if (!narrow) s += `<text x="${L - 6}" y="${top + eH / 2 - 12}" text-anchor="end" fill="#a3b5a6" font-size="12">energy</text>`;

    const line = trace.map(([t, e], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(e).toFixed(1)}`).join('');
    s += `<path d="${line}L${x(dur)},${y(0)}L${x(0)},${y(0)}Z" fill="rgba(242,194,48,.18)"/>`;
    s += `<path d="${line}" fill="none" stroke="#f2c230" stroke-width="2" stroke-linejoin="round"/>`;

    const step = dur > 240 ? 60 : dur > 90 ? 30 : 10;
    for (let t = 0; t <= dur; t += step) {
      s += `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${H - 18}" stroke="#2b3d30" stroke-dasharray="2 4"/>`;
      s += `<text x="${x(t)}" y="${H - 4}" text-anchor="middle" fill="#a3b5a6" font-size="12">${fmtT(t).replace(/\.0$/, '')}</text>`;
    }

    lanes.forEach((ln, i) => {
      const ly = laneTop + i * lh;
      const mid = ly + lh / 2;
      s += `<text x="${L - 8}" y="${mid + 4}" text-anchor="end" fill="#e8eee6" font-size="${narrow ? 11 : 13}">${esc(narrow ? ln.short : ln.name)}</text>`;
      s += `<rect x="${L}" y="${ly + 2}" width="${W - L - R}" height="${lh - 4}" fill="#0f1913" rx="3"/>`;
      for (const [p, q] of ln.iv ?? []) {
        const a1 = Math.max(0, p - S);
        const b1 = Math.min(dur, q - S);
        if (b1 > a1) s += `<rect x="${x(a1).toFixed(1)}" y="${ly + 4}" width="${Math.max(1.5, x(b1) - x(a1) - 2).toFixed(1)}" height="${lh - 8}" rx="3" fill="${ln.color}" opacity=".8"/>`;
      }
      for (const c of a.casts) {
        if (!c.skill || !ln.casts?.includes(c.skill)) continue;
        const cx = x(c.t - S).toFixed(1);
        s += `<line x1="${cx}" x2="${cx}" y1="${ly + 2}" y2="${ly + lh - 2}" stroke="${(c.clipped ?? 0) >= 1 ? '#ff6b5e' : c.cc ? '#5aa9ff' : '#e8eee6'}" stroke-width="${(c.clipped ?? 0) >= 1 ? 3 : 2}"/>`;
      }
      const mark = (t: number, fill: string) => `<text x="${x(t - S)}" y="${mid + 5}" text-anchor="middle" fill="${fill}" font-size="14" font-weight="700">✕</text>`;
      if (ln.cc) {
        for (const e of a.cc.events) if (e.kind === 'expired') s += mark(e.t, '#ff6b5e');
        for (const o of a.cc.overwrites) s += mark(o.t, o.avoidable ? '#ff6b5e' : '#a3b5a6');
      }
    });
    s += `<line class="cross" x1="0" x2="0" y1="${top}" y2="${H - 18}" stroke="#e8eee6" opacity="0"/>`;
    svg.innerHTML = s;
    const cross = svg.querySelector('.cross') as SVGLineElement;

    svg.onmousemove = (ev) => {
      const px = ev.clientX - svg.getBoundingClientRect().left;
      if (px < L || px > W - R) { tip.style.display = 'none'; return; }
      const t = ((px - L) / (W - L - R)) * dur;
      let en = 0;
      for (const [tt, e] of trace) { if (tt > t) break; en = e; }
      const window = Math.max(0.6, (dur / (W - L)) * 6);
      const near = a.casts.filter((c) => Math.abs(c.t - S - t) < window);
      const on = lanes.filter((ln) => ln.iv?.some(([p, q]) => t + S >= p && t + S < q)).map((ln) => ln.name);
      const castLines = near.map((c) => {
        const name = c.skill ? LABEL[c.skill] : c.name ?? '';
        const extra = (c.cc ? ' (Clearcasting)' : '') + ((c.clipped ?? 0) >= 1 ? ` (clipped, ${c.clipped!.toFixed(1)} s left)` : '') + (c.skill && c.energyBefore !== undefined ? ` at ${Math.round(c.energyBefore)} energy` : '');
        return esc(name + extra);
      });
      tip.innerHTML = `<b>${fmtT(t)}</b> · energy ≈ ${Math.round(en)}<br>${castLines.join('<br>') || '<span class="muted">no ability used</span>'}<br><span class="muted">${esc(on.join(', '))}</span>`;
      tip.style.display = 'block';
      tip.style.left = `${Math.min(W - tip.offsetWidth - 4, px + 12)}px`;
      tip.style.top = '8px';
      cross.setAttribute('x1', String(px));
      cross.setAttribute('x2', String(px));
      cross.setAttribute('opacity', '.5');
    };
    svg.onmouseleave = () => { tip.style.display = 'none'; cross.setAttribute('opacity', '0'); };
  };

  observer?.disconnect();
  observer = new ResizeObserver(draw);
  observer.observe(svg);
}
