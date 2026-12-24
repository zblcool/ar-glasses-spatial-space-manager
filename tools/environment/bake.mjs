// Bakes the Lake environment into app/assets/public/env/ (see bake.cpp):
//   node tools/environment/bake.mjs [width=8192] [day] [dusk]
// Needs g++ (with OpenMP) and ffmpeg; about four minutes and 5 GB of memory per picture at 8192 on four cores.
// Only needed after changing bake.cpp: the pictures are in the repository.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../app/assets/public/env');
const args = process.argv.slice(2);
const width = String(Number(args.find((a) => /^\d+$/.test(a)) ?? 8192));
const looks = args.filter((a) => a === 'day' || a === 'dusk');
const run = (cmd, a) => execFileSync(cmd, a, { stdio: 'inherit' });

const tmp = mkdtempSync(path.join(os.tmpdir(), 'vow-env-'));
try {
  mkdirSync(OUT, { recursive: true });
  const bin = path.join(tmp, 'bake');
  run('g++', ['-O3', '-march=native', '-ffast-math', '-fopenmp', '-o', bin, path.join(HERE, 'bake.cpp')]);
  for (const look of looks.length ? looks : ['day', 'dusk']) {
    const ppm = path.join(tmp, `${look}.ppm`);
    const mask = path.join(tmp, 'water.pgm');
    run(bin, [look, ppm, mask, width]);
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', ppm, '-pix_fmt', 'yuvj444p', '-q:v', '3', path.join(OUT, `lake-${look}.jpg`)]);
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', mask, '-vf', 'scale=2048:1024:flags=area', path.join(OUT, 'lake-water.png')]);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
