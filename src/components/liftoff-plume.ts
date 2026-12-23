/**
 * WebGL1 exhaust layer. It re-samples the hero photograph itself, so whatever it draws lines up
 * with the still underneath. Alpha is zero everywhere except the plume and the nozzle throats.
 */

/** Maps a 0..1 position in the hero box to a 0..1 position in the photograph (object-fit: cover). */
export type Cover = { scaleX: number; scaleY: number; offsetX: number; offsetY: number };

export type Plume = {
  resize: (width: number, height: number) => void;
  setImage: (image: HTMLImageElement) => void;
  draw: (cover: Cover, seconds: number, scroll: number) => void;
  dispose: () => void;
};

/** The photographs carry under 1 MP, so drawing more pixels than this adds heat, not detail. */
const MAX_PIXELS = 1_300_000;

const VERTEX = `
attribute vec2 aCorner;
varying vec2 vPos;
void main() {
  vPos = vec2(aCorner.x * 0.5 + 0.5, 0.5 - aCorner.y * 0.5);
  gl_Position = vec4(aCorner, 0.0, 1.0);
}`;

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vPos;
uniform sampler2D uTex;
uniform vec4 uCover;
uniform float uTime;
uniform float uScroll;
uniform float uPortrait;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

vec3 plasma(float r) {
  vec3 c = mix(vec3(1.0, 0.80, 0.42), vec3(1.0, 0.46, 0.16), smoothstep(0.0, 0.20, r));
  c = mix(c, vec3(1.0, 0.32, 0.47), smoothstep(0.14, 0.34, r));
  c = mix(c, vec3(0.91, 0.25, 0.85), smoothstep(0.30, 0.54, r));
  c = mix(c, vec3(0.55, 0.29, 1.0), smoothstep(0.48, 0.74, r));
  return mix(c, vec3(0.36, 0.30, 1.0), smoothstep(0.76, 1.0, r));
}

void main() {
  vec2 uv = vPos * uCover.xy + uCover.zw;
  float x = uv.x;
  float y = uv.y;

  // Plume geometry, measured off each photograph.
  float d = x - mix(0.745, 0.610, uPortrait);
  float lip = mix(0.500 + 5.0 * d * d, 0.345 + d * d, uPortrait);
  float left = mix(0.572, mix(0.315, 0.440, smoothstep(0.60, 0.86, y)), uPortrait);
  float right = mix(mix(0.905, 0.970, smoothstep(0.72, 0.95, y)), 0.885, uPortrait);
  float fall = y - lip;

  float glow = exp(-abs(d) * mix(9.0, 6.5, uPortrait)) * smoothstep(-0.10, 0.16, fall) * (1.0 - smoothstep(0.40, 0.72, fall));
  float ring = smoothstep(-mix(0.42, 0.10, uPortrait), -0.01, fall) * step(mix(0.38, 0.20, uPortrait), x);
  float side = smoothstep(left - 0.015, left + 0.055, x) * (1.0 - smoothstep(right - 0.055, right + 0.015, x));
  if (glow < 0.004 && ring * side < 0.004) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float t = uTime;
  vec3 base = texture2D(uTex, uv).rgb;
  float flicker = (noise(vec2(t * 8.0, 3.7)) - 0.5) * 0.16 + (noise(vec2(t * 21.0, 9.1)) - 0.5) * 0.09;

  // Matte-black metal is dark, fire is not: near the bells only incandescent pixels may move.
  float heat = smoothstep(0.34, 0.80, base.r);
  float body = smoothstep(0.0, 0.07, fall) * side * mix(heat, 1.0, smoothstep(0.10, 0.21, fall));
  float flow = smoothstep(mix(0.05, 0.02, uPortrait), mix(0.20, 0.15, uPortrait), fall) * side;
  float core = 1.0 - smoothstep(0.0, mix(0.15, 0.24, uPortrait), abs(d));

  // Heat shimmer: two octaves of turbulence running down the plume axis.
  float n1 = noise(vec2(x * 15.0, y * 6.0 - t * 3.4)) - 0.5;
  float n2 = noise(vec2(x * 38.0 + n1, y * 13.0 - t * 7.2)) - 0.5;
  vec2 shimmer = vec2(n1 * 0.011 + n2 * 0.006, n2 * 0.012) * flow;

  // Advection: two crossfading copies of the photograph slide down the exhaust, so its own streaks stream.
  float phase = fract(t * 2.3 + noise(vec2(x * 24.0, 1.3)));
  float other = fract(phase + 0.5);
  vec2 stream = vec2(d * mix(0.42, 0.05, uPortrait), 1.0) * flow * mix(0.09, 0.15, core);
  vec3 a = texture2D(uTex, uv + shimmer - stream * phase).rgb;
  vec3 b = texture2D(uTex, uv + shimmer - stream * other).rgb;
  vec3 fire = mix(a, b, abs(phase * 2.0 - 1.0));
  // Next to the nozzles the upstream sample can land on dark metal. Never let that eat into the flame.
  fire = max(fire, base * 0.82 * (1.0 - smoothstep(0.12, 0.24, fall)));
  float power = max(fire.r, fire.b);

  float streak = noise(vec2(x * 88.0 + n1 * 2.0, y * 5.0 - t * 10.5)) * noise(vec2(x * 31.0, y * 2.6 - t * 6.4));
  float reach = clamp(fall / (1.0 - lip), 0.0, 1.0);
  float run = smoothstep(0.16, 0.66, streak);
  // Cool the gaps between streaks towards orange instead of only adding light, so white-hot areas keep texture.
  fire *= mix(vec3(1.0), mix(vec3(1.0, 0.80, 0.60), vec3(1.06), run), flow);
  // Pull the cooling exhaust towards the spectral ramp. The white-hot core near the nozzles is left alone.
  vec3 hue = plasma(reach);
  float tint = flow * smoothstep(0.18, 0.60, reach) * mix(0.42, 0.24, core);
  fire = mix(fire, hue * power * 1.08, tint);
  fire += hue * run * power * flow * mix(0.32, 0.42, uPortrait);

  // Mach diamonds: soft shock cells descending through the core.
  float cell = 0.5 + 0.5 * cos(6.2832 * (reach * 5.5 - t * 1.15));
  float shock = smoothstep(0.62, 1.0, cell - abs(d) * mix(4.6, 3.2, uPortrait)) * core * flow * (1.0 - reach);
  fire += vec3(1.0, 0.82, 0.55) * shock * mix(0.14, 0.24, uPortrait);

  fire *= 1.0 + flicker + uScroll * 0.32;

  // Nozzle throats breathe in place, without displacement.
  float throat = ring * (1.0 - smoothstep(-0.02, 0.05, fall)) * smoothstep(0.55, 0.95, base.r) * (1.0 - smoothstep(0.55, 0.85, base.b));
  vec3 ember = base * (1.0 + flicker * 1.7 + uScroll * 0.25);

  float alpha = max(body, throat);
  vec3 color = mix(ember, fire, smoothstep(0.0, 0.07, fall));
  vec3 bloom = plasma(reach * 0.8) * glow * (0.10 + flicker * 0.16 + uScroll * 0.14);
  bloom += (hash(gl_FragCoord.xy) - 0.5) / 255.0;

  // Premultiplied output: alpha replaces the still, bloom only adds light.
  gl_FragColor = vec4(clamp(color, 0.0, 1.0) * alpha + max(bloom, 0.0), alpha);
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

/** Returns null whenever WebGL cannot be used. The caller keeps showing the still. */
export function createPlume(canvas: HTMLCanvasElement): Plume | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "default",
  });
  if (!gl || gl.isContextLost()) return null;

  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  const texture = gl.createTexture();

  const dispose = () => {
    gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
  };

  if (!vertex || !fragment || !program || !buffer || !texture) {
    dispose();
    return null;
  }

  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose();
    return null;
  }

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "aCorner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const uCover = gl.getUniformLocation(program, "uCover");
  const uTime = gl.getUniformLocation(program, "uTime");
  const uScroll = gl.getUniformLocation(program, "uScroll");
  const uPortrait = gl.getUniformLocation(program, "uPortrait");
  gl.clearColor(0, 0, 0, 0);

  return {
    resize(width, height) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const budget = Math.sqrt(MAX_PIXELS / Math.max(1, width * height));
      const scale = Math.min(dpr, budget);
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    setImage(image) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.uniform1f(uPortrait, image.naturalHeight > image.naturalWidth ? 1 : 0);
    },
    draw(cover, seconds, scroll) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform4f(uCover, cover.scaleX, cover.scaleY, cover.offsetX, cover.offsetY);
      gl.uniform1f(uTime, seconds);
      gl.uniform1f(uScroll, scroll);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose,
  };
}
