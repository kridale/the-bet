"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createParticles } from "./liftoff-particles";
import { createPlume, type Cover, type Plume } from "./liftoff-plume";

type Mode = "active" | "fallback" | "reduced";

type Stage = {
  hero: HTMLElement;
  art: HTMLElement;
  image: HTMLImageElement;
  plumeCanvas: HTMLCanvasElement;
  particleCanvas: HTMLCanvasElement;
};

/** The same mapping the browser uses for object-fit: cover, read back from the image's own style. */
function coverOf(image: HTMLImageElement, width: number, height: number): Cover {
  const [px = 50, py = 50] = getComputedStyle(image).objectPosition.split(" ").map((part) => parseFloat(part));
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const scaleX = width / (image.naturalWidth * scale);
  const scaleY = height / (image.naturalHeight * scale);
  return { scaleX, scaleY, offsetX: ((1 - scaleX) * px) / 100, offsetY: ((1 - scaleY) * py) / 100 };
}

function ignite({ hero, art, image, plumeCanvas, particleCanvas }: Stage, setMode: (mode: Mode) => void) {
  const particles = createParticles(particleCanvas);
  let plume: Plume | null = null;
  let cover: Cover | null = null;
  let disposed = false;
  let onScreen = true;
  let frame = 0;
  let scrollFrame = 0;
  let last = 0;
  let seconds = 0;
  let scroll = 0;
  let warm = false;

  const portrait = () => image.naturalHeight > image.naturalWidth;

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    seconds += dt;
    if (!cover) return;
    plume?.draw(cover, seconds, scroll);
    particles?.step(dt, cover, portrait(), scroll);
    particles?.draw();
  };

  const sync = () => {
    const run = !disposed && onScreen && !document.hidden && cover != null;
    if (run && !frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    } else if (!run && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };

  const measure = () => {
    if (!image.naturalWidth) return;
    const { offsetWidth: width, offsetHeight: height } = art;
    if (!width || !height) return;
    cover = coverOf(image, width, height);
    plume?.resize(width, height);
    particles?.resize(width, height);
    if (!warm && particles) {
      // Pre-roll, so the first painted frame already has sparks in flight.
      warm = true;
      for (let i = 0; i < 90; i++) particles.step(1 / 60, cover, portrait(), 0);
    }
  };

  const light = async () => {
    try {
      await image.decode();
    } catch {
      // Superseded by a source swap, or broken. A swap fires another load event.
      return;
    }
    if (disposed || !image.naturalWidth) return;
    try {
      plume ??= createPlume(plumeCanvas);
      plume?.setImage(image);
    } catch {
      plume?.dispose();
      plume = null;
    }
    measure();
    if (plume && cover) plume.draw(cover, seconds, scroll);
    setMode(plume ? "active" : "fallback");
    sync();
  };

  const onLoad = () => { void light(); };
  const onLost = (event: Event) => {
    event.preventDefault();
    plume = null;
    setMode("fallback");
  };
  const onScroll = () => {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      const next = Math.min(1, Math.max(0, window.scrollY / Math.max(1, hero.offsetHeight)));
      if (next === scroll) return;
      scroll = next;
      hero.style.setProperty("--hero-scroll", scroll.toFixed(4));
    });
  };

  const intersection = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    sync();
  });
  const resize = new ResizeObserver(measure);

  intersection.observe(hero);
  resize.observe(art);
  image.addEventListener("load", onLoad);
  plumeCanvas.addEventListener("webglcontextlost", onLost);
  plumeCanvas.addEventListener("webglcontextrestored", onLoad);
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("scroll", onScroll, { passive: true });
  if (image.complete && image.naturalWidth) onLoad();
  onScroll();

  return () => {
    disposed = true;
    sync();
    cancelAnimationFrame(scrollFrame);
    intersection.disconnect();
    resize.disconnect();
    image.removeEventListener("load", onLoad);
    plumeCanvas.removeEventListener("webglcontextlost", onLost);
    plumeCanvas.removeEventListener("webglcontextrestored", onLoad);
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("scroll", onScroll);
    plume?.dispose();
    plume = null;
    particles?.clear();
    hero.style.removeProperty("--hero-scroll");
  };
}

/**
 * The hero section. The photograph is server-rendered and always present. The WebGL exhaust and the
 * particles are painted over it once they are ready, and removing them leaves the still intact.
 */
export default function LiftoffHeroCanvas({ children }: { children: ReactNode }) {
  const hero = useRef<HTMLElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const plumeCanvas = useRef<HTMLCanvasElement>(null);
  const particleCanvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>("fallback");

  useEffect(() => {
    if (!hero.current || !art.current || !image.current || !plumeCanvas.current || !particleCanvas.current) return;
    const stage: Stage = {
      hero: hero.current,
      art: art.current,
      image: image.current,
      plumeCanvas: plumeCanvas.current,
      particleCanvas: particleCanvas.current,
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let extinguish: (() => void) | null = null;
    const apply = () => {
      extinguish?.();
      extinguish = null;
      setMode(reduced.matches ? "reduced" : "fallback");
      if (!reduced.matches) extinguish = ignite(stage, setMode);
    };
    apply();
    reduced.addEventListener("change", apply);
    return () => {
      reduced.removeEventListener("change", apply);
      extinguish?.();
    };
  }, []);

  return (
    <section className="hero" ref={hero} data-webgl={mode}>
      <div className="hero-art" ref={art} aria-hidden="true">
        <picture>
          <source media="(max-width: 767px)" srcSet="/images/booster-mobile.webp" type="image/webp" width={720} height={1280} />
          <img
            ref={image}
            src="/images/booster-desktop.webp"
            width={1280}
            height={720}
            alt=""
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
        </picture>
        <div className="hero-heat" />
        <canvas className="hero-plume" ref={plumeCanvas} />
        <canvas className="hero-particles" ref={particleCanvas} />
      </div>
      <div className="hero-scrim" aria-hidden="true" />
      {children}
    </section>
  );
}
