import { assertEquals, assertThrows } from "@std/assert";
import { asksToSearch, guess } from "../ui/astral/guess.ts";
import { naming, titleIn, withItsNames } from "../ui/astral/title.ts";

const alone: Record<string, string[]> = {
  image: [
    "Dibuja un gato con sombrero",
    "dibújame un dragón",
    "Crea una imagen de una galaxia",
    "genera un logo para mi tienda",
    "Hazme una ilustración de un lobo",
    "¿Puedes crear una foto de un coche rojo?",
    "por favor, diseña un póster de jazz",
    "Draw a cat",
    "create an image of a fox",
  ],
  audio: [
    "Lee esto en voz alta: hola a todos",
    "crea un audio con este texto",
    "Convierte este texto en audio",
    "hazme una locución del anuncio",
    "Read this aloud",
  ],
  words: [
    // Astral makes no videos: a model says it.
    "Hazme un vídeo de un gato que salta",
    "dibuja un vídeo de las olas",
    "¿Puedes hacer una animación de un cohete?",
    "make a video of a dancing robot",
    "haz un script que descargue vídeos",
    "¿Qué vídeo me recomiendas?",
    "resume este vídeo en tres frases",
    "",
    "Explícame cómo editar una imagen en CSS",
    "¿Qué es una imagen ISO?",
    "Haz una lista para la mudanza",
    "crea una tabla con tres impresoras",
    "cambia el orden de la lista",
    "por qué no carga la imagen de mi web",
    "lee este archivo y resúmelo",
    "Cómo transcribo un audio",
    "haz un script que descargue fotos",
    "crea una función que redimensione una imagen",
    "haz un programa para editar fotos",
    "crea un script que pase texto a audio",
    "genera un resumen de este audio",
    // Whoever writes draws these: a painter cannot put the names of the parts.
    "Dibújame en SVG un esquema sencillo de un freno de disco con el nombre de cada parte",
    "dibújame un diagrama de cómo arranca una moto",
    "Draw me a flowchart of the login",
    "hazme un dibujo en SVG de un pistón",
    // In a manner of speaking.
    "Draw conclusions from this data",
    "Draw up a contract",
    "Ilustra con un ejemplo cómo funciona la recursión",
    "Pinta bien este plan, ¿qué opinas?",
    "Create a Docker image for my app",
    "Create an image classifier in Python",
    "Diseña un póster en HTML",
  ],
};
const withPicture: Record<string, string[]> = {
  edit: [
    "edita esta imagen con un fondo azul",
    "Quita el fondo",
    "ponle un sombrero",
    "cambia el color del coche a rojo",
    "añade nieve",
    "haz que parezca de noche",
    "edit this photo",
  ],
  words: ["¿Qué hay en esta imagen?", "describe la foto", "¿de qué color es el coche?"],
};

Deno.test("asking for an image or for audio is understood from how it begins", () => {
  for (const [what, all] of Object.entries(alone)) {
    for (const text of all) assertEquals([text, guess(text, false) ?? "words"], [text, what]);
  }
});
Deno.test("with a picture, what is asked for is to change it", () => {
  for (const [what, all] of Object.entries(withPicture)) {
    for (const text of all) assertEquals([text, guess(text, true) ?? "words"], [text, what]);
  }
});

Deno.test("asking to look on the internet is understood wherever it is said", () => {
  for (
    const text of [
      "quien resolvio la hipotesis de riemman? busca en internet",
      "Búscalo en internet",
      "¿Puedes mirar en la web cuánto cuesta?",
      "busca los horarios del museo en internet",
      "comprueba en google si sigue abierto",
      "search the web for the latest Deno version",
      "who won? look it up online",
    ]
  ) assertEquals(asksToSearch(text), true, text);
  for (
    const text of [
      "",
      "quien resolvio la hipotesis de riemman?",
      "¿Cómo buscar en internet sin anuncios?",
      "busca los errores de este código",
      "¿Qué es internet?",
      "How to search the web from Python",
      "busca el fallo. Creo que está en la web que hice ayer",
    ]
  ) assertEquals(asksToSearch(text), false, text);
});

Deno.test("a title says the names as the user has written them", () => {
  const said = "que necesito para un mantenimiento completo para mi svartpilen 250 2020";
  for (const wrong of ["Schwarzer Pile", "Black Scholes VPI", "Schwefeldrachen"]) {
    const title = withItsNames(`Mantenimiento completo para ${wrong} 250 2020`, said);
    assertEquals(title, "Mantenimiento completo para Svartpilen 250 2020");
  }
  const fine = [
    ["Válvulas de la Svartpilen 250", said],
    ["Vitpilen 701 válvulas holgura", "holgura de válvulas de la vitpilen 701"],
    ["Compara Dominar 400 vs Duke 390", "compara la dominar 400 con la duke 390"],
    ["Presupuesto de 250 euros", "hazme un presupuesto de 250 euros"],
    ["Regalo por 300", "algo bonito por 300"],
  ];
  for (const [title, message] of fine) assertEquals(withItsNames(title, message), title);
});

Deno.test("a title is asked for in the language of the message, and in the one of the page if it is not clear", () => {
  const shown = (said: string, page: "en" | "es") => naming(said, page)[1].content;
  assertEquals(shown("cada cuánto se cambia el aceite de la moto", "en"), "hola, ¿qué tal?");
  assertEquals(shown("my bike does not start when it is cold", "es"), "hi there");
  assertEquals(shown("Duke 390", "es"), "hola, ¿qué tal?");
  assertEquals(shown("come cambio l'olio della mia moto", "es"), "how do I center a div?");
  assertEquals(naming("Duke 390", "es").at(-1), { role: "user", content: "Duke 390" });
});

Deno.test("a title is read even if the model does not close it", () => {
  assertEquals(titleIn('{"title":"Aceite \\"10W40\\""}'), 'Aceite "10W40"');
  assertEquals(titleIn('{ "title": " Conversión de unidades"   \n\n'), "Conversión de unidades");
  for (const nothing of ["", '{"title":"', '{"title":""}']) assertThrows(() => titleIn(nothing));
});
