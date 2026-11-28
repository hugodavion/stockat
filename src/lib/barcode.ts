// Code-barres Code 128 (jeu B) pour les references articles.
// Une douchette USB se comporte comme un clavier : elle « tape » la reference
// puis Entree. Stockat retrouve alors l'article (voir findByCode).

// Largeurs barre/espace des 107 symboles Code 128 (valeurs 0 a 106).
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

const START_B = 104;
const STOP = 106;

export const CODE128_PATTERNS = PATTERNS;

/** Le jeu B couvre l'ASCII imprimable (espace a ~). */
export function canEncode(text: string): boolean {
  return text.length > 0 && text.length <= 40 && /^[\x20-\x7E]+$/.test(text);
}

/** Valeurs des symboles (depart, donnees, controle, arret). */
export function code128Values(text: string): number[] {
  if (!canEncode(text)) throw new Error("Caractères non pris en charge par le code-barres.");
  const data = Array.from(text, (char) => char.charCodeAt(0) - 32);
  let checksum = START_B;
  data.forEach((value, index) => {
    checksum += value * (index + 1);
  });
  return [START_B, ...data, checksum % 103, STOP];
}

/**
 * Suite de modules (true = barre) prete a dessiner, zones blanches comprises
 * (10 modules de chaque cote, minimum exige par la norme).
 */
export function code128Modules(text: string): boolean[] {
  const modules: boolean[] = Array(10).fill(false);
  for (const value of code128Values(text)) {
    let bar = true;
    for (const width of PATTERNS[value]) {
      for (let i = 0; i < Number(width); i += 1) modules.push(bar);
      bar = !bar;
    }
  }
  for (let i = 0; i < 10; i += 1) modules.push(false);
  return modules;
}

/** Chemin SVG (une barre = un rectangle) pour une hauteur donnee. */
export function code128Path(text: string, height = 40): { width: number; d: string } {
  const modules = code128Modules(text);
  let d = "";
  let x = 0;
  while (x < modules.length) {
    if (!modules[x]) {
      x += 1;
      continue;
    }
    let end = x;
    while (end < modules.length && modules[end]) end += 1;
    d += `M${x} 0h${end - x}v${height}h-${end - x}z`;
    x = end;
  }
  return { width: modules.length, d };
}

const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleUpperCase("fr");

/** Article dont la reference correspond exactement au code scanne ou saisi. */
export function findByCode<T extends { reference: string }>(code: string, items: T[]): T | undefined {
  const wanted = normalize(code);
  if (!wanted) return undefined;
  return items.find((item) => normalize(item.reference) === wanted);
}
