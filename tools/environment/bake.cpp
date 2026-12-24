// Bakes the Lake environment (app/assets/public/env/): a mountain lake with a snow-capped volcano,
// made from scratch (no photographs, nothing of anyone else's), as 360° equirectangular images.
//
//   build + run:  see bake.mjs next to this file (g++ -O3 -fopenmp, then JPEG through ffmpeg)
//   bake <day|dusk> <out.ppm> <mask.pgm> [width=8192]
//
// How: a height field (fractal ridges + a volcano cone, then rain erosion with 1.4 M droplets) is drawn
// column by column from one viewpoint: along each heading the ray walks outward and paints every
// pixel its rising horizon uncovers, so an 8K image takes seconds rather than hours. Conifers are
// grown once as sprites (whorls of drooping branches) and planted by the hundred thousand. The sky is
// a single-scattering atmosphere (Rayleigh, Mie, ozone), which also colours the sunlight by altitude:
// at dusk the summit still glows after the valley has gone blue.
//
// Axes: x right, y forward (the app's -Z), z up; metres; water level z = 0; the eye at (0, 0, EYE).
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include <string>
using std::vector;
typedef float f;
static const f PI = 3.14159265358979f;

struct V3 { f x, y, z; };
static inline V3 operator+(V3 a, V3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V3 operator-(V3 a, V3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V3 operator*(V3 a, f s) { return {a.x * s, a.y * s, a.z * s}; }
static inline V3 operator*(V3 a, V3 b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static inline f dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V3 norm(V3 a) { f l = std::sqrt(dot(a, a)); return a * (1 / (l > 1e-9f ? l : 1e-9f)); }
static inline f clamp(f x, f a, f b) { return x < a ? a : x > b ? b : x; }
static inline f mix(f a, f b, f t) { return a + (b - a) * t; }
static inline V3 mix(V3 a, V3 b, f t) { return a + (b - a) * t; }
static inline f sstep(f a, f b, f x) { f t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

// ---- noise ----
static inline uint32_t hash2(int x, int y) {
  uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return h ^ (h >> 16);
}
static inline f rnd2(int x, int y) { return (hash2(x, y) & 0xffffff) / 16777216.0f; }
/** Gradient noise, about -1..1. */
static f gnoise(f x, f y) {
  int xi = (int)std::floor(x), yi = (int)std::floor(y);
  f u = x - xi, v = y - yi;
  auto g = [&](int i, int j, f a, f b) {
    uint32_t h = hash2(xi + i, yi + j) & 15;
    static const f gx[16] = {1, .92f, .71f, .38f, 0, -.38f, -.71f, -.92f, -1, -.92f, -.71f, -.38f, 0, .38f, .71f, .92f};
    static const f gy[16] = {0, .38f, .71f, .92f, 1, .92f, .71f, .38f, 0, -.38f, -.71f, -.92f, -1, -.92f, -.71f, -.38f};
    return gx[h] * a + gy[h] * b;
  };
  f su = u * u * u * (u * (u * 6 - 15) + 10), sv = v * v * v * (v * (v * 6 - 15) + 10);
  return 1.5f * mix(mix(g(0, 0, u, v), g(1, 0, u - 1, v), su), mix(g(0, 1, u, v - 1), g(1, 1, u - 1, v - 1), su), sv);
}
static f fbm(f x, f y, int oct, f gain = 0.5f) {
  f a = 0.5f, s = 0;
  for (int i = 0; i < oct; i++) {
    s += a * gnoise(x, y);
    f nx = 1.6f * x + 1.2f * y + 17.3f;
    y = -1.2f * x + 1.6f * y + 9.1f;
    x = nx;
    a *= gain;
  }
  return s;
}
static f ridged(f x, f y, int oct) {
  f a = 0.5f, s = 0, w = 1;
  for (int i = 0; i < oct; i++) {
    f n = 1 - std::fabs(gnoise(x, y));
    n *= n;
    s += a * n * w;
    w = clamp(n * 1.6f, 0, 1);
    f nx = 1.6f * x + 1.2f * y + 31.7f;
    y = -1.2f * x + 1.6f * y + 5.3f;
    x = nx;
    a *= 0.5f;
  }
  return s;
}

// ---- terrain ----
static const f EYE = 1.72f;           // above the water; the shore under the viewer is 0.22 m up (the app's floor: 1.5 m down)
static const int GN = 2560;           // far grid
static const f CELL = 11.0f;          // m
static const f GX0 = -GN * CELL * 0.5f, GY0 = -GN * CELL * 0.36f;
static vector<f> G, GAO, GSH;
static const f PEAK_X = 900, PEAK_Y = 7300, PEAK_H = 2850;

/** > 0 in the lake; roughly metres to the shore, near it. */
static f lakeF(f x, f y) {
  f r = std::sqrt(x * x + y * y);
  f wob = fbm(x * 0.0021f + 3.1f, y * 0.0021f, 4) * 190 * sstep(60, 600, r) + fbm(x * 0.02f, y * 0.02f + 8, 3) * 9 * sstep(12, 80, r);
  f ex = x / 1250, ey = (y - 635.2f) / 632;
  f q = std::sqrt(ex * ex + ey * ey);
  return (1 - q) * 632 + wob;
}

static f baseHeight(f x, f y) {
  // Ridges all round, higher away from the lake.
  f d = -lakeF(x, y);
  f hills = ridged(x * 0.00042f + 1.7f, y * 0.00042f + 4.2f, 7) * 1.0f;
  f far = std::sqrt(x * x + (y - 640) * (y - 640));
  f rise = sstep(0, 4200, d);
  f h = hills * mix(120, 720, rise) * sstep(-30, 1500, d);
  // Big side ranges, left and right of the volcano, and behind the viewer.
  h += ridged(x * 0.00017f + 11, y * 0.00017f + 2, 8) * 1150 * sstep(3000, 9500, far);
  // The volcano: a steepening cone with radial ribs.
  f dx = x - PEAK_X, dy = y - PEAK_Y, r = std::sqrt(dx * dx + dy * dy), a = std::atan2(dy, dx);
  f ribs = gnoise(std::cos(a) * 3.1f + 5, std::sin(a) * 3.1f) * 0.6f + gnoise(std::cos(a) * 7.3f, std::sin(a) * 7.3f + 3) * 0.35f;
  f rr = r * (1 + 0.13f * ribs * sstep(150, 1800, r));
  rr = std::sqrt(rr * rr + 170 * 170) - 170; // a blunt top
  f cone = PEAK_H * (0.60f * std::exp(-rr / 2050) + 0.40f * std::exp(-(rr * rr) / (2 * 2300.f * 2300.f)));
  // A broken summit: a shoulder and a notch.
  cone += 120 * std::exp(-((dx + 420) * (dx + 420) + (dy + 60) * (dy + 60)) / (2 * 210.f * 210.f));
  cone -= 60 * std::exp(-((dx - 150) * (dx - 150) + (dy + 80) * (dy + 80)) / (2 * 120.f * 120.f));
  h = h * (1 - 0.75f * sstep(3600, 500, r)) + cone;
  // Shore: a gentle beach, then the bank; under water a shallow basin.
  if (d < 0) return std::max(-25.f, d * 0.07f);
  return h * sstep(0, 700, d) + std::min(d, 60.f) * 0.075f;
}

static f gridAt(const vector<f>& g, f x, f y) {
  f u = (x - GX0) / CELL, v = (y - GY0) / CELL;
  if (u < 1 || v < 1 || u > GN - 3 || v > GN - 3) { u = clamp(u, 1, GN - 3); v = clamp(v, 1, GN - 3); }
  int i = (int)u, j = (int)v;
  f a = u - i, b = v - j;
  const f* p = &g[(size_t)j * GN + i];
  return mix(mix(p[0], p[1], a), mix(p[GN], p[GN + 1], a), b);
}

/** Smooth (Catmull-Rom) lookup for the heights: bilinear shows its facets on the snow. */
static f gridCubic(const vector<f>& g, f x, f y) {
  f u = clamp((x - GX0) / CELL, 2, GN - 4), v = clamp((y - GY0) / CELL, 2, GN - 4);
  int i = (int)u, j = (int)v;
  f a = u - i, b = v - j;
  auto w = [](f t, f* o) {
    o[0] = ((-0.5f * t + 1) * t - 0.5f) * t;
    o[1] = (1.5f * t - 2.5f) * t * t + 1;
    o[2] = ((-1.5f * t + 2) * t + 0.5f) * t;
    o[3] = (0.5f * t - 0.5f) * t * t;
  };
  f wx[4], wy[4], s = 0;
  w(a, wx);
  w(b, wy);
  for (int m = 0; m < 4; m++) {
    const f* p = &g[(size_t)(j + m - 1) * GN + i - 1];
    s += wy[m] * (p[0] * wx[0] + p[1] * wx[1] + p[2] * wx[2] + p[3] * wx[3]);
  }
  return s;
}

static void erode(int drops) {
  // Rain droplets (after Beyer 2015): carry sediment downhill, cutting gullies and laying fans.
  uint32_t s = 12345;
  auto rnd = [&]() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return (s & 0xffffff) / 16777216.0f; };
  const int R = 3;
  vector<int> bo; vector<f> bw; f sum = 0;
  for (int dy = -R; dy <= R; dy++) for (int dx = -R; dx <= R; dx++) {
    f w = std::max(0.f, R - std::sqrt((f)(dx * dx + dy * dy)));
    if (w > 0) { bo.push_back(dy * GN + dx); bw.push_back(w); sum += w; }
  }
  for (auto& w : bw) w /= sum;
  const f K = 1.0f / CELL;
  for (auto& h : G) h *= K; // heights in cells, so slopes are true
  for (int n = 0; n < drops; n++) {
    f x = R + 2 + rnd() * (GN - 2 * R - 5), y = R + 2 + rnd() * (GN - 2 * R - 5);
    f dx = 0, dy = 0, sp = 1, water = 1, sed = 0;
    for (int life = 0; life < 90; life++) {
      int i = (int)x, j = (int)y;
      f u = x - i, v = y - j;
      size_t k = (size_t)j * GN + i;
      f h00 = G[k], h10 = G[k + 1], h01 = G[k + GN], h11 = G[k + GN + 1];
      f gx = mix(h10 - h00, h11 - h01, v), gy = mix(h01 - h00, h11 - h10, u);
      f h = mix(mix(h00, h10, u), mix(h01, h11, u), v);
      dx = dx * 0.08f - gx * 0.92f;
      dy = dy * 0.08f - gy * 0.92f;
      f l = std::sqrt(dx * dx + dy * dy);
      if (l < 1e-5f) break;
      dx /= l; dy /= l;
      x += dx; y += dy;
      if (x < R + 1 || y < R + 1 || x > GN - R - 3 || y > GN - R - 3) break;
      int i2 = (int)x, j2 = (int)y;
      f u2 = x - i2, v2 = y - j2;
      size_t k2 = (size_t)j2 * GN + i2;
      f nh = mix(mix(G[k2], G[k2 + 1], u2), mix(G[k2 + GN], G[k2 + GN + 1], u2), v2);
      f dh = nh - h;
      if (nh <= 0) break; // the lake
      f cap = std::max(-dh, 0.01f) * sp * water * 5;
      if (sed > cap || dh > 0) {
        f dep = dh > 0 ? std::min(dh, sed) : (sed - cap) * 0.25f;
        sed -= dep;
        G[k] += dep * (1 - u) * (1 - v); G[k + 1] += dep * u * (1 - v);
        G[k + GN] += dep * (1 - u) * v; G[k + GN + 1] += dep * u * v;
      } else {
        f er = std::min((cap - sed) * 0.28f, -dh);
        for (size_t b = 0; b < bo.size(); b++) G[k + bo[b]] -= er * bw[b];
        sed += er;
      }
      sp = std::sqrt(std::max(0.f, sp * sp - dh * 3));
      water *= 0.985f;
    }
  }
  for (auto& h : G) h *= CELL;
}

/** Drops leave their load a cell at a time, in spikes: spread what the rain changed over its neighbours. */
static void settle(const vector<f>& was) {
  vector<f> d(G.size()), t(G.size());
  for (size_t i = 0; i < G.size(); i++) d[i] = G[i] - was[i];
  const f w[4] = {0.31f, 0.225f, 0.09f, 0.03f};
  for (int pass = 0; pass < 2; pass++) {
    for (int ax = 0; ax < 2; ax++) {
      const int st = ax ? GN : 1;
      #pragma omp parallel for
      for (int j = 3; j < GN - 3; j++) for (int i = 3; i < GN - 3; i++) {
        size_t k = (size_t)j * GN + i;
        t[k] = d[k] * w[0] + (d[k - st] + d[k + st]) * w[1] + (d[k - 2 * st] + d[k + 2 * st]) * w[2] + (d[k - 3 * st] + d[k + 3 * st]) * w[3];
      }
      std::swap(d, t);
    }
  }
  for (size_t i = 0; i < G.size(); i++) G[i] = was[i] + d[i];
}

struct Boulder { f x, y, rx, ry, h, a; };
static vector<Boulder> boulders;

/** Pebbles: rounded stones in jittered cells, a few sizes; height above the sand. */
static f pebbles(f x, f y, f size, f cover, uint32_t seed, f* tint) {
  f px = x / size, py = y / size;
  int xi = (int)std::floor(px), yi = (int)std::floor(py);
  f best = 0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    uint32_t h = hash2(xi + i + (int)seed * 911, yi + j - (int)seed * 577);
    if (((h >> 4) & 255) / 255.f > cover) continue;
    f cx = xi + i + 0.2f + 0.6f * ((h >> 12) & 255) / 255.f, cy = yi + j + 0.2f + 0.6f * ((h >> 20) & 255) / 255.f;
    f an = (h & 63) * 0.1f, ca = std::cos(an), sa = std::sin(an);
    f ex = (px - cx) * ca + (py - cy) * sa, ey = -(px - cx) * sa + (py - cy) * ca;
    f rx = 0.34f + 0.22f * ((h >> 7) & 31) / 31.f, ry = rx * (0.6f + 0.35f * ((h >> 15) & 31) / 31.f);
    f q = 1 - (ex * ex) / (rx * rx) - (ey * ey) / (ry * ry);
    if (q > 0) {
      f z = std::sqrt(q) * ry * 0.72f * size;
      if (z > best) { best = z; if (tint) *tint = ((h >> 9) & 255) / 255.f; }
    }
  }
  return best;
}

struct Near { f tint; int stone; f grass; };
/** How grassy the shore is here, 0..1: patches that close up away from the water. */
static f grassAt(f x, f y) {
  f d = -lakeF(x, y);
  return sstep(5.0f, 13.0f, d + 7 * fbm(x * 0.21f, y * 0.21f, 4)) * sstep(0.30f, 0.55f, 0.5f + 0.9f * fbm(x * 0.5f, y * 0.5f, 5) + 0.3f * sstep(9, 24, d));
}
static f height(f x, f y, f r, Near* nr = nullptr) {
  f z;
  if (r < 900) {
    // Around the viewer the grid is too coarse: the shore's own shape, joined to the grid's.
    f d = -lakeF(x, y);
    f a = d < 0 ? std::max(-25.f, d * 0.07f) : std::min(d, 60.f) * 0.075f + sstep(20, 260, d) * (ridged(x * 0.00042f + 1.7f, y * 0.00042f + 4.2f, 7) * 70);
    f k = sstep(350, 900, r);
    z = k > 0 ? mix(a, gridCubic(G, x, y), k) : a;
    z += fbm(x * 0.11f, y * 0.11f, 4) * 0.35f * sstep(3, 40, d) + fbm(x * 0.7f, y * 0.7f, 3) * 0.05f;
  } else {
    z = gridCubic(G, x, y);
    if (z > 1) {
      f rough = sstep(5, 300, z);
      // Rock is rough; what snow lies on is filled in.
      f bare = 1 - 0.72f * sstep(1250, 1750, z);
      z += (fbm(x * 0.017f, y * 0.017f, 5, 0.42f) * 9 + (ridged(x * 0.0052f, y * 0.0052f, 5) - 0.45f) * 24 * sstep(250, 1100, z)) * rough * bare;
    }
  }
  if (r < 60) {
    f t = 0, k = sstep(60, 25, r);
    f p1 = pebbles(x, y, 0.055f, 0.95f, 1, nullptr);
    f p2 = pebbles(x, y, 0.16f, 0.5f, 2, &t);
    f p3 = pebbles(x, y, 0.42f, 0.22f, 3, &t);
    f p = std::max(p1, std::max(p2, p3));
    f gr = grassAt(x, y);
    p = p * (1 - 0.96f * gr);
    if (nr) { nr->tint = p2 >= p1 || p3 >= p1 ? t : 0.5f + 0.5f * gnoise(x * 40, y * 40); nr->stone = p > 0.004f; nr->grass = gr; }
    z += p * k;
    if (gr > 0) z += gr * k * (0.05f * std::pow(std::fabs(gnoise(x * 19, y * 19)), 0.5f) + 0.07f * std::max(0.f, gnoise(x * 2.3f, y * 2.3f)));
    for (auto& b : boulders) {
      f dx = x - b.x, dy = y - b.y;
      if (dx * dx + dy * dy > 4) continue;
      f ca = std::cos(b.a), sa = std::sin(b.a), ex = (dx * ca + dy * sa) / b.rx, ey = (-dx * sa + dy * ca) / b.ry;
      f q = 1 - ex * ex - ey * ey + 0.18f * fbm(x * 2.2f + b.a, y * 2.2f, 4);
      if (q > 0) {
        f bz = b.h * std::pow(q, 0.42f) + fbm(x * 6, y * 6, 4) * 0.05f;
        if (bz > p) { z += bz - p; if (nr) { nr->tint = 0.35f; nr->stone = 2; } }
      }
    }
  }
  return z - (r * r) / (2 * 6371000.f) * 0.86f; // the Earth's curve, less refraction
}

// ---- atmosphere ----
static const f RE = 6360e3f, RA = 6430e3f;
static const V3 BR = {5.8e-6f, 13.5e-6f, 33.1e-6f}, BO = {0.65e-6f, 1.88e-6f, 0.085e-6f};
static f BM = 3.2e-6f;
static V3 SUN;
static f SUNI = 20;

static void depthTo(V3 p, V3 d, f& oR, f& oM, f& oO, bool& ground) {
  f b = dot(p, d), c = dot(p, p) - RA * RA, D = b * b - c;
  f t = -b + std::sqrt(std::max(0.f, D));
  oR = oM = oO = 0;
  ground = false;
  const int N = 24;
  f ds = t / N;
  for (int i = 0; i < N; i++) {
    V3 q = p + d * ((i + 0.5f) * ds);
    f h = std::sqrt(dot(q, q)) - RE;
    if (h < -2000) { ground = true; return; }
    h = std::max(h, 0.f);
    oR += std::exp(-h / 8000) * ds;
    oM += std::exp(-h / 1200) * ds;
    oO += std::max(0.f, 1 - std::fabs(h - 25000) / 15000) * ds;
  }
}
static V3 trans(f oR, f oM, f oO) {
  return {std::exp(-(BR.x * oR + 1.1f * BM * oM + BO.x * oO)), std::exp(-(BR.y * oR + 1.1f * BM * oM + BO.y * oO)), std::exp(-(BR.z * oR + 1.1f * BM * oM + BO.z * oO))};
}
/** Sunlight's colour at an altitude (m). */
static V3 sunAt(f alt) {
  f a, b, c; bool g;
  // The disc is half a degree wide: blend across it as it sets.
  V3 s = {0, 0, 0};
  for (int k = -2; k <= 2; k++) {
    V3 d = norm({SUN.x, SUN.y, SUN.z + k * 0.0022f});
    depthTo({0, 0, RE + alt}, d, a, b, c, g);
    if (!g) s = s + trans(a, b, c) * 0.2f;
  }
  return s * SUNI;
}
static V3 skyRay(V3 d) {
  V3 p = {0, 0, RE + 900};
  f b = dot(p, d), D = b * b - (dot(p, p) - RA * RA);
  f t = -b + std::sqrt(D);
  f Dg = b * b - (dot(p, p) - RE * RE);
  if (Dg > 0 && -b - std::sqrt(Dg) > 0) t = std::min(t, -b - std::sqrt(Dg));
  const int N = 40;
  V3 sR = {0, 0, 0}, sM = {0, 0, 0}, sMs = {0, 0, 0};
  f oR = 0, oM = 0, oO = 0, prev = 0;
  f mu = dot(d, SUN), g = 0.76f;
  f pR = 3 / (16 * PI) * (1 + mu * mu), pM = 3 / (8 * PI) * ((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * std::pow(1 + g * g - 2 * g * mu, 1.5f));
  for (int i = 0; i < N; i++) {
    f e = (i + 1) / (f)N, tt = t * e * e, ds = tt - prev; // finer near the eye
    V3 q = p + d * (prev + ds * 0.5f);
    prev = tt;
    f h = std::max(0.f, std::sqrt(dot(q, q)) - RE);
    f dR = std::exp(-h / 8000) * ds, dM = std::exp(-h / 1200) * ds;
    oR += dR; oM += dM; oO += std::max(0.f, 1 - std::fabs(h - 25000) / 15000) * ds;
    f a, bb, c; bool gr;
    depthTo(q, SUN, a, bb, c, gr);
    V3 view = trans(oR, oM, oO);
    // Light scattered more than once: a soft floor that follows the sun's height.
    sMs = sMs + view * dR;
    if (gr) continue;
    V3 T = trans(oR + a, oM + bb, oO + c);
    sR = sR + T * dR;
    sM = sM + T * dM;
  }
  f ms = 0.055f * sstep(-0.16f, 0.35f, SUN.z);
  V3 out = (sR * BR) * pR + sM * (BM * pM) + (sMs * BR) * ms * 0.35f;
  return out * SUNI;
}
static const int SW = 1024, SH = 512;
static vector<V3> SKY; // hemisphere: rows from the zenith to 6 deg below the horizon
static const f SKYLOW = -6 * PI / 180;
static V3 skyAt(f az, f el) {
  f u = az / (2 * PI) + 0.5f;
  u = (u - std::floor(u)) * SW;
  // Rows packed toward the horizon (square root).
  f s = clamp((el - SKYLOW) / (PI / 2 - SKYLOW), 0, 1);
  f v = std::sqrt(s) * (SH - 1);
  int i = (int)u, j = std::min((int)v, SH - 2);
  f a = u - i, b = v - j;
  int i1 = (i + 1) % SW;
  i %= SW;
  return mix(mix(SKY[j * SW + i], SKY[j * SW + i1], a), mix(SKY[(j + 1) * SW + i], SKY[(j + 1) * SW + i1], a), b);
}

// ---- the look: two times of day ----
struct Look { bool dusk; f exposure; V3 amb; f haze; } L;

/** Sky plus clouds and (at dusk) the first stars. */
static V3 skyColour(f az, f el) {
  V3 c = skyAt(az, el);
  V3 d = {std::sin(az) * std::cos(el), std::cos(az) * std::cos(el), std::sin(el)};
  if (el > 0.004f) {
    // Two decks: high thin cirrus streaks, and broken alto clouds nearer the horizon.
    for (int deck = 0; deck < 2; deck++) {
      f H = deck ? 3600 : 9000;
      f sc = H / std::max(d.z + 0.035f, 0.02f);
      f px = d.x * sc, py = d.y * sc;
      f den, lit;
      if (!deck) {
        f sx = px * 0.000042f + py * 0.000028f, sy = (-px * 0.000028f + py * 0.000042f) * 3.4f;
        f w = fbm(sx * 1.1f + 2, sy * 0.5f, 3) * 0.55f;
        f n = fbm(sx * 2.4f + w, sy * 1.5f + w * 0.6f + 3, 9, 0.58f);
        f band = sstep(-0.12f, 0.42f, fbm(sx * 0.6f + 7, sy * 0.35f, 3));
        den = sstep(0.0f, 0.85f, n + 0.10f) * band * 0.62f;
        lit = 1;
      } else {
        f sx = px * 0.00021f + 4, sy = py * 0.00021f;
        f w = fbm(sx * 0.8f, sy * 0.8f + 9, 3) * 0.55f;
        auto dn = [&](f x, f y) { return fbm(x + w * 0.9f, y + w * 0.7f, 8, 0.54f); };
        f n = dn(sx, sy);
        f cover = mix(-0.02f, 0.17f, sstep(0.10f, 0.75f, el)) + 0.10f * gnoise(sx * 0.23f + 3, sy * 0.23f);
        den = sstep(cover, cover + 0.30f, n) * 0.92f;
        f toSun = dn(sx + SUN.x * 0.13f, sy + SUN.y * 0.13f);
        lit = clamp(0.62f + (n - toSun) * 2.1f, 0.16f, 1.25f) * mix(1.f, 0.62f, sstep(cover + 0.2f, cover + 0.6f, n));
      }
      if (den <= 0) continue;
      f mu = std::max(0.f, dot(d, SUN));
      V3 s = sunAt(H);
      V3 cl = s * (0.105f * lit * (1 + 1.6f * std::pow(mu, 8.f))) + L.amb * (deck ? 0.55f : 0.7f);
      // Into the haze with distance.
      f dist = H / std::max(d.z, 0.01f);
      cl = mix(cl, c, 1 - std::exp(-dist / (deck ? 42000.f : 90000.f)));
      den *= sstep(0.004f, 0.05f, el);
      c = mix(c, cl, den);
    }
  }
  if (L.dusk && el > 0.12f) {
    f gx = az * 260 * std::cos(el), gy = el * 260;
    int xi = (int)std::floor(gx), yi = (int)std::floor(gy);
    uint32_t h = hash2(xi + 9001, yi);
    if ((h & 255) < 5) {
      f cx = xi + 0.2f + 0.6f * ((h >> 8) & 255) / 255.f, cy = yi + 0.2f + 0.6f * ((h >> 16) & 255) / 255.f;
      f q = (gx - cx) * (gx - cx) + (gy - cy) * (gy - cy);
      f m = std::pow(((h >> 24) & 255) / 255.f, 5.f);
      f lum = (c.x + c.y + c.z);
      c = c + V3{0.9f, 0.95f, 1.1f} * (std::exp(-q * 150) * (0.03f + 0.32f * m) * sstep(0.35f, 0.06f, lum) * sstep(0.12f, 0.5f, el));
    }
  }
  // The sun itself, and its glare.
  f mu = dot(d, SUN);
  if (mu > 0.9f) c = c + sunAt(900) * (std::pow(mu, 1800.f) * 0.5f + sstep(0.999985f, 0.999991f, mu) * 30);
  return c;
}

/** Aerial perspective between the eye and a point r away, at height z. */
static V3 aerial(V3 c, f az, f r, f z) {
  f hm = std::exp(-std::max(0.f, z) / 1500);
  f k = L.haze * mix(0.45f, 1.0f, hm);
  V3 T = {std::exp(-r * k * 0.62f), std::exp(-r * k * 0.86f), std::exp(-r * k * 1.35f)};
  V3 s = skyAt(az, 0.035f);
  // Low mist lying on the water and in the valleys.
  f mist = (L.dusk ? 0.11f : 0.08f) * std::exp(-std::max(0.f, z) / 55) * (1 - std::exp(-r / 1700));
  V3 o = {c.x * T.x + s.x * (1 - T.x), c.y * T.y + s.y * (1 - T.y), c.z * T.z + s.z * (1 - T.z)};
  return mix(o, s * 0.95f, mist);
}

static f shadowAt(f x, f y, f z, f r) {
  if (SUN.z <= 0.0f && !L.dusk) return 0;
  f s = gridAt(GSH, x, y); // height of the shadow's top edge over this place
  return sstep(-14 - r * 0.0004f, 14 + r * 0.0008f, z - s);
}

static V3 shadeGround(f x, f y, f z, f r, f az) {
  Near nr = {0.5f, 0, 0};
  if (r < 60) height(x, y, r, &nr);
  f e = clamp(r * 0.0006f, 0.004f, 14);
  if (r > 900) e = std::max(e, 2.5f);
  f hx = height(x + e, y, r) - height(x - e, y, r), hy = height(x, y + e, r) - height(x, y - e, r);
  V3 n = norm({-hx / (2 * e), -hy / (2 * e), 1});
  f slope = 1 - n.z;
  if (r > 900) {
    // What grows and lies there goes by the slope at large, not by every bump.
    const f b = 24;
    f bx = gridCubic(G, x + b, y) - gridCubic(G, x - b, y), by = gridCubic(G, x, y + b) - gridCubic(G, x, y - b);
    slope = mix(slope, 1 - 1 / std::sqrt(1 + (bx * bx + by * by) / (4 * b * b)), 0.75f);
  }
  f d = -lakeF(x, y);
  f n1 = fbm(x * 0.013f, y * 0.013f, 5), n2 = fbm(x * 0.0025f + 4, y * 0.0025f, 4);
  // Albedo by place: beach stones, meadow, forest floor and canopy, rock, snow.
  V3 rock = mix(V3{0.155f, 0.135f, 0.125f}, V3{0.255f, 0.23f, 0.215f}, clamp(0.5f + n1 * 1.2f, 0, 1));
  rock = rock * (0.82f + 0.3f * fbm(z * 0.03f + n1, x * 0.002f, 3));
  V3 col;
  f spec = 0;
  if (r < 60) {
    V3 wet = {0.055f, 0.050f, 0.046f}, dry = {0.205f, 0.190f, 0.172f};
    V3 st = mix(V3{0.10f, 0.098f, 0.10f}, V3{0.30f, 0.275f, 0.245f}, nr.tint);
    f sand = 0.85f + 0.3f * fbm(x * 9, y * 9, 3);
    col = nr.stone ? st * (0.85f + 0.35f * fbm(x * 21, y * 21, 3)) : V3{0.17f, 0.150f, 0.125f} * sand;
    if (nr.stone == 2) {
      col = mix(V3{0.135f, 0.13f, 0.128f}, V3{0.24f, 0.232f, 0.22f}, clamp(0.5f + 1.4f * fbm(x * 5, y * 5 + z * 4, 5), 0, 1));
      // Lichen and moss on the upper faces.
      col = mix(col, V3{0.12f, 0.135f, 0.055f}, 0.55f * sstep(0.05f, 0.4f, fbm(x * 3 + 7, y * 3, 4)) * n.z);
    }
    f w = sstep(0.10f, 0.0f, z - 0.02f * gnoise(x * 1.3f, y * 1.3f));
    col = mix(col, wet * (0.6f + nr.tint), w * 0.85f);
    spec = w * 0.5f;
    (void)dry;
    // Grass away from the water, in tufts: darker between the blades.
    if (nr.stone != 2) {
      f bl = 0.5f + 0.5f * gnoise(x * 34, y * 34), dryg = clamp(0.5f + 1.3f * fbm(x * 0.6f + 9, y * 0.6f, 4), 0, 1);
      V3 g = mix(V3{0.050f, 0.068f, 0.022f}, V3{0.125f, 0.112f, 0.052f}, dryg);
      col = mix(col, g * (0.45f + 0.9f * bl), sstep(0.15f, 0.7f, nr.grass));
    }
  } else {
    V3 meadow = mix(V3{0.105f, 0.115f, 0.040f}, V3{0.155f, 0.140f, 0.062f}, clamp(0.5f + n1 * 1.5f, 0, 1));
    V3 forest = mix(V3{0.020f, 0.032f, 0.016f}, V3{0.040f, 0.055f, 0.026f}, clamp(0.5f + 1.3f * fbm(x * 0.05f, y * 0.05f, 4), 0, 1));
    f treeline = 1330 + 260 * n2 + 120 * n1;
    f wood = sstep(treeline + 90, treeline - 130, z) * sstep(0.36f, 0.24f, slope) * sstep(-0.42f, -0.22f, n1 + 0.45f * n2) * sstep(8, 30, d);
    col = mix(meadow, rock, sstep(0.10f, 0.26f, slope + 0.10f * n1 + 0.12f * sstep(1150, 1600, z)));
    // Canopy: dark, with crowns catching the light.
    if (r > 1200) {
      f c = 0.55f + 0.9f * fbm(x * 0.16f, y * 0.16f, 3);
      forest = forest * clamp(c * 1.2f, 0.35f, 1.7f);
    }
    col = mix(col, forest, wood);
    f bench = fbm(x * 0.006f, y * 0.006f + z * 0.004f, 5);
    f line = 1290 + 330 * n2 - 240 * n.y + 300 * bench; // further down on the shaded side
    f snow = sstep(line - 60, line + 260, z) * sstep(0.60f, 0.42f, slope + 0.22f * bench) * (1 - wood * 0.85f);
    col = mix(col, V3{0.80f, 0.83f, 0.88f}, snow);
    spec = snow * 0.03f;
  }
  f ao = r < 900 ? 0.92f : gridAt(GAO, x, y);
  if (r < 60) {
    // Creases between stones.
    f b = 0;
    for (int k = 0; k < 6; k++) {
      f a = k * 1.047f;
      b += std::max(0.f, height(x + 0.05f * std::cos(a), y + 0.05f * std::sin(a), r) - z);
    }
    ao *= 1 / (1 + b * 9);
  }
  V3 s = sunAt(900 + z);
  f sh = r < 350 ? (L.dusk ? 0 : gridAt(GSH, x, y) < z + 6 ? 1.f : 0.f) : shadowAt(x, y, z, r);
  f nl = std::max(0.f, dot(n, SUN));
  V3 bounce = V3{0.05f, 0.05f, 0.045f} * ((s.x + s.y + s.z) * 0.10f * std::max(0.f, SUN.z));
  V3 skyl = L.amb * (0.42f + 0.58f * n.z);
  V3 lit = col * (s * (nl * sh / PI) + skyl * ao + bounce * ao);
  if (spec > 0) lit = lit + skyAt(az, 0.6f) * (spec * 0.12f * (1 - std::fabs(n.z) * 0.4f));
  return aerial(lit, az, r, z);
}

// ---- conifers ----
struct Sprite { int w, h; vector<f> a, sh, nx, up; };
static vector<Sprite> sprites;
static Sprite growTree(uint32_t seed, f lean) {
  uint32_t s = seed * 7919 + 13;
  auto rnd = [&]() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return (s & 0xffffff) / 16777216.0f; };
  Sprite t;
  t.h = 900; t.w = 420;
  size_t N = (size_t)t.w * t.h;
  t.a.assign(N, 0); t.sh.assign(N, 0); t.nx.assign(N, 0); t.up.assign(N, 0);
  auto dab = [&](f x, f y, f rx, f ry, f al, f sh, f nx, f up) {
    int x0 = std::max(0, (int)(x - rx - 1)), x1 = std::min(t.w - 1, (int)(x + rx + 1));
    int y0 = std::max(0, (int)(y - ry - 1)), y1 = std::min(t.h - 1, (int)(y + ry + 1));
    for (int j = y0; j <= y1; j++) for (int i = x0; i <= x1; i++) {
      f q = (i - x) * (i - x) / (rx * rx) + (j - y) * (j - y) / (ry * ry);
      if (q >= 1) continue;
      f k = al * std::min(1.f, (1 - q) * 2.2f);
      size_t p = (size_t)j * t.w + i;
      t.a[p] += (1 - t.a[p]) * k;
      t.sh[p] = mix(t.sh[p], sh, k); t.nx[p] = mix(t.nx[p], nx, k); t.up[p] = mix(t.up[p], up, k);
    }
  };
  f cx = t.w * 0.5f, top = 12, bot = t.h - 6, H = bot - top;
  f R = t.w * (0.30f + 0.14f * rnd()); // crown radius
  f bare = 0.04f + 0.10f * rnd();
  for (int y = (int)top; y < bot; y++) { // trunk
    f k = (y - top) / H;
    dab(cx + lean * (1 - k) * 20, y, 0.8f + 5.5f * k, 1.4f, 0.9f, 0.18f, 0, 0);
  }
  struct B { f h, th, len, dr; };
  vector<B> bs;
  for (f h = 0.992f; h > bare; h -= 0.0052f + 0.006f * rnd()) {
    int n = 4 + (int)(4 * rnd());
    f taper = std::pow(1 - h, 0.80f) * sstep(bare - 0.03f, bare + 0.12f, h);
    f gap = 0.62f + 0.5f * rnd();
    for (int k = 0; k < n; k++) bs.push_back({h, rnd() * 2 * PI, (0.03f + taper) * R * gap * (0.7f + 0.45f * rnd()), 0.22f + 0.4f * rnd()});
  }
  std::sort(bs.begin(), bs.end(), [](const B& a, const B& b) { f da = std::sin(a.th), db = std::sin(b.th); return da != db ? da < db : a.h > b.h; });
  for (auto& b : bs) {
    f c = std::cos(b.th), dep = std::sin(b.th);
    f y0 = top + H * (1 - b.h), len = b.len;
    int n = std::max(4, (int)(len / 2.1f));
    for (int i = 1; i <= n; i++) {
      f q = i / (f)n, sp = q * len;
      f x = cx + lean * b.h * 20 + c * sp;
      f y = y0 + b.dr * sp * (1.15f * q - 0.10f) + 0.20f * dep * sp - 0.22f * len * std::pow(q, 5.f);
      f wd = (1 - q * 0.6f) * (3 + len * 0.055f) * (0.8f + 0.5f * rnd());
      f sh = clamp(0.20f + 0.62f * q + 0.20f * dep * q + 0.16f * (rnd() - 0.5f), 0.05f, 1.1f);
      dab(x, y + 1.5f, wd * 1.25f, wd * 0.52f, 0.80f, sh * 0.42f, c * q, 0.1f); // the shaded underside
      dab(x + (rnd() - 0.5f) * 2, y - wd * 0.30f, wd, wd * 0.36f, 0.75f, sh, c * q * 0.9f, 0.6f);
      if (rnd() < 0.5f) dab(x + (rnd() - 0.5f) * wd * 2.4f, y + rnd() * wd * 0.8f, wd * 0.5f, wd * 0.24f, 0.65f, sh * 0.8f, c * q, 0.35f);
    }
  }
  return t;
}
// Sprites at several sizes (area-averaged), so far trees don't sparkle.
static vector<vector<Sprite>> pyr;
static Sprite halve(const Sprite& a) {
  Sprite b;
  b.w = std::max(1, a.w / 2); b.h = std::max(1, a.h / 2);
  size_t N = (size_t)b.w * b.h;
  b.a.assign(N, 0); b.sh.assign(N, 0); b.nx.assign(N, 0); b.up.assign(N, 0);
  for (int j = 0; j < b.h; j++) for (int i = 0; i < b.w; i++) {
    f A = 0, S = 0, X = 0, U = 0;
    for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
      size_t p = (size_t)std::min(a.h - 1, 2 * j + y) * a.w + std::min(a.w - 1, 2 * i + x);
      A += a.a[p]; S += a.sh[p] * a.a[p]; X += a.nx[p] * a.a[p]; U += a.up[p] * a.a[p];
    }
    size_t q = (size_t)j * b.w + i;
    b.a[q] = A / 4;
    if (A > 1e-4f) { b.sh[q] = S / A; b.nx[q] = X / A; b.up[q] = U / A; }
  }
  return b;
}

struct Tree { f x, y, z, h, r; int kind; uint32_t id; };

int main(int argc, char** argv) {
  if (argc < 4) { fprintf(stderr, "usage: bake day|dusk out.ppm mask.pgm [width]\n"); return 2; }
  L.dusk = !strcmp(argv[1], "dusk");
  const int W0 = argc > 4 ? atoi(argv[4]) : 8192, H0 = W0 / 2;
  const int SS = 2, W = W0 * SS, H = H0 * SS;
  if (L.dusk) { f az = -62 * PI / 180, el = -0.6f * PI / 180; SUN = {std::sin(az) * std::cos(el), std::cos(az) * std::cos(el), std::sin(el)}; L.exposure = 6.4f; L.haze = 0.8e-5f; BM = 3.6e-6f; }
  else { f az = -108 * PI / 180, el = 31 * PI / 180; SUN = {std::sin(az) * std::cos(el), std::cos(az) * std::cos(el), std::sin(el)}; L.exposure = 0.92f; L.haze = 1.5e-5f; BM = 2.6e-6f; }

  // 1. Terrain.
  G.assign((size_t)GN * GN, 0);
#pragma omp parallel for schedule(dynamic, 8)
  for (int j = 0; j < GN; j++) for (int i = 0; i < GN; i++) G[(size_t)j * GN + i] = baseHeight(GX0 + i * CELL, GY0 + j * CELL);
  vector<f> under = G;
  const vector<f> before = G;
  erode(1400000);
  settle(before);
  // The lake stays a lake: no fans above the water, no gullies under it.
#pragma omp parallel for
  for (int j = 0; j < GN; j++) for (int i = 0; i < GN; i++) {
    size_t k = (size_t)j * GN + i;
    if (under[k] < 0) G[k] = under[k];
    else if (under[k] < 12) G[k] = std::max(G[k], 0.15f + under[k] * 0.4f);
    else G[k] = std::max(G[k], 1.f);
  }
  fprintf(stderr, "terrain\n");

  // 2. Sky, ambient light, occlusion, shadows.
  SKY.resize((size_t)SW * SH);
#pragma omp parallel for schedule(dynamic, 4)
  for (int j = 0; j < SH; j++) for (int i = 0; i < SW; i++) {
    f s = j / (f)(SH - 1), el = SKYLOW + s * s * (PI / 2 - SKYLOW), az = ((i + 0.f) / SW - 0.5f) * 2 * PI;
    SKY[(size_t)j * SW + i] = skyRay({std::sin(az) * std::cos(el), std::cos(az) * std::cos(el), std::sin(el)});
  }
  {
    V3 s = {0, 0, 0}; f w = 0;
    for (int j = 1; j < 18; j++) for (int i = 0; i < 36; i++) {
      f el = j * 5 * PI / 180, k = std::sin(el) * std::cos(el);
      s = s + skyAt(i * 10 * PI / 180, el) * k; w += k;
    }
    L.amb = s * (1 / w);
  }
  GAO.assign(G.size(), 1);
  {
    // Openness: how much of the sky each place sees, from its horizon in 12 directions.
#pragma omp parallel for schedule(dynamic, 8)
    for (int j = 0; j < GN; j++) for (int i = 0; i < GN; i++) {
      f h = G[(size_t)j * GN + i], s = 0;
      for (int k = 0; k < 12; k++) {
        f a = k * PI / 6 + 0.2f, c = std::cos(a), sn = std::sin(a), t = 0;
        for (f q = 1.5f; q < 90; q *= 1.75f) {
          int x = i + (int)(c * q), y = j + (int)(sn * q);
          if (x < 0 || y < 0 || x >= GN || y >= GN) break;
          t = std::max(t, (G[(size_t)y * GN + x] - h) / (q * CELL));
        }
        s += 1 - t / std::sqrt(1 + t * t);
      }
      GAO[(size_t)j * GN + i] = std::pow(s / 12, 1.25f);
    }
  }
  GSH.assign(G.size(), -1e4f);
  {
    // Shadow height: how high above the ground the mountains' shadow reaches, swept away from the sun.
    f dx = SUN.x, dy = SUN.y, l = std::sqrt(dx * dx + dy * dy);
    dx /= l; dy /= l;
    f drop = SUN.z / l * CELL; // the shadow's edge falls this much per cell
#pragma omp parallel for schedule(dynamic, 8)
    for (int j = 0; j < GN; j++) for (int i = 0; i < GN; i++) {
      f best = -1e4f;
      for (int k = 2; k < 1100; k += 1 + k / 60) {
        int x = (int)std::lround(i + dx * k), y = (int)std::lround(j + dy * k);
        if (x < 0 || y < 0 || x >= GN || y >= GN) break;
        best = std::max(best, G[(size_t)y * GN + x] - drop * k);
      }
      GSH[(size_t)j * GN + i] = best;
    }
  }
  fprintf(stderr, "light\n");

  // Boulders on the beach, clear of straight ahead (the display's reflection lies there).
  boulders = {{-3.6f, 4.3f, 0.85f, 0.6f, 0.55f, 0.4f}, {-4.7f, 5.4f, 0.55f, 0.45f, 0.35f, 1.2f}, {-2.9f, 6.9f, 0.42f, 0.33f, 0.24f, 2.2f},
              {4.9f, 5.6f, 1.15f, 0.8f, 0.75f, 2.7f}, {6.4f, 6.4f, 0.6f, 0.5f, 0.42f, 0.9f}, {3.6f, 7.6f, 0.4f, 0.3f, 0.22f, 0.3f},
              {-9, 7.4f, 1.3f, 1.0f, 0.9f, 1.9f}, {10.5f, 4.4f, 0.9f, 0.8f, 0.6f, 2.9f}, {-5.5f, -4, 0.9f, 0.7f, 0.6f, 0.2f}, {5, -6, 1.1f, 0.9f, 0.7f, 1.1f}, {-1.5f, -7.5f, 0.6f, 0.5f, 0.4f, 0.7f}};

  // 3. The land, column by column.
  vector<V3> img((size_t)W * H);
  vector<f> dist((size_t)W * H, 1e9f);
  vector<uint8_t> water((size_t)W * H, 0);
#pragma omp parallel for schedule(dynamic, 16)
  for (int i = 0; i < W; i++) {
    f az = ((i + 0.5f) / W - 0.5f) * 2 * PI, sx = std::sin(az), sy = std::cos(az);
    int ytop = H; // rows below this are painted
    f prevEl = -PI / 2;
    for (f r = 0.004f; r < 26000 && ytop > 0;) {
      f x = sx * r, y = sy * r;
      if (std::fabs(x) > -GX0 - 60 || y > GY0 + GN * CELL - 60 || y < GY0 + 60) break;
      f z = height(x, y, r);
      bool wat = z < 0 - (r * r) / (2 * 6371000.f) * 0.86f;
      if (wat) z = -(r * r) / (2 * 6371000.f) * 0.86f;
      f el = std::atan2(z - EYE, r);
      if (el > prevEl) {
        prevEl = el;
        int row = (int)std::ceil((0.5f - el / PI) * H - 0.5f);
        if (row < ytop) {
          row = std::max(row, 0);
          V3 c = wat ? V3{0, 0, 0} : shadeGround(x, y, z, r, az);
          for (int j = row; j < ytop; j++) {
            size_t k = (size_t)j * W + i;
            img[k] = c; dist[k] = r; water[k] = wat;
          }
          ytop = row;
        }
      }
      r += std::max(0.0011f, r * (r < 40 ? 0.00085f : 0.00042f));
    }
    for (int j = 0; j < ytop; j++) img[(size_t)j * W + i] = skyColour(az, (0.5f - (j + 0.5f) / H) * PI);
  }
  fprintf(stderr, "land\n");

  // 4. The forest.
  for (int k = 0; k < 14; k++) sprites.push_back(growTree(k + 3, (k % 5 - 2) * 0.25f));
  for (auto& s : sprites) { vector<Sprite> v{s}; while (v.back().h > 6) v.push_back(halve(v.back())); pyr.push_back(v); }
  vector<Tree> trees;
  {
    const f C = 5.2f;
    const int N = 700; // +-3.6 km
#pragma omp parallel
    {
      vector<Tree> mine;
#pragma omp for schedule(dynamic, 8)
      for (int j = -330; j < N; j++) for (int i = -N; i < N; i++) {
        uint32_t h = hash2(i * 3 + 77, j * 5 - 31);
        f x = (i + (h & 255) / 255.f) * C, y = (j + ((h >> 8) & 255) / 255.f) * C, r = std::sqrt(x * x + y * y);
        if (r < 26 || r > 3700) continue;
        f d = -lakeF(x, y);
        if (d < 9) continue;
        f clear = fbm(x * 0.0065f, y * 0.0065f + 5, 4); // glades
        if (clear < -0.27f + 0.10f * sstep(300, 20, d)) continue;
        // Nobody wants a tree in the middle of the view from the beach, or right behind the seat.
        if (r < 60 && std::fabs(std::atan2(x, y)) < 0.95f) continue;
        if (r < 34 && ((h >> 16) & 3)) continue;
        f z = height(x, y, r);
        if (z < 0.4f || z > 1350) continue;
        f e = 6, sl = std::hypot(height(x + e, y, r) - z, height(x, y + e, r) - z) / e;
        if (sl > 0.95f) continue;
        f big = 0.55f + 0.6f * ((h >> 18) & 255) / 255.f;
        f ht = (13 + 17 * big + 5 * gnoise(x * 0.01f, y * 0.01f)) * sstep(1450, 900, z) * (d < 20 ? 0.75f : 1);
        if (ht < 4) continue;
        mine.push_back({x, y, z, ht, r, (int)((h >> 26) % sprites.size()), h});
      }
#pragma omp critical
      trees.insert(trees.end(), mine.begin(), mine.end());
    }
    std::sort(trees.begin(), trees.end(), [](const Tree& a, const Tree& b) { return a.r != b.r ? a.r > b.r : a.id < b.id; });
  }
  fprintf(stderr, "%zu trees\n", trees.size());
  {
    // Far to near, in vertical strips (each thread its own, so the order holds).
    const int ST = 64;
#pragma omp parallel for schedule(dynamic, 1)
    for (int st = 0; st < ST; st++) {
      int X0 = (int)((int64_t)W * st / ST), X1 = (int)((int64_t)W * (st + 1) / ST);
      for (auto& t : trees) {
        f az = std::atan2(t.x, t.y);
        f elB = std::atan2(t.z - 0.4f - EYE, t.r), elT = std::atan2(t.z + t.h - EYE, t.r);
        f yB = (0.5f - elB / PI) * H, yT = (0.5f - elT / PI) * H, hp = yB - yT;
        const Sprite& s0 = pyr[t.kind][0];
        f wp = hp * s0.w / s0.h * 1.05f;
        f xc = (az / (2 * PI) + 0.5f) * W;
        for (int wrap = -1; wrap <= 1; wrap++) {
          f xl = xc + wrap * W - wp / 2;
          int x0 = std::max(X0, (int)std::floor(xl)), x1 = std::min(X1 - 1, (int)std::ceil(xl + wp));
          if (x0 > x1) continue;
          int lv = 0;
          while (lv + 1 < (int)pyr[t.kind].size() && pyr[t.kind][lv].h > hp * 1.5f) lv++;
          const Sprite& s = pyr[t.kind][lv];
          bool flip = t.id & 1;
          V3 sun = sunAt(900 + t.z + t.h * 0.6f);
          f sh = t.r < 350 ? (L.dusk ? 0 : 1) : shadowAt(t.x, t.y, t.z + t.h * 0.7f, t.r);
          f ca = std::cos(az), sa = std::sin(az);
          // The sun in the sprite's frame: right, toward the eye, up.
          f sr = SUN.x * ca - SUN.y * sa, sf = -(SUN.x * sa + SUN.y * ca), su = SUN.z;
          f hue = ((t.id >> 9) & 255) / 255.f;
          V3 base = mix(V3{0.034f, 0.056f, 0.024f}, V3{0.066f, 0.080f, 0.032f}, hue);
          if (((t.id >> 5) & 31) == 0) base = {0.105f, 0.088f, 0.055f}; // a dead one here and there
          f crowd = 0.75f;
          for (int j = std::max(0, (int)std::floor(yT)); j <= std::min(H - 1, (int)std::ceil(yB)); j++) {
            f v = (j + 0.5f - yT) / hp * s.h - 0.5f;
            for (int i = x0; i <= x1; i++) {
              size_t k = (size_t)j * W + i;
              if (dist[k] < t.r * 0.985f - 1) continue; // behind a nearer slope
              f u = (i + 0.5f - xl) / wp * s.w - 0.5f;
              if (flip) u = s.w - 1 - u;
              int ui = (int)std::floor(u), vi = (int)std::floor(v);
              f a = 0, S = 0, X = 0, U = 0;
              for (int q = 0; q < 4; q++) {
                int uu = ui + (q & 1), vv = vi + (q >> 1);
                if (uu < 0 || vv < 0 || uu >= s.w || vv >= s.h) continue;
                f w = ((q & 1) ? u - ui : 1 - u + ui) * ((q >> 1) ? v - vi : 1 - v + vi);
                size_t p = (size_t)vv * s.w + uu;
                f wa = w * s.a[p];
                a += wa; S += wa * s.sh[p]; X += wa * s.nx[p]; U += wa * s.up[p];
              }
              if (a < 0.01f) continue;
              S /= a; X /= a; U /= a;
              if (flip) X = -X;
              f up = 1 - v / s.h; // 1 at the tip
              f nl = std::max(0.f, X * sr * 0.9f + sf * 0.45f + su * (0.35f + U * 0.7f));
              f thru = std::pow(std::max(0.f, -sf), 3.f) * 0.35f * (1 - S * 0.4f); // light through the edges
              f occ = S * mix(0.30f, 1.0f, std::pow(clamp(up * 1.15f, 0, 1), 0.9f)) * crowd;
              V3 c = base * (sun * ((nl + thru) * sh * S * mix(0.45f, 1, up) / PI * 1.5f) + L.amb * (occ * 1.05f));
              c = aerial(c, az, t.r, t.z + up * t.h);
              img[k] = mix(img[k], c, std::min(1.f, a * 1.08f));
              if (a > 0.5f) { dist[k] = std::min(dist[k], t.r); if (a > 0.6f) water[k] = 0; }
            }
          }
        }
      }
    }
  }
  fprintf(stderr, "forest\n");

  // 5. Water: the mirrored view, stretched by ripples, over the lake bed near the shore.
#pragma omp parallel for schedule(dynamic, 16)
  for (int j = H / 2 - 40; j < H; j++) for (int i = 0; i < W; i++) {
    size_t k = (size_t)j * W + i;
    if (!water[k]) continue;
    f az = ((i + 0.5f) / W - 0.5f) * 2 * PI, el = (0.5f - (j + 0.5f) / H) * PI;
    f r = dist[k], x = std::sin(az) * r, y = std::cos(az) * r;
    f calm = 0.35f + 0.65f * sstep(-0.1f, 0.35f, fbm(x * 0.004f, y * 0.011f, 3)); // slicks and catspaws
    f amp = 0.030f * calm * sstep(3, 60, r) + 0.006f;
    f sc = 1 / (0.35f + r * 0.012f);
    f sx = fbm(x * 0.9f * sc * 2 + 3, y * sc * 2, 3) * amp, sy = fbm(x * sc * 2, y * sc * 2 + 7, 3) * amp;
    V3 c = {0, 0, 0};
    for (int q = 0; q < 6; q++) { // glossy: longer vertically
      f e2 = std::fabs(-el + 2 * sy + (q - 2.5f) * amp * 0.28f) + 0.0008f, a2 = az + sx * 0.7f;
      int jj = clamp((0.5f - e2 / PI) * H, 0, H / 2 - 1), ii = ((int)((a2 / (2 * PI) + 0.5f) * W) % W + W) % W;
      c = c + img[(size_t)jj * W + ii] * (1.f / 6);
    }
    f cs = std::sin(clamp(-el, 0.001f, PI / 2)), F = 0.02f + 0.98f * std::pow(1 - cs, 5.f);
    F = mix(F, 0.9f * F + 0.03f, 0.5f);
    // Under the surface: pebbles in the shallows, going green, then dark.
    f dep = std::max(0.f, -height(x, y, r));
    V3 bed = {0, 0, 0};
    if (dep < 3) {
      f t = 0.5f;
      f p = std::max(pebbles(x, y, 0.16f, 0.6f, 2, &t), pebbles(x, y, 0.42f, 0.25f, 3, &t));
      V3 alb = mix(V3{0.07f, 0.062f, 0.050f}, V3{0.15f, 0.135f, 0.105f}, t) * (p > 0.004f ? 1 : 0.7f);
      bed = alb * (L.amb * 0.8f + sunAt(900) * (std::max(0.f, SUN.z) * 0.22f));
    }
    V3 ab = {std::exp(-dep * 2.6f), std::exp(-dep * 1.25f), std::exp(-dep * 1.35f)};
    V3 body = V3{0.008f, 0.022f, 0.026f} * (L.amb + sunAt(900) * (std::max(0.f, SUN.z) * 0.2f));
    V3 und = {mix(body.x, bed.x, ab.x), mix(body.y, bed.y, ab.y), mix(body.z, bed.z, ab.z)};
    V3 o = und * (1 - F) + c * F * 0.94f;
    if (r > 60) o = aerial(o, az, r * 0.6f, 0);
    img[k] = o;
  }
  fprintf(stderr, "water\n");

  // 6. Tone, down to size, out.
  auto tone = [&](V3 c) {
    c = c * L.exposure;
    // Hue-steadier than per-channel: mix with luminance as it gets bright (as film does).
    auto cv = [](f x) { x = std::max(0.f, x); return clamp((x * (2.51f * x + 0.03f)) / (x * (2.43f * x + 0.59f) + 0.14f), 0, 1); };
    f l = 0.2126f * c.x + 0.7152f * c.y + 0.0722f * c.z, tl = cv(l * 0.72f);
    V3 a = {cv(c.x * 0.72f), cv(c.y * 0.72f), cv(c.z * 0.72f)};
    V3 b = l > 1e-6f ? c * (tl / l) : V3{0, 0, 0};
    f m = 0.72f;
    V3 o = {mix(std::min(1.f, b.x), a.x, m), mix(std::min(1.f, b.y), a.y, m), mix(std::min(1.f, b.z), a.z, m)};
    auto g = [](f x) { x = clamp(x, 0, 1); return x <= 0.0031308f ? 12.92f * x : 1.055f * std::pow(x, 1 / 2.4f) - 0.055f; };
    return V3{g(o.x), g(o.y), g(o.z)};
  };
  vector<uint8_t> out((size_t)W0 * H0 * 3), m8((size_t)W0 * H0);
#pragma omp parallel for
  for (int j = 0; j < H0; j++) for (int i = 0; i < W0; i++) {
    V3 s = {0, 0, 0}; int w = 0;
    for (int y = 0; y < SS; y++) for (int x = 0; x < SS; x++) {
      size_t k = (size_t)(j * SS + y) * W + i * SS + x;
      s = s + tone(img[k]); w += water[k];
    }
    s = s * (1.f / (SS * SS));
    f dz = (rnd2(i, j) + rnd2(i + 9999, j) - 1) * 0.9f; // dither: no bands in the dusk sky
    size_t k = (size_t)j * W0 + i;
    out[k * 3] = (uint8_t)clamp(s.x * 255 + dz + 0.5f, 0, 255);
    out[k * 3 + 1] = (uint8_t)clamp(s.y * 255 + dz + 0.5f, 0, 255);
    out[k * 3 + 2] = (uint8_t)clamp(s.z * 255 + dz + 0.5f, 0, 255);
    m8[k] = (uint8_t)(w * 255 / (SS * SS));
  }
  FILE* fo = fopen(argv[2], "wb");
  if (!fo) return 1;
  fprintf(fo, "P6\n%d %d\n255\n", W0, H0);
  fwrite(out.data(), 1, out.size(), fo);
  fclose(fo);
  fo = fopen(argv[3], "wb");
  if (!fo) return 1;
  fprintf(fo, "P5\n%d %d\n255\n", W0, H0);
  fwrite(m8.data(), 1, m8.size(), fo);
  fclose(fo);
  return 0;
}
