/**
 * Whether what they ask for is something to be kept or used by itself, in the languages of the page. The models usually
 * tell, but with twenty pieces of a manual in front of them the medium one forgot it: then it is reminded.
 */

/** Asking for it, and what it is. It has to be that what is made: "make a summary of the document" is not. */
const BY_WORDS: [verbs: string, things: string][] = [
  [
    "make|create|write|build|prepare|draft|design|generate|draw|give me|i (?:need|want)",
    "guides?|reports?|documents?|handbooks?|checklists?|web ?(?:page|site|app)s?|pages?|calculators?|games?|tools?|apps?|dashboards?|diagrams?|charts?|flowcharts?|infographics?|templates?|presentations?",
  ],
  [
    "haz(?:me)?|hacer(?:me)?|crea(?:me)?|escr[ií]be(?:me)?|prep[aá]ra(?:me)?|red[aá]cta(?:me)?|gen[eé]ra(?:me)?|dis[eé][ñn]a(?:me)?|dib[uú]ja(?:me)?|m[oó]nta(?:me)?|dame|quiero|necesito",
    "gu[ií]as?|informes?|documentos?|manual(?:es)?|fichas?|listas? de comprobaci[oó]n|checklists?|p[aá]ginas?|webs?|calculadoras?|juegos?|herramientas?|app(?:s|licaci[oó]n)?|diagramas?|esquemas?|gr[aá]fic[oa]s?|infograf[ií]as?|plantillas?|presentaci[oó]n(?:es)?",
  ],
  [
    "fais(?:-moi)?|cr[ée]e(?:-moi)?|[ée]cris(?:-moi)?|pr[ée]pare(?:-moi)?|r[ée]dige(?:-moi)?|dessine(?:-moi)?|g[ée]n[èe]re|je veux|donne-moi",
    "guides?|rapports?|documents?|fiches?|pages?|sites?|calculatrices?|jeux?|outils?|diagrammes?|sch[ée]mas?|graphiques?|mod[èe]les?|pr[ée]sentations?",
  ],
  [
    "fa[çz](?:a|er)?(?:-me)?|cri[ae](?:r)?|escrev[ae]|prepar[ae]|redij[ao]|desenh[ae]|ger[ae]|quero|preciso de|me d[êe]",
    "guias?|relat[óo]rios?|documentos?|manua(?:l|is)|fichas?|p[áa]ginas?|sites?|calculadoras?|jogos?|ferramentas?|aplicativos?|diagramas?|esquemas?|gr[áa]ficos?|modelos?|apresenta[çc](?:[ãa]o|[õo]es)",
  ],
  [
    "mach(?:e|en sie)?(?: mir)?|erstell(?:e|en sie)?(?: mir)?|schreib(?:e|en sie)?(?: mir)?|bau(?:e|en sie)?(?: mir)?|entwirf(?: mir)?|zeichne(?: mir)?|gib mir|ich (?:brauche|möchte|will)",
    "anleitung(?:en)?|leitf[aä]den|bericht[e]?|dokument[e]?|handbuch|checklisten?|(?:web)?seiten?|rechner|spiel[e]?|werkzeug[e]?|diagramm[e]?|vorlagen?|präsentation(?:en)?",
  ],
  [
    "сделай|создай|напиши|подготовь|составь|нарисуй|сгенерируй|мне нужн\\p{L}+|хочу",
    "руководств\\p{L}*|инструкци\\p{L}*|отч[её]т\\p{L}*|документ\\p{L}*|страниц\\p{L}*|сайт\\p{L}*|калькулятор\\p{L}*|игр\\p{L}*|инструмент\\p{L}*|схем\\p{L}*|диаграмм\\p{L}*|шаблон\\p{L}*",
  ],
  [
    "اكتب(?: لي)?|أنشئ(?: لي)?|انشئ(?: لي)?|اصنع(?: لي)?|جه[ّ]?ز(?: لي)?|حض[ّ]?ر(?: لي)?|ارسم(?: لي)?|أريد|أعطني",
    "دليل[اً]*|تقرير[اً]*|مستند[اً]*|صفحة|موقع[اً]*|(?:آلة )?حاسبة|لعبة|أداة|مخطط[اً]*|نموذج[اً]*",
  ],
  [
    "(?:ת)?כת(?:ו)?ב(?:י)?(?: לי)?|צור(?: לי)?|צרי(?: לי)?|תיצור(?: לי)?|הכן(?: לי)?|הכיני(?: לי)?|תכין(?: לי)?|בנה(?: לי)?|תבנה(?: לי)?|צייר(?: לי)?|אני (?:צריך|צריכה|רוצה)|תן לי",
    'מדריך|דו"?ח|מסמך|דף|אתר|מחשבון|משחק|כלי|תרשים|תבנית|מצגת',
  ],
];
/** Without spaces, or with the verb at the end. */
const BY_SIGNS =
  /(?:写|做|创建|生成|制作|画|准备|设计)[^。！？\n]{0,14}(?:指南|报告|文档|手册|网页|网站|计算器|游戏|工具|图表|流程图|模板)|(?:ガイド|レポート|報告書|文書|手順書|ページ|サイト|計算機|電卓|ゲーム|ツール|図|表)(?:を|も)[^。！？\n]{0,8}(?:作|書|描|用意)|(?:गाइड|रिपोर्ट|दस्तावेज़|पेज|वेबसाइट|कैलकुलेटर|गेम|टूल|आरेख|चार्ट)[^।!?\n]{0,14}(?:बना|लिख|तैयार)/u;
const NAMED =
  /(?<!\p{L})(?:(?:en|como) un (?:documento|art[ei]facto?)|(?:in|as) an? (?:document|artifact)|dans un document|em um documento|in einem dokument|в документе|במסמך|في مستند)(?!\p{L})|文档里|文書で/iu;

/** The same in any language. */
const TABLE = "csvs?|spreadsheets?|hojas? de c[aá]lculo";
const asked = BY_WORDS.map(([verbs, things]) =>
  // A word or two may come before: "una pequeña guía", "an illustrated guide".
  new RegExp(
    `(?<!\\p{L})(?:${verbs})\\s+(?:\\p{L}{1,4}\\s+){0,2}(?:\\p{L}+\\s+)?(?:${things}|${TABLE})(?!\\p{L})`,
    "iu",
  )
);

export const asksForArtifact = (text: string): boolean =>
  text.length < 4_000 && (NAMED.test(text) || BY_SIGNS.test(text) || asked.some((r) => r.test(text)));

/** Of all that, what somebody is going to press: it is a program, and whether it is well written is not seen by looking. */
const WORKS =
  /(?<!\p{L})(?:web|pages?|websites?|p[aá]ginas?|sites?|seiten?|webseiten?|calcul(?:ators?|adoras?|atrices?)|rechner|games?|juegos?|jeux?|jogos?|spiele?|tools?|herramientas?|outils?|ferramentas?|werkzeuge?|apps?|aplicaci[oó]n|aplicativos?|dashboards?|страниц\p{L}*|сайт\p{L}*|калькулятор\p{L}*|игр\p{L}*|инструмент\p{L}*)(?!\p{L})|网页|网站|计算器|游戏|工具|ページ|サイト|計算機|電卓|ゲーム|ツール|पेज|वेबसाइट|कैलकुलेटर|गेम|टूल|صفحة|موقع|حاسبة|لعبة|أداة|דף|אתר|מחשבון|משחק|כלי/iu;
export const asksForProgram = (text: string): boolean =>
  text.length < 4_000 && [BY_SIGNS, ...asked].some((r) => WORKS.test(text.match(r)?.[0] ?? ""));

/** What is drawn by writing it, and no painter can: with its names, its arrows and its figures. */
const WRITTEN =
  /(?<!\p{L})(?:svg|mermaid|diagramas?|diagrams?|diagrammes?|diagramme?n?|esquemas?|schematics?|sch[ée]mas?|organigramas?|flow ?charts?|charts?|gr[aá]fic[oa]s?|gr[áa]ficos?|mapas? (?:mental(?:es)?|conceptual(?:es)?)|mind ?maps?|схем\p{L}*|диаграмм\p{L}*)(?!\p{L})|图表|流程图|示意图|フローチャート|図解|मानचित्र|आरेख|مخطط|תרשים/iu;
export const isWritten = (text: string) => text.length < 2_000 && WRITTEN.test(text);
