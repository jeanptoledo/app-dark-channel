/** Textos em português que aparecem num desenho HTML: o que está entre as tags e nas strings do script. */
export function textosDoDesenho(html: string): string[] {
  const semCss = html.replace(/<style[\s\S]*?<\/style>/gi, " ");
  const scripts = [...semCss.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join("\n");
  const marcacao = semCss.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, "\n");
  const literais = [...scripts.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map((m) => (m[1] ?? m[2] ?? m[3]).replace(/<[^>]+>/g, "\n"));
  const achados = [marcacao, ...literais].flatMap((x) => x.split("\n")).map((x) => x.replace(/\s+/g, " ").trim());
  // Fica o que parece texto: tem palavra de 3 letras ou mais e não é código, cor, fonte ou caminho de desenho.
  return [...new Set(achados)].filter((x) => /\p{L}{3,}/u.test(x) && !/^[a-z][\w-]*$|[{};=#<>]|^\s*[MLCQAZ][\d\s.,-]|px|rgba?\(|translate|rotate|scale|serif|http|^\$/.test(x));
}
