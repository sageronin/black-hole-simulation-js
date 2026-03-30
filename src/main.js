const canvas = document.getElementById("scene");
const statusEl = document.getElementById("status");

const commonFragmentBody = `
precision highp float;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uCameraPos;
uniform mat3 uCameraBasis;
uniform float uFov;
uniform float uExposure;

const float PI = 3.141592653589793;
const float HORIZON = 1.18;
const float PHOTON_SPHERE = 1.78;
const float DISK_INNER = 2.55;
const float DISK_OUTER = 13.8;
const float FAR_LIMIT = 72.0;
const int STEPS = 180;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float fbm(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;

  for (int i = 0; i < 5; i++) {
    value += amplitude * noise(p);
    p *= 2.03;
    amplitude *= 0.5;
  }

  return value;
}

vec3 starLayer(vec3 dir, vec2 grid, float threshold, float falloffScale) {
  vec2 spherical = vec2(
    atan(dir.z, dir.x) / (2.0 * PI) + 0.5,
    acos(clamp(dir.y, -1.0, 1.0)) / PI
  );

  vec2 cellUv = spherical * grid;
  vec2 cell = floor(cellUv);
  vec2 local = fract(cellUv) - 0.5;
  float seed = hash12(cell);
  float star = step(threshold, seed);
  float glow = exp(-dot(local, local) * falloffScale);
  float twinkle = 0.8 + 0.2 * sin(uTime * (1.5 + seed * 5.0) + seed * 20.0);
  vec3 color = mix(
    vec3(1.25, 0.98, 0.86),
    vec3(0.72, 0.86, 1.32),
    hash12(cell + 7.31)
  );

  return color * star * glow * twinkle;
}

vec3 backgroundField(vec3 dir) {
  vec3 d = normalize(dir);
  float band = pow(max(0.0, 1.0 - abs(d.y + 0.08 * sin(d.x * 5.5))), 6.0);
  float dust = fbm(d * 5.0 + vec3(0.0, 0.0, uTime * 0.015));
  float wisps = fbm(d * 14.0 + vec3(4.0, 9.0, -3.0));

  vec3 sky = vec3(0.008, 0.011, 0.02);
  sky += band * mix(vec3(0.18, 0.11, 0.07), vec3(0.08, 0.12, 0.22), dust) * (0.45 + 0.7 * dust);
  sky += band * wisps * vec3(0.12, 0.05, 0.18) * 0.22;
  sky += starLayer(d, vec2(240.0, 120.0), 0.9968, 90.0);
  sky += starLayer(d, vec2(420.0, 210.0), 0.9984, 160.0);

  return sky;
}

float diskDensity(vec3 pos) {
  float radial = length(pos.xz);
  float angle = atan(pos.z, pos.x);
  float thickness = mix(0.14, 0.88, smoothstep(DISK_INNER, DISK_OUTER, radial));
  float heightMask = 1.0 - smoothstep(thickness * 0.25, thickness, abs(pos.y));
  float innerFade = smoothstep(DISK_INNER, DISK_INNER + 0.9, radial);
  float outerFade = 1.0 - smoothstep(DISK_OUTER * 0.72, DISK_OUTER, radial);

  float spiral = sin(angle * 6.0 - radial * 1.42 + uTime * 2.0);
  float turbulence = fbm(vec3(angle * 3.5, radial * 0.82 - uTime * 0.75, pos.y * 6.0));
  float clumps = smoothstep(0.26, 0.88, turbulence + spiral * 0.28);

  float density = heightMask * innerFade * outerFade * mix(0.35, 1.0, clumps);
  density *= mix(1.45, 0.4, smoothstep(DISK_INNER, DISK_OUTER, radial));
  return density;
}

vec3 diskEmission(vec3 pos, vec3 rayDir) {
  float radial = max(length(pos.xz), DISK_INNER);
  float temperature = pow(DISK_INNER / radial, 0.82);
  vec3 color = mix(
    vec3(0.95, 0.18, 0.04),
    vec3(1.45, 0.68, 0.18),
    smoothstep(0.04, 0.42, temperature)
  );
  color = mix(color, vec3(1.8, 1.66, 1.42), smoothstep(0.3, 1.0, temperature));

  vec3 tangent = normalize(vec3(-pos.z, 0.0, pos.x));
  float orbital = sqrt(DISK_INNER / radial) * 0.94;
  float doppler = clamp(1.0 + dot(tangent, -rayDir) * orbital * 1.85, 0.45, 2.7);
  float redshift = sqrt(max(0.15, 1.0 - HORIZON / radial));

  color *= doppler;
  color *= mix(0.8, 1.12, redshift);
  color *= 1.0 / (1.0 + radial * 0.07);
  return color;
}
`;

const vertexShaderWebGL2 = `#version 300 es
layout (location = 0) in vec2 aPosition;

void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const fragmentShaderWebGL2 = `#version 300 es
${commonFragmentBody}

out vec4 outColor;

void main() {
  vec2 ndc = (gl_FragCoord.xy * 2.0 - uResolution) / uResolution.y;
  float focalLength = 1.0 / tan(radians(uFov) * 0.5);

  vec3 rayDir = normalize(uCameraBasis * vec3(ndc, focalLength));
  vec3 pos = uCameraPos;
  vec3 color = vec3(0.0);
  float transmittance = 1.0;
  float closestR = 1e9;
  float diskGlow = 0.0;
  bool captured = false;

  for (int i = 0; i < STEPS; i++) {
    float r = length(pos);
    closestR = min(closestR, r);

    if (r < HORIZON) {
      captured = true;
      break;
    }

    if (r > FAR_LIMIT && dot(pos, rayDir) > 0.0) {
      break;
    }

    float stepSize = mix(0.028, 0.22, smoothstep(HORIZON, FAR_LIMIT, r));
    vec3 radial = pos / max(r, 0.001);
    float bend = stepSize * 1.34 / (r * r + 0.45);
    rayDir = normalize(rayDir - radial * bend);

    vec3 frameDrag = vec3(-pos.z, 0.0, pos.x) / (r * r * r + 0.6);
    rayDir = normalize(rayDir + frameDrag * stepSize * 0.052);
    pos += rayDir * stepSize;

    float diskR = length(pos.xz);
    if (diskR > DISK_INNER && diskR < DISK_OUTER) {
      float density = diskDensity(pos);

      if (density > 0.001) {
        vec3 emission = diskEmission(pos, rayDir) * density;
        float absorption = density * stepSize * 1.65;

        color += transmittance * emission * stepSize * 3.7;
        transmittance *= exp(-absorption * 0.58);
        diskGlow += density * 0.02;

        if (transmittance < 0.02) {
          break;
        }
      }
    }
  }

  if (!captured) {
    color += transmittance * backgroundField(rayDir);
  }

  float photonRing = exp(-9.0 * abs(closestR - PHOTON_SPHERE));
  photonRing += 0.25 * exp(-17.0 * abs(closestR - 2.1));
  float ringVisibility = 0.25 + 0.75 * (1.0 - smoothstep(1.45, 3.4, closestR));
  vec3 ringColor = vec3(1.45, 1.18, 0.84) * photonRing * ringVisibility;

  color += ringColor * (0.55 + diskGlow * 5.3);

  if (captured) {
    color *= 0.58;
  }

  float vignette = 1.0 - smoothstep(0.25, 1.45, length(ndc) * 0.72);
  color *= mix(0.84, 1.05, vignette);
  color = 1.0 - exp(-color * uExposure);
  color = pow(max(color, 0.0), vec3(0.4545));
  outColor = vec4(color, 1.0);
}
`;

const vertexShaderWebGL1 = `
attribute vec2 aPosition;

void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const fragmentShaderWebGL1 = `
${commonFragmentBody}

void main() {
  vec2 ndc = (gl_FragCoord.xy * 2.0 - uResolution) / uResolution.y;
  float focalLength = 1.0 / tan(radians(uFov) * 0.5);

  vec3 rayDir = normalize(uCameraBasis * vec3(ndc, focalLength));
  vec3 pos = uCameraPos;
  vec3 color = vec3(0.0);
  float transmittance = 1.0;
  float closestR = 1e9;
  float diskGlow = 0.0;
  float captured = 0.0;

  for (int i = 0; i < STEPS; i++) {
    float r = length(pos);
    closestR = min(closestR, r);

    if (r < HORIZON) {
      captured = 1.0;
      break;
    }

    if (r > FAR_LIMIT && dot(pos, rayDir) > 0.0) {
      break;
    }

    float stepSize = mix(0.028, 0.22, smoothstep(HORIZON, FAR_LIMIT, r));
    vec3 radial = pos / max(r, 0.001);
    float bend = stepSize * 1.34 / (r * r + 0.45);
    rayDir = normalize(rayDir - radial * bend);

    vec3 frameDrag = vec3(-pos.z, 0.0, pos.x) / (r * r * r + 0.6);
    rayDir = normalize(rayDir + frameDrag * stepSize * 0.052);
    pos += rayDir * stepSize;

    float diskR = length(pos.xz);
    if (diskR > DISK_INNER && diskR < DISK_OUTER) {
      float density = diskDensity(pos);

      if (density > 0.001) {
        vec3 emission = diskEmission(pos, rayDir) * density;
        float absorption = density * stepSize * 1.65;

        color += transmittance * emission * stepSize * 3.7;
        transmittance *= exp(-absorption * 0.58);
        diskGlow += density * 0.02;

        if (transmittance < 0.02) {
          break;
        }
      }
    }
  }

  color += (1.0 - captured) * transmittance * backgroundField(rayDir);

  float photonRing = exp(-9.0 * abs(closestR - PHOTON_SPHERE));
  photonRing += 0.25 * exp(-17.0 * abs(closestR - 2.1));
  float ringVisibility = 0.25 + 0.75 * (1.0 - smoothstep(1.45, 3.4, closestR));
  vec3 ringColor = vec3(1.45, 1.18, 0.84) * photonRing * ringVisibility;

  color += ringColor * (0.55 + diskGlow * 5.3);
  color *= mix(1.0, 0.58, captured);

  float vignette = 1.0 - smoothstep(0.25, 1.45, length(ndc) * 0.72);
  color *= mix(0.84, 1.05, vignette);
  color = 1.0 - exp(-color * uExposure);
  color = pow(max(color, 0.0), vec3(0.4545));
  gl_FragColor = vec4(color, 1.0);
}
`;

function setStatus(message) {
  statusEl.textContent = message;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function normalize(vector) {
  const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function subtract(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

const camera = {
  radius: 15.5,
  targetRadius: 15.5,
  yaw: 0.5,
  targetYaw: 0.5,
  pitch: 0.28,
  targetPitch: 0.28,
  position: [0, 0, 0],
  basis: new Float32Array(9),
  lastInteraction: performance.now(),
};

const pointer = {
  active: false,
  id: null,
  lastX: 0,
  lastY: 0,
};

const state = {
  renderer: null,
  animationFrame: 0,
  previousTime: 0,
};

canvas.addEventListener("pointerdown", (event) => {
  pointer.active = true;
  pointer.id = event.pointerId;
  pointer.lastX = event.clientX;
  pointer.lastY = event.clientY;
  camera.lastInteraction = performance.now();
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  if (!pointer.active || event.pointerId !== pointer.id) {
    return;
  }

  const dx = event.clientX - pointer.lastX;
  const dy = event.clientY - pointer.lastY;
  pointer.lastX = event.clientX;
  pointer.lastY = event.clientY;

  camera.targetYaw -= dx * 0.0055;
  camera.targetPitch = clamp(camera.targetPitch - dy * 0.0048, -1.15, 1.15);
  camera.lastInteraction = performance.now();
});

function releasePointer(event) {
  if (pointer.id !== event.pointerId) {
    return;
  }

  pointer.active = false;
  pointer.id = null;
  camera.lastInteraction = performance.now();
}

canvas.addEventListener("pointerup", releasePointer);
canvas.addEventListener("pointercancel", releasePointer);
canvas.addEventListener("pointerleave", (event) => {
  if (pointer.active && event.pointerId === pointer.id) {
    releasePointer(event);
  }
});

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    camera.targetRadius = clamp(camera.targetRadius + event.deltaY * 0.012, 7.5, 30);
    camera.lastInteraction = performance.now();
  },
  { passive: false }
);

function resize() {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  const width = Math.max(1, Math.floor(window.innerWidth * pixelRatio));
  const height = Math.max(1, Math.floor(window.innerHeight * pixelRatio));

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;

  if (state.renderer && typeof state.renderer.resize === "function") {
    state.renderer.resize(width, height);
  }
}

window.addEventListener("resize", resize);

function updateCamera(deltaTime, nowMs) {
  const idleTime = nowMs - camera.lastInteraction;
  if (idleTime > 5000) {
    camera.targetYaw += deltaTime * 0.12;
    camera.targetPitch = Math.sin(nowMs * 0.00016) * 0.18;
  }

  camera.yaw += (camera.targetYaw - camera.yaw) * 0.08;
  camera.pitch += (camera.targetPitch - camera.pitch) * 0.08;
  camera.radius += (camera.targetRadius - camera.radius) * 0.08;

  const cosPitch = Math.cos(camera.pitch);
  const sinPitch = Math.sin(camera.pitch);
  const cosYaw = Math.cos(camera.yaw);
  const sinYaw = Math.sin(camera.yaw);

  camera.position[0] = camera.radius * cosPitch * sinYaw;
  camera.position[1] = camera.radius * sinPitch;
  camera.position[2] = camera.radius * cosPitch * cosYaw;

  const forward = normalize(subtract([0, 0, 0], camera.position));
  const upAxis = Math.abs(forward[1]) > 0.96 ? [0, 0, 1] : [0, 1, 0];
  const right = normalize(cross(forward, upAxis));
  const up = cross(right, forward);

  camera.basis[0] = right[0];
  camera.basis[1] = right[1];
  camera.basis[2] = right[2];
  camera.basis[3] = up[0];
  camera.basis[4] = up[1];
  camera.basis[5] = up[2];
  camera.basis[6] = forward[0];
  camera.basis[7] = forward[1];
  camera.basis[8] = forward[2];
}

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || "Shader compilation failed.";
    gl.deleteShader(shader);
    throw new Error(info);
  }

  return shader;
}

function createProgram(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);

  const isWebGL2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
  if (!isWebGL2) {
    gl.bindAttribLocation(program, 0, "aPosition");
  }

  gl.linkProgram(program);
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || "Program link failed.";
    gl.deleteProgram(program);
    throw new Error(info);
  }

  return program;
}

function buildWebGLRenderer() {
  const attempts = [
    {
      label: "WebGL2",
      context: "webgl2",
      vertexSource: vertexShaderWebGL2,
      fragmentSource: fragmentShaderWebGL2,
    },
    {
      label: "WebGL",
      context: "webgl",
      vertexSource: vertexShaderWebGL1,
      fragmentSource: fragmentShaderWebGL1,
    },
  ];

  const errors = [];

  for (const attempt of attempts) {
    const gl = canvas.getContext(attempt.context, {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    });

    if (!gl) {
      errors.push(`${attempt.label} unavailable`);
      continue;
    }

    try {
      const program = createProgram(gl, attempt.vertexSource, attempt.fragmentSource);
      const vao = typeof gl.createVertexArray === "function" ? gl.createVertexArray() : null;
      const buffer = gl.createBuffer();

      if (vao) {
        gl.bindVertexArray(vao);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      if (vao) {
        gl.bindVertexArray(null);
      }

      const uniforms = {
        resolution: gl.getUniformLocation(program, "uResolution"),
        time: gl.getUniformLocation(program, "uTime"),
        cameraPos: gl.getUniformLocation(program, "uCameraPos"),
        cameraBasis: gl.getUniformLocation(program, "uCameraBasis"),
        fov: gl.getUniformLocation(program, "uFov"),
        exposure: gl.getUniformLocation(program, "uExposure"),
      };

      return {
        kind: attempt.label,
        resize(width, height) {
          gl.viewport(0, 0, width, height);
        },
        render(nowSeconds) {
          gl.useProgram(program);
          if (vao) {
            gl.bindVertexArray(vao);
          } else {
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
          }
          gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
          gl.uniform1f(uniforms.time, nowSeconds);
          gl.uniform3fv(uniforms.cameraPos, camera.position);
          gl.uniformMatrix3fv(uniforms.cameraBasis, false, camera.basis);
          gl.uniform1f(uniforms.fov, 46);
          gl.uniform1f(uniforms.exposure, 1.95);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        },
      };
    } catch (error) {
      errors.push(`${attempt.label}: ${error.message}`);
    }
  }

  throw new Error(errors.join(" | "));
}

function createStars(count) {
  const stars = [];
  for (let i = 0; i < count; i++) {
    stars.push({
      angle: Math.random() * Math.PI * 2,
      radius: Math.pow(Math.random(), 0.45),
      size: Math.random() * 1.8 + 0.4,
      alpha: Math.random() * 0.7 + 0.2,
      twinkle: Math.random() * 4 + 0.7,
      hue: Math.random() > 0.72 ? 210 : 40,
    });
  }
  return stars;
}

function buildCanvasFallbackRenderer() {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D unavailable");
  }

  const stars = createStars(900);

  function drawStars(width, height, time) {
    for (const star of stars) {
      const r = star.radius;
      const x = width * 0.5 + Math.cos(star.angle) * r * width * 0.62;
      const y = height * 0.5 + Math.sin(star.angle) * r * height * 0.52;
      const alpha = star.alpha * (0.7 + 0.3 * Math.sin(time * star.twinkle + star.angle * 3.0));
      ctx.fillStyle =
        star.hue === 210
          ? `rgba(180, 210, 255, ${alpha})`
          : `rgba(255, 228, 194, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, star.size * (1.0 - r * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBlackHole(width, height, time) {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const scale = Math.min(width, height);
    const holeRadius = scale * 0.1;
    const lensRadius = holeRadius * 2.4;
    const diskInner = holeRadius * 1.55;
    const diskOuter = holeRadius * 3.45;

    const background = ctx.createRadialGradient(cx, cy, holeRadius * 0.35, cx, cy, scale * 0.65);
    background.addColorStop(0, "rgba(6, 10, 18, 0.35)");
    background.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.28);
    ctx.scale(1, 0.28);

    for (let i = 0; i < 18; i++) {
      const t = i / 17;
      const radius = diskInner + (diskOuter - diskInner) * t;
      const glow = 1 - t;
      ctx.strokeStyle = `rgba(${Math.round(255 - t * 20)}, ${Math.round(180 - t * 85)}, ${Math.round(70 - t * 50)}, ${0.18 + glow * 0.16})`;
      ctx.lineWidth = Math.max(1, scale * 0.0045 * glow);
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0.1 + time * 0.14 * glow, Math.PI * 2 + time * 0.19 * glow);
      ctx.stroke();
    }

    const coreGlow = ctx.createRadialGradient(0, 0, diskInner * 0.5, 0, 0, diskOuter * 1.1);
    coreGlow.addColorStop(0, "rgba(255, 248, 220, 0.9)");
    coreGlow.addColorStop(0.2, "rgba(255, 180, 80, 0.55)");
    coreGlow.addColorStop(0.55, "rgba(255, 90, 20, 0.18)");
    coreGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(0, 0, diskOuter * 1.06, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    const lensGlow = ctx.createRadialGradient(cx, cy, holeRadius * 0.85, cx, cy, lensRadius);
    lensGlow.addColorStop(0, "rgba(0, 0, 0, 1)");
    lensGlow.addColorStop(0.35, "rgba(0, 0, 0, 0.97)");
    lensGlow.addColorStop(0.63, "rgba(255, 220, 150, 0.16)");
    lensGlow.addColorStop(0.78, "rgba(255, 245, 220, 0.05)");
    lensGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = lensGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, lensRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(0, 0, 0, 0.98)";
    ctx.beginPath();
    ctx.arc(cx, cy, holeRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  return {
    kind: "Canvas 2D fallback",
    resize() {},
    render(nowSeconds) {
      const width = canvas.width;
      const height = canvas.height;

      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, "#02050b");
      bg.addColorStop(1, "#010206");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      drawStars(width, height, nowSeconds);
      drawBlackHole(width, height, nowSeconds);
    },
  };
}

function initializeRenderer() {
  try {
    state.renderer = buildWebGLRenderer();
    setStatus(`${state.renderer.kind} active. Drag to inspect the photon ring.`);
  } catch (error) {
    console.error(error);

    try {
      state.renderer = buildCanvasFallbackRenderer();
      setStatus("WebGL was unavailable here, so a visible canvas fallback is running instead.");
    } catch (fallbackError) {
      console.error(fallbackError);
      state.renderer = {
        kind: "No renderer",
        resize() {},
        render() {},
      };
      canvas.style.background = "radial-gradient(circle at 50% 50%, rgba(255, 166, 74, 0.18), rgba(0, 0, 0, 0.94) 30%, rgba(1, 2, 6, 1) 75%)";
      setStatus("Rendering could not start in this browser. Try Chrome or Edge with hardware acceleration enabled.");
    }
  }

  resize();
}

function render(nowMs) {
  const nowSeconds = nowMs * 0.001;
  const deltaTime = state.previousTime === 0 ? 0.016 : Math.min(nowSeconds - state.previousTime, 0.05);
  state.previousTime = nowSeconds;

  updateCamera(deltaTime, nowMs);
  state.renderer.render(nowSeconds);
  state.animationFrame = requestAnimationFrame(render);
}

initializeRenderer();
state.animationFrame = requestAnimationFrame(render);

