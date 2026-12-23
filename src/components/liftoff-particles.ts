import type { Cover } from "./liftoff-plume";

/** Canvas2D sparks, cryo ice and smoke. Spawn points are given in photograph coordinates. */
export type Particles = {
  resize: (width: number, height: number) => void;
  step: (dt: number, cover: Cover, portrait: boolean, scroll: number) => void;
  draw: () => void;
  clear: () => void;
};

type Spark = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; ember: boolean; seed: number };
type Flake = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; spin: number; turn: number };
type Puff = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; alpha: number; warm: boolean };

const between = (low: number, high: number) => low + Math.random() * (high - low);

function softDisc(stops: [number, string][]) {
  const sprite = document.createElement("canvas");
  sprite.width = 128;
  sprite.height = 128;
  const ctx = sprite.getContext("2d");
  if (ctx) {
    const fill = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    stops.forEach(([at, color]) => fill.addColorStop(at, color));
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 128, 128);
  }
  return sprite;
}

export function createParticles(canvas: HTMLCanvasElement): Particles | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const halo = softDisc([[0, "rgba(255,214,140,0.95)"], [0.18, "rgba(255,150,58,0.55)"], [0.5, "rgba(255,92,40,0.14)"], [1, "rgba(255,80,40,0)"]]);
  const warmSmoke = softDisc([[0, "rgba(255,206,170,0.9)"], [0.45, "rgba(214,158,138,0.42)"], [1, "rgba(150,110,120,0)"]]);
  const coolSmoke = softDisc([[0, "rgba(206,206,226,0.85)"], [0.45, "rgba(150,150,182,0.38)"], [1, "rgba(100,100,140,0)"]]);

  let width = 1;
  let height = 1;
  const sparks: Spark[] = [];
  const flakes: Flake[] = [];
  const puffs: Puff[] = [];

  const place = (cover: Cover, u: number, v: number) => ({
    x: ((u - cover.offsetX) / cover.scaleX) * width,
    y: ((v - cover.offsetY) / cover.scaleY) * height,
  });

  const spawnSpark = (cover: Cover, portrait: boolean, scroll: number): Spark => {
    const lean = between(-1, 1);
    const at = portrait
      ? place(cover, 0.6 + lean * 0.27, between(0.4, 0.47))
      : place(cover, 0.745 + lean * 0.15, between(0.52, 0.62) + Math.abs(lean) * 0.05);
    const ember = Math.random() < 0.34;
    const thrust = height * (1 + scroll * 0.4);
    return {
      ...at,
      vx: ember ? thrust * (lean * 0.16 + between(-0.12, 0.05)) : thrust * (lean * 0.2 + between(-0.05, 0.05)),
      vy: thrust * (ember ? between(0.1, 0.3) : between(0.6, 1.3)),
      age: 0,
      life: ember ? between(1.6, 3.4) : between(0.45, 1.05),
      size: ember ? between(1.1, 2.3) : between(0.8, 1.8),
      ember,
      seed: Math.random() * 100,
    };
  };

  const spawnFlake = (cover: Cover, portrait: boolean, scatter: boolean): Flake => {
    const at = portrait
      ? place(cover, between(0.1, 0.4), scatter ? between(0.06, 0.62) : between(0.04, 0.42))
      : place(cover, between(0.03, 0.5), scatter ? between(0, 0.8) : between(-0.03, 0.5));
    return {
      ...at,
      vx: -height * between(0.012, 0.05),
      vy: height * between(0.05, 0.13),
      age: 0,
      life: between(3.5, 7),
      size: between(1.2, 3.2),
      spin: Math.random() * Math.PI * 2,
      turn: between(1.6, 4.6) * (Math.random() < 0.5 ? -1 : 1),
    };
  };

  const spawnPuff = (cover: Cover, portrait: boolean): Puff => {
    const onLeft = Math.random() < 0.6;
    const at = portrait
      ? place(cover, onLeft ? between(0.2, 0.36) : between(0.88, 0.98), between(0.62, 0.86))
      : place(cover, onLeft ? between(0.44, 0.56) : between(0.93, 1), between(0.86, 1));
    return {
      ...at,
      vx: height * between(0.02, 0.05) * (onLeft ? -1 : 1),
      vy: -height * between(0.004, 0.02),
      age: 0,
      life: between(4.5, 7.5),
      size: height * between(0.09, 0.16),
      alpha: between(0.07, 0.14),
      warm: onLeft,
    };
  };

  return {
    resize(nextWidth, nextHeight) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },

    step(dt, cover, portrait, scroll) {
      const small = width < 768;
      const caps = small ? { sparks: 54, flakes: 20, puffs: 6 } : { sparks: 104, flakes: 38, puffs: 10 };

      const births = Math.min(caps.sparks - sparks.length, Math.ceil(dt * caps.sparks * 1.5));
      for (let i = 0; i < births; i++) sparks.push(spawnSpark(cover, portrait, scroll));
      while (flakes.length < caps.flakes) flakes.push(spawnFlake(cover, portrait, true));
      if (puffs.length < caps.puffs && Math.random() < dt * 2.4) puffs.push(spawnPuff(cover, portrait));

      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.age += dt;
        if (p.ember) {
          p.vx += Math.sin(p.age * 5 + p.seed) * height * 0.22 * dt;
          p.vy += height * 0.06 * dt;
        } else {
          p.vx *= 1 + 0.5 * dt;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.age >= p.life || p.y > height + 40) sparks.splice(i, 1);
      }
      for (let i = 0; i < flakes.length; i++) {
        const p = flakes[i];
        p.age += dt;
        p.spin += p.turn * dt;
        p.x += (p.vx + Math.sin(p.spin * 0.6) * height * 0.012) * dt;
        p.y += p.vy * dt;
        if (p.age >= p.life || p.y > height + 10 || p.x < -10) flakes[i] = spawnFlake(cover, portrait, false);
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.size += height * 0.022 * dt;
        if (p.age >= p.life) puffs.splice(i, 1);
      }
    },

    draw() {
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, width, height);

      for (const p of puffs) {
        ctx.globalAlpha = p.alpha * Math.sin((p.age / p.life) * Math.PI);
        ctx.drawImage(p.warm ? warmSmoke : coolSmoke, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      }

      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      for (const p of sparks) {
        const t = p.age / p.life;
        const fade = Math.min(1, p.age * 12) * (1 - t) * (p.ember ? 0.72 + 0.28 * Math.sin(p.age * 17 + p.seed) : 1);
        const blur = p.ember ? 0.05 : 0.036;
        const tailX = p.x - p.vx * blur;
        const tailY = p.y - p.vy * blur;

        ctx.globalAlpha = fade * 0.75;
        const glow = p.size * (p.ember ? 5.5 : 4.5);
        ctx.drawImage(halo, p.x - glow, p.y - glow, glow * 2, glow * 2);
        ctx.globalAlpha = fade * 0.55;
        ctx.strokeStyle = t < 0.45 ? "#ff9a3c" : "#ff5a36";
        ctx.lineWidth = p.size * 1.9;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.globalAlpha = fade;
        ctx.strokeStyle = "#fff0c8";
        ctx.lineWidth = p.size * 0.75;
        ctx.beginPath();
        ctx.moveTo((tailX + p.x) / 2, (tailY + p.y) / 2);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }

      for (const p of flakes) {
        const glint = Math.abs(Math.cos(p.spin));
        ctx.globalAlpha = Math.min(1, p.age * 2, (p.life - p.age) * 1.4) * (0.28 + 0.72 * glint * glint);
        ctx.fillStyle = glint > 0.78 ? "#fff6df" : "#a9d4ff";
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.spin * 0.7);
        ctx.scale(1, 0.25 + 0.75 * glint);
        ctx.beginPath();
        ctx.moveTo(-p.size, 0);
        ctx.lineTo(-p.size * 0.2, -p.size * 0.7);
        ctx.lineTo(p.size, -p.size * 0.15);
        ctx.lineTo(p.size * 0.25, p.size * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    },

    clear() {
      sparks.length = 0;
      flakes.length = 0;
      puffs.length = 0;
      ctx.clearRect(0, 0, width, height);
    },
  };
}
