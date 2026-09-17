export function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9€]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function words(value: string): string[] {
  return fold(value)
    .split(" ")
    .filter((item) => item.length > 0);
}

export const STOP = new Set([
  "le",
  "la",
  "les",
  "un",
  "une",
  "des",
  "de",
  "du",
  "d",
  "au",
  "aux",
  "a",
  "à",
  "en",
  "et",
  "ou",
  "je",
  "j",
  "ai",
  "jai",
  "on",
  "il",
  "elle",
  "ce",
  "cet",
  "cette",
  "mon",
  "ma",
  "mes",
  "pour",
  "avec",
  "dans",
  "sur",
  "par",
  "plus",
  "moins",
  "tres",
  "très",
  "sest",
  "cest",
  "est",
  "sont",
  "fait",
  "faire",
  "peux",
  "peut",
  "tu",
  "vous",
  "moi",
  "donc",
  "alors",
  "svp",
  "merci",
  "hello",
  "salut",
  "euros",
  "euro",
  "eur",
  "piece",
  "pieces",
  "exemplaire",
  "exemplaires",
]);
