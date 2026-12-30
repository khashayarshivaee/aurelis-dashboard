// Each brilliant cut has 16 girdle vertices and eight table vertices, clockwise from the top.
const cuts = new Map<string, [string, string]>([
  [
    'round',
    [
      '50,3 68,6.6 83,17 93.4,32 97,50 93.4,68 83,83 68,93.4 50,97 32,93.4 17,83 6.6,68 3,50 6.6,32 17,17 32,6.6',
      '50,24 68,32 76,50 68,68 50,76 32,68 24,50 32,32',
    ],
  ],
  [
    'oval',
    [
      '50,3 65,7 77,18 85,33 88,50 85,67 77,82 65,93 50,97 35,93 23,82 15,67 12,50 15,33 23,18 35,7',
      '50,24 65,32 71,50 65,68 50,76 35,68 29,50 35,32',
    ],
  ],
  [
    'pear',
    [
      '50,2 62,15 74,30 83,46 86,62 83,76 75,87 63,94 50,97 37,94 25,87 17,76 14,62 17,46 26,30 38,15',
      '50,29 63,41 70,58 64,72 50,78 36,72 30,58 37,41',
    ],
  ],
  [
    'marquise',
    [
      '50,2 62,11 72,22 79,35 82,50 79,65 72,78 62,89 50,98 38,89 28,78 21,65 18,50 21,35 28,22 38,11',
      '50,25 62,35 68,50 62,65 50,75 38,65 32,50 38,35',
    ],
  ],
  [
    'cushion',
    [
      '50,5 70,6 85,15 94,30 95,50 94,70 85,85 70,94 50,95 30,94 15,85 6,70 5,50 6,30 15,15 30,6',
      '50,23 70,30 77,50 70,70 50,77 30,70 23,50 30,30',
    ],
  ],
]);
const steps = [
  '27,4 73,4 88,19 88,81 73,96 27,96 12,81 12,19',
  '30,11 70,11 81,22 81,78 70,89 30,89 19,78 19,22',
  '33,18 67,18 74,25 74,75 67,82 33,82 26,75 26,25',
  '36,25 64,25 67,28 67,72 64,75 36,75 33,72 33,28',
];
const tones = ['#fffdf7', '#eee4cf', '#d9c59f', '#f8f4ea', '#e3ded3', '#f4e9d7'];
interface Facet {
  points: string;
  fill: string;
}
function brilliant(girdle: string, table: string): Facet[] {
  const rim = girdle.split(' ');
  const inner = table.split(' ');
  const facets: Facet[] = [];
  for (let i = 0; i < 8; i++) {
    const a = rim[2 * i],
      b = rim[2 * i + 1],
      c = rim[(2 * i + 2) % 16];
    const left = inner[i],
      right = inner[(i + 1) % 8];
    const [x, y] = b.split(',').map(Number);
    const star = `${(x + 50) / 2},${(y + 50) / 2}`;
    const pieces = [
      [a, b, star],
      [b, c, star],
      [a, star, left],
      [star, c, right],
      [left, star, right],
      [left, right, '50,50'],
    ];
    pieces.forEach((points, j) => facets.push({ points: points.join(' '), fill: tones[(j + i * 2) % 6] }));
  }
  return facets;
}
function emerald(): Facet[] {
  const facets: Facet[] = [];
  for (let i = 0; i < 3; i++) {
    const outer = steps[i].split(' '),
      inner = steps[i + 1].split(' ');
    for (let j = 0; j < 8; j++) {
      const next = (j + 1) % 8;
      facets.push({ points: [outer[j], outer[next], inner[next], inner[j]].join(' '), fill: tones[(j + i * 2) % 6] });
    }
  }
  return [...facets, { points: steps[3], fill: tones[0] }];
}
export const geometry = new Map<string, Facet[]>([['emerald', emerald()]]);
for (const [slug, points] of cuts) geometry.set(slug, brilliant(...points));
