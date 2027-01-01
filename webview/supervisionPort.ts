export function drawPort(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!,
    W = 800,
    H = 100;
  let seed = 3411;
  const rnd = (n: number) => {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((seed / 2147483647) * n);
  };
  function r(x: number, y: number, w: number, h: number, c: string | CanvasGradient) {
    g.fillStyle = c;
    g.fillRect(Math.floor(x), Math.floor(y), w, h);
  }
  function disk(x: number, y: number, R: number, c: string) {
    for (let k = -R; k <= R; k++) {
      const a = Math.round(Math.sqrt(R * R - k * k));
      r(x - a, y + k, a * 2 + 1, 1, c);
    }
  }
  function grad(y: number, h: number, cols: string[]) {
    let v = g.createLinearGradient(0, y, 0, y + h);
    cols.forEach((c, i) => v.addColorStop(i / (cols.length - 1), c));
    r(0, y, W, h, v);
  }
  function glow(x: number, y: number, radius: number, c: string) {
    let v = g.createRadialGradient(x, y, 0, x, y, radius);
    v.addColorStop(0, c);
    v.addColorStop(1, '#ffb1b000');
    r(x - radius, y - radius, radius * 2, radius * 2, v);
  }
  grad(0, 68, ['#111839', '#2c3474', '#675fb4', '#cf86a5', '#ffc293']);
  grad(68, 32, ['#775e9f', '#373b80', '#1a2656', '#101735']);
  for (let j = 0; j < 320; j++) {
    let x = rnd(W),
      y = rnd(40);
    r(x, y, 1, 1, ['#aeccff5c', '#d2e7ffab', '#9fb3ee66', '#fff5da'][rnd(4)]);
    if (j % 22 === 0) {
      r(x - 1, y, 3, 1, '#f3d9ffad');
      r(x, y - 1, 1, 3, '#fdfcffcc');
    }
  }
  glow(325, 28, 44, '#ffd7bc88');
  disk(325, 28, 12, '#fff2c9');
  for (let z = 0; z < 33; z++) {
    let x = rnd(800),
      y = 18 + rnd(41),
      w = 14 + rnd(85);
    for (let i = 0; i < w; i++) {
      let h = Math.floor((1.5 + Math.sin(i * 0.14) * 1.2 + rnd(2)) * Math.sin((i / w) * Math.PI));
      r(x + i, y - h, 1, h, '#9871b265');
      r(x + i, y, 1, 1, '#ffbaa54d');
    }
  }
  for (let x = 0; x < W; x++) {
    let h = 5 + Math.sin(x * 0.027) * 4 + Math.sin(x * 0.098) * 2 + rnd(3);
    r(x, 68 - h, 1, Math.ceil(h), '#5f5696');
  }
  for (let j = 0; j < 820; j++) {
    let y = rnd(32);
    r(rnd(800), 68 + y, 2 + rnd(12), 1, ['#b7a3d92a', '#18214055', '#ebb3b93b'][rnd(3)]);
  }
  for (let i = 0; i < 100; i++) {
    r(306 + rnd(34), 68 + rnd(17), 3 + rnd(9), 1, '#ffd09b59');
  }
  function house(x: number, y: number, w: number, c: string) {
    let h = 5 + rnd(9);
    r(x, y - h, w, h, c);
    for (let z = 0; z < w / 2; z++) r(x + z - 1, y - h - z, w - 2 * z + 2, 1, '#292657');
    for (let a = 1; a < w - 1; a += 3)
      for (let b = 2; b < h; b += 4) r(x + a, y - h + b, 1, 2, rnd(5) ? '#ffc491' : '#635a99');
  }
  for (let x = 0; x < W; x++) {
    let h = Math.floor(
      Math.max(0, 5 + Math.sin(x * 0.025) * 11 + Math.cos(x * 0.052) * 6 + rnd(3)),
    );
    if (h > 0) {
      r(x, 75 - h, 1, h, '#272552');
      if (rnd(14) === 0) house(x - 6, 75 - h, 7 + rnd(8), '#35346c');
    }
    if (rnd(9) === 0) {
      let a = 8 + rnd(27);
      if (x > 301 && x < 349) continue;
      for (let j = 0; j < a; j++) {
        let dx = Math.floor(j * 0.18);
        r(x - dx, 82 - a + j, dx * 2 + 1, 1, '#182047');
      }
    }
  }
  for (let x of [154, 632]) {
    for (let i = -30; i <= 30; i++) r(x + i, 57 + Math.abs(i) * 0.45 + rnd(3), 1, 19, '#222351');
    r(x - 4, 36, 9, 24, '#fee2c4');
    r(x + 2, 36, 3, 24, '#bd8aad');
    r(x - 4, 43, 9, 5, '#c55870');
    r(x - 6, 35, 13, 2, '#24244c');
    r(x - 4, 29, 9, 6, '#ffe693');
    r(x - 1, 30, 3, 4, '#fffcec');
    for (let i = 0; i < 6; i++) r(x - 5 + i, 28 - i, 11 - 2 * i, 1, '#422a50');
    r(x, 20, 1, 4, '#292b55');
    glow(x, 32, 20, '#ffce6199');
    for (let i = 6; i < 85; i++)
      r(x + (x < 400 ? -i : i), 32 - i * 0.09, 1, 2 + Math.floor(i * 0.19), '#fff4bf38');
  }
  for (let x = 0; x < W; x++) r(x, 85 + Math.sin(x / 16) * 4 + rnd(3), 1, 25, '#101735');
  for (let i = 0; i < 40; i++) {
    let x = rnd(799);
    r(x, 82 + rnd(14), 1, 3, '#73649a');
    r(x, 82 + rnd(8), 2, 1, '#ddb1be99');
  }
  r(0, 94, 800, 2, '#423555');
  r(0, 96, 800, 4, '#10132e');
}
